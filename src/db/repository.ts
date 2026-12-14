import { and, desc, eq, lt, or } from 'drizzle-orm';
import { db, isPostgresConfigured } from './index.ts';
import { flushLocalDbSync, localDb } from './localStore.ts';
import { trackDbWrite } from './writeTracker.ts';
import {
  adminLogs,
  bets,
  bots,
  cashCodes,
  chatMessages,
  coinDrops,
  depositCurrencies,
  emailLogs,
  kycDocumentHashes,
  platformState,
  promoBanners,
  rainRounds,
  sessions,
  supportMessages,
  transactions,
  triviaDrops,
  users,
  wagerRaces,
} from './schema.ts';
import { sha256Hex } from '../../server/cryptoUtils.ts';
import type {
  AdminAuditLog,
  AuthMethod,
  BetRecord,
  BotUserRecord,
  CashCodeRecord,
  ChatMessage,
  CoinDropRecord,
  DepositCurrencyConfig,
  EmailLogCategory,
  EmailLogRecord,
  EmailLogStatus,
  PromoBannerConfig,
  RainConfig,
  RainRound,
  SupportMessage,
  TransactionRecord,
  TransactionStatus,
  TriviaDropRecord,
  UserRecord,
  WagerRaceRecord,
  WalletType,
} from '../../server/types.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`[DB] ${context}:`, error);
  return new Error('Database query failed. Please try again later.', { cause: error });
}

export function userRecordToRow(user: UserRecord): typeof users.$inferInsert {
  return {
    id: user.id,
    firebaseUid: user.firebaseUid ?? null,
    username: user.username,
    usernameLower: user.username.toLowerCase(),
    email: user.email,
    emailLower: user.email.toLowerCase(),
    avatarUrl: user.avatarUrl ?? null,
    authMethod: user.authMethod,
    passwordHash: user.passwordHash ?? null,
    browserRestoreHash: user.browserRestoreHash ?? null,
    isAdmin: Boolean(user.isAdmin),
    suspended: Boolean(user.suspended),
    suspensionReason: user.suspensionReason ?? null,
    balanceUsdt: Number(user.balances?.USDT || 0),
    rainBalanceUsdt: Number(user.rainBalanceUsdt || 0),
    bonusBalanceUsdt: Number(user.bonusBalanceUsdt || 0),
    erc20Address: user.depositAddresses?.ERC20 || '',
    bep20Address: user.depositAddresses?.BEP20 || '',
    totalDepositedUsd: Number(user.totalDepositedUsd || 0),
    hasDeposited: Boolean(user.hasDeposited),
    depositWagerRemainingUsd: Number(user.depositWagerRemainingUsd || 0),
    rainWagerRemainingUsd: Number(user.rainWagerRemainingUsd || 0),
    rainWagerTargetUsd: Number(user.rainWagerTargetUsd || 0),
    bonusWagerRemainingUsd: Number(user.bonusWagerRemainingUsd || 0),
    bonusWagerTargetUsd: Number(user.bonusWagerTargetUsd || 0),
    wagerCompletedUsd: Number(user.wagerCompletedUsd || 0),
    rainBypassRequirements: Boolean(user.rainBypassRequirements),
    wagerLedger: Array.isArray(user.wagerLedger) ? user.wagerLedger.slice(-600) : [],
    wagerMilestones: Array.isArray(user.wagerMilestones) ? user.wagerMilestones.slice(0, 40) : [],
    kyc: user.kyc,
    twoFactor: user.twoFactor,
    fairness: user.fairness,
    activeMines: user.activeMines ?? null,
    activeTower: user.activeTower ?? null,
    activeBlackjack: user.activeBlackjack ?? null,
    theme: user.theme === 'light' ? 'light' : 'dark',
    emailPromosEnabled: user.emailPromosEnabled !== false,
    createdAtMs: Number(user.createdAt || Date.now()),
    lastActiveAtMs: Number(user.lastActiveAt || Date.now()),
    updatedAt: new Date(),
  };
}

export function rowToUserRecord(row: typeof users.$inferSelect): UserRecord {
  return {
    id: row.id,
    firebaseUid: row.firebaseUid ?? undefined,
    username: row.username,
    avatarUrl: row.avatarUrl ?? undefined,
    email: row.email,
    authMethod: row.authMethod === 'google' ? 'google' : 'local',
    passwordHash: row.passwordHash ?? undefined,
    browserRestoreHash: row.browserRestoreHash ?? undefined,
    isAdmin: Boolean(row.isAdmin),
    suspended: Boolean(row.suspended),
    suspensionReason: row.suspensionReason ?? undefined,
    balances: { USDT: Number(row.balanceUsdt || 0) },
    rainBalanceUsdt: Number(row.rainBalanceUsdt || 0),
    bonusBalanceUsdt: Number(row.bonusBalanceUsdt || 0),
    depositAddresses: {
      ERC20: row.erc20Address,
      BEP20: row.bep20Address,
    },
    totalDepositedUsd: Number(row.totalDepositedUsd || 0),
    hasDeposited: Boolean(row.hasDeposited),
    depositWagerRemainingUsd: Number(row.depositWagerRemainingUsd || 0),
    rainWagerRemainingUsd: Number(row.rainWagerRemainingUsd || 0),
    rainWagerTargetUsd: Number(row.rainWagerTargetUsd || 0),
    bonusWagerRemainingUsd: Number(row.bonusWagerRemainingUsd || 0),
    bonusWagerTargetUsd: Number(row.bonusWagerTargetUsd || 0),
    wagerCompletedUsd: Number(row.wagerCompletedUsd || 0),
    rainBypassRequirements: Boolean(row.rainBypassRequirements),
    wagerLedger: Array.isArray(row.wagerLedger) ? row.wagerLedger : [],
    wagerMilestones: Array.isArray(row.wagerMilestones) ? row.wagerMilestones : [],
    kyc: row.kyc,
    twoFactor: row.twoFactor,
    fairness: row.fairness,
    activeMines: row.activeMines ?? undefined,
    activeTower: row.activeTower ?? undefined,
    activeBlackjack: row.activeBlackjack ?? undefined,
    theme: row.theme === 'light' ? 'light' : 'dark',
    emailPromosEnabled: row.emailPromosEnabled !== false,
    createdAt: Number(row.createdAtMs),
    lastActiveAt: Number(row.lastActiveAtMs),
  };
}

