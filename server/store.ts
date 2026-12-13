import crypto from 'node:crypto';
import type {
  AnnouncementCtaTarget,
  AnnouncementTone,
  BotUserRecord,
  Currency,
  DepositCurrencyConfig,
  GameHouseEdges,
  GameType,
  PromoBannerConfig,
  RainRound,
  SiteSettings,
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
import {
  fetchAllSnapshotFromDb,
  savePlatformStateDb,
  seedInitialStateToDb,
} from '../src/db/repository.ts';

export const ADMIN_EMAIL = 'syeedly@gmail.com';
export const SERVER_BOOT_ID = `boot_${crypto.randomUUID().slice(0, 12)}`;

export const DEFAULT_PROMO_BANNER_ID = 'bnr_valence_wallet_first';

export const DEFAULT_USDT_ERC20_ID = 'depcur_usdt_erc20';
export const DEFAULT_USDT_BEP20_ID = 'depcur_usdt_bep20';

export const ALL_GAME_TYPES: GameType[] = [
  'mines',
  'dice',
  'tower',
  'blackjack',
  'baccarat',
  'limbo',
  'keno',
  'crash',
  'slide',
  'color_game',
  'slots',
];

export const DEFAULT_GAME_HOUSE_EDGES: Record<GameType, number> = {
  mines: 1,
  dice: 1,
  tower: 1,
  blackjack: 0.5,
  baccarat: 1,
  limbo: 1,
  keno: 1,
  crash: 1,
  slide: 1,
  color_game: 1,
  slots: 1,
};

export function sanitizeGameHouseEdges(
  input: unknown,
  base?: GameHouseEdges
): Record<GameType, number> {
  const result: Record<GameType, number> = { ...DEFAULT_GAME_HOUSE_EDGES };
  if (base && typeof base === 'object') {
    for (const g of ALL_GAME_TYPES) {
      const val = Number(base[g]);
      if (Number.isFinite(val) && val >= 0.1 && val <= 25) {
        result[g] = Math.round(val * 100) / 100;
      }
    }
  }
  if (input && typeof input === 'object') {
    const rec = input as Record<string, unknown>;
    for (const g of ALL_GAME_TYPES) {
      const val = Number(rec[g]);
      if (Number.isFinite(val) && val >= 0.1 && val <= 25) {
        result[g] = Math.round(val * 100) / 100;
      }
    }
  }
  return result;
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'Valence',
  heroHeadline: 'Zero-Wager Vault. Instant Provably Fair Play.',
  heroSubtitle:
    'Withdraw deposited Main Wallet USDT anytime with 0x wagering, alongside isolated Rain & Bonus wallets and real-time hourly drops.',
  heroCtaLabel: 'Explore Games',
  footerTagline: 'Valence · Provably Fair USDT Casino & 3-Wallet Vault',
  announcementEnabled: false,
  announcementText: '',
  announcementTone: 'emerald',
  announcementCtaLabel: 'Open Wallet',
  announcementCtaTarget: 'wallet',
  maintenanceMode: false,
  maintenanceMessage:
    'Platform maintenance is currently in progress. Gaming and cashier actions are temporarily paused.',
  registrationsOpen: true,
  chatEnabled: true,
  botsEnabled: true,
  cashCodesEnabled: true,
  depositsEnabled: true,
  withdrawalsEnabled: true,
  minWithdrawalUsd: 1,
  maxWithdrawalUsd: 50_000,
  requireKycForWithdrawal: false,
  disabledGames: [],
  minBetUsdt: 0.01,
  maxBetUsdt: 10_000,
  maxPayoutUsdt: 250_000,
  welcomeBonusEnabled: false,
  welcomeBonusUsdt: 5,
  welcomeBonusWallet: 'bonus',
  welcomeBonusWagerMult: 3,
  supportEmail: 'support@valence.casino',
  telegramUrl: 'https://t.me/Hourdrop',
  discordUrl: '',
  xUrl: '',
  emailDepositAlertsEnabled: true,
  emailWithdrawAlertsEnabled: true,
  emailPromotionsEnabled: true,
  emailAutoPromoOnBanner: true,
};

export function sanitizeExternalUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 240);
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export function sanitizeSiteSettings(
  input: unknown,
  base: SiteSettings = DEFAULT_SITE_SETTINGS
): SiteSettings {
  const prev = { ...DEFAULT_SITE_SETTINGS, ...base };
  if (!input || typeof input !== 'object') {
    return prev;
  }
  const r = input as Record<string, unknown>;
  const validTones: AnnouncementTone[] = ['emerald', 'cyan', 'amber', 'rose'];
  const validCtaTargets: AnnouncementCtaTarget[] = ['none', 'wallet', 'rain', 'games'];

  const minWd =
    typeof r.minWithdrawalUsd === 'number' && Number.isFinite(r.minWithdrawalUsd)
      ? Math.max(0.1, Math.min(100_000, Number(r.minWithdrawalUsd.toFixed(2))))
      : prev.minWithdrawalUsd;
  const maxWdRaw =
    typeof r.maxWithdrawalUsd === 'number' && Number.isFinite(r.maxWithdrawalUsd)
      ? Math.max(1, Math.min(1_000_000, Number(r.maxWithdrawalUsd.toFixed(2))))
      : prev.maxWithdrawalUsd;
  const maxWd = Math.max(minWd, maxWdRaw);

  const minBet =
    typeof r.minBetUsdt === 'number' && Number.isFinite(r.minBetUsdt)
      ? Math.max(0.01, Math.min(10_000, Number(r.minBetUsdt.toFixed(2))))
      : prev.minBetUsdt;
  const maxBetRaw =
    typeof r.maxBetUsdt === 'number' && Number.isFinite(r.maxBetUsdt)
      ? Math.max(0.1, Math.min(1_000_000, Number(r.maxBetUsdt.toFixed(2))))
      : prev.maxBetUsdt;
  const maxBet = Math.max(minBet, maxBetRaw);

  const maxPayout =
    typeof r.maxPayoutUsdt === 'number' && Number.isFinite(r.maxPayoutUsdt)
      ? Math.max(1, Math.min(10_000_000, Number(r.maxPayoutUsdt.toFixed(2))))
      : prev.maxPayoutUsdt;

  const welcomeAmt =
    typeof r.welcomeBonusUsdt === 'number' && Number.isFinite(r.welcomeBonusUsdt)
      ? Math.max(0, Math.min(10_000, Number(r.welcomeBonusUsdt.toFixed(2))))
      : prev.welcomeBonusUsdt;

  const welcomeMult =
    typeof r.welcomeBonusWagerMult === 'number' && Number.isFinite(r.welcomeBonusWagerMult)
      ? Math.max(0, Math.min(100, Number(r.welcomeBonusWagerMult.toFixed(2))))
      : prev.welcomeBonusWagerMult;

  const validGamesSet = new Set<GameType>(ALL_GAME_TYPES);
  const disabledGames = Array.isArray(r.disabledGames)
    ? Array.from(
        new Set(
          r.disabledGames.filter(
            (g): g is GameType => typeof g === 'string' && validGamesSet.has(g as GameType)
          )
        )
      )
    : prev.disabledGames;

  return {
    siteName:
      typeof r.siteName === 'string' && r.siteName.trim()
        ? r.siteName.trim().slice(0, 32)
        : prev.siteName,
    heroHeadline:
      typeof r.heroHeadline === 'string' && r.heroHeadline.trim()
        ? r.heroHeadline.trim().slice(0, 120)
        : prev.heroHeadline,
    heroSubtitle:
      typeof r.heroSubtitle === 'string' && r.heroSubtitle.trim()
        ? r.heroSubtitle.trim().slice(0, 240)
        : prev.heroSubtitle,
    heroCtaLabel:
      typeof r.heroCtaLabel === 'string' && r.heroCtaLabel.trim()
        ? r.heroCtaLabel.trim().slice(0, 36)
        : prev.heroCtaLabel,
    footerTagline:
      typeof r.footerTagline === 'string' && r.footerTagline.trim()
        ? r.footerTagline.trim().slice(0, 140)
        : prev.footerTagline,
    announcementEnabled:
      typeof r.announcementEnabled === 'boolean' ? r.announcementEnabled : prev.announcementEnabled,
    announcementText:
      typeof r.announcementText === 'string'
        ? r.announcementText.trim().slice(0, 200)
        : prev.announcementText,
    announcementTone: validTones.includes(r.announcementTone as AnnouncementTone)
      ? (r.announcementTone as AnnouncementTone)
      : prev.announcementTone,
    announcementCtaLabel:
      typeof r.announcementCtaLabel === 'string'
        ? r.announcementCtaLabel.trim().slice(0, 32)
        : prev.announcementCtaLabel,
    announcementCtaTarget: validCtaTargets.includes(r.announcementCtaTarget as AnnouncementCtaTarget)
      ? (r.announcementCtaTarget as AnnouncementCtaTarget)
      : prev.announcementCtaTarget,
    maintenanceMode:
      typeof r.maintenanceMode === 'boolean' ? r.maintenanceMode : prev.maintenanceMode,
    maintenanceMessage:
      typeof r.maintenanceMessage === 'string' && r.maintenanceMessage.trim()
        ? r.maintenanceMessage.trim().slice(0, 240)
        : prev.maintenanceMessage,
    registrationsOpen:
      typeof r.registrationsOpen === 'boolean' ? r.registrationsOpen : prev.registrationsOpen,
    chatEnabled: typeof r.chatEnabled === 'boolean' ? r.chatEnabled : prev.chatEnabled,
    botsEnabled: typeof r.botsEnabled === 'boolean' ? r.botsEnabled : prev.botsEnabled,
    cashCodesEnabled:
      typeof r.cashCodesEnabled === 'boolean' ? r.cashCodesEnabled : prev.cashCodesEnabled,
    depositsEnabled:
      typeof r.depositsEnabled === 'boolean' ? r.depositsEnabled : prev.depositsEnabled,
    withdrawalsEnabled:
      typeof r.withdrawalsEnabled === 'boolean' ? r.withdrawalsEnabled : prev.withdrawalsEnabled,
    minWithdrawalUsd: minWd,
    maxWithdrawalUsd: maxWd,
    requireKycForWithdrawal:
      typeof r.requireKycForWithdrawal === 'boolean'
        ? r.requireKycForWithdrawal
        : prev.requireKycForWithdrawal,
    disabledGames,
    minBetUsdt: minBet,
    maxBetUsdt: maxBet,
    maxPayoutUsdt: maxPayout,
    welcomeBonusEnabled:
      typeof r.welcomeBonusEnabled === 'boolean'
        ? r.welcomeBonusEnabled
        : prev.welcomeBonusEnabled,
    welcomeBonusUsdt: welcomeAmt,
    welcomeBonusWallet: r.welcomeBonusWallet === 'main' ? 'main' : prev.welcomeBonusWallet,
    welcomeBonusWagerMult: welcomeMult,
    supportEmail:
      typeof r.supportEmail === 'string'
        ? r.supportEmail.trim().slice(0, 120)
        : prev.supportEmail,
    telegramUrl:
      r.telegramUrl !== undefined ? sanitizeExternalUrl(r.telegramUrl) : prev.telegramUrl,
    discordUrl: r.discordUrl !== undefined ? sanitizeExternalUrl(r.discordUrl) : prev.discordUrl,
    xUrl: r.xUrl !== undefined ? sanitizeExternalUrl(r.xUrl) : prev.xUrl,
    emailDepositAlertsEnabled:
      typeof r.emailDepositAlertsEnabled === 'boolean'
        ? r.emailDepositAlertsEnabled
        : prev.emailDepositAlertsEnabled,
    emailWithdrawAlertsEnabled:
      typeof r.emailWithdrawAlertsEnabled === 'boolean'
        ? r.emailWithdrawAlertsEnabled
        : prev.emailWithdrawAlertsEnabled,
    emailPromotionsEnabled:
      typeof r.emailPromotionsEnabled === 'boolean'
        ? r.emailPromotionsEnabled
        : prev.emailPromotionsEnabled,
    emailAutoPromoOnBanner:
      typeof r.emailAutoPromoOnBanner === 'boolean'
        ? r.emailAutoPromoOnBanner
        : prev.emailAutoPromoOnBanner,
  };
}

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
      gameHouseEdges: { ...DEFAULT_GAME_HOUSE_EDGES },
      siteSettings: { ...DEFAULT_SITE_SETTINGS },
      rates: {
        USDT: 1,
      },
    },
    promoBanners: [createDefaultPromoBanner(now)],
    depositCurrencies: createDefaultDepositCurrencies(now),
    cashCodes: [],
    coinDrops: [],
    triviaDrops: [],
    wagerRaces: [],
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
    emailLogs: [],
  };
}

