import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  BlackjackSession,
  CashCodeClaim,
  CoinDropRecord,
  FairnessState,
  KycRecord,
  MinesSession,
  RainConfig,
  RainRound,
  SlotsSession,
  TowerSession,
  TriviaDropRecord,
  TwoFactorRecord,
  UserWagerMilestone,
  WagerLedgerEntry,
  WagerRaceRecord,
} from '../../server/types.ts';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  firebaseUid: text('firebase_uid').unique(),
  username: text('username').notNull(),
  usernameLower: text('username_lower').notNull().unique(),
  email: text('email').notNull(),
  emailLower: text('email_lower').notNull().unique(),
  avatarUrl: text('avatar_url'),
  authMethod: text('auth_method').notNull().default('local'),
  passwordHash: text('password_hash'),
  browserRestoreHash: text('browser_restore_hash'),
  isAdmin: boolean('is_admin').notNull().default(false),
  suspended: boolean('suspended').notNull().default(false),
  suspensionReason: text('suspension_reason'),
  balanceUsdt: doublePrecision('balance_usdt').notNull().default(0),
  rainBalanceUsdt: doublePrecision('rain_balance_usdt').notNull().default(0),
  bonusBalanceUsdt: doublePrecision('bonus_balance_usdt').notNull().default(0),
  erc20Address: text('erc20_address').notNull(),
  bep20Address: text('bep20_address').notNull(),
  totalDepositedUsd: doublePrecision('total_deposited_usd').notNull().default(0),
  hasDeposited: boolean('has_deposited').notNull().default(false),
  depositWagerRemainingUsd: doublePrecision('deposit_wager_remaining_usd').notNull().default(0),
  rainWagerRemainingUsd: doublePrecision('rain_wager_remaining_usd').notNull().default(0),
  rainWagerTargetUsd: doublePrecision('rain_wager_target_usd').notNull().default(0),
  bonusWagerRemainingUsd: doublePrecision('bonus_wager_remaining_usd').notNull().default(0),
  bonusWagerTargetUsd: doublePrecision('bonus_wager_target_usd').notNull().default(0),
  wagerCompletedUsd: doublePrecision('wager_completed_usd').notNull().default(0),
  rainBypassRequirements: boolean('rain_bypass_requirements').notNull().default(false),
  wagerLedger: jsonb('wager_ledger').$type<WagerLedgerEntry[]>().notNull().default([]),
  wagerMilestones: jsonb('wager_milestones').$type<UserWagerMilestone[]>().notNull().default([]),
  kyc: jsonb('kyc').$type<KycRecord>().notNull(),
  twoFactor: jsonb('two_factor').$type<TwoFactorRecord>().notNull(),
  fairness: jsonb('fairness').$type<FairnessState>().notNull(),
  activeMines: jsonb('active_mines').$type<MinesSession | null>(),
  activeTower: jsonb('active_tower').$type<TowerSession | null>(),
  activeBlackjack: jsonb('active_blackjack').$type<BlackjackSession | null>(),
  activeSlots: jsonb('active_slots').$type<SlotsSession | null>(),
  theme: text('theme').notNull().default('dark'),
  emailPromosEnabled: boolean('email_promos_enabled').notNull().default(true),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
  lastActiveAtMs: bigint('last_active_at_ms', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  authMethod: text('auth_method').notNull().default('local'),
  isAdmin: boolean('is_admin').notNull().default(false),
  stage: text('stage').notNull().default('full'),
  expiresAtMs: bigint('expires_at_ms', { mode: 'number' }).notNull(),
  lastSeenAtMs: bigint('last_seen_at_ms', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const transactions = pgTable('transactions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  currency: text('currency').notNull().default('USDT'),
  network: text('network'),
  walletType: text('wallet_type'),
  amount: doublePrecision('amount').notNull(),
  usdValue: doublePrecision('usd_value').notNull(),
  details: text('details').notNull(),
  status: text('status'),
  address: text('address'),
  txHash: text('tx_hash'),
  reviewedAtMs: bigint('reviewed_at_ms', { mode: 'number' }),
  reviewedBy: text('reviewed_by'),
  adminNote: text('admin_note'),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});

export const bets = pgTable('bets', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  username: text('username').notNull(),
  avatarUrl: text('avatar_url'),
  game: text('game').notNull(),
  currency: text('currency').notNull().default('USDT'),
  walletType: text('wallet_type').notNull().default('main'),
  betAmount: doublePrecision('bet_amount').notNull(),
  betUsd: doublePrecision('bet_usd').notNull(),
  multiplier: doublePrecision('multiplier').notNull(),
  payoutAmount: doublePrecision('payout_amount').notNull(),
  payoutUsd: doublePrecision('payout_usd').notNull(),
  profitAmount: doublePrecision('profit_amount').notNull(),
  won: boolean('won').notNull(),
  qualifiesForWager: boolean('qualifies_for_wager'),
  wagerCreditedUsd: doublePrecision('wager_credited_usd'),
  summary: text('summary').notNull(),
  serverSeedHash: text('server_seed_hash').notNull(),
  serverSeedRevealed: text('server_seed_revealed'),
  clientSeed: text('client_seed').notNull(),
  nonce: integer('nonce').notNull(),
  gameData: jsonb('game_data').$type<Record<string, unknown>>().notNull().default({}),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  username: text('username').notNull(),
  avatarUrl: text('avatar_url'),
  isAdmin: boolean('is_admin').notNull().default(false),
  type: text('type').notNull(),
  text: text('text').notNull(),
  meta: jsonb('meta').$type<Record<string, unknown> | null>(),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});

