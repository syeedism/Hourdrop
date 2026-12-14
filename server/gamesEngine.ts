import crypto from 'node:crypto';
import {
  fairFloat,
  fairShuffle,
  generateServerSeed,
  hmacSha256Buffer,
  sha256Hex,
} from './cryptoUtils.ts';
import {
  currencyToUsd,
  DEFAULT_GAME_HOUSE_EDGES,
  isDbLoaded,
  recordTransaction,
  roundCrypto,
  saveNow,
  store,
} from './store.ts';
import {
  revealBetsServerSeedDb,
  upsertBetDb,
  upsertTransactionDb,
  upsertUserDb,
} from '../src/db/repository.ts';
import { applyWagerProgression } from './rainEngine.ts';
import type {
  BetRecord,
  ColorGameChoice,
  Currency,
  GameType,
  KenoRisk,
  PlayingCard,
  TowerDifficulty,
  UserRecord,
  WalletType,
} from './types.ts';
import {
  DEFAULT_GRID,
  JACKPOT_BASE_MULTIPLIERS,
  JACKPOT_CAP_MULTIPLIERS,
  PAYLINES,
  pickWeightedSandsSymbol,
  SANDS_BET_OPTIONS,
  SYMBOLS as SANDS_SYMBOLS,
  WHEEL_OF_RA_SEGMENTS,
  WHEEL_SEGMENT_WEIGHTS,
} from '../src/components/games/sandsOfAmun/constants.ts';
import type {
  CanopicBonusState,
  CanopicJarItem,
  GridCoord,
  JackpotPools,
  JackpotTier,
  PaylineWin,
  SlotGameState,
  SpinResult,
  SymbolId,
  WheelOfRaState,
} from '../src/components/games/sandsOfAmun/types.ts';

export function getGameHouseEdgePercent(game: GameType): number {
  const configured = store.rainConfig.gameHouseEdges?.[game];
  const fallback = DEFAULT_GAME_HOUSE_EDGES[game] ?? 1;
  const val = typeof configured === 'number' && Number.isFinite(configured) ? configured : fallback;
  return Math.min(25, Math.max(0.1, Math.round(val * 100) / 100));
}

export function getGameRtp(game: GameType): number {
  return (100 - getGameHouseEdgePercent(game)) / 100;
}

async function recordGameTx(
  user: UserRecord,
  type: 'bet' | 'payout',
  currency: Currency,
  amount: number,
  details: string,
  walletType: WalletType
) {
  const tx = recordTransaction(user.id, type, currency, amount, details, {
    walletType,
    status: 'approved',
  });
  if (isDbLoaded()) {
    await upsertTransactionDb(tx);
  }
  return tx;
}

async function saveAndSyncPlayer(user: UserRecord, bet?: BetRecord) {
  saveNow();
  if (isDbLoaded()) {
    await upsertUserDb(user);
    if (bet) {
      await upsertBetDb(bet);
    }
  }
}

function createDeck(): PlayingCard[] {
  const suits: PlayingCard['suit'][] = ['S', 'H', 'D', 'C'];
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const deck: PlayingCard[] = [];
  for (const suit of suits) {
    for (const rank of ranks) {
      let value = Number(rank);
      if (rank === 'A') value = 11;
      else if (['10', 'J', 'Q', 'K'].includes(rank)) value = 10;
      deck.push({ rank, suit, value });
    }
  }
  return deck;
}

export function normalizeWalletType(input?: string): WalletType {
  if (input === 'bonus') return 'bonus';
  if (input === 'rain') return 'rain';
  return 'main';
}

function walletLabel(walletType: WalletType): string {
  if (walletType === 'rain') return 'Rain Wallet';
  if (walletType === 'bonus') return 'Bonus Wallet';
  return 'Main Wallet';
}

function getWalletBalance(user: UserRecord, walletType: WalletType): number {
  if (walletType === 'bonus') return user.bonusBalanceUsdt || 0;
  if (walletType === 'rain') return user.rainBalanceUsdt || 0;
  return user.balances.USDT || 0;
}

function addWalletBalance(user: UserRecord, walletType: WalletType, delta: number): void {
  const current = getWalletBalance(user, walletType);
  const next = roundCrypto('USDT', Math.max(0, current + delta));
  if (walletType === 'bonus') {
    user.bonusBalanceUsdt = next;
  } else if (walletType === 'rain') {
    user.rainBalanceUsdt = next;
  } else {
    user.balances.USDT = next;
  }
}

export function validateBetParams(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  walletType: WalletType = 'main',
  game?: GameType
): string | null {
  if (user.suspended) return 'Account is suspended.';
  const settings = store.rainConfig.siteSettings;
  if (settings?.maintenanceMode && !user.isAdmin) {
    return settings.maintenanceMessage || 'Platform maintenance is in progress.';
  }
  if (game && settings?.disabledGames?.includes(game)) {
    return `${game.replace('_', ' ').toUpperCase()} is currently paused by Admin.`;
  }
  if (currency !== 'USDT') return 'Only USDT is supported.';
  if (!Number.isFinite(betAmount) || betAmount <= 0) return 'Bet amount must be positive.';
  const usd = currencyToUsd(currency, betAmount);
  const minBet = settings?.minBetUsdt ?? 0.01;
  const maxBet = settings?.maxBetUsdt ?? 10_000;
  if (usd + 1e-12 < minBet) return `Minimum bet is $${minBet.toFixed(2)} USDT.`;
  if (usd - 1e-12 > maxBet) return `Maximum bet is $${maxBet.toFixed(2)} USDT.`;
  const available = getWalletBalance(user, walletType);
  if (available + 1e-12 < betAmount) {
    if (walletType === 'bonus') return 'Insufficient Bonus Wallet balance.';
    if (walletType === 'rain') return 'Insufficient Rain Wallet balance.';
    return 'Insufficient Main Wallet USDT balance.';
  }
  return null;
}

function capGamePayout(currency: Currency, payout: number): number {
  const maxPayout = store.rainConfig.siteSettings?.maxPayoutUsdt ?? 250_000;
  return roundCrypto(currency, Math.min(maxPayout, Math.max(0, payout)));
}

function clearDustWagerIfDepleted(user: UserRecord, walletType: WalletType): void {
  const sandsSession = sandsOfAmunSessions.get(user.id);
  const hasActiveSands =
    Boolean(sandsSession?.canopicBonus?.active) ||
    Boolean(sandsSession?.wheelOfRa?.active) ||
    (sandsSession?.freeSpinsRemaining || 0) > 0;
  if (user.activeMines || user.activeTower || user.activeBlackjack || hasActiveSands) return;
  if (walletType === 'bonus' && (user.bonusBalanceUsdt || 0) < 0.01) {
    user.bonusWagerRemainingUsd = 0;
    user.bonusWagerTargetUsd = 0;
  } else if (walletType === 'rain' && (user.rainBalanceUsdt || 0) < 0.01) {
    user.rainWagerRemainingUsd = 0;
    user.rainWagerTargetUsd = 0;
  }
}

function applyWagerCredit(user: UserRecord, betUsd: number, walletType: WalletType): void {
  if (!Number.isFinite(betUsd) || betUsd <= 0) return;

  if (walletType === 'bonus') {
    const bonusRem = user.bonusWagerRemainingUsd || 0;
    if (bonusRem > 0) {
      const used = Math.min(bonusRem, betUsd);
      user.bonusWagerRemainingUsd = bonusRem - used < 1e-6 ? 0 : bonusRem - used;
    }
  } else if (walletType === 'rain') {
    const rainRem = user.rainWagerRemainingUsd || 0;
    if (rainRem > 0) {
      const used = Math.min(rainRem, betUsd);
      user.rainWagerRemainingUsd = rainRem - used < 1e-6 ? 0 : rainRem - used;
    }
  }
  // Deposited funds in Main Wallet carry 0x wagering requirement
  user.wagerCompletedUsd = (user.wagerCompletedUsd || 0) + betUsd;
}

function finalizeBetRecord(params: {
  user: UserRecord;
  game: BetRecord['game'];
  currency: Currency;
  walletType: WalletType;
  betAmount: number;
  multiplier: number;
  effectiveOdd?: number;
  payoutAmount: number;
  won: boolean;
  qualifiesForWager: boolean;
  summary: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  gameData: Record<string, unknown>;
}): BetRecord {
  const now = Date.now();
  const betRounded = roundCrypto(params.currency, params.betAmount);
  const payoutRounded = roundCrypto(params.currency, params.payoutAmount);
  const betUsd = currencyToUsd(params.currency, betRounded);
  const betOdd = Number(
    (
      typeof params.effectiveOdd === 'number' && params.effectiveOdd > 0
        ? params.effectiveOdd
        : params.multiplier
    ).toFixed(4)
  );

  if (params.qualifiesForWager) {
    applyWagerCredit(params.user, betUsd, params.walletType);
  }
  if (betUsd > 0 && betOdd > 0) {
    if (!Array.isArray(params.user.wagerLedger)) {
      params.user.wagerLedger = [];
    }
    const cutoff = now - 31 * 86_400_000;
    params.user.wagerLedger.push({
      amountUsd: betUsd,
      odd: betOdd,
      at: now,
    });
    if (params.user.wagerLedger.length > 5000) {
      params.user.wagerLedger = params.user.wagerLedger.filter((e) => e.at >= cutoff);
    }
    applyWagerProgression(params.user, betUsd, betOdd, now);
  }
  if (params.walletType === 'bonus' || params.walletType === 'rain') {
    clearDustWagerIfDepleted(params.user, params.walletType);
  }

  const record: BetRecord = {
    id: `bet_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
    userId: params.user.id,
    username: params.user.username,
    avatarUrl: params.user.avatarUrl,
    game: params.game,
    currency: params.currency,
    walletType: params.walletType,
    betAmount: betRounded,
    betUsd,
    multiplier: Number(params.multiplier.toFixed(4)),
    payoutAmount: payoutRounded,
    payoutUsd: currencyToUsd(params.currency, payoutRounded),
    profitAmount: roundCrypto(params.currency, payoutRounded - betRounded),
    won: params.won,
    qualifiesForWager: params.qualifiesForWager,
    wagerCreditedUsd: params.qualifiesForWager ? betUsd : 0,
    summary: params.summary,
    serverSeedHash: params.serverSeedHash,
    clientSeed: params.clientSeed,
    nonce: params.nonce,
    gameData: params.gameData,
    createdAt: now,
  };

  store.bets.unshift(record);
  if (store.bets.length > 200) {
    store.bets.length = 200;
  }
  return record;
}

// =======================
// 1. MINES (5x5, 1-24 mines)
// =======================
function calcMinesMultiplier(minesCount: number, safeRevealed: number, rtp = getGameRtp('mines')): number {
  if (safeRevealed <= 0) return 1;
  let prob = 1;
  for (let i = 0; i < safeRevealed; i++) {
    prob *= (25 - minesCount - i) / (25 - i);
  }
  const raw = rtp / prob;
  return Math.max(1.01, Math.floor(raw * 10000) / 10000);
}

export async function startMines(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  minesCount: number,
  walletType: WalletType = 'main'
) {
  if (user.activeMines) throw new Error('Finish your active Mines round first.');
  const err = validateBetParams(user, currency, betAmount, walletType, 'mines');
  if (err) throw new Error(err);
  if (!Number.isInteger(minesCount) || minesCount < 1 || minesCount > 24) {
    throw new Error('Mines count must be between 1 and 24.');
  }

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const indices = Array.from({ length: 25 }, (_, i) => i);
  const shuffled = fairShuffle(indices, serverSeed, clientSeed, nonce, 'mines');
  const minePositions = shuffled.slice(0, minesCount).sort((a, b) => a - b);

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Mines stake (${minesCount} mines · ${walletLabel(walletType)})`,
    walletType
  );

  user.activeMines = {
    id: `m_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    betId: `bet_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    currency,
    walletType,
    betAmount,
    minesCount,
    minePositions,
    revealedTiles: [],
    multiplier: 1,
    serverSeed,
    serverSeedHash,
    clientSeed,
    nonce,
    createdAt: Date.now(),
  };

  await saveAndSyncPlayer(user);
  return user.activeMines;
}

