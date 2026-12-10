import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type {
  BotUserRecord,
  Currency,
  DepositCurrencyConfig,
  PromoBannerConfig,
  RainRound,
  StoreState,
  TransactionRecord,
  TriviaDropRecord,
  UserRecord,
  WalletBalances,
} from './types.ts';
import {
  DEFAULT_USDT_DEPOSIT_ADDRESS,
  generateClientSeed,
  generateDepositAddresses,
  generateServerSeed,
  sha256Hex,
} from './cryptoUtils.ts';
import { fetchPublicPlatformStateFromFirestore } from './firestoreRest.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const STORE_PATH = path.join(DATA_DIR, 'valence-store.json');

export const ADMIN_EMAIL = 'syeedly@gmail.com';
export const SERVER_BOOT_ID = `boot_${crypto.randomUUID().slice(0, 12)}`;

export const DEFAULT_PROMO_BANNER_ID = 'bnr_valence_wallet_first';

export const DEFAULT_USDT_ERC20_ID = 'depcur_usdt_erc20';
export const DEFAULT_USDT_BEP20_ID = 'depcur_usdt_bep20';
const PREVIOUS_DEFAULT_USDT_ADDRESS = '0xb4699ce31109b39dc5c90c1e14d85dbaaeeefe87';

export function createDefaultDepositCurrencies(now = Date.now()): DepositCurrencyConfig[] {
  return [
    {
      id: DEFAULT_USDT_ERC20_ID,
      symbol: 'USDT',
      name: 'Tether USD',
      network: 'ERC20',
      address: DEFAULT_USDT_DEPOSIT_ADDRESS,
      usdRate: 1,
      minDepositUsd: 1,
      enabled: true,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: DEFAULT_USDT_BEP20_ID,
      symbol: 'USDT',
      name: 'Tether USD',
      network: 'BEP20',
      address: DEFAULT_USDT_DEPOSIT_ADDRESS,
      usdRate: 1,
      minDepositUsd: 1,
      enabled: true,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function ensureDefaultDepositCurrencies(
  list?: DepositCurrencyConfig[],
  now = Date.now()
): DepositCurrencyConfig[] {
  const existing = Array.isArray(list) ? [...list] : [];
  const defaults = createDefaultDepositCurrencies(now);
  const byId = new Set(existing.map((c) => c.id));
  const missingDefaults = defaults.filter((d) => !byId.has(d.id));
  const combined = [...missingDefaults, ...existing];
  // Ensure default entries stay flagged as isDefault and keep defaults first if just seeded
  return combined.map((c) => {
    if (c.id === DEFAULT_USDT_ERC20_ID || c.id === DEFAULT_USDT_BEP20_ID) {
      return { ...c, isDefault: true };
    }
    return c;
  });
}

export function createDefaultPromoBanner(now = Date.now()): PromoBannerConfig {
  return {
    id: DEFAULT_PROMO_BANNER_ID,
    enabled: true,
    badge: 'ZERO-WAGER WALLET · ERC20 & BEP20',
    title: 'This is more wallet than casino',
    subtitle:
      'No wagering on deposited funds — withdraw Main Wallet USDT anytime, plus separate Rain & Bonus wallets.',
    ctaText: 'Open 3-Wallet Vault',
    ctaTarget: 'wallet',
    accentColor: 'aurora',
    createdAt: now,
    updatedAt: now,
  };
}

const DEFAULT_BOT_USERNAMES = [
  'CryptoKoi',
  'VelvetAce',
  'NovaMint',
  'Solstice99',
  'AmberVault',
  'BitNomad',
  'LunaSpade',
  'JadeMiner',
  'TetherKing',
  'MidasFold',
  'PixelDice',
  'ZeroLag',
  'Vortex21',
  'MintyFresh',
  'BeaconX',
  'Kestrel77',
  'AtlasGrid',
  'CobaltGem',
  'PrismRoll',
  'ZenithBet',
  'SaffronAce',
  'OrbitUSDT',
  'EchoTower',
  'FlintLock',
  'RubyBanco',
  'Breeze20',
  'CipherNine',
  'OpalStack',
  'PulseEdge',
  'Vector88',
];

function makeSvgAvatar(bg: string, accent: string, hair: string, skin: string, accessory: 'visor' | 'crown' | 'headphones' | 'shades' | 'halo'): string {
  const acc =
    accessory === 'visor'
      ? `<rect x="20" y="34" width="40" height="10" rx="5" fill="${accent}" opacity="0.92"/>`
      : accessory === 'crown'
        ? `<path d="M24 22 L30 12 L40 20 L50 12 L56 22 Z" fill="#fbbf24"/>`
        : accessory === 'headphones'
          ? `<path d="M16 40 C16 20 64 20 64 40" stroke="${accent}" stroke-width="5" fill="none"/><rect x="11" y="34" width="8" height="16" rx="4" fill="${accent}"/><rect x="61" y="34" width="8" height="16" rx="4" fill="${accent}"/>`
          : accessory === 'shades'
            ? `<rect x="22" y="35" width="15" height="9" rx="3" fill="#0f172a"/><rect x="43" y="35" width="15" height="9" rx="3" fill="#0f172a"/><line x1="37" y1="39" x2="43" y2="39" stroke="${accent}" stroke-width="2.5"/>`
            : `<ellipse cx="40" cy="14" rx="16" ry="4" fill="none" stroke="#38bdf8" stroke-width="3"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="20" fill="${bg}"/><circle cx="62" cy="18" r="22" fill="${accent}" opacity="0.18"/><path d="M16 80 C16 61 64 61 64 80 Z" fill="${accent}"/><circle cx="40" cy="40" r="18" fill="${skin}"/><path d="M22 36 C22 21 58 21 58 36 C52 28 28 28 22 36 Z" fill="${hair}"/><circle cx="33" cy="40" r="2.6" fill="#0f172a"/><circle cx="47" cy="40" r="2.6" fill="#0f172a"/><path d="M35 49 Q40 53 45 49" stroke="#0f172a" stroke-width="2.2" fill="none" stroke-linecap="round"/>${acc}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const BOT_AVATAR_POOL: string[] = [
  '/avatars/bot_fox.jpg',
  '/avatars/bot_owl.jpg',
  '/avatars/bot_tiger.jpg',
  '/avatars/bot_wolf.jpg',
  '/avatars/bot_astronaut.jpg',
  makeSvgAvatar('#0f172a', '#10b981', '#065f46', '#fde68a', 'visor'),
  makeSvgAvatar('#1e1b4b', '#a855f7', '#4c1d95', '#fed7aa', 'headphones'),
  makeSvgAvatar('#172554', '#06b6d4', '#0e7490', '#fce7f3', 'shades'),
  makeSvgAvatar('#2e1065', '#f59e0b', '#78350f', '#fde68a', 'crown'),
  makeSvgAvatar('#064e3b', '#38bdf8', '#1e293b', '#ffedd5', 'halo'),
];

export function pickRandomBotAvatar(): string {
  return BOT_AVATAR_POOL[Math.floor(Math.random() * BOT_AVATAR_POOL.length)];
}

export function randomBotRainAmount(): number {
  return Number((0.2 + Math.random() * 0.5).toFixed(2));
}

function seedMissingDefaultBots(
  existingBots: Record<string, BotUserRecord>,
  takenUsernames: Set<string>,
  now = Date.now()
): Record<string, BotUserRecord> {
  const result = { ...existingBots };
  const existingNames = new Set(
    Object.values(result).map((b) => b.username.toLowerCase())
  );
  let count = Object.keys(result).length;
  for (let i = 0; i < DEFAULT_BOT_USERNAMES.length && count < 30; i++) {
    const name = DEFAULT_BOT_USERNAMES[i];
    const lower = name.toLowerCase();
    if (existingNames.has(lower) || takenUsernames.has(lower)) continue;
    const id = `bot_seed_${String(i + 1).padStart(2, '0')}`;
    if (result[id]) continue;
    result[id] = {
      id,
      username: name,
      avatarUrl: BOT_AVATAR_POOL[i % BOT_AVATAR_POOL.length],
      rainAmountUsd: randomBotRainAmount(),
      chatEnabled: true,
      rainEnabled: true,
      createdAt: now - (30 - i) * 60_000,
    };
    existingNames.add(lower);
    count++;
  }
  return result;
}

function createInitialStore(): StoreState {
  const now = Date.now();
  const roundId = `RND-${Math.floor(now / 1000)}`;
  const wagerRoundId = `WGR-${Math.floor(now / 1000)}`;
  const claimWindowMinutes = 5;
  const dropIntervalMinutes = 60;
  const initialRound: RainRound = {
    roundId,
    rainType: 'balance',
    status: 'LIVE',
    startedAt: now,
    endsAt: now + dropIntervalMinutes * 60_000,
    joinWindowMinutes: claimWindowMinutes,
    rewardPercent: 0.3,
    minBalanceUsd: 0.1,
    maxClaimUsd: 1,
    payoutCurrency: 'USDT',
    participants: [],
    claims: [],
    totalUsdDistributed: 0,
    totalCryptoDistributed: 0,
  };

  const botsMap = seedMissingDefaultBots({}, new Set(), now);
  const rainBotTarget = 10 + Math.floor(Math.random() * 6);
  const selectedBalanceBotIds = Object.values(botsMap)
    .filter((b) => b.rainEnabled)
    .sort(() => Math.random() - 0.5)
    .slice(0, rainBotTarget)
    .map((b) => b.id);
  initialRound.botJoinTargetCount = rainBotTarget;
  initialRound.selectedBotIds = selectedBalanceBotIds;

  const wagerBotTarget = 10 + Math.floor(Math.random() * 6);
  const selectedBotIds = Object.values(botsMap)
    .filter((b) => b.rainEnabled)
    .sort(() => Math.random() - 0.5)
    .slice(0, wagerBotTarget)
    .map((b) => b.id);

  const initialWagerRound: RainRound = {
    roundId: wagerRoundId,
    rainType: 'wager',
    status: 'LIVE',
    startedAt: now,
    endsAt: now + 60 * 60_000,
    joinWindowMinutes: 5,
    rewardPercent: 0,
    minBalanceUsd: 0,
    maxClaimUsd: 5,
    wagerPotUsd: 5,
    minWagerUsd: 1000,
    minOdd: 1.2,
    lookbackDays: 7,
    botJoinTargetCount: wagerBotTarget,
    selectedBotIds,
    payoutCurrency: 'USDT',
    participants: [],
    claims: [],
    totalUsdDistributed: 0,
    totalCryptoDistributed: 0,
  };

  return {
    users: {},
    bots: botsMap,
    emailIndex: {},
    usernameIndex: {},
    kycDocumentHashes: {},
    transactions: [],
    bets: [],
    chatMessages: [
      {
        id: `msg-${crypto.randomUUID()}`,
        userId: 'rainbot',
        username: 'Rainbot',
        type: 'rainbot_live',
        text: `Hourly Rain Round ${roundId} is now LIVE! Hold at least $0.10 USDT in Main Wallet and click "Join Rain" in the last 5 minutes before the drop — rewards credit directly to your separate Rain Wallet.`,
        meta: {
          roundId,
          rainType: 'balance',
          rewardPercent: 0.3,
          minBalanceUsd: 0.1,
          maxClaimUsd: 1,
          payoutCurrency: 'USDT',
        },
        createdAt: now,
      },
    ],
    pinnedChatMessageId: null,
    supportMessages: [],
    rainConfig: {
      rewardPercent: 0.3,
      minBalanceUsd: 0.1,
      maxClaimUsd: 1,
      dropIntervalMinutes,
      claimWindowMinutes,
      payoutCurrency: 'USDT',
      autoRainEnabled: true,
      wagerRainEnabled: true,
      wagerRainPotUsd: 5,
      wagerRainMinWagerUsd: 1000,
      wagerRainMinOdd: 1.2,
      wagerRainLookbackDays: 7,
      wagerRainIntervalMinutes: 60,
      wagerRainJoinWindowMinutes: 5,
      rates: {
        USDT: 1,
      },
    },
    promoBanners: [createDefaultPromoBanner(now)],
    depositCurrencies: createDefaultDepositCurrencies(now),
    cashCodes: [],
    coinDrops: [],
    triviaDrops: [],
    defaultPromoSeeded: true,
    defaultBotsSeeded: true,
    rainCycleV2Migrated: true,
    defaultUsdtAddressV2Migrated: true,
    wagerRainSeeded: true,
    currentRainRound: initialRound,
    nextRainAt: now + dropIntervalMinutes * 60_000,
    rainHistory: [],
    currentWagerRainRound: initialWagerRound,
    nextWagerRainAt: now + 60 * 60_000,
    wagerRainHistory: [],
    adminLogs: [],
  };
}

let storeRestoredFromDisk = false;

function loadStore(): StoreState {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreState & {
        promoBanner?: Partial<PromoBannerConfig>;
        rainConfig?: {
          rates?: { BTC?: number; ETH?: number; USDT?: number };
          payoutCurrency?: string;
          maxClaimUsd?: number;
        };
      };
      if (parsed && typeof parsed === 'object' && parsed.users) {
        const legacyRates = parsed.rainConfig?.rates || {};
        const btcRate = typeof legacyRates.BTC === 'number' && legacyRates.BTC > 0 ? legacyRates.BTC : 94500;
        const ethRate = typeof legacyRates.ETH === 'number' && legacyRates.ETH > 0 ? legacyRates.ETH : 3420;

        if (!parsed.bots) {
          parsed.bots = {};
        }
        if (!Array.isArray(parsed.supportMessages)) {
          parsed.supportMessages = [];
        }
        if (parsed.pinnedChatMessageId === undefined) {
          parsed.pinnedChatMessageId = null;
        }
        if (parsed.rainConfig) {
          if (parsed.rainConfig.maxClaimUsd == null) {
            parsed.rainConfig.maxClaimUsd = 1;
          }
          if (!parsed.rainCycleV2Migrated) {
            if (parsed.rainConfig.claimWindowMinutes === 15) {
              parsed.rainConfig.claimWindowMinutes = 5;
            }
            if (!parsed.rainConfig.dropIntervalMinutes || parsed.rainConfig.dropIntervalMinutes < 1) {
              parsed.rainConfig.dropIntervalMinutes = 60;
            }
            parsed.rainCycleV2Migrated = true;
          }
          parsed.rainConfig.payoutCurrency = 'USDT';
          parsed.rainConfig.rates = { USDT: 1 };
          if (typeof parsed.rainConfig.wagerRainEnabled !== 'boolean') {
            parsed.rainConfig.wagerRainEnabled = true;
          }
          if (!Number.isFinite(parsed.rainConfig.wagerRainPotUsd) || parsed.rainConfig.wagerRainPotUsd <= 0) {
            parsed.rainConfig.wagerRainPotUsd = 5;
          }
          if (!Number.isFinite(parsed.rainConfig.wagerRainMinWagerUsd) || parsed.rainConfig.wagerRainMinWagerUsd < 0) {
            parsed.rainConfig.wagerRainMinWagerUsd = 1000;
          }
          if (!Number.isFinite(parsed.rainConfig.wagerRainMinOdd) || parsed.rainConfig.wagerRainMinOdd < 1.01) {
            parsed.rainConfig.wagerRainMinOdd = 1.2;
          }
          if (!Number.isFinite(parsed.rainConfig.wagerRainLookbackDays) || parsed.rainConfig.wagerRainLookbackDays < 1) {
            parsed.rainConfig.wagerRainLookbackDays = 7;
          }
          if (!Number.isFinite(parsed.rainConfig.wagerRainIntervalMinutes) || parsed.rainConfig.wagerRainIntervalMinutes < 1) {
            parsed.rainConfig.wagerRainIntervalMinutes = 60;
          }
          if (!Number.isFinite(parsed.rainConfig.wagerRainJoinWindowMinutes) || parsed.rainConfig.wagerRainJoinWindowMinutes < 1) {
            parsed.rainConfig.wagerRainJoinWindowMinutes = 5;
          }
        }
        if (parsed.currentRainRound) {
          parsed.currentRainRound.rainType = parsed.currentRainRound.rainType || 'balance';
          if (parsed.currentRainRound.maxClaimUsd == null) {
            parsed.currentRainRound.maxClaimUsd = parsed.rainConfig?.maxClaimUsd ?? 1;
          }
          parsed.currentRainRound.payoutCurrency = 'USDT';
          if (!Array.isArray(parsed.currentRainRound.participants)) {
            parsed.currentRainRound.participants = [];
          }
          if (parsed.currentRainRound.joinWindowMinutes == null) {
            parsed.currentRainRound.joinWindowMinutes =
              parsed.rainConfig?.claimWindowMinutes ?? 5;
          }
        }
        if (Array.isArray(parsed.rainHistory)) {
          for (const r of parsed.rainHistory) {
            r.rainType = r.rainType || 'balance';
            r.payoutCurrency = 'USDT';
            if (!Array.isArray(r.participants)) {
              r.participants = [];
            }
          }
        }
        if (!Array.isArray(parsed.wagerRainHistory)) {
          parsed.wagerRainHistory = [];
        }
        for (const r of parsed.wagerRainHistory) {
          r.rainType = 'wager';
          r.payoutCurrency = 'USDT';
          if (!Array.isArray(r.participants)) r.participants = [];
        }
        if (!Array.isArray(parsed.cashCodes)) {
          parsed.cashCodes = [];
        }
        if (!Array.isArray(parsed.coinDrops)) {
          parsed.coinDrops = [];
        }
        if (!Array.isArray(parsed.triviaDrops)) {
          parsed.triviaDrops = [];
        }

        // Migrate single promoBanner -> promoBanners array
        if (!Array.isArray(parsed.promoBanners)) {
          parsed.promoBanners = [];
          if (parsed.promoBanner && parsed.promoBanner.enabled && parsed.promoBanner.title) {
            parsed.promoBanners.push({
              id: `bnr_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
              enabled: true,
              badge: parsed.promoBanner.badge || 'DEPOSIT BONUS',
              title: parsed.promoBanner.title,
              subtitle: parsed.promoBanner.subtitle || '',
              ctaText: parsed.promoBanner.ctaText || 'Deposit Now',
              ctaTarget: parsed.promoBanner.ctaTarget || 'wallet',
              accentColor:
                parsed.promoBanner.accentColor === 'aurora'
                  ? 'aurora'
                  : parsed.promoBanner.accentColor === 'amber'
                  ? 'amber'
                  : 'emerald',
              createdAt: parsed.promoBanner.updatedAt || Date.now(),
              updatedAt: parsed.promoBanner.updatedAt || Date.now(),
            });
          }
        }
        delete parsed.promoBanner;

        if (!parsed.defaultPromoSeeded && parsed.promoBanners.length === 0) {
          parsed.promoBanners.unshift(createDefaultPromoBanner(Date.now()));
        }
        parsed.defaultPromoSeeded = true;

        if (!parsed.defaultBotsSeeded) {
          const takenNames = new Set(Object.keys(parsed.usernameIndex || {}));
          parsed.bots = seedMissingDefaultBots(parsed.bots || {}, takenNames, Date.now());
          parsed.defaultBotsSeeded = true;
        }

        // Backfill missing bot avatars across bots, recent chat messages, and rain records
        let botAvatarIdx = 0;
        for (const bot of Object.values(parsed.bots || {})) {
          if (!bot.avatarUrl) {
            bot.avatarUrl = BOT_AVATAR_POOL[botAvatarIdx % BOT_AVATAR_POOL.length];
          }
          botAvatarIdx++;
        }
        for (const m of parsed.chatMessages || []) {
          if (!m.avatarUrl && parsed.bots?.[m.userId]?.avatarUrl) {
            m.avatarUrl = parsed.bots[m.userId].avatarUrl;
          }
        }
        for (const rnd of [
          parsed.currentRainRound,
          parsed.currentWagerRainRound,
          ...(parsed.rainHistory || []),
          ...(parsed.wagerRainHistory || []),
        ]) {
          if (!rnd) continue;
          for (const p of rnd.participants || []) {
            if (!p.avatarUrl && p.isBot && parsed.bots?.[p.userId]?.avatarUrl) {
              p.avatarUrl = parsed.bots[p.userId].avatarUrl;
            }
          }
          for (const c of rnd.claims || []) {
            if (!c.avatarUrl && parsed.bots?.[c.userId]?.avatarUrl) {
              c.avatarUrl = parsed.bots[c.userId].avatarUrl;
            }
          }
        }

        parsed.depositCurrencies = ensureDefaultDepositCurrencies(parsed.depositCurrencies, Date.now());
        if (!parsed.defaultUsdtAddressV2Migrated) {
          for (const c of parsed.depositCurrencies) {
            if (
              (c.id === DEFAULT_USDT_ERC20_ID || c.id === DEFAULT_USDT_BEP20_ID) &&
              (!c.address || c.address.toLowerCase() === PREVIOUS_DEFAULT_USDT_ADDRESS.toLowerCase())
            ) {
              c.address = DEFAULT_USDT_DEPOSIT_ADDRESS;
              c.updatedAt = Date.now();
            }
          }
        }

        // Migrate users to 3 separate USDT wallets: main, rain, bonus + ERC20/BEP20 deposit addresses
        for (const u of Object.values(parsed.users)) {
          const legacyBal = u.balances as unknown as { BTC?: number; ETH?: number; USDT?: number };
          const convertedUsdt =
            (legacyBal?.USDT || 0) +
            (legacyBal?.BTC || 0) * btcRate +
            (legacyBal?.ETH || 0) * ethRate;
          u.balances = { USDT: roundCrypto('USDT', convertedUsdt) };
          u.rainBalanceUsdt = roundCrypto('USDT', u.rainBalanceUsdt ?? 0);
          u.bonusBalanceUsdt = roundCrypto('USDT', u.bonusBalanceUsdt ?? 0);

          const legacyAddrs = u.depositAddresses as unknown as {
            ERC20?: string;
            BEP20?: string;
            USDT?: string;
          };
          const oldAutoUsdt = `0x${sha256Hex(`valence-usdt:${u.id}`).slice(0, 40)}`;
          const oldAutoErc20 = `0x${sha256Hex(`valence-erc20:${u.id}`).slice(0, 40)}`;
          const oldAutoBep20 = `0x${sha256Hex(`valence-bep20:${u.id}`).slice(0, 40)}`;
          const currentErc20 = legacyAddrs?.ERC20 || legacyAddrs?.USDT;
          const currentBep20 = legacyAddrs?.BEP20 || legacyAddrs?.USDT;
          const isOldDefaultErc20 =
            !currentErc20 ||
            currentErc20 === oldAutoErc20 ||
            currentErc20 === oldAutoUsdt ||
            (!parsed.defaultUsdtAddressV2Migrated &&
              currentErc20.toLowerCase() === PREVIOUS_DEFAULT_USDT_ADDRESS.toLowerCase());
          const isOldDefaultBep20 =
            !currentBep20 ||
            currentBep20 === oldAutoBep20 ||
            currentBep20 === oldAutoUsdt ||
            (!parsed.defaultUsdtAddressV2Migrated &&
              currentBep20.toLowerCase() === PREVIOUS_DEFAULT_USDT_ADDRESS.toLowerCase());
          u.depositAddresses = {
            ERC20: isOldDefaultErc20 ? DEFAULT_USDT_DEPOSIT_ADDRESS : currentErc20,
            BEP20: isOldDefaultBep20 ? DEFAULT_USDT_DEPOSIT_ADDRESS : currentBep20,
          };

          // Deposited balances have no wager requirement
          u.depositWagerRemainingUsd = 0;
          u.rainWagerRemainingUsd = u.rainWagerRemainingUsd ?? 0;
          u.rainWagerTargetUsd = Math.max(
            u.rainWagerTargetUsd ?? 0,
            u.rainWagerRemainingUsd
          );
          u.bonusWagerRemainingUsd = u.bonusWagerRemainingUsd ?? 0;
          u.bonusWagerTargetUsd = Math.max(
            u.bonusWagerTargetUsd ?? 0,
            u.bonusWagerRemainingUsd
          );
          u.wagerCompletedUsd = u.wagerCompletedUsd ?? 0;

          if (u.activeMines) {
            u.activeMines.currency = 'USDT';
            u.activeMines.walletType = u.activeMines.walletType || 'main';
          }
          if (u.activeTower) {
            u.activeTower.currency = 'USDT';
            u.activeTower.walletType = u.activeTower.walletType || 'main';
          }
          if (u.activeBlackjack) {
            u.activeBlackjack.currency = 'USDT';
            u.activeBlackjack.walletType = u.activeBlackjack.walletType || 'main';
          }
        }

        // Normalize legacy transaction currency labels safely
        for (const tx of parsed.transactions || []) {
          if ((tx.currency as string) !== 'USDT') {
            tx.currency = 'USDT';
          }
        }
        for (const bet of parsed.bets || []) {
          if ((bet.currency as string) !== 'USDT') {
            bet.currency = 'USDT';
          }
          bet.walletType = bet.walletType || 'main';
        }

        // Seed wagerLedger from recent bets if user has no ledger yet
        const thirtyDaysAgo = Date.now() - 31 * 86_400_000;
        for (const u of Object.values(parsed.users)) {
          if (!Array.isArray(u.wagerLedger)) {
            const recentUserBets = (parsed.bets || []).filter(
              (b) => b.userId === u.id && b.createdAt >= thirtyDaysAgo && b.qualifiesForWager !== false
            );
            u.wagerLedger = recentUserBets.map((b) => ({
              amountUsd: Number(b.betUsd || 0),
              odd: b.multiplier >= 1.2 ? b.multiplier : 1.2,
              at: b.createdAt,
            }));
          } else {
            u.wagerLedger = u.wagerLedger.filter((e) => e && e.at >= thirtyDaysAgo);
          }
        }

        if (!parsed.wagerRainSeeded) {
          const nowTs = Date.now();
          const wIntMin = Math.max(1, Math.round(parsed.rainConfig?.wagerRainIntervalMinutes || 60));
          const wJoinMin = Math.min(wIntMin, Math.max(1, Math.round(parsed.rainConfig?.wagerRainJoinWindowMinutes || 5)));
          const botTarget = 10 + Math.floor(Math.random() * 6);
          const selIds = Object.values(parsed.bots || {})
            .filter((b) => b.rainEnabled)
            .sort(() => Math.random() - 0.5)
            .slice(0, botTarget)
            .map((b) => b.id);
          parsed.currentWagerRainRound = {
            roundId: `WGR-${Math.floor(nowTs / 1000)}`,
            rainType: 'wager',
            status: 'LIVE',
            startedAt: nowTs,
            endsAt: nowTs + wIntMin * 60_000,
            joinWindowMinutes: wJoinMin,
            rewardPercent: 0,
            minBalanceUsd: 0,
            maxClaimUsd: parsed.rainConfig?.wagerRainPotUsd ?? 5,
            wagerPotUsd: parsed.rainConfig?.wagerRainPotUsd ?? 5,
            minWagerUsd: parsed.rainConfig?.wagerRainMinWagerUsd ?? 1000,
            minOdd: parsed.rainConfig?.wagerRainMinOdd ?? 1.2,
            lookbackDays: parsed.rainConfig?.wagerRainLookbackDays ?? 7,
            botJoinTargetCount: botTarget,
            selectedBotIds: selIds,
            payoutCurrency: 'USDT',
            participants: [],
            claims: [],
            totalUsdDistributed: 0,
            totalCryptoDistributed: 0,
          };
          parsed.nextWagerRainAt = parsed.currentWagerRainRound.endsAt;
          parsed.wagerRainSeeded = true;
        }

        parsed.defaultUsdtAddressV2Migrated = true;
        storeRestoredFromDisk = true;
        persistStoreImmediate(parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to read store, initializing fresh state:', err);
  }
  storeRestoredFromDisk = false;
  const initial = createInitialStore();
  persistStoreImmediate(initial);
  return initial;
}

