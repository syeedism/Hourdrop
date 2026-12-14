import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  addWalletWagerRequirement,
  DEFAULT_SITE_SETTINGS,
  getUsdValue,
  getUserQualifiedWagerUsd,
  isDbLoaded,
  markAdminSyncNeeded,
  persistPlatformStateNow,
  pickRandomBotAvatar,
  recordTransaction,
  roundCrypto,
  sanitizeTriviaForClient,
  saveNow,
  setAdminSyncListener,
  store,
  usdToCurrency,
} from './store.ts';
import {
  upsertBetDb,
  upsertBotDb,
  upsertChatMessageDb,
  upsertCoinDropDb,
  upsertRainRoundDb,
  upsertTransactionDb,
  upsertTriviaDropDb,
  upsertUserDb,
  upsertWagerRaceDb,
} from '../src/db/repository.ts';
import type {
  BetRecord,
  BotUserRecord,
  ChatMessage,
  CoinDropRecord,
  RainParticipant,
  RainRound,
  TriviaDropRecord,
  UserRecord,
  WagerRaceRecord,
  WagerRaceWinner,
} from './types.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId?: string;
}

const clients = new Set<ConnectedClient>();

export function registerWsClient(ws: WebSocket, userId?: string): ConnectedClient {
  const client: ConnectedClient = { ws, userId };
  clients.add(client);
  broadcastOnlineCount();
  return client;
}

export function updateWsClientUser(client: ConnectedClient, userId?: string) {
  client.userId = userId;
  broadcastOnlineCount();
}

export function unregisterWsClient(client: ConnectedClient) {
  clients.delete(client);
  broadcastOnlineCount();
}

export function getOnlineUserCount(): number {
  const uniqueUsers = new Set<string>();
  let anonCount = 0;
  for (const c of clients) {
    if (c.userId) uniqueUsers.add(c.userId);
    else anonCount++;
  }
  const activeBots = Object.values(store.bots || {}).filter(
    (b) => b.chatEnabled || b.rainEnabled
  ).length;
  return Math.max(1, uniqueUsers.size + anonCount + activeBots);
}

function safeWsSend(ws: WebSocket, payload: string) {
  if (ws.readyState !== 1) return;
  try {
    ws.send(payload);
  } catch {
    // Ignore transient closed/closing socket errors
  }
}

export function broadcastEvent(event: string, data: unknown) {
  const payload = JSON.stringify({ event, data });
  for (const client of clients) {
    safeWsSend(client.ws, payload);
  }
}

export function broadcastOnlineCount() {
  broadcastEvent('presence:count', { onlineCount: getOnlineUserCount() });
}

export function broadcastChatMessage(msg: ChatMessage) {
  store.chatMessages.push(msg);
  if (store.chatMessages.length > 200) {
    store.chatMessages.splice(0, store.chatMessages.length - 200);
  }
  if (isDbLoaded()) {
    void upsertChatMessageDb(msg).catch((err) => console.error('[DB] chat upsert failed:', err));
  }
  broadcastEvent('chat:message', msg);
}

export function broadcastChatCleared() {
  broadcastEvent('chat:cleared', { ts: Date.now() });
}

export function broadcastBet(bet: BetRecord) {
  if (isDbLoaded()) {
    void upsertBetDb(bet).catch((err) => console.error('[DB] bet upsert failed:', err));
  }
  broadcastEvent('bet:new', bet);
}

export function broadcastRainState() {
  broadcastEvent('rain:state', {
    rainConfig: store.rainConfig,
    siteSettings: store.rainConfig.siteSettings || DEFAULT_SITE_SETTINGS,
    currentRainRound: store.currentRainRound,
    nextRainAt: store.nextRainAt,
    rainHistory: store.rainHistory.slice(0, 10),
    currentWagerRainRound: store.currentWagerRainRound,
    nextWagerRainAt: store.nextWagerRainAt,
    wagerRainHistory: store.wagerRainHistory.slice(0, 10),
  });
}

export function broadcastPromoBanners() {
  broadcastEvent('promos:updated', store.promoBanners);
}

export function broadcastDepositCurrencies() {
  broadcastEvent('deposit_currencies:updated', store.depositCurrencies);
}

export function broadcastCoinDrops() {
  broadcastEvent('coindrop:updated', (store.coinDrops || []).slice(0, 15));
}

export function broadcastTriviaDrops() {
  broadcastEvent(
    'trivia:updated',
    (store.triviaDrops || []).slice(0, 15).map((t) => sanitizeTriviaForClient(t))
  );
}

export function getWagerRaceSummaries() {
  const races = Array.isArray(store.wagerRaces) ? store.wagerRaces : [];
  return races.slice(0, 12).map((r) => {
    const sortedEntries = Object.values(r.entries || {})
      .sort((a, b) => b.wagerUsd - a.wagerUsd || a.updatedAt - b.updatedAt)
      .slice(0, 25);
    return {
      ...r,
      leaderboard: sortedEntries,
    };
  });
}

export function broadcastWagerRaces() {
  broadcastEvent('wager_race:updated', getWagerRaceSummaries());
}

export function broadcastProfileUpdated(userId: string, username: string, avatarUrl?: string) {
  broadcastEvent('profile:updated', {
    userId,
    username,
    avatarUrl: avatarUrl || null,
  });
}

export function notifyUserRainJoined(
  userId: string,
  data: {
    roundId: string;
    rainType?: 'balance' | 'wager';
    estimatedUsd: number;
    estimatedCrypto: number;
    currency: string;
  }
) {
  const payload = JSON.stringify({ event: 'rain:joined', data });
  for (const client of clients) {
    if (client.ws.readyState === 1 && client.userId === userId) {
      safeWsSend(client.ws, payload);
    }
  }
}

export function notifyUserWalletUpdated(userId: string) {
  const payload = JSON.stringify({ event: 'wallet:updated', data: { userId } });
  for (const client of clients) {
    if (client.ws.readyState === 1 && client.userId === userId) {
      safeWsSend(client.ws, payload);
    }
  }
}

export function notifyAdminWalletQueueChanged() {
  const payload = JSON.stringify({ event: 'admin:wallet_queue', data: { ts: Date.now() } });
  for (const client of clients) {
    if (client.ws.readyState === 1 && client.userId) {
      const u = store.users[client.userId];
      if (u && u.isAdmin && u.authMethod === 'google') {
        safeWsSend(client.ws, payload);
      }
    }
  }
}

let adminSyncTimer: NodeJS.Timeout | null = null;
export function notifyAdminStateChanged() {
  if (adminSyncTimer) return;
  adminSyncTimer = setTimeout(() => {
    adminSyncTimer = null;
    const payload = JSON.stringify({ event: 'admin:sync_needed', data: { ts: Date.now() } });
    for (const client of clients) {
      if (client.ws.readyState === 1 && client.userId) {
        const u = store.users[client.userId];
        if (u && u.isAdmin && u.authMethod === 'google') {
          safeWsSend(client.ws, payload);
        }
      }
    }
  }, 1500);
}

setAdminSyncListener(() => {
  notifyAdminStateChanged();
});

export function notifyUserTransactionEvent(
  userId: string,
  data: {
    id: string;
    txId: string;
    type: 'deposit' | 'withdrawal' | 'tip';
    status: 'pending' | 'approved' | 'rejected';
    amount: number;
    network?: string;
    address?: string;
    txHash?: string;
    adminNote?: string;
    message: string;
    createdAt: number;
  }
) {
  const payload = JSON.stringify({ event: 'tx:notification', data });
  for (const client of clients) {
    if (client.ws.readyState === 1 && client.userId === userId) {
      safeWsSend(client.ws, payload);
    }
  }
}

export function notifyAdminTransactionRequest(data: {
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
  createdAt: number;
}) {
  const payload = JSON.stringify({ event: 'admin:tx_request', data });
  for (const client of clients) {
    if (client.ws.readyState === 1 && client.userId) {
      const u = store.users[client.userId];
      if (u && u.isAdmin && u.authMethod === 'google') {
        safeWsSend(client.ws, payload);
      }
    }
  }
}

export function broadcastChatPin(pinnedMessage: ChatMessage | null) {
  broadcastEvent('chat:pin', { pinnedMessage });
}

export function broadcastChatRemoved(messageId: string, pinnedMessage: ChatMessage | null) {
  broadcastEvent('chat:remove', { messageId, pinnedMessage });
}

