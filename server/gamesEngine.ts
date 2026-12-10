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
  recordTransaction,
  roundCrypto,
  saveNow,
  store,
} from './store.ts';
import type {
  BetRecord,
  Currency,
  KenoRisk,
  PlayingCard,
  TowerDifficulty,
  UserRecord,
  WalletType,
} from './types.ts';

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
  walletType: WalletType = 'main'
): string | null {
  if (user.suspended) return 'Account is suspended.';
  if (currency !== 'USDT') return 'Only USDT is supported.';
  if (!Number.isFinite(betAmount) || betAmount <= 0) return 'Bet amount must be positive.';
  const usd = currencyToUsd(currency, betAmount);
  if (usd < 0.01) return 'Minimum bet is $0.01 USDT.';
  const available = getWalletBalance(user, walletType);
  if (available + 1e-12 < betAmount) {
    if (walletType === 'bonus') return 'Insufficient Bonus Wallet balance.';
    if (walletType === 'rain') return 'Insufficient Rain Wallet balance.';
    return 'Insufficient Main Wallet USDT balance.';
  }
  return null;
}

function clearDustWagerIfDepleted(user: UserRecord, walletType: WalletType): void {
  if (user.activeMines || user.activeTower || user.activeBlackjack) return;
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
function calcMinesMultiplier(minesCount: number, safeRevealed: number): number {
  if (safeRevealed <= 0) return 1;
  let prob = 1;
  for (let i = 0; i < safeRevealed; i++) {
    prob *= (25 - minesCount - i) / (25 - i);
  }
  const raw = 0.99 / prob;
  return Math.max(1.01, Math.floor(raw * 10000) / 10000);
}

export function startMines(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  minesCount: number,
  walletType: WalletType = 'main'
) {
  if (user.activeMines) throw new Error('Finish your active Mines round first.');
  const err = validateBetParams(user, currency, betAmount, walletType);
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
  recordTransaction(
    user.id,
    'bet',
    currency,
    -betAmount,
    `Mines stake (${minesCount} mines · ${walletLabel(walletType)})`,
    { walletType }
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

  saveNow();
  return user.activeMines;
}

export function revealMinesTile(user: UserRecord, tileIndex: number) {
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
      },
    });
    saveNow();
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
    return cashoutMines(user);
  }

  saveNow();
  return {
    status: 'active' as const,
    tileIndex,
    revealedTiles: session.revealedTiles,
    multiplier: session.multiplier,
    nextMultiplier: calcMinesMultiplier(session.minesCount, session.revealedTiles.length + 1),
  };
}

export function cashoutMines(user: UserRecord) {
  const session = user.activeMines;
  if (!session) throw new Error('No active Mines game.');
  if (session.revealedTiles.length < 1) {
    throw new Error('Reveal at least one safe tile before cashing out.');
  }

  const walletType = session.walletType || 'main';
  const payout = roundCrypto(session.currency, session.betAmount * session.multiplier);
  addWalletBalance(user, walletType, payout);
  recordTransaction(
    user.id,
    'payout',
    session.currency,
    payout,
    `Mines cashout (${session.revealedTiles.length} tiles @ ${session.multiplier.toFixed(2)}x · ${walletLabel(walletType)})`,
    { walletType }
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
    },
  });

  saveNow();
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
export function playDice(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  mode: 'over' | 'under',
  target: number,
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType);
  if (err) throw new Error(err);
  if (mode !== 'over' && mode !== 'under') throw new Error('Mode must be over or under.');
  if (!Number.isFinite(target) || target < 2 || target > 98) {
    throw new Error('Target must be between 2.00 and 98.00.');
  }

  const cleanTarget = Math.round(target * 100) / 100;
  const winChance = mode === 'under' ? cleanTarget : Math.round((99.99 - cleanTarget) * 100) / 100;
  const multiplier = Math.floor((99 / winChance) * 10000) / 10000;

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const rollInt = Math.floor(fairFloat(serverSeed, clientSeed, nonce, 0) * 10000);
  const roll = rollInt / 100;
  const won = mode === 'under' ? roll < cleanTarget : roll > cleanTarget;

  addWalletBalance(user, walletType, -betAmount);
  recordTransaction(
    user.id,
    'bet',
    currency,
    -betAmount,
    `Dice ${mode.toUpperCase()} ${cleanTarget.toFixed(2)} (${walletLabel(walletType)})`,
    { walletType }
  );

  const payout = won ? roundCrypto(currency, betAmount * multiplier) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    recordTransaction(
      user.id,
      'payout',
      currency,
      payout,
      `Dice win @ ${multiplier.toFixed(2)}x (rolled ${roll.toFixed(2)})`,
      { walletType }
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
    },
  });

  saveNow();
  return { roll, won, multiplier: won ? multiplier : 0, payout, winChance, bet };
}

// =======================
// 3. TOWER (8 floors, 4 cols)
// =======================
const TOWER_CONFIG: Record<TowerDifficulty, { bombs: number; safe: number }> = {
  easy: { bombs: 1, safe: 3 },
  medium: { bombs: 2, safe: 2 },
  hard: { bombs: 3, safe: 1 },
};

