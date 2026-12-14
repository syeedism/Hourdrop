import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isServerlessRuntime } from './index.ts';
import { sha256Hex } from '../../server/cryptoUtils.ts';
import type {
  AdminAuditLog,
  BetRecord,
  BotUserRecord,
  CashCodeRecord,
  ChatMessage,
  CoinDropRecord,
  DepositCurrencyConfig,
  EmailLogRecord,
  PromoBannerConfig,
  RainConfig,
  RainRound,
  SupportMessage,
  TransactionRecord,
  TriviaDropRecord,
  UserRecord,
  WagerRaceRecord,
} from '../../server/types.ts';
import type { LoadedDbSnapshot, SessionRecordRow } from './repository.ts';

interface StoredSessionEntry extends SessionRecordRow {
  tokenHash: string;
}

interface LocalDbFilePayload {
  platformRow: LoadedDbSnapshot['platformRow'] | null;
  users: Record<string, UserRecord>;
  sessions: Record<string, StoredSessionEntry>;
  bots: Record<string, BotUserRecord>;
  promoBanners: Record<string, PromoBannerConfig>;
  depositCurrencies: Record<string, DepositCurrencyConfig>;
  cashCodes: Record<string, CashCodeRecord>;
  coinDrops: Record<string, CoinDropRecord>;
  triviaDrops: Record<string, TriviaDropRecord>;
  wagerRaces: Record<string, WagerRaceRecord>;
  rainRounds: Record<string, RainRound>;
  transactions: Record<string, TransactionRecord>;
  bets: Record<string, BetRecord>;
  chatMessages: Record<string, ChatMessage>;
  supportMessages: Record<string, SupportMessage>;
  adminLogs: AdminAuditLog[];
  emailLogs: EmailLogRecord[];
  kycDocumentHashes: Record<string, string>;
}

function createEmptyPayload(): LocalDbFilePayload {
  return {
    platformRow: null,
    users: {},
    sessions: {},
    bots: {},
    promoBanners: {},
    depositCurrencies: {},
    cashCodes: {},
    coinDrops: {},
    triviaDrops: {},
    wagerRaces: {},
    rainRounds: {},
    transactions: {},
    bets: {},
    chatMessages: {},
    supportMessages: {},
    adminLogs: [],
    emailLogs: [],
    kycDocumentHashes: {},
  };
}

export function getDbFilePath(): string {
  const override = process.env['VALENCE_DB_FILE'];
  if (override && override.trim()) {
    return path.resolve(override.trim());
  }
  if (isServerlessRuntime()) {
    return path.join(os.tmpdir(), '.data', 'valence-db.json');
  }
  return path.resolve(process.cwd(), '.data', 'valence-db.json');
}

let cachedPayload: LocalDbFilePayload | null = null;
let loadedFromPath: string | null = null;
let flushTimer: NodeJS.Timeout | null = null;

function ensureLoaded(): LocalDbFilePayload {
  const targetPath = getDbFilePath();
  if (cachedPayload && loadedFromPath === targetPath) {
    return cachedPayload;
  }
  loadedFromPath = targetPath;
  try {
    if (fs.existsSync(targetPath)) {
      const raw = fs.readFileSync(targetPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalDbFilePayload>;
      cachedPayload = {
        ...createEmptyPayload(),
        ...parsed,
        users: parsed.users || {},
        sessions: parsed.sessions || {},
        bots: parsed.bots || {},
        promoBanners: parsed.promoBanners || {},
        depositCurrencies: parsed.depositCurrencies || {},
        cashCodes: parsed.cashCodes || {},
        coinDrops: parsed.coinDrops || {},
        triviaDrops: parsed.triviaDrops || {},
        wagerRaces: parsed.wagerRaces || {},
        rainRounds: parsed.rainRounds || {},
        transactions: parsed.transactions || {},
        bets: parsed.bets || {},
        chatMessages: parsed.chatMessages || {},
        supportMessages: parsed.supportMessages || {},
        adminLogs: Array.isArray(parsed.adminLogs) ? parsed.adminLogs : [],
        emailLogs: Array.isArray(parsed.emailLogs) ? parsed.emailLogs : [],
        kycDocumentHashes: parsed.kycDocumentHashes || {},
      };
      return cachedPayload;
    }
  } catch (err) {
    console.warn('[DB] Failed to read local persistence file, starting fresh:', err);
  }
  cachedPayload = createEmptyPayload();
  return cachedPayload;
}

export function flushLocalDbSync(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!cachedPayload) return;
  const targetPath = loadedFromPath || getDbFilePath();
  try {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cachedPayload), 'utf8');
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    console.warn('[DB] Local persistence write warning:', err);
  }
}