export function sendSupportMessageWs(
  userId: string,
  message: {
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
) {
  const payload = JSON.stringify({ event: 'support:message', data: message });
  for (const client of clients) {
    if (client.ws.readyState !== 1 || !client.userId) continue;
    if (client.userId === userId) {
      safeWsSend(client.ws, payload);
      continue;
    }
    const u = store.users[client.userId];
    if (u && u.isAdmin && u.authMethod === 'google') {
      safeWsSend(client.ws, payload);
    }
  }
}

function formatCrypto(amount: number, currency: string): string {
  return currency === 'USDT' ? amount.toFixed(4) : amount.toFixed(8);
}

export function getRoundJoinWindowMs(round?: RainRound | null): number {
  const cfgMin = Math.max(1, Math.min(120, store.rainConfig.claimWindowMinutes || 5));
  const roundMin =
    round?.joinWindowMinutes && round.joinWindowMinutes >= 1
      ? Math.min(120, Math.round(round.joinWindowMinutes))
      : cfgMin;
  const rawMs = roundMin * 60_000;
  if (round && round.endsAt > round.startedAt) {
    return Math.min(rawMs, round.endsAt - round.startedAt);
  }
  return rawMs;
}

export function getWagerRoundJoinWindowMs(round?: RainRound | null): number {
  const cfgMin = Math.max(1, Math.min(120, store.rainConfig.wagerRainJoinWindowMinutes || 5));
  const roundMin =
    round?.joinWindowMinutes && round.joinWindowMinutes >= 1
      ? Math.min(120, Math.round(round.joinWindowMinutes))
      : cfgMin;
  const rawMs = roundMin * 60_000;
  if (round && round.endsAt > round.startedAt) {
    return Math.min(rawMs, round.endsAt - round.startedAt);
  }
  return rawMs;
}

function computeAnchoredCycleTimes(
  now: number,
  cycleMs: number,
  anchorEndsAt: number,
  wasClosedEarly: boolean
): { startedAt: number; endsAt: number } {
  if (wasClosedEarly || !Number.isFinite(anchorEndsAt) || anchorEndsAt <= 0) {
    return { startedAt: now, endsAt: now + cycleMs };
  }
  if (anchorEndsAt <= now) {
    const steps = Math.floor((now - anchorEndsAt) / cycleMs) + 1;
    const endsAt = anchorEndsAt + steps * cycleMs;
    const startedAt = endsAt - cycleMs;
    return { startedAt, endsAt };
  }
  // Future persisted anchor (e.g. restored from DB after clean gap): preserve deadline without resetting to full cycle
  const excessSteps = Math.floor((anchorEndsAt - now) / cycleMs);
  const endsAt = excessSteps > 0 ? anchorEndsAt - excessSteps * cycleMs : anchorEndsAt;
  const startedAt = Math.min(now, endsAt - cycleMs);
  return { startedAt, endsAt };
}

export function startRainRound(triggeredByAdmin = false, overrideWindowMinutes?: number): RainRound {
  const now = Date.now();
  const prevRound = store.currentRainRound;
  const prevClosedEarly = Boolean(
    prevRound && (prevRound.endsAt > now + 2000 || triggeredByAdmin)
  );
  const prevAnchor =
    (prevRound?.endsAt && prevRound.endsAt > 0 ? prevRound.endsAt : 0) ||
    (store.rainHistory[0]?.endsAt && store.rainHistory[0].endsAt > 0 ? store.rainHistory[0].endsAt : 0) ||
    store.nextRainAt ||
    0;

  // Close existing live round if admin triggers manually
  if (store.currentRainRound && store.currentRainRound.status === 'LIVE') {
    closeRainRound(triggeredByAdmin);
  }

  const { rewardPercent, minBalanceUsd, dropIntervalMinutes, claimWindowMinutes, payoutCurrency } =
    store.rainConfig;
  const maxClaimUsd = store.rainConfig.maxClaimUsd ?? 1;

  const isManualOverride = typeof overrideWindowMinutes === 'number' && overrideWindowMinutes >= 1;
  const totalCycleMinutes = isManualOverride
    ? Math.round(overrideWindowMinutes)
    : Math.max(1, Math.round(dropIntervalMinutes || 60));
  const joinWinMinutes = isManualOverride
    ? totalCycleMinutes
    : Math.min(totalCycleMinutes, Math.max(1, Math.round(claimWindowMinutes || 5)));
  const waitMinutes = Math.max(0, totalCycleMinutes - joinWinMinutes);
  const cycleMs = totalCycleMinutes * 60_000;

  const { startedAt, endsAt } =
    triggeredByAdmin || isManualOverride
      ? { startedAt: now, endsAt: now + cycleMs }
      : computeAnchoredCycleTimes(now, cycleMs, prevAnchor, prevClosedEarly && !prevRound);

  const roundId = `RND-${Math.floor(now / 1000)}`;
  const botTarget = 10 + Math.floor(Math.random() * 6);
  const selectedBotIds = selectRandomWagerBots(botTarget);
  const round: RainRound = {
    roundId,
    rainType: 'balance',
    status: 'LIVE',
    startedAt,
    endsAt,
    joinWindowMinutes: joinWinMinutes,
    rewardPercent,
    minBalanceUsd,
    maxClaimUsd,
    botJoinTargetCount: botTarget,
    selectedBotIds,
    payoutCurrency,
    participants: [],
    claims: [],
    totalUsdDistributed: 0,
    totalCryptoDistributed: 0,
  };

  store.currentRainRound = round;
  store.nextRainAt = isManualOverride
    ? now + Math.max(1, dropIntervalMinutes) * 60_000
    : round.endsAt;

  const scheduleLabel =
    waitMinutes > 0
      ? `${totalCycleMinutes}m cycle (${waitMinutes}m wait + last ${joinWinMinutes}m Join window)`
      : `${joinWinMinutes}m live Join window`;

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'Rainbot',
    type: 'rainbot_live',
    text: `${triggeredByAdmin ? '[Manual Drop] ' : ''}Rain Round ${roundId} started — ${scheduleLabel}! Hold >= $${minBalanceUsd.toFixed(2)} USDT in Main Wallet and click "Join Rain" in the last ${joinWinMinutes}m before the drop (${rewardPercent}%, max $${maxClaimUsd.toFixed(2)} USDT to Rain Wallet).`,
    meta: {
      roundId,
      rainType: 'balance',
      rewardPercent,
      minBalanceUsd,
      maxClaimUsd,
      payoutCurrency,
      totalCycleMinutes,
      joinWinMinutes,
    },
    createdAt: now,
  });

  if (isDbLoaded()) {
    void upsertRainRoundDb(round).catch((err) => console.error('[DB] rain round upsert failed:', err));
    void persistPlatformStateNow().catch((err) =>
      console.error('[DB] start rain platformState persist failed:', err)
    );
  }
  broadcastRainState();
  return round;
}

export function closeRainRound(isManualEarly = false): RainRound | null {
  const round = store.currentRainRound;
  if (!round || round.status !== 'LIVE') return null;
  const now = Date.now();
  if (isManualEarly && round.endsAt > now + 2000) {
    round.endsAt = now;
  }

  const maxClaimUsd = round.maxClaimUsd ?? store.rainConfig.maxClaimUsd ?? 1;
  const participants = round.participants || [];
  const pct = round.rewardPercent || 0.3;

  for (const p of participants) {
    if (round.claims.some((c) => c.userId === p.userId)) continue;

    if (p.isBot) {
      const bot = store.bots[p.userId];
      if (!bot) continue;
      const usdAmount = Number((0.2 + Math.random() * 0.5).toFixed(2));
      const cryptoAmount = roundCrypto(
        round.payoutCurrency,
        usdToCurrency(round.payoutCurrency, usdAmount)
      );
      if (cryptoAmount <= 0) continue;

      const impliedBal = pct > 0 ? usdAmount / (pct / 100) : usdAmount;
      const claim = {
        userId: bot.id,
        username: bot.username,
        avatarUrl: bot.avatarUrl || p.avatarUrl,
        balanceUsdAtClaim: impliedBal,
        usdAmount,
        cryptoAmount,
        currency: round.payoutCurrency,
        percent: pct,
        claimedAt: Date.now(),
      };
      round.claims.push(claim);
      round.totalUsdDistributed += usdAmount;
      round.totalCryptoDistributed = roundCrypto(
        round.payoutCurrency,
        round.totalCryptoDistributed + cryptoAmount
      );
      continue;
    }

    const user = store.users[p.userId];
    if (!user || user.suspended) continue;

    const balanceUsd = getUsdValue(user.balances);
    const hasBypass = Boolean(user.rainBypassRequirements);
    if (!hasBypass && balanceUsd < round.minBalanceUsd) continue;

    const rawUsdAmount =
      hasBypass && balanceUsd < round.minBalanceUsd
        ? 0.01
        : balanceUsd * (pct / 100);
    const usdAmount = Math.min(rawUsdAmount, maxClaimUsd);
    const wasCapped = rawUsdAmount > maxClaimUsd;
    const cryptoAmount = roundCrypto(
      round.payoutCurrency,
      usdToCurrency(round.payoutCurrency, usdAmount)
    );
    if (cryptoAmount <= 0) continue;

    user.rainBalanceUsdt = roundCrypto(
      round.payoutCurrency,
      (user.rainBalanceUsdt || 0) + cryptoAmount
    );
    addWalletWagerRequirement(user, 'rain', usdAmount * 3);

    const tx = recordTransaction(
      user.id,
      'airdrop',
      round.payoutCurrency,
      cryptoAmount,
      `Hourly Rain ${round.roundId} -> Rain Wallet (${wasCapped ? `capped at $${maxClaimUsd.toFixed(2)} max` : hasBypass && balanceUsd < round.minBalanceUsd ? 'VIP Rain Bypass' : `${pct}% of $${balanceUsd.toFixed(2)}`} · 3x wager @ ≥1.2x)`,
      { walletType: 'rain', status: 'approved' }
    );
    void upsertUserDb(user).catch((err) => console.error('[DB] rain payout user failed:', err));
    void upsertTransactionDb(tx).catch((err) => console.error('[DB] rain payout tx failed:', err));

    const claim = {
      userId: user.id,
      username: user.username,
      avatarUrl: user.avatarUrl,
      balanceUsdAtClaim: balanceUsd,
      usdAmount,
      cryptoAmount,
      currency: round.payoutCurrency,
      percent: pct,
      claimedAt: Date.now(),
    };
    round.claims.push(claim);
    round.totalUsdDistributed += usdAmount;
    round.totalCryptoDistributed = roundCrypto(
      round.payoutCurrency,
      round.totalCryptoDistributed + cryptoAmount
    );
    notifyUserWalletUpdated(user.id);
  }

  round.totalUsdDistributed = Number(round.totalUsdDistributed.toFixed(4));
  round.status = 'CLOSED';
  store.rainHistory.unshift(round);
  if (store.rainHistory.length > 30) {
    store.rainHistory.length = 30;
  }

  const claimLines =
    round.claims.length > 0
      ? round.claims
          .map(
            (c) =>
              `${c.username}: $${c.usdAmount.toFixed(4)} (${formatCrypto(c.cryptoAmount, c.currency)} ${c.currency})`
          )
          .join(' · ')
      : 'No eligible joiners recorded this round.';

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'Rainbot',
    type: 'rainbot_report',
    text: `Balance Rain Drop (${round.roundId}) — ${round.claims.length} joiner${round.claims.length === 1 ? '' : 's'} paid totaling $${round.totalUsdDistributed.toFixed(4)} USD (${formatCrypto(round.totalCryptoDistributed, round.payoutCurrency)} ${round.payoutCurrency}). Payouts: ${claimLines}`,
    meta: {
      roundId: round.roundId,
      rainType: 'balance',
      claims: round.claims,
      totalUsdDistributed: round.totalUsdDistributed,
      totalCryptoDistributed: round.totalCryptoDistributed,
      payoutCurrency: round.payoutCurrency,
    },
    createdAt: Date.now(),
  });

  store.nextRainAt = round.endsAt;
  if (isDbLoaded()) {
    void upsertRainRoundDb(round).catch((err) => console.error('[DB] close rain round upsert failed:', err));
    void persistPlatformStateNow().catch((err) =>
      console.error('[DB] close rain platformState persist failed:', err)
    );
  }
  broadcastRainState();
  return round;
}

