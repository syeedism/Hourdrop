import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  type DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, waitForFirebaseAuthReady } from './firebase';

export interface LegacyFirestoreSummary {
  databaseId: string;
  projectId: string;
  signedInEmail: string | null;
  emailVerified: boolean;
  adminUsersCount: number;
  playersCount: number;
  adminTransactionsCount: number;
  playerTransactionsCount: number;
  supportMessagesCount: number;
  recentBetsCount: number;
  chatMessagesCount: number;
  botsCount: number;
  promoBannersCount: number;
  depositCurrenciesCount: number;
  cashCodesCount: number;
  hasPlatformConfig: boolean;
  hasRainState: boolean;
  totalUsdBalancesPreview: number;
  totalWageredPreview: number;
  warnings: string[];
}

export interface LegacyFirestorePayload {
  summary: LegacyFirestoreSummary;
  adminUsers: Record<string, unknown>[];
  players: Record<string, unknown>[];
  adminTransactions: Record<string, unknown>[];
  playerTransactions: Record<string, unknown>[];
  supportMessages: Record<string, unknown>[];
  recentBets: Record<string, unknown>[];
  chatMessages: Record<string, unknown>[];
  bots: Record<string, unknown>[];
  promoBanners: Record<string, unknown>[];
  depositCurrencies: Record<string, unknown>[];
  cashCodes: Record<string, unknown>[];
  platformConfig: Record<string, unknown> | null;
  rainState: Record<string, unknown> | null;
}

function getLegacyFirestoreDb() {
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return firebaseConfig.firestoreDatabaseId &&
    firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);
}

function serializeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    if (
      'toMillis' in (val as Record<string, unknown>) &&
      typeof (val as { toMillis?: () => number }).toMillis === 'function'
    ) {
      return (val as { toMillis: () => number }).toMillis();
    }
    if (Array.isArray(val)) {
      return val.map(serializeFirestoreValue);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

function serializeDoc(id: string, data: DocumentData): Record<string, unknown> {
  const converted = serializeFirestoreValue(data) as Record<string, unknown>;
  return {
    _docId: id,
    ...converted,
  };
}

export async function readLegacyFirestoreSnapshot(): Promise<LegacyFirestorePayload> {
  await waitForFirebaseAuthReady();
  const currentUser = auth.currentUser;
  const signedInEmail = currentUser?.email ?? null;
  const emailVerified = Boolean(currentUser?.emailVerified);

  if (!currentUser || !signedInEmail) {
    throw new Error(
      'Please sign in with Google (syeedly@gmail.com) first so Firestore allows reading your legacy admin collections.'
    );
  }

  const fs = getLegacyFirestoreDb();
  const warnings: string[] = [];

  async function safeReadCollection(colName: string): Promise<Record<string, unknown>[]> {
    try {
      const snap = await getDocs(collection(fs, colName));
      return snap.docs.map((d) => serializeDoc(d.id, d.data()));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`${colName}: ${msg}`);
      return [];
    }
  }

  async function safeReadDoc(colName: string, docId: string): Promise<Record<string, unknown> | null> {
    try {
      const snap = await getDoc(doc(fs, colName, docId));
      if (!snap.exists()) return null;
      return serializeDoc(snap.id, snap.data());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`${colName}/${docId}: ${msg}`);
      return null;
    }
  }

  const [
    adminUsers,
    players,
    adminTransactions,
    recentBets,
    chatMessages,
    bots,
    promoBanners,
    depositCurrencies,
    cashCodes,
    platformConfig,
    rainState,
  ] = await Promise.all([
    safeReadCollection('admin_users'),
    safeReadCollection('players'),
    safeReadCollection('admin_transactions'),
    safeReadCollection('recent_bets'),
    safeReadCollection('chat_messages'),
    safeReadCollection('bots'),
    safeReadCollection('promo_banners'),
    safeReadCollection('deposit_currencies'),
    safeReadCollection('cash_codes'),
    safeReadDoc('platform', 'config'),
    safeReadDoc('platform', 'rain_state'),
  ]);

  const playerTransactions: Record<string, unknown>[] = [];
  const supportMessages: Record<string, unknown>[] = [];

  // Read per-player subcollections for transactions & support messages
  await Promise.all(
    players.map(async (p) => {
      const uid = String(p.uid || p._docId || '').trim();
      if (!uid) return;
      try {
        const txSnap = await getDocs(collection(fs, 'players', uid, 'transactions'));
        for (const d of txSnap.docs) {
          playerTransactions.push({ ...serializeDoc(d.id, d.data()), _parentUid: uid });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`players/${uid}/transactions: ${msg}`);
      }
      try {
        const supSnap = await getDocs(collection(fs, 'players', uid, 'support_messages'));
        for (const d of supSnap.docs) {
          supportMessages.push({ ...serializeDoc(d.id, d.data()), _parentUid: uid });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`players/${uid}/support_messages: ${msg}`);
      }
    })
  );

  // Compute quick preview totals across unique users
  const seenEmails = new Set<string>();
  let totalUsdBalancesPreview = 0;
  let totalWageredPreview = 0;

  for (const row of [...adminUsers, ...players]) {
    const email = String(row.email || row._docId || '').toLowerCase();
    if (!email || seenEmails.has(email)) continue;
    seenEmails.add(email);
    totalUsdBalancesPreview +=
      Number(row.balanceUsdt || 0) +
      Number(row.rainBalanceUsdt || 0) +
      Number(row.bonusBalanceUsdt || 0);
    totalWageredPreview += Number(row.wagerCompletedUsd || 0);
  }

  return {
    summary: {
      databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
      projectId: firebaseConfig.projectId || '',
      signedInEmail,
      emailVerified,
      adminUsersCount: adminUsers.length,
      playersCount: players.length,
      adminTransactionsCount: adminTransactions.length,
      playerTransactionsCount: playerTransactions.length,
      supportMessagesCount: supportMessages.length,
      recentBetsCount: recentBets.length,
      chatMessagesCount: chatMessages.length,
      botsCount: bots.length,
      promoBannersCount: promoBanners.length,
      depositCurrenciesCount: depositCurrencies.length,
      cashCodesCount: cashCodes.length,
      hasPlatformConfig: Boolean(platformConfig),
      hasRainState: Boolean(rainState),
      totalUsdBalancesPreview: Number(totalUsdBalancesPreview.toFixed(2)),
      totalWageredPreview: Number(totalWageredPreview.toFixed(2)),
      warnings,
    },
    adminUsers,
    players,
    adminTransactions,
    playerTransactions,
    supportMessages,
    recentBets,
    chatMessages,
    bots,
    promoBanners,
    depositCurrencies,
    cashCodes,
    platformConfig,
    rainState,
  };
}