export const store: StoreState = createInitialStore();

let dbLoaded = false;
let dbLoadPromise: Promise<void> | null = null;

export function isDbLoaded(): boolean {
  return dbLoaded;
}

let platformPersistInFlight: Promise<void> | null = null;
let platformPersistQueued = false;

export async function persistPlatformStateNow(): Promise<void> {
  if (!dbLoaded) return;
  if (platformPersistInFlight) {
    platformPersistQueued = true;
    await platformPersistInFlight;
    return;
  }
  platformPersistInFlight = (async () => {
    do {
      platformPersistQueued = false;
      await savePlatformStateDb({
        rainConfig: store.rainConfig,
        nextRainAt: store.nextRainAt,
        nextWagerRainAt: store.nextWagerRainAt,
        pinnedChatMessageId: store.pinnedChatMessageId ?? null,
        flags: {
          defaultPromoSeeded: Boolean(store.defaultPromoSeeded),
          defaultBotsSeeded: Boolean(store.defaultBotsSeeded),
          rainCycleV2Migrated: Boolean(store.rainCycleV2Migrated),
          defaultUsdtAddressV2Migrated: Boolean(store.defaultUsdtAddressV2Migrated),
          wagerRainSeeded: Boolean(store.wagerRainSeeded),
        },
      });
    } while (platformPersistQueued);
  })().finally(() => {
    platformPersistInFlight = null;
  });
  await platformPersistInFlight;
}