export function joinRainForUser(user: UserRecord) {
  if (user.suspended) {
    throw new Error('Suspended accounts cannot join hourly rain.');
  }
  const now = Date.now();
  const round = store.currentRainRound;
  if (!round || round.status !== 'LIVE' || now > round.endsAt) {
    throw new Error('No live rain round is currently open to join.');
  }
  const joinWindowMs = getRoundJoinWindowMs(round);
  if (round.endsAt - now > joinWindowMs) {
    const minsLeft = Math.ceil((round.endsAt - now - joinWindowMs) / 60_000);
    const joinMins = Math.max(1, Math.round(joinWindowMs / 60_000));
    throw new Error(
      `Join Rain button opens in the last ${joinMins} minute${joinMins === 1 ? '' : 's'} before the drop (~${minsLeft} min${minsLeft === 1 ? '' : 's'} remaining).`
    );
  }
  if (!Array.isArray(round.participants)) {
    round.participants = [];
  }
  if (round.participants.some((p) => p.userId === user.id)) {
    throw new Error('You have already joined this rain round.');
  }

  const balanceUsd = getUsdValue(user.balances);
  const hasBypass = Boolean(user.rainBypassRequirements);
  if (!hasBypass && balanceUsd < round.minBalanceUsd) {
    throw new Error(
      `Minimum $${round.minBalanceUsd.toFixed(2)} USD live wallet balance required to join (current: $${balanceUsd.toFixed(2)}).`
    );
  }

  const maxClaimUsd = round.maxClaimUsd ?? store.rainConfig.maxClaimUsd ?? 1;
  const rawUsdAmount =
    hasBypass && balanceUsd < round.minBalanceUsd
      ? 0.01
      : balanceUsd * (round.rewardPercent / 100);
  const estimatedUsd = Math.min(rawUsdAmount, maxClaimUsd);
  const estimatedCrypto = roundCrypto(
    round.payoutCurrency,
    usdToCurrency(round.payoutCurrency, estimatedUsd)
  );
  if (estimatedCrypto <= 0) {
    throw new Error('Calculated reward is too small to join.');
  }

  const participant: RainParticipant = {
    userId: user.id,
    username: user.username,
    avatarUrl: user.avatarUrl,
    balanceUsdAtJoin: balanceUsd,
    joinedAt: now,
    isBot: false,
  };

  round.participants.push(participant);
  saveNow();

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'Rainbot',
    type: 'rainbot_claim',
    text: `${user.username} joined Hourly Rain ${round.roundId}! (Est. $${estimatedUsd.toFixed(4)} USD / ${formatCrypto(estimatedCrypto, round.payoutCurrency)} ${round.payoutCurrency} at drop)`,
    meta: {
      roundId: round.roundId,
      userId: user.id,
      username: user.username,
      estimatedUsd,
      estimatedCrypto,
      currency: round.payoutCurrency,
    },
    createdAt: now,
  });

  notifyUserRainJoined(user.id, {
    roundId: round.roundId,
    estimatedUsd,
    estimatedCrypto,
    currency: round.payoutCurrency,
  });

  if (isDbLoaded()) {
    void upsertRainRoundDb(round).catch((err) => console.error('[DB] join rain upsert failed:', err));
  }
  broadcastRainState();

  return {
    participant,
    estimatedUsd,
    estimatedCrypto,
    currency: round.payoutCurrency,
  };
}

function selectRandomWagerBots(targetCount: number): string[] {
  const allBots = Object.values(store.bots || {});
  const rainEnabledBots = allBots.filter((b) => b.rainEnabled);
  const remainingBots = allBots.filter((b) => !b.rainEnabled);
  const shuffledPreferred = [...rainEnabledBots].sort(() => Math.random() - 0.5);
  const shuffledFallback = [...remainingBots].sort(() => Math.random() - 0.5);
  return [...shuffledPreferred, ...shuffledFallback]
    .slice(0, targetCount)
    .map((b) => b.id);
}

export function startWagerRainRound(
  triggeredByAdmin = false,
  overrideWindowMinutes?: number
): RainRound {
  const now = Date.now();
  const prevRound = store.currentWagerRainRound;
  const prevClosedEarly = Boolean(
    prevRound && (prevRound.endsAt > now + 2000 || triggeredByAdmin)
  );
  const prevAnchor =
    (prevRound?.endsAt && prevRound.endsAt > 0 ? prevRound.endsAt : 0) ||
    (store.wagerRainHistory[0]?.endsAt && store.wagerRainHistory[0].endsAt > 0
      ? store.wagerRainHistory[0].endsAt
      : 0) ||
    store.nextWagerRainAt ||
    0;

  if (store.currentWagerRainRound && store.currentWagerRainRound.status === 'LIVE') {
    closeWagerRainRound(triggeredByAdmin);
  }

  const potUsd = Math.max(0.01, Number(store.rainConfig.wagerRainPotUsd ?? 5));
  const minWagerUsd = Math.max(0, Number(store.rainConfig.wagerRainMinWagerUsd ?? 1000));
  const minOdd = Math.max(1.01, Number(store.rainConfig.wagerRainMinOdd ?? 1.2));
  const lookbackDays = Math.max(1, Math.round(store.rainConfig.wagerRainLookbackDays ?? 7));
  const intervalMin = Math.max(1, Math.round(store.rainConfig.wagerRainIntervalMinutes ?? 60));
  const joinCfgMin = Math.max(1, Math.round(store.rainConfig.wagerRainJoinWindowMinutes ?? 5));

  const isManualOverride = typeof overrideWindowMinutes === 'number' && overrideWindowMinutes >= 1;
  const totalCycleMinutes = isManualOverride ? Math.round(overrideWindowMinutes) : intervalMin;
  const joinWinMinutes = isManualOverride
    ? totalCycleMinutes
    : Math.min(totalCycleMinutes, joinCfgMin);
  const waitMinutes = Math.max(0, totalCycleMinutes - joinWinMinutes);
  const cycleMs = totalCycleMinutes * 60_000;

  const { startedAt, endsAt } =
    triggeredByAdmin || isManualOverride
      ? { startedAt: now, endsAt: now + cycleMs }
      : computeAnchoredCycleTimes(now, cycleMs, prevAnchor, prevClosedEarly && !prevRound);

  const botTarget = 10 + Math.floor(Math.random() * 6); // 10-15 bots
  const selectedBotIds = selectRandomWagerBots(botTarget);
  const roundId = `WGR-${Math.floor(now / 1000)}`;

  const round: RainRound = {
    roundId,
    rainType: 'wager',
    status: 'LIVE',
    startedAt,
    endsAt,
    joinWindowMinutes: joinWinMinutes,
    rewardPercent: 0,
    minBalanceUsd: 0,
    maxClaimUsd: potUsd,
    wagerPotUsd: potUsd,
    minWagerUsd,
    minOdd,
    lookbackDays,
    botJoinTargetCount: botTarget,
    selectedBotIds,
    payoutCurrency: 'USDT',
    participants: [],
    claims: [],
    totalUsdDistributed: 0,
    totalCryptoDistributed: 0,
  };

  store.currentWagerRainRound = round;
  store.nextWagerRainAt = isManualOverride ? now + intervalMin * 60_000 : round.endsAt;

  const scheduleLabel =
    waitMinutes > 0
      ? `${totalCycleMinutes}m cycle (${waitMinutes}m wait + last ${joinWinMinutes}m Join window)`
      : `${joinWinMinutes}m live Join window`;

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'Rainbot',
    type: 'rainbot_live',
    text: `${triggeredByAdmin ? '[Manual Wager Rain] ' : ''}Wager Rain ${roundId} started — $${potUsd.toFixed(2)} USDT Pot split equally among all joiners! ${scheduleLabel}. Req: $${minWagerUsd.toLocaleString()} wagered @ >=${minOdd.toFixed(2)}x odd in ${lookbackDays}d.`,
    meta: {
      roundId,
      rainType: 'wager',
      wagerPotUsd: potUsd,
      minWagerUsd,
      minOdd,
      lookbackDays,
      totalCycleMinutes,
      joinWinMinutes,
    },
    createdAt: now,
  });

  if (isDbLoaded()) {
    void upsertRainRoundDb(round).catch((err) => console.error('[DB] start wager rain upsert failed:', err));
    void persistPlatformStateNow().catch((err) =>
      console.error('[DB] start wager rain platformState persist failed:', err)
    );
  }
  broadcastRainState();
  return round;
}

export function closeWagerRainRound(isManualEarly = false): RainRound | null {
  const round = store.currentWagerRainRound;
  if (!round || round.status !== 'LIVE') return null;
  const now = Date.now();
  if (isManualEarly && round.endsAt > now + 2000) {
    round.endsAt = now;
  }

  const potUsd = Math.max(0.01, Number(round.wagerPotUsd ?? store.rainConfig.wagerRainPotUsd ?? 5));
  const participants = round.participants || [];
  const totalJoiners = participants.length;
  const equalShare = totalJoiners > 0 ? roundCrypto('USDT', potUsd / totalJoiners) : 0;

  if (totalJoiners > 0 && equalShare > 0) {
    const sharePct = Number((100 / totalJoiners).toFixed(2));
    for (const p of participants) {
      if (round.claims.some((c) => c.userId === p.userId)) continue;

      if (p.isBot) {
        const bot = store.bots[p.userId];
        const botUsd = Number((0.2 + Math.random() * 0.5).toFixed(2));
        round.claims.push({
          userId: p.userId,
          username: p.username,
          avatarUrl: bot?.avatarUrl || p.avatarUrl,
          balanceUsdAtClaim: 0,
          wagerUsdAtClaim: p.wagerUsdAtJoin ?? round.minWagerUsd ?? 1000,
          usdAmount: botUsd,
          cryptoAmount: botUsd,
          currency: 'USDT',
          percent: sharePct,
          claimedAt: Date.now(),
        });
        round.totalUsdDistributed += botUsd;
        round.totalCryptoDistributed = roundCrypto('USDT', round.totalCryptoDistributed + botUsd);
        continue;
      }

      const user = store.users[p.userId];
      if (!user || user.suspended) continue;

      user.rainBalanceUsdt = roundCrypto('USDT', (user.rainBalanceUsdt || 0) + equalShare);
      addWalletWagerRequirement(user, 'rain', equalShare * 3);

      const tx = recordTransaction(
        user.id,
        'airdrop',
        'USDT',
        equalShare,
        `Wager Rain ${round.roundId} -> Rain Wallet (Equal 1/${totalJoiners} share of $${potUsd.toFixed(2)} pot · 3x wager @ ≥1.2x)`,
        { walletType: 'rain', status: 'approved' }
      );
      void upsertUserDb(user).catch((err) => console.error('[DB] wager rain payout user failed:', err));
      void upsertTransactionDb(tx).catch((err) => console.error('[DB] wager rain payout tx failed:', err));

      round.claims.push({
        userId: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        balanceUsdAtClaim: getUsdValue(user.balances),
        wagerUsdAtClaim: p.wagerUsdAtJoin ?? 0,
        usdAmount: equalShare,
        cryptoAmount: equalShare,
        currency: 'USDT',
        percent: sharePct,
        claimedAt: Date.now(),
      });
      round.totalUsdDistributed += equalShare;
      round.totalCryptoDistributed = roundCrypto('USDT', round.totalCryptoDistributed + equalShare);
      notifyUserWalletUpdated(user.id);
    }
  }

  round.totalUsdDistributed = Number(round.totalUsdDistributed.toFixed(4));
  round.status = 'CLOSED';
  store.wagerRainHistory.unshift(round);
  if (store.wagerRainHistory.length > 30) {
    store.wagerRainHistory.length = 30;
  }

  const claimLines =
    round.claims.length > 0
      ? round.claims
          .slice(0, 6)
          .map((c) => `${c.username}: $${c.usdAmount.toFixed(4)}`)
          .join(' · ') + (round.claims.length > 6 ? ` · +${round.claims.length - 6} more` : '')
      : 'No joiners recorded this round.';

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'Rainbot',
    type: 'rainbot_report',
    text: `Wager Rain Drop (${round.roundId}) — $${potUsd.toFixed(2)} Pot split equally across ${round.claims.length} joiner${round.claims.length === 1 ? '' : 's'} ($${equalShare.toFixed(4)} USDT each). Payouts: ${claimLines}`,
    meta: {
      roundId: round.roundId,
      rainType: 'wager',
      wagerPotUsd: potUsd,
      equalShareUsdt: equalShare,
      claims: round.claims,
      totalUsdDistributed: round.totalUsdDistributed,
      totalCryptoDistributed: round.totalCryptoDistributed,
      payoutCurrency: 'USDT',
    },
    createdAt: Date.now(),
  });

  store.nextWagerRainAt = round.endsAt;
  if (isDbLoaded()) {
    void upsertRainRoundDb(round).catch((err) => console.error('[DB] close wager rain upsert failed:', err));
    void persistPlatformStateNow().catch((err) =>
      console.error('[DB] close wager rain platformState persist failed:', err)
    );
  }
  broadcastRainState();
  return round;
}