export function upsertUserDb(user: UserRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertUser(user);
        return;
      }
      try {
        const row = userRecordToRow(user);
        await db
          .insert(users)
          .values(row)
          .onConflictDoUpdate({
            target: users.id,
            set: {
              firebaseUid: row.firebaseUid,
              username: row.username,
              usernameLower: row.usernameLower,
              email: row.email,
              emailLower: row.emailLower,
              avatarUrl: row.avatarUrl,
              authMethod: row.authMethod,
              passwordHash: row.passwordHash,
              browserRestoreHash: row.browserRestoreHash,
              isAdmin: row.isAdmin,
              suspended: row.suspended,
              suspensionReason: row.suspensionReason,
              balanceUsdt: row.balanceUsdt,
              rainBalanceUsdt: row.rainBalanceUsdt,
              bonusBalanceUsdt: row.bonusBalanceUsdt,
              erc20Address: row.erc20Address,
              bep20Address: row.bep20Address,
              totalDepositedUsd: row.totalDepositedUsd,
              hasDeposited: row.hasDeposited,
              depositWagerRemainingUsd: row.depositWagerRemainingUsd,
              rainWagerRemainingUsd: row.rainWagerRemainingUsd,
              rainWagerTargetUsd: row.rainWagerTargetUsd,
              bonusWagerRemainingUsd: row.bonusWagerRemainingUsd,
              bonusWagerTargetUsd: row.bonusWagerTargetUsd,
              wagerCompletedUsd: row.wagerCompletedUsd,
              rainBypassRequirements: row.rainBypassRequirements,
              wagerLedger: row.wagerLedger,
              wagerMilestones: row.wagerMilestones,
              kyc: row.kyc,
              twoFactor: row.twoFactor,
              fairness: row.fairness,
              activeMines: row.activeMines,
              activeTower: row.activeTower,
              activeBlackjack: row.activeBlackjack,
              theme: row.theme,
              emailPromosEnabled: row.emailPromosEnabled,
              lastActiveAtMs: row.lastActiveAtMs,
              updatedAt: new Date(),
            },
          });
      } catch (error) {
        throw wrapDbError('upsertUserDb', error);
      }
    })()
  );
}

export async function getUserByIdDb(userId: string): Promise<UserRecord | null> {
  if (!isPostgresConfigured()) {
    return localDb.getUserById(userId);
  }
  try {
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return rows[0] ? rowToUserRecord(rows[0]) : null;
  } catch (error) {
    throw wrapDbError('getUserByIdDb', error);
  }
}

export interface SessionRecordRow {
  id: string;
  userId: string;
  email: string;
  authMethod: AuthMethod;
  isAdmin: boolean;
  stage: 'full' | 'pending_2fa';
  expiresAtMs: number;
  lastSeenAtMs: number;
}

export function createSessionDb(params: {
  id: string;
  rawToken: string;
  userId: string;
  email: string;
  authMethod: AuthMethod;
  isAdmin: boolean;
  stage: 'full' | 'pending_2fa';
  expiresAtMs: number;
}): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.createSession(params);
        return;
      }
      try {
        const now = Date.now();
        await db
          .insert(sessions)
          .values({
            id: params.id,
            tokenHash: sha256Hex(params.rawToken),
            userId: params.userId,
            email: params.email.toLowerCase(),
            authMethod: params.authMethod,
            isAdmin: params.isAdmin,
            stage: params.stage,
            expiresAtMs: params.expiresAtMs,
            lastSeenAtMs: now,
          })
          .onConflictDoUpdate({
            target: sessions.tokenHash,
            set: {
              stage: params.stage,
              expiresAtMs: params.expiresAtMs,
              lastSeenAtMs: now,
            },
          });
      } catch (error) {
        throw wrapDbError('createSessionDb', error);
      }
    })()
  );
}

export async function getSessionByTokenDb(rawToken: string): Promise<SessionRecordRow | null> {
  if (!isPostgresConfigured()) {
    return localDb.getSessionByToken(rawToken);
  }
  try {
    const tokenHash = sha256Hex(rawToken);
    const rows = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    if (Number(row.expiresAtMs) <= Date.now()) {
      await db.delete(sessions).where(eq(sessions.id, row.id));
      return null;
    }
    return {
      id: row.id,
      userId: row.userId,
      email: row.email,
      authMethod: row.authMethod === 'google' ? 'google' : 'local',
      isAdmin: Boolean(row.isAdmin),
      stage: row.stage === 'pending_2fa' ? 'pending_2fa' : 'full',
      expiresAtMs: Number(row.expiresAtMs),
      lastSeenAtMs: Number(row.lastSeenAtMs),
    };
  } catch (error) {
    throw wrapDbError('getSessionByTokenDb', error);
  }
}