export async function revealMinesTile(user: UserRecord, tileIndex: number) {
  if (user.suspended) throw new Error('Account is suspended.');
  const session = user.activeMines;
  if (!session) throw new Error('No active Mines game.');
  if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex > 24) {
    throw new Error('Invalid tile index.');
  }
  if (session.revealedTiles.includes(tileIndex)) {
    throw new Error('Tile already revealed.');
  }

  const walletType = session.walletType || 'main';
  const hitMine = session.minePositions.includes(tileIndex);
  if (hitMine) {
    const revealed = [...session.revealedTiles];
    const minePositions = [...session.minePositions];
    user.activeMines = undefined;
    const attemptedMult = calcMinesMultiplier(session.minesCount, revealed.length + 1);
    const bet = finalizeBetRecord({
      user,
      game: 'mines',
      currency: session.currency,
      walletType,
      betAmount: session.betAmount,
      multiplier: 0,
      effectiveOdd: attemptedMult,
      payoutAmount: 0,
      won: false,
      qualifiesForWager: attemptedMult >= 1.2,
      summary: `Hit mine at tile #${tileIndex + 1} (${session.minesCount} mines)`,
      serverSeedHash: session.serverSeedHash,
      clientSeed: session.clientSeed,
      nonce: session.nonce,
      gameData: {
        minesCount: session.minesCount,
        revealedTiles: revealed,
        hitTile: tileIndex,
        minePositions,
        houseEdge: getGameHouseEdgePercent('mines'),
      },
    });
    await saveAndSyncPlayer(user, bet);
    return {
      status: 'busted' as const,
      tileIndex,
      minePositions,
      revealedTiles: revealed,
      multiplier: 0,
      bet,
    };
  }

  session.revealedTiles.push(tileIndex);
  session.multiplier = calcMinesMultiplier(session.minesCount, session.revealedTiles.length);

  if (session.revealedTiles.length === 25 - session.minesCount) {
    return await cashoutMines(user);
  }

  await saveAndSyncPlayer(user);
  return {
    status: 'active' as const,
    tileIndex,
    revealedTiles: session.revealedTiles,
    multiplier: session.multiplier,
    nextMultiplier: calcMinesMultiplier(session.minesCount, session.revealedTiles.length + 1),
  };
}

export async function cashoutMines(user: UserRecord) {
  if (user.suspended) throw new Error('Account is suspended.');
  const session = user.activeMines;
  if (!session) throw new Error('No active Mines game.');
  if (session.revealedTiles.length < 1) {
    throw new Error('Reveal at least one safe tile before cashing out.');
  }

  const walletType = session.walletType || 'main';
  const payout = capGamePayout(session.currency, session.betAmount * session.multiplier);
  addWalletBalance(user, walletType, payout);
  await recordGameTx(
    user,
    'payout',
    session.currency,
    payout,
    `Mines cashout (${session.revealedTiles.length} tiles @ ${session.multiplier.toFixed(2)}x · ${walletLabel(walletType)})`,
    walletType
  );

  const minePositions = [...session.minePositions];
  const revealed = [...session.revealedTiles];
  const mult = session.multiplier;
  user.activeMines = undefined;

  const bet = finalizeBetRecord({
    user,
    game: 'mines',
    currency: session.currency,
    walletType,
    betAmount: session.betAmount,
    multiplier: mult,
    payoutAmount: payout,
    won: true,
    qualifiesForWager: mult >= 1.2,
    summary: `Cleared ${revealed.length} tiles @ ${mult.toFixed(2)}x`,
    serverSeedHash: session.serverSeedHash,
    clientSeed: session.clientSeed,
    nonce: session.nonce,
    gameData: {
      minesCount: session.minesCount,
      revealedTiles: revealed,
      minePositions,
      houseEdge: getGameHouseEdgePercent('mines'),
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    status: 'cashed_out' as const,
    minePositions,
    revealedTiles: revealed,
    multiplier: mult,
    payout,
    bet,
  };
}

// =======================
// 2. DICE (0.00 - 99.99)
// =======================
export async function playDice(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  mode: 'over' | 'under',
  target: number,
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType, 'dice');
  if (err) throw new Error(err);
  if (mode !== 'over' && mode !== 'under') throw new Error('Mode must be over or under.');
  if (!Number.isFinite(target) || target < 2 || target > 98) {
    throw new Error('Target must be between 2.00 and 98.00.');
  }

  const cleanTarget = Math.round(target * 100) / 100;
  const winChance = mode === 'under' ? cleanTarget : Math.round((99.99 - cleanTarget) * 100) / 100;
  const houseEdge = getGameHouseEdgePercent('dice');
  const rtp = (100 - houseEdge) / 100;
  const multiplier = Math.max(1.01, Math.floor(((rtp * 100) / winChance) * 10000) / 10000);

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const rollInt = Math.floor(fairFloat(serverSeed, clientSeed, nonce, 0) * 10000);
  const roll = rollInt / 100;
  const won = mode === 'under' ? roll < cleanTarget : roll > cleanTarget;

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Dice ${mode.toUpperCase()} ${cleanTarget.toFixed(2)} (${walletLabel(walletType)})`,
    walletType
  );

  const payout = won ? capGamePayout(currency, betAmount * multiplier) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    await recordGameTx(
      user,
      'payout',
      currency,
      payout,
      `Dice win @ ${multiplier.toFixed(2)}x (rolled ${roll.toFixed(2)})`,
      walletType
    );
  }

  const bet = finalizeBetRecord({
    user,
    game: 'dice',
    currency,
    walletType,
    betAmount,
    multiplier: won ? multiplier : 0,
    effectiveOdd: multiplier,
    payoutAmount: payout,
    won,
    qualifiesForWager: multiplier >= 1.2,
    summary: `Rolled ${roll.toFixed(2)} (${mode === 'under' ? '<' : '>'} ${cleanTarget.toFixed(2)})`,
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      mode,
      target: cleanTarget,
      roll,
      winChance,
      houseEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return { roll, won, multiplier: won ? multiplier : 0, payout, winChance, houseEdge, bet };
}

// =======================
// 3. TOWER (8 floors, 4 cols)
// =======================
const TOWER_CONFIG: Record<TowerDifficulty, { bombs: number; safe: number }> = {
  easy: { bombs: 1, safe: 3 },
  medium: { bombs: 2, safe: 2 },
  hard: { bombs: 3, safe: 1 },
};

function calcTowerMultiplier(difficulty: TowerDifficulty, clearedCount: number, rtp = getGameRtp('tower')): number {
  if (clearedCount <= 0) return 1;
  const { safe } = TOWER_CONFIG[difficulty];
  const stepRatio = 4 / safe;
  const raw = rtp * Math.pow(stepRatio, clearedCount);
  return Math.max(1.01, Math.floor(raw * 10000) / 10000);
}

export async function startTower(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  difficulty: TowerDifficulty,
  walletType: WalletType = 'main'
) {
  if (user.activeTower) throw new Error('Finish your active Tower climb first.');
  const err = validateBetParams(user, currency, betAmount, walletType, 'tower');
  if (err) throw new Error(err);
  if (!TOWER_CONFIG[difficulty]) throw new Error('Invalid tower difficulty.');

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;
  const { bombs } = TOWER_CONFIG[difficulty];

  const floors: number[][] = [];
  for (let f = 0; f < 8; f++) {
    const cols = fairShuffle([0, 1, 2, 3], serverSeed, clientSeed, nonce, `tower:${f}`);
    floors.push(cols.slice(0, bombs).sort((a, b) => a - b));
  }

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Tower (${difficulty}) stake (${walletLabel(walletType)})`,
    walletType
  );

  user.activeTower = {
    id: `tw_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    betId: `bet_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    currency,
    walletType,
    betAmount,
    difficulty,
    floors,
    clearedFloors: [],
    currentFloor: 0,
    multiplier: 1,
    serverSeed,
    serverSeedHash,
    clientSeed,
    nonce,
    createdAt: Date.now(),
  };

  await saveAndSyncPlayer(user);
  return user.activeTower;
}

export async function pickTowerColumn(user: UserRecord, colIndex: number) {
  if (user.suspended) throw new Error('Account is suspended.');
  const session = user.activeTower;
  if (!session) throw new Error('No active Tower climb.');
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex > 3) {
    throw new Error('Column index must be between 0 and 3.');
  }

  const walletType = session.walletType || 'main';
  const floorIdx = session.currentFloor;
  const bombsOnFloor = session.floors[floorIdx];
  const hitBomb = bombsOnFloor.includes(colIndex);

  if (hitBomb) {
    const allFloors = session.floors;
    const cleared = [...session.clearedFloors];
    user.activeTower = undefined;

    const attemptedTowerMult = calcTowerMultiplier(session.difficulty, cleared.length + 1);
    const bet = finalizeBetRecord({
      user,
      game: 'tower',
      currency: session.currency,
      walletType,
      betAmount: session.betAmount,
      multiplier: 0,
      effectiveOdd: attemptedTowerMult,
      payoutAmount: 0,
      won: false,
      qualifiesForWager: attemptedTowerMult >= 1.2,
      summary: `Fell on floor ${floorIdx + 1}/8 (${session.difficulty})`,
      serverSeedHash: session.serverSeedHash,
      clientSeed: session.clientSeed,
      nonce: session.nonce,
      gameData: {
        difficulty: session.difficulty,
        clearedFloors: cleared,
        failedFloor: floorIdx,
        failedCol: colIndex,
        floors: allFloors,
        houseEdge: getGameHouseEdgePercent('tower'),
      },
    });

    await saveAndSyncPlayer(user, bet);
    return {
      status: 'busted' as const,
      floor: floorIdx,
      colIndex,
      floors: allFloors,
      clearedFloors: cleared,
      multiplier: 0,
      bet,
    };
  }

  session.clearedFloors.push(colIndex);
  session.currentFloor += 1;
  session.multiplier = calcTowerMultiplier(session.difficulty, session.clearedFloors.length);

  if (session.currentFloor >= 8) {
    return await cashoutTower(user);
  }

  await saveAndSyncPlayer(user);
  return {
    status: 'active' as const,
    floor: floorIdx,
    colIndex,
    clearedFloors: session.clearedFloors,
    currentFloor: session.currentFloor,
    multiplier: session.multiplier,
    nextMultiplier: calcTowerMultiplier(session.difficulty, session.clearedFloors.length + 1),
  };
}