function persistStoreImmediate(state: StoreState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export const store: StoreState = loadStore();

export async function hydratePublicStoreFromFirestore(): Promise<void> {
  try {
    const publicState = await fetchPublicPlatformStateFromFirestore();
    let changed = false;

    if (publicState.rainConfigPatch) {
      store.rainConfig = {
        ...store.rainConfig,
        ...publicState.rainConfigPatch,
        payoutCurrency: 'USDT',
        rates: { USDT: 1 },
      };
      changed = true;
    }

    if (publicState.promoBanners.length > 0 && !storeRestoredFromDisk) {
      store.promoBanners = publicState.promoBanners;
      changed = true;
    }

    if (publicState.depositCurrencies.length > 0 && !storeRestoredFromDisk) {
      store.depositCurrencies = ensureDefaultDepositCurrencies(publicState.depositCurrencies);
      changed = true;
    }

    if (publicState.rainState && !storeRestoredFromDisk) {
      const rs = publicState.rainState;
      const now = Date.now();
      if (Array.isArray(rs.rainHistory) && rs.rainHistory.length > 0) {
        store.rainHistory = rs.rainHistory;
      }
      if (Array.isArray(rs.wagerRainHistory) && rs.wagerRainHistory.length > 0) {
        store.wagerRainHistory = rs.wagerRainHistory;
      }
      if (Array.isArray(rs.coinDrops) && rs.coinDrops.length > 0) {
        store.coinDrops = rs.coinDrops;
      }
      if (Array.isArray(rs.triviaDrops) && rs.triviaDrops.length > 0) {
        store.triviaDrops = rs.triviaDrops;
      }

      if (rs.currentRainRound) {
        if (rs.currentRainRound.status === 'LIVE' && rs.currentRainRound.endsAt > now) {
          store.currentRainRound = rs.currentRainRound;
          store.nextRainAt = rs.currentRainRound.endsAt;
        } else {
          // Roll forward aligned to the previous drop cadence rather than resetting blindly
          const intervalMs = Math.max(1, store.rainConfig.dropIntervalMinutes || 60) * 60_000;
          const prevEnd = rs.currentRainRound.endsAt || rs.nextRainAtMs || now;
          const steps = Math.max(1, Math.ceil((now - prevEnd) / intervalMs));
          const alignedNextEnd = prevEnd + steps * intervalMs;
          const roundId = `RND-${Math.floor(now / 1000)}`;
          store.currentRainRound = {
            ...rs.currentRainRound,
            roundId,
            status: 'LIVE',
            startedAt: alignedNextEnd - intervalMs,
            endsAt: alignedNextEnd,
            participants: [],
            claims: [],
            totalUsdDistributed: 0,
            totalCryptoDistributed: 0,
          };
          store.nextRainAt = alignedNextEnd;
        }
      }

      if (rs.currentWagerRainRound) {
        if (rs.currentWagerRainRound.status === 'LIVE' && rs.currentWagerRainRound.endsAt > now) {
          store.currentWagerRainRound = rs.currentWagerRainRound;
          store.nextWagerRainAt = rs.currentWagerRainRound.endsAt;
        } else {
          const wIntervalMs = Math.max(1, store.rainConfig.wagerRainIntervalMinutes || 60) * 60_000;
          const prevEnd = rs.currentWagerRainRound.endsAt || rs.nextWagerRainAtMs || now;
          const steps = Math.max(1, Math.ceil((now - prevEnd) / wIntervalMs));
          const alignedNextEnd = prevEnd + steps * wIntervalMs;
          const roundId = `WGR-${Math.floor(now / 1000)}`;
          store.currentWagerRainRound = {
            ...rs.currentWagerRainRound,
            roundId,
            status: 'LIVE',
            startedAt: alignedNextEnd - wIntervalMs,
            endsAt: alignedNextEnd,
            participants: [],
            claims: [],
            totalUsdDistributed: 0,
            totalCryptoDistributed: 0,
          };
          store.nextWagerRainAt = alignedNextEnd;
        }
      }
      changed = true;
    }

    if (changed) {
      persistStoreImmediate(store);
    }
  } catch (err) {
    console.error('hydratePublicStoreFromFirestore error:', err);
  }
}

let saveTimer: NodeJS.Timeout | null = null;
export function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      persistStoreImmediate(store);
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  }, 150);
}

