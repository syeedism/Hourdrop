import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type { ClientUser } from '../types';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

const lastSyncedSignatureByUid = new Map<string, string>();
const cachedCreatedAtByUid = new Map<string, Timestamp | null>();
const cachedDocIdByUid = new Map<string, string>();

function sanitizePlayerPayload(
  user: ClientUser,
  uid: string,
  existingId: string | undefined,
  existingCreatedAt: Timestamp | null | undefined
): Record<string, unknown> | null {
  if (!VALID_ID_REGEX.test(uid)) return null;
  const docId = existingId && VALID_ID_REGEX.test(existingId) ? existingId : user.id;
  if (!VALID_ID_REGEX.test(docId)) return null;
  if (!VALID_USERNAME_REGEX.test(user.username)) return null;

  const erc20 = (user.depositAddresses?.ERC20 || '').trim();
  const bep20 = (user.depositAddresses?.BEP20 || '').trim();
  if (erc20.length < 10 || erc20.length > 140) return null;
  if (bep20.length < 10 || bep20.length > 140) return null;

  const clampNum = (val: unknown, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  };

  const payload: Record<string, unknown> = {
    uid,
    id: docId,
    username: user.username,
    email: user.email.trim().toLowerCase().slice(0, 120),
    authMethod: user.authMethod === 'google' ? 'google' : 'local',
    balanceUsdt: clampNum(user.balances?.USDT ?? 0, 0, 10_000_000),
    rainBalanceUsdt: clampNum(user.rainBalanceUsdt ?? 0, 0, 10_000_000),
    bonusBalanceUsdt: clampNum(user.bonusBalanceUsdt ?? 0, 0, 10_000_000),
    totalDepositedUsd: clampNum(user.totalDepositedUsd ?? 0, 0, 100_000_000),
    hasDeposited: Boolean(user.hasDeposited),
    erc20Address: erc20,
    bep20Address: bep20,
    rainWagerRemainingUsd: clampNum(user.rainWagerRemainingUsd ?? 0, 0, 10_000_000),
    rainWagerTargetUsd: clampNum(user.rainWagerTargetUsd ?? 0, 0, 10_000_000),
    bonusWagerRemainingUsd: clampNum(user.bonusWagerRemainingUsd ?? 0, 0, 10_000_000),
    bonusWagerTargetUsd: clampNum(user.bonusWagerTargetUsd ?? 0, 0, 10_000_000),
    wagerCompletedUsd: clampNum(user.wagerCompletedUsd ?? 0, 0, 100_000_000),
    rainBypassRequirements: Boolean(user.rainBypassRequirements),
    clientSeed: (user.fairness?.clientSeed || 'default_seed').slice(0, 64),
    nonce: Math.max(0, Math.min(100_000_000, Math.trunc(Number(user.fairness?.nonce || 0)))),
    kycStatus:
      user.kyc?.status === 'verified' || user.kyc?.status === 'rejected'
        ? user.kyc.status
        : 'unverified',
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    theme: user.theme === 'light' ? 'light' : 'dark',
    suspended: Boolean(user.suspended),
    createdAtMs: Number(user.createdAt || Date.now()),
    updatedAtMs: Date.now(),
    createdAt: existingCreatedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (user.avatarUrl && user.avatarUrl.length <= 180_000) {
    payload.avatarUrl = user.avatarUrl;
  }
  if (user.suspensionReason) {
    payload.suspensionReason = user.suspensionReason.slice(0, 240);
  }
  if (Array.isArray(user.wagerMilestones) && user.wagerMilestones.length > 0) {
    const json = JSON.stringify(user.wagerMilestones.slice(0, 40));
    if (json.length <= 65_000) {
      payload.wagerMilestonesJson = json;
    }
  }

  return payload;
}

export async function syncClientUserToFirestore(user: ClientUser): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) return;
  if (fbUser.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) return;

  const uid = fbUser.uid;
  const sig = JSON.stringify([
    user.id,
    user.username,
    user.balances?.USDT ?? 0,
    user.rainBalanceUsdt ?? 0,
    user.bonusBalanceUsdt ?? 0,
    user.wagerCompletedUsd ?? 0,
    user.fairness?.nonce ?? 0,
    user.fairness?.clientSeed ?? '',
    user.kyc?.status ?? 'unverified',
    user.twoFactorEnabled,
    user.theme ?? 'dark',
    user.suspended,
  ]);
  if (lastSyncedSignatureByUid.get(uid) === sig) {
    return;
  }

  const docPath = `players/${uid}`;
  const ref = doc(db, 'players', uid);

  let existingCreatedAt = cachedCreatedAtByUid.get(uid);
  let existingId = cachedDocIdByUid.get(uid);

  if (existingCreatedAt === undefined) {
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        existingCreatedAt = (data.createdAt as Timestamp | undefined) ?? null;
        existingId = typeof data.id === 'string' ? data.id : undefined;
      } else {
        existingCreatedAt = null;
      }
      cachedCreatedAtByUid.set(uid, existingCreatedAt);
      if (existingId) cachedDocIdByUid.set(uid, existingId);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
  }

  const payload = sanitizePlayerPayload(user, uid, existingId, existingCreatedAt);
  if (!payload) return;

  try {
    await setDoc(ref, payload);
    lastSyncedSignatureByUid.set(uid, sig);
    if (!existingId) {
      cachedDocIdByUid.set(uid, String(payload.id));
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existingCreatedAt ? OperationType.UPDATE : OperationType.CREATE,
      docPath
    );
  }
}
