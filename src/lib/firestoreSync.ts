import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  waitForFirebaseAuthReady,
} from './firebase';
import type { ThemeMode } from './theme';
import type {
  AdminUserRow,
  BotUserRow,
  CashCodeRecord,
  ClientUser,
  CoinDropRecord,
  DepositCurrencyConfig,
  PromoBannerConfig,
  RainConfig,
  RainRound,
  TransactionRecord,
  TriviaDropRecord,
} from '../types';

export const ADMIN_EMAIL_LOWER = 'syeedly@gmail.com';
const DEFAULT_USDT_ADDRESS = '0x9b2ebB098CF9dD0Cf0C461Ed50145864D960550c';
const syncedDocFingerprints = new Map<string, string>();
const syncedPlayerTxByUid = new Map<
  string,
  Map<string, { status?: string; hasCreatedAt: boolean }>
>();
const playerSyncLocks = new Map<string, Promise<void>>();
const playerMetaCache = new Map<
  string,
  {
    existsInDb: boolean;
    hasCreatedAt: boolean;
    id: string;
    email: string;
    createdAtMs: number;
    suspended: boolean;
  }
>();

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeSafeDocId(raw: string, fallbackPrefix: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned.length >= 1 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

function stableJsonHash(obj: Record<string, unknown>, ignoreKeys: string[] = []): string {
  const skip = new Set(['updatedAt', 'createdAt', ...ignoreKeys]);
  const keys = Object.keys(obj).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) {
    if (skip.has(k)) continue;
    normalized[k] = obj[k];
  }
  return JSON.stringify(normalized);
}

function toMillis(val: unknown, fallback = Date.now()): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return fallback;
}

function sanitizeUsernameForFirestore(raw: string): string {
  const cleaned = String(raw || 'player')
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '')
    .slice(0, 20);
  if (cleaned.length >= 3) return cleaned;
  return `${cleaned || 'usr'}_player`.slice(0, 20);
}

function isPermissionError(err: unknown): boolean {
  return err instanceof Error && err.message.toLowerCase().includes('permission');
}

export interface PlatformRainStatePayload {
  currentRainRound: RainRound | null;
  nextRainAt: number;
  rainHistory: RainRound[];
  currentWagerRainRound: RainRound | null;
  nextWagerRainAt: number;
  wagerRainHistory: RainRound[];
  coinDrops: CoinDropRecord[];
  triviaDrops: TriviaDropRecord[];
  epochMs: number;
}

export async function fetchPublicStateFromFirestore(): Promise<{
  rainConfig: Partial<RainConfig> | null;
  promoBanners: PromoBannerConfig[];
  depositCurrencies: DepositCurrencyConfig[];
}> {
  let rainConfig: Partial<RainConfig> | null = null;
  const promoBanners: PromoBannerConfig[] = [];
  const depositCurrencies: DepositCurrencyConfig[] = [];

  try {
    const cfgSnap = await getDoc(doc(db, 'platform', 'config'));
    if (cfgSnap.exists()) {
      const data = cfgSnap.data();
      rainConfig = {
        rewardPercent: Number(data.rewardPercent) || 0.3,
        minBalanceUsd: Number(data.minBalanceUsd) || 0.1,
        maxClaimUsd: Number(data.maxClaimUsd) || 1,
        dropIntervalMinutes: Number(data.dropIntervalMinutes) || 60,
        claimWindowMinutes: Number(data.claimWindowMinutes) || 5,
        payoutCurrency: 'USDT',
        autoRainEnabled: Boolean(data.autoRainEnabled),
        wagerRainEnabled: data.wagerRainEnabled !== false,
        wagerRainPotUsd: Number(data.wagerRainPotUsd) > 0 ? Number(data.wagerRainPotUsd) : 5,
        wagerRainMinWagerUsd:
          typeof data.wagerRainMinWagerUsd === 'number' && data.wagerRainMinWagerUsd >= 0
            ? Number(data.wagerRainMinWagerUsd)
            : 1000,
        wagerRainMinOdd: Number(data.wagerRainMinOdd) >= 1.01 ? Number(data.wagerRainMinOdd) : 1.2,
        wagerRainLookbackDays:
          Number(data.wagerRainLookbackDays) >= 1
            ? Math.round(Number(data.wagerRainLookbackDays))
            : 7,
        wagerRainIntervalMinutes:
          Number(data.wagerRainIntervalMinutes) >= 1
            ? Math.round(Number(data.wagerRainIntervalMinutes))
            : 60,
        wagerRainJoinWindowMinutes:
          Number(data.wagerRainJoinWindowMinutes) >= 1
            ? Math.round(Number(data.wagerRainJoinWindowMinutes))
            : 5,
        rates: { USDT: 1 },
      };
    }
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.GET, 'platform/config');
    }
    console.error('Failed to read platform/config from Firestore:', err);
  }

  try {
    const bannersQuery = query(
      collection(db, 'promo_banners'),
      where('enabled', '==', true),
      limit(12)
    );
    const snap = await getDocs(bannersQuery);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      promoBanners.push({
        id: String(d.id || docSnap.id),
        enabled: true,
        badge: String(d.badge || 'DEPOSIT BONUS'),
        title: String(d.title || ''),
        subtitle: String(d.subtitle || ''),
        ctaText: String(d.ctaText || 'Deposit Now'),
        ctaTarget: d.ctaTarget === 'rain' || d.ctaTarget === 'games' ? d.ctaTarget : 'wallet',
        accentColor:
          d.accentColor === 'amber'
            ? 'amber'
            : d.accentColor === 'aurora'
              ? 'aurora'
              : 'emerald',
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      });
    });
    promoBanners.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.LIST, 'promo_banners');
    }
    console.error('Failed to read promo_banners from Firestore:', err);
  }

  try {
    const curQuery = query(
      collection(db, 'deposit_currencies'),
      where('enabled', '==', true),
      limit(30)
    );
    const snap = await getDocs(curQuery);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      depositCurrencies.push({
        id: String(d.id || docSnap.id),
        symbol: String(d.symbol || 'USDT'),
        name: String(d.name || d.symbol || 'Tether USD'),
        network: String(d.network || 'ERC20'),
        address: String(d.address || ''),
        usdRate: Number(d.usdRate) > 0 ? Number(d.usdRate) : 1,
        minDepositUsd: Number(d.minDepositUsd) > 0 ? Number(d.minDepositUsd) : 1,
        enabled: true,
        isDefault: Boolean(d.isDefault),
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      });
    });
    depositCurrencies.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.LIST, 'deposit_currencies');
    }
    console.error('Failed to read deposit_currencies from Firestore:', err);
  }

  return { rainConfig, promoBanners, depositCurrencies };
}

export async function fetchPlatformRainStateFromFirestore(): Promise<PlatformRainStatePayload | null> {
  try {
    const snap = await getDoc(doc(db, 'platform', 'rain_state'));
    if (!snap.exists()) return null;
    const d = snap.data();

    const parseJson = <T>(raw: unknown, fallback: T): T => {
      if (typeof raw !== 'string' || !raw.trim()) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    };

    return {
      currentRainRound: parseJson<RainRound | null>(d.currentRainRoundJson, null),
      nextRainAt: Number(d.nextRainAtMs) || Date.now() + 60 * 60_000,
      rainHistory: parseJson<RainRound[]>(d.rainHistoryJson, []),
      currentWagerRainRound: parseJson<RainRound | null>(d.currentWagerRainRoundJson, null),
      nextWagerRainAt: Number(d.nextWagerRainAtMs) || Date.now() + 60 * 60_000,
      wagerRainHistory: parseJson<RainRound[]>(d.wagerRainHistoryJson, []),
      coinDrops: parseJson<CoinDropRecord[]>(d.coinDropsJson, []),
      triviaDrops: parseJson<TriviaDropRecord[]>(d.triviaDropsJson, []),
      epochMs: Number(d.epochMs) || toMillis(d.updatedAt),
    };
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.GET, 'platform/rain_state');
    }
    console.error('Failed to read platform/rain_state from Firestore:', err);
    return null;
  }
}

