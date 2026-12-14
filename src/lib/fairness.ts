import { pickWeightedSandsSymbol, SYMBOLS as SANDS_SYMBOLS } from '../components/games/sandsOfAmun/constants';
import type { SymbolId } from '../components/games/sandsOfAmun/types';
import type { GameType } from '../types';

function bufToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256HexClient(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bufToHex(digest);
}

async function hmacSha256Bytes(serverSeed: string, message: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(serverSeed),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return new Uint8Array(sig);
}

function readUInt32BE(bytes: Uint8Array, offset = 0): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    ((bytes[offset + 1] << 16) >>> 0) +
    ((bytes[offset + 2] << 8) >>> 0) +
    (bytes[offset + 3] >>> 0)
  );
}

async function fairShuffleClient<T>(
  items: T[],
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  domain = ''
): Promise<T[]> {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const msg = domain ? `${clientSeed}:${nonce}:${domain}:${i}` : `${clientSeed}:${nonce}:${i}`;
    const bytes = await hmacSha256Bytes(serverSeed, msg);
    const r = readUInt32BE(bytes, 0);
    const j = r % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export async function verifyBetInBrowser(params: {
  game: GameType;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  minesCount?: number;
  towerDifficulty?: 'easy' | 'medium' | 'hard';
  houseEdge?: number;
}) {
  const computedHash = await sha256HexClient(params.serverSeed);
  const hashMatches = computedHash.toLowerCase() === params.serverSeedHash.toLowerCase();

  let computedOutcome = '';

  if (params.game === 'dice') {
    const bytes = await hmacSha256Bytes(
      params.serverSeed,
      `${params.clientSeed}:${params.nonce}:0`
    );
    const floatVal = readUInt32BE(bytes, 0) / 0x100000000;
    const roll = Math.floor(floatVal * 10000) / 100;
    computedOutcome = `Dice Roll: ${roll.toFixed(2)}`;
  } else if (params.game === 'mines') {
    const count = params.minesCount ?? 3;
    const indices = Array.from({ length: 25 }, (_, i) => i);
    const shuffled = await fairShuffleClient(
      indices,
      params.serverSeed,
      params.clientSeed,
      params.nonce,
      'mines'
    );
    const mines = shuffled.slice(0, count).sort((a, b) => a - b);
    computedOutcome = `Mine tiles (0-indexed): [${mines.join(', ')}]`;
  } else if (params.game === 'tower') {
    const diff = params.towerDifficulty ?? 'medium';
    const bombs = diff === 'easy' ? 1 : diff === 'medium' ? 2 : 3;
    const floorRows: string[] = [];
    for (let f = 0; f < 8; f++) {
      const cols = await fairShuffleClient(
        [0, 1, 2, 3],
        params.serverSeed,
        params.clientSeed,
        params.nonce,
        `tower:${f}`
      );
      floorRows.push(`F${f + 1}:[${cols.slice(0, bombs).sort((a, b) => a - b).join(',')}]`);
    }
    computedOutcome = `Bomb columns: ${floorRows.join(' ')}`;
  } else if (params.game === 'blackjack' || params.game === 'baccarat') {
    const suits = ['S', 'H', 'D', 'C'];
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const deck: string[] = [];
    for (const s of suits) {
      for (const r of ranks) deck.push(`${r}${s}`);
    }
    const shuffled = await fairShuffleClient(
      deck,
      params.serverSeed,
      params.clientSeed,
      params.nonce,
      params.game
    );
    computedOutcome = `Top 8 cards: ${shuffled.slice(0, 8).join(', ')}`;
  } else if (params.game === 'limbo' || params.game === 'crash' || params.game === 'slide') {
    const bytes = await hmacSha256Bytes(
      params.serverSeed,
      `${params.clientSeed}:${params.nonce}:0`
    );
    const floatVal = readUInt32BE(bytes, 0) / 0x100000000;
    const edge = Math.min(25, Math.max(0.1, Number(params.houseEdge ?? 1) || 1));
    const rtp = (100 - edge) / 100;
    const rawCrash = rtp / Math.max(1e-9, 1 - floatVal);
    const crashMultiplier = Math.min(1_000_000, Math.max(1, Math.floor(rawCrash * 100) / 100));
    const label =
      params.game === 'crash'
        ? 'Crash Point'
        : params.game === 'slide'
          ? 'Slide Multiplier'
          : 'Limbo Multiplier';
    computedOutcome = `${label}: ${crashMultiplier.toFixed(2)}x (${edge.toFixed(2)}% edge)`;
  } else if (params.game === 'color_game') {
    const bytes = await hmacSha256Bytes(
      params.serverSeed,
      `${params.clientSeed}:${params.nonce}:0`
    );
    const floatVal = readUInt32BE(bytes, 0) / 0x100000000;
    const roll = Math.floor(floatVal * 100);
    const outcome = roll < 45 ? 'RED' : roll < 90 ? 'GREEN' : 'VIOLET';
    computedOutcome = `Color Roll: #${roll.toString().padStart(2, '0')} (${outcome})`;
  } else if (params.game === 'keno') {
    const pool = Array.from({ length: 40 }, (_, i) => i + 1);
    const shuffled = await fairShuffleClient(
      pool,
      params.serverSeed,
      params.clientSeed,
      params.nonce,
      'keno'
    );
    const drawn = shuffled.slice(0, 10).sort((a, b) => a - b);
    computedOutcome = `Drawn 10 numbers: [${drawn.join(', ')}]`;
  } else if (params.game === 'sands_of_amun') {
    const gridRows: string[] = ['', '', ''];
    const cols: SymbolId[][] = [];
    for (let col = 0; col < 3; col++) {
      const column: SymbolId[] = [];
      let hasScatterInCol = false;
      for (let row = 0; row < 3; row++) {
        const step = col * 3 + row;
        const bytes = await hmacSha256Bytes(
          params.serverSeed,
          `${params.clientSeed}:${params.nonce}:${step}`
        );
        const floatVal = readUInt32BE(bytes, 0) / 0x100000000;
        let sym = pickWeightedSandsSymbol(floatVal, false);
        if (sym === 'SCATTER' && hasScatterInCol) sym = 'EYE';
        if (sym === 'SCATTER') hasScatterInCol = true;
        column.push(sym);
      }
      cols.push(column);
    }
    for (let row = 0; row < 3; row++) {
      gridRows[row] = [0, 1, 2].map((c) => SANDS_SYMBOLS[cols[c][row]].name).join(' | ');
    }
    computedOutcome = `3×3 Grid (Normal spin): R1 [${gridRows[0]}] · R2 [${gridRows[1]}] · R3 [${gridRows[2]}]`;
  }

  return {
    hashMatches,
    computedHash,
    computedOutcome,
  };
}
