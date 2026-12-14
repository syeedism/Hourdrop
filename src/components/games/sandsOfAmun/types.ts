export type SymbolId =
  | 'WILD'
  | 'SCATTER'
  | 'JACKPOT'
  | 'EYE'
  | 'ANKH'
  | 'PYRAMID'
  | 'CHALICE';

export type JackpotTier = 'MINI' | 'MINOR' | 'MAJOR' | 'GRAND';

export type GamePhase =
  | 'IDLE'
  | 'SPINNING'
  | 'EXPANDING_JACKPOT'
  | 'BONUS_MINIGAME'
  | 'WHEEL_MINIGAME';

export interface SymbolDefinition {
  id: SymbolId;
  name: string;
  role: 'wild' | 'scatter' | 'jackpot' | 'high' | 'mid' | 'base';
  shortTag?: string;
  payout3: number;
  description: string;
  weightNormal: number;
  weightFreeSpin: number;
  accentColor: string;
  imageUrl?: string;
}

export interface GridCoord {
  col: number;
  row: number;
}

export interface PaylineDefinition {
  id: number;
  name: string;
  coords: [GridCoord, GridCoord, GridCoord];
  color: string;
}

export interface PaylineWin {
  lineId: number;
  lineName: string;
  symbol: SymbolId;
  coords: [GridCoord, GridCoord, GridCoord];
  payout: number;
  hasWild: boolean;
  multiplierApplied: number;
}

export interface JackpotPools {
  MINI: number;
  MINOR: number;
  MAJOR: number;
  GRAND: number;
}

export interface SpinResult {
  spinId: string;
  timestamp: number;
  rawGrid: SymbolId[][];
  grid: SymbolId[][];
  expandedColumns: { col: number; symbol: 'WILD' | 'JACKPOT' }[];
  bet: number;
  isFreeSpin: boolean;
  freeSpinMultiplier: number;
  lineWins: PaylineWin[];
  scatterCount: number;
  scatterPositions: GridCoord[];
  scatterPayout: number;
  jackpotSymbolCount: number;
  expandingJackpotTier: JackpotTier | null;
  expandingJackpotPayout: number;
  totalWin: number;
  triggeredFreeSpins: number;
  triggeredCanopicBonus: boolean;
  triggeredWheelOfRa: boolean;
  newBalance: number;
}

export type CanopicJarRewardType =
  | 'COINS'
  | 'MULTIPLIER'
  | 'FREE_SPINS'
  | 'SCARAB_KEY'
  | 'MUMMY_SEAL';

export interface CanopicJarItem {
  index: number;
  opened: boolean;
  rewardType: CanopicJarRewardType;
  value: number;
  label: string;
}

export interface CanopicBonusState {
  active: boolean;
  completed: boolean;
  jars: CanopicJarItem[];
  collectedCoins: number;
  multiplier: number;
  extraFreeSpins: number;
  hasScarabKey: boolean;
  picksRemaining: number;
  totalAwarded: number;
  baseBet: number;
}

export interface WheelSegment {
  id: number;
  label: string;
  type: 'JACKPOT' | 'MULTIPLIER';
  tier?: JackpotTier;
  multiplier?: number;
  color: string;
  accent: string;
}

export interface WheelOfRaState {
  active: boolean;
  spun: boolean;
  completed: boolean;
  segments: WheelSegment[];
  winningSegmentIndex: number | null;
  awardedAmount: number;
  awardedTier: JackpotTier | null;
  baseBet: number;
}

export interface SlotGameState {
  balance: number;
  bet: number;
  betOptions: number[];
  currency: string;
  grid: SymbolId[][];
  expandedColumns: { col: number; symbol: 'WILD' | 'JACKPOT' }[];
  phase: GamePhase;
  freeSpinsRemaining: number;
  freeSpinsTotal: number;
  freeSpinMultiplier: number;
  freeSpinsWinTotal: number;
  scarabMeter: number;
  scarabMeterMax: number;
  jackpots: JackpotPools;
  jackpotMultipliers: JackpotPools;
  lastSpin: SpinResult | null;
  canopicBonus: CanopicBonusState | null;
  wheelOfRa: WheelOfRaState | null;
  totalSpins: number;
  totalWagered: number;
  totalWon: number;
  biggestWin: number;
}