async function performInitialDbLoad(): Promise<void> {
  const snapshot = await fetchAllSnapshotFromDb();

  if (!snapshot.hasPlatformRow) {
    const initialRounds: RainRound[] = [];
    if (store.currentRainRound) initialRounds.push(store.currentRainRound);
    if (store.currentWagerRainRound) initialRounds.push(store.currentWagerRainRound);

    await seedInitialStateToDb({
      rainConfig: store.rainConfig,
      nextRainAt: store.nextRainAt,
      nextWagerRainAt: store.nextWagerRainAt,
      pinnedChatMessageId: store.pinnedChatMessageId ?? null,
      flags: {
        defaultPromoSeeded: true,
        defaultBotsSeeded: true,
        rainCycleV2Migrated: true,
        defaultUsdtAddressV2Migrated: true,
        wagerRainSeeded: true,
      },
      bots: Object.values(store.bots),
      promoBanners: store.promoBanners,
      depositCurrencies: store.depositCurrencies,
      rainRounds: initialRounds,
      chatMessages: store.chatMessages,
    });
    dbLoaded = true;
    return;
  }

  const pRow = snapshot.platformRow!;
  store.rainConfig = {
    ...store.rainConfig,
    ...pRow.rainConfig,
    gameHouseEdges: sanitizeGameHouseEdges(
      pRow.rainConfig.gameHouseEdges,
      store.rainConfig.gameHouseEdges
    ),
    siteSettings: sanitizeSiteSettings(
      pRow.rainConfig.siteSettings,
      store.rainConfig.siteSettings || DEFAULT_SITE_SETTINGS
    ),
    payoutCurrency: 'USDT',
    rates: { USDT: 1 },
  };
  store.nextRainAt = pRow.nextRainAtMs || Date.now() + 60 * 60_000;
  store.nextWagerRainAt = pRow.nextWagerRainAtMs || Date.now() + 60 * 60_000;
  store.pinnedChatMessageId = pRow.pinnedChatMessageId ?? null;

  store.users = {};
  store.emailIndex = {};
  store.usernameIndex = {};
  for (const u of snapshot.users) {
    store.users[u.id] = u;
    store.emailIndex[u.email.toLowerCase()] = u.id;
    store.usernameIndex[u.username.toLowerCase()] = u.id;
  }

  if (snapshot.bots.length > 0) {
    const nextBots: Record<string, BotUserRecord> = {};
    for (const b of snapshot.bots) {
      nextBots[b.id] = {
        ...b,
        avatarUrl: b.avatarUrl || pickRandomBotAvatar(),
      };
    }
    store.bots = nextBots;
  }

  store.promoBanners = snapshot.promoBanners;
  store.depositCurrencies = ensureDefaultDepositCurrencies(snapshot.depositCurrencies);
  store.cashCodes = snapshot.cashCodes;
  store.coinDrops = snapshot.coinDrops;
  store.triviaDrops = snapshot.triviaDrops;
  store.wagerRaces = snapshot.wagerRaces;
  store.transactions = snapshot.transactions;
  store.bets = snapshot.bets;
  store.chatMessages = snapshot.chatMessages;
  store.supportMessages = snapshot.supportMessages;
  store.adminLogs = snapshot.adminLogs;
  store.emailLogs = snapshot.emailLogs;
  store.kycDocumentHashes = snapshot.kycDocumentHashes;

  const balanceRounds = snapshot.rainRounds
    .filter((r) => (r.rainType || 'balance') === 'balance')
    .sort((a, b) => Number(b.startedAt || 0) - Number(a.startedAt || 0));
  const wagerRounds = snapshot.rainRounds
    .filter((r) => r.rainType === 'wager')
    .sort((a, b) => Number(b.startedAt || 0) - Number(a.startedAt || 0));

  const liveBalance = balanceRounds.find((r) => r.status === 'LIVE') || null;
  const closedBalance = balanceRounds.filter((r) => r.status === 'CLOSED').slice(0, 30);
  store.rainHistory = closedBalance;
  if (liveBalance) {
    store.currentRainRound = liveBalance;
    store.nextRainAt = liveBalance.endsAt;
  } else {
    store.currentRainRound = null;
    store.nextRainAt = pRow.nextRainAtMs || closedBalance[0]?.endsAt || Date.now();
  }

  const liveWager = wagerRounds.find((r) => r.status === 'LIVE') || null;
  const closedWager = wagerRounds.filter((r) => r.status === 'CLOSED').slice(0, 30);
  store.wagerRainHistory = closedWager;
  if (liveWager) {
    store.currentWagerRainRound = liveWager;
    store.nextWagerRainAt = liveWager.endsAt;
  } else {
    store.currentWagerRainRound = null;
    store.nextWagerRainAt = pRow.nextWagerRainAtMs || closedWager[0]?.endsAt || Date.now();
  }

  dbLoaded = true;
}