export async function syncPlatformRainStateToFirestore(state: {
  currentRainRound: RainRound | null;
  nextRainAt: number;
  rainHistory: RainRound[];
  currentWagerRainRound: RainRound | null;
  nextWagerRainAt: number;
  wagerRainHistory: RainRound[];
  coinDrops: CoinDropRecord[];
  triviaDrops: TriviaDropRecord[];
}): Promise<void> {
  await waitForFirebaseAuthReady();
  const fbUser = auth.currentUser;
  if (!fbUser) return;

  const currentRainRoundJson = JSON.stringify(state.currentRainRound || null).slice(0, 65000);
  const rainHistoryJson = JSON.stringify((state.rainHistory || []).slice(0, 8)).slice(0, 120000);
  const currentWagerRainRoundJson = JSON.stringify(state.currentWagerRainRound || null).slice(0, 65000);
  const wagerRainHistoryJson = JSON.stringify((state.wagerRainHistory || []).slice(0, 8)).slice(0, 120000);
  const coinDropsJson = JSON.stringify((state.coinDrops || []).slice(0, 12)).slice(0, 120000);
  const triviaDropsJson = JSON.stringify((state.triviaDrops || []).slice(0, 12)).slice(0, 65000);

  const hashPayload: Record<string, unknown> = {
    currentRainRoundJson,
    nextRainAtMs: Math.max(0, Math.round(state.nextRainAt || 0)),
    rainHistoryJson,
    currentWagerRainRoundJson,
    nextWagerRainAtMs: Math.max(0, Math.round(state.nextWagerRainAt || 0)),
    wagerRainHistoryJson,
    coinDropsJson,
    triviaDropsJson,
  };
  const hash = stableJsonHash(hashPayload);
  if (syncedDocFingerprints.get('platform/rain_state') === hash) return;

  try {
    await setDoc(doc(db, 'platform', 'rain_state'), {
      ...hashPayload,
      epochMs: Date.now(),
      updatedByUid: fbUser.uid,
      updatedAt: serverTimestamp(),
    });
    syncedDocFingerprints.set('platform/rain_state', hash);
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, 'platform/rain_state');
    }
    console.error('Failed to sync platform/rain_state to Firestore:', err);
  }
}

export async function pullCurrentPlayerFromFirestore(uid?: string): Promise<{
  uid: string;
  id: string;
  username: string;
  email: string;
  authMethod: 'local' | 'google';
  avatarUrl?: string;
  balanceUsdt: number;
  rainBalanceUsdt: number;
  bonusBalanceUsdt: number;
  totalDepositedUsd: number;
  hasDeposited: boolean;
  erc20Address: string;
  bep20Address: string;
  rainWagerRemainingUsd: number;
  rainWagerTargetUsd: number;
  bonusWagerRemainingUsd: number;
  bonusWagerTargetUsd: number;
  wagerCompletedUsd: number;
  clientSeed?: string;
  nonce?: number;
  kycStatus?: 'unverified' | 'verified' | 'rejected';
  twoFactorEnabled?: boolean;
  theme?: ThemeMode;
  suspended: boolean;
  suspensionReason?: string;
  createdAtMs: number;
  updatedAtMs: number;
  transactions: TransactionRecord[];
} | null> {
  await waitForFirebaseAuthReady();
  const targetUid = uid || auth.currentUser?.uid;
  if (!targetUid) return null;

  const path = `players/${targetUid}`;
  try {
    const snap = await getDoc(doc(db, 'players', targetUid));
    if (!snap.exists()) return null;
    const d = snap.data();

    const cleanId = String(d.id || targetUid);
    const cleanEmail = String(d.email || auth.currentUser?.email || '').trim();
    const createdAtMs = typeof d.createdAtMs === 'number' ? d.createdAtMs : toMillis(d.createdAt);

    playerMetaCache.set(targetUid, {
      existsInDb: true,
      hasCreatedAt: Boolean(d.createdAt),
      id: cleanId,
      email: cleanEmail,
      createdAtMs,
      suspended: Boolean(d.suspended),
    });

    const txList: TransactionRecord[] = [];
    const seenMap =
      syncedPlayerTxByUid.get(targetUid) ||
      new Map<string, { status?: string; hasCreatedAt: boolean }>();
    const txSnap = await getDocs(
      query(
        collection(db, 'players', targetUid, 'transactions'),
        orderBy('createdAtMs', 'desc'),
        limit(250)
      )
    );
    txSnap.forEach((txDoc) => {
      const t = txDoc.data();
      const txId = String(t.id || txDoc.id);
      const txStatus =
        t.status === 'pending' || t.status === 'approved' || t.status === 'rejected'
          ? t.status
          : undefined;
      seenMap.set(txId, { status: txStatus, hasCreatedAt: Boolean(t.createdAt) });
      txList.push({
        id: txId,
        userId: cleanId,
        type: String(t.type || 'bet') as TransactionRecord['type'],
        currency: 'USDT',
        network: typeof t.network === 'string' ? t.network : undefined,
        walletType:
          t.walletType === 'rain' || t.walletType === 'bonus' || t.walletType === 'main'
            ? t.walletType
            : undefined,
        amount: Number(t.amount) || 0,
        usdValue: Math.max(0, Number(t.usdValue) || 0),
        details: String(t.details || ''),
        status: txStatus,
        address: typeof t.address === 'string' ? t.address : undefined,
        txHash: typeof t.txHash === 'string' ? t.txHash : undefined,
        reviewedAt: typeof t.reviewedAtMs === 'number' ? t.reviewedAtMs : undefined,
        reviewedBy: typeof t.reviewedBy === 'string' ? t.reviewedBy : undefined,
        adminNote: typeof t.adminNote === 'string' ? t.adminNote : undefined,
        createdAt: Number(t.createdAtMs) || toMillis(t.createdAt),
      });
    });
    syncedPlayerTxByUid.set(targetUid, seenMap);

    return {
      uid: targetUid,
      id: cleanId,
      username: String(d.username || 'player'),
      email: cleanEmail.toLowerCase(),
      authMethod: d.authMethod === 'google' ? 'google' : 'local',
      avatarUrl: typeof d.avatarUrl === 'string' ? d.avatarUrl : undefined,
      balanceUsdt: Number(d.balanceUsdt) || 0,
      rainBalanceUsdt: Number(d.rainBalanceUsdt) || 0,
      bonusBalanceUsdt: Number(d.bonusBalanceUsdt) || 0,
      totalDepositedUsd: Number(d.totalDepositedUsd) || 0,
      hasDeposited: Boolean(d.hasDeposited || Number(d.totalDepositedUsd) > 0),
      erc20Address: String(d.erc20Address || DEFAULT_USDT_ADDRESS),
      bep20Address: String(d.bep20Address || DEFAULT_USDT_ADDRESS),
      rainWagerRemainingUsd: Number(d.rainWagerRemainingUsd) || 0,
      rainWagerTargetUsd: Number(d.rainWagerTargetUsd) || 0,
      bonusWagerRemainingUsd: Number(d.bonusWagerRemainingUsd) || 0,
      bonusWagerTargetUsd: Number(d.bonusWagerTargetUsd) || 0,
      wagerCompletedUsd: Number(d.wagerCompletedUsd) || 0,
      clientSeed: typeof d.clientSeed === 'string' ? d.clientSeed : undefined,
      nonce: typeof d.nonce === 'number' ? d.nonce : undefined,
      kycStatus:
        d.kycStatus === 'verified' || d.kycStatus === 'rejected' ? d.kycStatus : 'unverified',
      twoFactorEnabled: typeof d.twoFactorEnabled === 'boolean' ? d.twoFactorEnabled : undefined,
      theme: d.theme === 'light' ? 'light' : d.theme === 'dark' ? 'dark' : undefined,
      suspended: Boolean(d.suspended),
      suspensionReason: typeof d.suspensionReason === 'string' ? d.suspensionReason : undefined,
      createdAtMs,
      updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : toMillis(d.updatedAt),
      transactions: txList,
    };
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.GET, path);
    }
    throw err;
  }
}