export function touchSessionDb(sessionId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.touchSession(sessionId);
        return;
      }
      try {
        await db
          .update(sessions)
          .set({ lastSeenAtMs: Date.now() })
          .where(eq(sessions.id, sessionId));
      } catch (error) {
        console.error('[DB] touchSessionDb warning:', error);
      }
    })()
  );
}

export function deleteSessionByTokenDb(rawToken: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.deleteSessionByToken(rawToken);
        return;
      }
      try {
        await db.delete(sessions).where(eq(sessions.tokenHash, sha256Hex(rawToken)));
      } catch (error) {
        throw wrapDbError('deleteSessionByTokenDb', error);
      }
    })()
  );
}

export function deleteExpiredSessionsDb(): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.deleteExpiredSessions();
        return;
      }
      try {
        await db.delete(sessions).where(lt(sessions.expiresAtMs, Date.now()));
      } catch (error) {
        console.error('[DB] deleteExpiredSessionsDb warning:', error);
      }
    })()
  );
}

export function upsertTransactionDb(tx: TransactionRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertTransaction(tx);
        return;
      }
      try {
        await db
          .insert(transactions)
          .values({
            id: tx.id,
            userId: tx.userId,
            type: tx.type,
            currency: tx.currency,
            network: tx.network ?? null,
            walletType: tx.walletType ?? null,
            amount: Number(tx.amount),
            usdValue: Number(tx.usdValue),
            details: tx.details,
            status: tx.status ?? null,
            address: tx.address ?? null,
            txHash: tx.txHash ?? null,
            reviewedAtMs: tx.reviewedAt ?? null,
            reviewedBy: tx.reviewedBy ?? null,
            adminNote: tx.adminNote ?? null,
            createdAtMs: Number(tx.createdAt),
          })
          .onConflictDoUpdate({
            target: transactions.id,
            set: {
              usdValue: Number(tx.usdValue),
              details: tx.details,
              status: tx.status ?? null,
              txHash: tx.txHash ?? null,
              reviewedAtMs: tx.reviewedAt ?? null,
              reviewedBy: tx.reviewedBy ?? null,
              adminNote: tx.adminNote ?? null,
            },
          });
      } catch (error) {
        throw wrapDbError('upsertTransactionDb', error);
      }
    })()
  );
}

export function upsertBetDb(bet: BetRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertBet(bet);
        return;
      }
      try {
        await db
          .insert(bets)
          .values({
            id: bet.id,
            userId: bet.userId,
            username: bet.username,
            avatarUrl: bet.avatarUrl ?? null,
            game: bet.game,
            currency: bet.currency,
            walletType: bet.walletType || 'main',
            betAmount: Number(bet.betAmount),
            betUsd: Number(bet.betUsd),
            multiplier: Number(bet.multiplier),
            payoutAmount: Number(bet.payoutAmount),
            payoutUsd: Number(bet.payoutUsd),
            profitAmount: Number(bet.profitAmount),
            won: Boolean(bet.won),
            qualifiesForWager: bet.qualifiesForWager ?? null,
            wagerCreditedUsd: bet.wagerCreditedUsd ?? null,
            summary: bet.summary,
            serverSeedHash: bet.serverSeedHash,
            serverSeedRevealed: bet.serverSeedRevealed ?? null,
            clientSeed: bet.clientSeed,
            nonce: Math.trunc(bet.nonce),
            gameData: bet.gameData || {},
            createdAtMs: Number(bet.createdAt),
          })
          .onConflictDoUpdate({
            target: bets.id,
            set: {
              username: bet.username,
              avatarUrl: bet.avatarUrl ?? null,
              serverSeedRevealed: bet.serverSeedRevealed ?? null,
            },
          });
      } catch (error) {
        throw wrapDbError('upsertBetDb', error);
      }
    })()
  );
}

export function revealBetsServerSeedDb(
  userId: string,
  serverSeedHash: string,
  revealedServerSeed: string
): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.revealBetsServerSeed(serverSeedHash, revealedServerSeed);
        return;
      }
      try {
        await db
          .update(bets)
          .set({ serverSeedRevealed: revealedServerSeed })
          .where(eq(bets.serverSeedHash, serverSeedHash));
      } catch (error) {
        console.error('[DB] revealBetsServerSeedDb warning:', error);
      }
    })()
  );
}

export function updateUserReferencesForProfileDb(
  userId: string,
  username: string,
  avatarUrl: string | undefined,
  isAdmin: boolean
): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.updateUserReferencesForProfile(userId, username, avatarUrl, isAdmin);
        return;
      }
      try {
        await db
          .update(bets)
          .set({ username, avatarUrl: avatarUrl ?? null })
          .where(eq(bets.userId, userId));

        await db
          .update(chatMessages)
          .set(isAdmin ? { avatarUrl: avatarUrl ?? null } : { username, avatarUrl: avatarUrl ?? null })
          .where(eq(chatMessages.userId, userId));
      } catch (error) {
        console.error('[DB] updateUserReferencesForProfileDb warning:', error);
      }
    })()
  );
}

