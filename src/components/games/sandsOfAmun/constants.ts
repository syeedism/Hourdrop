import type {
  JackpotPools,
  PaylineDefinition,
  SymbolDefinition,
  SymbolId,
  WheelSegment,
} from './types.ts';

export const SANDS_BET_OPTIONS: number[] = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100];

export const JACKPOT_BASE_MULTIPLIERS: JackpotPools = {
  MINI: 3,
  MINOR: 10,
  MAJOR: 50,
  GRAND: 200,
};

export const JACKPOT_CAP_MULTIPLIERS: JackpotPools = {
  MINI: 15,
  MINOR: 50,
  MAJOR: 250,
  GRAND: 1000,
};

export const SYMBOLS: Record<SymbolId, Omit<SymbolDefinition, 'imageUrl'>> = {
  WILD: {
    id: 'WILD',
    name: 'Pharaoh Mask',
    role: 'wild',
    shortTag: 'WILD 2×',
    payout3: 50,
    description:
      'Substitutes for all non-scatter symbols and doubles any winning payline. Expands into a full golden pillar during Free Spins.',
    weightNormal: 8,
    weightFreeSpin: 13,
    accentColor: '#F5C84C',
  },
  SCATTER: {
    id: 'SCATTER',
    name: 'Winged Scarab',
    role: 'scatter',
    shortTag: 'SCATTER',
    payout3: 5,
    description:
      'Pays anywhere on the 3×3 grid. Landing 3 awards 8 Free Spins with escalating multipliers. Every Scarab charges the Tomb Relic Meter.',
    weightNormal: 10,
    weightFreeSpin: 11,
    accentColor: '#1FB6AA',
  },
  JACKPOT: {
    id: 'JACKPOT',
    name: 'Golden Anubis',
    role: 'jackpot',
    shortTag: 'JACKPOT',
    payout3: 35,
    description:
      'Landing 2 or more expands Golden Obelisk pillars vertically across the reels to award Mini, Minor, or launch the Wheel of Ra for Major & Grand Jackpots.',
    weightNormal: 10,
    weightFreeSpin: 12,
    accentColor: '#E59D2C',
  },
  EYE: {
    id: 'EYE',
    name: 'Eye of Horus',
    role: 'high',
    payout3: 24,
    description: 'High-value royal amulet forged in solid gold and lapis lazuli.',
    weightNormal: 15,
    weightFreeSpin: 16,
    accentColor: '#D9A73B',
  },
  ANKH: {
    id: 'ANKH',
    name: 'Lotus Ankh',
    role: 'mid',
    payout3: 16,
    description: 'Sacred key of eternal life intertwined with golden Nile lotus blooms.',
    weightNormal: 18,
    weightFreeSpin: 18,
    accentColor: '#CFA24E',
  },
  PYRAMID: {
    id: 'PYRAMID',
    name: 'Giza Pyramid',
    role: 'base',
    payout3: 10,
    description: 'Monumental sandstone pyramid crowned with a gleaming electrum capstone.',
    weightNormal: 20,
    weightFreeSpin: 16,
    accentColor: '#C2944B',
  },
  CHALICE: {
    id: 'CHALICE',
    name: 'Royal Chalice',
    role: 'base',
    payout3: 7,
    description: 'Ceremonial temple goblet etched with ancient royal cartouches.',
    weightNormal: 22,
    weightFreeSpin: 14,
    accentColor: '#B5894B',
  },
};

export const SYMBOL_ORDER: SymbolId[] = [
  'WILD',
  'SCATTER',
  'JACKPOT',
  'EYE',
  'ANKH',
  'PYRAMID',
  'CHALICE',
];