export function joinWagerRainForUser(user: UserRecord) {
  if (user.suspended) {
    throw new Error('Suspended accounts cannot join wager rain.');
  }
  const now = Date.now();
  const round = store.currentWagerRainRound;
  if (!round || round.status !== 'LIVE' || now > round.endsAt) {
    throw new Error('No live wager rain round is currently open to join.');
  }
  const joinWindowMs = getWagerRoundJoinWindowMs(round);
  if (round.endsAt - now > joinWindowMs) {
    const minsLeft = Math.ceil((round.endsAt - now - joinWindowMs) / 60_000);
    const joinMins = Math.max(1, Math.round(joinWindowMs / 60_000));
    throw new Error(
      `Wager Rain Join opens in the last ${joinMins} minute${joinMins === 1 ? '' : 's'} before the drop (~${minsLeft} min${minsLeft === 1 ? '' : 's'} remaining).`
    );
  }
  if (!Array.isArray(round.participants)) {
    round.participants = [];
  }
  if (round.participants.some((p) => p.userId === user.id)) {
    throw new Error('You have already joined this wager rain round.');
  }

  const minWagerUsd = round.minWagerUsd ?? store.rainConfig.wagerRainMinWagerUsd ?? 1000;
  const minOdd = round.minOdd ?? store.rainConfig.wagerRainMinOdd ?? 1.2;
  const lookbackDays = round.lookbackDays ?? store.rainConfig.wagerRainLookbackDays ?? 7;
  const qualifiedUsd = getUserQualifiedWagerUsd(user, minOdd, lookbackDays, now);
  const hasBypass = Boolean(user.rainBypassRequirements);

  if (!hasBypass && qualifiedUsd + 1e-9 < minWagerUsd) {
    throw new Error(
      `Requires $${minWagerUsd.toLocaleString()} wagered at >=${minOdd.toFixed(2)}x odd in the last ${lookbackDays} days (current: $${qualifiedUsd.toFixed(2)}).`
    );
  }

  const potUsd = Math.max(0.01, Number(round.wagerPotUsd ?? store.rainConfig.wagerRainPotUsd ?? 5));
  const participant: RainParticipant = {
    userId: user.id,
    username: user.username,
    avatarUrl: user.avatarUrl,
    balanceUsdAtJoin: getUsdValue(user.balances),
    wagerUsdAtJoin: qualifiedUsd,
    joinedAt: now,
    isBot: false,
  };

  round.participants.push(participant);
  const estimatedUsd = roundCrypto('USDT', potUsd / Math.max(1, round.participants.length));
  saveNow();

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'Rainbot',
    type: 'rainbot_claim',
    text: `${user.username} joined Wager Rain ${round.roundId}! (Qual. Wager: $${qualifiedUsd.toFixed(2)} · Est. Equal Share: $${estimatedUsd.toFixed(4)} USDT)`,
    meta: {
      roundId: round.roundId,
      rainType: 'wager',
      userId: user.id,
      username: user.username,
      estimatedUsd,
      estimatedCrypto: estimatedUsd,
      currency: 'USDT',
    },
    createdAt: now,
  });

  notifyUserRainJoined(user.id, {
    roundId: round.roundId,
    rainType: 'wager',
    estimatedUsd,
    estimatedCrypto: estimatedUsd,
    currency: 'USDT',
  });

  if (isDbLoaded()) {
    void upsertRainRoundDb(round).catch((err) => console.error('[DB] join wager rain upsert failed:', err));
  }
  broadcastRainState();

  return {
    participant,
    estimatedUsd,
    estimatedCrypto: estimatedUsd,
    currency: 'USDT' as const,
  };
}

export function joinWagerRainForBot(bot: BotUserRecord, round: RainRound): RainParticipant {
  if (!Array.isArray(round.participants)) {
    round.participants = [];
  }
  if (round.participants.some((p) => p.userId === bot.id)) {
    throw new Error(`${bot.username} already joined wager rain.`);
  }
  const minWager = round.minWagerUsd ?? store.rainConfig.wagerRainMinWagerUsd ?? 1000;
  const wagerSnap = Number((minWager + 50 + Math.random() * 1450).toFixed(2));
  const participant: RainParticipant = {
    userId: bot.id,
    username: bot.username,
    avatarUrl: bot.avatarUrl,
    balanceUsdAtJoin: 0,
    wagerUsdAtJoin: wagerSnap,
    joinedAt: Date.now(),
    isBot: true,
  };
  round.participants.push(participant);
  return participant;
}

interface BotDialogueThread {
  topic: string;
  openers: string[];
  replies: string[];
}

const BOT_DIALOGUE_THREADS: BotDialogueThread[] = [
  {
    topic: 'no-wager-wallet',
    openers: [
      'ngl the fact deposited usdt has zero playthrough lock is why i keep my roll here',
      'wait so if i deposit $50 in main wallet i can literally pull it whenever without rolling 1x?',
      'more wallet than casino vibe is real lol, tested a small bep20 withdraw earlier and no rollover bs',
    ],
    replies: [
      '@{prev} yeah main wallet is 0x wager, only rain and bonus wallets have playthrough',
      '@{prev} facts, keeping rain & bonus in their own wallets is way cleaner than locking deposits',
      '@{prev} yep pulled $40 on erc20 earlier straight from main, didnt touch my rain balance',
      '@{prev} honestly refreshing when sites dont trap your deposit behind random rules',
    ],
  },
  {
    topic: 'rain-wallet-transfer',
    openers: [
      'just finished my 3x on rain wallet, hitting that transfer to main button felt so good',
      'anyone know how close you have to be to clear rain wallet? mine says $0.40 left',
      'rainbot blessed me 0.65 earlier, gonna run 3-mine vault to unlock it',
    ],
    replies: [
      '@{prev} two quick 1.3x bets on mines or dice and you unlock it straight to main',
      '@{prev} nicee! once it hits $0 left the transfer button in wallet opens up immediately',
      '@{prev} bot rains drop straight into rain wallet too so it builds up quick if u hang out here',
      '@{prev} gl bro dont rip it on the last roll lol',
    ],
  },
  {
    topic: 'mines-vault',
    openers: [
      'running 4 mines tonight, been hitting 5 gems pretty steady',
      'why do i always click the exact corner mine on tile 6 smh',
      'anyone else prefer 3 mines slow grind vs 10 mines yolo?',
      'just cashed 3.8x on mines right before clicking the bottom right tile lmao',
    ],
    replies: [
      '@{prev} corners are cursed fr, middle row treats me way better',
      '@{prev} 3 mines steady 1.5x cashouts is the move for clearing bonus wallet',
      '@{prev} haha smart cashout, greed gets me every single time on tile 5',
      '@{prev} i do 5 mines 3 clicks and dip, clean 1.8x',
    ],
  },
  {
    topic: 'dice-session',
    openers: [
      'dice under 48 has been printing for the last ten minutes',
      'switched to over 65 at 2.8x and hit 3 in a row lets gooo',
      'rolled 49.98 when i needed over 50.00 pain',
    ],
    replies: [
      '@{prev} oof 0.02 off hurts my soul',
      '@{prev} try flipping high/low every 4 rolls, works weirdly well for me',
      '@{prev} nice streak! lock some profit back into main wallet before tilting',
      '@{prev} clean hits, i only roll dice >= 1.25x so every roll counts toward unlocks',
    ],
  },
  {
    topic: 'tower-climb',
    openers: [
      'made it to floor 6 on medium tower and my hands were shaking lol',
      'tower hard mode is pure adrenaline, hit floor 4 and instantly cashed',
      'anyone climbing amber tower right now? floor 3 traps been sneaky',
    ],
    replies: [
      '@{prev} floor 6 is wild i usually bail at 4',
      '@{prev} easy mode 3-door climb is chill when im multitasking',
      '@{prev} never chase floor 8 unless its house money haha',
    ],
  },
  {
    topic: 'blackjack-tables',
    openers: [
      'dealer pulled a 6 card 21 on my 20 just now bruh',
      'dealt ace king on the first hand! 3:2 blackjack payout hits different',
      'always split 8s or double 11 against dealer 5, trust the math',
    ],
    replies: [
      '@{prev} textbook play right there, doubled 11 into a face card earlier',
      '@{prev} dealer 6-card 21 is brutal lol take a breather on baccarat',
      '@{prev} the new felt table looks crisp too ngl',
    ],
  },
  {
    topic: 'baccarat-shoe',
    openers: [
      'banker just went 5 in a row on baccarat who caught that',
      'anyone betting tie on baccarat or sticking to banker 1.95x?',
      'natural 9 vs dealer 8 on punto banco sheesh',
    ],
    replies: [
      '@{prev} banker streak is real, rode the last 3 hands',
      '@{prev} i sprinkle tiny on tie sometimes just for the 9x pop',
      '@{prev} clean natural! provably fair seed check passed too',
    ],
  },
  {
    topic: 'bonus-wallet',
    openers: [
      'working through my bonus wallet with low risk dice atm',
      'love how bonus wallet doesnt mix with my deposited usdt at all',
      'halfway through my bonus playthrough already, transfers straight to main after',
    ],
    replies: [
      '@{prev} yeah separate wallets is super transparent, easy to track what needs wagering',
      '@{prev} gl clearing it! watch out for pushes on bj since 1.00x doesnt count',
      '@{prev} same just ticking off >= 1.20x bets steadily',
    ],
  },
  {
    topic: 'community-banter',
    openers: [
      'evening everyone hows the session going tonight',
      'chat moving nice and lively today, gl on the next rain drop',
      'coffee + dice rolls + waiting on hourly rainbot = peak chill',
      'anyone waiting on the last 5 mins window for rainbot?',
    ],
    replies: [
      '@{prev} going solid! up a bit on mines and waiting on the next drop',
      '@{prev} glgl everyone, hope someone drops a chat rain soon too',
      '@{prev} yep holding main balance ready for the join window',
      '@{prev} always good vibes in here, gl on your rolls',
    ],
  },
];