export function upsertChatMessageDb(msg: ChatMessage): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertChatMessage(msg);
        return;
      }
      try {
        await db
          .insert(chatMessages)
          .values({
            id: msg.id,
            userId: msg.userId,
            username: msg.username,
            avatarUrl: msg.avatarUrl ?? null,
            isAdmin: Boolean(msg.isAdmin),
            type: msg.type,
            text: msg.text,
            meta: msg.meta ?? null,
            createdAtMs: Number(msg.createdAt),
          })
          .onConflictDoNothing();
      } catch (error) {
        throw wrapDbError('upsertChatMessageDb', error);
      }
    })()
  );
}

export function deleteChatMessageDb(messageId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.deleteChatMessage(messageId);
        return;
      }
      try {
        await db.delete(chatMessages).where(eq(chatMessages.id, messageId));
      } catch (error) {
        throw wrapDbError('deleteChatMessageDb', error);
      }
    })()
  );
}

export function clearChatMessagesDb(): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.clearChatMessages();
        return;
      }
      try {
        await db.delete(chatMessages);
      } catch (error) {
        throw wrapDbError('clearChatMessagesDb', error);
      }
    })()
  );
}

export function upsertSupportMessageDb(msg: SupportMessage): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertSupportMessage(msg);
        return;
      }
      try {
        await db
          .insert(supportMessages)
          .values({
            id: msg.id,
            userId: msg.userId,
            username: msg.username,
            avatarUrl: msg.avatarUrl ?? null,
            senderRole: msg.senderRole,
            senderName: msg.senderName,
            text: msg.text,
            readByAdmin: Boolean(msg.readByAdmin),
            readByUser: Boolean(msg.readByUser),
            createdAtMs: Number(msg.createdAt),
          })
          .onConflictDoUpdate({
            target: supportMessages.id,
            set: {
              readByAdmin: Boolean(msg.readByAdmin),
              readByUser: Boolean(msg.readByUser),
            },
          });
      } catch (error) {
        throw wrapDbError('upsertSupportMessageDb', error);
      }
    })()
  );
}

export function markSupportReadByUserDb(userId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.markSupportReadByUser(userId);
        return;
      }
      try {
        await db
          .update(supportMessages)
          .set({ readByUser: true })
          .where(eq(supportMessages.userId, userId));
      } catch (error) {
        throw wrapDbError('markSupportReadByUserDb', error);
      }
    })()
  );
}

export function markSupportReadByAdminDb(userId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.markSupportReadByAdmin(userId);
        return;
      }
      try {
        await db
          .update(supportMessages)
          .set({ readByAdmin: true })
          .where(eq(supportMessages.userId, userId));
      } catch (error) {
        throw wrapDbError('markSupportReadByAdminDb', error);
      }
    })()
  );
}

export function upsertBotDb(bot: BotUserRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertBot(bot);
        return;
      }
      try {
        await db
          .insert(bots)
          .values({
            id: bot.id,
            username: bot.username,
            avatarUrl: bot.avatarUrl ?? null,
            rainAmountUsd: Number(bot.rainAmountUsd || 0),
            chatEnabled: Boolean(bot.chatEnabled),
            rainEnabled: Boolean(bot.rainEnabled),
            customPhrases: bot.customPhrases ?? null,
            lastChattedAtMs: bot.lastChattedAt ?? null,
            lastClaimedRoundId: bot.lastClaimedRoundId ?? null,
            createdAtMs: Number(bot.createdAt),
          })
          .onConflictDoUpdate({
            target: bots.id,
            set: {
              username: bot.username,
              avatarUrl: bot.avatarUrl ?? null,
              rainAmountUsd: Number(bot.rainAmountUsd || 0),
              chatEnabled: Boolean(bot.chatEnabled),
              rainEnabled: Boolean(bot.rainEnabled),
              customPhrases: bot.customPhrases ?? null,
              lastChattedAtMs: bot.lastChattedAt ?? null,
              lastClaimedRoundId: bot.lastClaimedRoundId ?? null,
            },
          });
      } catch (error) {
        throw wrapDbError('upsertBotDb', error);
      }
    })()
  );
}

export function deleteBotDb(botId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.deleteBot(botId);
        return;
      }
      try {
        await db.delete(bots).where(eq(bots.id, botId));
      } catch (error) {
        throw wrapDbError('deleteBotDb', error);
      }
    })()
  );
}

export function upsertPromoBannerDb(banner: PromoBannerConfig): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertPromoBanner(banner);
        return;
      }
      try {
        await db
          .insert(promoBanners)
          .values({
            id: banner.id,
            enabled: Boolean(banner.enabled),
            badge: banner.badge,
            title: banner.title,
            subtitle: banner.subtitle,
            ctaText: banner.ctaText,
            ctaTarget: banner.ctaTarget,
            accentColor: banner.accentColor,
            createdAtMs: Number(banner.createdAt),
            updatedAtMs: Number(banner.updatedAt),
          })
          .onConflictDoUpdate({
            target: promoBanners.id,
            set: {
              enabled: Boolean(banner.enabled),
              badge: banner.badge,
              title: banner.title,
              subtitle: banner.subtitle,
              ctaText: banner.ctaText,
              ctaTarget: banner.ctaTarget,
              accentColor: banner.accentColor,
              updatedAtMs: Number(banner.updatedAt),
            },
          });
      } catch (error) {
        throw wrapDbError('upsertPromoBannerDb', error);
      }
    })()
  );
}