export const PAYLINES: PaylineDefinition[] = [
  {
    id: 1,
    name: 'Middle Row',
    coords: [
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 2, row: 1 },
    ],
    color: '#F5D061',
  },
  {
    id: 2,
    name: 'Top Row',
    coords: [
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 2, row: 0 },
    ],
    color: '#E5A93C',
  },
  {
    id: 3,
    name: 'Bottom Row',
    coords: [
      { col: 0, row: 2 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
    ],
    color: '#D68A2E',
  },
  {
    id: 4,
    name: 'Sun Diagonal',
    coords: [
      { col: 0, row: 0 },
      { col: 1, row: 1 },
      { col: 2, row: 2 },
    ],
    color: '#25C4B6',
  },
  {
    id: 5,
    name: 'Nile Diagonal',
    coords: [
      { col: 0, row: 2 },
      { col: 1, row: 1 },
      { col: 2, row: 0 },
    ],
    color: '#F2B84B',
  },
];

export const WHEEL_OF_RA_SEGMENTS: WheelSegment[] = [
  {
    id: 0,
    label: 'GRAND',
    type: 'JACKPOT',
    tier: 'GRAND',
    color: '#3B2507',
    accent: '#FFD966',
  },
  {
    id: 1,
    label: '15× BET',
    type: 'MULTIPLIER',
    multiplier: 15,
    color: '#191512',
    accent: '#C9A45A',
  },
  {
    id: 2,
    label: 'MINOR',
    type: 'JACKPOT',
    tier: 'MINOR',
    color: '#14292B',
    accent: '#2AD0C2',
  },
  {
    id: 3,
    label: '25× BET',
    type: 'MULTIPLIER',
    multiplier: 25,
    color: '#211912',
    accent: '#E2B44F',
  },
  {
    id: 4,
    label: 'MINI',
    type: 'JACKPOT',
    tier: 'MINI',
    color: '#241B11',
    accent: '#D8A24A',
  },
  {
    id: 5,
    label: '40× BET',
    type: 'MULTIPLIER',
    multiplier: 40,
    color: '#191512',
    accent: '#F0C75E',
  },
  {
    id: 6,
    label: 'MAJOR',
    type: 'JACKPOT',
    tier: 'MAJOR',
    color: '#321D09',
    accent: '#F5B841',
  },
  {
    id: 7,
    label: '20× BET',
    type: 'MULTIPLIER',
    multiplier: 20,
    color: '#191512',
    accent: '#C9A45A',
  },
  {
    id: 8,
    label: 'MINOR',
    type: 'JACKPOT',
    tier: 'MINOR',
    color: '#14292B',
    accent: '#2AD0C2',
  },
  {
    id: 9,
    label: '30× BET',
    type: 'MULTIPLIER',
    multiplier: 30,
    color: '#211912',
    accent: '#E2B44F',
  },
  {
    id: 10,
    label: 'MINI',
    type: 'JACKPOT',
    tier: 'MINI',
    color: '#241B11',
    accent: '#D8A24A',
  },
  {
    id: 11,
    label: '50× BET',
    type: 'MULTIPLIER',
    multiplier: 50,
    color: '#2B1F0F',
    accent: '#FFD966',
  },
];

export const WHEEL_SEGMENT_WEIGHTS = [4, 14, 11, 12, 14, 10, 7, 14, 11, 11, 14, 8];

export const DEFAULT_GRID: SymbolId[][] = [
  ['EYE', 'WILD', 'ANKH'],
  ['SCATTER', 'JACKPOT', 'PYRAMID'],
  ['ANKH', 'WILD', 'CHALICE'],
];

export function pickWeightedSandsSymbol(roll01: number, isFreeSpin: boolean): SymbolId {
  let total = 0;
  for (const id of SYMBOL_ORDER) {
    total += isFreeSpin ? SYMBOLS[id].weightFreeSpin : SYMBOLS[id].weightNormal;
  }
  let roll = roll01 * total;
  for (const id of SYMBOL_ORDER) {
    roll -= isFreeSpin ? SYMBOLS[id].weightFreeSpin : SYMBOLS[id].weightNormal;
    if (roll <= 0) return id;
  }
  return 'CHALICE';
}
