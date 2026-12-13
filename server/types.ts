export type Currency = 'USDT';

export type UsdtNetwork = 'ERC20' | 'BEP20';

export type WalletType = 'main' | 'rain' | 'bonus';

export type GameType =
  | 'mines'
  | 'dice'
  | 'tower'
  | 'blackjack'
  | 'baccarat'
  | 'limbo'
  | 'keno'
  | 'crash'
  | 'slide'
  | 'color_game'
  | 'slots';

export type ColorGameChoice = 'red' | 'green' | 'violet';
export type GameHouseEdges = Partial<Record<GameType, number>>;

export type KenoRisk = 'low' | 'medium' | 'high';

export type KycStatus = 'unverified' | 'verified' | 'rejected';

export type AuthMethod = 'local' | 'google';

export interface WalletBalances {
  USDT: number;
}

export interface DepositAddresses {
  ERC20: string;
  BEP20: string;
}

export interface KycRecord {
  status: KycStatus;
  fullName?: string;
  country?: string;
  dateOfBirth?: string;
  documentType?: 'passport' | 'national_id' | 'drivers_license';
  documentNumberMasked?: string;
  documentHash?: string;
  documentCaptureConfirmed?: boolean;
  livenessCheckConfirmed?: boolean;
  submittedAt?: number;
  verifiedAt?: number;
  rejectionReason?: string;
}

export interface TwoFactorRecord {
  enabled: boolean;
  secret?: string;
  pendingSecret?: string;
  recoveryCodeHashes: string[];
  enabledAt?: number;
}

export interface SeedHistoryEntry {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  maxNonce: number;
  rotatedAt: number;
}

export interface FairnessState {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  history: SeedHistoryEntry[];
}

export type TransactionStatus = 'pending' | 'approved' | 'rejected';

export interface TransactionRecord {
  id: string;
  userId: string;
  type:
    | 'deposit'
    | 'withdrawal'
    | 'swap'
    | 'airdrop'
    | 'bet'
    | 'payout'
    | 'tip'
    | 'admin_adjustment'
    | 'rain_unlock'
    | 'bonus_unlock';
  currency: Currency;
  network?: string;
  walletType?: WalletType;
  amount: number;
  usdValue: number;
  details: string;
  status?: TransactionStatus;
  address?: string;
  txHash?: string;
  reviewedAt?: number;
  reviewedBy?: string;
  adminNote?: string;
  createdAt: number;
}

export interface MinesSession {
  id: string;
  betId: string;
  currency: Currency;
  walletType: WalletType;
  betAmount: number;
  minesCount: number;
  minePositions: number[];
  revealedTiles: number[];
  multiplier: number;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  createdAt: number;
}

export type TowerDifficulty = 'easy' | 'medium' | 'hard';

export interface TowerSession {
  id: string;
  betId: string;
  currency: Currency;
  walletType: WalletType;
  betAmount: number;
  difficulty: TowerDifficulty;
  floors: number[][]; // bomb column indices per floor (0..7)
  clearedFloors: number[]; // chosen column index per cleared floor
  currentFloor: number;
  multiplier: number;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  createdAt: number;
}

export interface PlayingCard {
  rank: string;
  suit: 'S' | 'H' | 'D' | 'C';
  value: number;
}

export interface BlackjackSession {
  id: string;
  betId: string;
  currency: Currency;
  walletType: WalletType;
  betAmount: number;
  doubled: boolean;
  deck: PlayingCard[];
  deckIndex: number;
  playerHand: PlayingCard[];
  dealerHand: PlayingCard[];
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  createdAt: number;
}

export type SlotSymbolId =
  | 'WILD'
  | 'SCATTER'
  | 'JACKPOT'
  | 'EYE'
  | 'ANKH'
  | 'PYRAMID'
  | 'CHALICE';

export type SlotJackpotTier = 'MINI' | 'MINOR' | 'MAJOR' | 'GRAND';

export type SlotCanopicRewardType =
  | 'COINS'
  | 'MULTIPLIER'
  | 'FREE_SPINS'
  | 'SCARAB_KEY'
  | 'MUMMY_SEAL';

export interface SlotCanopicJarRecord {
  index: number;
  rewardType: SlotCanopicRewardType;
  value: number;
  label: string;
  opened: boolean;
}

export interface SlotsCanopicBonusSession {
  active: boolean;
  completed: boolean;
  jars: SlotCanopicJarRecord[];
  collectedCoins: number;
  multiplier: number;
  extraFreeSpins: number;
  hasScarabKey: boolean;
  picksRemaining: number;
  totalAwarded: number;
  baseBet: number;
  walletType: WalletType;
}