const BOT_DEFAULT_PHRASES = [
  'gg nice win whoever just smacked that mines board',
  'just moved my unlocked rain balance over to main wallet',
  'gl everyone on the next drop',
  '3 mines 4 clicks and out, never fails',
  'anyone else watching the live bets feed?',
  'zero wager on main deposits feels so much fairer than other sites',
  'doubled down 11 and caught a 10 lets gooo',
  'banker 1.95x treating me nice tonight',
  'missed the corner trap by one tile on tower lol',
  'bep20 fees are basically nothing, love having both chains',
  'remember bets need 1.20x+ to count for rain & bonus wallet unlocks',
  'rainbot is the real mvp in this room',
  'sheesh someone just hit a huge dice roll',
  'slow and steady wins the playthrough grind',
  'taking a quick break after that 4x tower cashout',
  'anyone tried swapping client seed in provably fair yet? works instant',
  'lfg hourly rain window coming up soon',
  'first blackjack hand of the day and dealer busts on 24 haha',
  'keeping my main wallet untouched while playing from rain wallet is elite',
  'cheers to whoever dropped that last chat rain!',
];

let activeThreadIndex = Math.floor(Math.random() * BOT_DIALOGUE_THREADS.length);
let activeThreadStep = 0;
let lastBotSpeaker: BotUserRecord | null = null;

function pickFreshLine(candidates: string[], fallbackPool: string[]): string {
  const recentSet = new Set(store.chatMessages.slice(-35).map((m) => m.text.toLowerCase()));
  const fresh = candidates.filter((line) => !recentSet.has(line.toLowerCase()));
  const source = fresh.length > 0 ? fresh : fallbackPool;
  return source[Math.floor(Math.random() * source.length)];
}

function getRecentChatterUsername(excludeBotUsername: string): string {
  const recent = store.chatMessages
    .slice(-8)
    .filter(
      (m) =>
        m.type === 'user' &&
        m.username &&
        m.username !== excludeBotUsername &&
        m.username !== 'ADMIN'
    );
  if (recent.length > 0) {
    return recent[Math.floor(Math.random() * recent.length)].username;
  }
  return lastBotSpeaker && lastBotSpeaker.username !== excludeBotUsername
    ? lastBotSpeaker.username
    : 'everyone';
}

export function postBotChatMessage(bot: BotUserRecord, customText?: string): ChatMessage {
  let text = customText && customText.trim() ? customText.trim() : '';

  if (!text) {
    if (bot.customPhrases && bot.customPhrases.length > 0) {
      text = pickFreshLine(bot.customPhrases, bot.customPhrases);
    } else {
      const roll = Math.random();
      // 30% chance of casual spontaneous standalone message, 70% chance of multi-bot topic thread
      if (roll < 0.3 && activeThreadStep === 0) {
        text = pickFreshLine(BOT_DEFAULT_PHRASES, BOT_DEFAULT_PHRASES);
      } else {
        const thread = BOT_DIALOGUE_THREADS[activeThreadIndex % BOT_DIALOGUE_THREADS.length];
        if (activeThreadStep === 0 || !lastBotSpeaker) {
          text = pickFreshLine(thread.openers, thread.openers);
          activeThreadStep = 1;
        } else {
          const targetName = getRecentChatterUsername(bot.username);
          const renderedReplies = thread.replies.map((tpl) => tpl.replace('{prev}', targetName));
          text = pickFreshLine(renderedReplies, renderedReplies);
          activeThreadStep += 1;
          if (activeThreadStep > 2 + Math.floor(Math.random() * 2)) {
            activeThreadIndex =
              (activeThreadIndex + 1 + Math.floor(Math.random() * (BOT_DIALOGUE_THREADS.length - 1))) %
              BOT_DIALOGUE_THREADS.length;
            activeThreadStep = 0;
          }
        }
      }
    }
  }

  const msg: ChatMessage = {
    id: `msg-${crypto.randomUUID()}`,
    userId: bot.id,
    username: bot.username,
    avatarUrl: bot.avatarUrl || pickRandomBotAvatar(),
    type: 'user',
    text,
    createdAt: Date.now(),
  };
  bot.lastChattedAt = msg.createdAt;
  lastBotSpeaker = bot;
  if (isDbLoaded()) {
    void upsertBotDb(bot).catch((err) => console.error('[DB] bot chat timestamp failed:', err));
  }
  broadcastChatMessage(msg);
  return msg;
}

export function triggerBotChatRain(bot: BotUserRecord): {
  totalAmountUsdt: number;
  recipientsCount: number;
} {
  const dropTotal = Number((0.1 + Math.random() * 0.6).toFixed(2));
  const onlineHumanIds = new Set<string>();
  for (const c of clients) {
    if (!c.userId || c.ws.readyState !== 1) continue;
    const u = store.users[c.userId];
    if (u && !u.suspended && !u.isAdmin) {
      onlineHumanIds.add(u.id);
    }
  }

  const allBots = Object.values(store.bots || {}).filter(
    (b) => b.id !== bot.id && b.rainEnabled
  );
  const botRecipientSample = allBots
    .sort(() => Math.random() - 0.5)
    .slice(0, Math.max(2, Math.min(4, allBots.length)));

  const recipientsCount = onlineHumanIds.size + botRecipientSample.length;
  const perShareRaw = recipientsCount > 0 ? dropTotal / recipientsCount : dropTotal;
  const perShare = Math.max(0.01, roundCrypto('USDT', perShareRaw));

  for (const uid of onlineHumanIds) {
    const u = store.users[uid];
    if (!u) continue;
    u.rainBalanceUsdt = roundCrypto('USDT', (u.rainBalanceUsdt || 0) + perShare);
    addWalletWagerRequirement(u, 'rain', perShare * 3);
    const tx = recordTransaction(
      u.id,
      'airdrop',
      'USDT',
      perShare,
      `Community Rain -> Rain Wallet (${perShare.toFixed(4)} USDT · 3x wager @ ≥1.2x)`,
      { walletType: 'rain', status: 'approved' }
    );
    void upsertUserDb(u).catch((err) => console.error('[DB] bot rain user failed:', err));
    void upsertTransactionDb(tx).catch((err) => console.error('[DB] bot rain tx failed:', err));
    notifyUserWalletUpdated(u.id);
  }

  const recipientNames = [
    ...Array.from(onlineHumanIds)
      .map((id) => store.users[id]?.username)
      .filter(Boolean),
    ...botRecipientSample.map((b) => b.username),
  ].slice(0, 4);

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'Rainbot',
    type: 'rainbot_claim',
    text: `@${bot.username} drop event: ${dropTotal.toFixed(2)} USDT across ${Math.max(1, recipientsCount)} active players (${recipientNames.join(', ')}${recipientsCount > recipientNames.length ? ', ...' : ''}).`,
    meta: {
      fromBotId: bot.id,
      fromBotUsername: bot.username,
      totalUsd: dropTotal,
      perShareUsdt: perShare,
      recipientsCount,
    },
    createdAt: Date.now(),
  });

  saveNow();
  return { totalAmountUsdt: dropTotal, recipientsCount };
}

export function joinRainForBot(bot: BotUserRecord): RainParticipant {
  const round = store.currentRainRound;
  if (!round || round.status !== 'LIVE' || Date.now() > round.endsAt) {
    throw new Error('No live rain round is currently open.');
  }
  if (!Array.isArray(round.participants)) {
    round.participants = [];
  }
  if (round.participants.some((p) => p.userId === bot.id)) {
    throw new Error(`${bot.username} has already joined this round.`);
  }
  const usdAmount = Number((0.2 + Math.random() * 0.5).toFixed(2));
  const pct = round.rewardPercent || 0.3;
  const impliedBal = pct > 0 ? usdAmount / (pct / 100) : usdAmount;
  const participant: RainParticipant = {
    userId: bot.id,
    username: bot.username,
    avatarUrl: bot.avatarUrl,
    balanceUsdAtJoin: impliedBal,
    joinedAt: Date.now(),
    isBot: true,
  };

  bot.lastClaimedRoundId = round.roundId;
  round.participants.push(participant);
  saveNow();
  if (isDbLoaded()) {
    void upsertBotDb(bot).catch((err) => console.error('[DB] bot join rain failed:', err));
    void upsertRainRoundDb(round).catch((err) => console.error('[DB] bot join rain round failed:', err));
  }
  broadcastRainState();
  return participant;
}