export async function ensureDbLoaded(): Promise<void> {
  if (dbLoaded) return;
  if (!dbLoadPromise) {
    dbLoadPromise = performInitialDbLoad().catch((err) => {
      dbLoadPromise = null;
      throw err;
    });
  }
  await dbLoadPromise;
}

let platformSyncTimer: NodeJS.Timeout | null = null;
function schedulePlatformStateSync(): void {
  if (!dbLoaded || platformSyncTimer) return;
  platformSyncTimer = setTimeout(() => {
    platformSyncTimer = null;
    void persistPlatformStateNow().catch((err) => {
      console.error('[DB] background platformState sync failed:', err);
    });
  }, 400);
}

export function scheduleSave(): void {
  schedulePlatformStateSync();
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
  schedulePlatformStateSync();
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
    wagerLedger: [],
    rainBypassRequirements: false,
    wagerMilestones: [],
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
    emailPromosEnabled: true,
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
  const hasRainBypass = Boolean(user.rainBypassRequirements);
  const rainEligible = !user.suspended && (hasRainBypass || totalBalanceUsd >= minBalanceUsd);
  const rawBalanceRainUsd =
    hasRainBypass && totalBalanceUsd < minBalanceUsd
      ? 0.01
      : Math.min(totalBalanceUsd * (rewardPercent / 100), maxClaimUsd);
  const estimatedRainUsd = rainEligible ? rawBalanceRainUsd : 0;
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
  const wagerRainEligible = !user.suspended && (hasRainBypass || wagerRainQualifiedUsd >= reqMinWager);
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
    theme: user.theme === 'light' ? 'light' : 'dark',
    emailPromosEnabled: user.emailPromosEnabled !== false,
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
    rainBypassRequirements: hasRainBypass,
    wagerMilestones: Array.isArray(user.wagerMilestones) ? user.wagerMilestones.slice(0, 40) : [],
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
    activeSlots: {
      scarabMeter: user.activeSlots?.scarabMeter ?? 2,
      scarabMeterMax: 6,
      freeSpinsRemaining: user.activeSlots?.freeSpinsRemaining ?? 0,
      freeSpinsTotal: user.activeSlots?.freeSpinsTotal ?? 0,
      freeSpinMultiplier: user.activeSlots?.freeSpinMultiplier ?? 1,
      freeSpinsWinTotal: user.activeSlots?.freeSpinsWinTotal ?? 0,
      freeSpinBetAmount: user.activeSlots?.freeSpinBetAmount ?? 1,
      freeSpinWalletType: user.activeSlots?.freeSpinWalletType ?? 'main',
      jackpotMultipliers: user.activeSlots?.jackpotMultipliers ?? {
        MINI: 8,
        MINOR: 22,
        MAJOR: 85,
        GRAND: 250,
      },
      canopicBonus: user.activeSlots?.canopicBonus
        ? {
            active: user.activeSlots.canopicBonus.active,
            completed: user.activeSlots.canopicBonus.completed,
            jars: user.activeSlots.canopicBonus.jars.map((jar) =>
              jar.opened || user.activeSlots!.canopicBonus!.completed
                ? {
                    index: jar.index,
                    opened: jar.opened,
                    rewardType: jar.rewardType,
                    value: jar.value,
                    label: jar.label,
                  }
                : {
                    index: jar.index,
                    opened: false,
                  }
            ),
            collectedCoins: user.activeSlots.canopicBonus.collectedCoins,
            multiplier: user.activeSlots.canopicBonus.multiplier,
            extraFreeSpins: user.activeSlots.canopicBonus.extraFreeSpins,
            hasScarabKey: user.activeSlots.canopicBonus.hasScarabKey,
            picksRemaining: user.activeSlots.canopicBonus.picksRemaining,
            totalAwarded: user.activeSlots.canopicBonus.totalAwarded,
            baseBet: user.activeSlots.canopicBonus.baseBet,
            walletType: user.activeSlots.canopicBonus.walletType,
          }
        : null,
      wheelOfRa: user.activeSlots?.wheelOfRa
        ? {
            active: user.activeSlots.wheelOfRa.active,
            spun: user.activeSlots.wheelOfRa.spun,
            completed: user.activeSlots.wheelOfRa.completed,
            winningSegmentIndex: user.activeSlots.wheelOfRa.winningSegmentIndex,
            awardedAmount: user.activeSlots.wheelOfRa.awardedAmount,
            awardedTier: user.activeSlots.wheelOfRa.awardedTier,
            baseBet: user.activeSlots.wheelOfRa.baseBet,
            walletType: user.activeSlots.wheelOfRa.walletType,
          }
        : null,
      totalSpins: user.activeSlots?.totalSpins ?? 0,
      totalWagered: user.activeSlots?.totalWagered ?? 0,
      totalWon: user.activeSlots?.totalWon ?? 0,
      biggestWin: user.activeSlots?.biggestWin ?? 0,
    },
    createdAt: user.createdAt,
  };
}