export async function cashoutTower(user: UserRecord) {
  if (user.suspended) throw new Error('Account is suspended.');
  const session = user.activeTower;
  if (!session) throw new Error('No active Tower climb.');
  if (session.clearedFloors.length < 1) {
    throw new Error('Clear at least one floor before cashing out.');
  }

  const walletType = session.walletType || 'main';
  const payout = capGamePayout(session.currency, session.betAmount * session.multiplier);
  addWalletBalance(user, walletType, payout);
  await recordGameTx(
    user,
    'payout',
    session.currency,
    payout,
    `Tower cashout (Floor ${session.clearedFloors.length}/8 @ ${session.multiplier.toFixed(2)}x · ${walletLabel(walletType)})`,
    walletType
  );

  const allFloors = session.floors;
  const cleared = [...session.clearedFloors];
  const mult = session.multiplier;
  user.activeTower = undefined;

  const bet = finalizeBetRecord({
    user,
    game: 'tower',
    currency: session.currency,
    walletType,
    betAmount: session.betAmount,
    multiplier: mult,
    payoutAmount: payout,
    won: true,
    qualifiesForWager: mult >= 1.2,
    summary: `Climbed ${cleared.length}/8 (${session.difficulty}) @ ${mult.toFixed(2)}x`,
    serverSeedHash: session.serverSeedHash,
    clientSeed: session.clientSeed,
    nonce: session.nonce,
    gameData: {
      difficulty: session.difficulty,
      clearedFloors: cleared,
      floors: allFloors,
      houseEdge: getGameHouseEdgePercent('tower'),
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    status: 'cashed_out' as const,
    floors: allFloors,
    clearedFloors: cleared,
    multiplier: mult,
    payout,
    bet,
  };
}

// =======================
// 4. BLACKJACK
// =======================
export function handValue(hand: PlayingCard[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    total += c.value;
    if (c.rank === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

function isNaturalBlackjack(hand: PlayingCard[]): boolean {
  return hand.length === 2 && handValue(hand).total === 21;
}

export async function startBlackjack(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  walletType: WalletType = 'main'
) {
  if (user.activeBlackjack) throw new Error('Finish your active Blackjack hand first.');
  const err = validateBetParams(user, currency, betAmount, walletType, 'blackjack');
  if (err) throw new Error(err);

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;
  const deck = fairShuffle(createDeck(), serverSeed, clientSeed, nonce, 'blackjack');

  const playerHand = [deck[0], deck[2]];
  const dealerHand = [deck[1], deck[3]];

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Blackjack stake (${walletLabel(walletType)})`,
    walletType
  );

  const playerNat = isNaturalBlackjack(playerHand);
  const dealerNat = isNaturalBlackjack(dealerHand);

  const bjEdge = getGameHouseEdgePercent('blackjack');
  const bjScale = ((100 - bjEdge) / 100) / 0.995;
  const bjWinMult = Math.max(1.1, Math.floor((1 + bjScale) * 10000) / 10000);
  const bjNaturalMult = Math.max(1.2, Math.floor((1 + 1.5 * bjScale) * 10000) / 10000);

  if (playerNat || dealerNat) {
    let multiplier = 0;
    let outcome: 'blackjack' | 'push' | 'dealer_blackjack' = 'dealer_blackjack';
    if (playerNat && dealerNat) {
      multiplier = 1;
      outcome = 'push';
    } else if (playerNat) {
      multiplier = bjNaturalMult;
      outcome = 'blackjack';
    }
    const payout = multiplier > 0 ? capGamePayout(currency, betAmount * multiplier) : 0;
    if (payout > 0) {
      addWalletBalance(user, walletType, payout);
      await recordGameTx(
        user,
        'payout',
        currency,
        payout,
        `Blackjack ${outcome} (${multiplier}x)`,
        walletType
      );
    }
    const bet = finalizeBetRecord({
      user,
      game: 'blackjack',
      currency,
      walletType,
      betAmount,
      multiplier,
      effectiveOdd: outcome === 'push' ? 1 : outcome === 'blackjack' ? bjNaturalMult : bjWinMult,
      payoutAmount: payout,
      won: outcome === 'blackjack',
      qualifiesForWager: outcome !== 'push',
      summary:
        outcome === 'blackjack'
          ? `Natural Blackjack! (${bjNaturalMult.toFixed(2)}x)`
          : outcome === 'push'
          ? 'Push (Both Natural 21)'
          : 'Dealer Natural Blackjack',
      serverSeedHash,
      clientSeed,
      nonce,
      gameData: { playerHand, dealerHand, outcome, houseEdge: bjEdge },
    });
    await saveAndSyncPlayer(user, bet);
    return {
      status: 'finished' as const,
      outcome,
      playerHand,
      dealerHand,
      playerTotal: handValue(playerHand).total,
      dealerTotal: handValue(dealerHand).total,
      multiplier,
      payout,
      bet,
    };
  }

  user.activeBlackjack = {
    id: `bj_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    betId: `bet_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    currency,
    walletType,
    betAmount,
    doubled: false,
    deck,
    deckIndex: 4,
    playerHand,
    dealerHand,
    serverSeed,
    serverSeedHash,
    clientSeed,
    nonce,
    createdAt: Date.now(),
  };

  await saveAndSyncPlayer(user);
  return {
    status: 'active' as const,
    playerHand,
    dealerVisibleCard: dealerHand[0],
    playerTotal: handValue(playerHand).total,
    canDouble: getWalletBalance(user, walletType) >= betAmount,
  };
}

export async function actionBlackjack(user: UserRecord, action: 'hit' | 'stand' | 'double') {
  if (user.suspended) throw new Error('Account is suspended.');
  const session = user.activeBlackjack;
  if (!session) throw new Error('No active Blackjack hand.');
  const walletType = session.walletType || 'main';

  if (action === 'double') {
    if (session.playerHand.length !== 2 || session.doubled) {
      throw new Error('Double down is only available on your initial 2 cards.');
    }
    if (getWalletBalance(user, walletType) + 1e-12 < session.betAmount) {
      throw new Error(`Insufficient balance to double down.`);
    }
    addWalletBalance(user, walletType, -session.betAmount);
    await recordGameTx(user, 'bet', session.currency, -session.betAmount, 'Blackjack double down', walletType);
    session.betAmount = roundCrypto(session.currency, session.betAmount * 2);
    session.doubled = true;
    session.playerHand.push(session.deck[session.deckIndex++]);
  } else if (action === 'hit') {
    session.playerHand.push(session.deck[session.deckIndex++]);
  } else if (action !== 'stand') {
    throw new Error('Invalid Blackjack action.');
  }

  const pVal = handValue(session.playerHand).total;
  if (pVal > 21) {
    const playerHand = [...session.playerHand];
    const dealerHand = [...session.dealerHand];
    user.activeBlackjack = undefined;

    const bet = finalizeBetRecord({
      user,
      game: 'blackjack',
      currency: session.currency,
      walletType,
      betAmount: session.betAmount,
      multiplier: 0,
      effectiveOdd: 2,
      payoutAmount: 0,
      won: false,
      qualifiesForWager: true,
      summary: `Busted with ${pVal} vs ${dealerHand[0].rank}`,
      serverSeedHash: session.serverSeedHash,
      clientSeed: session.clientSeed,
      nonce: session.nonce,
      gameData: { playerHand, dealerHand, outcome: 'bust' },
    });

    await saveAndSyncPlayer(user, bet);
    return {
      status: 'finished' as const,
      outcome: 'bust' as const,
      playerHand,
      dealerHand,
      playerTotal: pVal,
      dealerTotal: handValue(dealerHand).total,
      multiplier: 0,
      payout: 0,
      bet,
    };
  }

  if (action === 'stand' || action === 'double' || pVal === 21) {
    while (handValue(session.dealerHand).total < 17) {
      session.dealerHand.push(session.deck[session.deckIndex++]);
    }
    const dVal = handValue(session.dealerHand).total;
    const bjEdge = getGameHouseEdgePercent('blackjack');
    const bjScale = ((100 - bjEdge) / 100) / 0.995;
    const bjWinMult = Math.max(1.1, Math.floor((1 + bjScale) * 10000) / 10000);
    let outcome: 'win' | 'lose' | 'push' = 'lose';
    let multiplier = 0;

    if (dVal > 21 || pVal > dVal) {
      outcome = 'win';
      multiplier = bjWinMult;
    } else if (pVal === dVal) {
      outcome = 'push';
      multiplier = 1;
    }

    const payout = multiplier > 0 ? capGamePayout(session.currency, session.betAmount * multiplier) : 0;
    if (payout > 0) {
      addWalletBalance(user, walletType, payout);
      await recordGameTx(
        user,
        'payout',
        session.currency,
        payout,
        `Blackjack ${outcome} (${pVal} vs ${dVal})`,
        walletType
      );
    }

    const playerHand = [...session.playerHand];
    const dealerHand = [...session.dealerHand];
    user.activeBlackjack = undefined;

    const bet = finalizeBetRecord({
      user,
      game: 'blackjack',
      currency: session.currency,
      walletType,
      betAmount: session.betAmount,
      multiplier,
      effectiveOdd: outcome === 'push' ? 1 : bjWinMult,
      payoutAmount: payout,
      won: outcome === 'win',
      qualifiesForWager: outcome !== 'push',
      summary:
        outcome === 'win'
          ? `Won ${pVal} vs Dealer ${dVal > 21 ? `Bust (${dVal})` : dVal}`
          : outcome === 'push'
          ? `Push ${pVal} vs ${dVal}`
          : `Lost ${pVal} vs Dealer ${dVal}`,
      serverSeedHash: session.serverSeedHash,
      clientSeed: session.clientSeed,
      nonce: session.nonce,
      gameData: { playerHand, dealerHand, outcome, houseEdge: bjEdge },
    });

    await saveAndSyncPlayer(user, bet);
    return {
      status: 'finished' as const,
      outcome,
      playerHand,
      dealerHand,
      playerTotal: pVal,
      dealerTotal: dVal,
      multiplier,
      payout,
      bet,
    };
  }

  await saveAndSyncPlayer(user);
  return {
    status: 'active' as const,
    playerHand: session.playerHand,
    dealerVisibleCard: session.dealerHand[0],
    playerTotal: pVal,
    canDouble: false,
  };
}

// =======================
// 5. BACCARAT (Punto Banco)
// =======================
function baccaratCardPoints(card: PlayingCard): number {
  if (card.rank === 'A') return 1;
  if (['10', 'J', 'Q', 'K'].includes(card.rank)) return 0;
  return Number(card.rank);
}

function baccaratTotal(cards: PlayingCard[]): number {
  return cards.reduce((sum, c) => sum + baccaratCardPoints(c), 0) % 10;
}

export async function playBaccarat(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  side: 'player' | 'banker' | 'tie',
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType, 'baccarat');
  if (err) throw new Error(err);
  if (!['player', 'banker', 'tie'].includes(side)) throw new Error('Invalid Baccarat bet side.');

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;
  const deck = fairShuffle(createDeck(), serverSeed, clientSeed, nonce, 'baccarat');

  let idx = 0;
  const playerCards: PlayingCard[] = [deck[idx++], deck[idx++]];
  const bankerCards: PlayingCard[] = [deck[idx++], deck[idx++]];

  let pTotal = baccaratTotal(playerCards);
  let bTotal = baccaratTotal(bankerCards);

  const natural = pTotal >= 8 || bTotal >= 8;
  if (!natural) {
    let playerThirdCard: PlayingCard | null = null;
    if (pTotal <= 5) {
      playerThirdCard = deck[idx++];
      playerCards.push(playerThirdCard);
      pTotal = baccaratTotal(playerCards);
    }

    let bankerDraws = false;
    if (!playerThirdCard) {
      bankerDraws = bTotal <= 5;
    } else {
      const p3 = baccaratCardPoints(playerThirdCard);
      if (bTotal <= 2) bankerDraws = true;
      else if (bTotal === 3 && p3 !== 8) bankerDraws = true;
      else if (bTotal === 4 && p3 >= 2 && p3 <= 7) bankerDraws = true;
      else if (bTotal === 5 && p3 >= 4 && p3 <= 7) bankerDraws = true;
      else if (bTotal === 6 && (p3 === 6 || p3 === 7)) bankerDraws = true;
    }

    if (bankerDraws) {
      bankerCards.push(deck[idx++]);
      bTotal = baccaratTotal(bankerCards);
    }
  }

  let winner: 'player' | 'banker' | 'tie' = 'tie';
  if (pTotal > bTotal) winner = 'player';
  else if (bTotal > pTotal) winner = 'banker';

  const bacEdge = getGameHouseEdgePercent('baccarat');
  const bacScale = ((100 - bacEdge) / 100) / 0.99;
  const playerWinMult = Math.max(1.1, Math.floor((1 + bacScale) * 10000) / 10000);
  const bankerWinMult = Math.max(1.1, Math.floor((1 + 0.95 * bacScale) * 10000) / 10000);
  const tieWinMult = Math.max(2, Math.floor((1 + 8 * bacScale) * 10000) / 10000);

  let multiplier = 0;
  if (winner === side) {
    multiplier = side === 'player' ? playerWinMult : side === 'banker' ? bankerWinMult : tieWinMult;
  } else if (winner === 'tie' && (side === 'player' || side === 'banker')) {
    multiplier = 1;
  }

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Baccarat ${side.toUpperCase()} stake (${walletLabel(walletType)})`,
    walletType
  );

  const payout = multiplier > 0 ? capGamePayout(currency, betAmount * multiplier) : 0;
  if (payout > 0) {
    addWalletBalance(user, walletType, payout);
    await recordGameTx(
      user,
      'payout',
      currency,
      payout,
      `Baccarat ${winner.toUpperCase()} (P:${pTotal} vs B:${bTotal})`,
      walletType
    );
  }

  const won = multiplier > 1;
  const bet = finalizeBetRecord({
    user,
    game: 'baccarat',
    currency,
    walletType,
    betAmount,
    multiplier,
    effectiveOdd:
      side === 'tie' ? tieWinMult : multiplier === 1 ? 1 : side === 'banker' ? bankerWinMult : playerWinMult,
    payoutAmount: payout,
    won,
    qualifiesForWager: multiplier !== 1,
    summary: `${winner.toUpperCase()} won (P ${pTotal} - B ${bTotal}) · Bet ${side.toUpperCase()}`,
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      side,
      winner,
      playerCards,
      bankerCards,
      playerTotal: pTotal,
      bankerTotal: bTotal,
      houseEdge: bacEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    side,
    winner,
    playerCards,
    bankerCards,
    playerTotal: pTotal,
    bankerTotal: bTotal,
    multiplier,
    payout,
    won,
    pushed: multiplier === 1,
    bet,
  };
}

// =======================
// 6. LIMBO (1.01x - 1,000,000x, Dynamic RTP)
// =======================
export async function playLimbo(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  targetMultiplier: number,
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType, 'limbo');
  if (err) throw new Error(err);
  if (
    !Number.isFinite(targetMultiplier) ||
    targetMultiplier < 1.01 ||
    targetMultiplier > 1_000_000
  ) {
    throw new Error('Target multiplier must be between 1.01x and 1,000,000x.');
  }

  const cleanTarget = Math.round(targetMultiplier * 100) / 100;
  const houseEdge = getGameHouseEdgePercent('limbo');
  const rtp = (100 - houseEdge) / 100;
  const winChance = Math.round(((rtp * 100) / cleanTarget) * 10000) / 10000;

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const f = fairFloat(serverSeed, clientSeed, nonce, 0);
  const rawCrash = rtp / Math.max(1e-9, 1 - f);
  const crashMultiplier = Math.min(1_000_000, Math.max(1, Math.floor(rawCrash * 100) / 100));
  const won = crashMultiplier >= cleanTarget;

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Limbo target ${cleanTarget.toFixed(2)}x (${walletLabel(walletType)})`,
    walletType
  );

  const payout = won ? capGamePayout(currency, betAmount * cleanTarget) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    await recordGameTx(
      user,
      'payout',
      currency,
      payout,
      `Limbo win @ ${cleanTarget.toFixed(2)}x (result ${crashMultiplier.toFixed(2)}x)`,
      walletType
    );
  }

  const bet = finalizeBetRecord({
    user,
    game: 'limbo',
    currency,
    walletType,
    betAmount,
    multiplier: won ? cleanTarget : 0,
    effectiveOdd: cleanTarget,
    payoutAmount: payout,
    won,
    qualifiesForWager: cleanTarget >= 1.2,
    summary: `Result ${crashMultiplier.toFixed(2)}x (Target ${cleanTarget.toFixed(2)}x)`,
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      targetMultiplier: cleanTarget,
      crashMultiplier,
      winChance,
      houseEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    crashMultiplier,
    targetMultiplier: cleanTarget,
    winChance,
    houseEdge,
    won,
    multiplier: won ? cleanTarget : 0,
    payout,
    bet,
  };
}

// =======================
// 7. KENO (1-40 grid, pick 1-10, 10 drawn)
// =======================
export const KENO_PAYOUT_TABLES: Record<KenoRisk, Record<number, number[]>> = {
  low: {
    1: [0, 3.96],
    2: [0, 1.85, 4.8],
    3: [0, 1.0, 2.2, 20.5],
    4: [0, 0.5, 2.1, 6.2, 32],
    5: [0, 0.5, 1.3, 3.8, 10, 50],
    6: [0, 0, 1.1, 2.5, 9, 44, 220],
    7: [0, 0, 0.9, 2.1, 4.5, 14, 62, 290],
    8: [0, 0, 0.65, 1.55, 3.3, 9.0, 28, 125, 450],
    9: [0, 0, 0.4, 1.3, 2.4, 5.8, 18, 70, 260, 600],
    10: [0, 0, 0.3, 1.1, 1.85, 4.0, 12, 48, 180, 450, 900],
  },
  medium: {
    1: [0, 3.96],
    2: [0, 1.5, 7.1],
    3: [0, 0, 2.95, 48],
    4: [0, 0, 2.1, 10.5, 55],
    5: [0, 0, 1.4, 4.8, 17, 150],
    6: [0, 0, 0, 4.0, 15, 55, 280],
    7: [0, 0, 0, 2.7, 7.5, 22, 95, 450],
    8: [0, 0, 0, 1.9, 4.5, 11, 40, 180, 750],
    9: [0, 0, 0, 1.45, 2.9, 6.8, 22, 90, 360, 900],
    10: [0, 0, 0, 1.15, 2.0, 4.6, 14, 52, 220, 600, 1000],
  },
  high: {
    1: [0, 3.96],
    2: [0, 0, 17.1],
    3: [0, 0, 0, 81.5],
    4: [0, 0, 0, 13.5, 198],
    5: [0, 0, 0, 6.2, 42, 250],
    6: [0, 0, 0, 0, 25, 170, 1000],
    7: [0, 0, 0, 0, 12, 60, 240, 1000],
    8: [0, 0, 0, 0, 6.6, 26, 105, 450, 1000],
    9: [0, 0, 0, 0, 4.0, 12.5, 52, 210, 650, 1000],
    10: [0, 0, 0, 0, 2.8, 7.0, 24, 105, 380, 800, 1000],
  },
};

export async function playKeno(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  picksInput: number[],
  risk: KenoRisk = 'medium',
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType, 'keno');
  if (err) throw new Error(err);
  if (!['low', 'medium', 'high'].includes(risk)) {
    throw new Error('Keno risk must be low, medium, or high.');
  }
  if (!Array.isArray(picksInput)) {
    throw new Error('Picks must be an array of numbers.');
  }

  const uniquePicks = Array.from(
    new Set(picksInput.map((n) => Math.trunc(Number(n))).filter((n) => n >= 1 && n <= 40))
  ).sort((a, b) => a - b);

  if (uniquePicks.length < 1 || uniquePicks.length > 10) {
    throw new Error('Select between 1 and 10 numbers (1–40).');
  }

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const pool = Array.from({ length: 40 }, (_, i) => i + 1);
  const shuffled = fairShuffle(pool, serverSeed, clientSeed, nonce, 'keno');
  const drawn = shuffled.slice(0, 10).sort((a, b) => a - b);
  const pickSet = new Set(uniquePicks);
  const hits = drawn.filter((n) => pickSet.has(n));

  const houseEdge = getGameHouseEdgePercent('keno');
  const kenoScale = ((100 - houseEdge) / 100) / 0.99;
  const baseTable = KENO_PAYOUT_TABLES[risk][uniquePicks.length];
  const table = baseTable.map((m) =>
    m <= 0 ? 0 : Math.max(0.1, Math.round(m * kenoScale * 100) / 100)
  );
  const multiplier = table[hits.length] ?? 0;
  const firstPositiveMult = table.find((m) => m >= 1.2) ?? table.find((m) => m > 0) ?? 0;
  const won = multiplier > 0;

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Keno (${risk}, ${uniquePicks.length} picks · ${walletLabel(walletType)})`,
    walletType
  );

  const payout = won ? capGamePayout(currency, betAmount * multiplier) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    await recordGameTx(
      user,
      'payout',
      currency,
      payout,
      `Keno ${hits.length}/${uniquePicks.length} hits @ ${multiplier.toFixed(2)}x`,
      walletType
    );
  }

  const effectiveOdd = multiplier > 0 ? multiplier : firstPositiveMult;
  const qualifiesForWager = won ? multiplier >= 1.2 : firstPositiveMult >= 1.2;

  const bet = finalizeBetRecord({
    user,
    game: 'keno',
    currency,
    walletType,
    betAmount,
    multiplier,
    effectiveOdd,
    payoutAmount: payout,
    won,
    qualifiesForWager,
    summary: `Matched ${hits.length}/${uniquePicks.length} (${risk}) @ ${multiplier.toFixed(2)}x`,
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      risk,
      picks: uniquePicks,
      drawn,
      hits,
      hitCount: hits.length,
      houseEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    risk,
    picks: uniquePicks,
    drawn,
    hits,
    multiplier,
    payout,
    houseEdge,
    won,
    bet,
  };
}

// =======================
// 8. CRASH (Multiplier Rocket Curve, Auto Cashout Target)
// =======================
export async function playCrash(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  targetMultiplier: number,
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType, 'crash');
  if (err) throw new Error(err);
  if (
    !Number.isFinite(targetMultiplier) ||
    targetMultiplier < 1.01 ||
    targetMultiplier > 1_000_000
  ) {
    throw new Error('Auto cashout multiplier must be between 1.01x and 1,000,000x.');
  }

  const cleanTarget = Math.round(targetMultiplier * 100) / 100;
  const houseEdge = getGameHouseEdgePercent('crash');
  const rtp = (100 - houseEdge) / 100;
  const winChance = Math.round(((rtp * 100) / cleanTarget) * 10000) / 10000;

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const f = fairFloat(serverSeed, clientSeed, nonce, 0);
  const rawCrash = rtp / Math.max(1e-9, 1 - f);
  const crashMultiplier = Math.min(1_000_000, Math.max(1, Math.floor(rawCrash * 100) / 100));
  const won = crashMultiplier >= cleanTarget;

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Crash target ${cleanTarget.toFixed(2)}x (${walletLabel(walletType)})`,
    walletType
  );

  const payout = won ? capGamePayout(currency, betAmount * cleanTarget) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    await recordGameTx(
      user,
      'payout',
      currency,
      payout,
      `Crash cashed out @ ${cleanTarget.toFixed(2)}x (crashed ${crashMultiplier.toFixed(2)}x)`,
      walletType
    );
  }

  const bet = finalizeBetRecord({
    user,
    game: 'crash',
    currency,
    walletType,
    betAmount,
    multiplier: won ? cleanTarget : 0,
    effectiveOdd: cleanTarget,
    payoutAmount: payout,
    won,
    qualifiesForWager: cleanTarget >= 1.2,
    summary: won
      ? `Cashed @ ${cleanTarget.toFixed(2)}x (Crash ${crashMultiplier.toFixed(2)}x)`
      : `Crashed @ ${crashMultiplier.toFixed(2)}x (Target ${cleanTarget.toFixed(2)}x)`,
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      targetMultiplier: cleanTarget,
      crashMultiplier,
      winChance,
      houseEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    crashMultiplier,
    targetMultiplier: cleanTarget,
    winChance,
    houseEdge,
    won,
    multiplier: won ? cleanTarget : 0,
    payout,
    bet,
  };
}

// =======================
// 9. SLIDE (Horizontal Multiplier Reel)
// =======================
export async function playSlide(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  targetMultiplier: number,
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType, 'slide');
  if (err) throw new Error(err);
  if (
    !Number.isFinite(targetMultiplier) ||
    targetMultiplier < 1.01 ||
    targetMultiplier > 1_000_000
  ) {
    throw new Error('Target multiplier must be between 1.01x and 1,000,000x.');
  }

  const cleanTarget = Math.round(targetMultiplier * 100) / 100;
  const houseEdge = getGameHouseEdgePercent('slide');
  const rtp = (100 - houseEdge) / 100;
  const winChance = Math.round(((rtp * 100) / cleanTarget) * 10000) / 10000;

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const f = fairFloat(serverSeed, clientSeed, nonce, 0);
  const rawCrash = rtp / Math.max(1e-9, 1 - f);
  const crashMultiplier = Math.min(1_000_000, Math.max(1, Math.floor(rawCrash * 100) / 100));
  const won = crashMultiplier >= cleanTarget;

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Slide target ${cleanTarget.toFixed(2)}x (${walletLabel(walletType)})`,
    walletType
  );

  const payout = won ? capGamePayout(currency, betAmount * cleanTarget) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    await recordGameTx(
      user,
      'payout',
      currency,
      payout,
      `Slide win @ ${cleanTarget.toFixed(2)}x (landed ${crashMultiplier.toFixed(2)}x)`,
      walletType
    );
  }

  const bet = finalizeBetRecord({
    user,
    game: 'slide',
    currency,
    walletType,
    betAmount,
    multiplier: won ? cleanTarget : 0,
    effectiveOdd: cleanTarget,
    payoutAmount: payout,
    won,
    qualifiesForWager: cleanTarget >= 1.2,
    summary: won
      ? `Slid to ${crashMultiplier.toFixed(2)}x (Target ${cleanTarget.toFixed(2)}x)`
      : `Stopped at ${crashMultiplier.toFixed(2)}x (Target ${cleanTarget.toFixed(2)}x)`,
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      targetMultiplier: cleanTarget,
      crashMultiplier,
      winChance,
      houseEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    crashMultiplier,
    targetMultiplier: cleanTarget,
    winChance,
    houseEdge,
    won,
    multiplier: won ? cleanTarget : 0,
    payout,
    bet,
  };
}

// =======================
// 10. COLOR GAME (Red 45% / Green 45% / Violet 10%)
// =======================
export function getColorGameMultipliers(houseEdgePercent = getGameHouseEdgePercent('color_game')) {
  const rtp = (100 - Math.min(25, Math.max(0.1, houseEdgePercent))) / 100;
  return {
    red: Math.max(1.05, Math.floor(((100 / 45) * rtp) * 100) / 100),
    green: Math.max(1.05, Math.floor(((100 / 45) * rtp) * 100) / 100),
    violet: Math.max(1.2, Math.floor(((100 / 10) * rtp) * 100) / 100),
  };
}

export async function playColorGame(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  choice: ColorGameChoice,
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType, 'color_game');
  if (err) throw new Error(err);
  if (choice !== 'red' && choice !== 'green' && choice !== 'violet') {
    throw new Error('Pick Red, Green, or Violet.');
  }

  const houseEdge = getGameHouseEdgePercent('color_game');
  const multipliers = getColorGameMultipliers(houseEdge);
  const chosenMult = multipliers[choice];

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const roll = Math.floor(fairFloat(serverSeed, clientSeed, nonce, 0) * 100);
  const outcomeColor: ColorGameChoice = roll < 45 ? 'red' : roll < 90 ? 'green' : 'violet';
  const won = outcomeColor === choice;
  const multiplier = won ? chosenMult : 0;

  addWalletBalance(user, walletType, -betAmount);
  await recordGameTx(
    user,
    'bet',
    currency,
    -betAmount,
    `Color Game ${choice.toUpperCase()} (${chosenMult.toFixed(2)}x · ${walletLabel(walletType)})`,
    walletType
  );

  const payout = won ? capGamePayout(currency, betAmount * chosenMult) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    await recordGameTx(
      user,
      'payout',
      currency,
      payout,
      `Color Game ${outcomeColor.toUpperCase()} #${roll.toString().padStart(2, '0')} @ ${chosenMult.toFixed(2)}x`,
      walletType
    );
  }

  const bet = finalizeBetRecord({
    user,
    game: 'color_game',
    currency,
    walletType,
    betAmount,
    multiplier,
    effectiveOdd: chosenMult,
    payoutAmount: payout,
    won,
    qualifiesForWager: chosenMult >= 1.2,
    summary: `Landed ${outcomeColor.toUpperCase()} #${roll.toString().padStart(2, '0')} (Picked ${choice.toUpperCase()})`,
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      choice,
      outcomeColor,
      roll,
      chosenMultiplier: chosenMult,
      houseEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    choice,
    outcomeColor,
    roll,
    chosenMultiplier: chosenMult,
    multipliers,
    houseEdge,
    won,
    multiplier,
    payout,
    bet,
  };
}