let onAdminSyncListener: (() => void) | null = null;
export function setAdminSyncListener(listener: () => void): void {
  onAdminSyncListener = listener;
}

export function markAdminSyncNeeded(): void {
  try {
    onAdminSyncListener?.();
  } catch {
    // Ignore notification listener errors
  }
}

export function saveNow(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  persistStoreImmediate(store);
}

export function getUsdValue(balances: WalletBalances): number {
  return balances.USDT || 0;
}

export function currencyToUsd(_currency: Currency, amount: number): number {
  return amount;
}

export function usdToCurrency(_currency: Currency, usdAmount: number): number {
  return usdAmount;
}

export function roundCrypto(_currency: Currency, amount: number): number {
  const factor = 10_000;
  return Math.floor(amount * factor + 1e-9) / factor;
}

export function getPinnedChatMessage() {
  if (!store.pinnedChatMessageId) return null;
  return store.chatMessages.find((m) => m.id === store.pinnedChatMessageId) || null;
}

export function sanitizeTriviaForClient(t: TriviaDropRecord) {
  return {
    id: t.id,
    question: t.question,
    hint: t.hint,
    ...(t.status !== 'LIVE' ? { answer: t.answer } : {}),
    rewardUsdt: t.rewardUsdt,
    maxWinners: t.maxWinners,
    wagerMultiplier: t.wagerMultiplier,
    status: t.status,
    startedAt: t.startedAt,
    endsAt: t.endsAt,
    winners: t.winners,
    createdBy: t.createdBy,
  };
}