export function deletePromoBannerDb(bannerId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.deletePromoBanner(bannerId);
        return;
      }
      try {
        await db.delete(promoBanners).where(eq(promoBanners.id, bannerId));
      } catch (error) {
        throw wrapDbError('deletePromoBannerDb', error);
      }
    })()
  );
}

export function upsertDepositCurrencyDb(cur: DepositCurrencyConfig): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertDepositCurrency(cur);
        return;
      }
      try {
        await db
          .insert(depositCurrencies)
          .values({
            id: cur.id,
            symbol: cur.symbol,
            name: cur.name,
            network: cur.network,
            address: cur.address,
            usdRate: Number(cur.usdRate),
            minDepositUsd: Number(cur.minDepositUsd),
            enabled: Boolean(cur.enabled),
            isDefault: Boolean(cur.isDefault),
            createdAtMs: Number(cur.createdAt),
            updatedAtMs: Number(cur.updatedAt),
          })
          .onConflictDoUpdate({
            target: depositCurrencies.id,
            set: {
              symbol: cur.symbol,
              name: cur.name,
              network: cur.network,
              address: cur.address,
              usdRate: Number(cur.usdRate),
              minDepositUsd: Number(cur.minDepositUsd),
              enabled: Boolean(cur.enabled),
              isDefault: Boolean(cur.isDefault),
              updatedAtMs: Number(cur.updatedAt),
            },
          });
      } catch (error) {
        throw wrapDbError('upsertDepositCurrencyDb', error);
      }
    })()
  );
}

export function deleteDepositCurrencyDb(currencyId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.deleteDepositCurrency(currencyId);
        return;
      }
      try {
        await db.delete(depositCurrencies).where(eq(depositCurrencies.id, currencyId));
      } catch (error) {
        throw wrapDbError('deleteDepositCurrencyDb', error);
      }
    })()
  );
}

export function upsertCashCodeDb(code: CashCodeRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertCashCode(code);
        return;
      }
      try {
        await db
          .insert(cashCodes)
          .values({
            id: code.id,
            code: code.code,
            amountUsdt: Number(code.amountUsdt),
            maxUses: Math.trunc(code.maxUses),
            wagerMultiplier: Number(code.wagerMultiplier),
            note: code.note ?? null,
            enabled: Boolean(code.enabled),
            expiresAtMs: code.expiresAt ?? null,
            claims: Array.isArray(code.claims) ? code.claims : [],
            createdAtMs: Number(code.createdAt),
            updatedAtMs: Number(code.updatedAt),
          })
          .onConflictDoUpdate({
            target: cashCodes.id,
            set: {
              amountUsdt: Number(code.amountUsdt),
              maxUses: Math.trunc(code.maxUses),
              wagerMultiplier: Number(code.wagerMultiplier),
              note: code.note ?? null,
              enabled: Boolean(code.enabled),
              expiresAtMs: code.expiresAt ?? null,
              claims: Array.isArray(code.claims) ? code.claims : [],
              updatedAtMs: Number(code.updatedAt),
            },
          });
      } catch (error) {
        throw wrapDbError('upsertCashCodeDb', error);
      }
    })()
  );
}

export function deleteCashCodeDb(codeId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.deleteCashCode(codeId);
        return;
      }
      try {
        await db.delete(cashCodes).where(eq(cashCodes.id, codeId));
      } catch (error) {
        throw wrapDbError('deleteCashCodeDb', error);
      }
    })()
  );
}

export function upsertCoinDropDb(drop: CoinDropRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertCoinDrop(drop);
        return;
      }
      try {
        await db
          .insert(coinDrops)
          .values({
            id: drop.id,
            data: drop,
            startedAtMs: Number(drop.startedAt),
          })
          .onConflictDoUpdate({
            target: coinDrops.id,
            set: { data: drop },
          });
      } catch (error) {
        throw wrapDbError('upsertCoinDropDb', error);
      }
    })()
  );
}

export function upsertTriviaDropDb(trivia: TriviaDropRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertTriviaDrop(trivia);
        return;
      }
      try {
        await db
          .insert(triviaDrops)
          .values({
            id: trivia.id,
            data: trivia,
            startedAtMs: Number(trivia.startedAt),
          })
          .onConflictDoUpdate({
            target: triviaDrops.id,
            set: { data: trivia },
          });
      } catch (error) {
        throw wrapDbError('upsertTriviaDropDb', error);
      }
    })()
  );
}

export function upsertWagerRaceDb(race: WagerRaceRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertWagerRace(race);
        return;
      }
      try {
        await db
          .insert(wagerRaces)
          .values({
            id: race.id,
            data: race,
            startedAtMs: Number(race.startedAt),
          })
          .onConflictDoUpdate({
            target: wagerRaces.id,
            set: { data: race },
          });
      } catch (error) {
        throw wrapDbError('upsertWagerRaceDb', error);
      }
    })()
  );
}

export function upsertRainRoundDb(round: RainRound): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertRainRound(round);
        return;
      }
      try {
        await db
          .insert(rainRounds)
          .values({
            roundId: round.roundId,
            rainType: round.rainType || 'balance',
            status: round.status,
            data: round,
            startedAtMs: Number(round.startedAt),
          })
          .onConflictDoUpdate({
            target: rainRounds.roundId,
            set: {
              rainType: round.rainType || 'balance',
              status: round.status,
              data: round,
              startedAtMs: Number(round.startedAt),
            },
          });
      } catch (error) {
        throw wrapDbError('upsertRainRoundDb', error);
      }
    })()
  );
}