export const supportMessages = pgTable('support_messages', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  username: text('username').notNull(),
  avatarUrl: text('avatar_url'),
  senderRole: text('sender_role').notNull(),
  senderName: text('sender_name').notNull(),
  text: text('text').notNull(),
  readByAdmin: boolean('read_by_admin').notNull().default(false),
  readByUser: boolean('read_by_user').notNull().default(false),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});

export const bots = pgTable('bots', {
  id: text('id').primaryKey(),
  username: text('username').notNull(),
  avatarUrl: text('avatar_url'),
  rainAmountUsd: doublePrecision('rain_amount_usd').notNull().default(0),
  chatEnabled: boolean('chat_enabled').notNull().default(true),
  rainEnabled: boolean('rain_enabled').notNull().default(true),
  customPhrases: jsonb('custom_phrases').$type<string[] | null>(),
  lastChattedAtMs: bigint('last_chatted_at_ms', { mode: 'number' }),
  lastClaimedRoundId: text('last_claimed_round_id'),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});

export const promoBanners = pgTable('promo_banners', {
  id: text('id').primaryKey(),
  enabled: boolean('enabled').notNull().default(true),
  badge: text('badge').notNull(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  ctaText: text('cta_text').notNull(),
  ctaTarget: text('cta_target').notNull(),
  accentColor: text('accent_color').notNull(),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
  updatedAtMs: bigint('updated_at_ms', { mode: 'number' }).notNull(),
});

export const depositCurrencies = pgTable('deposit_currencies', {
  id: text('id').primaryKey(),
  symbol: text('symbol').notNull(),
  name: text('name').notNull(),
  network: text('network').notNull(),
  address: text('address').notNull(),
  usdRate: doublePrecision('usd_rate').notNull().default(1),
  minDepositUsd: doublePrecision('min_deposit_usd').notNull().default(1),
  enabled: boolean('enabled').notNull().default(true),
  isDefault: boolean('is_default').notNull().default(false),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
  updatedAtMs: bigint('updated_at_ms', { mode: 'number' }).notNull(),
});

export const cashCodes = pgTable('cash_codes', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  amountUsdt: doublePrecision('amount_usdt').notNull(),
  maxUses: integer('max_uses').notNull(),
  wagerMultiplier: doublePrecision('wager_multiplier').notNull().default(0),
  note: text('note'),
  enabled: boolean('enabled').notNull().default(true),
  expiresAtMs: bigint('expires_at_ms', { mode: 'number' }),
  claims: jsonb('claims').$type<CashCodeClaim[]>().notNull().default([]),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
  updatedAtMs: bigint('updated_at_ms', { mode: 'number' }).notNull(),
});

export const coinDrops = pgTable('coin_drops', {
  id: text('id').primaryKey(),
  data: jsonb('data').$type<CoinDropRecord>().notNull(),
  startedAtMs: bigint('started_at_ms', { mode: 'number' }).notNull(),
});

export const triviaDrops = pgTable('trivia_drops', {
  id: text('id').primaryKey(),
  data: jsonb('data').$type<TriviaDropRecord>().notNull(),
  startedAtMs: bigint('started_at_ms', { mode: 'number' }).notNull(),
});

export const wagerRaces = pgTable('wager_races', {
  id: text('id').primaryKey(),
  data: jsonb('data').$type<WagerRaceRecord>().notNull(),
  startedAtMs: bigint('started_at_ms', { mode: 'number' }).notNull(),
});

export const rainRounds = pgTable('rain_rounds', {
  roundId: text('round_id').primaryKey(),
  rainType: text('rain_type').notNull().default('balance'),
  status: text('status').notNull(),
  data: jsonb('data').$type<RainRound>().notNull(),
  startedAtMs: bigint('started_at_ms', { mode: 'number' }).notNull(),
});

export const adminLogs = pgTable('admin_logs', {
  id: text('id').primaryKey(),
  adminEmail: text('admin_email').notNull(),
  action: text('action').notNull(),
  targetUserId: text('target_user_id'),
  targetUsername: text('target_username'),
  reason: text('reason').notNull(),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});

export const kycDocumentHashes = pgTable('kyc_document_hashes', {
  docHash: text('doc_hash').primaryKey(),
  userId: text('user_id').notNull(),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});

export const platformState = pgTable('platform_state', {
  key: text('key').primaryKey(),
  rainConfig: jsonb('rain_config').$type<RainConfig>().notNull(),
  nextRainAtMs: bigint('next_rain_at_ms', { mode: 'number' }).notNull(),
  nextWagerRainAtMs: bigint('next_wager_rain_at_ms', { mode: 'number' }).notNull(),
  pinnedChatMessageId: text('pinned_chat_message_id'),
  flags: jsonb('flags').$type<Record<string, boolean>>().notNull().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailLogs = pgTable('email_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  recipientEmail: text('recipient_email').notNull(),
  category: text('category').notNull(),
  subject: text('subject').notNull(),
  status: text('status').notNull(),
  provider: text('provider').notNull(),
  errorMessage: text('error_message'),
  createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
});