export interface SlotsWheelOfRaSession {
  active: boolean;
  spun: boolean;
  completed: boolean;
  winningSegmentIndex: number | null;
  awardedAmount: number;
  awardedTier: SlotJackpotTier | null;
  baseBet: number;
  walletType: WalletType;
}

export interface SlotsSession {
  scarabMeter: number;
  freeSpinsRemaining: number;
  freeSpinsTotal: number;
  freeSpinMultiplier: number;
  freeSpinsWinTotal: number;
  freeSpinBetAmount: number;
  freeSpinWalletType: WalletType;
  jackpotMultipliers: Record<SlotJackpotTier, number>;
  canopicBonus: SlotsCanopicBonusSession | null;
  wheelOfRa: SlotsWheelOfRaSession | null;
  totalSpins: number;
  totalWagered: number;
  totalWon: number;
  biggestWin: number;
}

export interface UserRecord {
  id: string;
  username: string;
  avatarUrl?: string;
  email: string;
  authMethod: AuthMethod;
  firebaseUid?: string;
  passwordHash?: string;
  browserRestoreHash?: string;
  isAdmin: boolean;
  suspended: boolean;
  suspensionReason?: string;
  balances: WalletBalances;
  rainBalanceUsdt: number;
  bonusBalanceUsdt: number;
  depositAddresses: DepositAddresses;
  totalDepositedUsd: number;
  hasDeposited: boolean;
  depositWagerRemainingUsd: number;
  rainWagerRemainingUsd: number;
  rainWagerTargetUsd?: number;
  bonusWagerRemainingUsd: number;
  bonusWagerTargetUsd?: number;
  wagerCompletedUsd: number;
  wagerLedger?: WagerLedgerEntry[];
  rainBypassRequirements?: boolean;
  wagerMilestones?: UserWagerMilestone[];
  kyc: KycRecord;
  twoFactor: TwoFactorRecord;
  fairness: FairnessState;
  activeMines?: MinesSession;
  activeTower?: TowerSession;
  activeBlackjack?: BlackjackSession;
  activeSlots?: SlotsSession;
  theme?: 'dark' | 'light';
  emailPromosEnabled?: boolean;
  createdAt: number;
  lastActiveAt: number;
}

export interface UserWagerMilestone {
  id: string;
  title: string;
  targetWagerUsd: number;
  progressWagerUsd: number;
  minOdd: number;
  rewardUsdt: number;
  walletType: 'main' | 'bonus';
  wagerMultiplier: number;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  createdAt: number;
  completedAt?: number;
  createdBy: string;
}

export interface WagerRaceEntry {
  userId: string;
  username: string;
  avatarUrl?: string;
  wagerUsd: number;
  updatedAt: number;
}

export interface WagerRaceWinner {
  rank: number;
  userId: string;
  username: string;
  avatarUrl?: string;
  wagerUsd: number;
  sharePercent: number;
  rewardUsdt: number;
  walletType: 'main' | 'bonus';
  paidAt: number;
}

export interface WagerRaceRecord {
  id: string;
  title: string;
  prizePoolUsdt: number;
  prizeSplits: number[];
  minOdd: number;
  walletType: 'main' | 'bonus';
  wagerMultiplier: number;
  status: 'LIVE' | 'ENDED' | 'CANCELLED';
  startedAt: number;
  endsAt: number;
  endedAt?: number;
  createdBy: string;
  entries: Record<string, WagerRaceEntry>;
  winners: WagerRaceWinner[];
  totalDistributedUsdt: number;
}

export interface WagerLedgerEntry {
  amountUsd: number;
  odd: number;
  at: number;
}

export interface BetRecord {
  id: string;
  userId: string;
  username: string;
  avatarUrl?: string;
  game: GameType;
  currency: Currency;
  walletType?: WalletType;
  betAmount: number;
  betUsd: number;
  multiplier: number;
  payoutAmount: number;
  payoutUsd: number;
  profitAmount: number;
  won: boolean;
  qualifiesForWager?: boolean;
  wagerCreditedUsd?: number;
  summary: string;
  serverSeedHash: string;
  serverSeedRevealed?: string;
  clientSeed: string;
  nonce: number;
  gameData: Record<string, unknown>;
  createdAt: number;
}

export type RainType = 'balance' | 'wager';

