import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import QRCode from 'qrcode';
import {
  DEFAULT_USDT_DEPOSIT_ADDRESS,
  generateBase32Secret,
  generateRecoveryCodes,
  hashPassword,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  verifyTotpCode,
} from './cryptoUtils.ts';
import { verifyFirebaseGoogleToken } from './firebaseAdmin.ts';
import { fetchPlayerFromFirestoreAsUser, type FirestorePlayerRecord } from './firestoreRest.ts';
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
  pickTowerColumn,
  playBaccarat,
  playDice,
  playKeno,
  playLimbo,
  revealMinesTile,
  rotateServerSeed,
  startBlackjack,
  startMines,
  startTower,
} from './gamesEngine.ts';
import {
  broadcastBet,
  broadcastChatMessage,
  broadcastChatPin,
  broadcastChatRemoved,
  broadcastDepositCurrencies,
  broadcastOnlineCount,
  broadcastProfileUpdated,
  broadcastPromoBanners,
  broadcastRainState,
  closeRainRound,
  closeTriviaDrop,
  closeWagerRainRound,
  createCoinDrop,
  createTriviaDrop,
  getOnlineUserCount,
  joinCoinDropForUser,
  joinRainForBot,
  joinRainForUser,
  joinWagerRainForUser,
  notifyAdminTransactionRequest,
  notifyAdminWalletQueueChanged,
  notifyUserTransactionEvent,
  notifyUserWalletUpdated,
  postBotChatMessage,
  sendSupportMessageWs,
  settleCoinDrop,
  startRainRound,
  startWagerRainRound,
  submitTriviaAnswerForUser,
} from './rainEngine.ts';
import {
  ADMIN_EMAIL,
  DEFAULT_USDT_BEP20_ID,
  DEFAULT_USDT_ERC20_ID,
  SERVER_BOOT_ID,
  addWalletWagerRequirement,
  createUserRecord,
  currencyToUsd,
  ensureDefaultDepositCurrencies,
  getPinnedChatMessage,
  getUsdValue,
  markAdminSyncNeeded,
  pickRandomBotAvatar,
  recordTransaction,
  roundCrypto,
  sanitizeTriviaForClient,
  sanitizeUserForClient,
  saveNow,
  store,
  usdToCurrency,
} from './store.ts';
import type {
  BotUserRecord,
  CashCodeRecord,
  Currency,
  DepositCurrencyConfig,
  KenoRisk,
  KycStatus,
  PromoBannerConfig,
  RainType,
  SupportMessage,
  TowerDifficulty,
  TransactionRecord,
  UsdtNetwork,
  UserRecord,
  WalletType,
} from './types.ts';

