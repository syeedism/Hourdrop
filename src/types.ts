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
export type TowerDifficulty = 'easy' | 'medium' | 'hard';
export type KycStatus = 'unverified' | 'verified' | 'rejected';

export interface WalletBalances {
  USDT: number;
}

export interface DepositAddresses {
  ERC20: string;
  BEP20: string;
}

export interface PlayingCard {
  rank: string;
  suit: 'S' | 'H' | 'D' | 'C';
  value: number;
}

export interface SeedHistoryEntry {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  maxNonce: number;
  rotatedAt: number;
}

export interface ClientUser {
  id: string;
  username: string;
  avatarUrl?: string;
  email: string;
  authMethod: 'local' | 'google';
  isAdmin: boolean;
  suspended: boolean;
  suspensionReason?: string;
  theme?: 'dark' | 'light';
  emailPromosEnabled?: boolean;
  balances: WalletBalances;
  rainBalanceUsdt: number;
  bonusBalanceUsdt: number;
  totalBalanceUsd: number;
  depositAddresses: DepositAddresses;
  totalDepositedUsd: number;
  hasDeposited: boolean;
  depositWagerRemainingUsd: number;
  rainWagerRemainingUsd: number;
  rainWagerTargetUsd: number;
  bonusWagerRemainingUsd: number;
  bonusWagerTargetUsd: number;
  wagerRemainingUsd: number;
  wagerCompletedUsd: number;
  rainBypassRequirements?: boolean;
  wagerMilestones?: UserWagerMilestone[];
  canChat: boolean;
  rainEligible: boolean;
  estimatedRainUsd: number;
  estimatedRainCrypto: number;
  joinedThisRound: boolean;
  claimedThisRound: boolean;
  wagerRainQualifiedUsd: number;
  wagerRainEligible: boolean;
  estimatedWagerRainUsd: number;
  estimatedWagerRainCrypto: number;
  joinedWagerRound: boolean;
  claimedWagerRound: boolean;
  kyc: {
    status: KycStatus;
    fullName?: string;
    country?: string;
    documentType?: 'passport' | 'national_id' | 'drivers_license';
    documentNumberMasked?: string;
    verifiedAt?: number;
    rejectionReason?: string;
  };
  twoFactorEnabled: boolean;
  fairness: {
    serverSeedHash: string;
    clientSeed: string;
    nonce: number;
    history: SeedHistoryEntry[];
  };
  activeMines: {
    id: string;
    currency: Currency;
    walletType: WalletType;
    betAmount: number;
    minesCount: number;
    revealedTiles: number[];
    multiplier: number;
    serverSeedHash: string;
    clientSeed: string;
    nonce: number;
  } | null;
  activeTower: {
    id: string;
    currency: Currency;
    walletType: WalletType;
    betAmount: number;
    difficulty: TowerDifficulty;
    clearedFloors: number[];
    currentFloor: number;
    multiplier: number;
    serverSeedHash: string;
    clientSeed: string;
    nonce: number;
  } | null;
  activeBlackjack: {
    id: string;
    currency: Currency;
    walletType: WalletType;
    betAmount: number;
    doubled: boolean;
    playerHand: PlayingCard[];
    dealerVisibleCard: PlayingCard;
    serverSeedHash: string;
    clientSeed: string;
    nonce: number;
  } | null;
  activeSlots?: {
    scarabMeter: number;
    scarabMeterMax: number;
    freeSpinsRemaining: number;
    freeSpinsTotal: number;
    freeSpinMultiplier: number;
    freeSpinsWinTotal: number;
    freeSpinBetAmount: number;
    freeSpinWalletType: WalletType;
    jackpotMultipliers: {
      MINI: number;
      MINOR: number;
      MAJOR: number;
      GRAND: number;
    };
    canopicBonus: {
      active: boolean;
      completed: boolean;
      jars: {
        index: number;
        opened: boolean;
        rewardType?: 'COINS' | 'MULTIPLIER' | 'FREE_SPINS' | 'SCARAB_KEY' | 'MUMMY_SEAL';
        value?: number;
        label?: string;
      }[];
      collectedCoins: number;
      multiplier: number;
      extraFreeSpins: number;
      hasScarabKey: boolean;
      picksRemaining: number;
      totalAwarded: number;
      baseBet: number;
      walletType: WalletType;
    } | null;
    wheelOfRa: {
      active: boolean;
      spun: boolean;
      completed: boolean;
      winningSegmentIndex: number | null;
      awardedAmount: number;
      awardedTier: 'MINI' | 'MINOR' | 'MAJOR' | 'GRAND' | null;
      baseBet: number;
      walletType: WalletType;
    } | null;
    totalSpins: number;
    totalWagered: number;
    totalWon: number;
    biggestWin: number;
  };
  createdAt: number;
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

export type RainType = 'balance' | 'wager';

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
  payoutCurrency: Currency;
  participants?: RainParticipant[];
  claims: RainClaim[];
  totalUsdDistributed: number;
  totalCryptoDistributed: number;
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
  wagerMultiplier: number;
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
  answer?: string;
  rewardUsdt: number;
  maxWinners: number;
  wagerMultiplier: number;
  status: 'LIVE' | 'SOLVED' | 'EXPIRED';
  startedAt: number;
  endsAt: number;
  winners: TriviaWinner[];
  createdBy: string;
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

export interface AdminWalletRequestRow extends TransactionRecord {
  status: TransactionStatus;
  username: string;
  email: string;
}

export interface AdminUserRow {
  id: string;
  username: string;
  avatarUrl?: string;
  email: string;
  authMethod: 'local' | 'google';
  firebaseUid?: string;
  passwordHash?: string;
  browserRestoreHash?: string;
  isAdmin: boolean;
  suspended: boolean;
  suspensionReason?: string;
  balances: WalletBalances;
  rainBalanceUsdt?: number;
  bonusBalanceUsdt: number;
  depositAddresses: DepositAddresses;
  totalBalanceUsd: number;
  totalDepositedUsd: number;
  totalWithdrawnUsd?: number;
  pendingTxCount?: number;
  totalTxCount?: number;
  totalBetsCount?: number;
  hasDeposited?: boolean;
  rainWagerRemainingUsd?: number;
  rainWagerTargetUsd?: number;
  bonusWagerRemainingUsd?: number;
  bonusWagerTargetUsd?: number;
  wagerRemainingUsd?: number;
  wagerCompletedUsd?: number;
  rainBypassRequirements?: boolean;
  wagerMilestones?: UserWagerMilestone[];
  clientSeed?: string;
  rainEligible: boolean;
  kycStatus: KycStatus;
  kyc?: {
    status: KycStatus;
    fullName?: string;
    country?: string;
    documentType?: string;
    documentNumberMasked?: string;
    submittedAt?: number;
    verifiedAt?: number;
    rejectionReason?: string;
  };
  twoFactorEnabled: boolean;
  emailPromosEnabled?: boolean;
  createdAt: number;
  lastActiveAt: number;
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

export interface BotUserRow {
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

export interface AdminSupportThread {
  userId: string;
  username: string;
  email: string;
  avatarUrl?: string;
  balanceUsdt?: number;
  suspended?: boolean;
  isAdmin?: boolean;
  unreadCount: number;
  lastMessage: SupportMessage | null;
  messages: SupportMessage[];
}

export interface TxNotification {
  id: string;
  txId: string;
  type: 'deposit' | 'withdrawal' | 'tip';
  status: TransactionStatus;
  amount: number;
  network?: string;
  address?: string;
  txHash?: string;
  adminNote?: string;
  message: string;
  read?: boolean;
  createdAt: number;
}

export interface AdminTxRequestAlert {
  id: string;
  txId: string;
  userId: string;
  username: string;
  email: string;
  type: 'deposit' | 'withdrawal';
  amount: number;
  network?: string;
  address?: string;
  txHash?: string;
  read?: boolean;
  createdAt: number;
}

export interface AdminUserDetailResponse {
  user: AdminUserRow & {
    firebaseUid?: string;
    totalBetProfitUsd?: number;
    fairness?: {
      clientSeed: string;
      nonce: number;
      serverSeedHash: string;
    };
    kyc: {
      status: KycStatus;
      fullName?: string;
      country?: string;
      dateOfBirth?: string;
      documentType?: string;
      documentNumberMasked?: string;
      submittedAt?: number;
      verifiedAt?: number;
      rejectionReason?: string;
    };
  };
  transactions: TransactionRecord[];
  recentBets: BetRecord[];
  supportMessages: SupportMessage[];
}