// =======================
// 11. SANDS OF AMUN (3x3 Slot, Canopic Bonus, Wheel of Ra Jackpots)
// =======================
interface SandsServerCanopicBonus extends CanopicBonusState {
  walletType: WalletType;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
}

interface SandsServerWheelOfRa extends WheelOfRaState {
  walletType: WalletType;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
}

interface SandsUserSession {
  bet: number;
  grid: SymbolId[][];
  expandedColumns: { col: number; symbol: 'WILD' | 'JACKPOT' }[];
  freeSpinsRemaining: number;
  freeSpinsTotal: number;
  freeSpinMultiplier: number;
  freeSpinsWinTotal: number;
  freeSpinBetAmount: number;
  freeSpinWalletType: WalletType;
  scarabMeter: number;
  lastSpin: SpinResult | null;
  canopicBonus: SandsServerCanopicBonus | null;
  wheelOfRa: SandsServerWheelOfRa | null;
  totalSpins: number;
  totalWagered: number;
  totalWon: number;
  biggestWin: number;
}

const sandsJackpotMultipliers: JackpotPools = { ...JACKPOT_BASE_MULTIPLIERS };
const sandsOfAmunSessions = new Map<string, SandsUserSession>();

function cloneSandsGrid(grid: SymbolId[][]): SymbolId[][] {
  return grid.map((col) => [...col]);
}

