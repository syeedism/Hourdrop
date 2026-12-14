import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import QRCode from 'qrcode';
import {
  DEFAULT_USDT_DEPOSIT_ADDRESS,
  generateBase32Secret,
  generateClientSeed,
  generateDepositAddresses,
  generateRecoveryCodes,
  generateServerSeed,
  hashPassword,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  verifyTotpCode,
} from './cryptoUtils.ts';
import { verifyFirebaseGoogleToken } from './firebaseAdmin.ts';
import {
  getDetailedEmailProviderStatus,
  getEmailProviderStatus,
  sendBannerPromoEmail,
  sendDepositRejectedEmail,
  sendDepositRequestedEmail,
  sendPromotionEmailBroadcast,
  sendTestEmail,
  sendWithdrawApprovedEmail,
  sendWithdrawRejectedEmail,
  sendWithdrawRequestedEmail,
} from './emailService.ts';
import {
  clearChatMessagesDb,
  createSessionDb,
  deleteBotDb,
  deleteCashCodeDb,
  deleteChatMessageDb,
  deleteDepositCurrencyDb,
  deletePromoBannerDb,
  deleteSessionByTokenDb,
  getSessionByTokenDb,
  getUserByIdDb,
  insertAdminLogDb,
  markSupportReadByAdminDb,
  markSupportReadByUserDb,
  revealBetsServerSeedDb,
  touchSessionDb,
  updateUserReferencesForProfileDb,
  upsertBetDb,
  upsertBotDb,
  upsertCashCodeDb,
  upsertChatMessageDb,
  upsertCoinDropDb,
  upsertDepositCurrencyDb,
  upsertKycHashDb,
  upsertPromoBannerDb,
  upsertRainRoundDb,
  upsertSupportMessageDb,
  upsertTransactionDb,
  upsertTriviaDropDb,
  upsertUserDb,
  upsertWagerRaceDb,
} from '../src/db/repository.ts';
import { isPostgresConfigured, isServerlessRuntime } from '../src/db/index.ts';
import { flushTrackedDbWrites } from '../src/db/writeTracker.ts';
import {
  approveDepositTransaction,
  registerDepositExpectation,
  scanAllPendingDepositsOnchain,
  verifySinglePendingDepositOnchain,
} from './onchainVerifier.ts';
import {
  normalizeWalletType,
  actionBlackjack,
  cashoutMines,
  cashoutTower,
  collectSandsOfAmunCanopic,
  collectSandsOfAmunWheel,
  getSandsOfAmunState,
  hasActiveSandsOfAmunBonus,
  pickSandsOfAmunCanopicJar,
  pickTowerColumn,
  playBaccarat,
  playColorGame,
  playCrash,
  playDice,
  playKeno,
  playLimbo,
  playSlide,
  revealMinesTile,
  rotateServerSeed,
  spinSandsOfAmun,
  spinSandsOfAmunWheel,
  startBlackjack,
  startMines,
  startTower,
} from './gamesEngine.ts';
import {
  applyWagerProgression,
  broadcastBet,
  broadcastChatCleared,
  broadcastChatMessage,
  broadcastChatPin,
  broadcastChatRemoved,
  broadcastDepositCurrencies,
  broadcastOnlineCount,
  broadcastProfileUpdated,
  broadcastPromoBanners,
  broadcastRainState,
  broadcastWagerRaces,
  closeRainRound,
  closeTriviaDrop,
  closeWagerRainRound,
  createCoinDrop,
  createTriviaDrop,
  getOnlineUserCount,
  getWagerRaceSummaries,
  joinCoinDropForUser,
  joinRainForBot,
  joinRainForUser,
  joinWagerRainForUser,
  notifyAdminTransactionRequest,
  notifyAdminWalletQueueChanged,
  notifyUserTransactionEvent,
  notifyUserWalletUpdated,
  postBotChatMessage,
  reconcileSchedulersNow,
  sendSupportMessageWs,
  settleCoinDrop,
  settleWagerRace,
  startRainRound,
  startWagerRace,
  startWagerRainRound,
  submitTriviaAnswerForUser,
} from './rainEngine.ts';
import {
  ADMIN_EMAIL,
  DEFAULT_GAME_HOUSE_EDGES,
  DEFAULT_SITE_SETTINGS,
  DEFAULT_USDT_BEP20_ID,
  DEFAULT_USDT_ERC20_ID,
  SERVER_BOOT_ID,
  addWalletWagerRequirement,
  createUserRecord,
  currencyToUsd,
  ensureDbLoaded,
  ensureDefaultDepositCurrencies,
  getPinnedChatMessage,
  getUsdValue,
  markAdminSyncNeeded,
  persistPlatformStateNow,
  pickRandomBotAvatar,
  recordTransaction,
  roundCrypto,
  sanitizeGameHouseEdges,
  sanitizeSiteSettings,
  sanitizeTriviaForClient,
  sanitizeUserForClient,
  saveNow,
  store,
  usdToCurrency,
} from './store.ts';
import type {
  AdminAuditLog,
  BetRecord,
  BotUserRecord,
  CashCodeClaim,
  CashCodeRecord,
  ChatMessage,
  CoinDropRecord,
  ColorGameChoice,
  Currency,
  DepositCurrencyConfig,
  GameHouseEdges,
  GameType,
  KenoRisk,
  KycStatus,
  PromoBannerConfig,
  RainRound,
  RainType,
  SupportMessage,
  TowerDifficulty,
  TransactionRecord,
  TransactionStatus,
  TriviaDropRecord,
  UsdtNetwork,
  UserRecord,
  UserWagerMilestone,
  WagerLedgerEntry,
  WagerRaceRecord,
  WalletType,
} from './types.ts';

interface AuthedRequest extends Request {
  authUser?: UserRecord;
  sessionToken?: string;
}

const SESSION_COOKIE_NAME = 'valence_sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PENDING_2FA_TTL_MS = 5 * 60 * 1000;

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

function extractSessionToken(req: Request): string | null {
  const bearer = extractBearerToken(req);
  if (bearer) return bearer;
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE_NAME] || null;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.toLowerCase().includes('https')) return true;
  return false;
}

function setSessionCookie(req: Request, res: Response, token: string, maxAgeMs = SESSION_TTL_MS): void {
  const secure = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: maxAgeMs,
  });
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
  });
}