export function insertAdminLogDb(log: AdminAuditLog): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.insertAdminLog(log);
        return;
      }
      try {
        await db
          .insert(adminLogs)
          .values({
            id: log.id,
            adminEmail: log.adminEmail,
            action: log.action,
            targetUserId: log.targetUserId ?? null,
            targetUsername: log.targetUsername ?? null,
            reason: log.reason,
            createdAtMs: Number(log.createdAt),
          })
          .onConflictDoNothing();
      } catch (error) {
        throw wrapDbError('insertAdminLogDb', error);
      }
    })()
  );
}

export function insertEmailLogDb(entry: EmailLogRecord): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.insertEmailLog(entry);
        return;
      }
      try {
        await db
          .insert(emailLogs)
          .values({
            id: entry.id,
            userId: entry.userId ?? null,
            recipientEmail: entry.recipientEmail,
            category: entry.category,
            subject: entry.subject,
            status: entry.status,
            provider: entry.provider,
            errorMessage: entry.errorMessage ?? null,
            createdAtMs: Number(entry.createdAt),
          })
          .onConflictDoNothing();
      } catch (error) {
        throw wrapDbError('insertEmailLogDb', error);
      }
    })()
  );
}

export function upsertKycHashDb(docHash: string, userId: string): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.upsertKycHash(docHash, userId);
        return;
      }
      try {
        await db
          .insert(kycDocumentHashes)
          .values({
            docHash,
            userId,
            createdAtMs: Date.now(),
          })
          .onConflictDoUpdate({
            target: kycDocumentHashes.docHash,
            set: { userId },
          });
      } catch (error) {
        throw wrapDbError('upsertKycHashDb', error);
      }
    })()
  );
}

export function savePlatformStateDb(params: {
  rainConfig: RainConfig;
  nextRainAt: number;
  nextWagerRainAt: number;
  pinnedChatMessageId?: string | null;
  flags?: Record<string, boolean>;
}): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.savePlatformState(params);
        return;
      }
      try {
        await db
          .insert(platformState)
          .values({
            key: 'default',
            rainConfig: params.rainConfig,
            nextRainAtMs: Number(params.nextRainAt || Date.now()),
            nextWagerRainAtMs: Number(params.nextWagerRainAt || Date.now()),
            pinnedChatMessageId: params.pinnedChatMessageId ?? null,
            flags: params.flags || {},
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: platformState.key,
            set: {
              rainConfig: params.rainConfig,
              nextRainAtMs: Number(params.nextRainAt || Date.now()),
              nextWagerRainAtMs: Number(params.nextWagerRainAt || Date.now()),
              pinnedChatMessageId: params.pinnedChatMessageId ?? null,
              flags: params.flags || {},
              updatedAt: new Date(),
            },
          });
      } catch (error) {
        throw wrapDbError('savePlatformStateDb', error);
      }
    })()
  );
}

export interface LoadedDbSnapshot {
  hasPlatformRow: boolean;
  platformRow?: {
    rainConfig: RainConfig;
    nextRainAtMs: number;
    nextWagerRainAtMs: number;
    pinnedChatMessageId: string | null;
    flags: Record<string, boolean>;
  };
  users: UserRecord[];
  bots: BotUserRecord[];
  promoBanners: PromoBannerConfig[];
  depositCurrencies: DepositCurrencyConfig[];
  cashCodes: CashCodeRecord[];
  coinDrops: CoinDropRecord[];
  triviaDrops: TriviaDropRecord[];
  wagerRaces: WagerRaceRecord[];
  rainRounds: RainRound[];
  transactions: TransactionRecord[];
  bets: BetRecord[];
  chatMessages: ChatMessage[];
  supportMessages: SupportMessage[];
  adminLogs: AdminAuditLog[];
  emailLogs: EmailLogRecord[];
  kycDocumentHashes: Record<string, string>;
}