export interface RainClaim {
  userId: string;
  username: string;
  avatarUrl?: string;
  balanceUsdAtClaim: number;
  wagerUsdAtClaim?: number;
  usdAmount: number;
  cryptoAmount: number;
  currency: Currency;
  percent: number;
  claimedAt: number;
}

export interface RainParticipant {
  userId: string;
  username: string;
  avatarUrl?: string;
  balanceUsdAtJoin: number;
  wagerUsdAtJoin?: number;
  joinedAt: number;
  isBot?: boolean;
}

export interface RainRound {
  roundId: string;
  rainType?: RainType;
  status: 'LIVE' | 'CLOSED';
  startedAt: number;
  endsAt: number;
  joinWindowMinutes?: number;
  rewardPercent: number;
  minBalanceUsd: number;
  maxClaimUsd: number;
  wagerPotUsd?: number;
  minWagerUsd?: number;
  minOdd?: number;
  lookbackDays?: number;
  botJoinTargetCount?: number;
  selectedBotIds?: string[];
  payoutCurrency: Currency;
  participants: RainParticipant[];
  claims: RainClaim[];
  totalUsdDistributed: number;
  totalCryptoDistributed: number;
}

export type AnnouncementTone = 'emerald' | 'cyan' | 'amber' | 'rose';
export type AnnouncementCtaTarget = 'none' | 'wallet' | 'rain' | 'games';

export interface SiteSettings {
  siteName: string;
  heroHeadline: string;
  heroSubtitle: string;
  heroCtaLabel: string;
  footerTagline: string;
  announcementEnabled: boolean;
  announcementText: string;
  announcementTone: AnnouncementTone;
  announcementCtaLabel: string;
  announcementCtaTarget: AnnouncementCtaTarget;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationsOpen: boolean;
  chatEnabled: boolean;
  botsEnabled: boolean;
  cashCodesEnabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  minWithdrawalUsd: number;
  maxWithdrawalUsd: number;
  requireKycForWithdrawal: boolean;
  disabledGames: GameType[];
  minBetUsdt: number;
  maxBetUsdt: number;
  maxPayoutUsdt: number;
  welcomeBonusEnabled: boolean;
  welcomeBonusUsdt: number;
  welcomeBonusWallet: 'bonus' | 'main';
  welcomeBonusWagerMult: number;
  supportEmail: string;
  telegramUrl: string;
  discordUrl: string;
  xUrl: string;
  emailDepositAlertsEnabled?: boolean;
  emailWithdrawAlertsEnabled?: boolean;
  emailPromotionsEnabled?: boolean;
  emailAutoPromoOnBanner?: boolean;
}

export interface RainConfig {
  rewardPercent: number;
  minBalanceUsd: number;
  maxClaimUsd: number;
  dropIntervalMinutes: number;
  claimWindowMinutes: number;
  payoutCurrency: Currency;
  autoRainEnabled: boolean;
  wagerRainEnabled: boolean;
  wagerRainPotUsd: number;
  wagerRainMinWagerUsd: number;
  wagerRainMinOdd: number;
  wagerRainLookbackDays: number;
  wagerRainIntervalMinutes: number;
  wagerRainJoinWindowMinutes: number;
  gameHouseEdges?: GameHouseEdges;
  siteSettings?: SiteSettings;
  rates: {
    USDT: number;
  };
}

export interface ChatMessage {
  id: string;
  userId: string;
  username: string;
  avatarUrl?: string;
  isAdmin?: boolean;
  type:
    | 'user'
    | 'rainbot_live'
    | 'rainbot_claim'
    | 'rainbot_report'
    | 'coindrop_live'
    | 'coindrop_report'
    | 'trivia_live'
    | 'trivia_winner'
    | 'admin_notice'
    | 'system';
  text: string;
  meta?: Record<string, unknown>;
  createdAt: number;
}

export interface PromoBannerConfig {
  id: string;
  enabled: boolean;
  badge: string;
  title: string;
  subtitle: string;
  ctaText: string;
  ctaTarget: 'wallet' | 'rain' | 'games';
  accentColor: 'emerald' | 'amber' | 'aurora';
  createdAt: number;
  updatedAt: number;
}