export function addWalletWagerRequirement(
  user: UserRecord,
  walletType: 'rain' | 'bonus',
  addUsd: number
): void {
  const cleanAdd = Math.max(0, Number(addUsd) || 0);
  if (cleanAdd <= 0) return;
  if (walletType === 'rain') {
    const rem = user.rainWagerRemainingUsd || 0;
    const bal = user.rainBalanceUsdt || 0;
    const baseTarget = rem <= 0.005 && bal <= 0.005 ? 0 : Math.max(user.rainWagerTargetUsd || 0, rem);
    user.rainWagerRemainingUsd = Number((rem + cleanAdd).toFixed(4));
    user.rainWagerTargetUsd = Number((baseTarget + cleanAdd).toFixed(4));
  } else {
    const rem = user.bonusWagerRemainingUsd || 0;
    const bal = user.bonusBalanceUsdt || 0;
    const baseTarget = rem <= 0.005 && bal <= 0.005 ? 0 : Math.max(user.bonusWagerTargetUsd || 0, rem);
    user.bonusWagerRemainingUsd = Number((rem + cleanAdd).toFixed(4));
    user.bonusWagerTargetUsd = Number((baseTarget + cleanAdd).toFixed(4));
  }
}

export function createUserRecord(params: {
  id?: string;
  username: string;
  email: string;
  authMethod: 'local' | 'google';
  passwordHash?: string;
  browserRestoreHash?: string;
  firebaseUid?: string;
  isAdmin?: boolean;
}): UserRecord {
  const id = params.id || `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const serverSeed = generateServerSeed();
  const now = Date.now();
  const user: UserRecord = {
    id,
    username: params.username,
    email: params.email.toLowerCase(),
    authMethod: params.authMethod,
    firebaseUid: params.firebaseUid,
    passwordHash: params.passwordHash,
    browserRestoreHash: params.browserRestoreHash,
    isAdmin: Boolean(params.isAdmin),
    suspended: false,
    balances: { USDT: 0 },
    rainBalanceUsdt: 0,
    bonusBalanceUsdt: 0,
    depositAddresses: generateDepositAddresses(id),
    totalDepositedUsd: 0,
    hasDeposited: false,
    depositWagerRemainingUsd: 0,
    rainWagerRemainingUsd: 0,
    rainWagerTargetUsd: 0,
    bonusWagerRemainingUsd: 0,
    bonusWagerTargetUsd: 0,
    wagerCompletedUsd: 0,
    kyc: { status: 'unverified' },
    twoFactor: {
      enabled: false,
      recoveryCodeHashes: [],
    },
    fairness: {
      serverSeed,
      serverSeedHash: sha256Hex(serverSeed),
      clientSeed: generateClientSeed(),
      nonce: 0,
      history: [],
    },
    createdAt: now,
    lastActiveAt: now,
  };

  store.users[id] = user;
  store.emailIndex[user.email] = id;
  store.usernameIndex[user.username.toLowerCase()] = id;
  saveNow();
  markAdminSyncNeeded();
  return user;
}

export function recordTransaction(
  userId: string,
  type: TransactionRecord['type'],
  currency: Currency,
  amount: number,
  details: string,
  extra?: Partial<
    Pick<
      TransactionRecord,
      'status' | 'network' | 'walletType' | 'address' | 'txHash' | 'reviewedAt' | 'reviewedBy' | 'adminNote'
    >
  >
): TransactionRecord {
  const tx: TransactionRecord = {
    id: `tx_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
    userId,
    type,
    currency,
    amount,
    usdValue: currencyToUsd(currency, Math.abs(amount)),
    details,
    ...extra,
    createdAt: Date.now(),
  };
  store.transactions.unshift(tx);
  if (store.transactions.length > 2500) {
    const pending = store.transactions.filter((t) => t.status === 'pending');
    const settled = store.transactions.filter((t) => t.status !== 'pending');
    const keepSettled = Math.max(0, 2500 - pending.length);
    store.transactions = [...pending, ...settled.slice(0, keepSettled)].sort(
      (a, b) => b.createdAt - a.createdAt
    );
  }
  markAdminSyncNeeded();
  return tx;
}