function calcTowerMultiplier(difficulty: TowerDifficulty, clearedCount: number): number {
  if (clearedCount <= 0) return 1;
  const { safe } = TOWER_CONFIG[difficulty];
  const stepRatio = 4 / safe;
  const raw = 0.99 * Math.pow(stepRatio, clearedCount);
  return Math.floor(raw * 10000) / 10000;
}

export function startTower(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  difficulty: TowerDifficulty,
  walletType: WalletType = 'main'
) {
  if (user.activeTower) throw new Error('Finish your active Tower climb first.');
  const err = validateBetParams(user, currency, betAmount, walletType);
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
  recordTransaction(
    user.id,
    'bet',
    currency,
    -betAmount,
    `Tower (${difficulty}) stake (${walletLabel(walletType)})`,
    { walletType }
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

  saveNow();
  return user.activeTower;
}

export function pickTowerColumn(user: UserRecord, colIndex: number) {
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
      },
    });

    saveNow();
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
    return cashoutTower(user);
  }

  saveNow();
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

export function cashoutTower(user: UserRecord) {
  const session = user.activeTower;
  if (!session) throw new Error('No active Tower climb.');
  if (session.clearedFloors.length < 1) {
    throw new Error('Clear at least one floor before cashing out.');
  }

  const walletType = session.walletType || 'main';
  const payout = roundCrypto(session.currency, session.betAmount * session.multiplier);
  addWalletBalance(user, walletType, payout);
  recordTransaction(
    user.id,
    'payout',
    session.currency,
    payout,
    `Tower cashout (Floor ${session.clearedFloors.length}/8 @ ${session.multiplier.toFixed(2)}x · ${walletLabel(walletType)})`,
    { walletType }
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
    },
  });

  saveNow();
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