export async function fetchAllSnapshotFromDb(): Promise<LoadedDbSnapshot> {
  if (!isPostgresConfigured()) {
    return localDb.fetchAllSnapshot();
  }
  try {
    const [
      platformRows,
      userRows,
      botRows,
      bannerRows,
      currencyRows,
      cashCodeRows,
      coinDropRows,
      triviaDropRows,
      wagerRaceRows,
      liveRainRoundRows,
      balanceRainRoundRows,
      wagerRainRoundRows,
      txRows,
      betRows,
      chatRows,
      supportRows,
      adminLogRows,
      emailLogRows,
      kycRows,
    ] = await Promise.all([
      db.select().from(platformState).where(eq(platformState.key, 'default')).limit(1),
      db.select().from(users),
      db.select().from(bots),
      db.select().from(promoBanners).orderBy(desc(promoBanners.createdAtMs)),
      db.select().from(depositCurrencies).orderBy(depositCurrencies.createdAtMs),
      db.select().from(cashCodes).orderBy(desc(cashCodes.createdAtMs)),
      db.select().from(coinDrops).orderBy(desc(coinDrops.startedAtMs)).limit(40),
      db.select().from(triviaDrops).orderBy(desc(triviaDrops.startedAtMs)).limit(40),
      db.select().from(wagerRaces).orderBy(desc(wagerRaces.startedAtMs)).limit(20),
      db.select().from(rainRounds).where(eq(rainRounds.status, 'LIVE')).orderBy(desc(rainRounds.startedAtMs)),
      db
        .select()
        .from(rainRounds)
        .where(and(eq(rainRounds.rainType, 'balance')))
        .orderBy(desc(rainRounds.startedAtMs))
        .limit(40),
      db
        .select()
        .from(rainRounds)
        .where(and(eq(rainRounds.rainType, 'wager')))
        .orderBy(desc(rainRounds.startedAtMs))
        .limit(40),
      db
        .select()
        .from(transactions)
        .where(or(eq(transactions.status, 'pending'), lt(transactions.createdAtMs, 9_999_999_999_999)))
        .orderBy(desc(transactions.createdAtMs))
        .limit(2500),
      db.select().from(bets).orderBy(desc(bets.createdAtMs)).limit(200),
      db.select().from(chatMessages).orderBy(desc(chatMessages.createdAtMs)).limit(200),
      db.select().from(supportMessages).orderBy(desc(supportMessages.createdAtMs)).limit(1500),
      db.select().from(adminLogs).orderBy(desc(adminLogs.createdAtMs)).limit(200),
      db.select().from(emailLogs).orderBy(desc(emailLogs.createdAtMs)).limit(250),
      db.select().from(kycDocumentHashes),
    ]);

    const rainRoundsById = new Map<string, RainRound>();
    for (const row of [...liveRainRoundRows, ...balanceRainRoundRows, ...wagerRainRoundRows]) {
      if (!rainRoundsById.has(row.roundId)) {
        rainRoundsById.set(row.roundId, row.data);
      }
    }
    const mergedRainRounds = Array.from(rainRoundsById.values()).sort(
      (a, b) => Number(b.startedAt || 0) - Number(a.startedAt || 0)
    );

    const pRow = platformRows[0];
    const kycMap: Record<string, string> = {};
    for (const k of kycRows) {
      kycMap[k.docHash] = k.userId;
    }

    return {
      hasPlatformRow: Boolean(pRow),
      platformRow: pRow
        ? {
            rainConfig: pRow.rainConfig,
            nextRainAtMs: Number(pRow.nextRainAtMs),
            nextWagerRainAtMs: Number(pRow.nextWagerRainAtMs),
            pinnedChatMessageId: pRow.pinnedChatMessageId ?? null,
            flags: pRow.flags || {},
          }
        : undefined,
      users: userRows.map(rowToUserRecord),
      bots: botRows.map((b) => ({
        id: b.id,
        username: b.username,
        avatarUrl: b.avatarUrl ?? undefined,
        rainAmountUsd: Number(b.rainAmountUsd || 0),
        chatEnabled: Boolean(b.chatEnabled),
        rainEnabled: Boolean(b.rainEnabled),
        customPhrases: Array.isArray(b.customPhrases) ? b.customPhrases : undefined,
        lastChattedAt: b.lastChattedAtMs ?? undefined,
        lastClaimedRoundId: b.lastClaimedRoundId ?? undefined,
        createdAt: Number(b.createdAtMs),
      })),
      promoBanners: bannerRows.map((b) => ({
        id: b.id,
        enabled: Boolean(b.enabled),
        badge: b.badge,
        title: b.title,
        subtitle: b.subtitle,
        ctaText: b.ctaText,
        ctaTarget:
          b.ctaTarget === 'rain' || b.ctaTarget === 'games' ? b.ctaTarget : 'wallet',
        accentColor:
          b.accentColor === 'amber'
            ? 'amber'
            : b.accentColor === 'aurora'
              ? 'aurora'
              : 'emerald',
        createdAt: Number(b.createdAtMs),
        updatedAt: Number(b.updatedAtMs),
      })),
      depositCurrencies: currencyRows.map((c) => ({
        id: c.id,
        symbol: c.symbol,
        name: c.name,
        network: c.network,
        address: c.address,
        usdRate: Number(c.usdRate),
        minDepositUsd: Number(c.minDepositUsd),
        enabled: Boolean(c.enabled),
        isDefault: Boolean(c.isDefault),
        createdAt: Number(c.createdAtMs),
        updatedAt: Number(c.updatedAtMs),
      })),
      cashCodes: cashCodeRows.map((cc) => ({
        id: cc.id,
        code: cc.code,
        amountUsdt: Number(cc.amountUsdt),
        maxUses: Math.trunc(cc.maxUses),
        wagerMultiplier: Number(cc.wagerMultiplier),
        note: cc.note ?? undefined,
        enabled: Boolean(cc.enabled),
        expiresAt: cc.expiresAtMs ?? null,
        claims: Array.isArray(cc.claims) ? cc.claims : [],
        createdAt: Number(cc.createdAtMs),
        updatedAt: Number(cc.updatedAtMs),
      })),
      coinDrops: coinDropRows.map((r) => r.data),
      triviaDrops: triviaDropRows.map((r) => r.data),
      wagerRaces: wagerRaceRows.map((r) => r.data),
      rainRounds: mergedRainRounds,
      transactions: txRows.map((t) => ({
        id: t.id,
        userId: t.userId,
        type: t.type as TransactionRecord['type'],
        currency: 'USDT',
        network: t.network ?? undefined,
        walletType: (t.walletType as WalletType | null) ?? undefined,
        amount: Number(t.amount),
        usdValue: Number(t.usdValue),
        details: t.details,
        status: (t.status as TransactionStatus | null) ?? undefined,
        address: t.address ?? undefined,
        txHash: t.txHash ?? undefined,
        reviewedAt: t.reviewedAtMs ?? undefined,
        reviewedBy: t.reviewedBy ?? undefined,
        adminNote: t.adminNote ?? undefined,
        createdAt: Number(t.createdAtMs),
      })),
      bets: betRows.map((b) => ({
        id: b.id,
        userId: b.userId,
        username: b.username,
        avatarUrl: b.avatarUrl ?? undefined,
        game: b.game as BetRecord['game'],
        currency: 'USDT',
        walletType: (b.walletType as WalletType) || 'main',
        betAmount: Number(b.betAmount),
        betUsd: Number(b.betUsd),
        multiplier: Number(b.multiplier),
        payoutAmount: Number(b.payoutAmount),
        payoutUsd: Number(b.payoutUsd),
        profitAmount: Number(b.profitAmount),
        won: Boolean(b.won),
        qualifiesForWager: b.qualifiesForWager ?? undefined,
        wagerCreditedUsd: b.wagerCreditedUsd ?? undefined,
        summary: b.summary,
        serverSeedHash: b.serverSeedHash,
        serverSeedRevealed: b.serverSeedRevealed ?? undefined,
        clientSeed: b.clientSeed,
        nonce: Math.trunc(b.nonce),
        gameData: b.gameData || {},
        createdAt: Number(b.createdAtMs),
      })),
      chatMessages: chatRows
        .map((m) => ({
          id: m.id,
          userId: m.userId,
          username: m.username,
          avatarUrl: m.avatarUrl ?? undefined,
          isAdmin: Boolean(m.isAdmin),
          type: m.type as ChatMessage['type'],
          text: m.text,
          meta: m.meta ?? undefined,
          createdAt: Number(m.createdAtMs),
        }))
        .reverse(),
      supportMessages: supportRows
        .map((m) => ({
          id: m.id,
          userId: m.userId,
          username: m.username,
          avatarUrl: m.avatarUrl ?? undefined,
          senderRole: m.senderRole === 'admin' ? ('admin' as const) : ('user' as const),
          senderName: m.senderName,
          text: m.text,
          readByAdmin: Boolean(m.readByAdmin),
          readByUser: Boolean(m.readByUser),
          createdAt: Number(m.createdAtMs),
        }))
        .reverse(),
      adminLogs: adminLogRows.map((l) => ({
        id: l.id,
        adminEmail: l.adminEmail,
        action: l.action,
        targetUserId: l.targetUserId ?? undefined,
        targetUsername: l.targetUsername ?? undefined,
        reason: l.reason,
        createdAt: Number(l.createdAtMs),
      })),
      emailLogs: emailLogRows.map((e) => ({
        id: e.id,
        userId: e.userId ?? undefined,
        recipientEmail: e.recipientEmail,
        category: e.category as EmailLogCategory,
        subject: e.subject,
        status: e.status as EmailLogStatus,
        provider: e.provider === 'smtp' || e.provider === 'resend' ? e.provider : 'none',
        errorMessage: e.errorMessage ?? undefined,
        createdAt: Number(e.createdAtMs),
      })),
      kycDocumentHashes: kycMap,
    };
  } catch (error) {
    throw wrapDbError('fetchAllSnapshotFromDb', error);
  }
}