function getOrCreateSandsSession(userId: string): SandsUserSession {
  let s = sandsOfAmunSessions.get(userId);
  if (!s) {
    s = {
      bet: 1,
      grid: cloneSandsGrid(DEFAULT_GRID),
      expandedColumns: [],
      freeSpinsRemaining: 0,
      freeSpinsTotal: 0,
      freeSpinMultiplier: 1,
      freeSpinsWinTotal: 0,
      freeSpinBetAmount: 1,
      freeSpinWalletType: 'main',
      scarabMeter: 2,
      lastSpin: null,
      canopicBonus: null,
      wheelOfRa: null,
      totalSpins: 0,
      totalWagered: 0,
      totalWon: 0,
      biggestWin: 0,
    };
    sandsOfAmunSessions.set(userId, s);
  }
  return s;
}

export function hasActiveSandsOfAmunBonus(userId: string, walletType?: WalletType): boolean {
  const s = sandsOfAmunSessions.get(userId);
  if (!s) return false;
  const activeBonus = Boolean(s.canopicBonus?.active || s.wheelOfRa?.active || s.freeSpinsRemaining > 0);
  if (!activeBonus) return false;
  if (!walletType) return true;
  if (s.canopicBonus?.active && s.canopicBonus.walletType === walletType) return true;
  if (s.wheelOfRa?.active && s.wheelOfRa.walletType === walletType) return true;
  if (s.freeSpinsRemaining > 0 && s.freeSpinWalletType === walletType) return true;
  return false;
}

