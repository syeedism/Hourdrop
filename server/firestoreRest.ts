import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CoinDropRecord,
  DepositCurrencyConfig,
  PromoBannerConfig,
  RainConfig,
  RainRound,
  TransactionRecord,
  TriviaDropRecord,
} from './types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');

interface FirebaseWebConfig {
  projectId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseWebConfig = {};
try {
  const raw = fs.readFileSync(configPath, 'utf8');
  cachedConfig = JSON.parse(raw) as FirebaseWebConfig;
} catch (err) {
  console.error('Failed to read firebase-applet-config.json:', err);
}

function getFirestoreBaseUrl(): string | null {
  if (!cachedConfig.projectId || !cachedConfig.firestoreDatabaseId || !cachedConfig.apiKey) {
    return null;
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cachedConfig.projectId
  )}/databases/${encodeURIComponent(cachedConfig.firestoreDatabaseId)}/documents`;
}

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string | number;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: unknown;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

function decodeValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val && typeof val.timestampValue === 'string') {
    const ms = Date.parse(val.timestampValue);
    return Number.isFinite(ms) ? ms : Date.now();
  }
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => decodeValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeDoc(doc: FirestoreRestDoc): { docId: string; data: Record<string, unknown> } | null {
  if (!doc || !doc.fields) return null;
  const parts = (doc.name || '').split('/');
  const docId = parts[parts.length - 1] || '';
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    data[k] = decodeValue(v);
  }
  return { docId, data };
}

async function fetchDoc(
  docPath: string,
  bearerToken?: string
): Promise<Record<string, unknown> | null> {
  const base = getFirestoreBaseUrl();
  if (!base || !cachedConfig.apiKey) return null;

  const url = `${base}/${docPath}?key=${encodeURIComponent(cachedConfig.apiKey)}`;
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Firestore REST GET ${docPath} failed (${res.status})`);
  }
  const json = (await res.json()) as FirestoreRestDoc;
  return decodeDoc(json)?.data || null;
}

async function runEnabledCollectionQuery(
  collectionId: string,
  rowLimit: number
): Promise<Array<{ docId: string; data: Record<string, unknown> }>> {
  const base = getFirestoreBaseUrl();
  if (!base || !cachedConfig.apiKey) return [];

  const url = `${base}:runQuery?key=${encodeURIComponent(cachedConfig.apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'enabled' },
            op: 'EQUAL',
            value: { booleanValue: true },
          },
        },
        limit: rowLimit,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore REST query ${collectionId} failed (${res.status})`);
  }
  const rows = (await res.json()) as Array<{ document?: FirestoreRestDoc }>;
  const results: Array<{ docId: string; data: Record<string, unknown> }> = [];
  for (const row of rows) {
    if (!row.document) continue;
    const decoded = decodeDoc(row.document);
    if (decoded) results.push(decoded);
  }
  return results;
}

export interface FirestoreRainState {
  currentRainRound: RainRound | null;
  nextRainAtMs: number;
  rainHistory: RainRound[];
  currentWagerRainRound: RainRound | null;
  nextWagerRainAtMs: number;
  wagerRainHistory: RainRound[];
  coinDrops: CoinDropRecord[];
  triviaDrops: TriviaDropRecord[];
  epochMs: number;
}