export function seedInitialStateToDb(params: {
  rainConfig: RainConfig;
  nextRainAt: number;
  nextWagerRainAt: number;
  pinnedChatMessageId?: string | null;
  flags: Record<string, boolean>;
  bots: BotUserRecord[];
  promoBanners: PromoBannerConfig[];
  depositCurrencies: DepositCurrencyConfig[];
  rainRounds: RainRound[];
  chatMessages: ChatMessage[];
}): Promise<void> {
  return trackDbWrite(
    (async () => {
      if (!isPostgresConfigured()) {
        localDb.savePlatformState({
          rainConfig: params.rainConfig,
          nextRainAt: params.nextRainAt,
          nextWagerRainAt: params.nextWagerRainAt,
          pinnedChatMessageId: params.pinnedChatMessageId,
          flags: params.flags,
        });
        for (const bot of params.bots) {
          localDb.upsertBot(bot);
        }
        for (const banner of params.promoBanners) {
          localDb.upsertPromoBanner(banner);
        }
        for (const cur of params.depositCurrencies) {
          localDb.upsertDepositCurrency(cur);
        }
        for (const rnd of params.rainRounds) {
          localDb.upsertRainRound(rnd);
        }
        for (const msg of params.chatMessages) {
          localDb.upsertChatMessage(msg);
        }
        flushLocalDbSync();
        return;
      }
      try {
        await savePlatformStateDb({
          rainConfig: params.rainConfig,
          nextRainAt: params.nextRainAt,
          nextWagerRainAt: params.nextWagerRainAt,
          pinnedChatMessageId: params.pinnedChatMessageId,
          flags: params.flags,
        });
        for (const bot of params.bots) {
          await upsertBotDb(bot);
        }
        for (const banner of params.promoBanners) {
          await upsertPromoBannerDb(banner);
        }
        for (const cur of params.depositCurrencies) {
          await upsertDepositCurrencyDb(cur);
        }
        for (const rnd of params.rainRounds) {
          await upsertRainRoundDb(rnd);
        }
        for (const msg of params.chatMessages) {
          await upsertChatMessageDb(msg);
        }
      } catch (error) {
        throw wrapDbError('seedInitialStateToDb', error);
      }
    })()
  );
}