export function resetLocalDbCacheForTests(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  cachedPayload = null;
  loadedFromPath = null;
}

function scheduleFlush(): void {
  if (isServerlessRuntime()) {
    flushLocalDbSync();
    return;
  }
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushLocalDbSync();
  }, 120);
  if (typeof flushTimer.unref === 'function') {
    flushTimer.unref();
  }
}

export const localDb = {
  upsertUser(user: UserRecord): void {
    const db = ensureLoaded();
    db.users[user.id] = structuredClone(user);
    scheduleFlush();
  },

  getUserById(userId: string): UserRecord | null {
    const db = ensureLoaded();
    return db.users[userId] ? structuredClone(db.users[userId]) : null;
  },

  createSession(params: {
    id: string;
    rawToken: string;
    userId: string;
    email: string;
    authMethod: 'local' | 'google';
    isAdmin: boolean;
    stage: 'full' | 'pending_2fa';
    expiresAtMs: number;
  }): void {
    const db = ensureLoaded();
    const tokenHash = sha256Hex(params.rawToken);
    const now = Date.now();
    db.sessions[tokenHash] = {
      id: params.id,
      tokenHash,
      userId: params.userId,
      email: params.email.toLowerCase(),
      authMethod: params.authMethod,
      isAdmin: params.isAdmin,
      stage: params.stage,
      expiresAtMs: params.expiresAtMs,
      lastSeenAtMs: now,
    };
    scheduleFlush();
  },

  getSessionByToken(rawToken: string): SessionRecordRow | null {
    const db = ensureLoaded();
    const tokenHash = sha256Hex(rawToken);
    const entry = db.sessions[tokenHash];
    if (!entry) return null;
    if (entry.expiresAtMs <= Date.now()) {
      delete db.sessions[tokenHash];
      scheduleFlush();
      return null;
    }
    const { tokenHash: _ignored, ...sessionRow } = entry;
    return { ...sessionRow };
  },

  touchSession(sessionId: string): void {
    const db = ensureLoaded();
    for (const entry of Object.values(db.sessions)) {
      if (entry.id === sessionId) {
        entry.lastSeenAtMs = Date.now();
        scheduleFlush();
        break;
      }
    }
  },

  deleteSessionByToken(rawToken: string): void {
    const db = ensureLoaded();
    const tokenHash = sha256Hex(rawToken);
    if (db.sessions[tokenHash]) {
      delete db.sessions[tokenHash];
      scheduleFlush();
    }
  },

  deleteExpiredSessions(): void {
    const db = ensureLoaded();
    const now = Date.now();
    let changed = false;
    for (const [tokenHash, entry] of Object.entries(db.sessions)) {
      if (entry.expiresAtMs <= now) {
        delete db.sessions[tokenHash];
        changed = true;
      }
    }
    if (changed) scheduleFlush();
  },

  upsertTransaction(tx: TransactionRecord): void {
    const db = ensureLoaded();
    db.transactions[tx.id] = structuredClone(tx);
    const entries = Object.values(db.transactions);
    if (entries.length > 3000) {
      entries.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
      const trimmed: Record<string, TransactionRecord> = {};
      for (const item of entries.slice(0, 2500)) {
        trimmed[item.id] = item;
      }
      db.transactions = trimmed;
    }
    scheduleFlush();
  },

  upsertBet(bet: BetRecord): void {
    const db = ensureLoaded();
    db.bets[bet.id] = structuredClone(bet);
    const entries = Object.values(db.bets);
    if (entries.length > 300) {
      entries.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
      const trimmed: Record<string, BetRecord> = {};
      for (const item of entries.slice(0, 200)) {
        trimmed[item.id] = item;
      }
      db.bets = trimmed;
    }
    scheduleFlush();
  },

  revealBetsServerSeed(serverSeedHash: string, revealedServerSeed: string): void {
    const db = ensureLoaded();
    let changed = false;
    for (const bet of Object.values(db.bets)) {
      if (bet.serverSeedHash === serverSeedHash) {
        bet.serverSeedRevealed = revealedServerSeed;
        changed = true;
      }
    }
    if (changed) scheduleFlush();
  },

  updateUserReferencesForProfile(
    userId: string,
    username: string,
    avatarUrl: string | undefined,
    isAdmin: boolean
  ): void {
    const db = ensureLoaded();
    let changed = false;
    for (const bet of Object.values(db.bets)) {
      if (bet.userId === userId) {
        bet.username = username;
        bet.avatarUrl = avatarUrl;
        changed = true;
      }
    }
    for (const msg of Object.values(db.chatMessages)) {
      if (msg.userId === userId) {
        if (!isAdmin) msg.username = username;
        msg.avatarUrl = avatarUrl;
        changed = true;
      }
    }
    if (changed) scheduleFlush();
  },

  upsertChatMessage(msg: ChatMessage): void {
    const db = ensureLoaded();
    if (!db.chatMessages[msg.id]) {
      db.chatMessages[msg.id] = structuredClone(msg);
      const entries = Object.values(db.chatMessages);
      if (entries.length > 260) {
        entries.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
        const trimmed: Record<string, ChatMessage> = {};
        for (const item of entries.slice(0, 200)) {
          trimmed[item.id] = item;
        }
        db.chatMessages = trimmed;
      }
      scheduleFlush();
    }
  },

  deleteChatMessage(messageId: string): void {
    const db = ensureLoaded();
    if (db.chatMessages[messageId]) {
      delete db.chatMessages[messageId];
      scheduleFlush();
    }
  },

  clearChatMessages(): void {
    const db = ensureLoaded();
    db.chatMessages = {};
    scheduleFlush();
  },

  upsertSupportMessage(msg: SupportMessage): void {
    const db = ensureLoaded();
    db.supportMessages[msg.id] = structuredClone(msg);
    scheduleFlush();
  },

  markSupportReadByUser(userId: string): void {
    const db = ensureLoaded();
    let changed = false;
    for (const msg of Object.values(db.supportMessages)) {
      if (msg.userId === userId && !msg.readByUser) {
        msg.readByUser = true;
        changed = true;
      }
    }
    if (changed) scheduleFlush();
  },

  markSupportReadByAdmin(userId: string): void {
    const db = ensureLoaded();
    let changed = false;
    for (const msg of Object.values(db.supportMessages)) {
      if (msg.userId === userId && !msg.readByAdmin) {
        msg.readByAdmin = true;
        changed = true;
      }
    }
    if (changed) scheduleFlush();
  },

  upsertBot(bot: BotUserRecord): void {
    const db = ensureLoaded();
    db.bots[bot.id] = structuredClone(bot);
    scheduleFlush();
  },

  deleteBot(botId: string): void {
    const db = ensureLoaded();
    if (db.bots[botId]) {
      delete db.bots[botId];
      scheduleFlush();
    }
  },

  upsertPromoBanner(banner: PromoBannerConfig): void {
    const db = ensureLoaded();
    db.promoBanners[banner.id] = structuredClone(banner);
    scheduleFlush();
  },

  deletePromoBanner(bannerId: string): void {
    const db = ensureLoaded();
    if (db.promoBanners[bannerId]) {
      delete db.promoBanners[bannerId];
      scheduleFlush();
    }
  },

  upsertDepositCurrency(cur: DepositCurrencyConfig): void {
    const db = ensureLoaded();
    db.depositCurrencies[cur.id] = structuredClone(cur);
    scheduleFlush();
  },

  deleteDepositCurrency(currencyId: string): void {
    const db = ensureLoaded();
    if (db.depositCurrencies[currencyId]) {
      delete db.depositCurrencies[currencyId];
      scheduleFlush();
    }
  },

  upsertCashCode(code: CashCodeRecord): void {
    const db = ensureLoaded();
    db.cashCodes[code.id] = structuredClone(code);
    scheduleFlush();
  },

  deleteCashCode(codeId: string): void {
    const db = ensureLoaded();
    if (db.cashCodes[codeId]) {
      delete db.cashCodes[codeId];
      scheduleFlush();
    }
  },

  upsertCoinDrop(drop: CoinDropRecord): void {
    const db = ensureLoaded();
    db.coinDrops[drop.id] = structuredClone(drop);
    scheduleFlush();
  },

  upsertTriviaDrop(trivia: TriviaDropRecord): void {
    const db = ensureLoaded();
    db.triviaDrops[trivia.id] = structuredClone(trivia);
    scheduleFlush();
  },

  upsertWagerRace(race: WagerRaceRecord): void {
    const db = ensureLoaded();
    db.wagerRaces[race.id] = structuredClone(race);
    scheduleFlush();
  },

  upsertRainRound(round: RainRound): void {
    const db = ensureLoaded();
    db.rainRounds[round.roundId] = structuredClone(round);
    const entries = Object.values(db.rainRounds);
    if (entries.length > 100) {
      entries.sort((a, b) => Number(b.startedAt || 0) - Number(a.startedAt || 0));
      const trimmed: Record<string, RainRound> = {};
      for (const item of entries.slice(0, 80)) {
        trimmed[item.roundId] = item;
      }
      db.rainRounds = trimmed;
    }
    scheduleFlush();
  },

  insertAdminLog(log: AdminAuditLog): void {
    const db = ensureLoaded();
    if (!db.adminLogs.some((l) => l.id === log.id)) {
      db.adminLogs.unshift(structuredClone(log));
      if (db.adminLogs.length > 250) {
        db.adminLogs = db.adminLogs.slice(0, 200);
      }
      scheduleFlush();
    }
  },

  insertEmailLog(entry: EmailLogRecord): void {
    const db = ensureLoaded();
    if (!db.emailLogs.some((e) => e.id === entry.id)) {
      db.emailLogs.unshift(structuredClone(entry));
      if (db.emailLogs.length > 300) {
        db.emailLogs = db.emailLogs.slice(0, 250);
      }
      scheduleFlush();
    }
  },

  upsertKycHash(docHash: string, userId: string): void {
    const db = ensureLoaded();
    db.kycDocumentHashes[docHash] = userId;
    scheduleFlush();
  },

  savePlatformState(params: {
    rainConfig: RainConfig;
    nextRainAt: number;
    nextWagerRainAt: number;
    pinnedChatMessageId?: string | null;
    flags?: Record<string, boolean>;
  }): void {
    const db = ensureLoaded();
    db.platformRow = {
      rainConfig: structuredClone(params.rainConfig),
      nextRainAtMs: Number(params.nextRainAt || Date.now()),
      nextWagerRainAtMs: Number(params.nextWagerRainAt || Date.now()),
      pinnedChatMessageId: params.pinnedChatMessageId ?? null,
      flags: { ...(params.flags || {}) },
    };
    scheduleFlush();
  },

  fetchAllSnapshot(): LoadedDbSnapshot {
    const db = ensureLoaded();
    const hasPlatformRow = Boolean(db.platformRow);
    return {
      hasPlatformRow,
      platformRow: db.platformRow ? structuredClone(db.platformRow) : undefined,
      users: Object.values(db.users).map((u) => structuredClone(u)),
      bots: Object.values(db.bots).map((b) => structuredClone(b)),
      promoBanners: Object.values(db.promoBanners)
        .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
        .map((b) => structuredClone(b)),
      depositCurrencies: Object.values(db.depositCurrencies)
        .sort((a, b) => Number(a.createdAt) - Number(b.createdAt))
        .map((c) => structuredClone(c)),
      cashCodes: Object.values(db.cashCodes)
        .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
        .map((cc) => structuredClone(cc)),
      coinDrops: Object.values(db.coinDrops)
        .sort((a, b) => Number(b.startedAt) - Number(a.startedAt))
        .slice(0, 40)
        .map((d) => structuredClone(d)),
      triviaDrops: Object.values(db.triviaDrops)
        .sort((a, b) => Number(b.startedAt) - Number(a.startedAt))
        .slice(0, 40)
        .map((t) => structuredClone(t)),
      wagerRaces: Object.values(db.wagerRaces)
        .sort((a, b) => Number(b.startedAt) - Number(a.startedAt))
        .slice(0, 20)
        .map((r) => structuredClone(r)),
      rainRounds: Object.values(db.rainRounds)
        .sort((a, b) => Number(b.startedAt || 0) - Number(a.startedAt || 0))
        .map((r) => structuredClone(r)),
      transactions: Object.values(db.transactions)
        .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
        .slice(0, 2500)
        .map((t) => structuredClone(t)),
      bets: Object.values(db.bets)
        .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
        .slice(0, 200)
        .map((b) => structuredClone(b)),
      chatMessages: Object.values(db.chatMessages)
        .sort((a, b) => Number(a.createdAt) - Number(b.createdAt))
        .slice(-200)
        .map((m) => structuredClone(m)),
      supportMessages: Object.values(db.supportMessages)
        .sort((a, b) => Number(a.createdAt) - Number(b.createdAt))
        .slice(-1500)
        .map((s) => structuredClone(s)),
      adminLogs: db.adminLogs.slice(0, 200).map((l) => structuredClone(l)),
      emailLogs: db.emailLogs.slice(0, 250).map((e) => structuredClone(e)),
      kycDocumentHashes: { ...db.kycDocumentHashes },
    };
  },
};