export function startBlackjack(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  walletType: WalletType = 'main'
) {
  if (user.activeBlackjack) throw new Error('Finish your active Blackjack hand first.');
  const err = validateBetParams(user, currency, betAmount, walletType);
  if (err) throw new Error(err);

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;
  const deck = fairShuffle(createDeck(), serverSeed, clientSeed, nonce, 'blackjack');

  const playerHand = [deck[0], deck[2]];
  const dealerHand = [deck[1], deck[3]];

  addWalletBalance(user, walletType, -betAmount);
  recordTransaction(
    user.id,
    'bet',
    currency,
    -betAmount,
    `Blackjack stake (${walletLabel(walletType)})`,
    { walletType }
  );

  const playerNat = isNaturalBlackjack(playerHand);
  const dealerNat = isNaturalBlackjack(dealerHand);

  if (playerNat || dealerNat) {
    let multiplier = 0;
    let outcome: 'blackjack' | 'push' | 'dealer_blackjack' = 'dealer_blackjack';
    if (playerNat && dealerNat) {
      multiplier = 1;
      outcome = 'push';
    } else if (playerNat) {
      multiplier = 2.5;
      outcome = 'blackjack';
    }
    const payout = roundCrypto(currency, betAmount * multiplier);
    if (payout > 0) {
      addWalletBalance(user, walletType, payout);
      recordTransaction(
        user.id,
        'payout',
        currency,
        payout,
        `Blackjack ${outcome} (${multiplier}x)`,
        { walletType }
      );
    }
    const bet = finalizeBetRecord({
      user,
      game: 'blackjack',
      currency,
      walletType,
      betAmount,
      multiplier,
      effectiveOdd: outcome === 'push' ? 1 : outcome === 'blackjack' ? 2.5 : 2,
      payoutAmount: payout,
      won: outcome === 'blackjack',
      qualifiesForWager: outcome !== 'push',
      summary:
        outcome === 'blackjack'
          ? 'Natural Blackjack! (3:2)'
          : outcome === 'push'
          ? 'Push (Both Natural 21)'
          : 'Dealer Natural Blackjack',
      serverSeedHash,
      clientSeed,
      nonce,
      gameData: { playerHand, dealerHand, outcome },
    });
    saveNow();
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

  saveNow();
  return {
    status: 'active' as const,
    playerHand,
    dealerVisibleCard: dealerHand[0],
    playerTotal: handValue(playerHand).total,
    canDouble: getWalletBalance(user, walletType) >= betAmount,
  };
}

export function actionBlackjack(user: UserRecord, action: 'hit' | 'stand' | 'double') {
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
    recordTransaction(user.id, 'bet', session.currency, -session.betAmount, 'Blackjack double down', {
      walletType,
    });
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

    saveNow();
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
    let outcome: 'win' | 'lose' | 'push' = 'lose';
    let multiplier = 0;

    if (dVal > 21 || pVal > dVal) {
      outcome = 'win';
      multiplier = 2;
    } else if (pVal === dVal) {
      outcome = 'push';
      multiplier = 1;
    }

    const payout = roundCrypto(session.currency, session.betAmount * multiplier);
    if (payout > 0) {
      addWalletBalance(user, walletType, payout);
      recordTransaction(
        user.id,
        'payout',
        session.currency,
        payout,
        `Blackjack ${outcome} (${pVal} vs ${dVal})`,
        { walletType }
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
      effectiveOdd: outcome === 'push' ? 1 : 2,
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
      gameData: { playerHand, dealerHand, outcome },
    });

    saveNow();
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

  saveNow();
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

export function playBaccarat(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  side: 'player' | 'banker' | 'tie',
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType);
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

  let multiplier = 0;
  if (winner === side) {
    multiplier = side === 'player' ? 2 : side === 'banker' ? 1.95 : 9;
  } else if (winner === 'tie' && (side === 'player' || side === 'banker')) {
    multiplier = 1;
  }

  addWalletBalance(user, walletType, -betAmount);
  recordTransaction(
    user.id,
    'bet',
    currency,
    -betAmount,
    `Baccarat ${side.toUpperCase()} stake (${walletLabel(walletType)})`,
    { walletType }
  );

  const payout = roundCrypto(currency, betAmount * multiplier);
  if (payout > 0) {
    addWalletBalance(user, walletType, payout);
    recordTransaction(
      user.id,
      'payout',
      currency,
      payout,
      `Baccarat ${winner.toUpperCase()} (P:${pTotal} vs B:${bTotal})`,
      { walletType }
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
    effectiveOdd: side === 'tie' ? 9 : multiplier === 1 ? 1 : side === 'banker' ? 1.95 : 2,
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
    },
  });

  saveNow();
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
// 6. LIMBO (1.01x - 1,000,000x, 99% RTP)
// =======================
export function playLimbo(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  targetMultiplier: number,
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType);
  if (err) throw new Error(err);
  if (
    !Number.isFinite(targetMultiplier) ||
    targetMultiplier < 1.01 ||
    targetMultiplier > 1_000_000
  ) {
    throw new Error('Target multiplier must be between 1.01x and 1,000,000x.');
  }

  const cleanTarget = Math.round(targetMultiplier * 100) / 100;
  const winChance = Math.round((99 / cleanTarget) * 10000) / 10000;

  const nonce = user.fairness.nonce++;
  const { serverSeed, serverSeedHash, clientSeed } = user.fairness;

  const f = fairFloat(serverSeed, clientSeed, nonce, 0);
  const rawCrash = 0.99 / Math.max(1e-9, 1 - f);
  const crashMultiplier = Math.min(1_000_000, Math.max(1, Math.floor(rawCrash * 100) / 100));
  const won = crashMultiplier >= cleanTarget;

  addWalletBalance(user, walletType, -betAmount);
  recordTransaction(
    user.id,
    'bet',
    currency,
    -betAmount,
    `Limbo target ${cleanTarget.toFixed(2)}x (${walletLabel(walletType)})`,
    { walletType }
  );

  const payout = won ? roundCrypto(currency, betAmount * cleanTarget) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    recordTransaction(
      user.id,
      'payout',
      currency,
      payout,
      `Limbo win @ ${cleanTarget.toFixed(2)}x (result ${crashMultiplier.toFixed(2)}x)`,
      { walletType }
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
    },
  });

  saveNow();
  return {
    crashMultiplier,
    targetMultiplier: cleanTarget,
    winChance,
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

export function playKeno(
  user: UserRecord,
  currency: Currency,
  betAmount: number,
  picksInput: number[],
  risk: KenoRisk = 'medium',
  walletType: WalletType = 'main'
) {
  const err = validateBetParams(user, currency, betAmount, walletType);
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

  const table = KENO_PAYOUT_TABLES[risk][uniquePicks.length];
  const multiplier = table[hits.length] ?? 0;
  const firstPositiveMult = table.find((m) => m >= 1.2) ?? table.find((m) => m > 0) ?? 0;
  const won = multiplier > 0;

  addWalletBalance(user, walletType, -betAmount);
  recordTransaction(
    user.id,
    'bet',
    currency,
    -betAmount,
    `Keno (${risk}, ${uniquePicks.length} picks · ${walletLabel(walletType)})`,
    { walletType }
  );

  const payout = won ? roundCrypto(currency, betAmount * multiplier) : 0;
  if (won && payout > 0) {
    addWalletBalance(user, walletType, payout);
    recordTransaction(
      user.id,
      'payout',
      currency,
      payout,
      `Keno ${hits.length}/${uniquePicks.length} hits @ ${multiplier.toFixed(2)}x`,
      { walletType }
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
    },
  });

  saveNow();
  return {
    risk,
    picks: uniquePicks,
    drawn,
    hits,
    multiplier,
    payout,
    won,
    bet,
  };
}

// =======================
// PROVABLY FAIR SEED ROTATION
// =======================
export function rotateServerSeed(user: UserRecord) {
  if (user.activeMines || user.activeTower || user.activeBlackjack) {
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

  saveNow();
  return {
    revealedServerSeed: oldSeed,
    revealedServerSeedHash: oldHash,
    newServerSeedHash: user.fairness.serverSeedHash,
    clientSeed: user.fairness.clientSeed,
    nonce: user.fairness.nonce,
  };
}