async function issueSessionForUser(
  req: Request,
  res: Response,
  user: UserRecord,
  stage: 'full' | 'pending_2fa'
): Promise<string> {
  const isVerifiedAdmin =
    Boolean(user.isAdmin) &&
    user.email.toLowerCase() === ADMIN_EMAIL &&
    user.authMethod === 'google';
  const ttlMs = stage === 'pending_2fa' ? PENDING_2FA_TTL_MS : SESSION_TTL_MS;
  const token = signSessionToken(
    {
      userId: user.id,
      email: user.email,
      authMethod: user.authMethod,
      isAdmin: isVerifiedAdmin,
      stage,
    },
    ttlMs
  );
  await createSessionDb({
    id: `ses_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    rawToken: token,
    userId: user.id,
    email: user.email,
    authMethod: user.authMethod,
    isAdmin: isVerifiedAdmin,
    stage,
    expiresAtMs: Date.now() + ttlMs,
  });
  if (stage === 'full') {
    setSessionCookie(req, res, token, ttlMs);
  }
  return token;
}

async function appendAdminLog(params: {
  adminEmail: string;
  action: string;
  targetUserId?: string;
  targetUsername?: string;
  reason: string;
}): Promise<AdminAuditLog> {
  const entry: AdminAuditLog = {
    id: `adm_${crypto.randomUUID().slice(0, 12)}`,
    adminEmail: params.adminEmail,
    action: params.action,
    targetUserId: params.targetUserId,
    targetUsername: params.targetUsername,
    reason: params.reason,
    createdAt: Date.now(),
  };
  store.adminLogs.unshift(entry);
  if (store.adminLogs.length > 200) store.adminLogs.length = 200;
  await insertAdminLogDb(entry);
  return entry;
}

async function applyWelcomeBonusIfEnabled(user: UserRecord): Promise<void> {
  const settings = store.rainConfig.siteSettings || DEFAULT_SITE_SETTINGS;
  if (!settings.welcomeBonusEnabled) return;
  const amt = roundCrypto('USDT', Number(settings.welcomeBonusUsdt) || 0);
  if (amt <= 0) return;

  const targetWallet = settings.welcomeBonusWallet === 'main' ? 'main' : 'bonus';
  const mult = targetWallet === 'bonus' ? Math.max(0, Number(settings.welcomeBonusWagerMult) || 0) : 0;
  const reqWager = Number((amt * mult).toFixed(4));

  if (targetWallet === 'bonus') {
    user.bonusBalanceUsdt = roundCrypto('USDT', (user.bonusBalanceUsdt || 0) + amt);
    if (reqWager > 0) {
      addWalletWagerRequirement(user, 'bonus', reqWager);
    }
  } else {
    user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + amt);
  }

  const tx = recordTransaction(
    user.id,
    'airdrop',
    'USDT',
    amt,
    targetWallet === 'bonus'
      ? `Welcome Bonus -> Bonus Wallet (+$${amt.toFixed(2)} USDT · ${mult}x wager)`
      : `Welcome Bonus -> Main Wallet (+$${amt.toFixed(2)} USDT · 0x wager)`,
    { walletType: targetWallet, status: 'approved' }
  );
  await upsertTransactionDb(tx);
}

function getSiteSettings() {
  return store.rainConfig.siteSettings || DEFAULT_SITE_SETTINGS;
}

function consumeTotpOrRecovery(user: UserRecord, code: string): boolean {
  const clean = (code || '').trim();
  if (!clean) return false;
  if (user.twoFactor.secret && verifyTotpCode(user.twoFactor.secret, clean)) {
    return true;
  }
  const hash = sha256Hex(clean.toUpperCase());
  const idx = user.twoFactor.recoveryCodeHashes.indexOf(hash);
  if (idx !== -1) {
    user.twoFactor.recoveryCodeHashes.splice(idx, 1);
    saveNow();
    return true;
  }
  return false;
}

function computeAgeYears(dobStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobStr);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const dob = new Date(Date.UTC(year, month, day));
  if (
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month ||
    dob.getUTCDate() !== day
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const mDiff = now.getUTCMonth() - month;
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) {
    age--;
  }
  return age;
}

const RESERVED_USERNAMES = new Set(['admin', 'rainbot', 'system', 'valence', 'hourdrop']);
const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LENGTH = 180_000;

function validateUsernameChoice(cleanUsername: string, excludeUserId?: string): string | null {
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) {
    return 'Username must be 3–20 alphanumeric or underscore characters.';
  }
  const lower = cleanUsername.toLowerCase();
  if (RESERVED_USERNAMES.has(lower)) {
    return 'This username is reserved.';
  }
  const existingOwner = store.usernameIndex[lower];
  if (existingOwner && existingOwner !== excludeUserId) {
    return 'This username is already taken.';
  }
  if (Object.values(store.bots).some((b) => b.username.toLowerCase() === lower)) {
    return 'This username is already taken.';
  }
  return null;
}

export function createApiRouter() {
  const router = express.Router();

  router.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      await ensureDbLoaded();
    } catch (err) {
      console.error('[DB] Failed to hydrate initial state:', err);
      res.status(503).json({ error: 'Database is initializing or unavailable. Please try again.' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const p = req.path || '';
      const skipSync =
        p === '/chat/send' ||
        p.startsWith('/support/') ||
        p.startsWith('/admin/support/') ||
        (p.startsWith('/admin/bots/') && p.endsWith('/chat')) ||
        p === '/admin/chat/notice' ||
        p.includes('/pin');
      if (!skipSync) {
        res.on('finish', () => {
          if (res.statusCode < 400) {
            markAdminSyncNeeded();
          }
        });
      }
    }
    next();
  });

  async function resolveUserFromToken(rawToken: string | null): Promise<{
    user: UserRecord;
    token: string;
    sessionId: string;
  } | null> {
    if (!rawToken) return null;
    const payload = verifySessionToken(rawToken);
    if (!payload || payload.stage !== 'full') return null;

    const dbSession = await getSessionByTokenDb(rawToken);
    if (!dbSession || dbSession.stage !== 'full') return null;

    let user = store.users[payload.userId];
    if (!user) {
      const fromDb = await getUserByIdDb(payload.userId);
      if (fromDb) {
        store.users[fromDb.id] = fromDb;
        store.emailIndex[fromDb.email.toLowerCase()] = fromDb.id;
        store.usernameIndex[fromDb.username.toLowerCase()] = fromDb.id;
        user = fromDb;
      }
    }
    if (!user) return null;
    return { user, token: rawToken, sessionId: dbSession.id };
  }

  async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    try {
      const token = extractSessionToken(req);
      if (!token) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const resolved = await resolveUserFromToken(token);
      if (!resolved) {
        res.status(401).json({ error: 'Invalid or expired session.' });
        return;
      }
      void touchSessionDb(resolved.sessionId);
      resolved.user.lastActiveAt = Date.now();
      req.authUser = resolved.user;
      req.sessionToken = resolved.token;
      next();
    } catch {
      res.status(500).json({ error: 'Authentication verification failed.' });
    }
  }

  function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
    void requireAuth(req, res, () => {
      const user = req.authUser;
      if (
        !user ||
        !user.isAdmin ||
        user.email.toLowerCase() !== ADMIN_EMAIL ||
        user.authMethod !== 'google'
      ) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      next();
    });
  }

  router.get('/bootstrap', async (req: AuthedRequest, res: Response) => {
    reconcileSchedulersNow();
    const token = extractSessionToken(req);
    let currentUser: ReturnType<typeof sanitizeUserForClient> | null = null;
    try {
      const resolved = await resolveUserFromToken(token);
      if (resolved) {
        void touchSessionDb(resolved.sessionId);
        currentUser = sanitizeUserForClient(resolved.user);
      }
    } catch {
      // Ignore transient bootstrap auth lookup errors
    }
    res.json({
      user: currentUser,
      rainConfig: store.rainConfig,
      siteSettings: getSiteSettings(),
      promoBanners: store.promoBanners,
      depositCurrencies: store.depositCurrencies,
      currentRainRound: store.currentRainRound,
      nextRainAt: store.nextRainAt,
      rainHistory: store.rainHistory.slice(0, 10),
      currentWagerRainRound: store.currentWagerRainRound,
      nextWagerRainAt: store.nextWagerRainAt,
      wagerRainHistory: store.wagerRainHistory.slice(0, 10),
      coinDrops: (store.coinDrops || []).slice(0, 15),
      triviaDrops: (store.triviaDrops || []).slice(0, 15).map(sanitizeTriviaForClient),
      wagerRaces: getWagerRaceSummaries(),
      chatMessages: store.chatMessages.slice(-80),
      pinnedChatMessage: getPinnedChatMessage(),
      recentBets: store.bets.slice(0, 40),
      onlineCount: getOnlineUserCount(),
      serverBootId: SERVER_BOOT_ID,
      wsSupported: !isServerlessRuntime(),
      serverRuntime: isServerlessRuntime() ? 'serverless' : 'node',
      persistenceMode: isPostgresConfigured() ? 'postgres' : 'local',
      serverStats: {
        userCount: Object.keys(store.users).length,
        bannerCount: store.promoBanners.length,
        botCount: Object.keys(store.bots || {}).length,
      },
    });
  });

  router.get('/health', async (_req: Request, res: Response) => {
    let dbReady = true;
    try {
      await ensureDbLoaded();
    } catch {
      dbReady = false;
    }
    res.json({
      ok: dbReady,
      runtime: isServerlessRuntime() ? 'serverless' : 'node',
      dbMode: isPostgresConfigured() ? 'postgres' : 'local',
      wsSupported: !isServerlessRuntime(),
      timestamp: Date.now(),
    });
  });

  function isValidCronRequest(req: Request): boolean {
    const expected = (process.env['CRON_SECRET'] || '').trim();
    if (!expected) return true;
    const authHeader = String(req.headers.authorization || '').trim();
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const altHeader = String(req.headers['x-cron-secret'] || '').trim();
    const candidate = bearer || altHeader;
    if (!candidate) return false;
    const expectedBuf = Buffer.from(expected, 'utf8');
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (expectedBuf.length !== candidateBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, candidateBuf);
  }

  router.all('/cron', async (req: Request, res: Response) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }
    if (!isValidCronRequest(req)) {
      res.status(401).json({ error: 'Unauthorized cron request.' });
      return;
    }
    try {
      await ensureDbLoaded(true);
      reconcileSchedulersNow();
      const depositScan = await scanAllPendingDepositsOnchain().catch(() => ({
        checkedPending: 0,
        autoApproved: 0,
        approvedTxIds: [],
      }));
      await persistPlatformStateNow();
      await flushTrackedDbWrites(3500);
      res.json({
        ok: true,
        reconciledAt: Date.now(),
        runtime: isServerlessRuntime() ? 'serverless' : 'node',
        dbMode: isPostgresConfigured() ? 'postgres' : 'local',
        depositScan,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Cron reconciliation failed.',
      });
    }
  });

  // =======================
  // AUTHENTICATION
  // =======================
  async function findOrRestoreFirebaseUser(params: {
    uid: string;
    email: string;
    authMethod: 'local' | 'google';
    displayName?: string;
    isAdmin: boolean;
    passwordHashIfLocal?: string;
  }): Promise<UserRecord> {
    const cleanEmail = params.email.trim().toLowerCase();
    const existingId = store.emailIndex[cleanEmail];
    let user = existingId ? store.users[existingId] : undefined;

    if (user) {
      user.firebaseUid = params.uid;
      if (params.isAdmin) user.isAdmin = true;
      if (params.authMethod === 'google') user.authMethod = 'google';
      if (params.passwordHashIfLocal && !user.passwordHash) {
        user.passwordHash = params.passwordHashIfLocal;
      }
      user.lastActiveAt = Date.now();
      await upsertUserDb(user);
      return user;
    }

    const settings = getSiteSettings();
    if (!settings.registrationsOpen && !params.isAdmin) {
      throw new Error('New registrations are currently closed by Admin.');
    }

    const preferredRaw = (params.displayName || cleanEmail.split('@')[0] || 'player')
      .replace(/[^a-zA-Z0-9_]/g, '')
      .slice(0, 16);
    const baseName = preferredRaw || 'player';
    let candidate = baseName.length >= 3 ? baseName : `user_${baseName}`;
    let suffix = 1;
    while (validateUsernameChoice(candidate) !== null) {
      candidate = `${baseName.slice(0, 15)}${suffix++}`;
    }

    user = createUserRecord({
      username: candidate,
      email: cleanEmail,
      authMethod: params.authMethod,
      firebaseUid: params.uid,
      passwordHash: params.passwordHashIfLocal,
      isAdmin: params.isAdmin,
    });
    await applyWelcomeBonusIfEnabled(user);
    await upsertUserDb(user);
    return user;
  }

  router.get('/auth/check-username', (req: Request, res: Response) => {
    const raw = typeof req.query.username === 'string' ? req.query.username : '';
    const err = validateUsernameChoice(raw.trim());
    if (err) {
      res.json({ available: false, reason: err });
      return;
    }
    res.json({ available: true });
  });

  router.post('/auth/register', async (req: Request, res: Response) => {
    try {
      const settings = getSiteSettings();
      if (!settings.registrationsOpen) {
        res.status(403).json({ error: 'New account registrations are currently closed by Admin.' });
        return;
      }

      const { username, email, password, idToken } = req.body as {
        username?: string;
        email?: string;
        password?: string;
        idToken?: string;
      };

      const cleanUsername = (username || '').trim();
      const cleanEmail = (email || '').trim().toLowerCase();

      const usernameErr = validateUsernameChoice(cleanUsername);
      if (usernameErr) {
        res.status(usernameErr.includes('taken') ? 409 : 400).json({ error: usernameErr });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (cleanEmail === ADMIN_EMAIL) {
        res.status(403).json({
          error: 'This email is reserved and must authenticate via verified Google Sign-In.',
        });
        return;
      }
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }

      let firebaseUid: string | undefined;
      if (idToken) {
        const decoded = await verifyFirebaseGoogleToken(idToken);
        const tokenEmail = (decoded.email || '').trim().toLowerCase();
        if (tokenEmail !== cleanEmail) {
          res.status(403).json({ error: 'Firebase token email mismatch.' });
          return;
        }
        firebaseUid = decoded.uid;
      }

      if (store.emailIndex[cleanEmail]) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const user = createUserRecord({
        username: cleanUsername,
        email: cleanEmail,
        authMethod: 'local',
        passwordHash: hashPassword(password),
        firebaseUid,
        isAdmin: false,
      });

      await applyWelcomeBonusIfEnabled(user);
      await upsertUserDb(user);

      const token = await issueSessionForUser(req, res, user, 'full');
      res.json({ token, user: sanitizeUserForClient(user) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      const { identifier, password, idToken } = req.body as {
        identifier?: string;
        password?: string;
        idToken?: string;
      };
      const cleanId = (identifier || '').trim().toLowerCase();
      if (!cleanId || !password) {
        res.status(400).json({ error: 'Credentials are required.' });
        return;
      }
      if (cleanId === ADMIN_EMAIL) {
        res.status(403).json({
          error: 'This account must sign in with Google.',
        });
        return;
      }

      let decodedUid: string | undefined;
      let decodedEmail: string | undefined;
      if (idToken) {
        try {
          const decoded = await verifyFirebaseGoogleToken(idToken);
          decodedUid = decoded.uid;
          decodedEmail = (decoded.email || '').trim().toLowerCase();
        } catch (err) {
          res.status(401).json({
            error: err instanceof Error ? err.message : 'Firebase authentication failed.',
          });
          return;
        }
      }

      const userId =
        store.emailIndex[cleanId] ||
        store.usernameIndex[cleanId] ||
        (decodedEmail ? store.emailIndex[decodedEmail] : undefined);
      let user = userId ? store.users[userId] : undefined;

      if (!user && idToken && decodedUid && decodedEmail) {
        user = await findOrRestoreFirebaseUser({
          uid: decodedUid,
          email: decodedEmail,
          authMethod: 'local',
          isAdmin: false,
          passwordHashIfLocal: hashPassword(password),
        });
      }

      if (!user || user.authMethod !== 'local') {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }

      let passwordVerified = false;
      if (user.passwordHash && verifyPassword(password, user.passwordHash)) {
        passwordVerified = true;
      } else if (decodedUid && decodedEmail && decodedEmail === user.email.toLowerCase()) {
        user.passwordHash = hashPassword(password);
        user.firebaseUid = decodedUid;
        passwordVerified = true;
      }

      if (!passwordVerified) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }
      if (user.suspended) {
        res.status(403).json({
          error: `Account suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
        });
        return;
      }

      if (decodedUid && !user.firebaseUid) {
        user.firebaseUid = decodedUid;
      }
      user.lastActiveAt = Date.now();
      await upsertUserDb(user);

      if (user.twoFactor.enabled) {
        const tempToken = await issueSessionForUser(req, res, user, 'pending_2fa');
        res.json({ requires2FA: true, tempToken });
        return;
      }

      const token = await issueSessionForUser(req, res, user, 'full');
      res.json({
        token,
        user: sanitizeUserForClient(user),
        transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      res.status(500).json({ error: msg });
    }
  });

  router.post('/auth/google', async (req: Request, res: Response) => {
    try {
      const { idToken } = req.body as { idToken?: string };
      if (!idToken) {
        res.status(400).json({ error: 'Missing Firebase ID token.' });
        return;
      }
      const decoded = await verifyFirebaseGoogleToken(idToken);
      const email = (decoded.email || '').trim().toLowerCase();
      if (!email || !decoded.email_verified) {
        res.status(403).json({ error: 'A verified Google email address is required.' });
        return;
      }

      const isAdmin = email === ADMIN_EMAIL;
      const user = await findOrRestoreFirebaseUser({
        uid: decoded.uid,
        email,
        authMethod: 'google',
        displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
        isAdmin,
      });

      if (user.suspended && !isAdmin) {
        res.status(403).json({
          error: `Account suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
        });
        return;
      }

      if (user.twoFactor.enabled) {
        const tempToken = await issueSessionForUser(req, res, user, 'pending_2fa');
        res.json({ requires2FA: true, tempToken });
        return;
      }

      const token = await issueSessionForUser(req, res, user, 'full');
      res.json({
        token,
        user: sanitizeUserForClient(user),
        transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google token verification failed.';
      res.status(401).json({ error: message });
    }
  });

  router.post('/auth/firebase-resume', async (req: Request, res: Response) => {
    try {
      const { idToken } = req.body as { idToken?: string };
      if (!idToken) {
        res.status(400).json({ error: 'Missing Firebase ID token.' });
        return;
      }
      const decoded = await verifyFirebaseGoogleToken(idToken);
      const email = (decoded.email || '').trim().toLowerCase();
      if (!email) {
        res.status(401).json({ error: 'Firebase token has no email claim.' });
        return;
      }

      const signInProvider = (decoded.firebase as { sign_in_provider?: string } | undefined)
        ?.sign_in_provider;
      const authMethod: 'google' | 'local' =
        signInProvider === 'google.com' ? 'google' : 'local';
      const isAdmin =
        email === ADMIN_EMAIL && Boolean(decoded.email_verified) && authMethod === 'google';

      if (email === ADMIN_EMAIL && !isAdmin) {
        res.status(403).json({ error: 'Admin account requires verified Google Sign-In.' });
        return;
      }

      const user = await findOrRestoreFirebaseUser({
        uid: decoded.uid,
        email,
        authMethod,
        displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
        isAdmin,
      });

      if (user.suspended && !isAdmin) {
        res.status(403).json({
          error: `Account suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
        });
        return;
      }

      const token = await issueSessionForUser(req, res, user, 'full');
      res.json({
        token,
        user: sanitizeUserForClient(user),
        transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Firebase session resume failed.';
      res.status(401).json({ error: message });
    }
  });

  router.post('/auth/verify-2fa', async (req: Request, res: Response) => {
    try {
      const { tempToken, code } = req.body as { tempToken?: string; code?: string };
      const cleanTemp = tempToken || '';
      const payload = verifySessionToken(cleanTemp);
      if (!payload || payload.stage !== 'pending_2fa') {
        res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
        return;
      }
      const dbSession = await getSessionByTokenDb(cleanTemp);
      if (!dbSession || dbSession.stage !== 'pending_2fa') {
        res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
        return;
      }
      const user = store.users[payload.userId] || (await getUserByIdDb(payload.userId)) || undefined;
      if (!user || !user.twoFactor.enabled) {
        res.status(400).json({ error: '2FA is not active on this account.' });
        return;
      }
      if (!consumeTotpOrRecovery(user, code || '')) {
        res.status(401).json({ error: 'Invalid 2FA or recovery code.' });
        return;
      }

      await deleteSessionByTokenDb(cleanTemp);
      await upsertUserDb(user);
      const token = await issueSessionForUser(req, res, user, 'full');

      res.json({
        token,
        user: sanitizeUserForClient(user),
        transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '2FA verification failed.' });
    }
  });

  router.post('/auth/logout', async (req: Request, res: Response) => {
    const token = extractSessionToken(req);
    if (token) {
      try {
        await deleteSessionByTokenDb(token);
      } catch {
        // Ignore missing session deletion errors
      }
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // =======================
  // WALLET & TRANSACTIONS
  // =======================
  router.get('/wallet', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const transactions = store.transactions.filter((t) => t.userId === user.id).slice(0, 250);
    res.json({
      user: sanitizeUserForClient(user),
      rates: store.rainConfig.rates,
      depositCurrencies: store.depositCurrencies,
      transactions,
    });
  });

  router.post('/wallet/deposit', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }
    const settings = getSiteSettings();
    if (settings.maintenanceMode && !user.isAdmin) {
      res.status(503).json({ error: settings.maintenanceMessage || 'Platform maintenance in progress.' });
      return;
    }
    if (!settings.depositsEnabled && !user.isAdmin) {
      res.status(403).json({ error: 'Deposits are temporarily paused by Admin.' });
      return;
    }
    const { depositCurrencyId, network, tokenAmount, usdAmount, amount, txHash } = req.body as {
      depositCurrencyId?: string;
      network?: string;
      tokenAmount?: number;
      usdAmount?: number;
      amount?: number;
      txHash?: string;
    };

    const availableCurrencies = ensureDefaultDepositCurrencies(store.depositCurrencies);
    let selectedCfg = depositCurrencyId
      ? availableCurrencies.find((c) => c.id === depositCurrencyId)
      : undefined;

    if (!selectedCfg && network) {
      const cleanNet = String(network).trim().toUpperCase();
      selectedCfg =
        availableCurrencies.find(
          (c) => c.symbol.toUpperCase() === 'USDT' && c.network.toUpperCase() === cleanNet
        ) ||
        availableCurrencies.find((c) => c.network.toUpperCase() === cleanNet);
    }

    if (!selectedCfg) {
      selectedCfg =
        availableCurrencies.find((c) => c.id === DEFAULT_USDT_ERC20_ID && c.enabled) ||
        availableCurrencies.find((c) => c.enabled) ||
        availableCurrencies[0];
    }

    if (!selectedCfg || !selectedCfg.enabled) {
      res.status(400).json({ error: 'This deposit currency/network is currently disabled by Admin.' });
      return;
    }

    const currency: Currency = 'USDT';
    const usdRate = selectedCfg.usdRate > 0 ? selectedCfg.usdRate : 1;
    let nativeAmt = 0;
    let creditUsdt = 0;

    if (typeof tokenAmount === 'number' && Number.isFinite(tokenAmount) && tokenAmount > 0) {
      nativeAmt = tokenAmount;
      creditUsdt = roundCrypto(currency, tokenAmount * usdRate);
    } else if (typeof usdAmount === 'number' && Number.isFinite(usdAmount) && usdAmount > 0) {
      creditUsdt = roundCrypto(currency, usdAmount);
      nativeAmt = usdAmount / usdRate;
    } else if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
      nativeAmt = amount;
      creditUsdt = roundCrypto(currency, amount * usdRate);
    } else {
      res.status(400).json({ error: `Enter a valid ${selectedCfg.symbol} deposit amount.` });
      return;
    }

    const minUsd = Math.max(0.1, Number(selectedCfg.minDepositUsd) || 1);
    if (creditUsdt + 1e-9 < minUsd) {
      res.status(400).json({
        error: `Minimum deposit for ${selectedCfg.symbol} (${selectedCfg.network}) is $${minUsd.toFixed(2)} USD.`,
      });
      return;
    }
    if (creditUsdt > 1_000_000) {
      res.status(400).json({ error: 'Single deposit limit is $1,000,000 USDT.' });
      return;
    }
    if (creditUsdt <= 0) {
      res.status(400).json({ error: 'Deposit amount is too small.' });
      return;
    }

    const cleanTxHash = (txHash || '').trim().slice(0, 120);
    let assignedAddress = selectedCfg.address;
    if (
      selectedCfg.symbol.toUpperCase() === 'USDT' &&
      (selectedCfg.network === 'ERC20' || selectedCfg.network === 'BEP20')
    ) {
      const userOverride = user.depositAddresses[selectedCfg.network];
      if (
        userOverride &&
        userOverride.length >= 10 &&
        userOverride.toLowerCase() !== DEFAULT_USDT_DEPOSIT_ADDRESS.toLowerCase() &&
        userOverride.toLowerCase() !== '0xb4699ce31109b39dc5c90c1e14d85dbaaeeefe87'
      ) {
        assignedAddress = userOverride;
      }
    }

    const isDefaultUsdt =
      selectedCfg.symbol.toUpperCase() === 'USDT' &&
      (selectedCfg.network === 'ERC20' || selectedCfg.network === 'BEP20');
    const txNetworkTag = isDefaultUsdt
      ? selectedCfg.network
      : (
          selectedCfg.symbol.toUpperCase() === selectedCfg.network.toUpperCase()
            ? selectedCfg.symbol.toUpperCase()
            : `${selectedCfg.symbol.toUpperCase()}·${selectedCfg.network}`
        ).slice(0, 16);

    const nativePretty =
      selectedCfg.symbol.toUpperCase() === 'USDT'
        ? `${creditUsdt.toFixed(2)} USDT`
        : `${Number(nativeAmt.toFixed(6))} ${selectedCfg.symbol} (≈ ${creditUsdt.toFixed(2)} USDT)`;

    const tx = recordTransaction(
      user.id,
      'deposit',
      currency,
      creditUsdt,
      `${selectedCfg.symbol} (${selectedCfg.network}) deposit awaiting on-chain confirmation: ${nativePretty} -> ${assignedAddress.slice(0, 10)}...${assignedAddress.slice(-6)}`,
      {
        status: 'pending',
        network: txNetworkTag,
        walletType: 'main',
        address: assignedAddress,
        txHash: cleanTxHash || undefined,
      }
    );
    registerDepositExpectation(tx.id, {
      symbol: selectedCfg.symbol,
      network: selectedCfg.network,
      nativeAmount: nativeAmt,
      recipientAddress: assignedAddress,
    });
    saveNow();
    await upsertUserDb(user);
    await upsertTransactionDb(tx);

    // Attempt immediate on-chain verification (bounded to 4s so the submit response stays snappy)
    let autoApproved = false;
    try {
      const checkRes = await Promise.race([
        verifySinglePendingDepositOnchain(tx),
        new Promise<{ approved: boolean }>((resolve) =>
          setTimeout(() => resolve({ approved: false }), 4000)
        ),
      ]);
      autoApproved = checkRes.approved;
    } catch {
      autoApproved = false;
    }

    if (!autoApproved) {
      notifyAdminWalletQueueChanged();
      notifyUserTransactionEvent(user.id, {
        id: `ntf_${crypto.randomUUID().slice(0, 10)}`,
        txId: tx.id,
        type: 'deposit',
        status: 'pending',
        amount: creditUsdt,
        network: txNetworkTag,
        address: assignedAddress,
        txHash: cleanTxHash || undefined,
        message: `Deposit request submitted: ${nativePretty} via ${selectedCfg.network}. Scanning on-chain every 20s for automatic approval.`,
        createdAt: tx.createdAt,
      });
      notifyAdminTransactionRequest({
        id: `antf_${crypto.randomUUID().slice(0, 10)}`,
        txId: tx.id,
        userId: user.id,
        username: user.username,
        email: user.email,
        type: 'deposit',
        amount: creditUsdt,
        network: txNetworkTag,
        address: assignedAddress,
        txHash: cleanTxHash || undefined,
        createdAt: tx.createdAt,
      });
      void sendDepositRequestedEmail(user, tx);
    }

    res.json({
      pending: !autoApproved,
      autoApproved,
      user: sanitizeUserForClient(user),
      transaction: tx,
      transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
    });
  });

  router.post(
    '/wallet/deposits/:txId/check-onchain',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      const { txId } = req.params;
      const tx = store.transactions.find(
        (t) => t.id === txId && t.userId === user.id && t.type === 'deposit'
      );
      if (!tx) {
        res.status(404).json({ error: 'Deposit transaction not found.' });
        return;
      }
      if (tx.status === 'approved') {
        res.json({
          approved: true,
          alreadyApproved: true,
          user: sanitizeUserForClient(user),
          transaction: tx,
          transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
        });
        return;
      }
      if (tx.status !== 'pending') {
        res.status(400).json({ error: `Deposit has already been ${tx.status}.` });
        return;
      }

      const result = await verifySinglePendingDepositOnchain(tx);
      res.json({
        approved: result.approved,
        matchedTxHash: result.matchedTxHash,
        reason: result.reason,
        user: sanitizeUserForClient(user),
        transaction: tx,
        transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
      });
    }
  );

  router.post('/wallet/swap', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.status(400).json({
      error: 'Asset swap removed. HourDrop operates exclusively on USDT (ERC20 / BEP20).',
    });
  });

  router.post('/wallet/transfer-rain', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }
    if (
      user.activeMines?.walletType === 'rain' ||
      user.activeTower?.walletType === 'rain' ||
      user.activeBlackjack?.walletType === 'rain' ||
      hasActiveSandsOfAmunBonus(user.id, 'rain')
    ) {
      res.status(400).json({ error: 'Finish your active Rain Wallet game round first.' });
      return;
    }
    const rainBal = roundCrypto('USDT', user.rainBalanceUsdt || 0);
    if (rainBal <= 0) {
      res.status(400).json({ error: 'No Rain Wallet balance available to transfer.' });
      return;
    }
    const rainWager = Math.max(0, user.rainWagerRemainingUsd || 0);
    if (rainWager > 0.005) {
      res.status(400).json({
        error: `Complete $${rainWager.toFixed(2)} more Rain Wallet wager (>= 1.20x multiplier) before moving to Main Wallet.`,
      });
      return;
    }

    const rawAmt = (req.body as { amount?: number } | undefined)?.amount;
    let transferAmt = rainBal;
    if (rawAmt !== undefined) {
      if (typeof rawAmt !== 'number' || !Number.isFinite(rawAmt) || rawAmt <= 0) {
        res.status(400).json({ error: 'Enter a valid transfer amount.' });
        return;
      }
      transferAmt = roundCrypto('USDT', rawAmt);
      if (transferAmt <= 0) {
        res.status(400).json({ error: 'Enter a valid transfer amount.' });
        return;
      }
      if (transferAmt > rainBal + 1e-8) {
        res.status(400).json({ error: 'Amount exceeds your Rain Wallet balance.' });
        return;
      }
      if (transferAmt > rainBal) transferAmt = rainBal;
    }

    const remainingRain = roundCrypto('USDT', Math.max(0, rainBal - transferAmt));
    user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + transferAmt);
    user.rainBalanceUsdt = remainingRain < 0.005 ? 0 : remainingRain;
    user.rainWagerRemainingUsd = 0;
    if (user.rainBalanceUsdt === 0) {
      user.rainWagerTargetUsd = 0;
    }
    const tx = recordTransaction(
      user.id,
      'rain_unlock',
      'USDT',
      transferAmt,
      `Transferred ${transferAmt.toFixed(4)} USDT from Rain Wallet to Main Wallet`,
      { walletType: 'main' }
    );
    saveNow();
    await upsertUserDb(user);
    await upsertTransactionDb(tx);
    notifyUserWalletUpdated(user.id);

    res.json({
      user: sanitizeUserForClient(user),
      transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
    });
  });

  router.post('/wallet/transfer-bonus', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }
    if (
      user.activeMines?.walletType === 'bonus' ||
      user.activeTower?.walletType === 'bonus' ||
      user.activeBlackjack?.walletType === 'bonus' ||
      hasActiveSandsOfAmunBonus(user.id, 'bonus')
    ) {
      res.status(400).json({ error: 'Finish your active Bonus Wallet game round first.' });
      return;
    }
    const bonusBal = roundCrypto('USDT', user.bonusBalanceUsdt || 0);
    if (bonusBal <= 0) {
      res.status(400).json({ error: 'No Bonus Wallet balance available to transfer.' });
      return;
    }
    const bonusWager = Math.max(0, user.bonusWagerRemainingUsd || 0);
    if (bonusWager > 0.005) {
      res.status(400).json({
        error: `Complete $${bonusWager.toFixed(2)} more Bonus Wallet wager (>= 1.20x multiplier) before moving to Main Wallet.`,
      });
      return;
    }

    const rawAmt = (req.body as { amount?: number } | undefined)?.amount;
    let transferAmt = bonusBal;
    if (rawAmt !== undefined) {
      if (typeof rawAmt !== 'number' || !Number.isFinite(rawAmt) || rawAmt <= 0) {
        res.status(400).json({ error: 'Enter a valid transfer amount.' });
        return;
      }
      transferAmt = roundCrypto('USDT', rawAmt);
      if (transferAmt <= 0) {
        res.status(400).json({ error: 'Enter a valid transfer amount.' });
        return;
      }
      if (transferAmt > bonusBal + 1e-8) {
        res.status(400).json({ error: 'Amount exceeds your Bonus Wallet balance.' });
        return;
      }
      if (transferAmt > bonusBal) transferAmt = bonusBal;
    }

    const remainingBonus = roundCrypto('USDT', Math.max(0, bonusBal - transferAmt));
    user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + transferAmt);
    user.bonusBalanceUsdt = remainingBonus < 0.005 ? 0 : remainingBonus;
    user.bonusWagerRemainingUsd = 0;
    if (user.bonusBalanceUsdt === 0) {
      user.bonusWagerTargetUsd = 0;
    }
    const tx = recordTransaction(
      user.id,
      'bonus_unlock',
      'USDT',
      transferAmt,
      `Transferred ${transferAmt.toFixed(4)} USDT from Bonus Wallet to Main Wallet`,
      { walletType: 'main' }
    );
    saveNow();
    await upsertUserDb(user);
    await upsertTransactionDb(tx);
    notifyUserWalletUpdated(user.id);

    res.json({
      user: sanitizeUserForClient(user),
      transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
    });
  });

  router.post('/wallet/withdraw', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }
    const settings = getSiteSettings();
    if (settings.maintenanceMode && !user.isAdmin) {
      res.status(503).json({ error: settings.maintenanceMessage || 'Platform maintenance in progress.' });
      return;
    }
    if (!settings.withdrawalsEnabled && !user.isAdmin) {
      res.status(403).json({ error: 'Withdrawals are temporarily paused by Admin.' });
      return;
    }
    if (settings.requireKycForWithdrawal && user.kyc.status !== 'verified' && !user.isAdmin) {
      res.status(403).json({ error: 'KYC identity verification is required before withdrawing funds.' });
      return;
    }

    // Main Wallet has 0x wagering on deposited funds; Rain & Bonus live in separate wallets.

    const { network, amount, address } = req.body as {
      network?: UsdtNetwork;
      amount?: number;
      address?: string;
    };
    const cleanNetwork: UsdtNetwork = network === 'BEP20' ? 'BEP20' : 'ERC20';
    const currency: Currency = 'USDT';

    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Enter a valid USDT withdrawal amount.' });
      return;
    }
    if (amount + 1e-9 < settings.minWithdrawalUsd) {
      res.status(400).json({ error: `Minimum withdrawal is $${settings.minWithdrawalUsd.toFixed(2)} USDT.` });
      return;
    }
    if (amount > settings.maxWithdrawalUsd) {
      res.status(400).json({ error: `Maximum single withdrawal is $${settings.maxWithdrawalUsd.toLocaleString()} USDT.` });
      return;
    }
    const cleanAddr = (address || '').trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(cleanAddr) && (cleanAddr.length < 16 || cleanAddr.length > 120)) {
      res.status(400).json({ error: 'Enter a valid ERC20 or BEP20 USDT destination address.' });
      return;
    }
    if ((user.balances.USDT || 0) + 1e-12 < amount) {
      res.status(400).json({ error: 'Insufficient Main USDT balance.' });
      return;
    }

    const cleanAmount = roundCrypto(currency, amount);
    user.balances.USDT = roundCrypto(currency, user.balances.USDT - cleanAmount);
    const tx = recordTransaction(
      user.id,
      'withdrawal',
      currency,
      -cleanAmount,
      `USDT (${cleanNetwork}) withdrawal pending admin approval (5–20 mins${settings.requireKycForWithdrawal ? ' · KYC Verified' : ' · No KYC'}): ${cleanAmount} USDT to ${cleanAddr.slice(0, 10)}...${cleanAddr.slice(-6)}`,
      {
        status: 'pending',
        network: cleanNetwork,
        walletType: 'main',
        address: cleanAddr,
      }
    );
    saveNow();
    await upsertUserDb(user);
    await upsertTransactionDb(tx);
    notifyAdminWalletQueueChanged();
    notifyUserTransactionEvent(user.id, {
      id: `ntf_${crypto.randomUUID().slice(0, 10)}`,
      txId: tx.id,
      type: 'withdrawal',
      status: 'pending',
      amount: cleanAmount,
      network: cleanNetwork,
      address: cleanAddr,
      message: `Withdrawal request submitted: ${cleanAmount.toFixed(2)} USDT (${cleanNetwork}) awaiting admin approval.`,
      createdAt: tx.createdAt,
    });
    notifyAdminTransactionRequest({
      id: `antf_${crypto.randomUUID().slice(0, 10)}`,
      txId: tx.id,
      userId: user.id,
      username: user.username,
      email: user.email,
      type: 'withdrawal',
      amount: cleanAmount,
      network: cleanNetwork,
      address: cleanAddr,
      createdAt: tx.createdAt,
    });
    void sendWithdrawRequestedEmail(user, tx);

    res.json({
      pending: true,
      user: sanitizeUserForClient(user),
      transaction: tx,
      estimatedTime: '5–20 mins',
      transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
    });
  });

  // =======================
  // AUTOMATIC KYC PIPELINE
  // =======================
  router.post('/kyc/submit', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.kyc.status === 'verified') {
      res.status(400).json({ error: 'KYC is already verified on this account.' });
      return;
    }

    const {
      fullName,
      country,
      dateOfBirth,
      documentType,
      documentNumber,
      documentCaptureConfirmed,
      livenessCheckConfirmed,
    } = req.body as {
      fullName?: string;
      country?: string;
      dateOfBirth?: string;
      documentType?: 'passport' | 'national_id' | 'drivers_license';
      documentNumber?: string;
      documentCaptureConfirmed?: boolean;
      livenessCheckConfirmed?: boolean;
    };

    const cleanName = (fullName || '').trim();
    const cleanCountry = (country || '').trim();
    const cleanDoc = (documentNumber || '').trim().toUpperCase();

    if (cleanName.length < 2 || cleanName.length > 100) {
      res.status(400).json({ error: 'Full legal name is required.' });
      return;
    }
    if (cleanCountry.length < 2 || cleanCountry.length > 64) {
      res.status(400).json({ error: 'Country of residence is required.' });
      return;
    }
    if (!documentType || !['passport', 'national_id', 'drivers_license'].includes(documentType)) {
      res.status(400).json({ error: 'Invalid document type.' });
      return;
    }
    if (!/^[A-Z0-9-]{6,20}$/.test(cleanDoc)) {
      user.kyc = {
        status: 'rejected',
        fullName: cleanName,
        country: cleanCountry,
        dateOfBirth,
        documentType,
        submittedAt: Date.now(),
        rejectionReason: 'Document number must be 6–20 alphanumeric characters.',
      };
      saveNow();
      await upsertUserDb(user);
      res.status(400).json({ error: user.kyc.rejectionReason, user: sanitizeUserForClient(user) });
      return;
    }
    if (!documentCaptureConfirmed || !livenessCheckConfirmed) {
      res.status(400).json({ error: 'Document capture and liveness check confirmations are required.' });
      return;
    }

    const age = computeAgeYears(dateOfBirth || '');
    if (age === null) {
      res.status(400).json({ error: 'Enter a valid date of birth (YYYY-MM-DD).' });
      return;
    }
    if (age < 18) {
      user.kyc = {
        status: 'rejected',
        fullName: cleanName,
        country: cleanCountry,
        dateOfBirth,
        documentType,
        submittedAt: Date.now(),
        rejectionReason: 'Automatic KYC rejected: applicant must be at least 18 years old.',
      };
      saveNow();
      await upsertUserDb(user);
      res.status(400).json({ error: user.kyc.rejectionReason, user: sanitizeUserForClient(user) });
      return;
    }

    const docHash = sha256Hex(`${cleanCountry.toUpperCase()}:${documentType}:${cleanDoc}`);
    const existingOwner = store.kycDocumentHashes[docHash];
    if (existingOwner && existingOwner !== user.id) {
      user.kyc = {
        status: 'rejected',
        fullName: cleanName,
        country: cleanCountry,
        dateOfBirth,
        documentType,
        submittedAt: Date.now(),
        rejectionReason: 'Duplicate identity document detected across another HourDrop account.',
      };
      saveNow();
      await upsertUserDb(user);
      res.status(409).json({ error: user.kyc.rejectionReason, user: sanitizeUserForClient(user) });
      return;
    }

    const now = Date.now();
    store.kycDocumentHashes[docHash] = user.id;
    user.kyc = {
      status: 'verified',
      fullName: cleanName,
      country: cleanCountry,
      dateOfBirth,
      documentType,
      documentNumberMasked: `${'*'.repeat(Math.max(2, cleanDoc.length - 4))}${cleanDoc.slice(-4)}`,
      documentHash: docHash,
      documentCaptureConfirmed: true,
      livenessCheckConfirmed: true,
      submittedAt: now,
      verifiedAt: now,
    };
    saveNow();
    await upsertKycHashDb(docHash, user.id);
    await upsertUserDb(user);

    res.json({ user: sanitizeUserForClient(user) });
  });

  // =======================
  // 2FA TOTP SECURITY
  // =======================
  router.post('/security/2fa/setup', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const secret = generateBase32Secret(20);
      user.twoFactor.pendingSecret = secret;
      saveNow();
      await upsertUserDb(user);

      const otpauthUri = `otpauth://totp/HourDrop:${encodeURIComponent(user.email)}?secret=${secret}&issuer=HourDrop&algorithm=SHA1&digits=6&period=30`;
      const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
        width: 200,
        margin: 1,
        color: { dark: '#0B0E14', light: '#FFFFFF' },
      });

      res.json({ secret, otpauthUri, qrCodeDataUrl });
    } catch {
      res.status(500).json({ error: 'Failed to generate 2FA QR code.' });
    }
  });

  router.post('/security/2fa/enable', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const { code } = req.body as { code?: string };
    const pending = user.twoFactor.pendingSecret;
    if (!pending) {
      res.status(400).json({ error: 'Start 2FA setup first.' });
      return;
    }
    if (!verifyTotpCode(pending, code || '')) {
      res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
      return;
    }

    const recoveryCodes = generateRecoveryCodes(6);
    user.twoFactor = {
      enabled: true,
      secret: pending,
      pendingSecret: undefined,
      recoveryCodeHashes: recoveryCodes.map((c) => sha256Hex(c.toUpperCase())),
      enabledAt: Date.now(),
    };
    saveNow();
    await upsertUserDb(user);

    res.json({ recoveryCodes, user: sanitizeUserForClient(user) });
  });

  router.post('/security/2fa/disable', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const { code } = req.body as { code?: string };
    if (!user.twoFactor.enabled) {
      res.status(400).json({ error: '2FA is not enabled.' });
      return;
    }
    if (!consumeTotpOrRecovery(user, code || '')) {
      res.status(401).json({ error: 'Invalid 2FA or recovery code.' });
      return;
    }
    user.twoFactor = {
      enabled: false,
      recoveryCodeHashes: [],
    };
    saveNow();
    await upsertUserDb(user);
    res.json({ user: sanitizeUserForClient(user) });
  });

  // =======================
  // PLAYER PROFILE (USERNAME, AVATAR & THEME)
  // =======================
  const handleUpdateProfile = async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Suspended accounts cannot modify profile settings.' });
      return;
    }

    const { username, avatarUrl } = req.body as {
      username?: string;
      avatarUrl?: string | null;
    };

    let changed = false;

    if (typeof username === 'string') {
      const cleanUsername = username.trim();
      const usernameErr = validateUsernameChoice(cleanUsername, user.id);
      if (usernameErr) {
        res.status(usernameErr.includes('taken') ? 409 : 400).json({ error: usernameErr });
        return;
      }
      if (cleanUsername !== user.username) {
        const oldLower = user.username.toLowerCase();
        const newLower = cleanUsername.toLowerCase();
        if (store.usernameIndex[oldLower] === user.id) {
          delete store.usernameIndex[oldLower];
        }
        user.username = cleanUsername;
        store.usernameIndex[newLower] = user.id;
        changed = true;
      }
    }

    if (avatarUrl !== undefined) {
      if (avatarUrl === null || avatarUrl === '') {
        if (user.avatarUrl !== undefined) {
          user.avatarUrl = undefined;
          changed = true;
        }
      } else if (typeof avatarUrl === 'string') {
        const trimmed = avatarUrl.trim();
        if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) {
          res.status(400).json({
            error: 'Avatar image is too large after compression. Please choose a smaller image.',
          });
          return;
        }
        if (!SAFE_AVATAR_DATA_URL_RE.test(trimmed)) {
          res.status(400).json({
            error: 'Avatar must be a valid PNG, JPEG, or WebP image.',
          });
          return;
        }
        if (trimmed !== user.avatarUrl) {
          user.avatarUrl = trimmed;
          changed = true;
        }
      } else {
        res.status(400).json({ error: 'Invalid avatar format.' });
        return;
      }
    }

    if (changed) {
      for (const msg of store.chatMessages) {
        if (msg.userId === user.id) {
          msg.avatarUrl = user.avatarUrl;
          if (!msg.isAdmin) {
            msg.username = user.username;
          }
        }
      }
      for (const bet of store.bets) {
        if (bet.userId === user.id) {
          bet.username = user.username;
          bet.avatarUrl = user.avatarUrl;
        }
      }
      if (store.currentRainRound) {
        for (const p of store.currentRainRound.participants || []) {
          if (p.userId === user.id) p.username = user.username;
        }
        for (const c of store.currentRainRound.claims || []) {
          if (c.userId === user.id) c.username = user.username;
        }
      }
      saveNow();
      await upsertUserDb(user);
      await updateUserReferencesForProfileDb(
        user.id,
        user.username,
        user.avatarUrl,
        Boolean(user.isAdmin && user.email.toLowerCase() === ADMIN_EMAIL && user.authMethod === 'google')
      );
      broadcastProfileUpdated(user.id, user.username, user.avatarUrl);
    }

    res.json({ user: sanitizeUserForClient(user) });
  };

  router.post('/profile', requireAuth, handleUpdateProfile);
  router.patch('/profile', requireAuth, handleUpdateProfile);

  router.post('/profile/theme', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const { theme } = (req.body || {}) as { theme?: string };
    user.theme = theme === 'light' ? 'light' : 'dark';
    await upsertUserDb(user);
    res.json({ ok: true, theme: user.theme, user: sanitizeUserForClient(user) });
  });

  router.post('/profile/email-preferences', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const { emailPromosEnabled } = (req.body || {}) as { emailPromosEnabled?: boolean };
    if (typeof emailPromosEnabled !== 'boolean') {
      res.status(400).json({ error: 'emailPromosEnabled must be a boolean.' });
      return;
    }
    user.emailPromosEnabled = emailPromosEnabled;
    saveNow();
    await upsertUserDb(user);
    res.json({
      ok: true,
      emailPromosEnabled: user.emailPromosEnabled,
      user: sanitizeUserForClient(user),
    });
  });

  // =======================
  // PROVABLY FAIR SEEDS
  // =======================
  router.post('/fairness/client-seed', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (
      user.activeMines ||
      user.activeTower ||
      user.activeBlackjack ||
      hasActiveSandsOfAmunBonus(user.id)
    ) {
      res.status(400).json({ error: 'Finish your active game round before changing client seed.' });
      return;
    }
    const { clientSeed } = req.body as { clientSeed?: string };
    const clean = (clientSeed || '').trim();
    if (clean.length < 3 || clean.length > 64) {
      res.status(400).json({ error: 'Client seed must be 3–64 characters.' });
      return;
    }
    user.fairness.clientSeed = clean;
    saveNow();
    await upsertUserDb(user);
    res.json({ user: sanitizeUserForClient(user) });
  });

  router.post('/fairness/rotate', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const result = await rotateServerSeed(user);
      res.json({
        ...result,
        user: sanitizeUserForClient(user),
        recentBets: store.bets.slice(0, 40),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to rotate seed.' });
    }
  });

  // =======================
  // FIVE PROVABLY FAIR GAMES
  // =======================
  router.post('/games/mines/start', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, minesCount, walletType } = req.body as {
        betAmount: number;
        minesCount: number;
        walletType?: WalletType;
      };
      const session = await startMines(
        user,
        'USDT',
        Number(betAmount),
        Number(minesCount),
        normalizeWalletType(walletType)
      );
      res.json({
        session: {
          id: session.id,
          currency: session.currency,
          walletType: session.walletType,
          betAmount: session.betAmount,
          minesCount: session.minesCount,
          revealedTiles: session.revealedTiles,
          multiplier: session.multiplier,
        },
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start Mines.' });
    }
  });

  router.post('/games/mines/reveal', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { tileIndex } = req.body as { tileIndex: number };
      const result = await revealMinesTile(user, Number(tileIndex));
      if ('bet' in result && result.bet) {
        broadcastBet(result.bet);
      }
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to reveal tile.' });
    }
  });

  router.post('/games/mines/cashout', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const result = await cashoutMines(user);
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to cash out Mines.' });
    }
  });

  router.post('/games/dice/roll', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, mode, target, walletType } = req.body as {
        betAmount: number;
        mode: 'over' | 'under';
        target: number;
        walletType?: WalletType;
      };
      const result = await playDice(
        user,
        'USDT',
        Number(betAmount),
        mode,
        Number(target),
        normalizeWalletType(walletType)
      );
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to roll Dice.' });
    }
  });

  router.post('/games/tower/start', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, difficulty, walletType } = req.body as {
        betAmount: number;
        difficulty: TowerDifficulty;
        walletType?: WalletType;
      };
      const session = await startTower(
        user,
        'USDT',
        Number(betAmount),
        difficulty,
        normalizeWalletType(walletType)
      );
      res.json({
        session: {
          id: session.id,
          currency: session.currency,
          walletType: session.walletType,
          betAmount: session.betAmount,
          difficulty: session.difficulty,
          clearedFloors: session.clearedFloors,
          currentFloor: session.currentFloor,
          multiplier: session.multiplier,
        },
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start Tower.' });
    }
  });

  router.post('/games/tower/pick', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { colIndex } = req.body as { colIndex: number };
      const result = await pickTowerColumn(user, Number(colIndex));
      if ('bet' in result && result.bet) {
        broadcastBet(result.bet);
      }
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to pick Tower column.' });
    }
  });

  router.post('/games/tower/cashout', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const result = await cashoutTower(user);
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to cash out Tower.' });
    }
  });

  router.post('/games/blackjack/start', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, walletType } = req.body as {
        betAmount: number;
        walletType?: WalletType;
      };
      const result = await startBlackjack(
        user,
        'USDT',
        Number(betAmount),
        normalizeWalletType(walletType)
      );
      if ('bet' in result && result.bet) {
        broadcastBet(result.bet);
      }
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start Blackjack.' });
    }
  });

  router.post('/games/blackjack/action', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { action } = req.body as { action: 'hit' | 'stand' | 'double' };
      const result = await actionBlackjack(user, action);
      if ('bet' in result && result.bet) {
        broadcastBet(result.bet);
      }
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Blackjack action failed.' });
    }
  });

  router.post('/games/baccarat/deal', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, side, walletType } = req.body as {
        betAmount: number;
        side: 'player' | 'banker' | 'tie';
        walletType?: WalletType;
      };
      const result = await playBaccarat(
        user,
        'USDT',
        Number(betAmount),
        side,
        normalizeWalletType(walletType)
      );
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to deal Baccarat.' });
    }
  });

  router.post('/games/limbo/play', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, targetMultiplier, walletType } = req.body as {
        betAmount: number;
        targetMultiplier: number;
        walletType?: WalletType;
      };
      const result = await playLimbo(
        user,
        'USDT',
        Number(betAmount),
        Number(targetMultiplier),
        normalizeWalletType(walletType)
      );
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to play Limbo.' });
    }
  });

  router.post('/games/keno/play', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, picks, risk, walletType } = req.body as {
        betAmount: number;
        picks: number[];
        risk?: KenoRisk;
        walletType?: WalletType;
      };
      const result = await playKeno(
        user,
        'USDT',
        Number(betAmount),
        picks,
        risk || 'medium',
        normalizeWalletType(walletType)
      );
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to play Keno.' });
    }
  });

  router.post('/games/crash/play', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, targetMultiplier, walletType } = req.body as {
        betAmount: number;
        targetMultiplier: number;
        walletType?: WalletType;
      };
      const result = await playCrash(
        user,
        'USDT',
        Number(betAmount),
        Number(targetMultiplier),
        normalizeWalletType(walletType)
      );
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to play Crash.' });
    }
  });

  router.post('/games/slide/play', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, targetMultiplier, walletType } = req.body as {
        betAmount: number;
        targetMultiplier: number;
        walletType?: WalletType;
      };
      const result = await playSlide(
        user,
        'USDT',
        Number(betAmount),
        Number(targetMultiplier),
        normalizeWalletType(walletType)
      );
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to play Slide.' });
    }
  });

  router.post('/games/color-game/play', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, choice, walletType } = req.body as {
        betAmount: number;
        choice: ColorGameChoice;
        walletType?: WalletType;
      };
      const result = await playColorGame(
        user,
        'USDT',
        Number(betAmount),
        choice,
        normalizeWalletType(walletType)
      );
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to play Color Game.',
      });
    }
  });

  // =======================
  // SANDS OF AMUN 3x3 SLOT
  // =======================
  router.get('/games/sands-of-amun/state', async (req: AuthedRequest, res: Response) => {
    try {
      const token = extractSessionToken(req);
      const resolved = await resolveUserFromToken(token);
      const walletType = normalizeWalletType(
        typeof req.query.walletType === 'string' ? req.query.walletType : undefined
      );
      const betParam = typeof req.query.bet === 'string' ? Number(req.query.bet) : undefined;
      const state = getSandsOfAmunState(resolved?.user, walletType, betParam);
      res.json({
        state,
        user: resolved?.user ? sanitizeUserForClient(resolved.user) : null,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to load Sands of Amun state.',
      });
    }
  });

  router.post('/games/sands-of-amun/spin', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, walletType } = req.body as {
        betAmount?: number;
        walletType?: WalletType;
      };
      const outcome = await spinSandsOfAmun(
        user,
        'USDT',
        Number(betAmount),
        normalizeWalletType(walletType)
      );
      broadcastBet(outcome.bet);
      res.json({
        ...outcome,
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to spin Sands of Amun.',
      });
    }
  });

  router.post('/games/sands-of-amun/canopic-pick', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { jarIndex } = req.body as { jarIndex?: number };
      const outcome = await pickSandsOfAmunCanopicJar(user, Number(jarIndex));
      if (outcome.bet) {
        broadcastBet(outcome.bet);
      }
      res.json({
        ...outcome,
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to open Canopic jar.',
      });
    }
  });

  router.post('/games/sands-of-amun/canopic-collect', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const outcome = await collectSandsOfAmunCanopic(user);
      res.json({
        ...outcome,
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to collect Canopic treasure.',
      });
    }
  });

  router.post('/games/sands-of-amun/wheel-spin', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const outcome = await spinSandsOfAmunWheel(user);
      res.json({
        ...outcome,
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to spin Wheel of Ra.',
      });
    }
  });

  router.post('/games/sands-of-amun/wheel-collect', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const outcome = await collectSandsOfAmunWheel(user);
      if (outcome.bet) {
        broadcastBet(outcome.bet);
      }
      res.json({
        ...outcome,
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to collect Wheel of Ra prize.',
      });
    }
  });

  // =======================
  // RAIN & CHATROOM
  // =======================
  router.post('/rain/join', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const rainType: RainType =
        (req.body as { rainType?: string } | undefined)?.rainType === 'wager'
          ? 'wager'
          : 'balance';

      if (rainType === 'wager') {
        const joined = joinWagerRainForUser(user);
        res.json({
          rainType: 'wager',
          joined,
          user: sanitizeUserForClient(user),
          currentWagerRainRound: store.currentWagerRainRound,
        });
        return;
      }

      const joined = joinRainForUser(user);
      res.json({
        rainType: 'balance',
        joined,
        user: sanitizeUserForClient(user),
        currentRainRound: store.currentRainRound,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to join rain round.' });
    }
  });

  router.post('/rain/wager/join', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const joined = joinWagerRainForUser(user);
      res.json({
        rainType: 'wager',
        joined,
        user: sanitizeUserForClient(user),
        currentWagerRainRound: store.currentWagerRainRound,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to join wager rain round.' });
    }
  });

  router.post('/rain/claim', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.status(400).json({
      error: 'Manual join required: click "Join Rain" during the live round — payouts distribute automatically to joiners when the round ends.',
    });
  });

  router.post('/cash-codes/redeem', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Suspended accounts cannot claim cash codes.' });
      return;
    }
    const settings = getSiteSettings();
    if (settings.maintenanceMode && !user.isAdmin) {
      res.status(503).json({ error: settings.maintenanceMessage || 'Platform maintenance in progress.' });
      return;
    }
    if (!settings.cashCodesEnabled && !user.isAdmin) {
      res.status(403).json({ error: 'Cash Code redemptions are temporarily paused by Admin.' });
      return;
    }

    const rawCode = typeof (req.body as { code?: string })?.code === 'string' ? (req.body as { code?: string }).code! : '';
    const cleanCode = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 3) {
      res.status(400).json({ error: 'Enter a valid cash code to redeem.' });
      return;
    }

    if (!Array.isArray(store.cashCodes)) store.cashCodes = [];
    const target = store.cashCodes.find((c) => c.code.toUpperCase() === cleanCode);
    if (!target) {
      res.status(404).json({ error: 'Invalid or unknown cash code.' });
      return;
    }
    if (!target.enabled) {
      res.status(400).json({ error: 'This cash code is currently paused or inactive.' });
      return;
    }
    const now = Date.now();
    if (target.expiresAt && now > target.expiresAt) {
      res.status(400).json({ error: 'This cash code has expired.' });
      return;
    }
    if (target.claims.some((cl) => cl.userId === user.id)) {
      res.status(409).json({ error: 'You have already claimed this cash code.' });
      return;
    }
    if (target.claims.length >= target.maxUses) {
      res.status(400).json({ error: 'All claims for this cash code have been redeemed.' });
      return;
    }

    const amountUsdt = roundCrypto('USDT', Math.max(0.01, Number(target.amountUsdt) || 0));
    const wagerMult = Math.max(0, Number(target.wagerMultiplier) || 0);
    const wagerRequiredUsd = Number((amountUsdt * wagerMult).toFixed(4));
    const hasWager = wagerMult > 0 && wagerRequiredUsd > 0;

    if (hasWager) {
      user.bonusBalanceUsdt = roundCrypto('USDT', (user.bonusBalanceUsdt || 0) + amountUsdt);
      addWalletWagerRequirement(user, 'bonus', wagerRequiredUsd);
    } else {
      user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + amountUsdt);
    }

    target.claims.unshift({
      userId: user.id,
      username: user.username,
      amountUsdt,
      wagerRequiredUsd,
      claimedAt: now,
    });
    target.updatedAt = now;

    const tx = recordTransaction(
      user.id,
      'airdrop',
      'USDT',
      amountUsdt,
      hasWager
        ? `Cash Code ${target.code} -> Bonus Wallet (+$${amountUsdt.toFixed(2)} USDT · ${wagerMult}x wager $${wagerRequiredUsd.toFixed(2)} @ >=1.2x)`
        : `Cash Code ${target.code} -> Main Wallet (+$${amountUsdt.toFixed(2)} USDT · No wager requirement)`,
      {
        walletType: hasWager ? 'bonus' : 'main',
        status: 'approved',
      }
    );

    saveNow();
    await upsertUserDb(user);
    await upsertTransactionDb(tx);
    await upsertCashCodeDb(target);
    notifyUserWalletUpdated(user.id);
    notifyUserTransactionEvent(user.id, {
      id: `notif_${crypto.randomUUID().slice(0, 12)}`,
      txId: tx.id,
      type: 'tip',
      status: 'approved',
      amount: amountUsdt,
      message: hasWager
        ? `Cash Code ${target.code} claimed! +$${amountUsdt.toFixed(2)} USDT credited to Bonus Wallet (${wagerMult}x wager).`
        : `Cash Code ${target.code} claimed! +$${amountUsdt.toFixed(2)} USDT credited to Main Wallet (0x wager).`,
      createdAt: now,
    });

    res.json({
      ok: true,
      claimed: {
        code: target.code,
        amountUsdt,
        wagerMultiplier: wagerMult,
        wagerRequiredUsd,
        walletType: hasWager ? 'bonus' : 'main',
      },
      user: sanitizeUserForClient(user),
    });
  });

  router.post('/chat/send', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const isVerifiedAdmin =
      user.isAdmin && user.email.toLowerCase() === ADMIN_EMAIL && user.authMethod === 'google';

    if (!getSiteSettings().chatEnabled && !isVerifiedAdmin) {
      res.status(403).json({ error: 'Public chat is temporarily muted by Admin.' });
      return;
    }

    if (user.suspended && !isVerifiedAdmin) {
      res.status(403).json({ error: 'Suspended accounts cannot post in chat.' });
      return;
    }
    const balanceUsd = getUsdValue(user.balances);
    const rainBalance = user.rainBalanceUsdt || 0;
    const bonusBalance = user.bonusBalanceUsdt || 0;
    if (
      !isVerifiedAdmin &&
      !user.hasDeposited &&
      balanceUsd <= 0 &&
      rainBalance <= 0 &&
      bonusBalance <= 0
    ) {
      res.status(403).json({
        error: 'Deposit or hold a funded Main, Rain, or Bonus wallet balance to unlock live chat messaging.',
      });
      return;
    }
    const { text } = req.body as { text?: string };
    const clean = (text || '').trim();
    if (!clean || clean.length > 280) {
      res.status(400).json({ error: 'Message must be 1–280 characters.' });
      return;
    }

    const msg = {
      id: `msg-${crypto.randomUUID()}`,
      userId: user.id,
      username: isVerifiedAdmin ? 'ADMIN' : user.username,
      avatarUrl: user.avatarUrl,
      isAdmin: isVerifiedAdmin,
      type: 'user' as const,
      text: clean,
      createdAt: Date.now(),
    };
    broadcastChatMessage(msg);

    // Check if the message solves any live trivia round
    let triviaWon: { amountUsdt: number; walletType: 'main' | 'bonus' } | null = null;
    if (!isVerifiedAdmin && Array.isArray(store.triviaDrops)) {
      const nowTs = Date.now();
      for (const t of store.triviaDrops) {
        if (t.status === 'LIVE' && nowTs < t.endsAt && !t.winners.some((w) => w.userId === user.id)) {
          try {
            const triviaRes = submitTriviaAnswerForUser(user, t.id, clean);
            if (triviaRes.correct && triviaRes.amountUsdt && triviaRes.walletType) {
              triviaWon = { amountUsdt: triviaRes.amountUsdt, walletType: triviaRes.walletType };
              break;
            }
          } catch {
            // Ignore closed/full trivia errors during regular chat messages
          }
        }
      }
    }

    res.json({
      message: msg,
      triviaWon,
      user: triviaWon ? sanitizeUserForClient(user) : undefined,
    });
  });

  router.post('/chat/coindrops/:dropId/join', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const result = joinCoinDropForUser(user, req.params.dropId);
      res.json({
        ...result,
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to join coin drop.',
      });
    }
  });

  router.post('/chat/trivia/:triviaId/answer', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { answer } = req.body as { answer?: string };
      const result = submitTriviaAnswerForUser(user, req.params.triviaId, answer || '');
      res.json({
        ...result,
        user: sanitizeUserForClient(user),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to submit trivia answer.',
      });
    }
  });

  // =======================
  // PRIVATE SUPPORT CHAT (1-ON-1 USER <-> SUPPORT/ADMIN)
  // =======================
  router.get('/support/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const messages = (store.supportMessages || [])
      .filter((m) => m.userId === user.id)
      .sort((a, b) => a.createdAt - b.createdAt);
    const unreadCount = messages.filter((m) => m.senderRole === 'admin' && !m.readByUser).length;
    res.json({ messages, unreadCount });
  });

  router.post('/support/send', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const { text } = req.body as { text?: string };
    const clean = (text || '').trim();
    if (!clean || clean.length > 500) {
      res.status(400).json({ error: 'Support message must be 1–500 characters.' });
      return;
    }
    const msg: SupportMessage = {
      id: `sup_${crypto.randomUUID().slice(0, 12)}`,
      userId: user.id,
      username: user.username,
      avatarUrl: user.avatarUrl,
      senderRole: 'user',
      senderName: user.username,
      text: clean,
      readByAdmin: false,
      readByUser: true,
      createdAt: Date.now(),
    };
    store.supportMessages.push(msg);
    if (store.supportMessages.length > 1500) {
      store.supportMessages.splice(0, store.supportMessages.length - 1500);
    }
    saveNow();
    await upsertSupportMessageDb(msg);
    sendSupportMessageWs(user.id, msg);
    res.json({ message: msg });
  });

  router.post('/support/read', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    let updated = false;
    for (const m of store.supportMessages || []) {
      if (m.userId === user.id && !m.readByUser) {
        m.readByUser = true;
        updated = true;
      }
    }
    if (updated) {
      saveNow();
      await markSupportReadByUserDb(user.id);
    }
    res.json({ ok: true });
  });

  // =======================
  // ADMIN OPERATIONS CONSOLE (syeedly@gmail.com Google Sign-In ONLY)
  // =======================
  router.get('/admin/overview', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const usersList = Object.values(store.users).map((u) => {
      const totalBalanceUsd = getUsdValue(u.balances);
      const rainBalanceUsdt = Math.max(0, roundCrypto('USDT', u.rainBalanceUsdt || 0));
      const bonusBalanceUsdt = Math.max(0, roundCrypto('USDT', u.bonusBalanceUsdt || 0));
      const userTxs = store.transactions.filter((t) => t.userId === u.id);
      const totalWithdrawnUsd = userTxs
        .filter((t) => t.type === 'withdrawal' && t.status === 'approved')
        .reduce((sum, t) => sum + Math.abs(t.usdValue || t.amount || 0), 0);
      const pendingTxCount = userTxs.filter((t) => t.status === 'pending').length;
      const userBets = store.bets.filter((b) => b.userId === u.id);
      return {
        id: u.id,
        username: u.username,
        avatarUrl: u.avatarUrl,
        email: u.email,
        authMethod: u.authMethod,
        firebaseUid: u.firebaseUid,
        isAdmin: u.isAdmin,
        suspended: u.suspended,
        suspensionReason: u.suspensionReason,
        balances: u.balances,
        rainBalanceUsdt,
        bonusBalanceUsdt,
        depositAddresses: u.depositAddresses,
        totalBalanceUsd,
        totalDepositedUsd: u.totalDepositedUsd,
        totalWithdrawnUsd: Number(totalWithdrawnUsd.toFixed(4)),
        pendingTxCount,
        totalTxCount: userTxs.length,
        totalBetsCount: userBets.length,
        hasDeposited: u.hasDeposited,
        rainWagerRemainingUsd: Number((u.rainWagerRemainingUsd || 0).toFixed(4)),
        rainWagerTargetUsd: Number((u.rainWagerTargetUsd || 0).toFixed(4)),
        bonusWagerRemainingUsd: Number((u.bonusWagerRemainingUsd || 0).toFixed(4)),
        bonusWagerTargetUsd: Number((u.bonusWagerTargetUsd || 0).toFixed(4)),
        wagerRemainingUsd: Number((u.rainWagerRemainingUsd || 0).toFixed(4)),
        wagerCompletedUsd: Number((u.wagerCompletedUsd || 0).toFixed(4)),
        rainBypassRequirements: Boolean(u.rainBypassRequirements),
        wagerMilestones: Array.isArray(u.wagerMilestones) ? u.wagerMilestones.slice(0, 40) : [],
        clientSeed: u.fairness?.clientSeed || '',
        rainEligible:
          !u.suspended &&
          (Boolean(u.rainBypassRequirements) || totalBalanceUsd >= store.rainConfig.minBalanceUsd),
        kycStatus: u.kyc.status,
        kyc: {
          status: u.kyc.status,
          fullName: u.kyc.fullName,
          country: u.kyc.country,
          documentType: u.kyc.documentType,
          documentNumberMasked: u.kyc.documentNumberMasked,
          submittedAt: u.kyc.submittedAt,
          verifiedAt: u.kyc.verifiedAt,
          rejectionReason: u.kyc.rejectionReason,
        },
        twoFactorEnabled: u.twoFactor.enabled,
        emailPromosEnabled: u.emailPromosEnabled !== false,
        createdAt: u.createdAt,
        lastActiveAt: u.lastActiveAt,
      };
    });

    const totalDepositsUsd = usersList.reduce((sum, u) => sum + u.totalDepositedUsd, 0);
    const activeRainEligibleCount = usersList.filter((u) => u.rainEligible).length;
    const kycVerifiedCount = usersList.filter((u) => u.kycStatus === 'verified').length;
    const twoFactorCount = usersList.filter((u) => u.twoFactorEnabled).length;

    const allDepWd = store.transactions.filter(
      (t) => t.type === 'deposit' || t.type === 'withdrawal'
    );
    const pendingDepWd = allDepWd.filter((t) => t.status === 'pending');
    const reviewedDepWd = allDepWd.filter((t) => t.status !== 'pending').slice(0, 150);
    const walletRequests = [...pendingDepWd, ...reviewedDepWd].map((t) => {
      const owner = store.users[t.userId];
      return {
        ...t,
        status: t.status || 'approved',
        username: owner?.username || 'Unknown',
        email: owner?.email || '',
      };
    });

    const allTransactions = store.transactions.slice(0, 250).map((t) => {
      const owner = store.users[t.userId];
      return {
        ...t,
        status: t.status || 'approved',
        username: owner?.username || 'Unknown',
        email: owner?.email || '',
      };
    });

    const supportUnreadCount = (store.supportMessages || []).filter(
      (m) => m.senderRole === 'user' && !m.readByAdmin
    ).length;

    res.json({
      metrics: {
        totalUsers: usersList.length,
        totalDepositsUsd,
        activeRainEligibleCount,
        kycVerifiedCount,
        twoFactorCount,
        pendingRequestsCount: pendingDepWd.length,
        supportUnreadCount,
      },
      users: usersList.sort((a, b) => b.createdAt - a.createdAt),
      walletRequests,
      allTransactions,
      bots: Object.values(store.bots || {})
        .map((b) => ({
          ...b,
          avatarUrl: b.avatarUrl || pickRandomBotAvatar(),
        }))
        .sort((a, b) => b.createdAt - a.createdAt),
      rainConfig: store.rainConfig,
      siteSettings: getSiteSettings(),
      promoBanners: store.promoBanners,
      depositCurrencies: store.depositCurrencies,
      cashCodes: store.cashCodes || [],
      coinDrops: (store.coinDrops || []).slice(0, 20),
      triviaDrops: (store.triviaDrops || []).slice(0, 20),
      wagerRaces: getWagerRaceSummaries(),
      currentRainRound: store.currentRainRound,
      nextRainAt: store.nextRainAt,
      currentWagerRainRound: store.currentWagerRainRound,
      nextWagerRainAt: store.nextWagerRainAt,
      wagerRainHistory: (store.wagerRainHistory || []).slice(0, 10),
      pinnedChatMessageId: store.pinnedChatMessageId || null,
      adminLogs: store.adminLogs.slice(0, 60),
    });
  });

  router.post('/admin/users/:userId/balance', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { userId } = req.params;
    const target = store.users[userId];
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const { walletType, mode, amount, requiredWagerUsd, reason } = req.body as {
      walletType?: WalletType;
      mode?: 'credit' | 'debit';
      amount?: number;
      requiredWagerUsd?: number;
      reason?: string;
    };

    const targetWallet: WalletType =
      walletType === 'bonus' ? 'bonus' : walletType === 'rain' ? 'rain' : 'main';
    const walletLabelName =
      targetWallet === 'bonus'
        ? 'Bonus Wallet'
        : targetWallet === 'rain'
          ? 'Rain Wallet'
          : 'Main Wallet';
    const currency: Currency = 'USDT';

    if (mode !== 'credit' && mode !== 'debit') {
      res.status(400).json({ error: 'Mode must be credit or debit.' });
      return;
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Amount must be positive.' });
      return;
    }
    const cleanWagerUsd =
      mode === 'credit' &&
      (targetWallet === 'bonus' || targetWallet === 'rain') &&
      typeof requiredWagerUsd === 'number' &&
      Number.isFinite(requiredWagerUsd)
        ? Math.max(0, Number(requiredWagerUsd))
        : 0;
    if (cleanWagerUsd > 10_000_000) {
      res.status(400).json({ error: 'Required wager amount is too large.' });
      return;
    }
    const cleanReason = (reason || '').trim();
    if (cleanReason.length < 3) {
      res.status(400).json({ error: 'An audit reason is required.' });
      return;
    }

    let createdTx: TransactionRecord;
    const cleanAmt = roundCrypto(currency, amount);
    if (mode === 'debit') {
      const currentBal =
        targetWallet === 'bonus'
          ? target.bonusBalanceUsdt || 0
          : targetWallet === 'rain'
            ? target.rainBalanceUsdt || 0
            : target.balances.USDT || 0;
      if (currentBal + 1e-12 < cleanAmt) {
        res.status(400).json({
          error: `User has insufficient ${walletLabelName} balance to debit.`,
        });
        return;
      }
      if (targetWallet === 'bonus') {
        target.bonusBalanceUsdt = roundCrypto(currency, currentBal - cleanAmt);
        if (target.bonusBalanceUsdt < 0.01) {
          target.bonusWagerRemainingUsd = 0;
          target.bonusWagerTargetUsd = 0;
        }
      } else if (targetWallet === 'rain') {
        target.rainBalanceUsdt = roundCrypto(currency, currentBal - cleanAmt);
        if (target.rainBalanceUsdt < 0.01) {
          target.rainWagerRemainingUsd = 0;
          target.rainWagerTargetUsd = 0;
        }
      } else {
        target.balances.USDT = roundCrypto(currency, currentBal - cleanAmt);
      }
      createdTx = recordTransaction(
        target.id,
        'admin_adjustment',
        currency,
        -cleanAmt,
        `Admin ${walletLabelName} debit: ${cleanReason}`,
        { walletType: targetWallet }
      );
    } else {
      if (targetWallet === 'bonus') {
        target.bonusBalanceUsdt = roundCrypto(currency, (target.bonusBalanceUsdt || 0) + cleanAmt);
        if (cleanWagerUsd > 0) {
          addWalletWagerRequirement(target, 'bonus', cleanWagerUsd);
        }
      } else if (targetWallet === 'rain') {
        target.rainBalanceUsdt = roundCrypto(currency, (target.rainBalanceUsdt || 0) + cleanAmt);
        if (cleanWagerUsd > 0) {
          addWalletWagerRequirement(target, 'rain', cleanWagerUsd);
        }
      } else {
        target.balances.USDT = roundCrypto(currency, (target.balances.USDT || 0) + cleanAmt);
      }
      createdTx = recordTransaction(
        target.id,
        'admin_adjustment',
        currency,
        cleanAmt,
        `Admin ${walletLabelName} credit: ${cleanReason}${cleanWagerUsd > 0 ? ` (${walletLabelName} wager: $${cleanWagerUsd.toFixed(2)} @ ≥1.2x)` : ''}`,
        { walletType: targetWallet }
      );
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: `${mode.toUpperCase()} ${cleanAmt} USDT (${targetWallet.toUpperCase()})${cleanWagerUsd > 0 ? ` (+$${cleanWagerUsd.toFixed(2)} WAGER)` : ''}`,
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanReason,
    });
    saveNow();
    await upsertUserDb(target);
    await upsertTransactionDb(createdTx);
    notifyUserWalletUpdated(target.id);

    res.json({ ok: true });
  });

  router.post('/admin/users/:userId/kyc', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { userId } = req.params;
    const target = store.users[userId];
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { status, reason } = req.body as { status?: KycStatus; reason?: string };
    if (!status || !['unverified', 'verified', 'rejected'].includes(status)) {
      res.status(400).json({ error: 'Invalid KYC status.' });
      return;
    }
    const cleanReason = (reason || 'Admin override').trim();

    target.kyc.status = status;
    if (status === 'verified') {
      target.kyc.verifiedAt = Date.now();
      target.kyc.rejectionReason = undefined;
    } else if (status === 'rejected') {
      target.kyc.rejectionReason = cleanReason;
    } else {
      target.kyc.rejectionReason = undefined;
      target.kyc.verifiedAt = undefined;
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: `KYC -> ${status.toUpperCase()}`,
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanReason,
    });
    saveNow();
    await upsertUserDb(target);

    res.json({ ok: true });
  });

  router.post('/admin/users/:userId/suspend', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { userId } = req.params;
    const target = store.users[userId];
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.email.toLowerCase() === ADMIN_EMAIL) {
      res.status(400).json({ error: 'Cannot suspend the primary admin account.' });
      return;
    }
    const { suspended, reason } = req.body as { suspended?: boolean; reason?: string };
    const cleanReason = (reason || (suspended ? 'Suspended by admin' : 'Restored by admin')).trim();
    target.suspended = Boolean(suspended);
    target.suspensionReason = suspended ? cleanReason : undefined;

    await appendAdminLog({
      adminEmail: admin.email,
      action: suspended ? 'SUSPEND_USER' : 'RESTORE_USER',
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanReason,
    });
    saveNow();
    await upsertUserDb(target);

    res.json({ ok: true });
  });

  router.post(
    '/admin/users/:userId/deposit-addresses',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const { userId } = req.params;
      const target = store.users[userId];
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const { erc20Address, bep20Address } = req.body as {
        erc20Address?: string;
        bep20Address?: string;
      };

      const nextErc20 = (erc20Address ?? target.depositAddresses.ERC20).trim();
      const nextBep20 = (bep20Address ?? target.depositAddresses.BEP20).trim();

      if (
        nextErc20.length < 10 ||
        nextErc20.length > 140 ||
        nextBep20.length < 10 ||
        nextBep20.length > 140
      ) {
        res.status(400).json({
          error: 'Each USDT deposit address (ERC20, BEP20) must be between 10 and 140 characters.',
        });
        return;
      }

      target.depositAddresses = {
        ERC20: nextErc20,
        BEP20: nextBep20,
      };

      await appendAdminLog({
        adminEmail: admin.email,
        action: 'SET_DEPOSIT_ADDRESSES',
        targetUserId: target.id,
        targetUsername: target.username,
        reason: `ERC20 ${nextErc20.slice(0, 10)}... · BEP20 ${nextBep20.slice(0, 10)}...`,
      });
      saveNow();
      await upsertUserDb(target);
      notifyUserWalletUpdated(target.id);

      res.json({ depositAddresses: target.depositAddresses });
    }
  );

  // Admin: Allow user to join rains without any requirements
  router.post(
    '/admin/users/:userId/rain-bypass',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const { userId } = req.params;
      const target = store.users[userId];
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const { enabled, bypass } = (req.body || {}) as { enabled?: boolean; bypass?: boolean };
      target.rainBypassRequirements = Boolean(enabled ?? bypass);

      await appendAdminLog({
        adminEmail: admin.email,
        action: target.rainBypassRequirements ? 'ENABLE_RAIN_BYPASS' : 'DISABLE_RAIN_BYPASS',
        targetUserId: target.id,
        targetUsername: target.username,
        reason: target.rainBypassRequirements
          ? 'Allowed to join Balance Rain, Wager Rain, and Coin Drops without requirements'
          : 'Restored standard rain eligibility requirements',
      });
      saveNow();
      await upsertUserDb(target);
      notifyUserWalletUpdated(target.id);

      res.json({ ok: true, rainBypassRequirements: target.rainBypassRequirements });
    }
  );

  // Admin: Adjust user wager (add or remove qualified total wager, bonus wager requirement, or rain wager requirement)
  const handleAdminAdjustUserWager = async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { userId } = req.params;
    const target = store.users[userId];
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const { amountUsd, odd, reason, mode, wagerTarget } = (req.body || {}) as {
      amountUsd?: number;
      odd?: number;
      reason?: string;
      mode?: 'add' | 'remove';
      wagerTarget?: 'total' | 'bonus' | 'rain';
    };

    const actionMode: 'add' | 'remove' = mode === 'remove' ? 'remove' : 'add';
    const targetScope: 'total' | 'bonus' | 'rain' =
      wagerTarget === 'bonus' ? 'bonus' : wagerTarget === 'rain' ? 'rain' : 'total';

    const parsedAmt = Number(amountUsd);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || parsedAmt > 10_000_000) {
      res.status(400).json({ error: 'Wager amount must be between $0.01 and $10,000,000 USD.' });
      return;
    }
    const cleanAmt = Number(parsedAmt.toFixed(4));
    const cleanOdd =
      typeof odd === 'number' && Number.isFinite(odd) && odd >= 1.01 && odd <= 1000
        ? Number(odd.toFixed(2))
        : 1.5;
    const cleanReason = (
      reason ||
      (actionMode === 'remove' ? 'Admin wager deduction' : 'Admin wager credit')
    )
      .trim()
      .slice(0, 140);
    const now = Date.now();
    const updatedRaces: WagerRaceRecord[] = [];
    let adjustedAmountUsd = cleanAmt;

    if (targetScope === 'bonus') {
      if (actionMode === 'add') {
        addWalletWagerRequirement(target, 'bonus', cleanAmt);
      } else {
        const before = Math.max(0, Number(target.bonusWagerRemainingUsd || 0));
        adjustedAmountUsd = Number(Math.min(before, cleanAmt).toFixed(4));
        const nextRem = Math.max(0, Number((before - cleanAmt).toFixed(4)));
        target.bonusWagerRemainingUsd = nextRem < 0.0001 ? 0 : nextRem;
        if (target.bonusWagerRemainingUsd === 0) {
          target.bonusWagerTargetUsd = 0;
        }
      }
    } else if (targetScope === 'rain') {
      if (actionMode === 'add') {
        addWalletWagerRequirement(target, 'rain', cleanAmt);
      } else {
        const before = Math.max(0, Number(target.rainWagerRemainingUsd || 0));
        adjustedAmountUsd = Number(Math.min(before, cleanAmt).toFixed(4));
        const nextRem = Math.max(0, Number((before - cleanAmt).toFixed(4)));
        target.rainWagerRemainingUsd = nextRem < 0.0001 ? 0 : nextRem;
        if (target.rainWagerRemainingUsd === 0) {
          target.rainWagerTargetUsd = 0;
        }
      }
    } else {
      // Qualified total wager (wagerCompletedUsd, wagerLedger, active milestones, live wager races)
      if (actionMode === 'add') {
        target.wagerCompletedUsd = Number(((target.wagerCompletedUsd || 0) + cleanAmt).toFixed(4));
        if (!Array.isArray(target.wagerLedger)) target.wagerLedger = [];
        target.wagerLedger.push({ amountUsd: cleanAmt, odd: cleanOdd, at: now });
        if (target.wagerLedger.length > 600) {
          target.wagerLedger = target.wagerLedger.slice(-600);
        }
        applyWagerProgression(target, cleanAmt, cleanOdd, now);
      } else {
        const beforeTotal = Math.max(0, Number(target.wagerCompletedUsd || 0));
        adjustedAmountUsd = Number(Math.min(beforeTotal, cleanAmt).toFixed(4));
        const nextTotal = Math.max(0, Number((beforeTotal - cleanAmt).toFixed(4)));
        target.wagerCompletedUsd = nextTotal < 0.0001 ? 0 : nextTotal;

        // Deduct from recent wagerLedger entries backwards so Wager Rain eligibility reflects removal
        if (Array.isArray(target.wagerLedger) && target.wagerLedger.length > 0) {
          let toTrim = cleanAmt;
          for (let i = target.wagerLedger.length - 1; i >= 0 && toTrim > 1e-6; i--) {
            const entry = target.wagerLedger[i];
            if (!entry || entry.amountUsd <= 0) continue;
            if (entry.amountUsd <= toTrim + 1e-6) {
              toTrim -= entry.amountUsd;
              entry.amountUsd = 0;
            } else {
              entry.amountUsd = Number((entry.amountUsd - toTrim).toFixed(4));
              toTrim = 0;
            }
          }
          target.wagerLedger = target.wagerLedger.filter((e) => e && e.amountUsd > 0.0001);
        }

        // Deduct from any active personal wager milestones
        if (Array.isArray(target.wagerMilestones)) {
          for (const ms of target.wagerMilestones) {
            if (!ms || ms.status !== 'ACTIVE') continue;
            ms.progressWagerUsd = Math.max(
              0,
              Number(((ms.progressWagerUsd || 0) - cleanAmt).toFixed(4))
            );
          }
        }

        // Deduct from any LIVE Wager Races
        if (Array.isArray(store.wagerRaces)) {
          for (const race of store.wagerRaces) {
            if (!race || race.status !== 'LIVE' || !race.entries?.[target.id]) continue;
            const prevEntry = race.entries[target.id];
            const nextRaceWager = Math.max(
              0,
              Number(((prevEntry.wagerUsd || 0) - cleanAmt).toFixed(4))
            );
            if (nextRaceWager <= 0.0001) {
              delete race.entries[target.id];
            } else {
              prevEntry.wagerUsd = nextRaceWager;
              prevEntry.updatedAt = now;
            }
            updatedRaces.push(race);
          }
        }
      }
    }

    const scopeLabel =
      targetScope === 'bonus' ? 'BONUS_REQ' : targetScope === 'rain' ? 'RAIN_REQ' : 'TOTAL_WAGER';
    await appendAdminLog({
      adminEmail: admin.email,
      action: `${actionMode === 'remove' ? 'REMOVE' : 'ADD'}_${scopeLabel}_$${cleanAmt.toFixed(2)}`,
      targetUserId: target.id,
      targetUsername: target.username,
      reason:
        targetScope === 'total' && actionMode === 'add'
          ? `${cleanReason} (@ ${cleanOdd.toFixed(2)}x odd)`
          : cleanReason,
    });
    saveNow();
    await upsertUserDb(target);
    for (const race of updatedRaces) {
      await upsertWagerRaceDb(race);
    }
    if (updatedRaces.length > 0) {
      broadcastWagerRaces();
    }
    notifyUserWalletUpdated(target.id);

    res.json({
      ok: true,
      mode: actionMode,
      wagerTarget: targetScope,
      adjustedAmountUsd,
      creditedWagerUsd: actionMode === 'add' ? adjustedAmountUsd : 0,
      removedWagerUsd: actionMode === 'remove' ? adjustedAmountUsd : 0,
      totalWagerCompletedUsd: Number((target.wagerCompletedUsd || 0).toFixed(4)),
      wagerCompletedUsd: Number((target.wagerCompletedUsd || 0).toFixed(4)),
      rainWagerRemainingUsd: Number((target.rainWagerRemainingUsd || 0).toFixed(4)),
      bonusWagerRemainingUsd: Number((target.bonusWagerRemainingUsd || 0).toFixed(4)),
      wagerMilestones: target.wagerMilestones || [],
    });
  };

  router.post('/admin/users/:userId/wager', requireAdmin, handleAdminAdjustUserWager);
  router.post('/admin/users/:userId/add-wager', requireAdmin, handleAdminAdjustUserWager);

  // Admin: Assign individual Wager Milestone Bonus to a user
  router.post(
    '/admin/users/:userId/milestones',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const { userId } = req.params;
      const target = store.users[userId];
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const {
        title,
        targetWagerUsd,
        minOdd,
        rewardUsdt,
        walletType,
        wagerMultiplier,
      } = (req.body || {}) as {
        title?: string;
        targetWagerUsd?: number;
        minOdd?: number;
        rewardUsdt?: number;
        walletType?: 'main' | 'bonus';
        wagerMultiplier?: number;
      };

      const cleanTitle = (title || '').trim().slice(0, 80) || 'VIP Wager Milestone';
      const parsedTarget = Number(targetWagerUsd);
      const parsedMinOdd = minOdd == null ? 1.2 : Number(minOdd);
      const parsedReward = Number(rewardUsdt);
      const cleanWallet: 'main' | 'bonus' = walletType === 'bonus' ? 'bonus' : 'main';
      const parsedMult =
        cleanWallet === 'bonus'
          ? Math.max(0, Math.min(100, Number(wagerMultiplier ?? 1) || 0))
          : 0;

      if (!Number.isFinite(parsedTarget) || parsedTarget < 1 || parsedTarget > 10_000_000) {
        res.status(400).json({ error: 'Target wager must be between $1 and $10,000,000 USD.' });
        return;
      }
      if (!Number.isFinite(parsedMinOdd) || parsedMinOdd < 1.01 || parsedMinOdd > 100) {
        res.status(400).json({ error: 'Minimum qualifying odd must be between 1.01x and 100x.' });
        return;
      }
      if (!Number.isFinite(parsedReward) || parsedReward < 0.05 || parsedReward > 100_000) {
        res.status(400).json({ error: 'Milestone reward must be between $0.05 and $100,000 USDT.' });
        return;
      }

      if (!Array.isArray(target.wagerMilestones)) target.wagerMilestones = [];
      if (target.wagerMilestones.length >= 40) {
        target.wagerMilestones = target.wagerMilestones.slice(0, 39);
      }

      const milestone: UserWagerMilestone = {
        id: `MS-${crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`,
        title: cleanTitle,
        targetWagerUsd: Number(parsedTarget.toFixed(2)),
        progressWagerUsd: 0,
        minOdd: Number(parsedMinOdd.toFixed(2)),
        rewardUsdt: roundCrypto('USDT', parsedReward),
        walletType: cleanWallet,
        wagerMultiplier: Number(parsedMult.toFixed(2)),
        status: 'ACTIVE',
        createdAt: Date.now(),
        createdBy: admin.email,
      };

      target.wagerMilestones.unshift(milestone);
      await appendAdminLog({
        adminEmail: admin.email,
        action: 'CREATE_WAGER_MILESTONE',
        targetUserId: target.id,
        targetUsername: target.username,
        reason: `${milestone.title}: Wager $${milestone.targetWagerUsd.toFixed(2)} @ ≥${milestone.minOdd}x -> +$${milestone.rewardUsdt.toFixed(2)} USDT (${milestone.walletType})`,
      });
      saveNow();
      await upsertUserDb(target);
      notifyUserWalletUpdated(target.id);

      res.json({ milestone, wagerMilestones: target.wagerMilestones });
    }
  );

  // Admin: Cancel/delete an individual user Wager Milestone
  router.delete(
    '/admin/users/:userId/milestones/:milestoneId',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const { userId, milestoneId } = req.params;
      const target = store.users[userId];
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (!Array.isArray(target.wagerMilestones)) target.wagerMilestones = [];
      const ms = target.wagerMilestones.find((m) => m.id === milestoneId);
      if (!ms) {
        res.status(404).json({ error: 'Milestone not found.' });
        return;
      }
      if (ms.status === 'ACTIVE') {
        ms.status = 'CANCELLED';
      } else {
        target.wagerMilestones = target.wagerMilestones.filter((m) => m.id !== milestoneId);
      }

      await appendAdminLog({
        adminEmail: admin.email,
        action: 'CANCEL_WAGER_MILESTONE',
        targetUserId: target.id,
        targetUsername: target.username,
        reason: ms.title,
      });
      saveNow();
      await upsertUserDb(target);
      notifyUserWalletUpdated(target.id);

      res.json({ ok: true, wagerMilestones: target.wagerMilestones });
    }
  );

  router.post(
    '/admin/deposits/scan-onchain',
    requireAdmin,
    async (_req: AuthedRequest, res: Response) => {
      const summary = await scanAllPendingDepositsOnchain();
      res.json({ ok: true, ...summary });
    }
  );

  router.post(
    '/admin/transactions/:txId/decision',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const { txId } = req.params;
      const tx = store.transactions.find((t) => t.id === txId);
      if (!tx || (tx.type !== 'deposit' && tx.type !== 'withdrawal')) {
        res.status(404).json({ error: 'Deposit or withdrawal transaction not found.' });
        return;
      }
      if (tx.status && tx.status !== 'pending') {
        res.status(400).json({ error: `Transaction has already been ${tx.status}.` });
        return;
      }

      const target = store.users[tx.userId];
      if (!target) {
        res.status(404).json({ error: 'Owner user account not found.' });
        return;
      }

      const { decision, note, txHash } = req.body as {
        decision?: 'approve' | 'reject';
        note?: string;
        txHash?: string;
      };
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ error: 'Decision must be approve or reject.' });
        return;
      }

      const cleanNote = (note || '').trim().slice(0, 140);
      const cleanTxHash = (txHash || '').trim().slice(0, 120);
      const absAmount = Math.abs(tx.amount);
      const netLabel = tx.network ? ` (${tx.network})` : '';

      if (tx.type === 'deposit' && decision === 'approve') {
        const approved = approveDepositTransaction(tx, {
          reviewedBy: admin.email,
          txHash: cleanTxHash || undefined,
          adminNote: cleanNote || undefined,
          isAutoOnchain: false,
        });
        if (!approved) {
          res.status(400).json({
            error: 'This on-chain transaction hash has already been used to approve a deposit.',
          });
          return;
        }
        res.json({ transaction: tx });
        return;
      }

      if (tx.type === 'deposit') {
        tx.status = 'rejected';
        tx.reviewedAt = Date.now();
        tx.reviewedBy = admin.email;
        if (cleanNote) tx.adminNote = cleanNote;
        tx.details = `USDT${netLabel} deposit rejected (${absAmount} USDT)${cleanNote ? `: ${cleanNote}` : ''}`;
      } else {
        if (decision === 'approve') {
          tx.status = 'approved';
          tx.reviewedAt = Date.now();
          tx.reviewedBy = admin.email;
          if (cleanTxHash) tx.txHash = cleanTxHash;
          if (cleanNote) tx.adminNote = cleanNote;
          tx.details = `USDT${netLabel} withdrawal paid (5–20 mins · No KYC): ${absAmount} USDT to ${tx.address ? `${tx.address.slice(0, 10)}...${tx.address.slice(-6)}` : 'address'}${cleanTxHash ? ` · TX ${cleanTxHash.slice(0, 12)}` : ''}`;
        } else {
          target.balances.USDT = roundCrypto('USDT', (target.balances.USDT || 0) + absAmount);
          tx.status = 'rejected';
          tx.reviewedAt = Date.now();
          tx.reviewedBy = admin.email;
          if (cleanNote) tx.adminNote = cleanNote;
          tx.details = `USDT${netLabel} withdrawal rejected & refunded (${absAmount} USDT)${cleanNote ? `: ${cleanNote}` : ''}`;
        }
      }

      await appendAdminLog({
        adminEmail: admin.email,
        action: `${decision.toUpperCase()}_${tx.type.toUpperCase()}`,
        targetUserId: target.id,
        targetUsername: target.username,
        reason: `${absAmount} USDT${netLabel}${cleanNote ? ` — ${cleanNote}` : ''}`,
      });

      saveNow();
      await upsertUserDb(target);
      await upsertTransactionDb(tx);
      notifyUserWalletUpdated(target.id);
      notifyAdminWalletQueueChanged();
      notifyUserTransactionEvent(target.id, {
        id: `ntf_${crypto.randomUUID().slice(0, 10)}`,
        txId: tx.id,
        type: tx.type,
        status: tx.status!,
        amount: absAmount,
        network: tx.network,
        address: tx.address,
        txHash: tx.txHash,
        adminNote: tx.adminNote,
        message:
          tx.type === 'deposit'
            ? `Deposit request (${absAmount.toFixed(2)} USDT) was rejected${cleanNote ? `: ${cleanNote}` : '.'}`
            : decision === 'approve'
            ? `Withdrawal approved! ${absAmount.toFixed(2)} USDT (${tx.network || 'USDT'}) sent${cleanTxHash ? ` (TX ${cleanTxHash.slice(0, 12)}...)` : '.'}`
            : `Withdrawal rejected & refunded: +${absAmount.toFixed(2)} USDT returned to Main Balance${cleanNote ? ` (${cleanNote})` : '.'}`,
        createdAt: Date.now(),
      });

      if (tx.type === 'deposit' && decision === 'reject') {
        void sendDepositRejectedEmail(target, tx);
      } else if (tx.type === 'withdrawal' && decision === 'approve') {
        void sendWithdrawApprovedEmail(target, tx);
      } else if (tx.type === 'withdrawal' && decision === 'reject') {
        void sendWithdrawRejectedEmail(target, tx);
      }

      res.json({ transaction: tx });
    }
  );

  router.post('/admin/config', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const {
      rewardPercent,
      minBalanceUsd,
      maxClaimUsd,
      dropIntervalMinutes,
      claimWindowMinutes,
      autoRainEnabled,
      wagerRainEnabled,
      wagerRainPotUsd,
      wagerRainMinWagerUsd,
      wagerRainMinOdd,
      wagerRainLookbackDays,
      wagerRainIntervalMinutes,
      wagerRainJoinWindowMinutes,
    } = req.body as {
      rewardPercent?: number;
      minBalanceUsd?: number;
      maxClaimUsd?: number;
      dropIntervalMinutes?: number;
      claimWindowMinutes?: number;
      autoRainEnabled?: boolean;
      wagerRainEnabled?: boolean;
      wagerRainPotUsd?: number;
      wagerRainMinWagerUsd?: number;
      wagerRainMinOdd?: number;
      wagerRainLookbackDays?: number;
      wagerRainIntervalMinutes?: number;
      wagerRainJoinWindowMinutes?: number;
    };

    if (typeof rewardPercent === 'number' && rewardPercent > 0 && rewardPercent <= 25) {
      store.rainConfig.rewardPercent = Number(rewardPercent);
    }
    if (typeof minBalanceUsd === 'number' && minBalanceUsd >= 0.01 && minBalanceUsd <= 100000) {
      store.rainConfig.minBalanceUsd = Number(minBalanceUsd);
    }
    if (typeof maxClaimUsd === 'number' && maxClaimUsd >= 0.01 && maxClaimUsd <= 10000) {
      store.rainConfig.maxClaimUsd = Number(maxClaimUsd);
    }
    if (typeof dropIntervalMinutes === 'number' && dropIntervalMinutes >= 1 && dropIntervalMinutes <= 1440) {
      store.rainConfig.dropIntervalMinutes = Math.round(dropIntervalMinutes);
    }
    if (typeof claimWindowMinutes === 'number' && claimWindowMinutes >= 1 && claimWindowMinutes <= 120) {
      store.rainConfig.claimWindowMinutes = Math.min(
        Math.round(claimWindowMinutes),
        store.rainConfig.dropIntervalMinutes
      );
    }
    store.rainConfig.payoutCurrency = 'USDT';
    store.rainConfig.rates = { USDT: 1 };
    if (typeof autoRainEnabled === 'boolean') {
      store.rainConfig.autoRainEnabled = autoRainEnabled;
    }

    // Wager-based rain configuration
    if (typeof wagerRainEnabled === 'boolean') {
      store.rainConfig.wagerRainEnabled = wagerRainEnabled;
    }
    if (typeof wagerRainPotUsd === 'number' && Number.isFinite(wagerRainPotUsd) && wagerRainPotUsd >= 0.01 && wagerRainPotUsd <= 100000) {
      store.rainConfig.wagerRainPotUsd = Number(wagerRainPotUsd.toFixed(2));
    }
    if (typeof wagerRainMinWagerUsd === 'number' && Number.isFinite(wagerRainMinWagerUsd) && wagerRainMinWagerUsd >= 0 && wagerRainMinWagerUsd <= 10000000) {
      store.rainConfig.wagerRainMinWagerUsd = Number(wagerRainMinWagerUsd.toFixed(2));
    }
    if (typeof wagerRainMinOdd === 'number' && Number.isFinite(wagerRainMinOdd) && wagerRainMinOdd >= 1.01 && wagerRainMinOdd <= 100) {
      store.rainConfig.wagerRainMinOdd = Number(wagerRainMinOdd.toFixed(2));
    }
    if (typeof wagerRainLookbackDays === 'number' && Number.isFinite(wagerRainLookbackDays) && wagerRainLookbackDays >= 1 && wagerRainLookbackDays <= 90) {
      store.rainConfig.wagerRainLookbackDays = Math.round(wagerRainLookbackDays);
    }
    if (typeof wagerRainIntervalMinutes === 'number' && Number.isFinite(wagerRainIntervalMinutes) && wagerRainIntervalMinutes >= 1 && wagerRainIntervalMinutes <= 1440) {
      store.rainConfig.wagerRainIntervalMinutes = Math.round(wagerRainIntervalMinutes);
    }
    if (typeof wagerRainJoinWindowMinutes === 'number' && Number.isFinite(wagerRainJoinWindowMinutes) && wagerRainJoinWindowMinutes >= 1 && wagerRainJoinWindowMinutes <= 120) {
      store.rainConfig.wagerRainJoinWindowMinutes = Math.min(
        Math.round(wagerRainJoinWindowMinutes),
        store.rainConfig.wagerRainIntervalMinutes
      );
    }
    const bodyEdges = (req.body as { gameHouseEdges?: GameHouseEdges }).gameHouseEdges;
    if (bodyEdges && typeof bodyEdges === 'object') {
      store.rainConfig.gameHouseEdges = sanitizeGameHouseEdges(
        bodyEdges,
        store.rainConfig.gameHouseEdges
      );
    }

    // Apply updated cycle & join-window timing immediately to active Balance & Wager rounds
    const now = Date.now();
    if (store.currentRainRound && store.currentRainRound.status === 'LIVE') {
      const round = store.currentRainRound;
      const clampedJoinWin = Math.min(
        store.rainConfig.claimWindowMinutes,
        store.rainConfig.dropIntervalMinutes
      );
      round.joinWindowMinutes = clampedJoinWin;
      const targetEndsAt = round.startedAt + store.rainConfig.dropIntervalMinutes * 60_000;
      round.endsAt =
        targetEndsAt > now + 15_000
          ? targetEndsAt
          : now + clampedJoinWin * 60_000;
      round.rewardPercent = store.rainConfig.rewardPercent;
      round.minBalanceUsd = store.rainConfig.minBalanceUsd;
      round.maxClaimUsd = store.rainConfig.maxClaimUsd ?? 1;
      store.nextRainAt = round.endsAt;
      await upsertRainRoundDb(round);
    }

    if (store.currentWagerRainRound && store.currentWagerRainRound.status === 'LIVE') {
      const wRound = store.currentWagerRainRound;
      const clampedWagerJoin = Math.min(
        store.rainConfig.wagerRainJoinWindowMinutes,
        store.rainConfig.wagerRainIntervalMinutes
      );
      wRound.joinWindowMinutes = clampedWagerJoin;
      const targetWagerEnds = wRound.startedAt + store.rainConfig.wagerRainIntervalMinutes * 60_000;
      wRound.endsAt =
        targetWagerEnds > now + 15_000
          ? targetWagerEnds
          : now + clampedWagerJoin * 60_000;
      wRound.wagerPotUsd = store.rainConfig.wagerRainPotUsd;
      wRound.maxClaimUsd = store.rainConfig.wagerRainPotUsd;
      wRound.minWagerUsd = store.rainConfig.wagerRainMinWagerUsd;
      wRound.minOdd = store.rainConfig.wagerRainMinOdd;
      wRound.lookbackDays = store.rainConfig.wagerRainLookbackDays;
      store.nextWagerRainAt = wRound.endsAt;
      await upsertRainRoundDb(wRound);
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'UPDATE_RAIN_CONFIG',
      reason: `Balance: ${store.rainConfig.rewardPercent}% / ${store.rainConfig.dropIntervalMinutes}m | Wager: $${store.rainConfig.wagerRainPotUsd} pot / $${store.rainConfig.wagerRainMinWagerUsd} @ ${store.rainConfig.wagerRainMinOdd}x (${store.rainConfig.wagerRainLookbackDays}d) / ${store.rainConfig.wagerRainIntervalMinutes}m`,
    });

    saveNow();
    await persistPlatformStateNow();
    broadcastRainState();
    res.json({ rainConfig: store.rainConfig });
  });

  // Global Site Settings & CMS (persisted in PostgreSQL platform_state)
  router.post('/admin/site-settings', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const resetDefaults = Boolean((req.body as { resetDefaults?: boolean })?.resetDefaults);
    const nextSettings = resetDefaults
      ? { ...DEFAULT_SITE_SETTINGS }
      : sanitizeSiteSettings(req.body, store.rainConfig.siteSettings);

    store.rainConfig.siteSettings = nextSettings;

    await appendAdminLog({
      adminEmail: admin.email,
      action: resetDefaults ? 'RESET_SITE_SETTINGS' : 'UPDATE_SITE_SETTINGS',
      reason: resetDefaults
        ? 'Reset site CMS & control flags to defaults'
        : `Site "${nextSettings.siteName}" · Maint=${nextSettings.maintenanceMode} · Reg=${nextSettings.registrationsOpen} · Dep=${nextSettings.depositsEnabled} · Wd=${nextSettings.withdrawalsEnabled}`,
    });

    saveNow();
    markAdminSyncNeeded();
    await persistPlatformStateNow();
    broadcastRainState();
    res.json({ siteSettings: nextSettings, rainConfig: store.rainConfig });
  });

  // Per-Game House Edge Control (0.1% - 25% per game)
  router.post('/admin/game-edges', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { gameHouseEdges, resetDefaults } = req.body as {
      gameHouseEdges?: GameHouseEdges;
      resetDefaults?: boolean;
    };

    const nextEdges = resetDefaults
      ? { ...DEFAULT_GAME_HOUSE_EDGES }
      : sanitizeGameHouseEdges(gameHouseEdges, store.rainConfig.gameHouseEdges);

    store.rainConfig.gameHouseEdges = nextEdges;

    const summary = Object.entries(nextEdges)
      .map(([g, e]) => `${g}:${e}%`)
      .join(', ');

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'UPDATE_GAME_HOUSE_EDGE',
      reason: resetDefaults ? 'Reset all game house edges to defaults' : `Updated house edges (${summary})`,
    });

    saveNow();
    markAdminSyncNeeded();
    await persistPlatformStateNow();
    broadcastRainState();
    res.json({ rainConfig: store.rainConfig, gameHouseEdges: nextEdges });
  });

  // Multi-Banner CRUD
  router.post('/admin/promo-banners', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { enabled, badge, title, subtitle, ctaText, ctaTarget, accentColor, notifyUsersByEmail } =
      req.body as {
        enabled?: boolean;
        badge?: string;
        title?: string;
        subtitle?: string;
        ctaText?: string;
        ctaTarget?: 'wallet' | 'rain' | 'games';
        accentColor?: 'emerald' | 'amber' | 'aurora';
        notifyUsersByEmail?: boolean;
      };

    const cleanTitle = (title || '').trim().slice(0, 120);
    const cleanSubtitle = (subtitle || '').trim().slice(0, 220);
    const cleanBadge = (badge || '').trim().slice(0, 32) || 'DEPOSIT BONUS';
    const cleanCta = (ctaText || '').trim().slice(0, 40) || 'Deposit Now';

    if (!cleanTitle) {
      res.status(400).json({ error: 'Promotional banner title is required.' });
      return;
    }
    if (store.promoBanners.length >= 12) {
      res.status(400).json({ error: 'Maximum of 12 promotional banners allowed. Delete one first.' });
      return;
    }

    const now = Date.now();
    const banner: PromoBannerConfig = {
      id: `bnr_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      enabled: enabled !== false,
      badge: cleanBadge,
      title: cleanTitle,
      subtitle: cleanSubtitle,
      ctaText: cleanCta,
      ctaTarget: ctaTarget && ['wallet', 'rain', 'games'].includes(ctaTarget) ? ctaTarget : 'wallet',
      accentColor:
        accentColor === 'amber'
          ? 'amber'
          : accentColor === 'aurora'
            ? 'aurora'
            : 'emerald',
      createdAt: now,
      updatedAt: now,
    };

    store.promoBanners.unshift(banner);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'CREATE_PROMO_BANNER',
      reason: cleanTitle,
    });

    saveNow();
    await upsertPromoBannerDb(banner);
    broadcastPromoBanners();

    const settings = getSiteSettings();
    if (banner.enabled) {
      if (notifyUsersByEmail === true) {
        const siteName = (settings.siteName || 'HourDrop').trim() || 'HourDrop';
        void sendPromotionEmailBroadcast({
          badge: banner.badge || 'PROMOTION',
          subject: `${siteName} Promo: ${banner.title}`,
          headline: banner.title,
          message: banner.subtitle || `New promotion now live on ${siteName}: ${banner.title}!`,
          ctaLabel: banner.ctaText || 'Claim Now',
          audience: 'all',
        });
      } else if (notifyUsersByEmail !== false && settings.emailAutoPromoOnBanner !== false) {
        void sendBannerPromoEmail(banner);
      }
    }

    res.json({ banner, promoBanners: store.promoBanners });
  });

  router.patch('/admin/promo-banners/:bannerId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { bannerId } = req.params;
    const banner = store.promoBanners.find((b) => b.id === bannerId);
    if (!banner) {
      res.status(404).json({ error: 'Promotional banner not found.' });
      return;
    }

    const { enabled, badge, title, subtitle, ctaText, ctaTarget, accentColor } = req.body as {
      enabled?: boolean;
      badge?: string;
      title?: string;
      subtitle?: string;
      ctaText?: string;
      ctaTarget?: 'wallet' | 'rain' | 'games';
      accentColor?: 'emerald' | 'amber' | 'aurora';
    };

    if (typeof enabled === 'boolean') banner.enabled = enabled;
    if (typeof badge === 'string' && badge.trim()) banner.badge = badge.trim().slice(0, 32);
    if (typeof title === 'string' && title.trim()) banner.title = title.trim().slice(0, 120);
    if (typeof subtitle === 'string') banner.subtitle = subtitle.trim().slice(0, 220);
    if (typeof ctaText === 'string' && ctaText.trim()) banner.ctaText = ctaText.trim().slice(0, 40);
    if (ctaTarget && ['wallet', 'rain', 'games'].includes(ctaTarget)) banner.ctaTarget = ctaTarget;
    if (accentColor === 'amber' || accentColor === 'emerald' || accentColor === 'aurora') {
      banner.accentColor = accentColor;
    }
    banner.updatedAt = Date.now();

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'UPDATE_PROMO_BANNER',
      reason: `${banner.title} (${banner.enabled ? 'Visible' : 'Hidden'})`,
    });

    saveNow();
    await upsertPromoBannerDb(banner);
    broadcastPromoBanners();
    res.json({ banner, promoBanners: store.promoBanners });
  });

  router.delete('/admin/promo-banners/:bannerId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { bannerId } = req.params;
    const idx = store.promoBanners.findIndex((b) => b.id === bannerId);
    if (idx === -1) {
      res.status(404).json({ error: 'Promotional banner not found.' });
      return;
    }
    const [removed] = store.promoBanners.splice(idx, 1);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'DELETE_PROMO_BANNER',
      reason: removed.title,
    });

    saveNow();
    await deletePromoBannerDb(bannerId);
    broadcastPromoBanners();
    res.json({ ok: true, promoBanners: store.promoBanners });
  });

  // =======================
  // ADMIN DEPOSIT CURRENCIES CRUD
  // =======================
  router.post('/admin/deposit-currencies', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { symbol, name, network, address, usdRate, minDepositUsd, enabled } = req.body as {
      symbol?: string;
      name?: string;
      network?: string;
      address?: string;
      usdRate?: number;
      minDepositUsd?: number;
      enabled?: boolean;
    };

    const cleanSymbol = (symbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    const cleanName = (name || '').trim().slice(0, 40) || cleanSymbol;
    const cleanNetwork = (network || '').trim().slice(0, 20);
    const cleanAddress = (address || '').trim().slice(0, 140);
    const parsedRate = Number(usdRate);
    const parsedMin = minDepositUsd == null ? 1 : Number(minDepositUsd);

    if (cleanSymbol.length < 2) {
      res.status(400).json({ error: 'Currency symbol must be 2–12 alphanumeric characters (e.g. BTC, ETH, SOL).' });
      return;
    }
    if (cleanNetwork.length < 2) {
      res.status(400).json({ error: 'Chain / network label must be 2–20 characters (e.g. Bitcoin, TRC20, SOL).' });
      return;
    }
    if (cleanAddress.length < 10 || cleanAddress.length > 140) {
      res.status(400).json({ error: 'Deposit address must be between 10 and 140 characters.' });
      return;
    }
    if (!Number.isFinite(parsedRate) || parsedRate <= 0 || parsedRate > 10_000_000) {
      res.status(400).json({ error: 'USD conversion rate must be greater than $0.' });
      return;
    }
    if (!Number.isFinite(parsedMin) || parsedMin < 0.1 || parsedMin > 100_000) {
      res.status(400).json({ error: 'Minimum deposit USD must be between $0.10 and $100,000.' });
      return;
    }

    store.depositCurrencies = ensureDefaultDepositCurrencies(store.depositCurrencies);
    if (store.depositCurrencies.length >= 30) {
      res.status(400).json({ error: 'Maximum of 30 deposit currencies allowed.' });
      return;
    }
    const duplicate = store.depositCurrencies.some(
      (c) =>
        c.symbol.toUpperCase() === cleanSymbol &&
        c.network.toUpperCase() === cleanNetwork.toUpperCase()
    );
    if (duplicate) {
      res.status(409).json({
        error: `${cleanSymbol} (${cleanNetwork}) already exists in deposit currencies.`,
      });
      return;
    }

    const now = Date.now();
    const item: DepositCurrencyConfig = {
      id: `depcur_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      symbol: cleanSymbol,
      name: cleanName,
      network: cleanNetwork,
      address: cleanAddress,
      usdRate: Number(parsedRate.toFixed(6)),
      minDepositUsd: Number(parsedMin.toFixed(2)),
      enabled: enabled !== false,
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    };

    store.depositCurrencies.push(item);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'CREATE_DEPOSIT_CURRENCY',
      reason: `${item.symbol} (${item.network}) @ $${item.usdRate} USD -> ${item.address.slice(0, 10)}...`,
    });

    saveNow();
    await upsertDepositCurrencyDb(item);
    broadcastDepositCurrencies();
    res.json({ currency: item, depositCurrencies: store.depositCurrencies });
  });

  router.patch('/admin/deposit-currencies/:currencyId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { currencyId } = req.params;
    store.depositCurrencies = ensureDefaultDepositCurrencies(store.depositCurrencies);
    const item = store.depositCurrencies.find((c) => c.id === currencyId);
    if (!item) {
      res.status(404).json({ error: 'Deposit currency not found.' });
      return;
    }

    const { symbol, name, network, address, usdRate, minDepositUsd, enabled } = req.body as {
      symbol?: string;
      name?: string;
      network?: string;
      address?: string;
      usdRate?: number;
      minDepositUsd?: number;
      enabled?: boolean;
    };

    const prevAddress = item.address;

    if (!item.isDefault) {
      if (typeof symbol === 'string' && symbol.trim()) {
        const cleanSym = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
        if (cleanSym.length < 2) {
          res.status(400).json({ error: 'Currency symbol must be 2–12 alphanumeric characters.' });
          return;
        }
        item.symbol = cleanSym;
      }
      if (typeof network === 'string' && network.trim()) {
        const cleanNet = network.trim().slice(0, 20);
        if (cleanNet.length < 2) {
          res.status(400).json({ error: 'Chain / network must be 2–20 characters.' });
          return;
        }
        item.network = cleanNet;
      }
    }

    if (typeof name === 'string' && name.trim()) {
      item.name = name.trim().slice(0, 40);
    }
    if (typeof address === 'string' && address.trim()) {
      const cleanAddr = address.trim().slice(0, 140);
      if (cleanAddr.length < 10) {
        res.status(400).json({ error: 'Deposit address must be at least 10 characters.' });
        return;
      }
      item.address = cleanAddr;
    }
    if (typeof usdRate === 'number') {
      if (!Number.isFinite(usdRate) || usdRate <= 0 || usdRate > 10_000_000) {
        res.status(400).json({ error: 'USD conversion rate must be greater than $0.' });
        return;
      }
      item.usdRate = Number(usdRate.toFixed(6));
    }
    if (typeof minDepositUsd === 'number') {
      if (!Number.isFinite(minDepositUsd) || minDepositUsd < 0.1 || minDepositUsd > 100_000) {
        res.status(400).json({ error: 'Minimum deposit USD must be between $0.10 and $100,000.' });
        return;
      }
      item.minDepositUsd = Number(minDepositUsd.toFixed(2));
    }
    if (typeof enabled === 'boolean') {
      item.enabled = enabled;
    }
    item.updatedAt = Date.now();

    // Propagate updated default USDT chain address to users still on the previous global default
    const updatedUsers: UserRecord[] = [];
    if (
      (item.id === DEFAULT_USDT_ERC20_ID || item.id === DEFAULT_USDT_BEP20_ID) &&
      item.address !== prevAddress
    ) {
      const netKey: UsdtNetwork = item.id === DEFAULT_USDT_BEP20_ID ? 'BEP20' : 'ERC20';
      for (const u of Object.values(store.users)) {
        if (
          !u.depositAddresses[netKey] ||
          u.depositAddresses[netKey].toLowerCase() === prevAddress.toLowerCase()
        ) {
          u.depositAddresses[netKey] = item.address;
          updatedUsers.push(u);
        }
      }
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'UPDATE_DEPOSIT_CURRENCY',
      reason: `${item.symbol} (${item.network}) ${item.enabled ? 'Visible' : 'Hidden'} @ $${item.usdRate}`,
    });

    saveNow();
    await upsertDepositCurrencyDb(item);
    for (const u of updatedUsers) {
      await upsertUserDb(u);
    }
    broadcastDepositCurrencies();
    res.json({ currency: item, depositCurrencies: store.depositCurrencies });
  });

  router.delete('/admin/deposit-currencies/:currencyId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { currencyId } = req.params;
    store.depositCurrencies = ensureDefaultDepositCurrencies(store.depositCurrencies);
    const idx = store.depositCurrencies.findIndex((c) => c.id === currencyId);
    if (idx === -1) {
      res.status(404).json({ error: 'Deposit currency not found.' });
      return;
    }
    const target = store.depositCurrencies[idx];
    if (target.isDefault || currencyId === DEFAULT_USDT_ERC20_ID || currencyId === DEFAULT_USDT_BEP20_ID) {
      res.status(400).json({
        error: 'Default USDT ERC20 / BEP20 chains cannot be deleted (you can edit or disable them instead).',
      });
      return;
    }

    const [removed] = store.depositCurrencies.splice(idx, 1);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'DELETE_DEPOSIT_CURRENCY',
      reason: `${removed.symbol} (${removed.network})`,
    });

    saveNow();
    await deleteDepositCurrencyDb(currencyId);
    broadcastDepositCurrencies();
    res.json({ ok: true, depositCurrencies: store.depositCurrencies });
  });

  router.post('/admin/rain/trigger', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { windowMinutes, rainType } = (req.body || {}) as {
      windowMinutes?: number;
      rainType?: RainType;
    };
    const override =
      typeof windowMinutes === 'number' && windowMinutes >= 1 && windowMinutes <= 120
        ? windowMinutes
        : undefined;
    const isWager = rainType === 'wager';
    const round = isWager
      ? startWagerRainRound(true, override)
      : startRainRound(true, override);
    await appendAdminLog({
      adminEmail: admin.email,
      action: isWager ? 'TRIGGER_WAGER_RAIN_DROP' : 'TRIGGER_RAIN_DROP',
      reason: `Manual ${isWager ? 'Wager' : 'Balance'} round ${round.roundId}${override ? ` (${override}m window)` : ''}`,
    });
    saveNow();
    await persistPlatformStateNow();
    res.json({ round });
  });

  router.post('/admin/rain/close', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { rainType } = (req.body || {}) as { rainType?: RainType };
    const isWager = rainType === 'wager';
    const closed = isWager ? closeWagerRainRound(true) : closeRainRound(true);
    if (!closed) {
      res.status(400).json({ error: `No live ${isWager ? 'wager ' : ''}rain round is currently active to close.` });
      return;
    }
    await appendAdminLog({
      adminEmail: admin.email,
      action: isWager ? 'DROP_AND_CLOSE_WAGER_RAIN' : 'DROP_AND_CLOSE_RAIN',
      reason: `Settled ${closed.roundId} (${closed.claims.length} joiners paid $${closed.totalUsdDistributed.toFixed(4)} USD)`,
    });
    saveNow();
    await persistPlatformStateNow();
    res.json({ round: closed });
  });

  // =======================
  // ADMIN WAGER RACE MANAGEMENT
  // =======================
  router.post('/admin/wager-race/start', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const {
      title,
      prizePoolUsdt,
      prizeSplits,
      minOdd,
      durationMinutes,
      walletType,
      wagerMultiplier,
      notifyUsersByEmail,
    } = (req.body || {}) as {
      title?: string;
      prizePoolUsdt?: number;
      prizeSplits?: number[];
      minOdd?: number;
      durationMinutes?: number;
      walletType?: 'main' | 'bonus';
      wagerMultiplier?: number;
      notifyUsersByEmail?: boolean;
    };

    const parsedPool = Number(prizePoolUsdt);
    const parsedMinOdd = minOdd == null ? 1.2 : Number(minOdd);
    const parsedDur = Number(durationMinutes ?? 60);
    if (!Number.isFinite(parsedPool) || parsedPool < 1 || parsedPool > 1_000_000) {
      res.status(400).json({ error: 'Prize pool must be between $1 and $1,000,000 USDT.' });
      return;
    }
    if (!Number.isFinite(parsedMinOdd) || parsedMinOdd < 1.01 || parsedMinOdd > 100) {
      res.status(400).json({ error: 'Minimum qualifying odd must be between 1.01x and 100x.' });
      return;
    }
    if (!Number.isFinite(parsedDur) || parsedDur < 1 || parsedDur > 10080) {
      res.status(400).json({ error: 'Race duration must be between 1 and 10,080 minutes (7 days).' });
      return;
    }

    const race = startWagerRace({
      title: (title || '').trim() || 'HourDrop Wager Race',
      prizePoolUsdt: parsedPool,
      prizeSplits: Array.isArray(prizeSplits) && prizeSplits.length > 0 ? prizeSplits : [50, 30, 20],
      minOdd: parsedMinOdd,
      durationMinutes: parsedDur,
      walletType: walletType === 'bonus' ? 'bonus' : 'main',
      wagerMultiplier: walletType === 'bonus' ? Math.max(0, Number(wagerMultiplier ?? 1) || 0) : 0,
      createdBy: admin.email,
    });

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'START_WAGER_RACE',
      reason: `${race.title} ($${race.prizePoolUsdt.toFixed(2)} USDT · ≥${race.minOdd}x odd · ${parsedDur}m)`,
    });
    saveNow();
    await upsertWagerRaceDb(race);

    if (notifyUsersByEmail === true) {
      const siteName = (getSiteSettings().siteName || 'HourDrop').trim() || 'HourDrop';
      void sendPromotionEmailBroadcast({
        badge: 'WAGER RACE LIVE',
        subject: `${siteName}: ${race.title} ($${race.prizePoolUsdt.toFixed(2)} USDT Pool)`,
        headline: `${race.title} — $${race.prizePoolUsdt.toFixed(2)} USDT Prize Pool`,
        message: `A new Wager Race has just launched for ${parsedDur} minutes! Place bets at >= ${race.minOdd.toFixed(2)}x odds to climb the live leaderboard.`,
        ctaLabel: 'Join Wager Race',
        audience: 'all',
      });
    }

    res.json({ race, wagerRaces: getWagerRaceSummaries() });
  });

  router.post(
    '/admin/wager-race/:raceId/settle',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const race = settleWagerRace(req.params.raceId, false);
      if (!race) {
        res.status(404).json({ error: 'Live wager race not found or already settled.' });
        return;
      }
      await appendAdminLog({
        adminEmail: admin.email,
        action: 'SETTLE_WAGER_RACE',
        reason: `${race.title} ($${race.totalDistributedUsdt.toFixed(2)} USDT paid to ${race.winners.length} winners)`,
      });
      saveNow();
      await upsertWagerRaceDb(race);
      res.json({ race, wagerRaces: getWagerRaceSummaries() });
    }
  );

  router.delete(
    '/admin/wager-race/:raceId',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const race = settleWagerRace(req.params.raceId, true);
      if (!race) {
        res.status(404).json({ error: 'Live wager race not found or already closed.' });
        return;
      }
      await appendAdminLog({
        adminEmail: admin.email,
        action: 'CANCEL_WAGER_RACE',
        reason: race.title,
      });
      saveNow();
      await upsertWagerRaceDb(race);
      res.json({ race, wagerRaces: getWagerRaceSummaries() });
    }
  );

  // =======================
  // ADMIN CASH CODES CRUD & SHARE
  // =======================
  router.post('/admin/cash-codes', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const {
      code,
      amountUsdt,
      maxUses,
      wagerMultiplier,
      note,
      expiresInHours,
      enabled,
      notifyUsersByEmail,
    } = req.body as {
      code?: string;
      amountUsdt?: number;
      maxUses?: number;
      wagerMultiplier?: number;
      note?: string;
      expiresInHours?: number | null;
      enabled?: boolean;
      notifyUsersByEmail?: boolean;
    };

    const generated = `HD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const cleanCode = (code || '').trim()
      ? (code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24)
      : generated;
    if (cleanCode.length < 3 || cleanCode.length > 24) {
      res.status(400).json({ error: 'Cash code must be 3–24 characters (A-Z, 0-9, _ or -).' });
      return;
    }

    const parsedAmt = Number(amountUsdt);
    if (!Number.isFinite(parsedAmt) || parsedAmt < 0.01 || parsedAmt > 100000) {
      res.status(400).json({ error: 'Reward amount must be between $0.01 and $100,000 USDT.' });
      return;
    }

    const parsedMaxUses = maxUses == null ? 1 : Math.round(Number(maxUses));
    if (!Number.isFinite(parsedMaxUses) || parsedMaxUses < 1 || parsedMaxUses > 10000) {
      res.status(400).json({ error: 'Max claims must be between 1 and 10,000.' });
      return;
    }

    const parsedWagerMult = wagerMultiplier == null ? 0 : Number(wagerMultiplier);
    if (!Number.isFinite(parsedWagerMult) || parsedWagerMult < 0 || parsedWagerMult > 100) {
      res.status(400).json({ error: 'Wager multiplier must be between 0x (no wager) and 100x.' });
      return;
    }

    if (!Array.isArray(store.cashCodes)) store.cashCodes = [];
    if (store.cashCodes.length >= 100) {
      res.status(400).json({ error: 'Maximum of 100 cash codes allowed. Delete old codes first.' });
      return;
    }
    if (store.cashCodes.some((c) => c.code.toUpperCase() === cleanCode)) {
      res.status(409).json({ error: `Cash code "${cleanCode}" already exists.` });
      return;
    }

    const now = Date.now();
    const hours = expiresInHours == null ? null : Number(expiresInHours);
    const expiresAt =
      hours && Number.isFinite(hours) && hours > 0
        ? now + Math.min(24 * 365, hours) * 3600_000
        : null;

    const record: CashCodeRecord = {
      id: `cc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      code: cleanCode,
      amountUsdt: Number(parsedAmt.toFixed(2)),
      maxUses: parsedMaxUses,
      wagerMultiplier: Number(parsedWagerMult.toFixed(2)),
      note: (note || '').trim().slice(0, 140) || undefined,
      enabled: enabled !== false,
      expiresAt,
      claims: [],
      createdAt: now,
      updatedAt: now,
    };

    store.cashCodes.unshift(record);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'CREATE_CASH_CODE',
      reason: `${record.code} ($${record.amountUsdt.toFixed(2)} USDT · ${record.wagerMultiplier > 0 ? `${record.wagerMultiplier}x wager` : 'No wager'} · max ${record.maxUses})`,
    });

    saveNow();
    await upsertCashCodeDb(record);

    if (notifyUsersByEmail === true && record.enabled) {
      const siteName = (getSiteSettings().siteName || 'HourDrop').trim() || 'HourDrop';
      const wagerNote =
        record.wagerMultiplier > 0
          ? `${record.wagerMultiplier}x wager in Bonus Wallet`
          : '0x wager — instant Main Wallet credit';
      void sendPromotionEmailBroadcast({
        badge: 'CASH CODE DROP',
        subject: `${siteName}: Claim $${record.amountUsdt.toFixed(2)} USDT Cash Code (${record.code})`,
        headline: `New $${record.amountUsdt.toFixed(2)} USDT Cash Code Dropped`,
        message: `Use promo code ${record.code} inside your Wallet or Hourly Rain page to claim $${record.amountUsdt.toFixed(2)} USDT (${wagerNote}). Limited to ${record.maxUses} claim${record.maxUses === 1 ? '' : 's'}!${record.note ? `\n\n${record.note}` : ''}`,
        promoCode: record.code,
        ctaLabel: 'Redeem Cash Code',
        audience: 'all',
      });
    }

    res.json({ cashCode: record, cashCodes: store.cashCodes });
  });

  router.patch('/admin/cash-codes/:codeId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { codeId } = req.params;
    if (!Array.isArray(store.cashCodes)) store.cashCodes = [];
    const target = store.cashCodes.find((c) => c.id === codeId);
    if (!target) {
      res.status(404).json({ error: 'Cash code not found.' });
      return;
    }

    const { enabled, maxUses, amountUsdt, wagerMultiplier, note } = req.body as {
      enabled?: boolean;
      maxUses?: number;
      amountUsdt?: number;
      wagerMultiplier?: number;
      note?: string;
    };

    if (typeof enabled === 'boolean') target.enabled = enabled;
    if (typeof maxUses === 'number' && Number.isFinite(maxUses) && maxUses >= 1 && maxUses <= 10000) {
      target.maxUses = Math.round(maxUses);
    }
    if (typeof amountUsdt === 'number' && Number.isFinite(amountUsdt) && amountUsdt >= 0.01 && amountUsdt <= 100000) {
      target.amountUsdt = Number(amountUsdt.toFixed(2));
    }
    if (typeof wagerMultiplier === 'number' && Number.isFinite(wagerMultiplier) && wagerMultiplier >= 0 && wagerMultiplier <= 100) {
      target.wagerMultiplier = Number(wagerMultiplier.toFixed(2));
    }
    if (typeof note === 'string') {
      target.note = note.trim().slice(0, 140) || undefined;
    }
    target.updatedAt = Date.now();

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'UPDATE_CASH_CODE',
      reason: `${target.code} (${target.enabled ? 'Active' : 'Paused'} · $${target.amountUsdt.toFixed(2)} · ${target.wagerMultiplier}x)`,
    });

    saveNow();
    await upsertCashCodeDb(target);
    res.json({ cashCode: target, cashCodes: store.cashCodes });
  });

  router.post('/admin/cash-codes/:codeId/share', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { codeId } = req.params;
    if (!Array.isArray(store.cashCodes)) store.cashCodes = [];
    const target = store.cashCodes.find((c) => c.id === codeId);
    if (!target) {
      res.status(404).json({ error: 'Cash code not found.' });
      return;
    }
    if (!target.enabled) {
      res.status(400).json({ error: 'Enable the cash code before sharing it in chat.' });
      return;
    }
    const remaining = Math.max(0, target.maxUses - target.claims.length);
    const wagerTag =
      target.wagerMultiplier > 0
        ? `${target.wagerMultiplier}x wager on Bonus Wallet`
        : '0x wager (instant Main Wallet)';

    const msg = {
      id: `msg-${crypto.randomUUID()}`,
      userId: admin.id,
      username: 'ADMIN',
      isAdmin: true,
      type: 'user' as const,
      text: `CASH CODE DROP: "${target.code}" — Claim $${target.amountUsdt.toFixed(2)} USDT (${wagerTag} · ${remaining}/${target.maxUses} claims left). Redeem inside Wallet or Rain page!${target.note ? ` [${target.note}]` : ''}`,
      meta: {
        cashCode: target.code,
        amountUsdt: target.amountUsdt,
        wagerMultiplier: target.wagerMultiplier,
        remaining,
        maxUses: target.maxUses,
        note: target.note,
      },
      createdAt: Date.now(),
    };
    broadcastChatMessage(msg);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'SHARE_CASH_CODE',
      reason: `Shared ${target.code} in public chat`,
    });
    saveNow();
    res.json({ ok: true, message: msg });
  });

  router.delete('/admin/cash-codes/:codeId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { codeId } = req.params;
    if (!Array.isArray(store.cashCodes)) store.cashCodes = [];
    const idx = store.cashCodes.findIndex((c) => c.id === codeId);
    if (idx === -1) {
      res.status(404).json({ error: 'Cash code not found.' });
      return;
    }
    const [removed] = store.cashCodes.splice(idx, 1);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'DELETE_CASH_CODE',
      reason: removed.code,
    });

    saveNow();
    await deleteCashCodeDb(codeId);
    res.json({ ok: true, cashCodes: store.cashCodes });
  });

  // =======================
  // ADMIN BOT USERS (Random chat + custom rain amount)
  // =======================
  router.post('/admin/bots', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { username, rainAmountUsd, chatEnabled, rainEnabled, customPhrases } = req.body as {
      username?: string;
      rainAmountUsd?: number;
      chatEnabled?: boolean;
      rainEnabled?: boolean;
      customPhrases?: string[];
    };

    const cleanUsername = (username || '').trim();
    const botNameErr = validateUsernameChoice(cleanUsername);
    if (botNameErr) {
      res.status(botNameErr.includes('taken') ? 409 : 400).json({ error: botNameErr });
      return;
    }
    const amt = Number(rainAmountUsd);
    if (!Number.isFinite(amt) || amt < 0 || amt > 1000) {
      res.status(400).json({ error: 'Bot rain amount must be between $0.00 and $1,000.00 USD.' });
      return;
    }

    const cleanPhrases = Array.isArray(customPhrases)
      ? customPhrases.map((p) => String(p).trim()).filter((p) => p.length > 0).slice(0, 20)
      : undefined;

    const bot: BotUserRecord = {
      id: `bot_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      username: cleanUsername,
      avatarUrl: pickRandomBotAvatar(),
      rainAmountUsd: Number(amt.toFixed(4)),
      chatEnabled: chatEnabled !== false,
      rainEnabled: rainEnabled !== false,
      customPhrases: cleanPhrases && cleanPhrases.length > 0 ? cleanPhrases : undefined,
      createdAt: Date.now(),
    };

    store.bots[bot.id] = bot;
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'CREATE_BOT_USER',
      targetUsername: bot.username,
      reason: `Rain $${bot.rainAmountUsd.toFixed(2)} USD · chat=${bot.chatEnabled} · rain=${bot.rainEnabled}`,
    });
    saveNow();
    await upsertBotDb(bot);
    broadcastOnlineCount();

    res.json({ bot });
  });

  router.patch('/admin/bots/:botId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { botId } = req.params;
    const bot = store.bots[botId];
    if (!bot) {
      res.status(404).json({ error: 'Bot user not found.' });
      return;
    }

    const { rainAmountUsd, chatEnabled, rainEnabled, customPhrases } = req.body as {
      rainAmountUsd?: number;
      chatEnabled?: boolean;
      rainEnabled?: boolean;
      customPhrases?: string[];
    };

    if (typeof rainAmountUsd === 'number') {
      if (!Number.isFinite(rainAmountUsd) || rainAmountUsd < 0 || rainAmountUsd > 1000) {
        res.status(400).json({ error: 'Bot rain amount must be between $0.00 and $1,000.00 USD.' });
        return;
      }
      bot.rainAmountUsd = Number(rainAmountUsd.toFixed(4));
    }
    if (typeof chatEnabled === 'boolean') {
      bot.chatEnabled = chatEnabled;
    }
    if (typeof rainEnabled === 'boolean') {
      bot.rainEnabled = rainEnabled;
    }
    if (Array.isArray(customPhrases)) {
      const cleanPhrases = customPhrases
        .map((p) => String(p).trim())
        .filter((p) => p.length > 0)
        .slice(0, 20);
      bot.customPhrases = cleanPhrases.length > 0 ? cleanPhrases : undefined;
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'UPDATE_BOT_USER',
      targetUsername: bot.username,
      reason: `Rain $${bot.rainAmountUsd.toFixed(2)} USD · chat=${bot.chatEnabled} · rain=${bot.rainEnabled}`,
    });
    saveNow();
    await upsertBotDb(bot);
    broadcastOnlineCount();

    res.json({ bot });
  });

  router.post('/admin/bots/:botId/chat', requireAdmin, (req: AuthedRequest, res: Response) => {
    const { botId } = req.params;
    const bot = store.bots[botId];
    if (!bot) {
      res.status(404).json({ error: 'Bot user not found.' });
      return;
    }
    const { text } = req.body as { text?: string };
    const message = postBotChatMessage(bot, text);
    res.json({ message });
  });

  router.post('/admin/bots/:botId/rain', requireAdmin, (req: AuthedRequest, res: Response) => {
    try {
      const { botId } = req.params;
      const bot = store.bots[botId];
      if (!bot) {
        res.status(404).json({ error: 'Bot user not found.' });
        return;
      }
      const participant = joinRainForBot(bot);
      res.json({ participant });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to join rain for bot.' });
    }
  });

  router.delete('/admin/bots/:botId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { botId } = req.params;
    const bot = store.bots[botId];
    if (!bot) {
      res.status(404).json({ error: 'Bot user not found.' });
      return;
    }
    delete store.bots[botId];
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'DELETE_BOT_USER',
      targetUsername: bot.username,
      reason: 'Removed bot user',
    });
    saveNow();
    await deleteBotDb(botId);
    broadcastOnlineCount();
    res.json({ ok: true });
  });

  // =======================
  // ADMIN CHAT MODERATION (PIN / REMOVE / CLEAR), ADMIN TIPPING & SUPPORT INBOX
  // =======================
  router.post('/admin/chat/clear', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const clearedCount = store.chatMessages.length;
    store.chatMessages = [];
    store.pinnedChatMessageId = null;

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'CLEAR_PUBLIC_CHAT',
      reason: `Cleared ${clearedCount} public chat messages`,
    });
    saveNow();
    await clearChatMessagesDb();
    await persistPlatformStateNow();

    broadcastChatCleared();
    broadcastChatPin(null);
    res.json({ ok: true, clearedCount });
  });

  router.post('/admin/chat/:messageId/pin', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { messageId } = req.params;
    const { unpin } = (req.body || {}) as { unpin?: boolean };
    const msg = store.chatMessages.find((m) => m.id === messageId);
    if (!msg && !unpin) {
      res.status(404).json({ error: 'Chat message not found.' });
      return;
    }

    const shouldUnpin = Boolean(unpin) || store.pinnedChatMessageId === messageId;
    store.pinnedChatMessageId = shouldUnpin ? null : messageId;

    await appendAdminLog({
      adminEmail: admin.email,
      action: shouldUnpin ? 'UNPIN_CHAT_MESSAGE' : 'PIN_CHAT_MESSAGE',
      targetUsername: msg?.username,
      reason: msg ? msg.text.slice(0, 90) : 'Cleared pinned message',
    });
    saveNow();
    await persistPlatformStateNow();

    const pinnedChatMessage = getPinnedChatMessage();
    broadcastChatPin(pinnedChatMessage);
    res.json({ pinnedChatMessage });
  });

  router.delete('/admin/chat/:messageId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { messageId } = req.params;
    const idx = store.chatMessages.findIndex((m) => m.id === messageId);
    if (idx === -1) {
      res.status(404).json({ error: 'Chat message not found.' });
      return;
    }
    const [removed] = store.chatMessages.splice(idx, 1);
    if (store.pinnedChatMessageId === messageId) {
      store.pinnedChatMessageId = null;
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'REMOVE_CHAT_MESSAGE',
      targetUserId: removed.userId,
      targetUsername: removed.username,
      reason: removed.text.slice(0, 100),
    });
    saveNow();
    await deleteChatMessageDb(messageId);
    await persistPlatformStateNow();

    const pinnedChatMessage = getPinnedChatMessage();
    broadcastChatRemoved(messageId, pinnedChatMessage);
    res.json({ ok: true, pinnedChatMessage });
  });

  router.post('/admin/tip', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { userId, username, amountUsdt, note } = req.body as {
      userId?: string;
      username?: string;
      amountUsdt?: number;
      note?: string;
    };

    let target = userId ? store.users[userId] : undefined;
    if (!target && username) {
      const cleanName = username.trim().replace(/^@/, '').toLowerCase();
      const foundId = store.usernameIndex[cleanName];
      if (foundId) target = store.users[foundId];
    }
    if (!target) {
      res.status(400).json({
        error: 'Only registered player accounts can receive USDT tips.',
      });
      return;
    }

    const amt = Number(amountUsdt);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 100_000) {
      res.status(400).json({ error: 'Tip amount must be between $0.01 and $100,000 USDT.' });
      return;
    }

    const cleanAmt = roundCrypto('USDT', amt);
    if (cleanAmt <= 0) {
      res.status(400).json({ error: 'Tip amount is too small.' });
      return;
    }
    const cleanNote = (note || '').trim().slice(0, 120);

    target.balances.USDT = roundCrypto('USDT', (target.balances.USDT || 0) + cleanAmt);
    const tx = recordTransaction(
      target.id,
      'tip',
      'USDT',
      cleanAmt,
      `Admin Tip: +${cleanAmt.toFixed(2)} USDT to Main Balance${cleanNote ? ` · ${cleanNote}` : ''}`,
      { status: 'approved', walletType: 'main', adminNote: cleanNote || undefined }
    );

    await appendAdminLog({
      adminEmail: admin.email,
      action: `TIP_${cleanAmt.toFixed(2)}_USDT`,
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanNote || 'Admin player tip',
    });
    saveNow();
    await upsertUserDb(target);
    await upsertTransactionDb(tx);

    notifyUserWalletUpdated(target.id);
    notifyUserTransactionEvent(target.id, {
      id: `ntf_${crypto.randomUUID().slice(0, 10)}`,
      txId: tx.id,
      type: 'tip',
      status: 'approved',
      amount: cleanAmt,
      adminNote: cleanNote || undefined,
      message: `ADMIN tipped you +${cleanAmt.toFixed(2)} USDT! Credited to your Main Balance.${cleanNote ? ` (${cleanNote})` : ''}`,
      createdAt: Date.now(),
    });

    broadcastChatMessage({
      id: `msg-${crypto.randomUUID()}`,
      userId: 'system',
      username: 'ADMIN',
      isAdmin: true,
      type: 'system',
      text: `ADMIN tipped @${target.username} ${cleanAmt.toFixed(2)} USDT!${cleanNote ? ` — ${cleanNote}` : ''}`,
      meta: {
        tipAmountUsdt: cleanAmt,
        recipientUserId: target.id,
        recipientUsername: target.username,
      },
      createdAt: Date.now(),
    });

    res.json({
      ok: true,
      transaction: tx,
      targetUser: {
        id: target.id,
        username: target.username,
        balanceUsdt: target.balances.USDT,
      },
    });
  });

  router.get('/admin/users/:userId/details', requireAdmin, (req: AuthedRequest, res: Response) => {
    const { userId } = req.params;
    const u = store.users[userId];
    if (!u) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const transactions = store.transactions
      .filter((t) => t.userId === u.id)
      .slice(0, 150)
      .map((t) => ({ ...t, status: t.status || 'approved' }));

    const recentBets = store.bets.filter((b) => b.userId === u.id).slice(0, 60);
    const supportMessages = (store.supportMessages || [])
      .filter((m) => m.userId === u.id)
      .sort((a, b) => a.createdAt - b.createdAt);

    const totalWithdrawnUsd = store.transactions
      .filter((t) => t.userId === u.id && t.type === 'withdrawal' && t.status === 'approved')
      .reduce((sum, t) => sum + Math.abs(t.usdValue || t.amount || 0), 0);
    const totalBetProfitUsd = recentBets.reduce((sum, b) => sum + (b.profitAmount || 0), 0);

    res.json({
      user: {
        id: u.id,
        username: u.username,
        avatarUrl: u.avatarUrl,
        email: u.email,
        authMethod: u.authMethod,
        firebaseUid: u.firebaseUid,
        isAdmin: u.isAdmin,
        suspended: u.suspended,
        suspensionReason: u.suspensionReason,
        balances: u.balances,
        rainBalanceUsdt: Math.max(0, roundCrypto('USDT', u.rainBalanceUsdt || 0)),
        bonusBalanceUsdt: Math.max(0, roundCrypto('USDT', u.bonusBalanceUsdt || 0)),
        depositAddresses: u.depositAddresses,
        totalBalanceUsd: getUsdValue(u.balances),
        totalDepositedUsd: u.totalDepositedUsd,
        totalWithdrawnUsd: Number(totalWithdrawnUsd.toFixed(4)),
        totalBetProfitUsd: Number(totalBetProfitUsd.toFixed(4)),
        hasDeposited: u.hasDeposited,
        rainWagerRemainingUsd: Number((u.rainWagerRemainingUsd || 0).toFixed(4)),
        rainWagerTargetUsd: Number((u.rainWagerTargetUsd || 0).toFixed(4)),
        bonusWagerRemainingUsd: Number((u.bonusWagerRemainingUsd || 0).toFixed(4)),
        bonusWagerTargetUsd: Number((u.bonusWagerTargetUsd || 0).toFixed(4)),
        wagerCompletedUsd: Number((u.wagerCompletedUsd || 0).toFixed(4)),
        rainBypassRequirements: Boolean(u.rainBypassRequirements),
        wagerMilestones: Array.isArray(u.wagerMilestones) ? u.wagerMilestones.slice(0, 40) : [],
        kyc: {
          status: u.kyc.status,
          fullName: u.kyc.fullName,
          country: u.kyc.country,
          dateOfBirth: u.kyc.dateOfBirth,
          documentType: u.kyc.documentType,
          documentNumberMasked: u.kyc.documentNumberMasked,
          submittedAt: u.kyc.submittedAt,
          verifiedAt: u.kyc.verifiedAt,
          rejectionReason: u.kyc.rejectionReason,
        },
        twoFactorEnabled: u.twoFactor.enabled,
        fairness: {
          clientSeed: u.fairness.clientSeed,
          nonce: u.fairness.nonce,
          serverSeedHash: u.fairness.serverSeedHash,
        },
        createdAt: u.createdAt,
        lastActiveAt: u.lastActiveAt,
      },
      transactions,
      recentBets,
      supportMessages,
    });
  });

  router.get('/admin/support/threads', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const grouped = new Map<string, SupportMessage[]>();
    for (const msg of store.supportMessages || []) {
      const list = grouped.get(msg.userId) || [];
      list.push(msg);
      grouped.set(msg.userId, list);
    }

    // Include all registered users so Admin can inspect and initiate a 1-on-1 personal chat with any player
    for (const u of Object.values(store.users)) {
      if (!grouped.has(u.id)) {
        grouped.set(u.id, []);
      }
    }

    const threads = Array.from(grouped.entries())
      .map(([uid, msgs]) => {
        const sorted = [...msgs].sort((a, b) => a.createdAt - b.createdAt);
        const owner = store.users[uid];
        const latest = sorted[sorted.length - 1] || null;
        const unreadCount = sorted.filter((m) => m.senderRole === 'user' && !m.readByAdmin).length;
        return {
          userId: uid,
          username: owner?.username || latest?.username || 'Player',
          email: owner?.email || '',
          avatarUrl: owner?.avatarUrl || latest?.avatarUrl,
          balanceUsdt: owner ? owner.balances.USDT : 0,
          suspended: owner ? owner.suspended : false,
          isAdmin: owner ? owner.isAdmin : false,
          unreadCount,
          lastMessage: latest,
          messages: sorted,
        };
      })
      .filter((t) => !t.isAdmin || t.messages.length > 0)
      .sort((a, b) => {
        if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
        const aTime = a.lastMessage?.createdAt || 0;
        const bTime = b.lastMessage?.createdAt || 0;
        if (bTime !== aTime) return bTime - aTime;
        return a.username.localeCompare(b.username);
      });

    res.json({ threads });
  });

  router.post('/admin/support/:userId/reply', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const { userId } = req.params;
    const target = store.users[userId];
    if (!target) {
      res.status(404).json({ error: 'Player account not found.' });
      return;
    }
    const { text } = req.body as { text?: string };
    const clean = (text || '').trim();
    if (!clean || clean.length > 500) {
      res.status(400).json({ error: 'Reply must be 1–500 characters.' });
      return;
    }

    for (const m of store.supportMessages || []) {
      if (m.userId === target.id && m.senderRole === 'user' && !m.readByAdmin) {
        m.readByAdmin = true;
      }
    }

    const msg: SupportMessage = {
      id: `sup_${crypto.randomUUID().slice(0, 12)}`,
      userId: target.id,
      username: target.username,
      avatarUrl: target.avatarUrl,
      senderRole: 'admin',
      senderName: 'ADMIN Support',
      text: clean,
      readByAdmin: true,
      readByUser: false,
      createdAt: Date.now(),
    };
    store.supportMessages.push(msg);
    if (store.supportMessages.length > 1500) {
      store.supportMessages.splice(0, store.supportMessages.length - 1500);
    }
    saveNow();
    await markSupportReadByAdminDb(target.id);
    await upsertSupportMessageDb(msg);
    sendSupportMessageWs(target.id, msg);
    res.json({ message: msg });
  });

  router.post('/admin/support/:userId/read', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const { userId } = req.params;
    let updated = false;
    for (const m of store.supportMessages || []) {
      if (m.userId === userId && m.senderRole === 'user' && !m.readByAdmin) {
        m.readByAdmin = true;
        updated = true;
      }
    }
    if (updated) {
      saveNow();
      await markSupportReadByAdminDb(userId);
    }
    res.json({ ok: true });
  });

  // =======================
  // ADMIN CHAT STUDIO (COIN DROP, TRIVIA, NOTICE POST)
  // =======================
  router.post('/admin/chat/coindrop', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const {
      title,
      potUsdt,
      maxParticipants,
      durationMinutes,
      minBalanceUsd,
      minWagerUsd,
      lookbackDays,
      minOdd,
      wagerMultiplier,
    } = req.body as {
      title?: string;
      potUsdt?: number;
      maxParticipants?: number;
      durationMinutes?: number;
      minBalanceUsd?: number;
      minWagerUsd?: number;
      lookbackDays?: number;
      minOdd?: number;
      wagerMultiplier?: number;
    };

    const parsedPot = Number(potUsdt);
    const parsedMax = Number(maxParticipants);
    const parsedDuration = Number(durationMinutes);
    if (!Number.isFinite(parsedPot) || parsedPot < 0.1 || parsedPot > 100000) {
      res.status(400).json({ error: 'Coin Drop pot must be between $0.10 and $100,000 USDT.' });
      return;
    }
    if (!Number.isFinite(parsedMax) || parsedMax < 1 || parsedMax > 500) {
      res.status(400).json({ error: 'Max participants must be between 1 and 500.' });
      return;
    }
    if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 180) {
      res.status(400).json({ error: 'Duration must be between 1 and 180 minutes.' });
      return;
    }

    const drop = createCoinDrop({
      title,
      potUsdt: parsedPot,
      maxParticipants: parsedMax,
      durationMinutes: parsedDuration,
      minBalanceUsd: Math.max(0, Number(minBalanceUsd) || 0),
      minWagerUsd: Math.max(0, Number(minWagerUsd) || 0),
      lookbackDays: Math.max(1, Math.min(365, Math.round(Number(lookbackDays) || 7))),
      minOdd: Math.max(1.01, Number(minOdd) || 1.2),
      wagerMultiplier: Math.max(0, Number(wagerMultiplier) || 0),
      createdBy: admin.email,
    });

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'CREATE_COIN_DROP',
      reason: `${drop.title} ($${drop.potUsdt.toFixed(2)} USDT · max ${drop.maxParticipants} · ${parsedDuration}m)`,
    });
    saveNow();
    await upsertCoinDropDb(drop);

    res.json({ drop });
  });

  router.post(
    '/admin/chat/coindrop/:dropId/settle',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const drop = settleCoinDrop(req.params.dropId);
      if (!drop) {
        res.status(404).json({ error: 'Live coin drop not found or already settled.' });
        return;
      }
      await appendAdminLog({
        adminEmail: admin.email,
        action: 'SETTLE_COIN_DROP',
        reason: `Settled ${drop.id} (${drop.claims.length} joiners · $${drop.totalDistributedUsd.toFixed(2)} distributed)`,
      });
      saveNow();
      await upsertCoinDropDb(drop);
      res.json({ drop });
    }
  );

  router.post('/admin/chat/trivia', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { question, answer, hint, rewardUsdt, maxWinners, wagerMultiplier, durationMinutes } =
      req.body as {
        question?: string;
        answer?: string;
        hint?: string;
        rewardUsdt?: number;
        maxWinners?: number;
        wagerMultiplier?: number;
        durationMinutes?: number;
      };

    const cleanQ = (question || '').trim();
    const cleanA = (answer || '').trim();
    const parsedReward = Number(rewardUsdt);
    const parsedWinners = Number(maxWinners ?? 1);
    const parsedDuration = Number(durationMinutes ?? 10);

    if (cleanQ.length < 3 || cleanQ.length > 220) {
      res.status(400).json({ error: 'Trivia question must be 3–220 characters.' });
      return;
    }
    if (cleanA.length < 1 || cleanA.length > 120) {
      res.status(400).json({ error: 'Trivia answer must be 1–120 characters.' });
      return;
    }
    if (!Number.isFinite(parsedReward) || parsedReward < 0.05 || parsedReward > 10000) {
      res.status(400).json({ error: 'Trivia reward must be between $0.05 and $10,000 USDT.' });
      return;
    }
    if (!Number.isFinite(parsedWinners) || parsedWinners < 1 || parsedWinners > 50) {
      res.status(400).json({ error: 'Max winners must be between 1 and 50.' });
      return;
    }

    const trivia = createTriviaDrop({
      question: cleanQ,
      answer: cleanA,
      hint,
      rewardUsdt: parsedReward,
      maxWinners: parsedWinners,
      wagerMultiplier: Math.max(0, Number(wagerMultiplier) || 0),
      durationMinutes: Number.isFinite(parsedDuration) ? parsedDuration : 10,
      createdBy: admin.email,
    });

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'CREATE_TRIVIA_DROP',
      reason: `$${trivia.rewardUsdt.toFixed(2)} x${trivia.maxWinners}: ${trivia.question.slice(0, 60)}`,
    });
    saveNow();
    await upsertTriviaDropDb(trivia);

    res.json({ trivia });
  });

  router.post(
    '/admin/chat/trivia/:triviaId/close',
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const trivia = closeTriviaDrop(req.params.triviaId, false);
      if (!trivia) {
        res.status(404).json({ error: 'Live trivia round not found or already closed.' });
        return;
      }
      await appendAdminLog({
        adminEmail: admin.email,
        action: 'CLOSE_TRIVIA_DROP',
        reason: `Closed ${trivia.id} (${trivia.winners.length} winners)`,
      });
      saveNow();
      await upsertTriviaDropDb(trivia);
      res.json({ trivia });
    }
  );

  router.post('/admin/chat/notice', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { title, body, category, pinToTop, ctaLabel, ctaTarget } = req.body as {
      title?: string;
      body?: string;
      category?: 'info' | 'promo' | 'maintenance' | 'alert';
      pinToTop?: boolean;
      ctaLabel?: string;
      ctaTarget?: 'wallet' | 'rain' | 'games';
    };

    const cleanTitle = (title || '').trim().slice(0, 100);
    const cleanBody = (body || '').trim().slice(0, 280);
    if (!cleanTitle || !cleanBody) {
      res.status(400).json({ error: 'Notice title and message body are required.' });
      return;
    }

    const cleanCat: 'info' | 'promo' | 'maintenance' | 'alert' =
      category === 'promo' || category === 'maintenance' || category === 'alert'
        ? category
        : 'info';
    const cleanCtaTarget: 'wallet' | 'rain' | 'games' | undefined =
      ctaTarget === 'wallet' || ctaTarget === 'rain' || ctaTarget === 'games'
        ? ctaTarget
        : undefined;
    const cleanCtaLabel = (ctaLabel || '').trim().slice(0, 36) || undefined;

    const now = Date.now();
    const msg = {
      id: `msg-${crypto.randomUUID()}`,
      userId: admin.id,
      username: 'ADMIN Notice',
      avatarUrl: admin.avatarUrl,
      isAdmin: true,
      type: 'admin_notice' as const,
      text: `${cleanTitle} — ${cleanBody}`,
      meta: {
        title: cleanTitle,
        body: cleanBody,
        category: cleanCat,
        ctaLabel: cleanCtaLabel,
        ctaTarget: cleanCtaTarget,
      },
      createdAt: now,
    };

    broadcastChatMessage(msg);
    if (pinToTop) {
      store.pinnedChatMessageId = msg.id;
      broadcastChatPin(msg);
      await persistPlatformStateNow();
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'POST_CHAT_NOTICE',
      reason: `[${cleanCat.toUpperCase()}] ${cleanTitle}`,
    });
    saveNow();

    res.json({ message: msg, pinnedChatMessage: getPinnedChatMessage() });
  });

  // Restore & Merge Legacy Data from Firestore into Cloud SQL PostgreSQL
  router.post('/admin/import-firestore', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const body = (req.body || {}) as {
      mode?: 'merge_restore' | 'overwrite';
      adminUsers?: Record<string, unknown>[];
      players?: Record<string, unknown>[];
      adminTransactions?: Record<string, unknown>[];
      playerTransactions?: Record<string, unknown>[];
      supportMessages?: Record<string, unknown>[];
      recentBets?: Record<string, unknown>[];
      chatMessages?: Record<string, unknown>[];
      bots?: Record<string, unknown>[];
      promoBanners?: Record<string, unknown>[];
      depositCurrencies?: Record<string, unknown>[];
      cashCodes?: Record<string, unknown>[];
      platformConfig?: Record<string, unknown> | null;
      rainState?: Record<string, unknown> | null;
    };

    const mode: 'merge_restore' | 'overwrite' =
      body.mode === 'overwrite' ? 'overwrite' : 'merge_restore';

    const safeJsonParse = <T>(raw: unknown, fallback: T): T => {
      if (typeof raw !== 'string' || !raw.trim()) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    };

    const safeNum = (v: unknown, def = 0): number => {
      const n = Number(v);
      return Number.isFinite(n) ? n : def;
    };

    const rawAdminUsers = Array.isArray(body.adminUsers) ? body.adminUsers : [];
    const rawPlayers = Array.isArray(body.players) ? body.players : [];

    // Combine /admin_users and /players keyed by emailLower (or doc id fallback)
    interface CombinedLegacyUser {
      idCandidates: string[];
      firebaseUid?: string;
      email: string;
      username: string;
      authMethod: 'local' | 'google';
      passwordHash?: string;
      browserRestoreHash?: string;
      avatarUrl?: string;
      isAdmin: boolean;
      suspended: boolean;
      suspensionReason?: string;
      balanceUsdt: number;
      rainBalanceUsdt: number;
      bonusBalanceUsdt: number;
      erc20Address?: string;
      bep20Address?: string;
      totalDepositedUsd: number;
      hasDeposited: boolean;
      rainWagerRemainingUsd: number;
      rainWagerTargetUsd: number;
      bonusWagerRemainingUsd: number;
      bonusWagerTargetUsd: number;
      wagerCompletedUsd: number;
      wagerLedger: WagerLedgerEntry[];
      wagerMilestones: UserWagerMilestone[];
      rainBypassRequirements: boolean;
      clientSeed?: string;
      nonce: number;
      kycStatus: KycStatus;
      twoFactorEnabled: boolean;
      theme: 'dark' | 'light';
      createdAtMs: number;
      updatedAtMs: number;
    }

    const combinedByEmail = new Map<string, CombinedLegacyUser>();

    const ingestRawUser = (raw: Record<string, unknown>, source: 'admin_users' | 'players') => {
      const emailRaw = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
      const docId = typeof raw._docId === 'string' ? raw._docId.trim() : '';
      const recId = typeof raw.id === 'string' ? raw.id.trim() : '';
      const uid =
        typeof raw.firebaseUid === 'string' && raw.firebaseUid.trim()
          ? raw.firebaseUid.trim()
          : typeof raw.uid === 'string' && raw.uid.trim()
            ? raw.uid.trim()
            : source === 'players' && docId
              ? docId
              : '';
      if (!emailRaw) return;

      const parsedLedger = Array.isArray(raw.wagerLedger)
        ? (raw.wagerLedger as WagerLedgerEntry[])
        : safeJsonParse<WagerLedgerEntry[]>(raw.wagerLedgerJson, []);
      const parsedMilestones = Array.isArray(raw.wagerMilestones)
        ? (raw.wagerMilestones as UserWagerMilestone[])
        : safeJsonParse<UserWagerMilestone[]>(raw.wagerMilestonesJson, []);

      const prev = combinedByEmail.get(emailRaw);
      const idCandidates = Array.from(
        new Set([...(prev?.idCandidates || []), recId, uid, docId].filter(Boolean))
      );

      const balMain = safeNum(raw.balanceUsdt, 0);
      const balRain = safeNum(raw.rainBalanceUsdt, 0);
      const balBonus = safeNum(raw.bonusBalanceUsdt, 0);
      const totalDep = safeNum(raw.totalDepositedUsd, 0);
      const wagerDone = safeNum(raw.wagerCompletedUsd, 0);
      const rawUpdated = safeNum(raw.updatedAtMs, safeNum(raw.updatedAt, 0));
      const rawCreated = safeNum(raw.createdAtMs, safeNum(raw.createdAt, Date.now()));

      const kycRaw = raw.kycStatus;
      const kycStatus: KycStatus =
        kycRaw === 'verified' || kycRaw === 'rejected' ? kycRaw : prev?.kycStatus || 'unverified';

      const next: CombinedLegacyUser = {
        idCandidates,
        firebaseUid: uid || prev?.firebaseUid,
        email: emailRaw,
        username:
          typeof raw.username === 'string' && raw.username.trim()
            ? raw.username.trim()
            : prev?.username || emailRaw.split('@')[0] || 'player',
        authMethod:
          raw.authMethod === 'google' || prev?.authMethod === 'google' ? 'google' : 'local',
        passwordHash:
          typeof raw.passwordHash === 'string' && raw.passwordHash
            ? raw.passwordHash
            : prev?.passwordHash,
        browserRestoreHash:
          typeof raw.browserRestoreHash === 'string' && raw.browserRestoreHash
            ? raw.browserRestoreHash
            : prev?.browserRestoreHash,
        avatarUrl:
          typeof raw.avatarUrl === 'string' && raw.avatarUrl
            ? raw.avatarUrl
            : prev?.avatarUrl,
        isAdmin: emailRaw === ADMIN_EMAIL,
        suspended:
          typeof raw.suspended === 'boolean' ? raw.suspended : prev?.suspended ?? false,
        suspensionReason:
          typeof raw.suspensionReason === 'string'
            ? raw.suspensionReason
            : prev?.suspensionReason,
        balanceUsdt: Math.max(prev?.balanceUsdt ?? 0, balMain),
        rainBalanceUsdt: Math.max(prev?.rainBalanceUsdt ?? 0, balRain),
        bonusBalanceUsdt: Math.max(prev?.bonusBalanceUsdt ?? 0, balBonus),
        erc20Address:
          typeof raw.erc20Address === 'string' && raw.erc20Address.length >= 10
            ? raw.erc20Address
            : prev?.erc20Address,
        bep20Address:
          typeof raw.bep20Address === 'string' && raw.bep20Address.length >= 10
            ? raw.bep20Address
            : prev?.bep20Address,
        totalDepositedUsd: Math.max(prev?.totalDepositedUsd ?? 0, totalDep),
        hasDeposited: Boolean(raw.hasDeposited || prev?.hasDeposited || totalDep > 0),
        rainWagerRemainingUsd:
          rawUpdated >= (prev?.updatedAtMs ?? 0)
            ? safeNum(raw.rainWagerRemainingUsd, prev?.rainWagerRemainingUsd ?? 0)
            : prev?.rainWagerRemainingUsd ?? 0,
        rainWagerTargetUsd: Math.max(
          prev?.rainWagerTargetUsd ?? 0,
          safeNum(raw.rainWagerTargetUsd, 0)
        ),
        bonusWagerRemainingUsd:
          rawUpdated >= (prev?.updatedAtMs ?? 0)
            ? safeNum(raw.bonusWagerRemainingUsd, prev?.bonusWagerRemainingUsd ?? 0)
            : prev?.bonusWagerRemainingUsd ?? 0,
        bonusWagerTargetUsd: Math.max(
          prev?.bonusWagerTargetUsd ?? 0,
          safeNum(raw.bonusWagerTargetUsd, 0)
        ),
        wagerCompletedUsd: Math.max(prev?.wagerCompletedUsd ?? 0, wagerDone),
        wagerLedger:
          parsedLedger.length >= (prev?.wagerLedger?.length || 0)
            ? parsedLedger.slice(-600)
            : prev?.wagerLedger || [],
        wagerMilestones:
          parsedMilestones.length >= (prev?.wagerMilestones?.length || 0)
            ? parsedMilestones.slice(0, 40)
            : prev?.wagerMilestones || [],
        rainBypassRequirements: Boolean(raw.rainBypassRequirements || prev?.rainBypassRequirements),
        clientSeed:
          typeof raw.clientSeed === 'string' && raw.clientSeed.trim()
            ? raw.clientSeed.trim()
            : prev?.clientSeed,
        nonce: Math.max(prev?.nonce ?? 0, Math.trunc(safeNum(raw.nonce, 0))),
        kycStatus,
        twoFactorEnabled: Boolean(raw.twoFactorEnabled || prev?.twoFactorEnabled),
        theme:
          raw.theme === 'light' || prev?.theme === 'light' ? 'light' : 'dark',
        createdAtMs: Math.min(prev?.createdAtMs ?? rawCreated, rawCreated),
        updatedAtMs: Math.max(prev?.updatedAtMs ?? 0, rawUpdated),
      };

      combinedByEmail.set(emailRaw, next);
    };

    for (const r of rawAdminUsers) ingestRawUser(r, 'admin_users');
    for (const r of rawPlayers) ingestRawUser(r, 'players');

    const idRemap = new Map<string, string>();
    let createdUsers = 0;
    let restoredUsers = 0;

    const ensureUniqueUsername = (desired: string, currentUserId?: string): string => {
      const clean = desired.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) || 'player';
      const base = clean.length >= 3 ? clean : `${clean}123`.slice(0, 20);
      const owner = store.usernameIndex[base.toLowerCase()];
      if (!owner || owner === currentUserId) return base;
      for (let i = 1; i <= 50; i++) {
        const candidate = `${base.slice(0, 16)}_${i}`;
        const cOwner = store.usernameIndex[candidate.toLowerCase()];
        if (!cOwner || cOwner === currentUserId) return candidate;
      }
      return `usr_${crypto.randomBytes(3).toString('hex')}`;
    };

    const firebaseUidInUse = (uid: string, ignoreUserId?: string): boolean => {
      return Object.values(store.users).some(
        (u) => u.firebaseUid === uid && u.id !== ignoreUserId
      );
    };

    for (const leg of combinedByEmail.values()) {
      const existingByEmailId = store.emailIndex[leg.email];
      const existingByUid = leg.firebaseUid
        ? Object.values(store.users).find((u) => u.firebaseUid === leg.firebaseUid)?.id
        : undefined;
      const existingById = leg.idCandidates.find((cid) => Boolean(store.users[cid]));
      const existingId = existingByEmailId || existingByUid || existingById;
      const existing = existingId ? store.users[existingId] : undefined;

      if (existing) {
        for (const cid of leg.idCandidates) {
          idRemap.set(cid, existing.id);
        }
        idRemap.set(existing.id, existing.id);

        const isEmptyPgRow =
          (existing.totalDepositedUsd || 0) === 0 &&
          (existing.wagerCompletedUsd || 0) === 0 &&
          (existing.balances?.USDT || 0) === 0 &&
          (existing.rainBalanceUsdt || 0) === 0 &&
          (existing.bonusBalanceUsdt || 0) === 0;

        if (mode === 'overwrite' || isEmptyPgRow) {
          const prevUsernameLower = existing.username.toLowerCase();
          const nextUsername = ensureUniqueUsername(leg.username, existing.id);
          if (nextUsername.toLowerCase() !== prevUsernameLower) {
            delete store.usernameIndex[prevUsernameLower];
            existing.username = nextUsername;
            store.usernameIndex[nextUsername.toLowerCase()] = existing.id;
          }

          if (leg.firebaseUid && !firebaseUidInUse(leg.firebaseUid, existing.id)) {
            existing.firebaseUid = leg.firebaseUid;
          }
          if (leg.avatarUrl) existing.avatarUrl = leg.avatarUrl;
          if (leg.passwordHash && !existing.passwordHash) existing.passwordHash = leg.passwordHash;
          if (leg.browserRestoreHash && !existing.browserRestoreHash) {
            existing.browserRestoreHash = leg.browserRestoreHash;
          }
          existing.isAdmin = existing.email.toLowerCase() === ADMIN_EMAIL;
          existing.suspended = leg.suspended;
          existing.suspensionReason = leg.suspensionReason;
          existing.balances = { USDT: roundCrypto('USDT', leg.balanceUsdt) };
          existing.rainBalanceUsdt = roundCrypto('USDT', leg.rainBalanceUsdt);
          existing.bonusBalanceUsdt = roundCrypto('USDT', leg.bonusBalanceUsdt);
          if (leg.erc20Address || leg.bep20Address) {
            existing.depositAddresses = {
              ERC20: leg.erc20Address || existing.depositAddresses.ERC20,
              BEP20: leg.bep20Address || existing.depositAddresses.BEP20,
            };
          }
          existing.totalDepositedUsd = leg.totalDepositedUsd;
          existing.hasDeposited = leg.hasDeposited;
          existing.rainWagerRemainingUsd = leg.rainWagerRemainingUsd;
          existing.rainWagerTargetUsd = leg.rainWagerTargetUsd;
          existing.bonusWagerRemainingUsd = leg.bonusWagerRemainingUsd;
          existing.bonusWagerTargetUsd = leg.bonusWagerTargetUsd;
          existing.wagerCompletedUsd = leg.wagerCompletedUsd;
          existing.wagerLedger = leg.wagerLedger;
          existing.wagerMilestones = leg.wagerMilestones;
          existing.rainBypassRequirements = leg.rainBypassRequirements;
          existing.kyc = {
            ...existing.kyc,
            status: leg.kycStatus,
          };
          existing.twoFactor = {
            ...existing.twoFactor,
            enabled: existing.twoFactor.enabled || leg.twoFactorEnabled,
          };
          if (leg.clientSeed) existing.fairness.clientSeed = leg.clientSeed;
          if (leg.nonce > (existing.fairness.nonce || 0)) existing.fairness.nonce = leg.nonce;
          existing.theme = leg.theme;
          if (leg.createdAtMs > 0 && leg.createdAtMs < existing.createdAt) {
            existing.createdAt = leg.createdAtMs;
          }
          existing.lastActiveAt = Math.max(existing.lastActiveAt, leg.updatedAtMs || Date.now());
          await upsertUserDb(existing);
          restoredUsers += 1;
        }
      } else {
        const preferredId = leg.idCandidates.find(
          (c) => c.startsWith('usr_') && !store.users[c]
        );
        const newId = preferredId || `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const uniqueUsername = ensureUniqueUsername(leg.username);
        const serverSeed = generateServerSeed();
        const addrs =
          leg.erc20Address && leg.bep20Address
            ? { ERC20: leg.erc20Address, BEP20: leg.bep20Address }
            : generateDepositAddresses(newId);

        const newUser: UserRecord = {
          id: newId,
          username: uniqueUsername,
          avatarUrl: leg.avatarUrl,
          email: leg.email,
          authMethod: leg.authMethod,
          firebaseUid:
            leg.firebaseUid && !firebaseUidInUse(leg.firebaseUid) ? leg.firebaseUid : undefined,
          passwordHash: leg.passwordHash,
          browserRestoreHash: leg.browserRestoreHash,
          isAdmin: leg.email === ADMIN_EMAIL,
          suspended: leg.suspended,
          suspensionReason: leg.suspensionReason,
          balances: { USDT: roundCrypto('USDT', leg.balanceUsdt) },
          rainBalanceUsdt: roundCrypto('USDT', leg.rainBalanceUsdt),
          bonusBalanceUsdt: roundCrypto('USDT', leg.bonusBalanceUsdt),
          depositAddresses: addrs,
          totalDepositedUsd: leg.totalDepositedUsd,
          hasDeposited: leg.hasDeposited,
          depositWagerRemainingUsd: 0,
          rainWagerRemainingUsd: leg.rainWagerRemainingUsd,
          rainWagerTargetUsd: leg.rainWagerTargetUsd,
          bonusWagerRemainingUsd: leg.bonusWagerRemainingUsd,
          bonusWagerTargetUsd: leg.bonusWagerTargetUsd,
          wagerCompletedUsd: leg.wagerCompletedUsd,
          wagerLedger: leg.wagerLedger,
          rainBypassRequirements: leg.rainBypassRequirements,
          wagerMilestones: leg.wagerMilestones,
          kyc: { status: leg.kycStatus },
          twoFactor: {
            enabled: leg.twoFactorEnabled,
            recoveryCodeHashes: [],
          },
          fairness: {
            serverSeed,
            serverSeedHash: sha256Hex(serverSeed),
            clientSeed: leg.clientSeed || generateClientSeed(),
            nonce: leg.nonce,
            history: [],
          },
          theme: leg.theme,
          createdAt: leg.createdAtMs || Date.now(),
          lastActiveAt: leg.updatedAtMs || leg.createdAtMs || Date.now(),
        };

        store.users[newId] = newUser;
        store.emailIndex[newUser.email] = newId;
        store.usernameIndex[newUser.username.toLowerCase()] = newId;
        for (const cid of leg.idCandidates) {
          idRemap.set(cid, newId);
        }
        idRemap.set(newId, newId);
        await upsertUserDb(newUser);
        createdUsers += 1;
      }
    }

    // 2. Transactions (/admin_transactions + /players/{uid}/transactions)
    const rawTxs = [
      ...(Array.isArray(body.adminTransactions) ? body.adminTransactions : []),
      ...(Array.isArray(body.playerTransactions) ? body.playerTransactions : []),
    ];
    const txById = new Map<string, TransactionRecord>();
    for (const t of rawTxs) {
      const txId = String(t.id || t._docId || '').trim();
      const rawUid = String(t.userId || t._parentUid || t.playerId || '').trim();
      const mappedUid = idRemap.get(rawUid) || (store.users[rawUid] ? rawUid : '');
      if (!txId || !mappedUid || !store.users[mappedUid]) continue;

      const statusVal = t.status;
      const status: TransactionStatus | undefined =
        statusVal === 'pending' || statusVal === 'approved' || statusVal === 'rejected'
          ? statusVal
          : undefined;
      const walletVal = t.walletType;
      const walletType: WalletType | undefined =
        walletVal === 'main' || walletVal === 'rain' || walletVal === 'bonus'
          ? walletVal
          : undefined;

      txById.set(txId, {
        id: txId,
        userId: mappedUid,
        type: (typeof t.type === 'string' ? t.type : 'deposit') as TransactionRecord['type'],
        currency: 'USDT',
        network: typeof t.network === 'string' ? t.network : undefined,
        walletType,
        amount: safeNum(t.amount, 0),
        usdValue: safeNum(t.usdValue, Math.abs(safeNum(t.amount, 0))),
        details: typeof t.details === 'string' ? t.details.slice(0, 500) : '',
        status,
        address: typeof t.address === 'string' ? t.address : undefined,
        txHash: typeof t.txHash === 'string' ? t.txHash : undefined,
        reviewedAt: typeof t.reviewedAtMs === 'number' ? t.reviewedAtMs : undefined,
        reviewedBy: typeof t.reviewedBy === 'string' ? t.reviewedBy : undefined,
        adminNote: typeof t.adminNote === 'string' ? t.adminNote : undefined,
        createdAt: safeNum(t.createdAtMs, Date.now()),
      });
    }

    let importedTxs = 0;
    const existingTxIds = new Set(store.transactions.map((x) => x.id));
    for (const tx of txById.values()) {
      if (!existingTxIds.has(tx.id) || mode === 'overwrite') {
        await upsertTransactionDb(tx);
        if (!existingTxIds.has(tx.id)) {
          store.transactions.push(tx);
          existingTxIds.add(tx.id);
        } else {
          const idx = store.transactions.findIndex((x) => x.id === tx.id);
          if (idx >= 0) store.transactions[idx] = tx;
        }
        importedTxs += 1;
      }
    }
    store.transactions.sort((a, b) => b.createdAt - a.createdAt);

    // 3. Recent Bets
    const rawBets = Array.isArray(body.recentBets) ? body.recentBets : [];
    const existingBetIds = new Set(store.bets.map((b) => b.id));
    let importedBets = 0;
    for (const b of rawBets) {
      const betId = String(b.id || b._docId || '').trim();
      const rawUid = String(b.userId || '').trim();
      const mappedUid = idRemap.get(rawUid) || (store.users[rawUid] ? rawUid : '');
      if (!betId || !mappedUid || !store.users[mappedUid]) continue;

      const gameData =
        b.gameData && typeof b.gameData === 'object'
          ? (b.gameData as Record<string, unknown>)
          : safeJsonParse<Record<string, unknown>>(b.gameDataJson, {});

      const bet: BetRecord = {
        id: betId,
        userId: mappedUid,
        username:
          typeof b.username === 'string' && b.username.trim()
            ? b.username.trim()
            : store.users[mappedUid].username,
        avatarUrl: typeof b.avatarUrl === 'string' ? b.avatarUrl : store.users[mappedUid].avatarUrl,
        game: (typeof b.game === 'string' ? b.game : 'dice') as GameType,
        currency: 'USDT',
        walletType:
          b.walletType === 'rain' || b.walletType === 'bonus' ? b.walletType : 'main',
        betAmount: safeNum(b.betAmount, 0),
        betUsd: safeNum(b.betUsd, safeNum(b.betAmount, 0)),
        multiplier: safeNum(b.multiplier, 0),
        payoutAmount: safeNum(b.payoutAmount, 0),
        payoutUsd: safeNum(b.payoutUsd, safeNum(b.payoutAmount, 0)),
        profitAmount: safeNum(b.profitAmount, 0),
        won: Boolean(b.won),
        summary: typeof b.summary === 'string' ? b.summary : '',
        serverSeedHash: typeof b.serverSeedHash === 'string' ? b.serverSeedHash : '',
        serverSeedRevealed:
          typeof b.serverSeedRevealed === 'string' ? b.serverSeedRevealed : undefined,
        clientSeed: typeof b.clientSeed === 'string' ? b.clientSeed : '',
        nonce: Math.trunc(safeNum(b.nonce, 0)),
        gameData,
        createdAt: safeNum(b.createdAtMs, Date.now()),
      };

      if (!existingBetIds.has(bet.id) || mode === 'overwrite') {
        await upsertBetDb(bet);
        if (!existingBetIds.has(bet.id)) {
          store.bets.push(bet);
          existingBetIds.add(bet.id);
        }
        importedBets += 1;
      }
    }
    store.bets.sort((a, b) => b.createdAt - a.createdAt);
    if (store.bets.length > 200) store.bets = store.bets.slice(0, 200);

    // 4. Support Messages
    const rawSupport = Array.isArray(body.supportMessages) ? body.supportMessages : [];
    const existingSupIds = new Set(store.supportMessages.map((m) => m.id));
    let importedSupport = 0;
    for (const m of rawSupport) {
      const msgId = String(m.id || m._docId || '').trim();
      const rawUid = String(m.userId || m._parentUid || m.playerId || '').trim();
      const mappedUid = idRemap.get(rawUid) || (store.users[rawUid] ? rawUid : rawUid);
      if (!msgId || !mappedUid) continue;
      const msg: SupportMessage = {
        id: msgId,
        userId: mappedUid,
        username:
          typeof m.username === 'string' && m.username.trim()
            ? m.username.trim()
            : store.users[mappedUid]?.username || 'Player',
        avatarUrl: typeof m.avatarUrl === 'string' ? m.avatarUrl : undefined,
        senderRole: m.senderRole === 'admin' ? 'admin' : 'user',
        senderName:
          typeof m.senderName === 'string' && m.senderName.trim() ? m.senderName.trim() : 'Player',
        text: typeof m.text === 'string' ? m.text : '',
        readByAdmin: Boolean(m.readByAdmin),
        readByUser: Boolean(m.readByUser),
        createdAt: safeNum(m.createdAtMs, Date.now()),
      };
      if (!msg.text) continue;
      if (!existingSupIds.has(msg.id) || mode === 'overwrite') {
        await upsertSupportMessageDb(msg);
        if (!existingSupIds.has(msg.id)) {
          store.supportMessages.push(msg);
          existingSupIds.add(msg.id);
        }
        importedSupport += 1;
      }
    }
    store.supportMessages.sort((a, b) => a.createdAt - b.createdAt);

    // 5. Chat Messages
    const rawChat = Array.isArray(body.chatMessages) ? body.chatMessages : [];
    const existingChatIds = new Set(store.chatMessages.map((m) => m.id));
    let importedChat = 0;
    for (const m of rawChat) {
      const msgId = String(m.id || m._docId || '').trim();
      const rawUid = String(m.userId || '').trim();
      const mappedUid = idRemap.get(rawUid) || rawUid || 'system';
      if (!msgId || typeof m.text !== 'string' || !m.text.trim()) continue;
      const meta =
        m.meta && typeof m.meta === 'object'
          ? (m.meta as Record<string, unknown>)
          : safeJsonParse<Record<string, unknown> | undefined>(m.metaJson, undefined);
      const chatMsg: ChatMessage = {
        id: msgId,
        userId: mappedUid,
        username: typeof m.username === 'string' && m.username.trim() ? m.username.trim() : 'Player',
        avatarUrl: typeof m.avatarUrl === 'string' ? m.avatarUrl : undefined,
        isAdmin: Boolean(m.isAdmin),
        type: (typeof m.type === 'string' ? m.type : 'user') as ChatMessage['type'],
        text: m.text.trim().slice(0, 600),
        meta,
        createdAt: safeNum(m.createdAtMs, Date.now()),
      };
      if (!existingChatIds.has(chatMsg.id)) {
        await upsertChatMessageDb(chatMsg);
        store.chatMessages.push(chatMsg);
        existingChatIds.add(chatMsg.id);
        importedChat += 1;
      }
    }
    store.chatMessages.sort((a, b) => a.createdAt - b.createdAt);
    if (store.chatMessages.length > 200) {
      store.chatMessages = store.chatMessages.slice(-200);
    }

    // 6. Bots
    const rawBots = Array.isArray(body.bots) ? body.bots : [];
    let importedBots = 0;
    for (const b of rawBots) {
      const botId = String(b.id || b._docId || '').trim();
      const username = typeof b.username === 'string' ? b.username.trim() : '';
      if (!botId || !username) continue;
      const bot: BotUserRecord = {
        id: botId,
        username,
        avatarUrl: typeof b.avatarUrl === 'string' ? b.avatarUrl : pickRandomBotAvatar(),
        rainAmountUsd: safeNum(b.rainAmountUsd, 0),
        chatEnabled: b.chatEnabled !== false,
        rainEnabled: b.rainEnabled !== false,
        customPhrases: Array.isArray(b.customPhrases)
          ? b.customPhrases.filter((p): p is string => typeof p === 'string')
          : undefined,
        createdAt: safeNum(b.createdAtMs, Date.now()),
      };
      if (!store.bots[bot.id] || mode === 'overwrite') {
        store.bots[bot.id] = bot;
        await upsertBotDb(bot);
        importedBots += 1;
      }
    }

    // 7. Promo Banners
    const rawBanners = Array.isArray(body.promoBanners) ? body.promoBanners : [];
    let importedBanners = 0;
    for (const b of rawBanners) {
      const id = String(b.id || b._docId || '').trim();
      const title = typeof b.title === 'string' ? b.title.trim() : '';
      if (!id || !title) continue;
      const banner: PromoBannerConfig = {
        id,
        enabled: b.enabled !== false,
        badge: typeof b.badge === 'string' ? b.badge : 'PROMO',
        title,
        subtitle: typeof b.subtitle === 'string' ? b.subtitle : '',
        ctaText: typeof b.ctaText === 'string' ? b.ctaText : 'Deposit Now',
        ctaTarget:
          b.ctaTarget === 'rain' || b.ctaTarget === 'games' ? b.ctaTarget : 'wallet',
        accentColor:
          b.accentColor === 'amber'
            ? 'amber'
            : b.accentColor === 'aurora'
              ? 'aurora'
              : 'emerald',
        createdAt: safeNum(b.createdAtMs, Date.now()),
        updatedAt: Date.now(),
      };
      const idx = store.promoBanners.findIndex((x) => x.id === id);
      if (idx === -1 || mode === 'overwrite') {
        await upsertPromoBannerDb(banner);
        if (idx === -1) store.promoBanners.push(banner);
        else store.promoBanners[idx] = banner;
        importedBanners += 1;
      }
    }

    // 8. Deposit Currencies
    const rawCurs = Array.isArray(body.depositCurrencies) ? body.depositCurrencies : [];
    let importedCurrencies = 0;
    for (const c of rawCurs) {
      const id = String(c.id || c._docId || '').trim();
      const symbol = typeof c.symbol === 'string' ? c.symbol.trim().toUpperCase() : '';
      const address = typeof c.address === 'string' ? c.address.trim() : '';
      if (!id || !symbol || address.length < 10) continue;
      const cur: DepositCurrencyConfig = {
        id,
        symbol,
        name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : symbol,
        network: typeof c.network === 'string' && c.network.trim() ? c.network.trim() : 'ERC20',
        address,
        usdRate: Math.max(0.0001, safeNum(c.usdRate, 1)),
        minDepositUsd: Math.max(0.1, safeNum(c.minDepositUsd, 1)),
        enabled: c.enabled !== false,
        isDefault: Boolean(c.isDefault),
        createdAt: safeNum(c.createdAtMs, Date.now()),
        updatedAt: Date.now(),
      };
      const idx = store.depositCurrencies.findIndex((x) => x.id === id);
      if (idx === -1 || mode === 'overwrite') {
        await upsertDepositCurrencyDb(cur);
        if (idx === -1) store.depositCurrencies.push(cur);
        else store.depositCurrencies[idx] = cur;
        importedCurrencies += 1;
      }
    }
    store.depositCurrencies = ensureDefaultDepositCurrencies(store.depositCurrencies);

    // 9. Cash Codes
    const rawCodes = Array.isArray(body.cashCodes) ? body.cashCodes : [];
    let importedCashCodes = 0;
    for (const cc of rawCodes) {
      const rawId = String(cc.id || cc._docId || '').trim();
      const codeStr = typeof cc.code === 'string' ? cc.code.trim().toUpperCase() : '';
      if (!rawId || !codeStr) continue;
      const existingByCode = store.cashCodes.find((x) => x.code.toUpperCase() === codeStr);
      const targetId = existingByCode ? existingByCode.id : rawId;
      const parsedClaims = Array.isArray(cc.claims)
        ? (cc.claims as CashCodeClaim[])
        : safeJsonParse<CashCodeClaim[]>(cc.claimsJson, []);
      const remappedClaims = parsedClaims.map((cl) => ({
        ...cl,
        userId: idRemap.get(cl.userId) || cl.userId,
      }));
      const codeRec: CashCodeRecord = {
        id: targetId,
        code: codeStr,
        amountUsdt: safeNum(cc.amountUsdt, 1),
        maxUses: Math.max(1, Math.trunc(safeNum(cc.maxUses, 1))),
        wagerMultiplier: Math.max(0, safeNum(cc.wagerMultiplier, 0)),
        note: typeof cc.note === 'string' ? cc.note : undefined,
        enabled: cc.enabled !== false,
        expiresAt: typeof cc.expiresAtMs === 'number' ? cc.expiresAtMs : null,
        claims: remappedClaims,
        createdAt: safeNum(cc.createdAtMs, Date.now()),
        updatedAt: Date.now(),
      };
      if (!existingByCode || mode === 'overwrite') {
        await upsertCashCodeDb(codeRec);
        const idx = store.cashCodes.findIndex((x) => x.id === targetId);
        if (idx === -1) store.cashCodes.unshift(codeRec);
        else store.cashCodes[idx] = codeRec;
        importedCashCodes += 1;
      }
    }

    // 10. Platform Config & Rain State
    let importedPlatform = false;
    if (body.platformConfig && typeof body.platformConfig === 'object') {
      const pc = body.platformConfig;
      const edges = safeJsonParse<GameHouseEdges>(pc.gameHouseEdgesJson, {});
      store.rainConfig = {
        ...store.rainConfig,
        rewardPercent: safeNum(pc.rewardPercent, store.rainConfig.rewardPercent),
        minBalanceUsd: safeNum(pc.minBalanceUsd, store.rainConfig.minBalanceUsd),
        maxClaimUsd: safeNum(pc.maxClaimUsd, store.rainConfig.maxClaimUsd),
        dropIntervalMinutes: Math.trunc(
          safeNum(pc.dropIntervalMinutes, store.rainConfig.dropIntervalMinutes)
        ),
        claimWindowMinutes: Math.trunc(
          safeNum(pc.claimWindowMinutes, store.rainConfig.claimWindowMinutes)
        ),
        autoRainEnabled:
          typeof pc.autoRainEnabled === 'boolean'
            ? pc.autoRainEnabled
            : store.rainConfig.autoRainEnabled,
        wagerRainEnabled:
          typeof pc.wagerRainEnabled === 'boolean'
            ? pc.wagerRainEnabled
            : store.rainConfig.wagerRainEnabled,
        wagerRainPotUsd: safeNum(pc.wagerRainPotUsd, store.rainConfig.wagerRainPotUsd ?? 5),
        wagerRainMinWagerUsd: safeNum(
          pc.wagerRainMinWagerUsd,
          store.rainConfig.wagerRainMinWagerUsd ?? 1000
        ),
        wagerRainMinOdd: safeNum(pc.wagerRainMinOdd, store.rainConfig.wagerRainMinOdd ?? 1.2),
        wagerRainLookbackDays: Math.trunc(
          safeNum(pc.wagerRainLookbackDays, store.rainConfig.wagerRainLookbackDays ?? 7)
        ),
        wagerRainIntervalMinutes: Math.trunc(
          safeNum(pc.wagerRainIntervalMinutes, store.rainConfig.wagerRainIntervalMinutes ?? 60)
        ),
        wagerRainJoinWindowMinutes: Math.trunc(
          safeNum(
            pc.wagerRainJoinWindowMinutes,
            store.rainConfig.wagerRainJoinWindowMinutes ?? 5
          )
        ),
        gameHouseEdges: sanitizeGameHouseEdges(edges, store.rainConfig.gameHouseEdges),
      };
      importedPlatform = true;
    }

    if (body.rainState && typeof body.rainState === 'object') {
      const rs = body.rainState;
      const oldRainHist = safeJsonParse<RainRound[]>(rs.rainHistoryJson, []);
      for (const r of oldRainHist) {
        if (!r?.roundId) continue;
        await upsertRainRoundDb(r);
        if (!store.rainHistory.some((x) => x.roundId === r.roundId)) {
          store.rainHistory.push(r);
        }
      }
      store.rainHistory = store.rainHistory
        .sort((a, b) => b.startedAt - a.startedAt)
        .slice(0, 30);

      const oldWagerHist = safeJsonParse<RainRound[]>(rs.wagerRainHistoryJson, []);
      for (const r of oldWagerHist) {
        if (!r?.roundId) continue;
        await upsertRainRoundDb(r);
        if (!store.wagerRainHistory.some((x) => x.roundId === r.roundId)) {
          store.wagerRainHistory.push(r);
        }
      }
      store.wagerRainHistory = store.wagerRainHistory
        .sort((a, b) => b.startedAt - a.startedAt)
        .slice(0, 30);

      const oldCoinDrops = safeJsonParse<CoinDropRecord[]>(rs.coinDropsJson, []);
      for (const cd of oldCoinDrops) {
        if (!cd?.id) continue;
        await upsertCoinDropDb(cd);
        if (!store.coinDrops.some((x) => x.id === cd.id)) store.coinDrops.push(cd);
      }

      const oldTriviaDrops = safeJsonParse<TriviaDropRecord[]>(rs.triviaDropsJson, []);
      for (const td of oldTriviaDrops) {
        if (!td?.id) continue;
        await upsertTriviaDropDb(td);
        if (!store.triviaDrops.some((x) => x.id === td.id)) store.triviaDrops.push(td);
      }

      const oldRaces = safeJsonParse<WagerRaceRecord[]>(rs.wagerRacesJson, []);
      for (const wr of oldRaces) {
        if (!wr?.id) continue;
        await upsertWagerRaceDb(wr);
        if (!store.wagerRaces.some((x) => x.id === wr.id)) store.wagerRaces.push(wr);
      }

      if (typeof rs.pinnedChatMessageId === 'string' && rs.pinnedChatMessageId) {
        store.pinnedChatMessageId = rs.pinnedChatMessageId;
      }
      importedPlatform = true;
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'FIRESTORE_LEGACY_IMPORT',
      reason: `Imported from Firestore (${mode}): +${createdUsers} new users, ${restoredUsers} restored users, ${importedTxs} txs, ${importedBets} bets, ${importedSupport} support, ${importedCashCodes} cash codes`,
    });

    await persistPlatformStateNow();
    saveNow();
    markAdminSyncNeeded();
    broadcastRainState();
    broadcastPromoBanners();
    broadcastDepositCurrencies();
    broadcastWagerRaces();

    res.json({
      ok: true,
      imported: {
        createdUsers,
        restoredUsers,
        transactions: importedTxs,
        bets: importedBets,
        supportMessages: importedSupport,
        chatMessages: importedChat,
        bots: importedBots,
        promoBanners: importedBanners,
        depositCurrencies: importedCurrencies,
        cashCodes: importedCashCodes,
        platformRestored: importedPlatform,
      },
    });
  });

  // Manual Full Flush to Cloud SQL PostgreSQL (immediate force-save of all state)
  router.post('/admin/flush-db', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    await ensureDbLoaded();

    await persistPlatformStateNow();

    const userList = Object.values(store.users);
    for (const u of userList) {
      await upsertUserDb(u);
    }

    const botList = Object.values(store.bots);
    for (const b of botList) {
      await upsertBotDb(b);
    }

    for (const banner of store.promoBanners) {
      await upsertPromoBannerDb(banner);
    }

    for (const cur of store.depositCurrencies) {
      await upsertDepositCurrencyDb(cur);
    }

    for (const code of store.cashCodes) {
      await upsertCashCodeDb(code);
    }

    for (const drop of store.coinDrops) {
      await upsertCoinDropDb(drop);
    }

    for (const trivia of store.triviaDrops) {
      await upsertTriviaDropDb(trivia);
    }

    for (const race of store.wagerRaces) {
      await upsertWagerRaceDb(race);
    }

    const roundsMap = new Map<string, RainRound>();
    if (store.currentRainRound) roundsMap.set(store.currentRainRound.roundId, store.currentRainRound);
    for (const r of store.rainHistory) roundsMap.set(r.roundId, r);
    if (store.currentWagerRainRound) {
      roundsMap.set(store.currentWagerRainRound.roundId, store.currentWagerRainRound);
    }
    for (const r of store.wagerRainHistory) roundsMap.set(r.roundId, r);
    for (const r of roundsMap.values()) {
      await upsertRainRoundDb(r);
    }

    for (const tx of store.transactions) {
      if (store.users[tx.userId]) {
        await upsertTransactionDb(tx);
      }
    }

    for (const bet of store.bets) {
      if (store.users[bet.userId]) {
        await upsertBetDb(bet);
      }
    }

    for (const msg of store.chatMessages) {
      await upsertChatMessageDb(msg);
    }

    for (const msg of store.supportMessages) {
      await upsertSupportMessageDb(msg);
    }

    for (const [docHash, userId] of Object.entries(store.kycDocumentHashes)) {
      await upsertKycHashDb(docHash, userId);
    }

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'MANUAL_DB_FLUSH',
      reason: `Flushed ${userList.length} users, ${store.transactions.length} txs, ${store.bets.length} bets, ${store.cashCodes.length} cash codes, ${store.chatMessages.length} chat msgs to PostgreSQL`,
    });

    res.json({
      ok: true,
      savedAt: Date.now(),
      counts: {
        users: userList.length,
        transactions: store.transactions.length,
        bets: store.bets.length,
        cashCodes: store.cashCodes.length,
        bots: botList.length,
        promoBanners: store.promoBanners.length,
        depositCurrencies: store.depositCurrencies.length,
        chatMessages: store.chatMessages.length,
        supportMessages: store.supportMessages.length,
      },
    });
  });

  // =======================
  // ADMIN EMAIL ALERTS & PROMOTIONAL CAMPAIGNS
  // =======================
  router.get('/admin/emails/status', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const refresh = req.query.refresh === '1';
    const provider = await getDetailedEmailProviderStatus(refresh);
    res.json({
      provider,
      logs: (store.emailLogs || []).slice(0, 150),
    });
  });

  router.post('/admin/emails/test', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { recipientEmail } = (req.body || {}) as { recipientEmail?: string };
    const cleanEmail = (recipientEmail || admin.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(cleanEmail)) {
      res.status(400).json({ error: 'Enter a valid recipient email address.' });
      return;
    }

    const result = await sendTestEmail(cleanEmail);
    await appendAdminLog({
      adminEmail: admin.email,
      action: 'SEND_TEST_EMAIL',
      reason: `${cleanEmail} -> ${result.status} (${result.provider})`,
    });
    res.json({
      ok: true,
      ...result,
      providerInfo: getEmailProviderStatus(),
      logs: (store.emailLogs || []).slice(0, 150),
    });
  });

  router.post('/admin/emails/send-promotion', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { badge, subject, headline, message, promoCode, ctaLabel, audience } =
      (req.body || {}) as {
        badge?: string;
        subject?: string;
        headline?: string;
        message?: string;
        promoCode?: string;
        ctaLabel?: string;
        audience?: 'all' | 'deposited' | 'no_deposit';
      };

    const cleanSubject = (subject || '').trim().slice(0, 140);
    const cleanHeadline = (headline || '').trim().slice(0, 140);
    const cleanMessage = (message || '').trim().slice(0, 2000);
    const cleanBadge = (badge || 'PROMOTION').trim().slice(0, 40) || 'PROMOTION';
    const cleanCode = (promoCode || '').trim().toUpperCase().slice(0, 32) || undefined;
    const cleanCta = (ctaLabel || '').trim().slice(0, 40) || undefined;
    const cleanAudience: 'all' | 'deposited' | 'no_deposit' =
      audience === 'deposited' || audience === 'no_deposit' ? audience : 'all';

    if (!cleanSubject || !cleanHeadline || !cleanMessage) {
      res.status(400).json({ error: 'Subject, headline, and message body are required.' });
      return;
    }

    const summary = await sendPromotionEmailBroadcast({
      badge: cleanBadge,
      subject: cleanSubject,
      headline: cleanHeadline,
      message: cleanMessage,
      promoCode: cleanCode,
      ctaLabel: cleanCta,
      audience: cleanAudience,
    });

    await appendAdminLog({
      adminEmail: admin.email,
      action: 'SEND_PROMO_EMAIL_BLAST',
      reason: `"${cleanSubject}" (${cleanAudience}) -> ${summary.sent} sent, ${summary.queuedNoProvider} queued, ${summary.skippedOptOut} skipped`,
    });

    res.json({
      ok: true,
      summary,
      providerInfo: getEmailProviderStatus(),
      logs: (store.emailLogs || []).slice(0, 150),
    });
  });

  return router;
}