// =======================
// ADMIN COIN DROP ENGINE
// =======================
export function createCoinDrop(params: {
  title?: string;
  potUsdt: number;
  maxParticipants: number;
  durationMinutes: number;
  minBalanceUsd: number;
  minWagerUsd: number;
  lookbackDays: number;
  minOdd: number;
  wagerMultiplier: number;
  createdBy: string;
}): CoinDropRecord {
  const now = Date.now();
  if (!Array.isArray(store.coinDrops)) store.coinDrops = [];

  const durationMin = Math.max(1, Math.min(180, Math.round(params.durationMinutes)));
  const drop: CoinDropRecord = {
    id: `CDP-${Math.floor(now / 1000)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    title: (params.title || 'Admin Coin Drop').trim().slice(0, 80) || 'Admin Coin Drop',
    potUsdt: Number(Math.max(0.1, params.potUsdt).toFixed(2)),
    maxParticipants: Math.max(1, Math.min(500, Math.round(params.maxParticipants))),
    minBalanceUsd: Math.max(0, Number(params.minBalanceUsd || 0)),
    minWagerUsd: Math.max(0, Number(params.minWagerUsd || 0)),
    lookbackDays: Math.max(1, Math.min(365, Math.round(params.lookbackDays || 7))),
    minOdd: Math.max(1.01, Number(params.minOdd || 1.2)),
    wagerMultiplier: Math.max(0, Number(params.wagerMultiplier || 0)),
    status: 'LIVE',
    startedAt: now,
    endsAt: now + durationMin * 60_000,
    participants: [],
    claims: [],
    totalDistributedUsd: 0,
    createdBy: params.createdBy,
  };

  store.coinDrops.unshift(drop);
  if (store.coinDrops.length > 40) store.coinDrops.length = 40;

  const reqParts: string[] = [];
  if (drop.minBalanceUsd > 0) reqParts.push(`Min Bal $${drop.minBalanceUsd.toFixed(2)}`);
  if (drop.minWagerUsd > 0) reqParts.push(`Min Wager $${drop.minWagerUsd.toLocaleString()} (${drop.lookbackDays}d @ ≥${drop.minOdd.toFixed(2)}x)`);
  const reqSummary = reqParts.length > 0 ? reqParts.join(' · ') : 'Open to all verified players';

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'ADMIN Coin Drop',
    isAdmin: true,
    type: 'coindrop_live',
    text: `${drop.title} (${drop.id}) — $${drop.potUsdt.toFixed(2)} USDT pot for up to ${drop.maxParticipants} joiners (${durationMin}m). ${reqSummary}`,
    meta: { coinDropId: drop.id },
    createdAt: now,
  });

  saveNow();
  if (isDbLoaded()) {
    void upsertCoinDropDb(drop).catch((err) => console.error('[DB] coinDrop upsert failed:', err));
  }
  broadcastCoinDrops();
  return drop;
}

export function joinCoinDropForUser(user: UserRecord, dropId: string): {
  drop: CoinDropRecord;
  settled: boolean;
} {
  if (user.suspended) {
    throw new Error('Suspended accounts cannot join coin drops.');
  }
  if (!Array.isArray(store.coinDrops)) store.coinDrops = [];
  const drop = store.coinDrops.find((d) => d.id === dropId);
  if (!drop || drop.status !== 'LIVE' || Date.now() >= drop.endsAt) {
    throw new Error('This coin drop has already ended.');
  }
  if (drop.participants.some((p) => p.userId === user.id)) {
    throw new Error('You have already joined this coin drop.');
  }
  if (drop.participants.length >= drop.maxParticipants) {
    throw new Error('All coin drop spots have been claimed.');
  }

  const balUsd = getUsdValue(user.balances);
  const hasBypass = Boolean(user.rainBypassRequirements);
  if (!hasBypass && balUsd + 1e-9 < drop.minBalanceUsd) {
    throw new Error(
      `Minimum $${drop.minBalanceUsd.toFixed(2)} Main Wallet USDT balance required (current: $${balUsd.toFixed(2)}).`
    );
  }
  const qualifiedWager = getUserQualifiedWagerUsd(user, drop.minOdd, drop.lookbackDays);
  if (!hasBypass && qualifiedWager + 1e-9 < drop.minWagerUsd) {
    throw new Error(
      `Requires $${drop.minWagerUsd.toLocaleString()} wagered @ ≥${drop.minOdd.toFixed(2)}x in ${drop.lookbackDays}d (current: $${qualifiedWager.toFixed(2)}).`
    );
  }

  drop.participants.push({
    userId: user.id,
    username: user.username,
    avatarUrl: user.avatarUrl,
    balanceUsdAtJoin: balUsd,
    wagerUsdAtJoin: qualifiedWager,
    joinedAt: Date.now(),
  });

  let settled = false;
  if (drop.participants.length >= drop.maxParticipants) {
    settleCoinDrop(drop.id);
    settled = true;
  } else {
    saveNow();
    if (isDbLoaded()) {
      void upsertCoinDropDb(drop).catch((err) => console.error('[DB] coinDrop join upsert failed:', err));
    }
    broadcastCoinDrops();
  }
  return { drop, settled };
}

export function settleCoinDrop(dropId: string): CoinDropRecord | null {
  if (!Array.isArray(store.coinDrops)) store.coinDrops = [];
  const drop = store.coinDrops.find((d) => d.id === dropId);
  if (!drop || drop.status !== 'LIVE') return null;

  const totalJoiners = drop.participants.length;
  const share = totalJoiners > 0 ? roundCrypto('USDT', drop.potUsdt / totalJoiners) : 0;
  const walletType: 'main' | 'bonus' = drop.wagerMultiplier > 0 ? 'bonus' : 'main';
  const now = Date.now();

  if (totalJoiners > 0 && share > 0) {
    for (const p of drop.participants) {
      const user = store.users[p.userId];
      if (!user || user.suspended) continue;

      if (walletType === 'bonus') {
        user.bonusBalanceUsdt = roundCrypto('USDT', (user.bonusBalanceUsdt || 0) + share);
        addWalletWagerRequirement(user, 'bonus', share * drop.wagerMultiplier);
      } else {
        user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + share);
      }

      const tx = recordTransaction(
        user.id,
        'airdrop',
        'USDT',
        share,
        `Coin Drop ${drop.title} (${drop.id}) -> ${walletType === 'bonus' ? `Bonus Wallet (${drop.wagerMultiplier}x wager)` : 'Main Wallet (0x wager)'}`,
        { walletType, status: 'approved' }
      );
      void upsertUserDb(user).catch((err) => console.error('[DB] coinDrop user failed:', err));
      void upsertTransactionDb(tx).catch((err) => console.error('[DB] coinDrop tx failed:', err));

      drop.claims.push({
        userId: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        usdAmount: share,
        walletType,
        claimedAt: now,
      });
      drop.totalDistributedUsd = Number((drop.totalDistributedUsd + share).toFixed(4));
      notifyUserWalletUpdated(user.id);
      notifyUserTransactionEvent(user.id, {
        id: `notif_${crypto.randomUUID().slice(0, 12)}`,
        txId: tx.id,
        type: 'tip',
        status: 'approved',
        amount: share,
        message: `Coin Drop "${drop.title}" settled: +${share.toFixed(4)} USDT credited to your ${walletType === 'bonus' ? 'Bonus' : 'Main'} Wallet!`,
        createdAt: now,
      });
    }
  }

  drop.status = 'ENDED';
  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'ADMIN Coin Drop',
    isAdmin: true,
    type: 'coindrop_report',
    text:
      drop.claims.length > 0
        ? `Coin Drop "${drop.title}" settled! ${drop.claims.length} player${drop.claims.length === 1 ? '' : 's'} received $${share.toFixed(4)} USDT each ($${drop.totalDistributedUsd.toFixed(2)} distributed).`
        : `Coin Drop "${drop.title}" ended with 0 participants.`,
    meta: {
      coinDropId: drop.id,
      title: drop.title,
      potUsdt: drop.potUsdt,
      totalDistributedUsd: drop.totalDistributedUsd,
      claims: drop.claims,
    },
    createdAt: now,
  });

  saveNow();
  if (isDbLoaded()) {
    void upsertCoinDropDb(drop).catch((err) => console.error('[DB] coinDrop settle failed:', err));
  }
  broadcastCoinDrops();
  return drop;
}

// =======================
// ADMIN TRIVIA ENGINE
// =======================
function normalizeTriviaAnswer(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function createTriviaDrop(params: {
  question: string;
  answer: string;
  hint?: string;
  rewardUsdt: number;
  maxWinners: number;
  wagerMultiplier: number;
  durationMinutes: number;
  createdBy: string;
}): TriviaDropRecord {
  const now = Date.now();
  if (!Array.isArray(store.triviaDrops)) store.triviaDrops = [];

  const durationMin = Math.max(1, Math.min(180, Math.round(params.durationMinutes)));
  const trivia: TriviaDropRecord = {
    id: `TRV-${Math.floor(now / 1000)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    question: params.question.trim().slice(0, 220),
    hint: params.hint?.trim().slice(0, 120) || undefined,
    answer: params.answer.trim().slice(0, 120),
    rewardUsdt: Number(Math.max(0.05, params.rewardUsdt).toFixed(2)),
    maxWinners: Math.max(1, Math.min(50, Math.round(params.maxWinners))),
    wagerMultiplier: Math.max(0, Number(params.wagerMultiplier || 0)),
    status: 'LIVE',
    startedAt: now,
    endsAt: now + durationMin * 60_000,
    winners: [],
    createdBy: params.createdBy,
  };

  store.triviaDrops.unshift(trivia);
  if (store.triviaDrops.length > 40) store.triviaDrops.length = 40;

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'ADMIN Trivia',
    isAdmin: true,
    type: 'trivia_live',
    text: `TRIVIA LIVE ($${trivia.rewardUsdt.toFixed(2)} USDT · ${trivia.maxWinners} winner${trivia.maxWinners === 1 ? '' : 's'}): ${trivia.question}`,
    meta: { triviaId: trivia.id },
    createdAt: now,
  });

  saveNow();
  if (isDbLoaded()) {
    void upsertTriviaDropDb(trivia).catch((err) => console.error('[DB] trivia upsert failed:', err));
  }
  broadcastTriviaDrops();
  return trivia;
}