interface AuthedRequest extends Request {
  authUser?: UserRecord;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.stage !== 'full') {
    res.status(401).json({ error: 'Invalid or expired session.' });
    return;
  }
  const user = store.users[payload.userId];
  if (!user) {
    res.status(401).json({ error: 'User account not found.' });
    return;
  }
  user.lastActiveAt = Date.now();
  req.authUser = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    const user = req.authUser!;
    if (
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

const RESERVED_USERNAMES = new Set(['admin', 'rainbot', 'system', 'valence']);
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

  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const p = req.path || '';
      const skipSync =
        p === '/admin/hydrate' ||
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

  router.get('/bootstrap', (req: AuthedRequest, res: Response) => {
    const token = extractBearerToken(req);
    let currentUser: ReturnType<typeof sanitizeUserForClient> | null = null;
    if (token) {
      const payload = verifySessionToken(token);
      if (payload && payload.stage === 'full' && store.users[payload.userId]) {
        currentUser = sanitizeUserForClient(store.users[payload.userId]);
      }
    }
    res.json({
      user: currentUser,
      rainConfig: store.rainConfig,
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
      chatMessages: store.chatMessages.slice(-80),
      pinnedChatMessage: getPinnedChatMessage(),
      recentBets: store.bets.slice(0, 40),
      onlineCount: getOnlineUserCount(),
      serverBootId: SERVER_BOOT_ID,
      serverStats: {
        userCount: Object.keys(store.users).length,
        bannerCount: store.promoBanners.length,
        botCount: Object.keys(store.bots || {}).length,
      },
    });
  });

  // =======================
  // AUTHENTICATION
  // =======================
  function applyFirestoreRecordToUser(user: UserRecord, fsPlayer: FirestorePlayerRecord) {
    if (
      fsPlayer.avatarUrl &&
      SAFE_AVATAR_DATA_URL_RE.test(fsPlayer.avatarUrl) &&
      fsPlayer.avatarUrl.length <= MAX_AVATAR_DATA_URL_LENGTH
    ) {
      user.avatarUrl = fsPlayer.avatarUrl;
    }
    user.firebaseUid = fsPlayer.uid || user.firebaseUid;
    user.balances.USDT = roundCrypto('USDT', Math.min(10_000_000, Math.max(0, fsPlayer.balanceUsdt || 0)));
    user.rainBalanceUsdt = roundCrypto(
      'USDT',
      Math.min(10_000_000, Math.max(0, fsPlayer.rainBalanceUsdt || 0))
    );
    user.bonusBalanceUsdt = roundCrypto(
      'USDT',
      Math.min(10_000_000, Math.max(0, fsPlayer.bonusBalanceUsdt || 0))
    );
    user.totalDepositedUsd = Math.min(100_000_000, Math.max(0, Number(fsPlayer.totalDepositedUsd || 0)));
    user.hasDeposited = Boolean(fsPlayer.hasDeposited || user.totalDepositedUsd > 0);
    user.rainWagerRemainingUsd = Math.min(
      10_000_000,
      Math.max(0, Number(fsPlayer.rainWagerRemainingUsd || 0))
    );
    user.rainWagerTargetUsd = Math.max(
      user.rainWagerRemainingUsd,
      Math.min(10_000_000, Math.max(0, Number(fsPlayer.rainWagerTargetUsd || 0)))
    );
    user.bonusWagerRemainingUsd = Math.min(
      10_000_000,
      Math.max(0, Number(fsPlayer.bonusWagerRemainingUsd || 0))
    );
    user.bonusWagerTargetUsd = Math.max(
      user.bonusWagerRemainingUsd,
      Math.min(10_000_000, Math.max(0, Number(fsPlayer.bonusWagerTargetUsd || 0)))
    );
    user.wagerCompletedUsd = Math.min(100_000_000, Math.max(0, Number(fsPlayer.wagerCompletedUsd || 0)));

    if (fsPlayer.erc20Address && fsPlayer.erc20Address.length >= 10) {
      user.depositAddresses.ERC20 = fsPlayer.erc20Address.slice(0, 140);
    }
    if (fsPlayer.bep20Address && fsPlayer.bep20Address.length >= 10) {
      user.depositAddresses.BEP20 = fsPlayer.bep20Address.slice(0, 140);
    }
    if (fsPlayer.clientSeed && fsPlayer.clientSeed.length >= 1 && fsPlayer.clientSeed.length <= 64) {
      user.fairness.clientSeed = fsPlayer.clientSeed;
    }
    if (typeof fsPlayer.nonce === 'number' && fsPlayer.nonce >= 0) {
      user.fairness.nonce = Math.round(fsPlayer.nonce);
    }
    if (fsPlayer.kycStatus === 'verified' || fsPlayer.kycStatus === 'rejected') {
      user.kyc.status = fsPlayer.kycStatus;
    }
    if (fsPlayer.suspended && !user.isAdmin) {
      user.suspended = true;
      if (fsPlayer.suspensionReason) user.suspensionReason = fsPlayer.suspensionReason;
    }
    if (
      typeof fsPlayer.createdAtMs === 'number' &&
      fsPlayer.createdAtMs >= 1_600_000_000_000 &&
      fsPlayer.createdAtMs <= Date.now()
    ) {
      user.createdAt = fsPlayer.createdAtMs;
    }

    if (Array.isArray(fsPlayer.transactions) && fsPlayer.transactions.length > 0) {
      const existingTxIds = new Set(store.transactions.map((t) => t.id));
      for (const t of fsPlayer.transactions.slice(0, 150)) {
        if (!t || !t.id || existingTxIds.has(t.id)) continue;
        store.transactions.push({
          ...t,
          userId: user.id,
        });
        existingTxIds.add(t.id);
      }
      store.transactions.sort((a, b) => b.createdAt - a.createdAt);
    }
  }

  async function findOrRestoreFirebaseUser(params: {
    uid: string;
    email: string;
    authMethod: 'local' | 'google';
    displayName?: string;
    idToken: string;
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
      // If server holds an empty shell while Firestore has player data, restore from Firestore
      if (
        user.balances.USDT === 0 &&
        (user.rainBalanceUsdt || 0) === 0 &&
        user.bonusBalanceUsdt === 0 &&
        user.totalDepositedUsd === 0 &&
        (user.wagerCompletedUsd || 0) === 0
      ) {
        const fsPlayer = await fetchPlayerFromFirestoreAsUser(params.uid, params.idToken).catch(
          () => null
        );
        if (fsPlayer) {
          applyFirestoreRecordToUser(user, fsPlayer);
        }
      }
      user.lastActiveAt = Date.now();
      saveNow();
      return user;
    }

    const fsPlayer = await fetchPlayerFromFirestoreAsUser(params.uid, params.idToken).catch(
      () => null
    );
    const preferredRaw = (
      fsPlayer?.username ||
      params.displayName ||
      cleanEmail.split('@')[0] ||
      'player'
    )
      .replace(/[^a-zA-Z0-9_]/g, '')
      .slice(0, 16);
    const baseName = preferredRaw || 'player';
    let candidate = baseName.length >= 3 ? baseName : `user_${baseName}`;
    let suffix = 1;
    while (validateUsernameChoice(candidate) !== null) {
      candidate = `${baseName.slice(0, 15)}${suffix++}`;
    }

    const safeId =
      fsPlayer?.id && /^[a-zA-Z0-9_-]{4,64}$/.test(fsPlayer.id) && !store.users[fsPlayer.id]
        ? fsPlayer.id
        : undefined;

    user = createUserRecord({
      id: safeId,
      username: candidate,
      email: cleanEmail,
      authMethod: params.authMethod,
      firebaseUid: params.uid,
      passwordHash: params.passwordHashIfLocal,
      isAdmin: params.isAdmin,
    });

    if (fsPlayer) {
      applyFirestoreRecordToUser(user, fsPlayer);
      saveNow();
    }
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

      const token = signSessionToken({
        userId: user.id,
        email: user.email,
        authMethod: 'local',
        isAdmin: false,
        stage: 'full',
      });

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

      // If container restarted and store.users is empty, verify Firebase ID token & restore directly from Firestore
      if (!user && idToken && decodedUid && decodedEmail) {
        user = await findOrRestoreFirebaseUser({
          uid: decodedUid,
          email: decodedEmail,
          authMethod: 'local',
          idToken,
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
        // Firebase Auth already verified the email/password on the client
        user.passwordHash = hashPassword(password);
        user.firebaseUid = decodedUid;
        passwordVerified = true;
        saveNow();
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
        saveNow();
      }

      if (user.twoFactor.enabled) {
        const tempToken = signSessionToken(
          {
            userId: user.id,
            email: user.email,
            authMethod: user.authMethod,
            isAdmin: false,
            stage: 'pending_2fa',
          },
          5 * 60_000
        );
        res.json({ requires2FA: true, tempToken });
        return;
      }

      const token = signSessionToken({
        userId: user.id,
        email: user.email,
        authMethod: user.authMethod,
        isAdmin: false,
        stage: 'full',
      });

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
        idToken,
        isAdmin,
      });

      if (user.suspended && !isAdmin) {
        res.status(403).json({
          error: `Account suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
        });
        return;
      }

      if (user.twoFactor.enabled) {
        const tempToken = signSessionToken(
          {
            userId: user.id,
            email: user.email,
            authMethod: 'google',
            isAdmin,
            stage: 'pending_2fa',
          },
          5 * 60_000
        );
        res.json({ requires2FA: true, tempToken });
        return;
      }

      const token = signSessionToken({
        userId: user.id,
        email: user.email,
        authMethod: 'google',
        isAdmin,
        stage: 'full',
      });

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
        idToken,
        isAdmin,
      });

      if (user.suspended && !isAdmin) {
        res.status(403).json({
          error: `Account suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
        });
        return;
      }

      const token = signSessionToken({
        userId: user.id,
        email: user.email,
        authMethod: user.authMethod,
        isAdmin,
        stage: 'full',
      });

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

  router.post('/auth/verify-2fa', (req: Request, res: Response) => {
    const { tempToken, code } = req.body as { tempToken?: string; code?: string };
    const payload = verifySessionToken(tempToken || '');
    if (!payload || payload.stage !== 'pending_2fa') {
      res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
      return;
    }
    const user = store.users[payload.userId];
    if (!user || !user.twoFactor.enabled) {
      res.status(400).json({ error: '2FA is not active on this account.' });
      return;
    }
    if (!consumeTotpOrRecovery(user, code || '')) {
      res.status(401).json({ error: 'Invalid 2FA or recovery code.' });
      return;
    }

    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      authMethod: user.authMethod,
      isAdmin: user.isAdmin && user.email.toLowerCase() === ADMIN_EMAIL && user.authMethod === 'google',
      stage: 'full',
    });

    res.json({
      token,
      user: sanitizeUserForClient(user),
      transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
    });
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
      error: 'Asset swap removed. Valence operates exclusively on USDT (ERC20 / BEP20).',
    });
  });

  router.post('/wallet/transfer-rain', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }
    if (
      user.activeMines?.walletType === 'rain' ||
      user.activeTower?.walletType === 'rain' ||
      user.activeBlackjack?.walletType === 'rain'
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
    recordTransaction(
      user.id,
      'rain_unlock',
      'USDT',
      transferAmt,
      `Transferred ${transferAmt.toFixed(4)} USDT from Rain Wallet to Main Wallet`,
      { walletType: 'main' }
    );
    saveNow();
    notifyUserWalletUpdated(user.id);

    res.json({
      user: sanitizeUserForClient(user),
      transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
    });
  });

  router.post('/wallet/transfer-bonus', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }
    if (
      user.activeMines?.walletType === 'bonus' ||
      user.activeTower?.walletType === 'bonus' ||
      user.activeBlackjack?.walletType === 'bonus'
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
    recordTransaction(
      user.id,
      'bonus_unlock',
      'USDT',
      transferAmt,
      `Transferred ${transferAmt.toFixed(4)} USDT from Bonus Wallet to Main Wallet`,
      { walletType: 'main' }
    );
    saveNow();
    notifyUserWalletUpdated(user.id);

    res.json({
      user: sanitizeUserForClient(user),
      transactions: store.transactions.filter((t) => t.userId === user.id).slice(0, 250),
    });
  });

  router.post('/wallet/withdraw', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Account is suspended.' });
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
      `USDT (${cleanNetwork}) withdrawal pending admin approval (5–20 mins · No KYC): ${cleanAmount} USDT to ${cleanAddr.slice(0, 10)}...${cleanAddr.slice(-6)}`,
      {
        status: 'pending',
        network: cleanNetwork,
        walletType: 'main',
        address: cleanAddr,
      }
    );
    saveNow();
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
  router.post('/kyc/submit', requireAuth, (req: AuthedRequest, res: Response) => {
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
        rejectionReason: 'Duplicate identity document detected across another Valence account.',
      };
      saveNow();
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

      const otpauthUri = `otpauth://totp/Valence:${encodeURIComponent(user.email)}?secret=${secret}&issuer=Valence&algorithm=SHA1&digits=6&period=30`;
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

  router.post('/security/2fa/enable', requireAuth, (req: AuthedRequest, res: Response) => {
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

    res.json({ recoveryCodes, user: sanitizeUserForClient(user) });
  });

  router.post('/security/2fa/disable', requireAuth, (req: AuthedRequest, res: Response) => {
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
    res.json({ user: sanitizeUserForClient(user) });
  });

  // =======================
  // PLAYER PROFILE (USERNAME & AVATAR)
  // =======================
  const handleUpdateProfile = (req: AuthedRequest, res: Response) => {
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
      broadcastProfileUpdated(user.id, user.username, user.avatarUrl);
    }

    res.json({ user: sanitizeUserForClient(user) });
  };

  router.post('/profile', requireAuth, handleUpdateProfile);
  router.patch('/profile', requireAuth, handleUpdateProfile);

  // =======================
  // PROVABLY FAIR SEEDS
  // =======================
  router.post('/fairness/client-seed', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.activeMines || user.activeTower || user.activeBlackjack) {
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
    res.json({ user: sanitizeUserForClient(user) });
  });

  router.post('/fairness/rotate', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const result = rotateServerSeed(user);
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
  router.post('/games/mines/start', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, minesCount, walletType } = req.body as {
        betAmount: number;
        minesCount: number;
        walletType?: WalletType;
      };
      const session = startMines(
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

  router.post('/games/mines/reveal', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { tileIndex } = req.body as { tileIndex: number };
      const result = revealMinesTile(user, Number(tileIndex));
      if ('bet' in result && result.bet) {
        broadcastBet(result.bet);
      }
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to reveal tile.' });
    }
  });

  router.post('/games/mines/cashout', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const result = cashoutMines(user);
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to cash out Mines.' });
    }
  });

  router.post('/games/dice/roll', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, mode, target, walletType } = req.body as {
        betAmount: number;
        mode: 'over' | 'under';
        target: number;
        walletType?: WalletType;
      };
      const result = playDice(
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

  router.post('/games/tower/start', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, difficulty, walletType } = req.body as {
        betAmount: number;
        difficulty: TowerDifficulty;
        walletType?: WalletType;
      };
      const session = startTower(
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

  router.post('/games/tower/pick', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { colIndex } = req.body as { colIndex: number };
      const result = pickTowerColumn(user, Number(colIndex));
      if ('bet' in result && result.bet) {
        broadcastBet(result.bet);
      }
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to pick Tower column.' });
    }
  });

  router.post('/games/tower/cashout', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const result = cashoutTower(user);
      broadcastBet(result.bet);
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to cash out Tower.' });
    }
  });

  router.post('/games/blackjack/start', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, walletType } = req.body as {
        betAmount: number;
        walletType?: WalletType;
      };
      const result = startBlackjack(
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

  router.post('/games/blackjack/action', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { action } = req.body as { action: 'hit' | 'stand' | 'double' };
      const result = actionBlackjack(user, action);
      if ('bet' in result && result.bet) {
        broadcastBet(result.bet);
      }
      res.json({ ...result, user: sanitizeUserForClient(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Blackjack action failed.' });
    }
  });

  router.post('/games/baccarat/deal', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, side, walletType } = req.body as {
        betAmount: number;
        side: 'player' | 'banker' | 'tie';
        walletType?: WalletType;
      };
      const result = playBaccarat(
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

  router.post('/games/limbo/play', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, targetMultiplier, walletType } = req.body as {
        betAmount: number;
        targetMultiplier: number;
        walletType?: WalletType;
      };
      const result = playLimbo(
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

  router.post('/games/keno/play', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { betAmount, picks, risk, walletType } = req.body as {
        betAmount: number;
        picks: number[];
        risk?: KenoRisk;
        walletType?: WalletType;
      };
      const result = playKeno(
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

  router.post('/cash-codes/redeem', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.suspended) {
      res.status(403).json({ error: 'Suspended accounts cannot claim cash codes.' });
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

  router.post('/support/send', requireAuth, (req: AuthedRequest, res: Response) => {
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
    sendSupportMessageWs(user.id, msg);
    res.json({ message: msg });
  });

  router.post('/support/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    let updated = false;
    for (const m of store.supportMessages || []) {
      if (m.userId === user.id && !m.readByUser) {
        m.readByUser = true;
        updated = true;
      }
    }
    if (updated) saveNow();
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
        passwordHash: u.passwordHash,
        browserRestoreHash: u.browserRestoreHash,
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
        clientSeed: u.fairness?.clientSeed || '',
        rainEligible: !u.suspended && totalBalanceUsd >= store.rainConfig.minBalanceUsd,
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
      promoBanners: store.promoBanners,
      depositCurrencies: store.depositCurrencies,
      cashCodes: store.cashCodes || [],
      coinDrops: (store.coinDrops || []).slice(0, 20),
      triviaDrops: (store.triviaDrops || []).slice(0, 20),
      currentRainRound: store.currentRainRound,
      nextRainAt: store.nextRainAt,
      currentWagerRainRound: store.currentWagerRainRound,
      nextWagerRainAt: store.nextWagerRainAt,
      wagerRainHistory: (store.wagerRainHistory || []).slice(0, 10),
      pinnedChatMessageId: store.pinnedChatMessageId || null,
      adminLogs: store.adminLogs.slice(0, 60),
    });
  });

  router.post('/admin/hydrate', requireAdmin, (req: AuthedRequest, res: Response) => {
    const {
      rainConfig,
      promoBanners,
      depositCurrencies,
      cashCodes,
      bots,
      users,
      transactions,
    } = req.body as {
      rainConfig?: Partial<typeof store.rainConfig>;
      promoBanners?: PromoBannerConfig[];
      depositCurrencies?: DepositCurrencyConfig[];
      cashCodes?: CashCodeRecord[];
      bots?: BotUserRecord[];
      users?: Array<{
        id: string;
        username: string;
        email: string;
        authMethod?: 'local' | 'google';
        firebaseUid?: string;
        passwordHash?: string;
        browserRestoreHash?: string;
        avatarUrl?: string;
        isAdmin?: boolean;
        suspended?: boolean;
        suspensionReason?: string;
        kycStatus?: KycStatus;
        twoFactorEnabled?: boolean;
        balanceUsdt?: number;
        rainBalanceUsdt?: number;
        bonusBalanceUsdt?: number;
        erc20Address?: string;
        bep20Address?: string;
        totalDepositedUsd?: number;
        hasDeposited?: boolean;
        rainWagerRemainingUsd?: number;
        rainWagerTargetUsd?: number;
        bonusWagerRemainingUsd?: number;
        bonusWagerTargetUsd?: number;
        wagerCompletedUsd?: number;
        clientSeed?: string;
        createdAtMs?: number;
      }>;
      transactions?: Array<{
        id: string;
        userId: string;
        type: TransactionRecord['type'];
        currency?: 'USDT';
        network?: string;
        walletType?: WalletType;
        amount: number;
        usdValue: number;
        details: string;
        status?: TransactionRecord['status'];
        address?: string;
        txHash?: string;
        reviewedAtMs?: number;
        reviewedBy?: string;
        adminNote?: string;
        createdAtMs?: number;
      }>;
    };

    let restoredUsers = 0;
    let restoredBanners = 0;
    let restoredCurrencies = 0;
    let restoredBots = 0;
    let restoredTransactions = 0;

    if (rainConfig && typeof rainConfig === 'object') {
      if (typeof rainConfig.rewardPercent === 'number' && rainConfig.rewardPercent > 0 && rainConfig.rewardPercent <= 25) {
        store.rainConfig.rewardPercent = rainConfig.rewardPercent;
      }
      if (typeof rainConfig.minBalanceUsd === 'number' && rainConfig.minBalanceUsd >= 0.01) {
        store.rainConfig.minBalanceUsd = rainConfig.minBalanceUsd;
      }
      if (typeof rainConfig.maxClaimUsd === 'number' && rainConfig.maxClaimUsd >= 0.01) {
        store.rainConfig.maxClaimUsd = rainConfig.maxClaimUsd;
      }
      if (typeof rainConfig.dropIntervalMinutes === 'number' && rainConfig.dropIntervalMinutes >= 1) {
        store.rainConfig.dropIntervalMinutes = Math.round(rainConfig.dropIntervalMinutes);
      }
      if (typeof rainConfig.claimWindowMinutes === 'number' && rainConfig.claimWindowMinutes >= 1) {
        store.rainConfig.claimWindowMinutes = Math.round(rainConfig.claimWindowMinutes);
      }
      if (typeof rainConfig.autoRainEnabled === 'boolean') {
        store.rainConfig.autoRainEnabled = rainConfig.autoRainEnabled;
      }
      if (typeof rainConfig.wagerRainEnabled === 'boolean') {
        store.rainConfig.wagerRainEnabled = rainConfig.wagerRainEnabled;
      }
      if (typeof rainConfig.wagerRainPotUsd === 'number' && rainConfig.wagerRainPotUsd >= 0.01 && rainConfig.wagerRainPotUsd <= 100000) {
        store.rainConfig.wagerRainPotUsd = Number(rainConfig.wagerRainPotUsd);
      }
      if (typeof rainConfig.wagerRainMinWagerUsd === 'number' && rainConfig.wagerRainMinWagerUsd >= 0 && rainConfig.wagerRainMinWagerUsd <= 10000000) {
        store.rainConfig.wagerRainMinWagerUsd = Number(rainConfig.wagerRainMinWagerUsd);
      }
      if (typeof rainConfig.wagerRainMinOdd === 'number' && rainConfig.wagerRainMinOdd >= 1.01 && rainConfig.wagerRainMinOdd <= 100) {
        store.rainConfig.wagerRainMinOdd = Number(rainConfig.wagerRainMinOdd);
      }
      if (typeof rainConfig.wagerRainLookbackDays === 'number' && rainConfig.wagerRainLookbackDays >= 1 && rainConfig.wagerRainLookbackDays <= 90) {
        store.rainConfig.wagerRainLookbackDays = Math.round(rainConfig.wagerRainLookbackDays);
      }
      if (typeof rainConfig.wagerRainIntervalMinutes === 'number' && rainConfig.wagerRainIntervalMinutes >= 1 && rainConfig.wagerRainIntervalMinutes <= 1440) {
        store.rainConfig.wagerRainIntervalMinutes = Math.round(rainConfig.wagerRainIntervalMinutes);
      }
      if (typeof rainConfig.wagerRainJoinWindowMinutes === 'number' && rainConfig.wagerRainJoinWindowMinutes >= 1 && rainConfig.wagerRainJoinWindowMinutes <= 120) {
        store.rainConfig.wagerRainJoinWindowMinutes = Math.min(
          Math.round(rainConfig.wagerRainJoinWindowMinutes),
          store.rainConfig.wagerRainIntervalMinutes
        );
      }
    }

    if (Array.isArray(promoBanners)) {
      const existingIds = new Set(store.promoBanners.map((b) => b.id));
      for (const b of promoBanners) {
        if (!b || !b.id || !b.title || existingIds.has(b.id) || store.promoBanners.length >= 12) {
          continue;
        }
        store.promoBanners.push({
          id: b.id,
          enabled: b.enabled !== false,
          badge: String(b.badge || 'PROMO').slice(0, 32),
          title: String(b.title).slice(0, 120),
          subtitle: String(b.subtitle || '').slice(0, 220),
          ctaText: String(b.ctaText || 'Open').slice(0, 40),
          ctaTarget: b.ctaTarget && ['wallet', 'rain', 'games'].includes(b.ctaTarget) ? b.ctaTarget : 'wallet',
          accentColor:
            b.accentColor === 'amber'
              ? 'amber'
              : b.accentColor === 'aurora'
                ? 'aurora'
                : 'emerald',
          createdAt: Number(b.createdAt) || Date.now(),
          updatedAt: Number(b.updatedAt) || Date.now(),
        });
        existingIds.add(b.id);
        restoredBanners++;
      }
    }

    if (Array.isArray(depositCurrencies)) {
      const existingCurIds = new Set(store.depositCurrencies.map((c) => c.id));
      for (const c of depositCurrencies) {
        if (!c || !c.id || !c.symbol || !c.network || !c.address) continue;
        if (c.id === DEFAULT_USDT_ERC20_ID || c.id === DEFAULT_USDT_BEP20_ID) {
          const defTarget = store.depositCurrencies.find((x) => x.id === c.id);
          if (defTarget && c.address.length >= 10) {
            defTarget.address = c.address.slice(0, 140);
            defTarget.enabled = c.enabled !== false;
            defTarget.minDepositUsd = Math.max(0.1, Number(c.minDepositUsd) || 1);
            defTarget.updatedAt = Number(c.updatedAt) || Date.now();
          }
          continue;
        }
        if (existingCurIds.has(c.id) || store.depositCurrencies.length >= 30) continue;
        const cleanSym = String(c.symbol).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
        const cleanNet = String(c.network).trim().slice(0, 20);
        const cleanAddr = String(c.address).trim().slice(0, 140);
        if (cleanSym.length < 2 || cleanNet.length < 2 || cleanAddr.length < 10) continue;
        store.depositCurrencies.push({
          id: c.id,
          symbol: cleanSym,
          name: String(c.name || cleanSym).trim().slice(0, 40) || cleanSym,
          network: cleanNet,
          address: cleanAddr,
          usdRate: Number(c.usdRate) > 0 ? Number(c.usdRate) : 1,
          minDepositUsd: Math.max(0.1, Number(c.minDepositUsd) || 1),
          enabled: c.enabled !== false,
          isDefault: false,
          createdAt: Number(c.createdAt) || Date.now(),
          updatedAt: Number(c.updatedAt) || Date.now(),
        });
        existingCurIds.add(c.id);
        restoredCurrencies++;
      }
      store.depositCurrencies = ensureDefaultDepositCurrencies(store.depositCurrencies);
    }

    let restoredCashCodes = 0;
    if (Array.isArray(cashCodes)) {
      if (!Array.isArray(store.cashCodes)) store.cashCodes = [];
      const existingCodeIds = new Set(store.cashCodes.map((c) => c.id));
      const existingCodesUpper = new Set(store.cashCodes.map((c) => c.code.toUpperCase()));
      for (const cc of cashCodes) {
        if (!cc || !cc.id || !cc.code) continue;
        const cleanCode = String(cc.code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
        if (cleanCode.length < 3 || existingCodeIds.has(cc.id) || existingCodesUpper.has(cleanCode)) {
          continue;
        }
        store.cashCodes.push({
          id: cc.id,
          code: cleanCode,
          amountUsdt: Math.max(0.01, Number(cc.amountUsdt) || 1),
          maxUses: Math.max(1, Math.round(Number(cc.maxUses) || 1)),
          wagerMultiplier: Math.max(0, Number(cc.wagerMultiplier) || 0),
          note: typeof cc.note === 'string' ? cc.note.slice(0, 140) : undefined,
          enabled: cc.enabled !== false,
          expiresAt: typeof cc.expiresAt === 'number' ? cc.expiresAt : null,
          claims: Array.isArray(cc.claims) ? cc.claims.slice(0, 500) : [],
          createdAt: Number(cc.createdAt) || Date.now(),
          updatedAt: Number(cc.updatedAt) || Date.now(),
        });
        existingCodeIds.add(cc.id);
        existingCodesUpper.add(cleanCode);
        restoredCashCodes++;
      }
    }

    if (Array.isArray(bots)) {
      for (const bot of bots) {
        if (!bot || !bot.id || !bot.username || store.bots[bot.id]) continue;
        store.bots[bot.id] = {
          id: bot.id,
          username: bot.username,
          avatarUrl: bot.avatarUrl || pickRandomBotAvatar(),
          rainAmountUsd: Number(bot.rainAmountUsd) || 0,
          chatEnabled: bot.chatEnabled !== false,
          rainEnabled: bot.rainEnabled !== false,
          customPhrases: Array.isArray(bot.customPhrases) ? bot.customPhrases.slice(0, 20) : undefined,
          createdAt: Number(bot.createdAt) || Date.now(),
        };
        restoredBots++;
      }
    }

    if (Array.isArray(users)) {
      for (const u of users) {
        if (!u || !u.id || !u.email) continue;
        const cleanEmail = u.email.trim().toLowerCase();
        const existing = store.users[u.id] || (store.emailIndex[cleanEmail] ? store.users[store.emailIndex[cleanEmail]] : undefined);
        if (existing) {
          let updatedExisting = false;
          if (!existing.browserRestoreHash && u.browserRestoreHash) {
            existing.browserRestoreHash = u.browserRestoreHash;
            updatedExisting = true;
          }
          if (!existing.passwordHash && u.passwordHash && typeof u.passwordHash === 'string' && u.passwordHash.includes(':')) {
            existing.passwordHash = u.passwordHash;
            updatedExisting = true;
          }
          if (!existing.firebaseUid && u.firebaseUid) {
            existing.firebaseUid = u.firebaseUid;
            updatedExisting = true;
          }
          if (u.suspended && !existing.suspended && !existing.isAdmin) {
            existing.suspended = true;
            if (u.suspensionReason) existing.suspensionReason = u.suspensionReason;
            updatedExisting = true;
          }
          if (
            existing.kyc.status === 'unverified' &&
            u.kycStatus &&
            (u.kycStatus === 'verified' || u.kycStatus === 'rejected')
          ) {
            existing.kyc.status = u.kycStatus;
            updatedExisting = true;
          }
          // If server record is blank (0 balances & 0 deposits) while Firestore has persisted progress, restore wallet fields
          if (
            existing.balances.USDT === 0 &&
            (existing.rainBalanceUsdt || 0) === 0 &&
            existing.bonusBalanceUsdt === 0 &&
            existing.totalDepositedUsd === 0 &&
            (existing.wagerCompletedUsd || 0) === 0 &&
            ((u.balanceUsdt || 0) > 0 ||
              (u.rainBalanceUsdt || 0) > 0 ||
              (u.bonusBalanceUsdt || 0) > 0 ||
              (u.totalDepositedUsd || 0) > 0 ||
              (u.wagerCompletedUsd || 0) > 0)
          ) {
            existing.balances.USDT = roundCrypto('USDT', Math.max(0, Number(u.balanceUsdt) || 0));
            existing.rainBalanceUsdt = roundCrypto('USDT', Math.max(0, Number(u.rainBalanceUsdt) || 0));
            existing.bonusBalanceUsdt = roundCrypto('USDT', Math.max(0, Number(u.bonusBalanceUsdt) || 0));
            existing.totalDepositedUsd = Math.max(0, Number(u.totalDepositedUsd) || 0);
            existing.hasDeposited = Boolean(u.hasDeposited);
            existing.rainWagerRemainingUsd = Math.max(0, Number(u.rainWagerRemainingUsd) || 0);
            existing.rainWagerTargetUsd = Math.max(
              existing.rainWagerRemainingUsd,
              Number(u.rainWagerTargetUsd) || 0
            );
            existing.bonusWagerRemainingUsd = Math.max(0, Number(u.bonusWagerRemainingUsd) || 0);
            existing.bonusWagerTargetUsd = Math.max(
              existing.bonusWagerRemainingUsd,
              Number(u.bonusWagerTargetUsd) || 0
            );
            existing.wagerCompletedUsd = Math.max(0, Number(u.wagerCompletedUsd) || 0);
            if (u.erc20Address) existing.depositAddresses.ERC20 = u.erc20Address;
            if (u.bep20Address) existing.depositAddresses.BEP20 = u.bep20Address;
            if (u.avatarUrl && SAFE_AVATAR_DATA_URL_RE.test(u.avatarUrl)) existing.avatarUrl = u.avatarUrl;
            updatedExisting = true;
          }
          if (updatedExisting) restoredUsers++;
          continue;
        }

        const safeName = (u.username || cleanEmail.split('@')[0] || 'player')
          .replace(/[^a-zA-Z0-9_]/g, '')
          .slice(0, 18) || 'player';
        let finalName = safeName.length >= 3 ? safeName : `usr_${safeName}`;
        let idx = 1;
        while (store.usernameIndex[finalName.toLowerCase()]) {
          finalName = `${safeName.slice(0, 14)}${idx++}`;
        }

        const isVerifiedAdmin = cleanEmail === ADMIN_EMAIL && u.authMethod === 'google';
        const recreated = createUserRecord({
          id: u.id,
          username: finalName,
          email: cleanEmail,
          authMethod: u.authMethod === 'google' ? 'google' : 'local',
          firebaseUid: u.firebaseUid,
          passwordHash:
            typeof u.passwordHash === 'string' && u.passwordHash.includes(':')
              ? u.passwordHash
              : undefined,
          browserRestoreHash: u.browserRestoreHash,
          isAdmin: isVerifiedAdmin,
        });
        recreated.suspended = Boolean(u.suspended) && !isVerifiedAdmin;
        if (recreated.suspended && u.suspensionReason) {
          recreated.suspensionReason = String(u.suspensionReason).slice(0, 240);
        }
        if (u.kycStatus && (u.kycStatus === 'verified' || u.kycStatus === 'rejected')) {
          recreated.kyc.status = u.kycStatus;
        }
        recreated.balances.USDT = roundCrypto('USDT', Math.max(0, Number(u.balanceUsdt) || 0));
        recreated.rainBalanceUsdt = roundCrypto('USDT', Math.max(0, Number(u.rainBalanceUsdt) || 0));
        recreated.bonusBalanceUsdt = roundCrypto('USDT', Math.max(0, Number(u.bonusBalanceUsdt) || 0));
        recreated.depositAddresses = {
          ERC20: u.erc20Address && u.erc20Address.length >= 10 ? u.erc20Address : DEFAULT_USDT_DEPOSIT_ADDRESS,
          BEP20: u.bep20Address && u.bep20Address.length >= 10 ? u.bep20Address : DEFAULT_USDT_DEPOSIT_ADDRESS,
        };
        recreated.totalDepositedUsd = Math.max(0, Number(u.totalDepositedUsd) || 0);
        recreated.hasDeposited = Boolean(u.hasDeposited);
        recreated.rainWagerRemainingUsd = Math.max(0, Number(u.rainWagerRemainingUsd) || 0);
        recreated.rainWagerTargetUsd = Math.max(
          recreated.rainWagerRemainingUsd,
          Number(u.rainWagerTargetUsd) || 0
        );
        recreated.bonusWagerRemainingUsd = Math.max(0, Number(u.bonusWagerRemainingUsd) || 0);
        recreated.bonusWagerTargetUsd = Math.max(
          recreated.bonusWagerRemainingUsd,
          Number(u.bonusWagerTargetUsd) || 0
        );
        recreated.wagerCompletedUsd = Math.max(0, Number(u.wagerCompletedUsd) || 0);
        if (u.avatarUrl && SAFE_AVATAR_DATA_URL_RE.test(u.avatarUrl)) {
          recreated.avatarUrl = u.avatarUrl;
        }
        if (u.clientSeed && u.clientSeed.length >= 3 && u.clientSeed.length <= 64) {
          recreated.fairness.clientSeed = u.clientSeed;
        }
        if (typeof u.createdAtMs === 'number' && u.createdAtMs > 0) {
          recreated.createdAt = u.createdAtMs;
        }
        restoredUsers++;
      }
    }

    if (Array.isArray(transactions)) {
      const existingTxIds = new Set(store.transactions.map((t) => t.id));
      for (const tx of transactions) {
        if (!tx || !tx.id || !tx.userId || existingTxIds.has(tx.id)) continue;
        store.transactions.push({
          id: tx.id,
          userId: tx.userId,
          type: tx.type,
          currency: 'USDT',
          network: tx.network,
          walletType: tx.walletType,
          amount: Number(tx.amount) || 0,
          usdValue: Math.max(0, Number(tx.usdValue) || 0),
          details: String(tx.details || '').slice(0, 500),
          status: tx.status,
          address: tx.address,
          txHash: tx.txHash,
          reviewedAt: tx.reviewedAtMs,
          reviewedBy: tx.reviewedBy,
          adminNote: tx.adminNote,
          createdAt: Number(tx.createdAtMs) || Date.now(),
        });
        existingTxIds.add(tx.id);
        restoredTransactions++;
      }
      store.transactions.sort((a, b) => b.createdAt - a.createdAt);
      if (store.transactions.length > 2500) store.transactions.length = 2500;
    }

    if (
      restoredUsers > 0 ||
      restoredBanners > 0 ||
      restoredCurrencies > 0 ||
      restoredCashCodes > 0 ||
      restoredBots > 0 ||
      restoredTransactions > 0
    ) {
      saveNow();
      broadcastPromoBanners();
      broadcastDepositCurrencies();
      broadcastRainState();
      broadcastOnlineCount();
    }

    res.json({
      ok: true,
      restored: {
        users: restoredUsers,
        banners: restoredBanners,
        currencies: restoredCurrencies,
        cashCodes: restoredCashCodes,
        bots: restoredBots,
        transactions: restoredTransactions,
      },
    });
  });

  router.post('/admin/users/:userId/balance', requireAdmin, (req: AuthedRequest, res: Response) => {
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
      recordTransaction(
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
      recordTransaction(
        target.id,
        'admin_adjustment',
        currency,
        cleanAmt,
        `Admin ${walletLabelName} credit: ${cleanReason}${cleanWagerUsd > 0 ? ` (${walletLabelName} wager: $${cleanWagerUsd.toFixed(2)} @ ≥1.2x)` : ''}`,
        { walletType: targetWallet }
      );
    }

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: `${mode.toUpperCase()} ${cleanAmt} USDT (${targetWallet.toUpperCase()})${cleanWagerUsd > 0 ? ` (+$${cleanWagerUsd.toFixed(2)} WAGER)` : ''}`,
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanReason,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;
    saveNow();
    notifyUserWalletUpdated(target.id);

    res.json({ ok: true });
  });

  router.post('/admin/users/:userId/kyc', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: `KYC -> ${status.toUpperCase()}`,
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanReason,
      createdAt: Date.now(),
    });
    saveNow();

    res.json({ ok: true });
  });

  router.post('/admin/users/:userId/suspend', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: suspended ? 'SUSPEND_USER' : 'RESTORE_USER',
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanReason,
      createdAt: Date.now(),
    });
    saveNow();

    res.json({ ok: true });
  });

  router.post(
    '/admin/users/:userId/deposit-addresses',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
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

      store.adminLogs.unshift({
        id: `adm_${crypto.randomUUID().slice(0, 12)}`,
        adminEmail: admin.email,
        action: 'SET_DEPOSIT_ADDRESSES',
        targetUserId: target.id,
        targetUsername: target.username,
        reason: `ERC20 ${nextErc20.slice(0, 10)}... · BEP20 ${nextBep20.slice(0, 10)}...`,
        createdAt: Date.now(),
      });
      if (store.adminLogs.length > 200) store.adminLogs.length = 200;
      saveNow();
      notifyUserWalletUpdated(target.id);

      res.json({ depositAddresses: target.depositAddresses });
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
    (req: AuthedRequest, res: Response) => {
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

      store.adminLogs.unshift({
        id: `adm_${crypto.randomUUID().slice(0, 12)}`,
        adminEmail: admin.email,
        action: `${decision.toUpperCase()}_${tx.type.toUpperCase()}`,
        targetUserId: target.id,
        targetUsername: target.username,
        reason: `${absAmount} USDT${netLabel}${cleanNote ? ` — ${cleanNote}` : ''}`,
        createdAt: Date.now(),
      });
      if (store.adminLogs.length > 200) store.adminLogs.length = 200;

      saveNow();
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

      res.json({ transaction: tx });
    }
  );

  router.post('/admin/config', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    }

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'UPDATE_RAIN_CONFIG',
      reason: `Balance: ${store.rainConfig.rewardPercent}% / ${store.rainConfig.dropIntervalMinutes}m | Wager: $${store.rainConfig.wagerRainPotUsd} pot / $${store.rainConfig.wagerRainMinWagerUsd} @ ${store.rainConfig.wagerRainMinOdd}x (${store.rainConfig.wagerRainLookbackDays}d) / ${store.rainConfig.wagerRainIntervalMinutes}m`,
      createdAt: now,
    });

    saveNow();
    broadcastRainState();
    res.json({ rainConfig: store.rainConfig });
  });

  // Multi-Banner CRUD
  router.post('/admin/promo-banners', requireAdmin, (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { enabled, badge, title, subtitle, ctaText, ctaTarget, accentColor } = req.body as {
      enabled?: boolean;
      badge?: string;
      title?: string;
      subtitle?: string;
      ctaText?: string;
      ctaTarget?: 'wallet' | 'rain' | 'games';
      accentColor?: 'emerald' | 'amber' | 'aurora';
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
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'CREATE_PROMO_BANNER',
      reason: cleanTitle,
      createdAt: now,
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    broadcastPromoBanners();
    res.json({ banner, promoBanners: store.promoBanners });
  });

  router.patch('/admin/promo-banners/:bannerId', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'UPDATE_PROMO_BANNER',
      reason: `${banner.title} (${banner.enabled ? 'Visible' : 'Hidden'})`,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    broadcastPromoBanners();
    res.json({ banner, promoBanners: store.promoBanners });
  });

  router.delete('/admin/promo-banners/:bannerId', requireAdmin, (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { bannerId } = req.params;
    const idx = store.promoBanners.findIndex((b) => b.id === bannerId);
    if (idx === -1) {
      res.status(404).json({ error: 'Promotional banner not found.' });
      return;
    }
    const [removed] = store.promoBanners.splice(idx, 1);
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'DELETE_PROMO_BANNER',
      reason: removed.title,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    broadcastPromoBanners();
    res.json({ ok: true, promoBanners: store.promoBanners });
  });

  // =======================
  // ADMIN DEPOSIT CURRENCIES CRUD
  // =======================
  router.post('/admin/deposit-currencies', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'CREATE_DEPOSIT_CURRENCY',
      reason: `${item.symbol} (${item.network}) @ $${item.usdRate} USD -> ${item.address.slice(0, 10)}...`,
      createdAt: now,
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    broadcastDepositCurrencies();
    res.json({ currency: item, depositCurrencies: store.depositCurrencies });
  });

  router.patch('/admin/deposit-currencies/:currencyId', requireAdmin, (req: AuthedRequest, res: Response) => {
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
        }
      }
    }

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'UPDATE_DEPOSIT_CURRENCY',
      reason: `${item.symbol} (${item.network}) ${item.enabled ? 'Visible' : 'Hidden'} @ $${item.usdRate}`,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    broadcastDepositCurrencies();
    res.json({ currency: item, depositCurrencies: store.depositCurrencies });
  });

  router.delete('/admin/deposit-currencies/:currencyId', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'DELETE_DEPOSIT_CURRENCY',
      reason: `${removed.symbol} (${removed.network})`,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    broadcastDepositCurrencies();
    res.json({ ok: true, depositCurrencies: store.depositCurrencies });
  });

  router.post('/admin/rain/trigger', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: isWager ? 'TRIGGER_WAGER_RAIN_DROP' : 'TRIGGER_RAIN_DROP',
      reason: `Manual ${isWager ? 'Wager' : 'Balance'} round ${round.roundId}${override ? ` (${override}m window)` : ''}`,
      createdAt: Date.now(),
    });
    saveNow();
    res.json({ round });
  });

  router.post('/admin/rain/close', requireAdmin, (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { rainType } = (req.body || {}) as { rainType?: RainType };
    const isWager = rainType === 'wager';
    const closed = isWager ? closeWagerRainRound() : closeRainRound();
    if (!closed) {
      res.status(400).json({ error: `No live ${isWager ? 'wager ' : ''}rain round is currently active to close.` });
      return;
    }
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: isWager ? 'DROP_AND_CLOSE_WAGER_RAIN' : 'DROP_AND_CLOSE_RAIN',
      reason: `Settled ${closed.roundId} (${closed.claims.length} joiners paid $${closed.totalUsdDistributed.toFixed(4)} USD)`,
      createdAt: Date.now(),
    });
    saveNow();
    res.json({ round: closed });
  });

  // =======================
  // ADMIN CASH CODES CRUD & SHARE
  // =======================
  router.post('/admin/cash-codes', requireAdmin, (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const {
      code,
      amountUsdt,
      maxUses,
      wagerMultiplier,
      note,
      expiresInHours,
      enabled,
    } = req.body as {
      code?: string;
      amountUsdt?: number;
      maxUses?: number;
      wagerMultiplier?: number;
      note?: string;
      expiresInHours?: number | null;
      enabled?: boolean;
    };

    const generated = `VAL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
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
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'CREATE_CASH_CODE',
      reason: `${record.code} ($${record.amountUsdt.toFixed(2)} USDT · ${record.wagerMultiplier > 0 ? `${record.wagerMultiplier}x wager` : 'No wager'} · max ${record.maxUses})`,
      createdAt: now,
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    res.json({ cashCode: record, cashCodes: store.cashCodes });
  });

  router.patch('/admin/cash-codes/:codeId', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'UPDATE_CASH_CODE',
      reason: `${target.code} (${target.enabled ? 'Active' : 'Paused'} · $${target.amountUsdt.toFixed(2)} · ${target.wagerMultiplier}x)`,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    res.json({ cashCode: target, cashCodes: store.cashCodes });
  });

  router.post('/admin/cash-codes/:codeId/share', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'SHARE_CASH_CODE',
      reason: `Shared ${target.code} in public chat`,
      createdAt: Date.now(),
    });
    saveNow();
    res.json({ ok: true, message: msg });
  });

  router.delete('/admin/cash-codes/:codeId', requireAdmin, (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { codeId } = req.params;
    if (!Array.isArray(store.cashCodes)) store.cashCodes = [];
    const idx = store.cashCodes.findIndex((c) => c.id === codeId);
    if (idx === -1) {
      res.status(404).json({ error: 'Cash code not found.' });
      return;
    }
    const [removed] = store.cashCodes.splice(idx, 1);
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'DELETE_CASH_CODE',
      reason: removed.code,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;

    saveNow();
    res.json({ ok: true, cashCodes: store.cashCodes });
  });

  // =======================
  // ADMIN BOT USERS (Random chat + custom rain amount)
  // =======================
  router.post('/admin/bots', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'CREATE_BOT_USER',
      targetUsername: bot.username,
      reason: `Rain $${bot.rainAmountUsd.toFixed(2)} USD · chat=${bot.chatEnabled} · rain=${bot.rainEnabled}`,
      createdAt: Date.now(),
    });
    saveNow();
    broadcastOnlineCount();

    res.json({ bot });
  });

  router.patch('/admin/bots/:botId', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'UPDATE_BOT_USER',
      targetUsername: bot.username,
      reason: `Rain $${bot.rainAmountUsd.toFixed(2)} USD · chat=${bot.chatEnabled} · rain=${bot.rainEnabled}`,
      createdAt: Date.now(),
    });
    saveNow();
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

  router.delete('/admin/bots/:botId', requireAdmin, (req: AuthedRequest, res: Response) => {
    const admin = req.authUser!;
    const { botId } = req.params;
    const bot = store.bots[botId];
    if (!bot) {
      res.status(404).json({ error: 'Bot user not found.' });
      return;
    }
    delete store.bots[botId];
    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'DELETE_BOT_USER',
      targetUsername: bot.username,
      reason: 'Removed bot user',
      createdAt: Date.now(),
    });
    saveNow();
    broadcastOnlineCount();
    res.json({ ok: true });
  });

  // =======================
  // ADMIN CHAT MODERATION (PIN / REMOVE), ADMIN TIPPING & SUPPORT INBOX
  // =======================
  router.post('/admin/chat/:messageId/pin', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: shouldUnpin ? 'UNPIN_CHAT_MESSAGE' : 'PIN_CHAT_MESSAGE',
      targetUsername: msg?.username,
      reason: msg ? msg.text.slice(0, 90) : 'Cleared pinned message',
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;
    saveNow();

    const pinnedChatMessage = getPinnedChatMessage();
    broadcastChatPin(pinnedChatMessage);
    res.json({ pinnedChatMessage });
  });

  router.delete('/admin/chat/:messageId', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'REMOVE_CHAT_MESSAGE',
      targetUserId: removed.userId,
      targetUsername: removed.username,
      reason: removed.text.slice(0, 100),
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;
    saveNow();

    const pinnedChatMessage = getPinnedChatMessage();
    broadcastChatRemoved(messageId, pinnedChatMessage);
    res.json({ ok: true, pinnedChatMessage });
  });

  router.post('/admin/tip', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: `TIP_${cleanAmt.toFixed(2)}_USDT`,
      targetUserId: target.id,
      targetUsername: target.username,
      reason: cleanNote || 'Admin player tip',
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;
    saveNow();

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

  router.post('/admin/support/:userId/reply', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    sendSupportMessageWs(target.id, msg);
    res.json({ message: msg });
  });

  router.post('/admin/support/:userId/read', requireAdmin, (req: AuthedRequest, res: Response) => {
    const { userId } = req.params;
    let updated = false;
    for (const m of store.supportMessages || []) {
      if (m.userId === userId && m.senderRole === 'user' && !m.readByAdmin) {
        m.readByAdmin = true;
        updated = true;
      }
    }
    if (updated) saveNow();
    res.json({ ok: true });
  });

  // =======================
  // ADMIN CHAT STUDIO (COIN DROP, TRIVIA, NOTICE POST)
  // =======================
  router.post('/admin/chat/coindrop', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'CREATE_COIN_DROP',
      reason: `${drop.title} ($${drop.potUsdt.toFixed(2)} USDT · max ${drop.maxParticipants} · ${parsedDuration}m)`,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;
    saveNow();

    res.json({ drop });
  });

  router.post(
    '/admin/chat/coindrop/:dropId/settle',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const drop = settleCoinDrop(req.params.dropId);
      if (!drop) {
        res.status(404).json({ error: 'Live coin drop not found or already settled.' });
        return;
      }
      store.adminLogs.unshift({
        id: `adm_${crypto.randomUUID().slice(0, 12)}`,
        adminEmail: admin.email,
        action: 'SETTLE_COIN_DROP',
        reason: `Settled ${drop.id} (${drop.claims.length} joiners · $${drop.totalDistributedUsd.toFixed(2)} distributed)`,
        createdAt: Date.now(),
      });
      if (store.adminLogs.length > 200) store.adminLogs.length = 200;
      saveNow();
      res.json({ drop });
    }
  );

  router.post('/admin/chat/trivia', requireAdmin, (req: AuthedRequest, res: Response) => {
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

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'CREATE_TRIVIA_DROP',
      reason: `$${trivia.rewardUsdt.toFixed(2)} x${trivia.maxWinners}: ${trivia.question.slice(0, 60)}`,
      createdAt: Date.now(),
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;
    saveNow();

    res.json({ trivia });
  });

  router.post(
    '/admin/chat/trivia/:triviaId/close',
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const admin = req.authUser!;
      const trivia = closeTriviaDrop(req.params.triviaId, false);
      if (!trivia) {
        res.status(404).json({ error: 'Live trivia round not found or already closed.' });
        return;
      }
      store.adminLogs.unshift({
        id: `adm_${crypto.randomUUID().slice(0, 12)}`,
        adminEmail: admin.email,
        action: 'CLOSE_TRIVIA_DROP',
        reason: `Closed ${trivia.id} (${trivia.winners.length} winners)`,
        createdAt: Date.now(),
      });
      if (store.adminLogs.length > 200) store.adminLogs.length = 200;
      saveNow();
      res.json({ trivia });
    }
  );

  router.post('/admin/chat/notice', requireAdmin, (req: AuthedRequest, res: Response) => {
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
    }

    store.adminLogs.unshift({
      id: `adm_${crypto.randomUUID().slice(0, 12)}`,
      adminEmail: admin.email,
      action: 'POST_CHAT_NOTICE',
      reason: `[${cleanCat.toUpperCase()}] ${cleanTitle}`,
      createdAt: now,
    });
    if (store.adminLogs.length > 200) store.adminLogs.length = 200;
    saveNow();

    res.json({ message: msg, pinnedChatMessage: getPinnedChatMessage() });
  });

  return router;
}