export async function syncCurrentPlayerToFirestore(
  user: ClientUser,
  transactions: TransactionRecord[] = [],
  theme?: ThemeMode
): Promise<void> {
  await waitForFirebaseAuthReady();
  const fbUser = auth.currentUser;
  if (!fbUser) return;

  const uid = fbUser.uid;
  const previous = playerSyncLocks.get(uid) || Promise.resolve();
  const nextRun = previous
    .catch(() => undefined)
    .then(async () => {
      await runSyncCurrentPlayerToFirestore(fbUser, user, transactions, theme);
    });
  playerSyncLocks.set(uid, nextRun);
  try {
    await nextRun;
  } finally {
    if (playerSyncLocks.get(uid) === nextRun) {
      playerSyncLocks.delete(uid);
    }
  }
}

async function runSyncCurrentPlayerToFirestore(
  fbUser: NonNullable<typeof auth.currentUser>,
  user: ClientUser,
  transactions: TransactionRecord[],
  theme?: ThemeMode
): Promise<void> {
  const path = `players/${fbUser.uid}`;
  try {
    const ref = doc(db, 'players', fbUser.uid);
    let meta = playerMetaCache.get(fbUser.uid);
    if (!meta) {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        const d = existingSnap.data();
        meta = {
          existsInDb: true,
          hasCreatedAt: Boolean(d.createdAt),
          id: String(d.id || user.id),
          email: String(d.email || fbUser.email || user.email).trim(),
          createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : toMillis(d.createdAt),
          suspended: Boolean(d.suspended),
        };
        playerMetaCache.set(fbUser.uid, meta);
      }
    }

    const fbEmailLower = (fbUser.email || user.email || '').trim().toLowerCase();
    const cleanEmail = (meta?.email || fbEmailLower).slice(0, 120);
    const cleanUid = normalizeSafeDocId(fbUser.uid, 'uid');
    const cleanId = normalizeSafeDocId(meta?.id || user.id, 'usr');
    const erc20Address =
      (user.depositAddresses?.ERC20 || '').trim().length >= 10
        ? user.depositAddresses.ERC20.trim().slice(0, 140)
        : DEFAULT_USDT_ADDRESS;
    const bep20Address =
      (user.depositAddresses?.BEP20 || '').trim().length >= 10
        ? user.depositAddresses.BEP20.trim().slice(0, 140)
        : DEFAULT_USDT_ADDRESS;
    const clientSeed =
      (user.fairness?.clientSeed || 'valence').trim().slice(0, 64) || 'valence';

    const corePayload: Record<string, unknown> = {
      uid: cleanUid,
      id: cleanId,
      username: sanitizeUsernameForFirestore(user.username),
      email: cleanEmail,
      authMethod: user.authMethod === 'google' ? 'google' : 'local',
      balanceUsdt: Math.min(10_000_000, Math.max(0, safeNum(user.balances?.USDT, 0))),
      rainBalanceUsdt: Math.min(10_000_000, Math.max(0, safeNum(user.rainBalanceUsdt, 0))),
      bonusBalanceUsdt: Math.min(10_000_000, Math.max(0, safeNum(user.bonusBalanceUsdt, 0))),
      totalDepositedUsd: Math.min(100_000_000, Math.max(0, safeNum(user.totalDepositedUsd, 0))),
      hasDeposited: Boolean(user.hasDeposited || safeNum(user.totalDepositedUsd, 0) > 0),
      erc20Address,
      bep20Address,
      rainWagerRemainingUsd: Math.min(
        10_000_000,
        Math.max(0, safeNum(user.rainWagerRemainingUsd, 0))
      ),
      rainWagerTargetUsd: Math.min(
        10_000_000,
        Math.max(0, safeNum(user.rainWagerTargetUsd, 0))
      ),
      bonusWagerRemainingUsd: Math.min(
        10_000_000,
        Math.max(0, safeNum(user.bonusWagerRemainingUsd, 0))
      ),
      bonusWagerTargetUsd: Math.min(
        10_000_000,
        Math.max(0, safeNum(user.bonusWagerTargetUsd, 0))
      ),
      wagerCompletedUsd: Math.min(100_000_000, Math.max(0, safeNum(user.wagerCompletedUsd, 0))),
      clientSeed,
      nonce: Math.min(100_000_000, Math.max(0, Math.round(safeNum(user.fairness?.nonce, 0)))),
      kycStatus:
        user.kyc?.status && ['unverified', 'verified', 'rejected'].includes(user.kyc.status)
          ? user.kyc.status
          : 'unverified',
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      ...(theme ? { theme } : {}),
      suspended: Boolean(meta ? meta.suspended : user.suspended),
      createdAtMs: safeNum(meta?.createdAtMs || user.createdAt, Date.now()),
    };
    if (user.avatarUrl && user.avatarUrl.length <= 180000) {
      corePayload.avatarUrl = user.avatarUrl;
    }

    const profileHash = stableJsonHash(corePayload, ['updatedAtMs']);
    if (syncedDocFingerprints.get(path) !== profileHash) {
      if (meta && meta.suspended) {
        return;
      }
      if (meta?.existsInDb) {
        await updateDoc(ref, {
          ...corePayload,
          updatedAtMs: Date.now(),
          ...(meta.hasCreatedAt ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        });
        meta.hasCreatedAt = true;
      } else {
        await setDoc(ref, {
          ...corePayload,
          updatedAtMs: Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        playerMetaCache.set(fbUser.uid, {
          existsInDb: true,
          hasCreatedAt: true,
          id: cleanId,
          email: cleanEmail,
          createdAtMs: Number(corePayload.createdAtMs),
          suspended: false,
        });
      }
      syncedDocFingerprints.set(path, profileHash);
    }
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
    console.error('Failed to sync current player to Firestore:', err);
  }

  // Persist any new player transactions directly in /players/{uid}/transactions/{txId}
  if (transactions.length > 0) {
    let knownMap = syncedPlayerTxByUid.get(fbUser.uid);
    if (!knownMap) {
      knownMap = new Map<string, { status?: string; hasCreatedAt: boolean }>();
      try {
        const existingTxSnap = await getDocs(
          query(
            collection(db, 'players', fbUser.uid, 'transactions'),
            orderBy('createdAtMs', 'desc'),
            limit(250)
          )
        );
        existingTxSnap.forEach((docSnap) => {
          const td = docSnap.data();
          knownMap!.set(docSnap.id, {
            status:
              td.status === 'pending' || td.status === 'approved' || td.status === 'rejected'
                ? td.status
                : undefined,
            hasCreatedAt: Boolean(td.createdAt),
          });
        });
        syncedPlayerTxByUid.set(fbUser.uid, knownMap);
      } catch (err) {
        if (isPermissionError(err)) {
          handleFirestoreError(
            err,
            OperationType.LIST,
            `players/${fbUser.uid}/transactions`
          );
        }
        console.error('Failed to list player transactions for Firestore sync:', err);
        return;
      }
    }

    const fbEmailLower = (fbUser.email || user.email || '').trim().toLowerCase();
    const cleanUid = normalizeSafeDocId(fbUser.uid, 'uid');
    const cleanId = normalizeSafeDocId(playerMetaCache.get(fbUser.uid)?.id || user.id, 'usr');
    const isAdminUser =
      fbUser.emailVerified && fbEmailLower === ADMIN_EMAIL_LOWER && Boolean(user.isAdmin);

    for (const tx of transactions.slice(0, 80)) {
      const cleanTxId = normalizeSafeDocId(tx.id, 'tx');
      const txPath = `players/${fbUser.uid}/transactions/${cleanTxId}`;
      let known = knownMap.get(cleanTxId);

      // If more than 250 historical txs exist, verify membership once before attempting create
      if (!known && knownMap.size >= 250) {
        try {
          const probe = await getDoc(doc(db, 'players', fbUser.uid, 'transactions', cleanTxId));
          if (probe.exists()) {
            const td = probe.data();
            known = {
              status:
                td.status === 'pending' || td.status === 'approved' || td.status === 'rejected'
                  ? td.status
                  : undefined,
              hasCreatedAt: Boolean(td.createdAt),
            };
            knownMap.set(cleanTxId, known);
          }
        } catch {
          // Proceed with create check
        }
      }

      if (known) {
        if (!isAdminUser || !tx.status || known.status === tx.status) {
          continue;
        }
      } else if (
        !isAdminUser &&
        (tx.type === 'deposit' || tx.type === 'withdrawal') &&
        tx.status &&
        tx.status !== 'pending'
      ) {
        continue;
      }

      const txRef = doc(db, 'players', fbUser.uid, 'transactions', cleanTxId);
      const baseTxPayload: Record<string, unknown> = {
        id: cleanTxId,
        userId: cleanUid,
        playerId: cleanId,
        type: String(tx.type || 'bet').slice(0, 32) || 'bet',
        currency: 'USDT',
        amount: safeNum(tx.amount, 0),
        usdValue: Math.max(0, safeNum(tx.usdValue, 0)),
        details: String(tx.details || '').slice(0, 500),
        createdAtMs: safeNum(tx.createdAt, Date.now()),
      };
      if (tx.network) baseTxPayload.network = String(tx.network).slice(0, 16);
      if (tx.walletType) baseTxPayload.walletType = String(tx.walletType).slice(0, 16);
      if (tx.status && ['pending', 'approved', 'rejected'].includes(tx.status)) {
        baseTxPayload.status = tx.status;
      }
      if (tx.address) baseTxPayload.address = String(tx.address).slice(0, 140);
      if (tx.txHash) baseTxPayload.txHash = String(tx.txHash).slice(0, 140);
      if (typeof tx.reviewedAt === 'number' && Number.isFinite(tx.reviewedAt)) {
        baseTxPayload.reviewedAtMs = tx.reviewedAt;
      }
      if (tx.reviewedBy) baseTxPayload.reviewedBy = String(tx.reviewedBy).slice(0, 120);
      if (tx.adminNote) baseTxPayload.adminNote = String(tx.adminNote).slice(0, 200);

      try {
        if (known) {
          await updateDoc(txRef, {
            ...baseTxPayload,
            ...(known.hasCreatedAt ? {} : { createdAt: serverTimestamp() }),
            updatedAt: serverTimestamp(),
          });
          knownMap.set(cleanTxId, {
            status: typeof baseTxPayload.status === 'string' ? baseTxPayload.status : known.status,
            hasCreatedAt: true,
          });
        } else {
          await setDoc(txRef, {
            ...baseTxPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          knownMap.set(cleanTxId, {
            status: typeof baseTxPayload.status === 'string' ? baseTxPayload.status : undefined,
            hasCreatedAt: true,
          });
        }
      } catch (err) {
        if (isPermissionError(err)) {
          handleFirestoreError(err, OperationType.WRITE, txPath);
        }
        console.error(`Failed syncing transaction ${txPath}:`, err);
      }
    }
  }
}

export async function pushAdminStateToFirestore(params: {
  rainConfig: RainConfig;
  promoBanners: PromoBannerConfig[];
  depositCurrencies?: DepositCurrencyConfig[];
  cashCodes?: CashCodeRecord[];
  bots: BotUserRow[];
  users: AdminUserRow[];
  transactions: TransactionRecord[];
}): Promise<void> {
  await waitForFirebaseAuthReady();
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || fbUser.email?.toLowerCase() !== ADMIN_EMAIL_LOWER) {
    return;
  }

  try {
    const cfgPayload = {
      rewardPercent: params.rainConfig.rewardPercent,
      minBalanceUsd: params.rainConfig.minBalanceUsd,
      maxClaimUsd: params.rainConfig.maxClaimUsd,
      dropIntervalMinutes: Math.round(params.rainConfig.dropIntervalMinutes),
      claimWindowMinutes: Math.round(params.rainConfig.claimWindowMinutes),
      payoutCurrency: 'USDT',
      autoRainEnabled: Boolean(params.rainConfig.autoRainEnabled),
      wagerRainEnabled: params.rainConfig.wagerRainEnabled !== false,
      wagerRainPotUsd: Number(params.rainConfig.wagerRainPotUsd) || 5,
      wagerRainMinWagerUsd: Math.max(0, Number(params.rainConfig.wagerRainMinWagerUsd ?? 1000)),
      wagerRainMinOdd: Math.max(1.01, Number(params.rainConfig.wagerRainMinOdd ?? 1.2)),
      wagerRainLookbackDays: Math.max(
        1,
        Math.round(Number(params.rainConfig.wagerRainLookbackDays ?? 7))
      ),
      wagerRainIntervalMinutes: Math.max(
        1,
        Math.round(Number(params.rainConfig.wagerRainIntervalMinutes ?? 60))
      ),
      wagerRainJoinWindowMinutes: Math.max(
        1,
        Math.round(Number(params.rainConfig.wagerRainJoinWindowMinutes ?? 5))
      ),
    };
    const cfgHash = stableJsonHash(cfgPayload);
    if (syncedDocFingerprints.get('platform/config') !== cfgHash) {
      await setDoc(doc(db, 'platform', 'config'), {
        ...cfgPayload,
        updatedAt: serverTimestamp(),
      });
      syncedDocFingerprints.set('platform/config', cfgHash);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'platform/config');
  }

  try {
    const existingBannersSnap = await getDocs(query(collection(db, 'promo_banners'), limit(30)));
    const keepBannerIds = new Set(params.promoBanners.map((b) => b.id));
    for (const d of existingBannersSnap.docs) {
      if (!keepBannerIds.has(d.id)) {
        await deleteDoc(d.ref);
        syncedDocFingerprints.delete(`promo_banners/${d.id}`);
      }
    }
    for (const b of params.promoBanners.slice(0, 12)) {
      const existingDoc = existingBannersSnap.docs.find((d) => d.id === b.id);
      const createdAtVal = existingDoc?.data()?.createdAt || serverTimestamp();
      const bPayload = {
        id: normalizeSafeDocId(b.id, 'bnr'),
        enabled: Boolean(b.enabled),
        badge: (b.badge || 'PROMO').slice(0, 32),
        title: (b.title || 'Valence').slice(0, 120),
        subtitle: (b.subtitle || '').slice(0, 220),
        ctaText: (b.ctaText || 'Open').slice(0, 40),
        ctaTarget: b.ctaTarget,
        accentColor: b.accentColor,
      };
      const bHash = stableJsonHash(bPayload);
      if (existingDoc && syncedDocFingerprints.get(`promo_banners/${bPayload.id}`) === bHash) {
        continue;
      }
      await setDoc(doc(db, 'promo_banners', bPayload.id), {
        ...bPayload,
        createdAt: createdAtVal,
        updatedAt: serverTimestamp(),
      });
      syncedDocFingerprints.set(`promo_banners/${bPayload.id}`, bHash);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'promo_banners');
  }

  if (Array.isArray(params.depositCurrencies)) {
    try {
      const existingCurSnap = await getDocs(
        query(collection(db, 'deposit_currencies'), limit(40))
      );
      const keepCurIds = new Set(params.depositCurrencies.map((c) => c.id));
      for (const d of existingCurSnap.docs) {
        if (!keepCurIds.has(d.id)) {
          await deleteDoc(d.ref);
          syncedDocFingerprints.delete(`deposit_currencies/${d.id}`);
        }
      }
      for (const c of params.depositCurrencies.slice(0, 30)) {
        const existingDoc = existingCurSnap.docs.find((d) => d.id === c.id);
        const cPayload = {
          id: normalizeSafeDocId(c.id, 'cur'),
          symbol: c.symbol.toUpperCase().slice(0, 12),
          name: (c.name || c.symbol).slice(0, 40),
          network: c.network.slice(0, 20),
          address: (
            c.address && c.address.length >= 10 ? c.address : DEFAULT_USDT_ADDRESS
          ).slice(0, 140),
          usdRate: Number(c.usdRate) > 0 ? Number(c.usdRate) : 1,
          minDepositUsd: Math.max(0.1, Number(c.minDepositUsd) || 1),
          enabled: Boolean(c.enabled),
          isDefault: Boolean(c.isDefault),
        };
        const cHash = stableJsonHash(cPayload);
        if (existingDoc && syncedDocFingerprints.get(`deposit_currencies/${cPayload.id}`) === cHash) {
          continue;
        }
        await setDoc(doc(db, 'deposit_currencies', cPayload.id), {
          ...cPayload,
          createdAt: existingDoc?.data()?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncedDocFingerprints.set(`deposit_currencies/${cPayload.id}`, cHash);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'deposit_currencies');
    }
  }

  if (Array.isArray(params.cashCodes)) {
    try {
      const existingCodeSnap = await getDocs(query(collection(db, 'cash_codes'), limit(120)));
      const keepCodeIds = new Set(params.cashCodes.map((c) => c.id));
      for (const d of existingCodeSnap.docs) {
        if (!keepCodeIds.has(d.id)) {
          await deleteDoc(d.ref);
          syncedDocFingerprints.delete(`cash_codes/${d.id}`);
        }
      }
      for (const cc of params.cashCodes.slice(0, 100)) {
        const existingDoc = existingCodeSnap.docs.find((d) => d.id === cc.id);
        const ccPayload: Record<string, unknown> = {
          id: normalizeSafeDocId(cc.id, 'cc'),
          code: cc.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24),
          amountUsdt: Math.max(0.01, Number(cc.amountUsdt) || 1),
          maxUses: Math.max(1, Math.round(Number(cc.maxUses) || 1)),
          wagerMultiplier: Math.max(0, Number(cc.wagerMultiplier) || 0),
          ...(cc.note ? { note: cc.note.slice(0, 140) } : {}),
          enabled: Boolean(cc.enabled),
          ...(typeof cc.expiresAt === 'number' ? { expiresAtMs: cc.expiresAt } : {}),
          claimsJson: JSON.stringify((cc.claims || []).slice(0, 200)).slice(0, 32000),
        };
        const ccHash = stableJsonHash(ccPayload);
        if (
          existingDoc &&
          syncedDocFingerprints.get(`cash_codes/${String(ccPayload.id)}`) === ccHash
        ) {
          continue;
        }
        await setDoc(doc(db, 'cash_codes', String(ccPayload.id)), {
          ...ccPayload,
          createdAt: existingDoc?.data()?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncedDocFingerprints.set(`cash_codes/${String(ccPayload.id)}`, ccHash);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'cash_codes');
    }
  }

  try {
    const existingBotsSnap = await getDocs(query(collection(db, 'bots'), limit(50)));
    const keepBotIds = new Set(params.bots.map((b) => b.id));
    for (const d of existingBotsSnap.docs) {
      if (!keepBotIds.has(d.id)) {
        await deleteDoc(d.ref);
        syncedDocFingerprints.delete(`bots/${d.id}`);
      }
    }
    for (const bot of params.bots.slice(0, 30)) {
      const existingDoc = existingBotsSnap.docs.find((d) => d.id === bot.id);
      const botPayload: Record<string, unknown> = {
        id: normalizeSafeDocId(bot.id, 'bot'),
        username: sanitizeUsernameForFirestore(bot.username || 'BotUser'),
        ...(bot.avatarUrl ? { avatarUrl: bot.avatarUrl.slice(0, 4096) } : {}),
        rainAmountUsd: Math.min(1000, Math.max(0, Number(bot.rainAmountUsd) || 0)),
        chatEnabled: Boolean(bot.chatEnabled),
        rainEnabled: Boolean(bot.rainEnabled),
        ...(bot.customPhrases && bot.customPhrases.length > 0
          ? { customPhrases: bot.customPhrases.slice(0, 20).map((p) => String(p).slice(0, 280)) }
          : {}),
      };
      const botHash = stableJsonHash(botPayload);
      if (existingDoc && syncedDocFingerprints.get(`bots/${String(botPayload.id)}`) === botHash) {
        continue;
      }
      await setDoc(doc(db, 'bots', String(botPayload.id)), {
        ...botPayload,
        createdAt: existingDoc?.data()?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedDocFingerprints.set(`bots/${String(botPayload.id)}`, botHash);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bots');
  }

  const userEntries: Array<{ id: string; hash: string; payload: Record<string, unknown> }> = [];
  const userIdToFirebaseUid = new Map<string, string>();
  for (const u of params.users) {
    const cleanId = normalizeSafeDocId(u.id, 'usr');
    const safeUsername = sanitizeUsernameForFirestore(u.username || 'player');
    const cleanEmail = String(u.email || `${cleanId}@valence.local`)
      .trim()
      .toLowerCase()
      .slice(0, 120);
    const rawErc20 = String(u.depositAddresses?.ERC20 || '').trim();
    const rawBep20 = String(u.depositAddresses?.BEP20 || '').trim();
    const erc20Address = (rawErc20.length >= 10 ? rawErc20 : DEFAULT_USDT_ADDRESS).slice(0, 140);
    const bep20Address = (rawBep20.length >= 10 ? rawBep20 : DEFAULT_USDT_ADDRESS).slice(0, 140);
    const clientSeed = (String(u.clientSeed || 'valence').trim() || 'valence').slice(0, 64);

    if (u.firebaseUid && u.firebaseUid.length <= 128) {
      userIdToFirebaseUid.set(cleanId, normalizeSafeDocId(u.firebaseUid, 'uid'));
    }

    const payload: Record<string, unknown> = {
      id: cleanId,
      username: safeUsername,
      email: cleanEmail.length >= 3 ? cleanEmail : `${cleanId}@valence.local`,
      authMethod: u.authMethod === 'google' ? 'google' : 'local',
      isAdmin: Boolean(u.isAdmin),
      suspended: Boolean(u.suspended),
      balanceUsdt: Math.min(10_000_000, Math.max(0, Number(u.balances?.USDT || 0))),
      rainBalanceUsdt: Math.min(10_000_000, Math.max(0, Number(u.rainBalanceUsdt || 0))),
      bonusBalanceUsdt: Math.min(10_000_000, Math.max(0, Number(u.bonusBalanceUsdt || 0))),
      erc20Address,
      bep20Address,
      totalDepositedUsd: Math.min(100_000_000, Math.max(0, Number(u.totalDepositedUsd || 0))),
      hasDeposited: Boolean(u.hasDeposited || u.totalDepositedUsd > 0),
      rainWagerRemainingUsd: Math.min(
        10_000_000,
        Math.max(0, Number(u.rainWagerRemainingUsd || 0))
      ),
      rainWagerTargetUsd: Math.min(10_000_000, Math.max(0, Number(u.rainWagerTargetUsd || 0))),
      bonusWagerRemainingUsd: Math.min(
        10_000_000,
        Math.max(0, Number(u.bonusWagerRemainingUsd || 0))
      ),
      bonusWagerTargetUsd: Math.min(10_000_000, Math.max(0, Number(u.bonusWagerTargetUsd || 0))),
      wagerCompletedUsd: Math.min(100_000_000, Math.max(0, Number(u.wagerCompletedUsd || 0))),
      clientSeed,
      createdAtMs: Number(u.createdAt) || Date.now(),
    };
    if (u.firebaseUid && u.firebaseUid.length <= 128) payload.firebaseUid = u.firebaseUid;
    if (u.passwordHash && u.passwordHash.length <= 256) payload.passwordHash = u.passwordHash;
    if (u.avatarUrl && u.avatarUrl.length <= 180000) payload.avatarUrl = u.avatarUrl;
    if (u.suspensionReason && u.suspensionReason.length > 0) {
      payload.suspensionReason = String(u.suspensionReason).slice(0, 240);
    }
    if (u.kycStatus && ['unverified', 'verified', 'rejected'].includes(u.kycStatus)) {
      payload.kycStatus = u.kycStatus;
    }
    if (typeof u.twoFactorEnabled === 'boolean') {
      payload.twoFactorEnabled = u.twoFactorEnabled;
    }

    const hash = stableJsonHash(payload);
    if (syncedDocFingerprints.get(`admin_users/${cleanId}`) !== hash) {
      userEntries.push({ id: cleanId, hash, payload });
    }

    // Mirror Admin edits (balances, suspension, KYC) back into /players/{firebaseUid} so player self-reads stay current
    if (u.firebaseUid) {
      const fUid = normalizeSafeDocId(u.firebaseUid, 'uid');
      const playerPath = `players/${fUid}`;
      const existingPlayerMeta = playerMetaCache.get(fUid);
      const playerPayload: Record<string, unknown> = {
        uid: fUid,
        id: existingPlayerMeta?.id || cleanId,
        username: safeUsername,
        email: existingPlayerMeta?.email || (payload.email as string),
        authMethod: payload.authMethod,
        balanceUsdt: payload.balanceUsdt,
        rainBalanceUsdt: payload.rainBalanceUsdt,
        bonusBalanceUsdt: payload.bonusBalanceUsdt,
        totalDepositedUsd: payload.totalDepositedUsd,
        hasDeposited: payload.hasDeposited,
        erc20Address,
        bep20Address,
        rainWagerRemainingUsd: payload.rainWagerRemainingUsd,
        rainWagerTargetUsd: payload.rainWagerTargetUsd,
        bonusWagerRemainingUsd: payload.bonusWagerRemainingUsd,
        bonusWagerTargetUsd: payload.bonusWagerTargetUsd,
        wagerCompletedUsd: payload.wagerCompletedUsd,
        clientSeed,
        suspended: Boolean(u.suspended),
        ...(u.suspensionReason ? { suspensionReason: String(u.suspensionReason).slice(0, 240) } : {}),
        ...(u.kycStatus && ['unverified', 'verified', 'rejected'].includes(u.kycStatus)
          ? { kycStatus: u.kycStatus }
          : {}),
        ...(typeof u.twoFactorEnabled === 'boolean'
          ? { twoFactorEnabled: u.twoFactorEnabled }
          : {}),
        ...(u.avatarUrl && u.avatarUrl.length <= 180000 ? { avatarUrl: u.avatarUrl } : {}),
        createdAtMs: Number(existingPlayerMeta?.createdAtMs || u.createdAt) || Date.now(),
      };
      const pHash = stableJsonHash(playerPayload, ['updatedAtMs']);
      if (syncedDocFingerprints.get(playerPath) !== pHash) {
        try {
          const pRef = doc(db, 'players', fUid);
          if (existingPlayerMeta?.existsInDb) {
            await updateDoc(pRef, {
              ...playerPayload,
              updatedAtMs: Date.now(),
              ...(existingPlayerMeta.hasCreatedAt ? {} : { createdAt: serverTimestamp() }),
              updatedAt: serverTimestamp(),
            });
            existingPlayerMeta.hasCreatedAt = true;
            existingPlayerMeta.suspended = Boolean(u.suspended);
          } else {
            const pSnap = await getDoc(pRef);
            if (pSnap.exists()) {
              const pd = pSnap.data();
              playerPayload.id = String(pd.id || cleanId);
              playerPayload.email = String(pd.email || payload.email);
              const hasCreated = Boolean(pd.createdAt);
              await updateDoc(pRef, {
                ...playerPayload,
                updatedAtMs: Date.now(),
                ...(hasCreated ? {} : { createdAt: serverTimestamp() }),
                updatedAt: serverTimestamp(),
              });
              playerMetaCache.set(fUid, {
                existsInDb: true,
                hasCreatedAt: true,
                id: String(playerPayload.id),
                email: String(playerPayload.email),
                createdAtMs: Number(playerPayload.createdAtMs),
                suspended: Boolean(u.suspended),
              });
            } else {
              await setDoc(pRef, {
                ...playerPayload,
                updatedAtMs: Date.now(),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              playerMetaCache.set(fUid, {
                existsInDb: true,
                hasCreatedAt: true,
                id: String(playerPayload.id),
                email: String(playerPayload.email),
                createdAtMs: Number(playerPayload.createdAtMs),
                suspended: Boolean(u.suspended),
              });
            }
          }
          syncedDocFingerprints.set(playerPath, pHash);
        } catch (mirrorErr) {
          console.error(`Mirroring player doc ${playerPath} failed:`, mirrorErr);
        }
      }
    }
  }

  for (let i = 0; i < userEntries.length; i += 200) {
    const chunk = userEntries.slice(i, i + 200);
    try {
      const batch = writeBatch(db);
      for (const entry of chunk) {
        batch.set(doc(db, 'admin_users', entry.id), {
          ...entry.payload,
          updatedAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      for (const entry of chunk) {
        syncedDocFingerprints.set(`admin_users/${entry.id}`, entry.hash);
      }
    } catch {
      for (const entry of chunk) {
        try {
          await setDoc(doc(db, 'admin_users', entry.id), {
            ...entry.payload,
            updatedAtMs: Date.now(),
            updatedAt: serverTimestamp(),
          });
          syncedDocFingerprints.set(`admin_users/${entry.id}`, entry.hash);
        } catch (docErr) {
          console.error(`Firestore sync skipped admin_users/${entry.id}:`, docErr);
        }
      }
    }
  }

  const txEntries: Array<{
    id: string;
    hash: string;
    payload: Record<string, unknown>;
    playerUid?: string;
  }> = [];
  for (const tx of params.transactions.slice(0, 250)) {
    const cleanTxId = normalizeSafeDocId(tx.id, 'tx');
    const cleanUserId = normalizeSafeDocId(tx.userId, 'usr');
    const payload: Record<string, unknown> = {
      id: cleanTxId,
      userId: cleanUserId,
      type: String(tx.type || 'bet').slice(0, 32) || 'bet',
      currency: 'USDT',
      amount: Number(tx.amount) || 0,
      usdValue: Math.max(0, Number(tx.usdValue) || 0),
      details: String(tx.details || '').slice(0, 500),
      createdAtMs: Number(tx.createdAt) || Date.now(),
    };
    if (tx.network) payload.network = String(tx.network).slice(0, 16);
    if (tx.walletType) payload.walletType = String(tx.walletType).slice(0, 16);
    if (tx.status && ['pending', 'approved', 'rejected'].includes(tx.status)) {
      payload.status = tx.status;
    }
    if (tx.address) payload.address = String(tx.address).slice(0, 140);
    if (tx.txHash) payload.txHash = String(tx.txHash).slice(0, 140);
    if (typeof tx.reviewedAt === 'number' && Number.isFinite(tx.reviewedAt)) {
      payload.reviewedAtMs = tx.reviewedAt;
    }
    if (tx.reviewedBy) payload.reviewedBy = String(tx.reviewedBy).slice(0, 120);
    if (tx.adminNote) payload.adminNote = String(tx.adminNote).slice(0, 200);

    const hash = stableJsonHash(payload);
    if (syncedDocFingerprints.get(`admin_transactions/${cleanTxId}`) !== hash) {
      txEntries.push({
        id: cleanTxId,
        hash,
        payload,
        playerUid: userIdToFirebaseUid.get(cleanUserId),
      });
    }
  }

  for (let i = 0; i < txEntries.length; i += 200) {
    const chunk = txEntries.slice(i, i + 200);
    try {
      const batch = writeBatch(db);
      for (const entry of chunk) {
        batch.set(doc(db, 'admin_transactions', entry.id), {
          ...entry.payload,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      for (const entry of chunk) {
        syncedDocFingerprints.set(`admin_transactions/${entry.id}`, entry.hash);
      }
    } catch {
      for (const entry of chunk) {
        try {
          await setDoc(doc(db, 'admin_transactions', entry.id), {
            ...entry.payload,
            updatedAt: serverTimestamp(),
          });
          syncedDocFingerprints.set(`admin_transactions/${entry.id}`, entry.hash);
        } catch (docErr) {
          console.error(`Firestore sync skipped admin_transactions/${entry.id}:`, docErr);
        }
      }
    }

    // Also mirror updated transaction status (e.g. approved/rejected deposits/withdrawals) to player's subcollection
    for (const entry of chunk) {
      if (!entry.playerUid) continue;
      const pTxPath = `players/${entry.playerUid}/transactions/${entry.id}`;
      if (syncedDocFingerprints.get(pTxPath) === entry.hash) continue;
      try {
        const pTxRef = doc(db, 'players', entry.playerUid, 'transactions', entry.id);
        const existingTx = await getDoc(pTxRef);
        if (existingTx.exists()) {
          const hasCreated = Boolean(existingTx.data().createdAt);
          await updateDoc(pTxRef, {
            ...entry.payload,
            userId: entry.playerUid,
            playerId: entry.payload.userId,
            ...(hasCreated ? {} : { createdAt: serverTimestamp() }),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(pTxRef, {
            ...entry.payload,
            userId: entry.playerUid,
            playerId: entry.payload.userId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        syncedDocFingerprints.set(pTxPath, entry.hash);
      } catch (mirrorTxErr) {
        console.error(`Mirroring player tx ${pTxPath} failed:`, mirrorTxErr);
      }
    }
  }
}

export async function pullAdminStateFromFirestore(): Promise<{
  rainConfig: Partial<RainConfig> | null;
  promoBanners: PromoBannerConfig[];
  depositCurrencies: DepositCurrencyConfig[];
  cashCodes: CashCodeRecord[];
  bots: BotUserRow[];
  users: Array<Record<string, unknown>>;
  transactions: Array<Record<string, unknown>>;
} | null> {
  await waitForFirebaseAuthReady();
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || fbUser.email?.toLowerCase() !== ADMIN_EMAIL_LOWER) {
    return null;
  }

  let rainConfig: Partial<RainConfig> | null = null;
  const promoBanners: PromoBannerConfig[] = [];
  const depositCurrencies: DepositCurrencyConfig[] = [];
  const cashCodes: CashCodeRecord[] = [];
  const bots: BotUserRow[] = [];
  const users: Array<Record<string, unknown>> = [];
  const transactions: Array<Record<string, unknown>> = [];

  try {
    const cfgSnap = await getDoc(doc(db, 'platform', 'config'));
    if (cfgSnap.exists()) {
      const d = cfgSnap.data();
      rainConfig = {
        rewardPercent: Number(d.rewardPercent) || 0.3,
        minBalanceUsd: Number(d.minBalanceUsd) || 0.1,
        maxClaimUsd: Number(d.maxClaimUsd) || 1,
        dropIntervalMinutes: Number(d.dropIntervalMinutes) || 60,
        claimWindowMinutes: Number(d.claimWindowMinutes) || 5,
        payoutCurrency: 'USDT',
        autoRainEnabled: Boolean(d.autoRainEnabled),
        wagerRainEnabled: d.wagerRainEnabled !== false,
        wagerRainPotUsd: Number(d.wagerRainPotUsd) > 0 ? Number(d.wagerRainPotUsd) : 5,
        wagerRainMinWagerUsd:
          typeof d.wagerRainMinWagerUsd === 'number' && d.wagerRainMinWagerUsd >= 0
            ? Number(d.wagerRainMinWagerUsd)
            : 1000,
        wagerRainMinOdd: Number(d.wagerRainMinOdd) >= 1.01 ? Number(d.wagerRainMinOdd) : 1.2,
        wagerRainLookbackDays:
          Number(d.wagerRainLookbackDays) >= 1
            ? Math.round(Number(d.wagerRainLookbackDays))
            : 7,
        wagerRainIntervalMinutes:
          Number(d.wagerRainIntervalMinutes) >= 1
            ? Math.round(Number(d.wagerRainIntervalMinutes))
            : 60,
        wagerRainJoinWindowMinutes:
          Number(d.wagerRainJoinWindowMinutes) >= 1
            ? Math.round(Number(d.wagerRainJoinWindowMinutes))
            : 5,
        rates: { USDT: 1 },
      };
    }

    const bannersSnap = await getDocs(query(collection(db, 'promo_banners'), limit(20)));
    bannersSnap.forEach((docSnap) => {
      const d = docSnap.data();
      promoBanners.push({
        id: String(d.id || docSnap.id),
        enabled: Boolean(d.enabled),
        badge: String(d.badge || 'PROMO'),
        title: String(d.title || ''),
        subtitle: String(d.subtitle || ''),
        ctaText: String(d.ctaText || 'Open'),
        ctaTarget: d.ctaTarget === 'rain' || d.ctaTarget === 'games' ? d.ctaTarget : 'wallet',
        accentColor:
          d.accentColor === 'amber'
            ? 'amber'
            : d.accentColor === 'aurora'
              ? 'aurora'
              : 'emerald',
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      });
    });

    const curSnap = await getDocs(query(collection(db, 'deposit_currencies'), limit(40)));
    curSnap.forEach((docSnap) => {
      const d = docSnap.data();
      depositCurrencies.push({
        id: String(d.id || docSnap.id),
        symbol: String(d.symbol || 'USDT'),
        name: String(d.name || d.symbol || 'Tether USD'),
        network: String(d.network || 'ERC20'),
        address: String(d.address || ''),
        usdRate: Number(d.usdRate) > 0 ? Number(d.usdRate) : 1,
        minDepositUsd: Number(d.minDepositUsd) > 0 ? Number(d.minDepositUsd) : 1,
        enabled: d.enabled !== false,
        isDefault: Boolean(d.isDefault),
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      });
    });

    const cashCodeSnap = await getDocs(query(collection(db, 'cash_codes'), limit(120)));
    cashCodeSnap.forEach((docSnap) => {
      const d = docSnap.data();
      let parsedClaims: CashCodeRecord['claims'] = [];
      if (typeof d.claimsJson === 'string') {
        try {
          const parsed = JSON.parse(d.claimsJson);
          if (Array.isArray(parsed)) parsedClaims = parsed;
        } catch {
          parsedClaims = [];
        }
      }
      cashCodes.push({
        id: String(d.id || docSnap.id),
        code: String(d.code || ''),
        amountUsdt: Number(d.amountUsdt) || 1,
        maxUses: Number(d.maxUses) || 1,
        wagerMultiplier: Number(d.wagerMultiplier) || 0,
        note: typeof d.note === 'string' ? d.note : undefined,
        enabled: d.enabled !== false,
        expiresAt: typeof d.expiresAtMs === 'number' ? d.expiresAtMs : null,
        claims: parsedClaims,
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      });
    });

    const botsSnap = await getDocs(query(collection(db, 'bots'), limit(50)));
    botsSnap.forEach((docSnap) => {
      const d = docSnap.data();
      bots.push({
        id: String(d.id || docSnap.id),
        username: String(d.username || ''),
        avatarUrl: typeof d.avatarUrl === 'string' ? d.avatarUrl : undefined,
        rainAmountUsd: Number(d.rainAmountUsd) || 0,
        chatEnabled: Boolean(d.chatEnabled),
        rainEnabled: Boolean(d.rainEnabled),
        customPhrases: Array.isArray(d.customPhrases) ? d.customPhrases : undefined,
        createdAt: toMillis(d.createdAt),
      });
    });

    const usersById = new Map<string, Record<string, unknown>>();
    const emailToId = new Map<string, string>();
    const usersSnap = await getDocs(query(collection(db, 'admin_users'), limit(1000)));
    usersSnap.forEach((docSnap) => {
      const d = docSnap.data();
      const id = String(d.id || docSnap.id);
      const email = String(d.email || '').trim().toLowerCase();
      usersById.set(id, { ...d, id, email });
      if (email) emailToId.set(email, id);
    });

    const txById = new Map<string, Record<string, unknown>>();
    const txSnap = await getDocs(query(collection(db, 'admin_transactions'), limit(500)));
    txSnap.forEach((docSnap) => {
      const d = docSnap.data();
      const id = String(d.id || docSnap.id);
      txById.set(id, d);
    });

    // Merge /players/{uid} (including accounts created or active while Admin was offline!)
    const uidsToFetchTx: Array<{ uid: string; playerId: string }> = [];
    const playersSnap = await getDocs(query(collection(db, 'players'), limit(500)));
    playersSnap.forEach((docSnap) => {
      const p = docSnap.data();
      const pUid = String(p.uid || docSnap.id);
      const pId = String(p.id || pUid);
      const pEmail = String(p.email || '').trim().toLowerCase();
      if (!pId || !pEmail) return;

      const pUpdatedMs = typeof p.updatedAtMs === 'number' ? p.updatedAtMs : toMillis(p.updatedAt);
      const existingKey = usersById.has(pId) ? pId : emailToId.get(pEmail);
      const existing = existingKey ? usersById.get(existingKey) : undefined;
      const existingUpdatedMs = existing
        ? typeof existing.updatedAtMs === 'number'
          ? existing.updatedAtMs
          : toMillis(existing.updatedAt, 0)
        : 0;

      if (!existing) {
        const mergedNew: Record<string, unknown> = {
          id: pId,
          username: p.username,
          email: pEmail,
          authMethod: p.authMethod === 'google' ? 'google' : 'local',
          firebaseUid: pUid,
          avatarUrl: p.avatarUrl,
          isAdmin: pEmail === ADMIN_EMAIL_LOWER,
          suspended: Boolean(p.suspended),
          balanceUsdt: Number(p.balanceUsdt) || 0,
          rainBalanceUsdt: Number(p.rainBalanceUsdt) || 0,
          bonusBalanceUsdt: Number(p.bonusBalanceUsdt) || 0,
          erc20Address: p.erc20Address || DEFAULT_USDT_ADDRESS,
          bep20Address: p.bep20Address || DEFAULT_USDT_ADDRESS,
          totalDepositedUsd: Number(p.totalDepositedUsd) || 0,
          hasDeposited: Boolean(p.hasDeposited || Number(p.totalDepositedUsd) > 0),
          rainWagerRemainingUsd: Number(p.rainWagerRemainingUsd) || 0,
          rainWagerTargetUsd: Number(p.rainWagerTargetUsd) || 0,
          bonusWagerRemainingUsd: Number(p.bonusWagerRemainingUsd) || 0,
          bonusWagerTargetUsd: Number(p.bonusWagerTargetUsd) || 0,
          wagerCompletedUsd: Number(p.wagerCompletedUsd) || 0,
          clientSeed: typeof p.clientSeed === 'string' ? p.clientSeed : 'valence',
          createdAtMs: typeof p.createdAtMs === 'number' ? p.createdAtMs : toMillis(p.createdAt),
          updatedAtMs: pUpdatedMs,
        };
        usersById.set(pId, mergedNew);
        emailToId.set(pEmail, pId);
        uidsToFetchTx.push({ uid: pUid, playerId: pId });
      } else if (pUpdatedMs > existingUpdatedMs) {
        usersById.set(existingKey!, {
          ...existing,
          firebaseUid: existing.firebaseUid || pUid,
          username: p.username || existing.username,
          avatarUrl: p.avatarUrl ?? existing.avatarUrl,
          balanceUsdt: typeof p.balanceUsdt === 'number' ? p.balanceUsdt : existing.balanceUsdt,
          rainBalanceUsdt:
            typeof p.rainBalanceUsdt === 'number' ? p.rainBalanceUsdt : existing.rainBalanceUsdt,
          bonusBalanceUsdt:
            typeof p.bonusBalanceUsdt === 'number' ? p.bonusBalanceUsdt : existing.bonusBalanceUsdt,
          totalDepositedUsd:
            typeof p.totalDepositedUsd === 'number'
              ? p.totalDepositedUsd
              : existing.totalDepositedUsd,
          hasDeposited:
            typeof p.hasDeposited === 'boolean' ? p.hasDeposited : existing.hasDeposited,
          rainWagerRemainingUsd:
            typeof p.rainWagerRemainingUsd === 'number'
              ? p.rainWagerRemainingUsd
              : existing.rainWagerRemainingUsd,
          rainWagerTargetUsd:
            typeof p.rainWagerTargetUsd === 'number'
              ? p.rainWagerTargetUsd
              : existing.rainWagerTargetUsd,
          bonusWagerRemainingUsd:
            typeof p.bonusWagerRemainingUsd === 'number'
              ? p.bonusWagerRemainingUsd
              : existing.bonusWagerRemainingUsd,
          bonusWagerTargetUsd:
            typeof p.bonusWagerTargetUsd === 'number'
              ? p.bonusWagerTargetUsd
              : existing.bonusWagerTargetUsd,
          wagerCompletedUsd:
            typeof p.wagerCompletedUsd === 'number'
              ? p.wagerCompletedUsd
              : existing.wagerCompletedUsd,
          clientSeed: typeof p.clientSeed === 'string' ? p.clientSeed : existing.clientSeed,
          updatedAtMs: pUpdatedMs,
        });
        uidsToFetchTx.push({ uid: pUid, playerId: String(existing.id || pId) });
      }
    });

    // Pull player-owned transactions created while Admin was offline
    for (const target of uidsToFetchTx.slice(0, 60)) {
      try {
        const pTxSnap = await getDocs(
          query(collection(db, 'players', target.uid, 'transactions'), limit(100))
        );
        pTxSnap.forEach((tDoc) => {
          const td = tDoc.data();
          const txId = String(td.id || tDoc.id);
          if (!txById.has(txId)) {
            txById.set(txId, {
              ...td,
              id: txId,
              userId: String(td.playerId || target.playerId),
            });
          }
        });
      } catch (txErr) {
        console.error(`Failed reading transactions for player ${target.uid}:`, txErr);
      }
    }

    users.push(...Array.from(usersById.values()));
    transactions.push(...Array.from(txById.values()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_hydration');
  }

  return { rainConfig, promoBanners, depositCurrencies, cashCodes, bots, users, transactions };
}