export interface DepositCurrencyConfig {
  id: string;
  symbol: string;
  name: string;
  network: string;
  address: string;
  usdRate: number;
  minDepositUsd: number;
  enabled: boolean;
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AdminAuditLog {
  id: string;
  adminEmail: string;
  action: string;
  targetUserId?: string;
  targetUsername?: string;
  reason: string;
  createdAt: number;
}

export interface BotUserRecord {
  id: string;
  username: string;
  avatarUrl?: string;
  rainAmountUsd: number;
  chatEnabled: boolean;
  rainEnabled: boolean;
  customPhrases?: string[];
  lastChattedAt?: number;
  lastClaimedRoundId?: string;
  createdAt: number;
}

export interface SupportMessage {
  id: string;
  userId: string;
  username: string;
  avatarUrl?: string;
  senderRole: 'user' | 'admin';
  senderName: string;
  text: string;
  readByAdmin: boolean;
  readByUser: boolean;
  createdAt: number;
}

export interface CashCodeClaim {
  userId: string;
  username: string;
  amountUsdt: number;
  wagerRequiredUsd: number;
  claimedAt: number;
}

export interface CashCodeRecord {
  id: string;
  code: string;
  amountUsdt: number;
  maxUses: number;
  wagerMultiplier: number; // 0 = no wager (Main Wallet), >0 = Bonus Wallet with Nx wager
  note?: string;
  enabled: boolean;
  expiresAt?: number | null;
  claims: CashCodeClaim[];
  createdAt: number;
  updatedAt: number;
}

export interface CoinDropParticipant {
  userId: string;
  username: string;
  avatarUrl?: string;
  balanceUsdAtJoin: number;
  wagerUsdAtJoin: number;
  joinedAt: number;
}

export interface CoinDropClaim {
  userId: string;
  username: string;
  avatarUrl?: string;
  usdAmount: number;
  walletType: 'main' | 'bonus';
  claimedAt: number;
}

export interface CoinDropRecord {
  id: string;
  title: string;
  potUsdt: number;
  maxParticipants: number;
  minBalanceUsd: number;
  minWagerUsd: number;
  lookbackDays: number;
  minOdd: number;
  wagerMultiplier: number;
  status: 'LIVE' | 'ENDED';
  startedAt: number;
  endsAt: number;
  participants: CoinDropParticipant[];
  claims: CoinDropClaim[];
  totalDistributedUsd: number;
  createdBy: string;
}

export interface TriviaWinner {
  userId: string;
  username: string;
  avatarUrl?: string;
  amountUsdt: number;
  walletType: 'main' | 'bonus';
  answeredAt: number;
}

export interface TriviaDropRecord {
  id: string;
  question: string;
  hint?: string;
  answer: string;
  rewardUsdt: number;
  maxWinners: number;
  wagerMultiplier: number;
  status: 'LIVE' | 'SOLVED' | 'EXPIRED';
  startedAt: number;
  endsAt: number;
  winners: TriviaWinner[];
  createdBy: string;
}

export interface StoreState {
  users: Record<string, UserRecord>;
  bots: Record<string, BotUserRecord>;
  emailIndex: Record<string, string>;
  usernameIndex: Record<string, string>;
  kycDocumentHashes: Record<string, string>;
  transactions: TransactionRecord[];
  bets: BetRecord[];
  chatMessages: ChatMessage[];
  pinnedChatMessageId?: string | null;
  supportMessages: SupportMessage[];
  rainConfig: RainConfig;
  promoBanners: PromoBannerConfig[];
  depositCurrencies: DepositCurrencyConfig[];
  cashCodes: CashCodeRecord[];
  coinDrops: CoinDropRecord[];
  triviaDrops: TriviaDropRecord[];
  wagerRaces: WagerRaceRecord[];
  defaultPromoSeeded?: boolean;
  defaultBotsSeeded?: boolean;
  rainCycleV2Migrated?: boolean;
  defaultUsdtAddressV2Migrated?: boolean;
  wagerRainSeeded?: boolean;
  currentRainRound: RainRound | null;
  nextRainAt: number;
  rainHistory: RainRound[];
  currentWagerRainRound: RainRound | null;
  nextWagerRainAt: number;
  wagerRainHistory: RainRound[];
  adminLogs: AdminAuditLog[];
  emailLogs?: EmailLogRecord[];
}

export type EmailLogCategory =
  | 'deposit_requested'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'withdraw_requested'
  | 'withdraw_approved'
  | 'withdraw_rejected'
  | 'promotion'
  | 'test';

export type EmailLogStatus = 'sent' | 'queued_no_provider' | 'failed' | 'skipped_opt_out';

export interface EmailLogRecord {
  id: string;
  userId?: string;
  recipientEmail: string;
  category: EmailLogCategory;
  subject: string;
  status: EmailLogStatus;
  provider: 'smtp' | 'resend' | 'none';
  errorMessage?: string;
  createdAt: number;
}