export function getUserQualifiedWagerUsd(
  user: UserRecord,
  minOdd = store.rainConfig.wagerRainMinOdd ?? 1.2,
  lookbackDays = store.rainConfig.wagerRainLookbackDays ?? 7,
  now = Date.now()
): number {
  const cutoff = now - Math.max(1, lookbackDays) * 86_400_000;
  const ledger = Array.isArray(user.wagerLedger) ? user.wagerLedger : [];
  let sum = 0;
  for (const entry of ledger) {
    if (!entry || entry.at < cutoff) continue;
    if (entry.odd + 1e-9 >= minOdd) {
      sum += Number(entry.amountUsd || 0);
    }
  }
  return Number(sum.toFixed(4));
}

export function sanitizeUserForClient(user: UserRecord) {
  const now = Date.now();
  const totalBalanceUsd = getUsdValue(user.balances);
  const rainBalanceUsdt = Math.max(0, roundCrypto('USDT', user.rainBalanceUsdt || 0));
  const bonusBalanceUsdt = Math.max(0, roundCrypto('USDT', user.bonusBalanceUsdt || 0));
  const { minBalanceUsd, rewardPercent, payoutCurrency } = store.rainConfig;
  const maxClaimUsd = store.rainConfig.maxClaimUsd ?? 1;
  const rainEligible = !user.suspended && totalBalanceUsd >= minBalanceUsd;
  const estimatedRainUsd = rainEligible
    ? Math.min(totalBalanceUsd * (rewardPercent / 100), maxClaimUsd)
    : 0;
  const estimatedRainCrypto = roundCrypto(
    payoutCurrency,
    usdToCurrency(payoutCurrency, estimatedRainUsd)
  );

  // Wager-based rain eligibility & live equal share preview
  const liveWagerRound = store.currentWagerRainRound;
  const reqMinOdd = liveWagerRound?.minOdd ?? store.rainConfig.wagerRainMinOdd ?? 1.2;
  const reqLookback = liveWagerRound?.lookbackDays ?? store.rainConfig.wagerRainLookbackDays ?? 7;
  const reqMinWager = liveWagerRound?.minWagerUsd ?? store.rainConfig.wagerRainMinWagerUsd ?? 1000;
  const wagerPot = liveWagerRound?.wagerPotUsd ?? store.rainConfig.wagerRainPotUsd ?? 5;
  const wagerRainQualifiedUsd = getUserQualifiedWagerUsd(user, reqMinOdd, reqLookback, now);
  const wagerRainEligible = !user.suspended && wagerRainQualifiedUsd >= reqMinWager;
  const joinedWagerRound = Boolean(
    liveWagerRound &&
      liveWagerRound.status === 'LIVE' &&
      (liveWagerRound.participants || []).some((p) => p.userId === user.id)
  );
  const claimedWagerRound = Boolean(
    liveWagerRound &&
      liveWagerRound.status === 'LIVE' &&
      liveWagerRound.claims.some((c) => c.userId === user.id)
  );
  const activeWagerParticipants = liveWagerRound?.participants?.length ?? 0;
  const divisor = joinedWagerRound
    ? Math.max(1, activeWagerParticipants)
    : Math.max(1, activeWagerParticipants + 1);
  const estimatedWagerRainUsd = roundCrypto('USDT', wagerPot / divisor);
  const estimatedWagerRainCrypto = estimatedWagerRainUsd;

  // Deposited balance has 0x wager requirement; Rain & Bonus live in separate wallets until transferred
  const depositWagerRemainingUsd = 0;
  const rainWagerRemainingUsd = Math.max(
    0,
    Number((user.rainWagerRemainingUsd || 0).toFixed(4))
  );
  const rainWagerTargetUsd = Math.max(
    rainWagerRemainingUsd,
    Number((user.rainWagerTargetUsd || 0).toFixed(4))
  );
  const bonusWagerRemainingUsd = Math.max(
    0,
    Number((user.bonusWagerRemainingUsd || 0).toFixed(4))
  );
  const bonusWagerTargetUsd = Math.max(
    bonusWagerRemainingUsd,
    Number((user.bonusWagerTargetUsd || 0).toFixed(4))
  );
  const wagerRemainingUsd = rainWagerRemainingUsd + bonusWagerRemainingUsd;
  const wagerCompletedUsd = Math.max(
    0,
    Number((user.wagerCompletedUsd || 0).toFixed(4))
  );

  const joinedThisRound = Boolean(
    store.currentRainRound &&
      store.currentRainRound.status === 'LIVE' &&
      (store.currentRainRound.participants || []).some((p) => p.userId === user.id)
  );

  const claimedThisRound = Boolean(
    store.currentRainRound &&
      store.currentRainRound.status === 'LIVE' &&
      store.currentRainRound.claims.some((c) => c.userId === user.id)
  );

  const isVerifiedAdmin =
    user.isAdmin && user.email.toLowerCase() === ADMIN_EMAIL && user.authMethod === 'google';

  return {
    id: user.id,
    username: user.username,
    avatarUrl: user.avatarUrl,
    email: user.email,
    authMethod: user.authMethod,
    isAdmin: isVerifiedAdmin,
    suspended: user.suspended,
    suspensionReason: user.suspensionReason,
    balances: user.balances,
    rainBalanceUsdt,
    bonusBalanceUsdt,
    totalBalanceUsd,
    depositAddresses: user.depositAddresses,
    totalDepositedUsd: user.totalDepositedUsd,
    hasDeposited: user.hasDeposited,
    depositWagerRemainingUsd,
    rainWagerRemainingUsd,
    rainWagerTargetUsd,
    bonusWagerRemainingUsd,
    bonusWagerTargetUsd,
    wagerRemainingUsd,
    wagerCompletedUsd,
    canChat:
      isVerifiedAdmin ||
      (!user.suspended &&
        (user.hasDeposited || totalBalanceUsd > 0 || rainBalanceUsdt > 0 || bonusBalanceUsdt > 0)),
    rainEligible,
    estimatedRainUsd,
    estimatedRainCrypto,
    joinedThisRound,
    claimedThisRound,
    wagerRainQualifiedUsd,
    wagerRainEligible,
    estimatedWagerRainUsd,
    estimatedWagerRainCrypto,
    joinedWagerRound,
    claimedWagerRound,
    kyc: {
      status: user.kyc.status,
      fullName: user.kyc.fullName,
      country: user.kyc.country,
      documentType: user.kyc.documentType,
      documentNumberMasked: user.kyc.documentNumberMasked,
      verifiedAt: user.kyc.verifiedAt,
      rejectionReason: user.kyc.rejectionReason,
    },
    twoFactorEnabled: user.twoFactor.enabled,
    fairness: {
      serverSeedHash: user.fairness.serverSeedHash,
      clientSeed: user.fairness.clientSeed,
      nonce: user.fairness.nonce,
      history: user.fairness.history.slice(0, 20),
    },
    activeMines: user.activeMines
      ? {
          id: user.activeMines.id,
          currency: user.activeMines.currency,
          walletType: user.activeMines.walletType || 'main',
          betAmount: user.activeMines.betAmount,
          minesCount: user.activeMines.minesCount,
          revealedTiles: user.activeMines.revealedTiles,
          multiplier: user.activeMines.multiplier,
          serverSeedHash: user.activeMines.serverSeedHash,
          clientSeed: user.activeMines.clientSeed,
          nonce: user.activeMines.nonce,
        }
      : null,
    activeTower: user.activeTower
      ? {
          id: user.activeTower.id,
          currency: user.activeTower.currency,
          walletType: user.activeTower.walletType || 'main',
          betAmount: user.activeTower.betAmount,
          difficulty: user.activeTower.difficulty,
          clearedFloors: user.activeTower.clearedFloors,
          currentFloor: user.activeTower.currentFloor,
          multiplier: user.activeTower.multiplier,
          serverSeedHash: user.activeTower.serverSeedHash,
          clientSeed: user.activeTower.clientSeed,
          nonce: user.activeTower.nonce,
        }
      : null,
    activeBlackjack: user.activeBlackjack
      ? {
          id: user.activeBlackjack.id,
          currency: user.activeBlackjack.currency,
          walletType: user.activeBlackjack.walletType || 'main',
          betAmount: user.activeBlackjack.betAmount,
          doubled: user.activeBlackjack.doubled,
          playerHand: user.activeBlackjack.playerHand,
          dealerVisibleCard: user.activeBlackjack.dealerHand[0],
          serverSeedHash: user.activeBlackjack.serverSeedHash,
          clientSeed: user.activeBlackjack.clientSeed,
          nonce: user.activeBlackjack.nonce,
        }
      : null,
    createdAt: user.createdAt,
  };
}