function computeSandsJackpotPools(bet: number): JackpotPools {
  const cleanBet = Math.max(0.01, bet);
  return {
    MINI: roundCrypto('USDT', cleanBet * sandsJackpotMultipliers.MINI),
    MINOR: roundCrypto('USDT', cleanBet * sandsJackpotMultipliers.MINOR),
    MAJOR: roundCrypto('USDT', cleanBet * sandsJackpotMultipliers.MAJOR),
    GRAND: roundCrypto('USDT', cleanBet * sandsJackpotMultipliers.GRAND),
  };
}

function sanitizeCanopicForClient(bonus: SandsServerCanopicBonus | null): CanopicBonusState | null {
  if (!bonus) return null;
  return {
    active: bonus.active,
    completed: bonus.completed,
    jars: bonus.jars.map((j) =>
      j.opened || bonus.completed
        ? { ...j }
        : { index: j.index, opened: false, rewardType: 'COINS', value: 0, label: 'Sealed Jar' }
    ),
    collectedCoins: bonus.collectedCoins,
    multiplier: bonus.multiplier,
    extraFreeSpins: bonus.extraFreeSpins,
    hasScarabKey: bonus.hasScarabKey,
    picksRemaining: bonus.picksRemaining,
    totalAwarded: bonus.totalAwarded,
    baseBet: bonus.baseBet,
  };
}

function sanitizeWheelForClient(wheel: SandsServerWheelOfRa | null): WheelOfRaState | null {
  if (!wheel) return null;
  return {
    active: wheel.active,
    spun: wheel.spun,
    completed: wheel.completed,
    segments: wheel.segments,
    winningSegmentIndex: wheel.spun ? wheel.winningSegmentIndex : null,
    awardedAmount: wheel.spun ? wheel.awardedAmount : 0,
    awardedTier: wheel.spun ? wheel.awardedTier : null,
    baseBet: wheel.baseBet,
  };
}

export function getSandsOfAmunState(
  user?: UserRecord,
  walletType: WalletType = 'main',
  requestedBet?: number
): SlotGameState {
  const cleanReqBet =
    typeof requestedBet === 'number' && Number.isFinite(requestedBet) && requestedBet >= 0.01
      ? roundCrypto('USDT', requestedBet)
      : undefined;

  if (!user) {
    const bet = cleanReqBet ?? 1;
    return {
      balance: 0,
      bet,
      betOptions: [...SANDS_BET_OPTIONS],
      currency: 'USDT',
      grid: cloneSandsGrid(DEFAULT_GRID),
      expandedColumns: [],
      phase: 'IDLE',
      freeSpinsRemaining: 0,
      freeSpinsTotal: 0,
      freeSpinMultiplier: 1,
      freeSpinsWinTotal: 0,
      scarabMeter: 2,
      scarabMeterMax: 6,
      jackpots: computeSandsJackpotPools(bet),
      jackpotMultipliers: { ...sandsJackpotMultipliers },
      lastSpin: null,
      canopicBonus: null,
      wheelOfRa: null,
      totalSpins: 0,
      totalWagered: 0,
      totalWon: 0,
      biggestWin: 0,
    };
  }

  const s = getOrCreateSandsSession(user.id);
  if (cleanReqBet !== undefined && s.freeSpinsRemaining === 0 && !s.canopicBonus?.active && !s.wheelOfRa?.active) {
    s.bet = cleanReqBet;
  }
  const displayBet = s.freeSpinsRemaining > 0 ? s.freeSpinBetAmount : s.bet;
  const phase = s.wheelOfRa?.active
    ? 'WHEEL_MINIGAME'
    : s.canopicBonus?.active
      ? 'BONUS_MINIGAME'
      : 'IDLE';

  return {
    balance: getWalletBalance(user, walletType),
    bet: displayBet,
    betOptions: [...SANDS_BET_OPTIONS],
    currency: 'USDT',
    grid: cloneSandsGrid(s.grid),
    expandedColumns: [...s.expandedColumns],
    phase,
    freeSpinsRemaining: s.freeSpinsRemaining,
    freeSpinsTotal: s.freeSpinsTotal,
    freeSpinMultiplier: s.freeSpinMultiplier,
    freeSpinsWinTotal: roundCrypto('USDT', s.freeSpinsWinTotal),
    scarabMeter: s.scarabMeter,
    scarabMeterMax: 6,
    jackpots: computeSandsJackpotPools(displayBet),
    jackpotMultipliers: { ...sandsJackpotMultipliers },
    lastSpin: s.lastSpin,
    canopicBonus: sanitizeCanopicForClient(s.canopicBonus),
    wheelOfRa: sanitizeWheelForClient(s.wheelOfRa),
    totalSpins: s.totalSpins,
    totalWagered: roundCrypto('USDT', s.totalWagered),
    totalWon: roundCrypto('USDT', s.totalWon),
    biggestWin: roundCrypto('USDT', s.biggestWin),
  };
}

function generateSandsOfAmunRawGrid(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  isFreeSpin: boolean
): SymbolId[][] {
  const grid: SymbolId[][] = [];
  for (let col = 0; col < 3; col++) {
    const column: SymbolId[] = [];
    let hasScatterInCol = false;
    for (let row = 0; row < 3; row++) {
      const step = col * 3 + row;
      let sym = pickWeightedSandsSymbol(fairFloat(serverSeed, clientSeed, nonce, step), isFreeSpin);
      if (sym === 'SCATTER' && hasScatterInCol) {
        sym = 'EYE';
      }
      if (sym === 'SCATTER') hasScatterInCol = true;
      column.push(sym);
    }
    grid.push(column);
  }
  return grid;
}

function formatUsdtJarLabel(amount: number): string {
  return `$${amount.toFixed(amount >= 10 ? 2 : 2)} USDT`;
}

