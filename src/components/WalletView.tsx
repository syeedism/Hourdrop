import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CloudRain,
  Copy,
  Download,
  ExternalLink,
  Gift,
  Headphones,
  RefreshCw,
  Search,
  Ticket,
  Upload,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  ClientUser,
  DepositCurrencyConfig,
  SiteSettings,
  TransactionRecord,
  UsdtNetwork,
} from '../types';
import { CurrencyBadge, formatCryptoAmount, formatUsd, NetworkLabel } from './CryptoIcon';

const DEFAULT_FALLBACK_USDT_ADDRESS = '0x9b2ebB098CF9dD0Cf0C461Ed50145864D960550c';

interface WalletViewProps {
  user: ClientUser | null;
  siteSettings?: SiteSettings;
  depositCurrencies?: DepositCurrencyConfig[];
  refreshTick?: number;
  onUserUpdate: (u: ClientUser) => void;
  onDepositCurrenciesUpdated?: (currencies: DepositCurrencyConfig[]) => void;
  onRequireAuth: () => void;
}

export function WalletView({
  user,
  siteSettings,
  depositCurrencies = [],
  refreshTick = 0,
  onUserUpdate,
  onDepositCurrenciesUpdated,
  onRequireAuth,
}: WalletViewProps) {
  const [walletTab, setWalletTab] = useState<'deposit' | 'withdraw'>('deposit');
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Build enabled deposit currencies (always falling back to default USDT ERC20 & BEP20)
  const fallbackDefaults: DepositCurrencyConfig[] = [
    {
      id: 'depcur_usdt_erc20',
      symbol: 'USDT',
      name: 'Tether USD',
      network: 'ERC20',
      address: user?.depositAddresses?.ERC20 || DEFAULT_FALLBACK_USDT_ADDRESS,
      usdRate: 1,
      minDepositUsd: 1,
      enabled: true,
      isDefault: true,
      createdAt: 0,
      updatedAt: 0,
    },
    {
      id: 'depcur_usdt_bep20',
      symbol: 'USDT',
      name: 'Tether USD',
      network: 'BEP20',
      address: user?.depositAddresses?.BEP20 || DEFAULT_FALLBACK_USDT_ADDRESS,
      usdRate: 1,
      minDepositUsd: 1,
      enabled: true,
      isDefault: true,
      createdAt: 0,
      updatedAt: 0,
    },
  ];
  const rawCurrencies = depositCurrencies.length > 0 ? depositCurrencies : fallbackDefaults;
  const enabledDepositCurrencies = rawCurrencies.filter((c) => c.enabled);

  // Deposit state (Dynamic Admin-configured Currencies & Networks)
  const [selectedCurrencyId, setSelectedCurrencyId] = useState<string>(
    () => enabledDepositCurrencies[0]?.id || 'depcur_usdt_erc20'
  );
  const [depAmount, setDepAmount] = useState('100');
  const [depTxHash, setDepTxHash] = useState('');
  const [depQrUrl, setDepQrUrl] = useState<string>('');
  const [depLoading, setDepLoading] = useState(false);
  const [depMsg, setDepMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [checkingTxId, setCheckingTxId] = useState<string | null>(null);
  const [pendingCheckMsg, setPendingCheckMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  // Withdraw state (USDT ERC20 / BEP20)
  const [wdNetwork, setWdNetwork] = useState<UsdtNetwork>('ERC20');
  const [wdAmount, setWdAmount] = useState('');
  const [wdAddress, setWdAddress] = useState('');
  const [wdLoading, setWdLoading] = useState(false);
  const [wdMsg, setWdMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Rain & Bonus wallet transfer states
  const [rainLoading, setRainLoading] = useState(false);
  const [rainTransferInput, setRainTransferInput] = useState('');
  const [rainMsg, setRainMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bonusLoading, setBonusLoading] = useState(false);
  const [bonusTransferInput, setBonusTransferInput] = useState('');
  const [bonusMsg, setBonusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Cash code redemption state
  const [cashCodeInput, setCashCodeInput] = useState('');
  const [cashCodeLoading, setCashCodeLoading] = useState(false);
  const [cashCodeMsg, setCashCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Improved Transaction History filters
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'deposits' | 'withdrawals' | 'rain_bonus' | 'tips_games'>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [txSearch, setTxSearch] = useState('');
  const [showAllTx, setShowAllTx] = useState(false);
  const [copiedTxField, setCopiedTxField] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    apiRequest<{
      user: ClientUser;
      depositCurrencies?: DepositCurrencyConfig[];
      transactions: TransactionRecord[];
    }>('/api/wallet')
      .then((res) => {
        setTransactions(res.transactions);
        onUserUpdate(res.user);
        if (Array.isArray(res.depositCurrencies)) {
          onDepositCurrenciesUpdated?.(res.depositCurrencies);
        }
      })
      .catch(() => {});
  }, [user?.id, refreshTick]);

  const activeCurrency =
    enabledDepositCurrencies.find((c) => c.id === selectedCurrencyId) ||
    enabledDepositCurrencies[0] ||
    fallbackDefaults[0];

  useEffect(() => {
    if (
      enabledDepositCurrencies.length > 0 &&
      !enabledDepositCurrencies.some((c) => c.id === selectedCurrencyId)
    ) {
      setSelectedCurrencyId(enabledDepositCurrencies[0].id);
    }
  }, [enabledDepositCurrencies, selectedCurrencyId]);

  const activeDepositAddress = (() => {
    if (!activeCurrency) return '';
    if (
      activeCurrency.symbol.toUpperCase() === 'USDT' &&
      (activeCurrency.network === 'ERC20' || activeCurrency.network === 'BEP20')
    ) {
      const userAddr = user?.depositAddresses?.[activeCurrency.network];
      if (
        userAddr &&
        userAddr.length >= 10 &&
        userAddr.toLowerCase() !== DEFAULT_FALLBACK_USDT_ADDRESS.toLowerCase() &&
        userAddr.toLowerCase() !== '0xb4699ce31109b39dc5c90c1e14d85dbaaeeefe87'
      ) {
        return userAddr;
      }
    }
    return activeCurrency.address || DEFAULT_FALLBACK_USDT_ADDRESS;
  })();

  useEffect(() => {
    if (walletTab !== 'deposit' || !activeDepositAddress) {
      setDepQrUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(activeDepositAddress, {
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0B0E14', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setDepQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDepQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [walletTab, activeDepositAddress]);

  if (!user) {
    return (
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl p-10 text-center space-y-4">
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">3 Separate USDT Wallets</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Sign in to manage your Main Wallet (0x deposit wager), Rain Wallet, and Bonus Wallet independently on ERC20 and BEP20.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-bold text-sm cursor-pointer"
        >
          Sign In to Open Wallet
        </button>
      </div>
    );
  }

  const copyActiveAddress = () => {
    if (!activeDepositAddress || !activeCurrency) return;
    navigator.clipboard.writeText(activeDepositAddress);
    setCopiedKey(activeCurrency.id);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleSelectDepositCurrency = (cur: DepositCurrencyConfig) => {
    setSelectedCurrencyId(cur.id);
    setDepMsg(null);
    if (cur.symbol.toUpperCase() === 'USDT' && cur.usdRate === 1) {
      setDepAmount('100');
    } else if (cur.usdRate > 0) {
      const targetTokenAmt = 100 / cur.usdRate;
      setDepAmount(
        targetTokenAmt >= 1
          ? Number(targetTokenAmt.toFixed(2)).toString()
          : Number(targetTokenAmt.toFixed(6)).toString()
      );
    }
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCurrency) return;
    setDepMsg(null);
    setDepLoading(true);
    const numericAmt = Number(depAmount);
    const creditUsdtPreview = numericAmt * (activeCurrency.usdRate || 1);
    try {
      const res = await apiRequest<{
        pending?: boolean;
        autoApproved?: boolean;
        user: ClientUser;
        transaction?: TransactionRecord;
        transactions: TransactionRecord[];
      }>('/api/wallet/deposit', {
        method: 'POST',
        body: JSON.stringify({
          depositCurrencyId: activeCurrency.id,
          network: activeCurrency.network,
          tokenAmount: numericAmt,
          txHash: depTxHash.trim() || undefined,
        }),
      });
      onUserUpdate(res.user);
      setTransactions(res.transactions);
      setDepTxHash('');
      setDepMsg({
        ok: true,
        text: res.autoApproved
          ? `On-chain transfer verified & deposit auto-approved! +${creditUsdtPreview.toFixed(2)} USDT (${activeCurrency.network}) credited to your Main Wallet.`
          : `Deposit request (${numericAmt} ${activeCurrency.symbol} ≈ ${creditUsdtPreview.toFixed(2)} USDT via ${activeCurrency.network}) submitted. Scanning public blockchain every 20s for automatic approval.`,
      });
    } catch (err) {
      setDepMsg({ ok: false, text: err instanceof Error ? err.message : 'Deposit failed.' });
    } finally {
      setDepLoading(false);
    }
  };

  const handleCheckDepositOnchain = async (txId: string) => {
    setCheckingTxId(txId);
    try {
      const res = await apiRequest<{
        approved: boolean;
        alreadyApproved?: boolean;
        matchedTxHash?: string;
        reason?: string;
        user: ClientUser;
        transactions: TransactionRecord[];
      }>(`/api/wallet/deposits/${encodeURIComponent(txId)}/check-onchain`, {
        method: 'POST',
      });
      onUserUpdate(res.user);
      setTransactions(res.transactions);
      setPendingCheckMsg((prev) => ({
        ...prev,
        [txId]: {
          ok: res.approved,
          text: res.approved
            ? `Verified & approved!${res.matchedTxHash ? ` TX ${res.matchedTxHash.slice(0, 12)}...` : ''}`
            : res.reason || 'Not confirmed on-chain yet. Auto-scanning continues every 20s.',
        },
      }));
    } catch (err) {
      setPendingCheckMsg((prev) => ({
        ...prev,
        [txId]: {
          ok: false,
          text: err instanceof Error ? err.message : 'On-chain check failed.',
        },
      }));
    } finally {
      setCheckingTxId(null);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWdMsg(null);
    setWdLoading(true);
    try {
      const res = await apiRequest<{
        user: ClientUser;
        estimatedTime?: string;
        transactions: TransactionRecord[];
      }>('/api/wallet/withdraw', {
        method: 'POST',
        body: JSON.stringify({
          network: wdNetwork,
          amount: Number(wdAmount),
          address: wdAddress,
        }),
      });
      onUserUpdate(res.user);
      setTransactions(res.transactions);
      setWdAmount('');
      setWdMsg({
        ok: true,
        text: `USDT (${wdNetwork}) withdrawal request submitted for Admin approval (${res.estimatedTime || '5–20 mins'} · No KYC required).`,
      });
    } catch (err) {
      setWdMsg({ ok: false, text: err instanceof Error ? err.message : 'Withdrawal failed.' });
    } finally {
      setWdLoading(false);
    }
  };

  const handleTransferRain = async (customAmount?: number) => {
    setRainMsg(null);
    setRainLoading(true);
    try {
      const parsed =
        typeof customAmount === 'number'
          ? customAmount
          : rainTransferInput.trim()
          ? Number(rainTransferInput)
          : undefined;
      const res = await apiRequest<{
        user: ClientUser;
        transactions: TransactionRecord[];
      }>('/api/wallet/transfer-rain', {
        method: 'POST',
        body: parsed !== undefined ? JSON.stringify({ amount: parsed }) : undefined,
      });
      onUserUpdate(res.user);
      setTransactions(res.transactions);
      setRainTransferInput('');
      setRainMsg({
        ok: true,
        text: 'Unlocked Rain Wallet funds transferred to Main Wallet.',
      });
    } catch (err) {
      setRainMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to move Rain Wallet funds.',
      });
    } finally {
      setRainLoading(false);
    }
  };

  const handleTransferBonus = async (customAmount?: number) => {
    setBonusMsg(null);
    setBonusLoading(true);
    try {
      const parsed =
        typeof customAmount === 'number'
          ? customAmount
          : bonusTransferInput.trim()
          ? Number(bonusTransferInput)
          : undefined;
      const res = await apiRequest<{
        user: ClientUser;
        transactions: TransactionRecord[];
      }>('/api/wallet/transfer-bonus', {
        method: 'POST',
        body: parsed !== undefined ? JSON.stringify({ amount: parsed }) : undefined,
      });
      onUserUpdate(res.user);
      setTransactions(res.transactions);
      setBonusTransferInput('');
      setBonusMsg({
        ok: true,
        text: 'Unlocked Bonus Wallet funds transferred to Main Wallet.',
      });
    } catch (err) {
      setBonusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to move Bonus Wallet funds.',
      });
    } finally {
      setBonusLoading(false);
    }
  };

  const handleRedeemCashCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cashCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    setCashCodeMsg(null);
    setCashCodeLoading(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        claimed: {
          code: string;
          amountUsdt: number;
          wagerMultiplier: number;
          wagerRequiredUsd: number;
          walletType: 'main' | 'bonus';
        };
        user: ClientUser;
      }>('/api/cash-codes/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: cleaned }),
      });
      onUserUpdate(res.user);
      setCashCodeInput('');
      setCashCodeMsg({
        ok: true,
        text:
          res.claimed.walletType === 'main'
            ? `Redeemed ${res.claimed.code}: +${res.claimed.amountUsdt.toFixed(2)} USDT credited to Main Wallet (0x wager).`
            : `Redeemed ${res.claimed.code}: +${res.claimed.amountUsdt.toFixed(2)} USDT credited to Bonus Wallet (${res.claimed.wagerMultiplier}x = $${res.claimed.wagerRequiredUsd.toFixed(2)} wager @ >= 1.20x).`,
      });
      try {
        const walletRes = await apiRequest<{
          user: ClientUser;
          transactions: TransactionRecord[];
        }>('/api/wallet');
        setTransactions(walletRes.transactions);
        onUserUpdate(walletRes.user);
      } catch {
        // Wallet already updated from redeem response
      }
    } catch (err) {
      setCashCodeMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to redeem cash code.',
      });
    } finally {
      setCashCodeLoading(false);
    }
  };

  const mainUsdt = user.balances.USDT || 0;
  const rainUsdt = user.rainBalanceUsdt || 0;
  const bonusUsdt = user.bonusBalanceUsdt || 0;
  const rainWagerLeft = Math.max(0, user.rainWagerRemainingUsd || 0);
  const rainTarget = Math.max(user.rainWagerTargetUsd || 0, rainWagerLeft);
  const rainDone = Math.max(0, rainTarget - rainWagerLeft);
  const rainPct =
    rainTarget > 0 ? Math.min(100, (rainDone / rainTarget) * 100) : rainUsdt > 0.0001 ? 100 : 0;

  const bonusWagerLeft = Math.max(0, user.bonusWagerRemainingUsd || 0);
  const bonusTarget = Math.max(user.bonusWagerTargetUsd || 0, bonusWagerLeft);
  const bonusDone = Math.max(0, bonusTarget - bonusWagerLeft);
  const bonusPct =
    bonusTarget > 0 ? Math.min(100, (bonusDone / bonusTarget) * 100) : bonusUsdt > 0.0001 ? 100 : 0;

  const canTransferRain = rainUsdt > 0.0001 && rainWagerLeft <= 0.005;
  const canTransferBonus = bonusUsdt > 0.0001 && bonusWagerLeft <= 0.005;

  return (
    <div className="space-y-6 animate-fade-up">
      {/* 3 Separate Currency Wallets: Main Wallet (Yellow), Rain Wallet (Blue), Bonus Wallet (Red) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. Main Wallet Card */}
        <div className="bg-white dark:bg-[#18171A] border border-yellow-500/45 dark:border-yellow-400/40 rounded-xl p-5 flex flex-col justify-between gap-4 valence-card-hover">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-yellow-700 dark:text-yellow-400">
                <Wallet className="w-4 h-4 text-yellow-600 dark:text-yellow-400" />
                <span>Main Wallet (USDT)</span>
              </div>
              <div className="text-2xl sm:text-3xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-2 flex items-center gap-2">
                <CurrencyBadge currency="USDT" size="md" />
                <span>{formatCryptoAmount(mainUsdt)} USDT</span>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                ≈ {formatUsd(mainUsdt)} USD · ERC20 / BEP20
              </div>
            </div>
            <span className="text-[11px] font-mono font-semibold text-yellow-600 dark:text-yellow-400">
              0x WAGER
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">Deposit Playthrough</span>
              <span className="font-mono text-yellow-600 dark:text-yellow-400 font-semibold">None (0x)</span>
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              This is more wallet than casino — deposited funds have zero wagering and can be withdrawn anytime.
            </div>
          </div>
        </div>

        {/* 2. Rain Wallet Card */}
        <div className="bg-white dark:bg-[#18171A] border border-blue-500/45 dark:border-blue-500/40 rounded-xl p-5 flex flex-col justify-between gap-4 valence-card-hover">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                <CloudRain className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Rain Wallet (USDT)</span>
              </div>
              <div className="text-2xl sm:text-3xl font-mono tabular-nums font-bold text-blue-700 dark:text-blue-300 mt-2">
                {formatCryptoAmount(rainUsdt)} USDT
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                Hourly Rainbot &amp; Bot Rain Drops
              </div>
            </div>
            <span className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">
              RAIN
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-slate-400">Wager Requirement (≥1.20x)</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  rainWagerLeft > 0.005 ? 'text-blue-700 dark:text-blue-300' : 'text-yellow-600 dark:text-yellow-400'
                }`}
              >
                {rainWagerLeft > 0.005 ? `${formatUsd(rainWagerLeft)} left` : 'Completed (Unlocked)'}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  {formatUsd(rainDone)} / {formatUsd(rainTarget)} wagered
                </span>
                <span className={rainPct >= 100 ? 'text-yellow-600 dark:text-yellow-400 font-semibold' : 'text-blue-700 dark:text-blue-300'}>
                  {rainPct.toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    rainPct >= 100 ? 'bg-yellow-400' : 'bg-blue-600 dark:bg-blue-500'
                  }`}
                  style={{ width: `${rainPct}%` }}
                />
              </div>
            </div>

            {rainMsg && (
              <div
                className={`text-[11px] font-mono ${
                  rainMsg.ok ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'
                }`}
              >
                {rainMsg.text}
              </div>
            )}

            {canTransferRain ? (
              <div className="space-y-2 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    max={rainUsdt}
                    value={rainTransferInput}
                    onChange={(e) => setRainTransferInput(e.target.value)}
                    placeholder={`Amount (Max ${formatCryptoAmount(rainUsdt)})`}
                    className="flex-1 min-w-0 bg-white dark:bg-[#18171A] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setRainTransferInput(formatCryptoAmount(rainUsdt * 0.5))}
                    className="px-2 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#18171A] dark:hover:bg-white/10 border border-slate-300 dark:border-white/[0.1] text-[10px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer shrink-0"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    onClick={() => setRainTransferInput(formatCryptoAmount(rainUsdt))}
                    className="px-2 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#18171A] dark:hover:bg-white/10 border border-slate-300 dark:border-white/[0.1] text-[10px] font-mono text-blue-700 dark:text-blue-300 cursor-pointer shrink-0"
                  >
                    Max
                  </button>
                </div>
                <button
                  type="button"
                  disabled={rainLoading}
                  onClick={() => void handleTransferRain()}
                  className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {rainLoading
                      ? 'Transferring...'
                      : rainTransferInput.trim()
                      ? `Transfer ${rainTransferInput.trim()} USDT to Main`
                      : `Transfer All (${formatCryptoAmount(rainUsdt)} USDT) to Main`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-1.5 pt-0.5">
                <button
                  type="button"
                  disabled
                  className="w-full py-2 px-3 rounded-lg bg-slate-100 dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] text-slate-500 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                >
                  <span>
                    {rainUsdt > 0.0001
                      ? `Transfer Locked · ${formatUsd(rainWagerLeft)} Wager Left`
                      : 'Transfer to Main Wallet'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                </button>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {rainUsdt > 0.0001
                    ? 'Select "Rain" inside any game to finish wagering, then transfer to Main Wallet.'
                    : 'Hourly Rainbot & chat rains credit here without locking your Main Wallet.'}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 3. Bonus Wallet Card */}
        <div className="bg-white dark:bg-[#18171A] border border-red-500/45 dark:border-red-500/40 rounded-xl p-5 flex flex-col justify-between gap-4 valence-card-hover">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-red-700 dark:text-red-400">
                <Gift className="w-4 h-4 text-red-600 dark:text-red-400" />
                <span>Bonus Wallet (USDT)</span>
              </div>
              <div className="text-2xl sm:text-3xl font-mono tabular-nums font-bold text-red-700 dark:text-red-400 mt-2">
                {formatCryptoAmount(bonusUsdt)} USDT
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                Promotional Credits · Transferable to Main
              </div>
            </div>
            <span className="text-[11px] font-mono font-semibold text-red-600 dark:text-red-400">
              BONUS
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-slate-400">Wager Requirement (≥1.20x)</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  bonusWagerLeft > 0.005 ? 'text-red-600 dark:text-red-400' : 'text-yellow-600 dark:text-yellow-400'
                }`}
              >
                {bonusWagerLeft > 0.005 ? `${formatUsd(bonusWagerLeft)} left` : 'Completed (Unlocked)'}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  {formatUsd(bonusDone)} / {formatUsd(bonusTarget)} wagered
                </span>
                <span className={bonusPct >= 100 ? 'text-yellow-600 dark:text-yellow-400 font-semibold' : 'text-red-700 dark:text-red-400'}>
                  {bonusPct.toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    bonusPct >= 100 ? 'bg-yellow-400' : 'bg-red-600 dark:bg-red-500'
                  }`}
                  style={{ width: `${bonusPct}%` }}
                />
              </div>
            </div>

            {bonusMsg && (
              <div
                className={`text-[11px] font-mono ${
                  bonusMsg.ok ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'
                }`}
              >
                {bonusMsg.text}
              </div>
            )}

            {canTransferBonus ? (
              <div className="space-y-2 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    max={bonusUsdt}
                    value={bonusTransferInput}
                    onChange={(e) => setBonusTransferInput(e.target.value)}
                    placeholder={`Amount (Max ${formatCryptoAmount(bonusUsdt)})`}
                    className="flex-1 min-w-0 bg-white dark:bg-[#18171A] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                  />
                  <button
                    type="button"
                    onClick={() => setBonusTransferInput(formatCryptoAmount(bonusUsdt * 0.5))}
                    className="px-2 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#18171A] dark:hover:bg-white/10 border border-slate-300 dark:border-white/[0.1] text-[10px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer shrink-0"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    onClick={() => setBonusTransferInput(formatCryptoAmount(bonusUsdt))}
                    className="px-2 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#18171A] dark:hover:bg-white/10 border border-slate-300 dark:border-white/[0.1] text-[10px] font-mono text-red-700 dark:text-red-300 cursor-pointer shrink-0"
                  >
                    Max
                  </button>
                </div>
                <button
                  type="button"
                  disabled={bonusLoading}
                  onClick={() => void handleTransferBonus()}
                  className="w-full py-2 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {bonusLoading
                      ? 'Transferring...'
                      : bonusTransferInput.trim()
                      ? `Transfer ${bonusTransferInput.trim()} USDT to Main`
                      : `Transfer All (${formatCryptoAmount(bonusUsdt)} USDT) to Main`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-1.5 pt-0.5">
                <button
                  type="button"
                  disabled
                  className="w-full py-2 px-3 rounded-lg bg-slate-100 dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] text-slate-500 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                >
                  <span>
                    {bonusUsdt > 0.0001
                      ? `Transfer Locked · ${formatUsd(bonusWagerLeft)} Wager Left`
                      : 'Transfer to Main Wallet'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                </button>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {bonusUsdt > 0.0001
                    ? 'Select "Bonus" inside any game to finish wagering, then transfer to Main Wallet.'
                    : 'Admin-issued promotional bonuses credit here separately from your Main Wallet.'}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Redeem Admin Cash Code */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl p-4 sm:p-5">
        {siteSettings?.cashCodesEnabled === false ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
              <Ticket className="w-4 h-4 text-amber-500" />
              <span>Cash Code Redemption Paused</span>
            </div>
            <span>Admin has temporarily paused Cash Code redemptions.</span>
          </div>
        ) : (
          <form
            onSubmit={handleRedeemCashCode}
            className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Ticket className="w-4 h-4 text-yellow-500 dark:text-yellow-400" />
                <span>Redeem Cash Code</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Enter an Admin cash code shared in chat or promos. No-wager codes credit your Main Wallet (0x); wager-required codes credit your Bonus Wallet.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 lg:min-w-[380px]">
              <input
                type="text"
                maxLength={32}
                value={cashCodeInput}
                onChange={(e) => setCashCodeInput(e.target.value.toUpperCase())}
                placeholder="ENTER CASH CODE (E.G. VAL-DROP)"
                className="flex-1 bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-3.5 py-2.5 text-xs font-mono uppercase tracking-wider text-slate-900 dark:text-white focus:outline-none focus:border-yellow-400"
              />
              <button
                type="submit"
                disabled={cashCodeLoading || !cashCodeInput.trim()}
                className="px-4 py-2.5 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-bold text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {cashCodeLoading ? 'Redeeming...' : 'Redeem Code'}
              </button>
            </div>
          </form>
        )}
        {cashCodeMsg && (
          <div
            className={`mt-3 text-xs font-mono ${
              cashCodeMsg.ok ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {cashCodeMsg.text}
          </div>
        )}
      </div>

      {/* Cashier Live Support */}
      <div className="bg-gradient-to-r from-amber-50 via-orange-50/70 to-red-50/60 dark:from-[#1B1715] dark:via-[#1E1917] dark:to-[#221918] border border-amber-300/60 dark:border-amber-500/25 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Headphones className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Need Help with a Deposit or Withdrawal?
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Reach our cashier &amp; account support team directly on Telegram for fast assistance.
            </p>
          </div>
        </div>
        <a
          href={
            siteSettings?.telegramUrl?.startsWith('https://')
              ? siteSettings.telegramUrl
              : 'https://t.me/Hourdrop'
          }
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold text-xs shadow-sm transition-colors whitespace-nowrap shrink-0"
        >
          <Headphones className="w-3.5 h-3.5" />
          <span>Live Support</span>
          <ExternalLink className="w-3.5 h-3.5 opacity-90" />
        </a>
      </div>

      {/* Deposit & Withdraw Operations */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl p-5 space-y-5">
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-[#111113] p-1 rounded-lg border border-slate-200 dark:border-amber-500/[0.14]">
            <button
              type="button"
              onClick={() => setWalletTab('deposit')}
              className={`flex-1 py-2.5 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                walletTab === 'deposit'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              Deposit Crypto
            </button>
            <button
              type="button"
              onClick={() => setWalletTab('withdraw')}
              className={`flex-1 py-2.5 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                walletTab === 'withdraw'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Withdraw USDT
            </button>
          </div>

          {walletTab === 'deposit' && (
            siteSettings?.depositsEnabled === false || enabledDepositCurrencies.length === 0 ? (
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-6 text-center text-xs text-slate-600 dark:text-slate-400">
                Deposits are temporarily paused by Admin. Please check back shortly.
              </div>
            ) : (
              <form onSubmit={handleDeposit} className="space-y-4">
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1.5">
                    Select Currency &amp; Network ({enabledDepositCurrencies.length} available)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {enabledDepositCurrencies.map((cur) => {
                      const isSelected = cur.id === activeCurrency.id;
                      return (
                        <button
                          key={cur.id}
                          type="button"
                          onClick={() => handleSelectDepositCurrency(cur)}
                          className={`py-2.5 px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                              : 'bg-slate-50 dark:bg-[#111113] border-slate-200 dark:border-amber-500/[0.14] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                          }`}
                        >
                          <CurrencyBadge symbol={cur.symbol} size="sm" />
                          <span className="truncate">
                            {cur.symbol} · {cur.network}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                    {depQrUrl && (
                      <div className="shrink-0 self-center sm:self-start bg-white p-1.5 rounded-lg border border-slate-200 dark:border-white/10 shadow-sm">
                        <img
                          src={depQrUrl}
                          alt={`${activeCurrency.symbol} ${activeCurrency.network} deposit QR code`}
                          className="w-28 h-28 block"
                        />
                      </div>
                    )}
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                        <span>
                          {activeCurrency.symbol} (<NetworkLabel network={activeCurrency.network} />) Deposit Address
                        </span>
                        <button
                          type="button"
                          onClick={copyActiveAddress}
                          className="inline-flex items-center gap-1 text-yellow-600 dark:text-yellow-400 hover:underline cursor-pointer shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedKey === activeCurrency.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <div className="text-xs font-mono text-slate-800 dark:text-slate-200 break-all bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-md px-2.5 py-2">
                        {activeDepositAddress || 'Generating address...'}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                        Scan QR or copy the {activeCurrency.network} address above to send{' '}
                        <span className="text-slate-900 dark:text-slate-200 font-medium">{activeCurrency.symbol}</span>
                        {activeCurrency.usdRate !== 1 && (
                          <span className="font-mono text-yellow-600 dark:text-yellow-400">
                            {' '}
                            (1 {activeCurrency.symbol} = ${activeCurrency.usdRate.toLocaleString('en-US')} USDT)
                          </span>
                        )}
                        . Credits directly to your Main USDT Wallet.
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mb-1.5">
                    <span>Deposit Amount ({activeCurrency.symbol})</span>
                    <span className="font-mono text-yellow-600 dark:text-yellow-400">
                      ≈ {formatUsd((Number(depAmount) || 0) * (activeCurrency.usdRate || 1))} USDT
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 mb-2">
                    {[50, 100, 500, 1000].map((usdPreset) => {
                      const rate = activeCurrency.usdRate > 0 ? activeCurrency.usdRate : 1;
                      const tokenPreset =
                        rate === 1
                          ? usdPreset
                          : Number((usdPreset / rate).toFixed(rate >= 100 ? 6 : 3));
                      const isPresetMatch =
                        Math.abs((Number(depAmount) || 0) * rate - usdPreset) < 0.02;
                      return (
                        <button
                          key={usdPreset}
                          type="button"
                          onClick={() => setDepAmount(String(tokenPreset))}
                          className={`py-1.5 rounded-lg border text-xs font-mono cursor-pointer ${
                            isPresetMatch
                              ? 'bg-yellow-400/15 border-yellow-400/60 text-yellow-700 dark:text-yellow-300'
                              : 'bg-slate-50 dark:bg-[#111113] border-slate-200 dark:border-amber-500/[0.14] text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          ${usdPreset}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="number"
                    min="0.000001"
                    step="any"
                    required
                    value={depAmount}
                    onChange={(e) => setDepAmount(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                  <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-slate-500">
                    <span>Min: ${Math.max(0.1, activeCurrency.minDepositUsd || 1).toFixed(2)} USD</span>
                    <span>Settles as USDT in Main Wallet</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    Transaction Hash / Reference (Optional)
                  </label>
                  <input
                    type="text"
                    value={depTxHash}
                    onChange={(e) => setDepTxHash(e.target.value)}
                    placeholder={`Paste ${activeCurrency.network} TX hash after sending ${activeCurrency.symbol}`}
                    className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Deposits automatically scan your public <span className="text-blue-600 dark:text-blue-400 font-semibold">on-chain transactions</span> and auto-approve as soon as the matching amount confirms (or Admin can approve manually). Approved deposits carry <span className="font-mono text-yellow-600 dark:text-yellow-400 font-semibold">no wager requirement</span> to withdraw.
                </div>

                {depMsg && (
                  <div
                    className={`text-xs px-3 py-2 rounded-lg border ${
                      depMsg.ok
                        ? 'bg-blue-500/10 border-blue-500/40 text-blue-700 dark:text-blue-300'
                        : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {depMsg.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={depLoading}
                  className="w-full py-2.5 px-4 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-bold text-sm cursor-pointer disabled:opacity-50"
                >
                  Submit {activeCurrency.symbol} ({activeCurrency.network}) Deposit Request
                </button>
              </form>
            )
          )}

          {walletTab === 'withdraw' && (
            siteSettings?.withdrawalsEnabled === false ? (
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-6 text-center text-xs text-slate-600 dark:text-slate-400">
                Withdrawals are temporarily paused by Admin. Please check back shortly.
              </div>
            ) : (
            <form onSubmit={handleWithdraw} className="space-y-4">
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between text-blue-600 dark:text-blue-400 font-medium">
                  <span>Admin Approval Required · 5–20 mins</span>
                  <span>
                    {siteSettings?.requireKycForWithdrawal
                      ? user.kyc?.status === 'verified'
                        ? 'KYC Verified'
                        : 'KYC Required to Withdraw'
                      : 'No KYC · No Extra Verification'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-200 dark:border-amber-500/[0.14] text-[11px]">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Withdrawal Limits</span>
                    <span className="font-mono text-yellow-600 dark:text-yellow-400 font-semibold">
                      ${(siteSettings?.minWithdrawalUsd ?? 10).toFixed(2)} – $
                      {(siteSettings?.maxWithdrawalUsd ?? 50000).toLocaleString('en-US')} USDT
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-500 dark:text-slate-400 block">Withdrawal Source</span>
                    <span className="font-mono text-slate-900 dark:text-white font-semibold">Main Wallet USDT</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-blue-600 dark:text-blue-400 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Main Wallet USDT carries 0x deposit wager and can be withdrawn anytime.</span>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1.5">Withdrawal Chain</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['ERC20', 'BEP20'] as UsdtNetwork[]).map((net) => (
                    <button
                      key={net}
                      type="button"
                      onClick={() => setWdNetwork(net)}
                      className={`py-2.5 px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-2 cursor-pointer ${
                        wdNetwork === net
                          ? 'bg-red-600/15 border-red-500 text-red-700 dark:text-red-300'
                          : 'bg-slate-50 dark:bg-[#111113] border-slate-200 dark:border-amber-500/[0.14] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                      }`}
                    >
                      <CurrencyBadge currency="USDT" size="sm" />
                      <span>USDT · {net}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Destination {wdNetwork} Address
                </label>
                <input
                  type="text"
                  required
                  value={wdAddress}
                  onChange={(e) => setWdAddress(e.target.value)}
                  placeholder="0x..."
                  className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                  <span>Amount (Main USDT)</span>
                  <button
                    type="button"
                    onClick={() => setWdAmount(formatCryptoAmount(mainUsdt))}
                    className="font-mono text-yellow-600 dark:text-yellow-400 hover:underline cursor-pointer"
                  >
                    Max: {formatCryptoAmount(mainUsdt)} USDT
                  </button>
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={wdAmount}
                  onChange={(e) => setWdAmount(e.target.value)}
                  placeholder="0.0000"
                  className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-red-500"
                />
              </div>

              {wdMsg && (
                <div
                  className={`text-xs px-3 py-2 rounded-lg border ${
                    wdMsg.ok
                      ? 'bg-blue-500/10 border-blue-500/40 text-blue-700 dark:text-blue-300'
                      : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                  }`}
                >
                  {wdMsg.text}
                </div>
              )}

              <button
                type="submit"
                disabled={wdLoading}
                className="w-full py-2.5 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-sm cursor-pointer disabled:opacity-40"
              >
                Submit USDT ({wdNetwork}) Withdrawal
              </button>
            </form>
            )
          )}
        </div>

        {/* Wallet Rules & Pending Admin Approval Requests */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">3 Separate Wallets &amp; Rules</h2>
            <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="font-semibold text-yellow-600 dark:text-yellow-400">1. Main Wallet (0x Deposit Wager)</div>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Supported on <span className="font-mono text-slate-800 dark:text-slate-200">ERC20</span> and{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">BEP20</span>. Zero wager requirement on deposited funds — withdraw to your address anytime.
                </p>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="font-semibold text-blue-700 dark:text-blue-400">2. Rain Wallet (Transferable After 3x Wager)</div>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Hourly Rainbot &amp; bot chat rains credit to your separate Rain Wallet. Once its 3x wager clears on ≥ 1.20x bets, transfer straight to Main Wallet.
                </p>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="font-semibold text-red-700 dark:text-red-400">3. Bonus Wallet (Transferable After Required Wager)</div>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Promotional bonus funds stay separate from your Main Wallet. Select Bonus in any game; once its required wager (≥ 1.20x) clears, transfer to Main Wallet.
                </p>
              </div>
            </div>
          </div>

          {transactions.some((t) => t.status === 'pending') && (
            <div className="bg-white dark:bg-[#18171A] border border-yellow-500/40 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-yellow-500/20 bg-yellow-400/10 dark:bg-yellow-400/5 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-yellow-700 dark:text-yellow-300">
                  Pending Admin Approval ({transactions.filter((t) => t.status === 'pending').length})
                </h3>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Live updates</span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                {transactions
                  .filter((t) => t.status === 'pending')
                  .map((tx) => (
                    <div
                      key={tx.id}
                      className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold uppercase text-yellow-600 dark:text-yellow-400">
                            {tx.type}
                          </span>
                          <span className="text-slate-900 dark:text-white font-mono font-semibold">
                            {formatCryptoAmount(Math.abs(tx.amount))} USDT
                          </span>
                          {tx.network && <NetworkLabel network={tx.network} />}
                        </div>
                        {tx.address && (
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 break-all">
                            Address: {tx.address}
                          </div>
                        )}
                        {tx.txHash && (
                          <div className="text-[11px] font-mono text-slate-500 break-all">
                            TX: {tx.txHash}
                          </div>
                        )}
                        {tx.type === 'deposit' && pendingCheckMsg[tx.id] && (
                          <div
                            className={`text-[11px] ${
                              pendingCheckMsg[tx.id].ok
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-yellow-700 dark:text-yellow-300'
                            }`}
                          >
                            {pendingCheckMsg[tx.id].text}
                          </div>
                        )}
                      </div>
                      <div className="text-right flex flex-col items-end gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-yellow-700 dark:text-yellow-300 uppercase">
                          {tx.type === 'deposit' ? 'Scanning On-Chain' : 'Pending'}
                        </span>
                        {tx.type === 'deposit' && (
                          <button
                            type="button"
                            disabled={checkingTxId === tx.id}
                            onClick={() => handleCheckDepositOnchain(tx.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/40 text-[11px] font-semibold text-blue-700 dark:text-blue-300 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${checkingTxId === tx.id ? 'animate-spin' : ''}`}
                            />
                            {checkingTxId === tx.id ? 'Checking...' : 'Check On-Chain'}
                          </button>
                        )}
                        <div className="text-[11px] font-mono text-slate-500">
                          {new Date(tx.createdAt).toLocaleTimeString()}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Improved Wallet Transaction Ledger */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-amber-500/[0.14] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">USDT Transaction Ledger</h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Complete audit history of deposits, withdrawals, hourly rain claims, tips, and game settlements.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs font-mono">
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg px-3 py-1.5">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Deposited</div>
                <div className="text-blue-600 dark:text-blue-400 font-semibold">
                  {formatUsd(
                    transactions
                      .filter((t) => t.type === 'deposit' && (t.status || 'approved') === 'approved')
                      .reduce((s, t) => s + Math.abs(t.usdValue || t.amount), 0)
                  )}
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg px-3 py-1.5">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Withdrawn</div>
                <div className="text-slate-900 dark:text-slate-100 font-semibold">
                  {formatUsd(
                    transactions
                      .filter((t) => t.type === 'withdrawal' && (t.status || 'approved') === 'approved')
                      .reduce((s, t) => s + Math.abs(t.usdValue || t.amount), 0)
                  )}
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg px-3 py-1.5">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Pending</div>
                <div className="text-yellow-600 dark:text-yellow-400 font-semibold">
                  {transactions.filter((t) => t.status === 'pending').length}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-[#111113] p-1 rounded-lg border border-slate-200 dark:border-amber-500/[0.14] text-[11px]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'deposits', label: 'Deposits' },
                  { id: 'withdrawals', label: 'Withdrawals' },
                  { id: 'rain_bonus', label: 'Rain & Bonus' },
                  { id: 'tips_games', label: 'Tips & Games' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTxTypeFilter(tab.id)}
                  className={`px-2.5 py-1 rounded font-medium cursor-pointer transition-colors ${
                    txTypeFilter === tab.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
              <select
                value={txStatusFilter}
                onChange={(e) => setTxStatusFilter(e.target.value as typeof txStatusFilter)}
                className="bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>

              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Search TX, address, details..."
                  className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
        </div>

        {(() => {
          const q = txSearch.trim().toLowerCase();
          const filteredTx = transactions.filter((tx) => {
            const st = tx.status || 'approved';
            if (txStatusFilter !== 'all' && st !== txStatusFilter) return false;
            if (txTypeFilter === 'deposits' && tx.type !== 'deposit') return false;
            if (txTypeFilter === 'withdrawals' && tx.type !== 'withdrawal') return false;
            if (
              txTypeFilter === 'rain_bonus' &&
              !['airdrop', 'rain_unlock', 'bonus_unlock', 'admin_adjustment'].includes(tx.type)
            ) {
              return false;
            }
            if (txTypeFilter === 'tips_games' && !['tip', 'bet', 'payout'].includes(tx.type)) {
              return false;
            }
            if (q) {
              const hay = `${tx.id} ${tx.type} ${tx.details} ${tx.address || ''} ${tx.txHash || ''} ${tx.adminNote || ''} ${tx.network || ''}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          const visibleTx = showAllTx ? filteredTx : filteredTx.slice(0, 30);

          if (filteredTx.length === 0) {
            return (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {transactions.length === 0
                  ? 'No wallet transactions yet. Deposit USDT via ERC20 or BEP20 above to get started.'
                  : 'No transactions match your current filter or search.'}
              </div>
            );
          }

          return (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-amber-500/[0.14] text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#111113]">
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Chain / Wallet</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Address / TX / Details</th>
                      <th className="py-2.5 px-4 text-right">Date &amp; Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06] text-xs">
                    {visibleTx.map((tx) => {
                      const status = tx.status || 'approved';
                      return (
                        <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-2.5 px-4 capitalize text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap">
                            {tx.type === 'tip' ? (
                              <span className="text-yellow-600 dark:text-yellow-400 font-semibold">Admin Tip</span>
                            ) : (
                              tx.type.replace('_', ' ')
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px] whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                              <CurrencyBadge currency="USDT" size="sm" />
                              <span>USDT</span>
                              {tx.network && (
                                <>
                                  <span className="text-slate-400 dark:text-slate-600">·</span>
                                  <NetworkLabel network={tx.network} />
                                </>
                              )}
                              {tx.walletType === 'rain' && (
                                <>
                                  <span className="text-slate-400 dark:text-slate-600">·</span>
                                  <span className="text-blue-600 dark:text-blue-400 uppercase">Rain</span>
                                </>
                              )}
                              {tx.walletType === 'bonus' && (
                                <>
                                  <span className="text-slate-400 dark:text-slate-600">·</span>
                                  <span className="text-red-600 dark:text-red-400 uppercase">Bonus</span>
                                </>
                              )}
                            </span>
                          </td>
                          <td
                            className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                              tx.amount >= 0 ? 'text-yellow-600 dark:text-yellow-400' : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {tx.amount >= 0 ? '+' : ''}
                            {formatCryptoAmount(tx.amount)} USDT
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px] uppercase whitespace-nowrap">
                            <span
                              className={
                                status === 'pending'
                                  ? 'text-yellow-600 dark:text-yellow-400 font-semibold'
                                  : status === 'rejected'
                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                  : 'text-blue-600 dark:text-blue-400 font-semibold'
                              }
                            >
                              {status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 max-w-[340px] space-y-0.5">
                            <div className="truncate" title={tx.details}>
                              {tx.details}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {tx.address && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(tx.address || '');
                                    setCopiedTxField(`${tx.id}:addr`);
                                    setTimeout(() => setCopiedTxField(null), 1200);
                                  }}
                                  className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                                  title={tx.address}
                                >
                                  <span>
                                    Addr: {tx.address.slice(0, 8)}...{tx.address.slice(-5)}
                                  </span>
                                  {copiedTxField === `${tx.id}:addr` ? (
                                    <Check className="w-2.5 h-2.5 text-yellow-600 dark:text-yellow-400" />
                                  ) : (
                                    <Copy className="w-2.5 h-2.5" />
                                  )}
                                </button>
                              )}
                              {tx.txHash && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(tx.txHash || '');
                                    setCopiedTxField(`${tx.id}:hash`);
                                    setTimeout(() => setCopiedTxField(null), 1200);
                                  }}
                                  className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                                  title={tx.txHash}
                                >
                                  <span>
                                    TX: {tx.txHash.slice(0, 10)}...
                                  </span>
                                  {copiedTxField === `${tx.id}:hash` ? (
                                    <Check className="w-2.5 h-2.5 text-yellow-600 dark:text-yellow-400" />
                                  ) : (
                                    <Copy className="w-2.5 h-2.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                            <div>{new Date(tx.createdAt).toLocaleDateString()}</div>
                            <div>{new Date(tx.createdAt).toLocaleTimeString()}</div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredTx.length > 30 && (
                <div className="px-5 py-2.5 border-t border-slate-200 dark:border-amber-500/[0.14] flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-mono">
                    Showing {visibleTx.length} of {filteredTx.length} entries
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllTx((s) => !s)}
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                  >
                    {showAllTx ? 'Show Fewer' : `Show All ${filteredTx.length}`}
                  </button>
                </div>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );
}