export async function fetchPublicPlatformStateFromFirestore(): Promise<{
  rainConfigPatch: Partial<RainConfig> | null;
  rainState: FirestoreRainState | null;
  promoBanners: PromoBannerConfig[];
  depositCurrencies: DepositCurrencyConfig[];
}> {
  let rainConfigPatch: Partial<RainConfig> | null = null;
  let rainState: FirestoreRainState | null = null;
  const promoBanners: PromoBannerConfig[] = [];
  const depositCurrencies: DepositCurrencyConfig[] = [];

  try {
    const d = await fetchDoc('platform/config');
    if (d) {
      rainConfigPatch = {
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
  } catch (err) {
    console.error('Firestore REST platform/config hydration warning:', err);
  }

  try {
    const d = await fetchDoc('platform/rain_state');
    if (d) {
      const parseJson = <T>(raw: unknown, fallback: T): T => {
        if (typeof raw !== 'string' || !raw.trim()) return fallback;
        try {
          return JSON.parse(raw) as T;
        } catch {
          return fallback;
        }
      };
      rainState = {
        currentRainRound: parseJson<RainRound | null>(d.currentRainRoundJson, null),
        nextRainAtMs: Number(d.nextRainAtMs) || 0,
        rainHistory: parseJson<RainRound[]>(d.rainHistoryJson, []),
        currentWagerRainRound: parseJson<RainRound | null>(d.currentWagerRainRoundJson, null),
        nextWagerRainAtMs: Number(d.nextWagerRainAtMs) || 0,
        wagerRainHistory: parseJson<RainRound[]>(d.wagerRainHistoryJson, []),
        coinDrops: parseJson<CoinDropRecord[]>(d.coinDropsJson, []),
        triviaDrops: parseJson<TriviaDropRecord[]>(d.triviaDropsJson, []),
        epochMs: Number(d.epochMs) || 0,
      };
    }
  } catch (err) {
    console.error('Firestore REST platform/rain_state hydration warning:', err);
  }

  try {
    const rows = await runEnabledCollectionQuery('promo_banners', 12);
    for (const { docId, data: d } of rows) {
      promoBanners.push({
        id: String(d.id || docId),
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
        createdAt: Number(d.createdAt) || Date.now(),
        updatedAt: Number(d.updatedAt) || Date.now(),
      });
    }
    promoBanners.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    console.error('Firestore REST promo_banners hydration warning:', err);
  }

  try {
    const rows = await runEnabledCollectionQuery('deposit_currencies', 30);
    for (const { docId, data: d } of rows) {
      depositCurrencies.push({
        id: String(d.id || docId),
        symbol: String(d.symbol || 'USDT'),
        name: String(d.name || d.symbol || 'Tether USD'),
        network: String(d.network || 'ERC20'),
        address: String(d.address || ''),
        usdRate: Number(d.usdRate) > 0 ? Number(d.usdRate) : 1,
        minDepositUsd: Number(d.minDepositUsd) > 0 ? Number(d.minDepositUsd) : 1,
        enabled: true,
        isDefault: Boolean(d.isDefault),
        createdAt: Number(d.createdAt) || Date.now(),
        updatedAt: Number(d.updatedAt) || Date.now(),
      });
    }
    depositCurrencies.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
  } catch (err) {
    console.error('Firestore REST deposit_currencies hydration warning:', err);
  }

  return { rainConfigPatch, rainState, promoBanners, depositCurrencies };
}

export interface FirestorePlayerRecord {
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
  suspended: boolean;
  suspensionReason?: string;
  createdAtMs: number;
  updatedAtMs: number;
  transactions: TransactionRecord[];
}

export async function fetchPlayerFromFirestoreAsUser(
  uid: string,
  idToken: string
): Promise<FirestorePlayerRecord | null> {
  const base = getFirestoreBaseUrl();
  if (!base || !cachedConfig.apiKey || !uid || !idToken) return null;

  const profileData = await fetchDoc(`players/${encodeURIComponent(uid)}`, idToken);
  if (!profileData) return null;

  const cleanId = String(profileData.id || uid);
  const transactions: TransactionRecord[] = [];

  try {
    const txUrl = `${base}/players/${encodeURIComponent(
      uid
    )}/transactions?pageSize=150&key=${encodeURIComponent(cachedConfig.apiKey)}`;
    const txRes = await fetch(txUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (txRes.ok) {
      const txJson = (await txRes.json()) as { documents?: FirestoreRestDoc[] };
      for (const docItem of txJson.documents || []) {
        const decoded = decodeDoc(docItem);
        if (!decoded) continue;
        const t = decoded.data;
        transactions.push({
          id: String(t.id || decoded.docId),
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
          status:
            t.status === 'pending' || t.status === 'approved' || t.status === 'rejected'
              ? t.status
              : undefined,
          address: typeof t.address === 'string' ? t.address : undefined,
          txHash: typeof t.txHash === 'string' ? t.txHash : undefined,
          reviewedAt: typeof t.reviewedAtMs === 'number' ? t.reviewedAtMs : undefined,
          reviewedBy: typeof t.reviewedBy === 'string' ? t.reviewedBy : undefined,
          adminNote: typeof t.adminNote === 'string' ? t.adminNote : undefined,
          createdAt: Number(t.createdAtMs) || Number(t.createdAt) || Date.now(),
        });
      }
      transactions.sort((a, b) => b.createdAt - a.createdAt);
    }
  } catch (err) {
    console.error(`Failed fetching Firestore player transactions for ${uid}:`, err);
  }

  return {
    uid,
    id: cleanId,
    username: String(profileData.username || 'player'),
    email: String(profileData.email || '').trim().toLowerCase(),
    authMethod: profileData.authMethod === 'google' ? 'google' : 'local',
    avatarUrl: typeof profileData.avatarUrl === 'string' ? profileData.avatarUrl : undefined,
    balanceUsdt: Number(profileData.balanceUsdt) || 0,
    rainBalanceUsdt: Number(profileData.rainBalanceUsdt) || 0,
    bonusBalanceUsdt: Number(profileData.bonusBalanceUsdt) || 0,
    totalDepositedUsd: Number(profileData.totalDepositedUsd) || 0,
    hasDeposited: Boolean(
      profileData.hasDeposited || Number(profileData.totalDepositedUsd) > 0
    ),
    erc20Address: String(profileData.erc20Address || ''),
    bep20Address: String(profileData.bep20Address || ''),
    rainWagerRemainingUsd: Number(profileData.rainWagerRemainingUsd) || 0,
    rainWagerTargetUsd: Number(profileData.rainWagerTargetUsd) || 0,
    bonusWagerRemainingUsd: Number(profileData.bonusWagerRemainingUsd) || 0,
    bonusWagerTargetUsd: Number(profileData.bonusWagerTargetUsd) || 0,
    wagerCompletedUsd: Number(profileData.wagerCompletedUsd) || 0,
    clientSeed: typeof profileData.clientSeed === 'string' ? profileData.clientSeed : undefined,
    nonce: typeof profileData.nonce === 'number' ? profileData.nonce : undefined,
    kycStatus:
      profileData.kycStatus === 'verified' || profileData.kycStatus === 'rejected'
        ? profileData.kycStatus
        : 'unverified',
    twoFactorEnabled:
      typeof profileData.twoFactorEnabled === 'boolean'
        ? profileData.twoFactorEnabled
        : undefined,
    suspended: Boolean(profileData.suspended),
    suspensionReason:
      typeof profileData.suspensionReason === 'string'
        ? profileData.suspensionReason
        : undefined,
    createdAtMs: Number(profileData.createdAtMs) || Number(profileData.createdAt) || Date.now(),
    updatedAtMs: Number(profileData.updatedAtMs) || Number(profileData.updatedAt) || Date.now(),
    transactions,
  };
}