export async function spinSandsOfAmun(
  user: UserRecord,
  currency: Currency,
  rawBetAmount: number,
  walletType: WalletType = 'main'
) {
  if (user.suspended) throw new Error('Account is suspended.');
  const settings = store.rainConfig.siteSettings;
  if (settings?.maintenanceMode && !user.isAdmin) {
    throw new Error(settings.maintenanceMessage || 'Platform maintenance is in progress.');
  }
  if (settings?.disabledGames?.includes('sands_of_amun')) {
    throw new Error('SANDS OF AMUN is currently paused by Admin.');
  }

  const s = getOrCreateSandsSession(user.id);
  if (s.canopicBonus?.active) {
    throw new Error('Complete or collect your active Chamber of Canopic Jars bonus first.');
  }
  if (s.wheelOfRa?.active) {
    throw new Error('Complete or collect your active Wheel of Ra bonus first.');
  }

  const isFreeSpin = s.freeSpinsRemaining > 0;
  const effectiveWallet: WalletType = isFreeSpin ? s.freeSpinWalletType : walletType;
  const cleanRequestedBet = roundCrypto('USDT', Number(rawBetAmount) || 0);
  const effectiveBet = isFreeSpin ? s.freeSpinBetAmount : cleanRequestedBet;

  if (!isFreeSpin) {
    const err = validateBetParams(user, currency, effectiveBet, effectiveWallet, 'sands_of_amun');
    if (err) throw new Error(err);
    s.bet = effectiveBet;
    s.freeSpinBetAmount = effectiveBet;
    s.freeSpinWalletType = effectiveWallet;

    addWalletBalance(user, effectiveWallet, -effectiveBet);
    await recordGameTx(
      user,
      'bet',
      currency,
      -effectiveBet,
      `Sands of Amun spin ($${effectiveBet.toFixed(2)} · ${walletLabel(effectiveWallet)})`,
      effectiveWallet
    );

    s.totalWagered = roundCrypto('USDT', s.totalWagered + effectiveBet);
    sandsJackpotMultipliers.MINI = Math.min(
      JACKPOT_CAP_MULTIPLIERS.MINI,
      Number((sandsJackpotMultipliers.MINI + 0.02).toFixed(4))
    );
    sandsJackpotMultipliers.MINOR = Math.min(
      JACKPOT_CAP_MULTIPLIERS.MINOR,
      Number((sandsJackpotMultipliers.MINOR + 0.03).toFixed(4))
    );
    sandsJackpotMultipliers.MAJOR = Math.min(
      JACKPOT_CAP_MULTIPLIERS.MAJOR,
      Number((sandsJackpotMultipliers.MAJOR + 0.045).toFixed(4))
    );
    sandsJackpotMultipliers.GRAND = Math.min(
      JACKPOT_CAP_MULTIPLIERS.GRAND,
      Number((sandsJackpotMultipliers.GRAND + 0.065).toFixed(4))
    );
  } else {
    s.freeSpinsRemaining = Math.max(0, s.freeSpinsRemaining - 1);
  }

  const houseEdge = getGameHouseEdgePercent('sands_of_amun');
  const slotScale = ((100 - houseEdge) / 100) / 0.99;
  const activeFreeSpinMult = isFreeSpin ? s.freeSpinMultiplier : 1;

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const rawGrid = generateSandsOfAmunRawGrid(serverSeed, clientSeed, nonce, isFreeSpin);
  const grid = cloneSandsGrid(rawGrid);
  const expandedColumns: { col: number; symbol: 'WILD' | 'JACKPOT' }[] = [];

  const anubisCols: number[] = [];
  for (let col = 0; col < 3; col++) {
    if (rawGrid[col].includes('JACKPOT')) {
      anubisCols.push(col);
    }
  }

  let expandingJackpotTier: JackpotTier | null = null;
  let expandingJackpotPayout = 0;
  let triggeredWheelOfRa = false;

  const shouldExpandAnubis =
    anubisCols.length === 3 ||
    (anubisCols.length === 2 && fairFloat(serverSeed, clientSeed, nonce, 9) < 0.72);

  if (shouldExpandAnubis && anubisCols.length >= 2) {
    anubisCols.forEach((col) => {
      grid[col] = ['JACKPOT', 'JACKPOT', 'JACKPOT'];
      expandedColumns.push({ col, symbol: 'JACKPOT' });
    });
    if (anubisCols.length === 3) {
      triggeredWheelOfRa = true;
    } else {
      expandingJackpotTier =
        fairFloat(serverSeed, clientSeed, nonce, 10) < 0.28 ? 'MINOR' : 'MINI';
      const tierMult = sandsJackpotMultipliers[expandingJackpotTier];
      expandingJackpotPayout = capGamePayout(
        currency,
        effectiveBet * tierMult * slotScale
      );
      sandsJackpotMultipliers[expandingJackpotTier] = JACKPOT_BASE_MULTIPLIERS[expandingJackpotTier];
    }
  } else if (isFreeSpin) {
    for (let col = 0; col < 3; col++) {
      if (rawGrid[col].includes('WILD')) {
        grid[col] = ['WILD', 'WILD', 'WILD'];
        expandedColumns.push({ col, symbol: 'WILD' });
      }
    }
  }

  // Evaluate 5 paylines on effective post-expansion grid
  const lineBet = effectiveBet / PAYLINES.length;
  const lineWins: PaylineWin[] = [];
  for (const line of PAYLINES) {
    const syms = line.coords.map((c) => grid[c.col][c.row]);
    if (syms.includes('SCATTER')) continue;
    const nonWilds = syms.filter((sym) => sym !== 'WILD');
    let winningSym: SymbolId | null = null;
    let hasWild = false;
    if (nonWilds.length === 0) {
      winningSym = 'WILD';
      hasWild = true;
    } else if (nonWilds.every((sym) => sym === nonWilds[0])) {
      winningSym = nonWilds[0];
      hasWild = syms.includes('WILD');
    }
    if (winningSym) {
      const basePayout = SANDS_SYMBOLS[winningSym].payout3 * lineBet;
      const wildMult = hasWild && winningSym !== 'WILD' ? 2 : 1;
      const multiplierApplied = wildMult * activeFreeSpinMult;
      const payout = roundCrypto(currency, basePayout * multiplierApplied * slotScale);
      lineWins.push({
        lineId: line.id,
        lineName: line.name,
        symbol: winningSym,
        coords: line.coords,
        payout,
        hasWild,
        multiplierApplied,
      });
    }
  }

  // Evaluate Scarab Scatters anywhere on rawGrid
  const scatterPositions: GridCoord[] = [];
  let jackpotSymbolCount = 0;
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      if (rawGrid[col][row] === 'SCATTER') {
        scatterPositions.push({ col, row });
      }
      if (rawGrid[col][row] === 'JACKPOT') {
        jackpotSymbolCount++;
      }
    }
  }

  const scatterCount = scatterPositions.length;
  let scatterPayout = 0;
  let triggeredFreeSpins = 0;
  let triggeredCanopicBonus = false;
  if (scatterCount >= 3) {
    scatterPayout = roundCrypto(
      currency,
      effectiveBet * SANDS_SYMBOLS.SCATTER.payout3 * activeFreeSpinMult * slotScale
    );
    triggeredFreeSpins = isFreeSpin ? 5 : 8;
  } else if (scatterCount === 2) {
    scatterPayout = roundCrypto(currency, effectiveBet * 1.5 * activeFreeSpinMult * slotScale);
  }

  if (scatterCount > 0 && !triggeredWheelOfRa && triggeredFreeSpins === 0) {
    s.scarabMeter = Math.min(6, s.scarabMeter + scatterCount);
    if (s.scarabMeter >= 6) {
      triggeredCanopicBonus = true;
    }
  }

  const lineWinTotal = lineWins.reduce((sum, w) => sum + w.payout, 0);
  const totalWin = capGamePayout(
    currency,
    lineWinTotal + scatterPayout + expandingJackpotPayout
  );

  if (totalWin > 0) {
    addWalletBalance(user, effectiveWallet, totalWin);
    await recordGameTx(
      user,
      'payout',
      currency,
      totalWin,
      `Sands of Amun win ($${totalWin.toFixed(2)} · ${walletLabel(effectiveWallet)})`,
      effectiveWallet
    );
    s.totalWon = roundCrypto('USDT', s.totalWon + totalWin);
    if (totalWin > s.biggestWin) s.biggestWin = totalWin;
    if (isFreeSpin) {
      s.freeSpinsWinTotal = roundCrypto('USDT', s.freeSpinsWinTotal + totalWin);
    }
  }

  if (isFreeSpin) {
    if (totalWin > 0) {
      s.freeSpinMultiplier = Math.min(5, s.freeSpinMultiplier + 1);
    }
    if (s.freeSpinsRemaining === 0 && triggeredFreeSpins === 0) {
      s.freeSpinMultiplier = 1;
    }
  }

  if (triggeredFreeSpins > 0) {
    if (s.freeSpinsRemaining === 0) {
      s.freeSpinsTotal = triggeredFreeSpins;
      s.freeSpinsWinTotal = totalWin;
      s.freeSpinMultiplier = 2;
      s.freeSpinBetAmount = effectiveBet;
      s.freeSpinWalletType = effectiveWallet;
    } else {
      s.freeSpinsTotal += triggeredFreeSpins;
    }
    s.freeSpinsRemaining += triggeredFreeSpins;
  }

  s.grid = grid;
  s.expandedColumns = expandedColumns;
  s.totalSpins += 1;

  if (triggeredWheelOfRa) {
    s.wheelOfRa = {
      active: true,
      spun: false,
      completed: false,
      segments: WHEEL_OF_RA_SEGMENTS,
      winningSegmentIndex: null,
      awardedAmount: 0,
      awardedTier: null,
      baseBet: effectiveBet,
      walletType: effectiveWallet,
      serverSeedHash,
      clientSeed,
      nonce,
    };
  }

  if (triggeredCanopicBonus) {
    const c4 = roundCrypto('USDT', effectiveBet * 4 * slotScale);
    const c6 = roundCrypto('USDT', effectiveBet * 6 * slotScale);
    const c10 = roundCrypto('USDT', effectiveBet * 10 * slotScale);
    const c15 = roundCrypto('USDT', effectiveBet * 15 * slotScale);
    const template: Omit<CanopicJarItem, 'index' | 'opened'>[] = [
      { rewardType: 'COINS', value: c4, label: formatUsdtJarLabel(c4) },
      { rewardType: 'COINS', value: c6, label: formatUsdtJarLabel(c6) },
      { rewardType: 'COINS', value: c10, label: formatUsdtJarLabel(c10) },
      { rewardType: 'COINS', value: c15, label: formatUsdtJarLabel(c15) },
      { rewardType: 'MULTIPLIER', value: 1, label: '+1× Multiplier' },
      { rewardType: 'MULTIPLIER', value: 2, label: '+2× Multiplier' },
      { rewardType: 'FREE_SPINS', value: 4, label: '+4 Free Spins' },
      { rewardType: 'SCARAB_KEY', value: 2, label: 'Scarab Key (2× Haul)' },
      { rewardType: 'MUMMY_SEAL', value: 0, label: 'Tomb Seal' },
    ];
    const shuffled = fairShuffle(template, serverSeed, clientSeed, nonce, 'canopic');
    s.canopicBonus = {
      active: true,
      completed: false,
      jars: shuffled.map((item, index) => ({
        ...item,
        index,
        opened: false,
      })),
      collectedCoins: roundCrypto('USDT', effectiveBet * 3 * slotScale),
      multiplier: 1,
      extraFreeSpins: 0,
      hasScarabKey: false,
      picksRemaining: 4,
      totalAwarded: 0,
      baseBet: effectiveBet,
      walletType: effectiveWallet,
      serverSeedHash,
      clientSeed,
      nonce,
    };
    s.scarabMeter = 0;
  }

  const spinMultiplier = effectiveBet > 0 ? Number((totalWin / effectiveBet).toFixed(4)) : 0;
  const result: SpinResult = {
    spinId: `spin_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    timestamp: Date.now(),
    rawGrid,
    grid,
    expandedColumns,
    bet: effectiveBet,
    isFreeSpin,
    freeSpinMultiplier: activeFreeSpinMult,
    lineWins,
    scatterCount,
    scatterPositions,
    scatterPayout,
    jackpotSymbolCount,
    expandingJackpotTier,
    expandingJackpotPayout,
    totalWin,
    triggeredFreeSpins,
    triggeredCanopicBonus,
    triggeredWheelOfRa,
    newBalance: getWalletBalance(user, effectiveWallet),
  };
  s.lastSpin = result;

  const summaryParts: string[] = [];
  if (expandingJackpotTier) {
    summaryParts.push(`${expandingJackpotTier} Expanding Jackpot`);
  } else if (triggeredWheelOfRa) {
    summaryParts.push('3 Anubis -> Wheel of Ra');
  } else if (triggeredFreeSpins > 0) {
    summaryParts.push(`${triggeredFreeSpins} Free Spins`);
  } else if (lineWins.length > 0) {
    summaryParts.push(`${lineWins.length} payline${lineWins.length > 1 ? 's' : ''}`);
  } else if (scatterCount >= 2) {
    summaryParts.push(`${scatterCount} Scarabs`);
  } else {
    summaryParts.push('No payline match');
  }

  const bet = finalizeBetRecord({
    user,
    game: 'sands_of_amun',
    currency,
    walletType: effectiveWallet,
    betAmount: isFreeSpin ? 0 : effectiveBet,
    multiplier: spinMultiplier,
    effectiveOdd: isFreeSpin ? 0 : totalWin > 0 ? spinMultiplier : 1.4,
    payoutAmount: totalWin,
    won: totalWin > 0,
    qualifiesForWager: !isFreeSpin,
    summary: isFreeSpin
      ? `Free Spin (${activeFreeSpinMult}x): ${summaryParts[0]}`
      : summaryParts[0],
    serverSeedHash,
    clientSeed,
    nonce,
    gameData: {
      isFreeSpin,
      baseBet: effectiveBet,
      freeSpinMultiplier: activeFreeSpinMult,
      lineWinCount: lineWins.length,
      scatterCount,
      expandingJackpotTier,
      triggeredWheelOfRa,
      triggeredCanopicBonus,
      houseEdge,
    },
  });

  await saveAndSyncPlayer(user, bet);
  return {
    result,
    state: getSandsOfAmunState(user, effectiveWallet),
    bet,
  };
}

export async function pickSandsOfAmunCanopicJar(user: UserRecord, jarIndex: number) {
  if (user.suspended) throw new Error('Account is suspended.');
  const s = getOrCreateSandsSession(user.id);
  const bonus = s.canopicBonus;
  if (!bonus || !bonus.active) throw new Error('No active Chamber of Canopic Jars bonus.');
  if (bonus.completed) throw new Error('Canopic Bonus is already complete — claim your treasure.');
  if (!Number.isInteger(jarIndex) || jarIndex < 0 || jarIndex >= bonus.jars.length) {
    throw new Error('Invalid jar selection.');
  }
  const jar = bonus.jars[jarIndex];
  if (!jar || jar.opened) throw new Error('This jar has already been opened.');

  jar.opened = true;
  bonus.picksRemaining = Math.max(0, bonus.picksRemaining - 1);

  let hitTrap = false;
  switch (jar.rewardType) {
    case 'COINS':
      bonus.collectedCoins = roundCrypto('USDT', bonus.collectedCoins + jar.value);
      break;
    case 'MULTIPLIER':
      bonus.multiplier += jar.value;
      break;
    case 'FREE_SPINS':
      bonus.extraFreeSpins += jar.value;
      break;
    case 'SCARAB_KEY':
      bonus.hasScarabKey = true;
      break;
    case 'MUMMY_SEAL':
      hitTrap = true;
      break;
  }

  let bet: BetRecord | undefined;
  if (hitTrap || bonus.picksRemaining === 0) {
    bonus.completed = true;
    const keyMult = bonus.hasScarabKey ? 2 : 1;
    bonus.totalAwarded = capGamePayout(
      'USDT',
      bonus.collectedCoins * bonus.multiplier * keyMult
    );
    if (bonus.totalAwarded > 0) {
      addWalletBalance(user, bonus.walletType, bonus.totalAwarded);
      await recordGameTx(
        user,
        'payout',
        'USDT',
        bonus.totalAwarded,
        `Sands of Amun Canopic Bonus ($${bonus.totalAwarded.toFixed(2)} · ${walletLabel(bonus.walletType)})`,
        bonus.walletType
      );
      s.totalWon = roundCrypto('USDT', s.totalWon + bonus.totalAwarded);
      if (bonus.totalAwarded > s.biggestWin) s.biggestWin = bonus.totalAwarded;
    }
    if (bonus.extraFreeSpins > 0) {
      if (s.freeSpinsRemaining === 0) {
        s.freeSpinsTotal = bonus.extraFreeSpins;
        s.freeSpinMultiplier = 2;
        s.freeSpinBetAmount = bonus.baseBet;
        s.freeSpinWalletType = bonus.walletType;
      } else {
        s.freeSpinsTotal += bonus.extraFreeSpins;
      }
      s.freeSpinsRemaining += bonus.extraFreeSpins;
    }
    bet = finalizeBetRecord({
      user,
      game: 'sands_of_amun',
      currency: 'USDT',
      walletType: bonus.walletType,
      betAmount: 0,
      multiplier:
        bonus.baseBet > 0 ? Number((bonus.totalAwarded / bonus.baseBet).toFixed(4)) : 0,
      effectiveOdd: 0,
      payoutAmount: bonus.totalAwarded,
      won: bonus.totalAwarded > 0,
      qualifiesForWager: false,
      summary: `Canopic Bonus (${bonus.multiplier * keyMult}x${bonus.extraFreeSpins > 0 ? ` + ${bonus.extraFreeSpins} FS` : ''})`,
      serverSeedHash: bonus.serverSeedHash,
      clientSeed: bonus.clientSeed,
      nonce: bonus.nonce,
      gameData: {
        bonusType: 'CANOPIC_BONUS',
        collectedCoins: bonus.collectedCoins,
        multiplier: bonus.multiplier,
        hasScarabKey: bonus.hasScarabKey,
        extraFreeSpins: bonus.extraFreeSpins,
        houseEdge: getGameHouseEdgePercent('sands_of_amun'),
      },
    });
    await saveAndSyncPlayer(user, bet);
  }

  return {
    canopicBonus: sanitizeCanopicForClient(bonus)!,
    state: getSandsOfAmunState(user, bonus.walletType),
    bet,
  };
}

export async function collectSandsOfAmunCanopic(user: UserRecord) {
  if (user.suspended) throw new Error('Account is suspended.');
  const s = getOrCreateSandsSession(user.id);
  const bonus = s.canopicBonus;
  if (!bonus) {
    return { state: getSandsOfAmunState(user, 'main') };
  }
  if (!bonus.completed) {
    throw new Error('Finish opening your Canopic Jars before claiming treasure.');
  }
  const walletType = bonus.walletType;
  s.canopicBonus = null;
  await saveAndSyncPlayer(user);
  return { state: getSandsOfAmunState(user, walletType) };
}

export async function spinSandsOfAmunWheel(user: UserRecord) {
  if (user.suspended) throw new Error('Account is suspended.');
  const s = getOrCreateSandsSession(user.id);
  const wheel = s.wheelOfRa;
  if (!wheel || !wheel.active) throw new Error('No active Wheel of Ra bonus.');
  if (wheel.spun) {
    return {
      wheelOfRa: sanitizeWheelForClient(wheel)!,
      state: getSandsOfAmunState(user, wheel.walletType),
    };
  }

  const houseEdge = getGameHouseEdgePercent('sands_of_amun');
  const slotScale = ((100 - houseEdge) / 100) / 0.99;

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;
  const totalWeight = WHEEL_SEGMENT_WEIGHTS.reduce((a, b) => a + b, 0);
  let r = fairFloat(serverSeed, clientSeed, nonce, 0) * totalWeight;
  let selectedIndex = 0;
  for (let i = 0; i < WHEEL_SEGMENT_WEIGHTS.length; i++) {
    r -= WHEEL_SEGMENT_WEIGHTS[i];
    if (r <= 0) {
      selectedIndex = i;
      break;
    }
  }

  const segment = wheel.segments[selectedIndex];
  let awarded = 0;
  let tier: JackpotTier | null = null;
  if (segment.type === 'JACKPOT' && segment.tier) {
    tier = segment.tier;
    const mult = sandsJackpotMultipliers[tier];
    awarded = capGamePayout('USDT', wheel.baseBet * mult * slotScale);
    sandsJackpotMultipliers[tier] = JACKPOT_BASE_MULTIPLIERS[tier];
  } else if (segment.multiplier) {
    awarded = capGamePayout('USDT', wheel.baseBet * segment.multiplier * slotScale);
  }

  wheel.spun = true;
  wheel.winningSegmentIndex = selectedIndex;
  wheel.awardedAmount = awarded;
  wheel.awardedTier = tier;
  wheel.serverSeedHash = serverSeedHash;
  wheel.clientSeed = clientSeed;
  wheel.nonce = nonce;

  await saveAndSyncPlayer(user);
  return {
    wheelOfRa: sanitizeWheelForClient(wheel)!,
    state: getSandsOfAmunState(user, wheel.walletType),
  };
}

export async function collectSandsOfAmunWheel(user: UserRecord) {
  if (user.suspended) throw new Error('Account is suspended.');
  const s = getOrCreateSandsSession(user.id);
  const wheel = s.wheelOfRa;
  if (!wheel) {
    return { state: getSandsOfAmunState(user, 'main') };
  }
  if (!wheel.spun) {
    throw new Error('Spin the Wheel of Ra before collecting.');
  }

  const walletType = wheel.walletType;
  let bet: BetRecord | undefined;
  if (!wheel.completed) {
    wheel.completed = true;
    if (wheel.awardedAmount > 0) {
      addWalletBalance(user, walletType, wheel.awardedAmount);
      await recordGameTx(
        user,
        'payout',
        'USDT',
        wheel.awardedAmount,
        `Sands of Amun Wheel of Ra (${wheel.awardedTier ? `${wheel.awardedTier} Jackpot` : 'Solar Multiplier'} · ${walletLabel(walletType)})`,
        walletType
      );
      s.totalWon = roundCrypto('USDT', s.totalWon + wheel.awardedAmount);
      if (wheel.awardedAmount > s.biggestWin) s.biggestWin = wheel.awardedAmount;
    }

    bet = finalizeBetRecord({
      user,
      game: 'sands_of_amun',
      currency: 'USDT',
      walletType,
      betAmount: 0,
      multiplier:
        wheel.baseBet > 0 ? Number((wheel.awardedAmount / wheel.baseBet).toFixed(4)) : 0,
      effectiveOdd: 0,
      payoutAmount: wheel.awardedAmount,
      won: wheel.awardedAmount > 0,
      qualifiesForWager: false,
      summary: wheel.awardedTier
        ? `Wheel of Ra: ${wheel.awardedTier} Jackpot!`
        : `Wheel of Ra: ${wheel.segments[wheel.winningSegmentIndex ?? 0]?.label || 'Solar Prize'}`,
      serverSeedHash: wheel.serverSeedHash,
      clientSeed: wheel.clientSeed,
      nonce: wheel.nonce,
      gameData: {
        bonusType: 'WHEEL_OF_RA',
        winningSegmentIndex: wheel.winningSegmentIndex,
        awardedTier: wheel.awardedTier,
        houseEdge: getGameHouseEdgePercent('sands_of_amun'),
      },
    });
  }

  s.wheelOfRa = null;
  await saveAndSyncPlayer(user, bet);
  return {
    state: getSandsOfAmunState(user, walletType),
    bet,
  };
}

// =======================
// PROVABLY FAIR SEED ROTATION
// =======================
export async function rotateServerSeed(user: UserRecord) {
  if (user.suspended) throw new Error('Account is suspended.');
  if (user.activeMines || user.activeTower || user.activeBlackjack || hasActiveSandsOfAmunBonus(user.id)) {
    throw new Error('Complete your active game before rotating your server seed.');
  }
  const oldSeed = user.fairness.serverSeed;
  const oldHash = user.fairness.serverSeedHash;
  const oldClient = user.fairness.clientSeed;
  const maxNonce = user.fairness.nonce;

  for (const b of store.bets) {
    if (b.userId === user.id && b.serverSeedHash === oldHash) {
      b.serverSeedRevealed = oldSeed;
    }
  }

  user.fairness.history.unshift({
    serverSeed: oldSeed,
    serverSeedHash: oldHash,
    clientSeed: oldClient,
    maxNonce,
    rotatedAt: Date.now(),
  });
  if (user.fairness.history.length > 30) {
    user.fairness.history.length = 30;
  }

  const newSeed = generateServerSeed();
  user.fairness.serverSeed = newSeed;
  user.fairness.serverSeedHash = sha256Hex(newSeed);
  user.fairness.nonce = 0;

  if (isDbLoaded()) {
    await revealBetsServerSeedDb(user.id, oldHash, oldSeed);
  }
  await saveAndSyncPlayer(user);
  return {
    revealedServerSeed: oldSeed,
    revealedServerSeedHash: oldHash,
    newServerSeedHash: user.fairness.serverSeedHash,
    clientSeed: user.fairness.clientSeed,
    nonce: user.fairness.nonce,
  };
}
