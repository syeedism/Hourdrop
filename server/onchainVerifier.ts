import crypto from 'node:crypto';
import {
  notifyAdminWalletQueueChanged,
  notifyUserTransactionEvent,
  notifyUserWalletUpdated,
} from './rainEngine.ts';
import {
  insertAdminLogDb,
  upsertTransactionDb,
  upsertUserDb,
} from '../src/db/repository.ts';
import { sendDepositApprovedEmail } from './emailService.ts';
import { isDbLoaded, roundCrypto, saveNow, store } from './store.ts';
import type { TransactionRecord } from './types.ts';

const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

interface EvmTokenDef {
  address: string;
  decimals: number;
}

const EVM_CHAINS: Record<
  'ERC20' | 'BEP20',
  {
    chainId: number;
    rpcs: string[];
    tokens: Record<string, EvmTokenDef>;
    nativeSymbol: string;
    lookbackBlocks: number;
    chunkSize: number;
  }
> = {
  ERC20: {
    chainId: 1,
    rpcs: [
      'https://ethereum-rpc.publicnode.com',
      'https://eth.llamarpc.com',
      'https://1rpc.io/eth',
    ],
    tokens: {
      USDT: { address: '0xdac17f958d2ee523a2206206994597c13d831ec7', decimals: 6 },
      USDC: { address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', decimals: 6 },
    },
    nativeSymbol: 'ETH',
    lookbackBlocks: 2400,
    chunkSize: 800,
  },
  BEP20: {
    chainId: 56,
    rpcs: [
      'https://bsc-rpc.publicnode.com',
      'https://bsc-dataseed.binance.org',
      'https://1rpc.io/bsc',
    ],
    tokens: {
      USDT: { address: '0x55d398326f99059ff775485246999027b3197955', decimals: 18 },
      USDC: { address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 },
    },
    nativeSymbol: 'BNB',
    lookbackBlocks: 4800,
    chunkSize: 1200,
  },
};

const TRON_TOKENS: Record<string, { contract: string; decimals: number }> = {
  USDT: { contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', decimals: 6 },
  USDC: { contract: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8', decimals: 6 },
};

export interface OnchainTransferMatch {
  txHash: string;
  network: string;
  symbol: string;
  amount: number;
  timestampMs: number;
  blockNumber?: number;
  confirmations: number;
}

interface DepositExpectation {
  symbol: string;
  network: string;
  nativeAmount: number;
  recipientAddress: string;
}

const depositExpectationByTxId = new Map<string, DepositExpectation>();
const blockTimestampCache = new Map<string, number>();
const lastManualCheckByTxId = new Map<string, number>();
let scanInFlight: Promise<OnchainScanSummary> | null = null;
let watcherTimer: ReturnType<typeof setInterval> | null = null;

export function registerDepositExpectation(
  txId: string,
  meta: DepositExpectation
): void {
  depositExpectationByTxId.set(txId, {
    symbol: meta.symbol.toUpperCase(),
    network: meta.network.toUpperCase(),
    nativeAmount: meta.nativeAmount,
    recipientAddress: meta.recipientAddress.trim(),
  });
}

function parseExpectationFromTx(tx: TransactionRecord): DepositExpectation | null {
  const cached = depositExpectationByTxId.get(tx.id);
  if (cached) return cached;

  const recipientAddress = (tx.address || '').trim();
  if (!recipientAddress) return null;

  const netRaw = (tx.network || 'ERC20').trim().toUpperCase();
  let symbol = 'USDT';
  let network = netRaw;
  if (netRaw.includes('·')) {
    const [sym, net] = netRaw.split('·');
    symbol = (sym || 'USDT').trim();
    network = (net || 'ERC20').trim();
  } else if (netRaw === 'BTC' || netRaw === 'ETH' || netRaw === 'BNB' || netRaw === 'SOL') {
    symbol = netRaw;
    network = netRaw;
  }

  // Fallback parse native amount from tx.details if non-USDT
  let nativeAmount = Math.abs(tx.amount);
  const detailsMatch = tx.details.match(/:\s*([0-9]+(?:\.[0-9]+)?)\s+([A-Z0-9]{2,12})/i);
  if (detailsMatch) {
    const parsedNum = Number(detailsMatch[1]);
    const parsedSym = detailsMatch[2].toUpperCase();
    if (Number.isFinite(parsedNum) && parsedNum > 0) {
      nativeAmount = parsedNum;
      symbol = parsedSym;
    }
  } else {
    const cfg = store.depositCurrencies.find(
      (c) =>
        c.address.toLowerCase() === recipientAddress.toLowerCase() &&
        c.network.toUpperCase() === network
    );
    if (cfg && cfg.usdRate > 0) {
      symbol = cfg.symbol.toUpperCase();
      nativeAmount = Math.abs(tx.amount) / cfg.usdRate;
    }
  }

  return { symbol, network, nativeAmount, recipientAddress };
}

function normalizeEvmChain(network: string): 'ERC20' | 'BEP20' | null {
  const n = network.toUpperCase();
  if (n === 'ERC20' || n === 'ETH' || n === 'ETHEREUM') return 'ERC20';
  if (n === 'BEP20' || n === 'BSC' || n === 'BNB') return 'BEP20';
  return null;
}

function isAmountMatch(onchainAmt: number, expectedAmt: number): boolean {
  if (!Number.isFinite(onchainAmt) || !Number.isFinite(expectedAmt) || expectedAmt <= 0) {
    return false;
  }
  const tolerance = Math.max(0.005, expectedAmt * 0.005);
  return Math.abs(onchainAmt - expectedAmt) <= tolerance;
}

function padTopicAddress(addr: string): string {
  const clean = addr.toLowerCase().replace(/^0x/, '');
  return `0x${clean.padStart(64, '0')}`;
}

function parseBigIntHexToDecimal(hexData: string, decimals: number): number {
  try {
    const clean = hexData && hexData !== '0x' ? hexData : '0x0';
    const raw = BigInt(clean);
    if (decimals <= 0) return Number(raw);
    const divisor = BigInt(10) ** BigInt(decimals);
    const whole = raw / divisor;
    const rem = raw % divisor;
    const fracStr = rem.toString().padStart(decimals, '0').slice(0, 8);
    return Number(`${whole.toString()}.${fracStr}`);
  } catch {
    return 0;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 4500
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function callEvmRpc<T = unknown>(
  chain: 'ERC20' | 'BEP20',
  method: string,
  params: unknown[]
): Promise<T> {
  const cfg = EVM_CHAINS[chain];
  let lastError: Error | null = null;
  for (const rpcUrl of cfg.rpcs) {
    try {
      const json = (await fetchJsonWithTimeout(
        rpcUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        },
        4500
      )) as { result?: T; error?: { message?: string } };
      if (json.error) {
        throw new Error(json.error.message || `RPC error on ${method}`);
      }
      if (json.result !== undefined) {
        return json.result;
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError || new Error(`All ${chain} RPCs failed for ${method}`);
}

async function getEvmBlockTimestampMs(
  chain: 'ERC20' | 'BEP20',
  blockNumberHex: string
): Promise<number> {
  const key = `${chain}:${blockNumberHex.toLowerCase()}`;
  const cached = blockTimestampCache.get(key);
  if (cached) return cached;

  const block = (await callEvmRpc<{ timestamp?: string } | null>(chain, 'eth_getBlockByNumber', [
    blockNumberHex,
    false,
  ])) as { timestamp?: string } | null;
  const tsSec = block?.timestamp ? Number.parseInt(block.timestamp, 16) : 0;
  const tsMs = Number.isFinite(tsSec) && tsSec > 0 ? tsSec * 1000 : Date.now();
  if (blockTimestampCache.size > 400) {
    const firstKey = blockTimestampCache.keys().next().value;
    if (firstKey) blockTimestampCache.delete(firstKey);
  }
  blockTimestampCache.set(key, tsMs);
  return tsMs;
}

async function verifySpecificEvmTxHash(
  chain: 'ERC20' | 'BEP20',
  txHash: string,
  recipientAddress: string,
  symbol: string,
  expectedAmount: number
): Promise<OnchainTransferMatch | null> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return null;
  const cfg = EVM_CHAINS[chain];
  const lowerRecipient = recipientAddress.toLowerCase();
  if (!/^0x[0-9a-fA-F]{40}$/.test(lowerRecipient)) return null;

  try {
    const receipt = (await callEvmRpc<{
      status?: string;
      blockNumber?: string;
      logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    } | null>(chain, 'eth_getTransactionReceipt', [txHash])) as {
      status?: string;
      blockNumber?: string;
      logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
    } | null;

    if (!receipt || receipt.status !== '0x1' || !receipt.blockNumber) return null;

    const latestHex = await callEvmRpc<string>(chain, 'eth_blockNumber', []);
    const latestNum = Number.parseInt(latestHex, 16);
    const txBlockNum = Number.parseInt(receipt.blockNumber, 16);
    const confirmations = Math.max(0, latestNum - txBlockNum + 1);
    if (confirmations < 1) return null;

    const tokenDef = cfg.tokens[symbol.toUpperCase()];
    if (tokenDef) {
      const paddedTo = padTopicAddress(lowerRecipient);
      for (const log of receipt.logs || []) {
        if (
          (log.address || '').toLowerCase() === tokenDef.address &&
          Array.isArray(log.topics) &&
          log.topics[0]?.toLowerCase() === TRANSFER_TOPIC &&
          log.topics[2]?.toLowerCase() === paddedTo &&
          log.data
        ) {
          const transferred = parseBigIntHexToDecimal(log.data, tokenDef.decimals);
          if (isAmountMatch(transferred, expectedAmount)) {
            const tsMs = await getEvmBlockTimestampMs(chain, receipt.blockNumber);
            return {
              txHash: txHash.toLowerCase(),
              network: chain,
              symbol: symbol.toUpperCase(),
              amount: transferred,
              timestampMs: tsMs,
              blockNumber: txBlockNum,
              confirmations,
            };
          }
        }
      }
      return null;
    }

    if (symbol.toUpperCase() === cfg.nativeSymbol) {
      const rawTx = (await callEvmRpc<{ to?: string; value?: string } | null>(
        chain,
        'eth_getTransactionByHash',
        [txHash]
      )) as { to?: string; value?: string } | null;
      if (rawTx && (rawTx.to || '').toLowerCase() === lowerRecipient && rawTx.value) {
        const transferred = parseBigIntHexToDecimal(rawTx.value, 18);
        if (isAmountMatch(transferred, expectedAmount)) {
          const tsMs = await getEvmBlockTimestampMs(chain, receipt.blockNumber);
          return {
            txHash: txHash.toLowerCase(),
            network: chain,
            symbol: symbol.toUpperCase(),
            amount: transferred,
            timestampMs: tsMs,
            blockNumber: txBlockNum,
            confirmations,
          };
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchRecentEvmTokenTransfers(
  chain: 'ERC20' | 'BEP20',
  recipientAddress: string,
  symbol: string,
  earliestMs: number
): Promise<OnchainTransferMatch[]> {
  const cfg = EVM_CHAINS[chain];
  const tokenDef = cfg.tokens[symbol.toUpperCase()];
  const lowerRecipient = recipientAddress.toLowerCase();
  if (!tokenDef || !/^0x[0-9a-fA-F]{40}$/.test(lowerRecipient)) {
    return [];
  }

  const results: OnchainTransferMatch[] = [];
  const seenHashes = new Set<string>();

  // Optional fast Etherscan / BscScan API v2 check when API key env var is supplied
  const explorerKey =
    chain === 'ERC20'
      ? process.env.ETHERSCAN_API_KEY
      : process.env.BSCSCAN_API_KEY || process.env.ETHERSCAN_API_KEY;
  if (explorerKey) {
    try {
      const apiUrl = `https://api.etherscan.io/v2/api?chainid=${cfg.chainId}&module=account&action=tokentx&contractaddress=${tokenDef.address}&address=${lowerRecipient}&page=1&offset=30&sort=desc&apikey=${encodeURIComponent(explorerKey)}`;
      const json = (await fetchJsonWithTimeout(apiUrl, {}, 4500)) as {
        status?: string;
        result?: Array<{
          hash?: string;
          to?: string;
          value?: string;
          tokenDecimal?: string;
          timeStamp?: string;
          blockNumber?: string;
          confirmations?: string;
        }>;
      };
      if (json.status === '1' && Array.isArray(json.result)) {
        for (const item of json.result) {
          if ((item.to || '').toLowerCase() !== lowerRecipient || !item.hash) continue;
          const dec = Number(item.tokenDecimal) || tokenDef.decimals;
          const amt = parseBigIntHexToDecimal(`0x${BigInt(item.value || '0').toString(16)}`, dec);
          const tsMs = (Number(item.timeStamp) || 0) * 1000;
          const conf = Number(item.confirmations) || 1;
          const lowerHash = item.hash.toLowerCase();
          if (tsMs >= earliestMs && conf >= 1 && !seenHashes.has(lowerHash)) {
            seenHashes.add(lowerHash);
            results.push({
              txHash: lowerHash,
              network: chain,
              symbol: symbol.toUpperCase(),
              amount: amt,
              timestampMs: tsMs,
              blockNumber: Number(item.blockNumber) || undefined,
              confirmations: conf,
            });
          }
        }
        if (results.length > 0) return results;
      }
    } catch {
      // Fall through cleanly to public JSON-RPC
    }
  }

  // Free public JSON-RPC eth_getLogs fallback (works with zero API keys)
  try {
    const latestHex = await callEvmRpc<string>(chain, 'eth_blockNumber', []);
    const latestNum = Number.parseInt(latestHex, 16);
    if (!Number.isFinite(latestNum) || latestNum <= 0) return results;

    const paddedTo = padTopicAddress(lowerRecipient);
    const minBlock = Math.max(0, latestNum - cfg.lookbackBlocks);

    for (let toBlock = latestNum; toBlock > minBlock; toBlock -= cfg.chunkSize) {
      const fromBlock = Math.max(minBlock, toBlock - cfg.chunkSize + 1);
      const logs = (await callEvmRpc<
        Array<{
          transactionHash?: string;
          blockNumber?: string;
          data?: string;
        }>
      >(chain, 'eth_getLogs', [
        {
          address: tokenDef.address,
          fromBlock: `0x${fromBlock.toString(16)}`,
          toBlock: `0x${toBlock.toString(16)}`,
          topics: [TRANSFER_TOPIC, null, paddedTo],
        },
      ])) as Array<{ transactionHash?: string; blockNumber?: string; data?: string }>;

      if (Array.isArray(logs) && logs.length > 0) {
        for (const log of logs) {
          if (!log.transactionHash || !log.blockNumber || !log.data) continue;
          const lowerHash = log.transactionHash.toLowerCase();
          if (seenHashes.has(lowerHash)) continue;
          const amt = parseBigIntHexToDecimal(log.data, tokenDef.decimals);
          const blockNum = Number.parseInt(log.blockNumber, 16);
          const tsMs = await getEvmBlockTimestampMs(chain, log.blockNumber);
          if (tsMs < earliestMs) continue;
          seenHashes.add(lowerHash);
          results.push({
            txHash: lowerHash,
            network: chain,
            symbol: symbol.toUpperCase(),
            amount: amt,
            timestampMs: tsMs,
            blockNumber: blockNum,
            confirmations: Math.max(1, latestNum - blockNum + 1),
          });
        }
      }

      // Stop scanning older blocks once this chunk's starting block is already older than earliestMs
      const chunkStartTs = await getEvmBlockTimestampMs(chain, `0x${fromBlock.toString(16)}`);
      if (chunkStartTs < earliestMs) {
        break;
      }
    }
  } catch (err) {
    console.warn(`On-chain ${chain} scan warning:`, err instanceof Error ? err.message : err);
  }

  return results;
}

async function fetchRecentTronTrc20Transfers(
  recipientAddress: string,
  symbol: string,
  earliestMs: number
): Promise<OnchainTransferMatch[]> {
  const token = TRON_TOKENS[symbol.toUpperCase()];
  if (!token || !/^T[a-zA-Z0-9]{33}$/.test(recipientAddress)) return [];
  const results: OnchainTransferMatch[] = [];
  try {
    const url = `https://api.trongrid.io/v1/accounts/${encodeURIComponent(
      recipientAddress
    )}/transactions/trc20?only_to=true&limit=25&contract_address=${token.contract}`;
    const json = (await fetchJsonWithTimeout(url, {}, 4500)) as {
      data?: Array<{
        transaction_id?: string;
        to?: string;
        value?: string;
        block_timestamp?: number;
        token_info?: { decimals?: number };
      }>;
    };
    for (const row of json.data || []) {
      if (!row.transaction_id || row.to !== recipientAddress || !row.value) continue;
      const tsMs = Number(row.block_timestamp) || 0;
      if (tsMs < earliestMs) continue;
      const decimals = Number(row.token_info?.decimals) || token.decimals;
      const amt = parseBigIntHexToDecimal(`0x${BigInt(row.value).toString(16)}`, decimals);
      results.push({
        txHash: row.transaction_id.toLowerCase(),
        network: 'TRC20',
        symbol: symbol.toUpperCase(),
        amount: amt,
        timestampMs: tsMs,
        confirmations: 1,
      });
    }
  } catch (err) {
    console.warn('On-chain TRC20 scan warning:', err instanceof Error ? err.message : err);
  }
  return results;
}

async function fetchRecentBtcTransfers(
  recipientAddress: string,
  earliestMs: number
): Promise<OnchainTransferMatch[]> {
  if (!/^(1|3|bc1)[a-zA-Z0-9]{20,62}$/.test(recipientAddress)) return [];
  const results: OnchainTransferMatch[] = [];
  try {
    const url = `https://mempool.space/api/address/${encodeURIComponent(recipientAddress)}/txs`;
    const txs = (await fetchJsonWithTimeout(url, {}, 4500)) as Array<{
      txid?: string;
      status?: { confirmed?: boolean; block_height?: number; block_time?: number };
      vout?: Array<{ scriptpubkey_address?: string; value?: number }>;
    }>;
    if (!Array.isArray(txs)) return [];
    for (const tx of txs.slice(0, 25)) {
      if (!tx.txid || !tx.status?.confirmed) continue;
      const tsMs = (Number(tx.status.block_time) || 0) * 1000;
      if (tsMs < earliestMs) continue;
      const sats = (tx.vout || [])
        .filter((v) => v.scriptpubkey_address === recipientAddress)
        .reduce((sum, v) => sum + (Number(v.value) || 0), 0);
      if (sats <= 0) continue;
      results.push({
        txHash: tx.txid.toLowerCase(),
        network: 'BTC',
        symbol: 'BTC',
        amount: sats / 1e8,
        timestampMs: tsMs,
        blockNumber: tx.status.block_height,
        confirmations: 1,
      });
    }
  } catch (err) {
    console.warn('On-chain BTC scan warning:', err instanceof Error ? err.message : err);
  }
  return results;
}

function collectUsedOnchainHashes(): Set<string> {
  const used = new Set<string>();
  for (const tx of store.transactions) {
    if (tx.type === 'deposit' && tx.status === 'approved' && tx.txHash) {
      used.add(tx.txHash.trim().toLowerCase());
    }
  }
  return used;
}

export function approveDepositTransaction(
  tx: TransactionRecord,
  options: {
    reviewedBy: string;
    txHash?: string;
    adminNote?: string;
    isAutoOnchain?: boolean;
  }
): boolean {
  if (tx.type !== 'deposit' || (tx.status && tx.status !== 'pending')) {
    return false;
  }
  const target = store.users[tx.userId];
  if (!target) return false;

  const cleanTxHash = (options.txHash || tx.txHash || '').trim().slice(0, 120);
  if (cleanTxHash) {
    const usedHashes = collectUsedOnchainHashes();
    if (usedHashes.has(cleanTxHash.toLowerCase())) {
      return false;
    }
  }

  const absAmount = Math.abs(tx.amount);
  const creditUsdt = roundCrypto('USDT', absAmount);
  const netLabel = tx.network ? ` (${tx.network})` : '';
  const cleanNote = (options.adminNote || '').trim().slice(0, 140);

  target.balances.USDT = roundCrypto('USDT', (target.balances.USDT || 0) + creditUsdt);
  target.totalDepositedUsd += creditUsdt;
  target.hasDeposited = true;

  tx.usdValue = creditUsdt;
  tx.status = 'approved';
  tx.reviewedAt = Date.now();
  tx.reviewedBy = options.reviewedBy;
  if (cleanTxHash) tx.txHash = cleanTxHash;
  if (cleanNote) tx.adminNote = cleanNote;
  tx.details = options.isAutoOnchain
    ? `USDT${netLabel} deposit auto-verified on-chain: ${creditUsdt.toFixed(2)} USDT · No deposit wager required${cleanTxHash ? ` · TX ${cleanTxHash.slice(0, 14)}...` : ''}`
    : `USDT${netLabel} deposit approved: ${creditUsdt.toFixed(2)} USDT · No deposit wager required${cleanNote ? ` · ${cleanNote}` : ''}`;

  const adminLog = {
    id: `adm_${crypto.randomUUID().slice(0, 12)}`,
    adminEmail: options.reviewedBy,
    action: options.isAutoOnchain ? 'ONCHAIN_AUTO_APPROVE_DEPOSIT' : 'APPROVE_DEPOSIT',
    targetUserId: target.id,
    targetUsername: target.username,
    reason: `${absAmount} USDT${netLabel}${cleanNote ? ` — ${cleanNote}` : ''}`,
    createdAt: Date.now(),
  };
  store.adminLogs.unshift(adminLog);
  if (store.adminLogs.length > 200) store.adminLogs.length = 200;

  saveNow();
  if (isDbLoaded()) {
    void upsertUserDb(target).catch((err) => console.error('[DB] onchain user failed:', err));
    void upsertTransactionDb(tx).catch((err) => console.error('[DB] onchain tx failed:', err));
    void insertAdminLogDb(adminLog).catch((err) => console.error('[DB] onchain log failed:', err));
  }
  notifyUserWalletUpdated(target.id);
  notifyAdminWalletQueueChanged();
  notifyUserTransactionEvent(target.id, {
    id: `ntf_${crypto.randomUUID().slice(0, 10)}`,
    txId: tx.id,
    type: 'deposit',
    status: 'approved',
    amount: absAmount,
    network: tx.network,
    address: tx.address,
    txHash: tx.txHash,
    adminNote: tx.adminNote,
    message: options.isAutoOnchain
      ? `On-chain deposit confirmed & auto-approved! +${absAmount.toFixed(2)} USDT (${tx.network || 'USDT'}) credited to your Main Balance.`
      : `Deposit approved! +${absAmount.toFixed(2)} USDT (${tx.network || 'USDT'}) credited to your Main Balance.`,
    createdAt: Date.now(),
  });
  void sendDepositApprovedEmail(target, tx, Boolean(options.isAutoOnchain));

  return true;
}

export interface OnchainScanSummary {
  checkedPending: number;
  autoApproved: number;
  approvedTxIds: string[];
}

export async function verifySinglePendingDepositOnchain(
  tx: TransactionRecord
): Promise<{ approved: boolean; matchedTxHash?: string; reason?: string }> {
  if (tx.type !== 'deposit' || tx.status !== 'pending') {
    return { approved: false, reason: 'Transaction is no longer pending.' };
  }
  const lastCheck = lastManualCheckByTxId.get(tx.id) || 0;
  const now = Date.now();
  if (now - lastCheck < 4000) {
    return { approved: false, reason: 'Please wait a few seconds before re-checking on-chain.' };
  }
  lastManualCheckByTxId.set(tx.id, now);

  const exp = parseExpectationFromTx(tx);
  if (!exp) {
    return { approved: false, reason: 'Deposit address details missing.' };
  }

  const usedHashes = collectUsedOnchainHashes();
  const earliestMs = tx.createdAt - 15 * 60_000;
  const evmChain = normalizeEvmChain(exp.network);

  // 1. If user supplied a specific TX hash, verify it directly first
  if (evmChain && tx.txHash && /^0x[0-9a-fA-F]{64}$/.test(tx.txHash.trim())) {
    const cleanHash = tx.txHash.trim().toLowerCase();
    if (usedHashes.has(cleanHash)) {
      return { approved: false, reason: 'This transaction hash has already been credited.' };
    }
    const directMatch = await verifySpecificEvmTxHash(
      evmChain,
      cleanHash,
      exp.recipientAddress,
      exp.symbol,
      exp.nativeAmount
    );
    if (directMatch && directMatch.timestampMs >= earliestMs) {
      const ok = approveDepositTransaction(tx, {
        reviewedBy: 'onchain-auto-verifier',
        txHash: directMatch.txHash,
        adminNote: `Auto-verified on ${directMatch.network}${directMatch.blockNumber ? ` (Block #${directMatch.blockNumber})` : ''}`,
        isAutoOnchain: true,
      });
      if (ok) {
        return { approved: true, matchedTxHash: directMatch.txHash };
      }
    }
  }

  // 2. Scan recent incoming public transactions to the deposit address
  let candidates: OnchainTransferMatch[] = [];
  if (evmChain) {
    candidates = await fetchRecentEvmTokenTransfers(
      evmChain,
      exp.recipientAddress,
      exp.symbol,
      earliestMs
    );
  } else if (exp.network === 'TRC20') {
    candidates = await fetchRecentTronTrc20Transfers(
      exp.recipientAddress,
      exp.symbol,
      earliestMs
    );
  } else if (exp.network === 'BTC' || exp.symbol === 'BTC') {
    candidates = await fetchRecentBtcTransfers(exp.recipientAddress, earliestMs);
  }

  const match = candidates.find(
    (c) =>
      !usedHashes.has(c.txHash) &&
      c.timestampMs >= earliestMs &&
      isAmountMatch(c.amount, exp.nativeAmount)
  );
  if (!match) {
    return {
      approved: false,
      reason: `No confirmed ${exp.symbol} (${exp.network}) transfer of ${exp.nativeAmount} to ${exp.recipientAddress.slice(0, 10)}... found on-chain yet.`,
    };
  }

  const ok = approveDepositTransaction(tx, {
    reviewedBy: 'onchain-auto-verifier',
    txHash: match.txHash,
    adminNote: `Auto-verified on ${match.network}${match.blockNumber ? ` (Block #${match.blockNumber})` : ''}`,
    isAutoOnchain: true,
  });
  return ok
    ? { approved: true, matchedTxHash: match.txHash }
    : { approved: false, reason: 'Transaction hash already used or deposit no longer pending.' };
}

export async function scanAllPendingDepositsOnchain(): Promise<OnchainScanSummary> {
  if (scanInFlight) return await scanInFlight;

  const run = async (): Promise<OnchainScanSummary> => {
    const pendingDeposits = store.transactions
      .filter((t) => t.type === 'deposit' && t.status === 'pending')
      .sort((a, b) => a.createdAt - b.createdAt);

    if (pendingDeposits.length === 0) {
      return { checkedPending: 0, autoApproved: 0, approvedTxIds: [] };
    }

    const usedHashes = collectUsedOnchainHashes();
    const approvedTxIds: string[] = [];

    // Group pending deposits by (chain/network + recipientAddress + symbol) so we only query each address once per cycle
    const groupCache = new Map<string, OnchainTransferMatch[]>();

    for (const tx of pendingDeposits) {
      const exp = parseExpectationFromTx(tx);
      if (!exp) continue;
      const earliestMs = tx.createdAt - 15 * 60_000;
      const evmChain = normalizeEvmChain(exp.network);

      // Direct hash verification first if provided
      if (evmChain && tx.txHash && /^0x[0-9a-fA-F]{64}$/.test(tx.txHash.trim())) {
        const cleanHash = tx.txHash.trim().toLowerCase();
        if (!usedHashes.has(cleanHash)) {
          const direct = await verifySpecificEvmTxHash(
            evmChain,
            cleanHash,
            exp.recipientAddress,
            exp.symbol,
            exp.nativeAmount
          );
          if (direct && direct.timestampMs >= earliestMs) {
            const approved = approveDepositTransaction(tx, {
              reviewedBy: 'onchain-auto-verifier',
              txHash: direct.txHash,
              adminNote: `Auto-verified on ${direct.network}${direct.blockNumber ? ` (Block #${direct.blockNumber})` : ''}`,
              isAutoOnchain: true,
            });
            if (approved) {
              usedHashes.add(direct.txHash);
              approvedTxIds.push(tx.id);
              continue;
            }
          }
        }
      }

      const groupKey = `${evmChain || exp.network}:${exp.recipientAddress.toLowerCase()}:${exp.symbol}`;
      let transfers = groupCache.get(groupKey);
      if (!transfers) {
        if (evmChain) {
          transfers = await fetchRecentEvmTokenTransfers(
            evmChain,
            exp.recipientAddress,
            exp.symbol,
            earliestMs
          );
        } else if (exp.network === 'TRC20') {
          transfers = await fetchRecentTronTrc20Transfers(
            exp.recipientAddress,
            exp.symbol,
            earliestMs
          );
        } else if (exp.network === 'BTC' || exp.symbol === 'BTC') {
          transfers = await fetchRecentBtcTransfers(exp.recipientAddress, earliestMs);
        } else {
          transfers = [];
        }
        groupCache.set(groupKey, transfers);
      }

      const match = transfers.find(
        (c) =>
          !usedHashes.has(c.txHash) &&
          c.timestampMs >= earliestMs &&
          isAmountMatch(c.amount, exp.nativeAmount)
      );
      if (!match) continue;

      const approved = approveDepositTransaction(tx, {
        reviewedBy: 'onchain-auto-verifier',
        txHash: match.txHash,
        adminNote: `Auto-verified on ${match.network}${match.blockNumber ? ` (Block #${match.blockNumber})` : ''}`,
        isAutoOnchain: true,
      });
      if (approved) {
        usedHashes.add(match.txHash);
        approvedTxIds.push(tx.id);
      }
    }

    return {
      checkedPending: pendingDeposits.length,
      autoApproved: approvedTxIds.length,
      approvedTxIds,
    };
  };

  scanInFlight = run().finally(() => {
    scanInFlight = null;
  });
  return await scanInFlight;
}

export function startOnchainDepositWatcher(): void {
  if (watcherTimer) return;
  watcherTimer = setInterval(() => {
    if (!isDbLoaded()) return;
    const hasPending = store.transactions.some(
      (t) => t.type === 'deposit' && t.status === 'pending'
    );
    if (!hasPending) return;
    void scanAllPendingDepositsOnchain().catch((err) => {
      console.warn('On-chain deposit watcher error:', err instanceof Error ? err.message : err);
    });
  }, 20_000);
}