export function submitTriviaAnswerForUser(
  user: UserRecord,
  triviaId: string | null,
  rawGuess: string
): {
  correct: boolean;
  trivia?: ReturnType<typeof sanitizeTriviaForClient>;
  alreadyWon?: boolean;
  walletType?: 'main' | 'bonus';
  amountUsdt?: number;
} {
  if (user.suspended) {
    throw new Error('Suspended accounts cannot claim trivia rewards.');
  }
  if (!Array.isArray(store.triviaDrops)) store.triviaDrops = [];
  const now = Date.now();
  const trivia = triviaId
    ? store.triviaDrops.find((t) => t.id === triviaId)
    : store.triviaDrops.find((t) => t.status === 'LIVE' && now < t.endsAt);

  if (!trivia || trivia.status !== 'LIVE' || now >= trivia.endsAt) {
    throw new Error('This trivia round has already ended.');
  }
  if (trivia.winners.some((w) => w.userId === user.id)) {
    return { correct: false, alreadyWon: true, trivia: sanitizeTriviaForClient(trivia) };
  }
  if (trivia.winners.length >= trivia.maxWinners) {
    throw new Error('All trivia winner slots have already been claimed.');
  }

  const cleanGuess = normalizeTriviaAnswer(rawGuess);
  const cleanExpected = normalizeTriviaAnswer(trivia.answer);
  if (!cleanGuess || cleanGuess !== cleanExpected) {
    return { correct: false, trivia: sanitizeTriviaForClient(trivia) };
  }

  const walletType: 'main' | 'bonus' = trivia.wagerMultiplier > 0 ? 'bonus' : 'main';
  const reward = roundCrypto('USDT', trivia.rewardUsdt);

  if (walletType === 'bonus') {
    user.bonusBalanceUsdt = roundCrypto('USDT', (user.bonusBalanceUsdt || 0) + reward);
    addWalletWagerRequirement(user, 'bonus', reward * trivia.wagerMultiplier);
  } else {
    user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + reward);
  }

  const tx = recordTransaction(
    user.id,
    'airdrop',
    'USDT',
    reward,
    `Chat Trivia Winner (${trivia.id}) -> ${walletType === 'bonus' ? `Bonus Wallet (${trivia.wagerMultiplier}x wager)` : 'Main Wallet (0x wager)'}`,
    { walletType, status: 'approved' }
  );
  void upsertUserDb(user).catch((err) => console.error('[DB] trivia user failed:', err));
  void upsertTransactionDb(tx).catch((err) => console.error('[DB] trivia tx failed:', err));

  trivia.winners.push({
    userId: user.id,
    username: user.username,
    avatarUrl: user.avatarUrl,
    amountUsdt: reward,
    walletType,
    answeredAt: now,
  });

  if (trivia.winners.length >= trivia.maxWinners) {
    trivia.status = 'SOLVED';
  }

  notifyUserWalletUpdated(user.id);
  notifyUserTransactionEvent(user.id, {
    id: `notif_${crypto.randomUUID().slice(0, 12)}`,
    txId: tx.id,
    type: 'tip',
    status: 'approved',
    amount: reward,
    message: `Trivia Solved! +${reward.toFixed(2)} USDT credited to your ${walletType === 'bonus' ? 'Bonus' : 'Main'} Wallet.`,
    createdAt: now,
  });

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'ADMIN Trivia',
    isAdmin: true,
    type: 'trivia_winner',
    text: `${user.username} answered correctly and won +${reward.toFixed(2)} USDT! Answer: "${trivia.answer}"`,
    meta: {
      triviaId: trivia.id,
      winnerUsername: user.username,
      winnerAvatarUrl: user.avatarUrl,
      rewardUsdt: reward,
      walletType,
      answer: trivia.answer,
      solved: trivia.status === 'SOLVED',
    },
    createdAt: now,
  });

  saveNow();
  if (isDbLoaded()) {
    void upsertTriviaDropDb(trivia).catch((err) => console.error('[DB] trivia winner upsert failed:', err));
  }
  broadcastTriviaDrops();
  return {
    correct: true,
    trivia: sanitizeTriviaForClient(trivia),
    walletType,
    amountUsdt: reward,
  };
}

export function closeTriviaDrop(triviaId: string, expired = false): TriviaDropRecord | null {
  if (!Array.isArray(store.triviaDrops)) store.triviaDrops = [];
  const trivia = store.triviaDrops.find((t) => t.id === triviaId);
  if (!trivia || trivia.status !== 'LIVE') return null;

  trivia.status = trivia.winners.length > 0 ? 'SOLVED' : 'EXPIRED';
  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'ADMIN Trivia',
    isAdmin: true,
    type: 'trivia_winner',
    text: `${expired ? 'Time up!' : 'Trivia closed.'} Question: "${trivia.question}" · Answer: "${trivia.answer}" (${trivia.winners.length} winner${trivia.winners.length === 1 ? '' : 's'})`,
    meta: {
      triviaId: trivia.id,
      answer: trivia.answer,
      expired: true,
    },
    createdAt: Date.now(),
  });

  saveNow();
  if (isDbLoaded()) {
    void upsertTriviaDropDb(trivia).catch((err) => console.error('[DB] trivia close upsert failed:', err));
  }
  broadcastTriviaDrops();
  return trivia;
}

// =======================
// WAGER RACE & MILESTONE ENGINE
// =======================
export function startWagerRace(params: {
  title: string;
  prizePoolUsdt: number;
  prizeSplits: number[];
  minOdd: number;
  durationMinutes: number;
  walletType: 'main' | 'bonus';
  wagerMultiplier: number;
  createdBy: string;
}): WagerRaceRecord {
  const now = Date.now();
  if (!Array.isArray(store.wagerRaces)) store.wagerRaces = [];

  const durationMin = Math.max(1, Math.min(10080, Math.round(params.durationMinutes)));
  const cleanSplits =
    Array.isArray(params.prizeSplits) && params.prizeSplits.length > 0
      ? params.prizeSplits.map((n) => Math.max(0.1, Number(n))).slice(0, 10)
      : [50, 30, 20];
  const splitSum = cleanSplits.reduce((s, n) => s + n, 0) || 100;
  const normalizedSplits = cleanSplits.map((n) => Number(((n / splitSum) * 100).toFixed(2)));

  const race: WagerRaceRecord = {
    id: `RACE-${Math.floor(now / 1000)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    title: params.title.trim().slice(0, 90) || 'HourDrop Wager Race',
    prizePoolUsdt: Number(Math.max(1, params.prizePoolUsdt).toFixed(2)),
    prizeSplits: normalizedSplits,
    minOdd: Math.max(1.01, Number(params.minOdd || 1.2)),
    walletType: params.walletType === 'bonus' ? 'bonus' : 'main',
    wagerMultiplier: params.walletType === 'bonus' ? Math.max(0, Number(params.wagerMultiplier || 0)) : 0,
    status: 'LIVE',
    startedAt: now,
    endsAt: now + durationMin * 60_000,
    createdBy: params.createdBy,
    entries: {},
    winners: [],
    totalDistributedUsdt: 0,
  };

  store.wagerRaces.unshift(race);
  if (store.wagerRaces.length > 20) store.wagerRaces.length = 20;

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'ADMIN Wager Race',
    isAdmin: true,
    type: 'admin_notice',
    text: `WAGER RACE LIVE: "${race.title}" — $${race.prizePoolUsdt.toFixed(2)} USDT Prize Pool (${normalizedSplits.length} paid places · ≥${race.minOdd.toFixed(2)}x odd · ${durationMin}m)!`,
    meta: {
      title: `Wager Race: ${race.title}`,
      body: `$${race.prizePoolUsdt.toFixed(2)} USDT Prize Pool for top ${normalizedSplits.length} wagerers (≥${race.minOdd.toFixed(2)}x odd).`,
      category: 'promo',
      ctaLabel: 'Join Race',
      ctaTarget: 'rain',
      wagerRaceId: race.id,
    },
    createdAt: now,
  });

  saveNow();
  if (isDbLoaded()) {
    void upsertWagerRaceDb(race).catch((err) => console.error('[DB] race start upsert failed:', err));
  }
  broadcastWagerRaces();
  return race;
}

export function settleWagerRace(raceId: string, cancelled = false): WagerRaceRecord | null {
  if (!Array.isArray(store.wagerRaces)) store.wagerRaces = [];
  const race = store.wagerRaces.find((r) => r.id === raceId);
  if (!race || race.status !== 'LIVE') return null;

  const now = Date.now();
  if (cancelled) {
    race.status = 'CANCELLED';
    race.endedAt = now;
    saveNow();
    if (isDbLoaded()) {
      void upsertWagerRaceDb(race).catch((err) => console.error('[DB] race cancel upsert failed:', err));
    }
    broadcastWagerRaces();
    return race;
  }

  const ranked = Object.values(race.entries || {})
    .filter((e) => e.wagerUsd > 0 && store.users[e.userId] && !store.users[e.userId].suspended)
    .sort((a, b) => b.wagerUsd - a.wagerUsd || a.updatedAt - b.updatedAt);

  const winners: WagerRaceWinner[] = [];
  let distributed = 0;

  for (let i = 0; i < Math.min(ranked.length, race.prizeSplits.length); i++) {
    const entry = ranked[i];
    const user = store.users[entry.userId];
    if (!user) continue;
    const pct = race.prizeSplits[i] || 0;
    const rewardUsdt = roundCrypto('USDT', (race.prizePoolUsdt * pct) / 100);
    if (rewardUsdt <= 0) continue;

    if (race.walletType === 'bonus') {
      user.bonusBalanceUsdt = roundCrypto('USDT', (user.bonusBalanceUsdt || 0) + rewardUsdt);
      if (race.wagerMultiplier > 0) {
        addWalletWagerRequirement(user, 'bonus', rewardUsdt * race.wagerMultiplier);
      }
    } else {
      user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + rewardUsdt);
    }

    const tx = recordTransaction(
      user.id,
      'airdrop',
      'USDT',
      rewardUsdt,
      `Wager Race #${i + 1} (${race.title}) -> ${race.walletType === 'bonus' ? `Bonus Wallet (${race.wagerMultiplier}x wager)` : 'Main Wallet (0x wager)'}`,
      { walletType: race.walletType, status: 'approved' }
    );
    void upsertUserDb(user).catch((err) => console.error('[DB] race winner user failed:', err));
    void upsertTransactionDb(tx).catch((err) => console.error('[DB] race winner tx failed:', err));

    notifyUserWalletUpdated(user.id);
    notifyUserTransactionEvent(user.id, {
      id: `notif_${crypto.randomUUID().slice(0, 12)}`,
      txId: tx.id,
      type: 'tip',
      status: 'approved',
      amount: rewardUsdt,
      message: `Wager Race Rank #${i + 1} in "${race.title}"! +${rewardUsdt.toFixed(2)} USDT credited to your ${race.walletType === 'bonus' ? 'Bonus' : 'Main'} Wallet.`,
      createdAt: now,
    });

    winners.push({
      rank: i + 1,
      userId: user.id,
      username: user.username,
      avatarUrl: user.avatarUrl,
      wagerUsd: Number(entry.wagerUsd.toFixed(2)),
      sharePercent: pct,
      rewardUsdt,
      walletType: race.walletType,
      paidAt: now,
    });
    distributed += rewardUsdt;
  }

  race.winners = winners;
  race.totalDistributedUsdt = Number(distributed.toFixed(4));
  race.status = 'ENDED';
  race.endedAt = now;

  const summaryLine =
    winners.length > 0
      ? winners.slice(0, 5).map((w) => `#${w.rank} ${w.username}: $${w.rewardUsdt.toFixed(2)}`).join(' · ')
      : 'No qualifying wagers recorded.';

  broadcastChatMessage({
    id: `msg-${crypto.randomUUID()}`,
    userId: 'rainbot',
    username: 'ADMIN Wager Race',
    isAdmin: true,
    type: 'system',
    text: `Wager Race "${race.title}" finished! Total paid: $${race.totalDistributedUsdt.toFixed(2)} USDT (${summaryLine})`,
    meta: { wagerRaceId: race.id, winners },
    createdAt: now,
  });

  saveNow();
  if (isDbLoaded()) {
    void upsertWagerRaceDb(race).catch((err) => console.error('[DB] race settle upsert failed:', err));
  }
  broadcastWagerRaces();
  return race;
}

export function applyWagerProgression(
  user: UserRecord,
  wagerUsd: number,
  odd: number,
  now = Date.now()
): boolean {
  if (!Number.isFinite(wagerUsd) || wagerUsd <= 0 || !Number.isFinite(odd) || odd <= 0) {
    return false;
  }

  let changedPlayer = false;
  let changedRace = false;

  // 1. Progress individual user Wager Milestones
  if (Array.isArray(user.wagerMilestones) && user.wagerMilestones.length > 0) {
    for (const ms of user.wagerMilestones) {
      if (!ms || ms.status !== 'ACTIVE') continue;
      if (odd + 1e-9 < ms.minOdd) continue;
      ms.progressWagerUsd = Number(((ms.progressWagerUsd || 0) + wagerUsd).toFixed(4));
      changedPlayer = true;
      if (ms.progressWagerUsd + 1e-9 >= ms.targetWagerUsd) {
        ms.progressWagerUsd = ms.targetWagerUsd;
        ms.status = 'COMPLETED';
        ms.completedAt = now;

        const reward = roundCrypto('USDT', ms.rewardUsdt);
        if (reward > 0) {
          if (ms.walletType === 'bonus') {
            user.bonusBalanceUsdt = roundCrypto('USDT', (user.bonusBalanceUsdt || 0) + reward);
            if (ms.wagerMultiplier > 0) {
              addWalletWagerRequirement(user, 'bonus', reward * ms.wagerMultiplier);
            }
          } else {
            user.balances.USDT = roundCrypto('USDT', (user.balances.USDT || 0) + reward);
          }

          const tx = recordTransaction(
            user.id,
            'airdrop',
            'USDT',
            reward,
            `Wager Milestone Completed: "${ms.title}" -> +${reward.toFixed(2)} USDT to ${ms.walletType === 'bonus' ? `Bonus Wallet (${ms.wagerMultiplier}x)` : 'Main Wallet'}`,
            { walletType: ms.walletType, status: 'approved' }
          );
          void upsertTransactionDb(tx).catch((err) => console.error('[DB] milestone tx failed:', err));
          notifyUserWalletUpdated(user.id);
          notifyUserTransactionEvent(user.id, {
            id: `notif_${crypto.randomUUID().slice(0, 12)}`,
            txId: tx.id,
            type: 'tip',
            status: 'approved',
            amount: reward,
            message: `Milestone "${ms.title}" reached! +${reward.toFixed(2)} USDT credited to your ${ms.walletType === 'bonus' ? 'Bonus' : 'Main'} Wallet.`,
            createdAt: now,
          });
        }
      }
    }
  }

  // 2. Progress any LIVE Wager Races
  const updatedRaces: WagerRaceRecord[] = [];
  if (Array.isArray(store.wagerRaces)) {
    for (const race of store.wagerRaces) {
      if (!race || race.status !== 'LIVE' || now > race.endsAt) continue;
      if (odd + 1e-9 < race.minOdd) continue;
      if (!race.entries) race.entries = {};
      const prev = race.entries[user.id];
      race.entries[user.id] = {
        userId: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        wagerUsd: Number((((prev?.wagerUsd || 0) + wagerUsd)).toFixed(4)),
        updatedAt: now,
      };
      changedRace = true;
      updatedRaces.push(race);
    }
  }

  if (changedPlayer && isDbLoaded()) {
    void upsertUserDb(user).catch((err) => console.error('[DB] milestone user failed:', err));
    notifyUserWalletUpdated(user.id);
  }
  if (changedRace) {
    saveNow();
    if (isDbLoaded()) {
      for (const r of updatedRaces) {
        void upsertWagerRaceDb(r).catch((err) => console.error('[DB] race progress failed:', err));
      }
    }
    broadcastWagerRaces();
  }
  return changedPlayer || changedRace;
}

let schedulerStarted = false;
let inReconcileTick = false;
let nextBotChatAt = Date.now() + 6_000;
const botRoundSchedule = new Map<string, number>();
const wagerBotRoundSchedule = new Map<string, number>();

let seededInitialBotChat = false;

export function reconcileSchedulersNow(): void {
  if (!isDbLoaded() || inReconcileTick) return;
  inReconcileTick = true;
  try {
    const now = Date.now();
    const botsEnabled = store.rainConfig.siteSettings?.botsEnabled !== false;

    if (!seededInitialBotChat) {
      seededInitialBotChat = true;
      const initialBots = Object.values(store.bots || {}).filter((b) => b.chatEnabled);
      if (botsEnabled && store.chatMessages.length <= 2 && initialBots.length >= 4) {
        const picked = [...initialBots].sort(() => Math.random() - 0.5).slice(0, 4);
        for (const bot of picked) {
          postBotChatMessage(bot);
        }
      }
    }

    const round = store.currentRainRound;
    if (round && round.status === 'LIVE' && now >= round.endsAt) {
      closeRainRound(false);
    }
    if (
      store.rainConfig.autoRainEnabled &&
      (!store.currentRainRound || store.currentRainRound.status === 'CLOSED')
    ) {
      startRainRound(false);
    }

    // Wager Rain lifecycle
    const wagerRound = store.currentWagerRainRound;
    if (wagerRound && wagerRound.status === 'LIVE' && now >= wagerRound.endsAt) {
      closeWagerRainRound(false);
    }
    if (
      store.rainConfig.wagerRainEnabled &&
      (!store.currentWagerRainRound || store.currentWagerRainRound.status === 'CLOSED')
    ) {
      startWagerRainRound(false);
    }

    // Coin Drops auto-settlement at timer end
    for (const drop of store.coinDrops || []) {
      if (drop.status === 'LIVE' && now >= drop.endsAt) {
        settleCoinDrop(drop.id);
      }
    }

    // Trivia Drops auto-expiry at timer end
    for (const trivia of store.triviaDrops || []) {
      if (trivia.status === 'LIVE' && now >= trivia.endsAt) {
        closeTriviaDrop(trivia.id, true);
      }
    }

    // Wager Races auto-settlement at timer end
    for (const race of store.wagerRaces || []) {
      if (race.status === 'LIVE' && now >= race.endsAt) {
        settleWagerRace(race.id, false);
      }
    }

    const bots = botsEnabled ? Object.values(store.bots || {}) : [];
    if (bots.length > 0) {
      // Auto-join 10-15 bots for Balance Rain as soon as the join window opens
      const liveRound = store.currentRainRound;
      const joinWindowMs = getRoundJoinWindowMs(liveRound);
      if (
        liveRound &&
        liveRound.status === 'LIVE' &&
        now < liveRound.endsAt - 1500 &&
        liveRound.endsAt - now <= joinWindowMs
      ) {
        if (!Array.isArray(liveRound.selectedBotIds) || liveRound.selectedBotIds.length === 0) {
          const targetCount = liveRound.botJoinTargetCount || 10 + Math.floor(Math.random() * 6);
          liveRound.botJoinTargetCount = targetCount;
          liveRound.selectedBotIds = selectRandomWagerBots(targetCount);
        }
        const currentParticipants = liveRound.participants || [];
        const windowLeft = Math.max(1500, liveRound.endsAt - now - 3000);
        const maxSpreadMs = Math.min(windowLeft, 6500);
        for (const botId of liveRound.selectedBotIds) {
          const bot = store.bots[botId];
          if (!bot) continue;
          if (currentParticipants.some((p) => p.userId === bot.id)) continue;
          const key = `${liveRound.roundId}:${bot.id}`;
          let joinAt = botRoundSchedule.get(key);
          if (!joinAt) {
            const delay = 500 + Math.floor(Math.random() * Math.max(500, maxSpreadMs));
            joinAt = now + delay;
            botRoundSchedule.set(key, joinAt);
          }
          if (now >= joinAt) {
            try {
              joinRainForBot(bot);
            } catch {
              // Ignore transient skip
            }
          }
        }
      }

      // Auto-join 10-15 bots for Wager Rain as soon as the join window opens
      const liveWager = store.currentWagerRainRound;
      const wagerJoinMs = getWagerRoundJoinWindowMs(liveWager);
      if (
        liveWager &&
        liveWager.status === 'LIVE' &&
        now < liveWager.endsAt - 1500 &&
        liveWager.endsAt - now <= wagerJoinMs
      ) {
        if (!Array.isArray(liveWager.selectedBotIds) || liveWager.selectedBotIds.length === 0) {
          const targetCount = liveWager.botJoinTargetCount || 10 + Math.floor(Math.random() * 6);
          liveWager.botJoinTargetCount = targetCount;
          liveWager.selectedBotIds = selectRandomWagerBots(targetCount);
        }
        const wagerParticipants = liveWager.participants || [];
        let wagerBotsJoinedAny = false;
        const windowLeft = Math.max(1500, liveWager.endsAt - now - 3000);
        const maxSpreadMs = Math.min(windowLeft, 6500);
        for (const botId of liveWager.selectedBotIds) {
          const bot = store.bots[botId];
          if (!bot) continue;
          if (wagerParticipants.some((p) => p.userId === bot.id)) continue;
          const key = `${liveWager.roundId}:${bot.id}`;
          let joinAt = wagerBotRoundSchedule.get(key);
          if (!joinAt) {
            const delay = 500 + Math.floor(Math.random() * Math.max(500, maxSpreadMs));
            joinAt = now + delay;
            wagerBotRoundSchedule.set(key, joinAt);
          }
          if (now >= joinAt) {
            try {
              joinWagerRainForBot(bot, liveWager);
              wagerBotsJoinedAny = true;
            } catch {
              // Ignore duplicate
            }
          }
        }
        if (wagerBotsJoinedAny) {
          void upsertRainRoundDb(liveWager).catch((err) =>
            console.error('[DB] wager bot join upsert failed:', err)
          );
          broadcastRainState();
        }
      }

      // Conversational bot chatter every 7–15 seconds
      if (now >= nextBotChatAt) {
        const chatBots = bots.filter(
          (b) => b.chatEnabled && (!lastBotSpeaker || b.id !== lastBotSpeaker.id)
        );
        const pool = chatBots.length > 0 ? chatBots : bots.filter((b) => b.chatEnabled);
        if (pool.length > 0) {
          const picked = pool[Math.floor(Math.random() * pool.length)];
          postBotChatMessage(picked);
        }
        nextBotChatAt = now + (7_000 + Math.floor(Math.random() * 8_000));
      }
    }
  } finally {
    inReconcileTick = false;
  }
}

export function startRainScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  reconcileSchedulersNow();
  setInterval(reconcileSchedulersNow, 1000);
}
