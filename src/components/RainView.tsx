import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CloudRain,
  Flame,
  Gift,
  Sparkles,
  Ticket,
  Trophy,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { soundFX } from '../lib/sound';
import type { ClientUser, RainConfig, RainRound, WagerRaceRecord } from '../types';
import { CurrencyBadge, formatCryptoAmount, formatUsd } from './CryptoIcon';
import { PlayerAvatar } from './PlayerAvatar';

interface RainViewProps {
  user: ClientUser | null;
  rainConfig: RainConfig;
  currentRainRound: RainRound | null;
  nextRainAt: number;
  rainHistory: RainRound[];
  currentWagerRainRound?: RainRound | null;
  nextWagerRainAt?: number;
  wagerRainHistory?: RainRound[];
  wagerRaces?: WagerRaceRecord[];
  onUserUpdate: (u: ClientUser) => void;
  onRoundUpdate: (r: RainRound) => void;
  onWagerRoundUpdate?: (r: RainRound) => void;
  onRainJoined?: (info: {
    roundId: string;
    rainType?: 'balance' | 'wager';
    estimatedUsd: number;
    estimatedCrypto: number;
    currency: string;
  }) => void;
  onRequireAuth: () => void;
  onGoToWallet: () => void;
  onGoToGames?: () => void;
}

function formatTimer(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function RainView({
  user,
  rainConfig,
  currentRainRound,
  nextRainAt,
  rainHistory,
  currentWagerRainRound = null,
  nextWagerRainAt = Date.now() + 60 * 60_000,
  wagerRainHistory = [],
  wagerRaces = [],
  onUserUpdate,
  onRoundUpdate,
  onWagerRoundUpdate,
  onRainJoined,
  onRequireAuth,
  onGoToWallet,
  onGoToGames,
}: RainViewProps) {
  const [now, setNow] = useState(Date.now());
  const [claimingType, setClaimingType] = useState<'balance' | 'wager' | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [ledgerTab, setLedgerTab] = useState<'balance' | 'wager'>('wager');

  // Cash code redemption bar
  const [cashCodeInput, setCashCodeInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemMsg, setRedeemMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Balance Rain timing
  const isLive = Boolean(
    currentRainRound && currentRainRound.status === 'LIVE' && now < currentRainRound.endsAt
  );
  const remaining = isLive
    ? Math.max(0, currentRainRound!.endsAt - now)
    : Math.max(0, nextRainAt - now);
  const joinWindowMinutes = Math.max(
    1,
    Math.min(
      rainConfig.dropIntervalMinutes || 60,
      currentRainRound?.joinWindowMinutes ?? rainConfig.claimWindowMinutes ?? 5
    )
  );
  const joinWindowMs =
    currentRainRound && currentRainRound.endsAt > currentRainRound.startedAt
      ? Math.min(joinWindowMinutes * 60_000, currentRainRound.endsAt - currentRainRound.startedAt)
      : joinWindowMinutes * 60_000;
  const effectiveJoinMins = Math.max(1, Math.round(joinWindowMs / 60_000));
  const inJoinWindow = isLive && remaining <= joinWindowMs;
  const msUntilJoinOpens =
    isLive && !inJoinWindow ? Math.max(0, remaining - joinWindowMs) : remaining;
  const waitPhaseMins = Math.max(0, (rainConfig.dropIntervalMinutes || 60) - joinWindowMinutes);

  // Wager Rain timing & requirements
  const isWagerLive = Boolean(
    currentWagerRainRound &&
      currentWagerRainRound.status === 'LIVE' &&
      now < currentWagerRainRound.endsAt
  );
  const wagerRemaining = isWagerLive
    ? Math.max(0, currentWagerRainRound!.endsAt - now)
    : Math.max(0, nextWagerRainAt - now);
  const wagerJoinWindowMinutes = Math.max(
    1,
    Math.min(
      rainConfig.wagerRainIntervalMinutes || 60,
      currentWagerRainRound?.joinWindowMinutes ?? rainConfig.wagerRainJoinWindowMinutes ?? 5
    )
  );
  const wagerJoinWindowMs =
    currentWagerRainRound && currentWagerRainRound.endsAt > currentWagerRainRound.startedAt
      ? Math.min(
          wagerJoinWindowMinutes * 60_000,
          currentWagerRainRound.endsAt - currentWagerRainRound.startedAt
        )
      : wagerJoinWindowMinutes * 60_000;
  const effectiveWagerJoinMins = Math.max(1, Math.round(wagerJoinWindowMs / 60_000));
  const inWagerJoinWindow = isWagerLive && wagerRemaining <= wagerJoinWindowMs;
  const wagerMsUntilJoinOpens =
    isWagerLive && !inWagerJoinWindow
      ? Math.max(0, wagerRemaining - wagerJoinWindowMs)
      : wagerRemaining;

  const wagerPotUsd = currentWagerRainRound?.wagerPotUsd ?? rainConfig.wagerRainPotUsd ?? 5;
  const wagerMinUsd = currentWagerRainRound?.minWagerUsd ?? rainConfig.wagerRainMinWagerUsd ?? 1000;
  const wagerMinOdd = currentWagerRainRound?.minOdd ?? rainConfig.wagerRainMinOdd ?? 1.2;
  const wagerLookbackDays =
    currentWagerRainRound?.lookbackDays ?? rainConfig.wagerRainLookbackDays ?? 7;
  const wagerCycleMins = rainConfig.wagerRainIntervalMinutes || 60;
  const wagerWaitMins = Math.max(0, wagerCycleMins - wagerJoinWindowMinutes);
  const userQualifiedWager = user?.wagerRainQualifiedUsd ?? 0;
  const wagerProgressPct =
    wagerMinUsd > 0 ? Math.min(100, (userQualifiedWager / wagerMinUsd) * 100) : 100;

  const handleJoinRain = async (targetType: 'balance' | 'wager') => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setFeedback(null);
    setClaimingType(targetType);
    try {
      const res = await apiRequest<{
        rainType: 'balance' | 'wager';
        joined: { estimatedUsd: number; estimatedCrypto: number; currency: string };
        user: ClientUser;
        currentRainRound?: RainRound;
        currentWagerRainRound?: RainRound;
      }>('/api/rain/join', {
        method: 'POST',
        body: JSON.stringify({ rainType: targetType }),
      });
      soundFX.rain();
      onUserUpdate(res.user);
      const round = targetType === 'wager' ? res.currentWagerRainRound : res.currentRainRound;
      if (targetType === 'wager' && res.currentWagerRainRound) {
        onWagerRoundUpdate?.(res.currentWagerRainRound);
        setLedgerTab('wager');
      } else if (res.currentRainRound) {
        onRoundUpdate(res.currentRainRound);
        setLedgerTab('balance');
      }
      if (onRainJoined && round) {
        onRainJoined({
          roundId: round.roundId,
          rainType: targetType,
          estimatedUsd: res.joined.estimatedUsd,
          estimatedCrypto: res.joined.estimatedCrypto,
          currency: res.joined.currency,
        });
      }
      setFeedback({
        ok: true,
        msg: `You joined ${targetType === 'wager' ? 'Wager Rain' : 'Balance Rain'} (${
          round?.roundId || ''
        })! Estimated payout of ${formatUsd(res.joined.estimatedUsd)} (${res.joined.estimatedCrypto} ${
          res.joined.currency
        }) will credit to your Rain Wallet when the timer ends.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Unable to join rain.',
      });
    } finally {
      setClaimingType(null);
    }
  };

  const handleRedeemCashCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!cashCodeInput.trim()) return;
    setRedeemMsg(null);
    setRedeemBusy(true);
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
        body: JSON.stringify({ code: cashCodeInput.trim() }),
      });
      soundFX.rain();
      onUserUpdate(res.user);
      setCashCodeInput('');
      setRedeemMsg({
        ok: true,
        text:
          res.claimed.walletType === 'bonus'
            ? `Code ${res.claimed.code} claimed! +$${res.claimed.amountUsdt.toFixed(
                2
              )} USDT added to Bonus Wallet (${res.claimed.wagerMultiplier}x wager: $${res.claimed.wagerRequiredUsd.toFixed(
                2
              )}).`
            : `Code ${res.claimed.code} claimed! +$${res.claimed.amountUsdt.toFixed(
                2
              )} USDT added directly to your Main Wallet (0x wager).`,
      });
    } catch (err) {
      setRedeemMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to redeem cash code.',
      });
    } finally {
      setRedeemBusy(false);
    }
  };

  const selectedRound = ledgerTab === 'wager' ? currentWagerRainRound : currentRainRound;
  const selectedHistory = ledgerTab === 'wager' ? wagerRainHistory : rainHistory;
  const liveRace =
    wagerRaces.find((r) => r.status === 'LIVE' && r.endsAt > now) ||
    wagerRaces.find((r) => r.status === 'LIVE') ||
    null;
  const pastRaces = wagerRaces.filter((r) => r.status !== 'LIVE').slice(0, 4);
  const userMilestones = user?.wagerMilestones || [];

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Dual Hourly Rain Pools &amp; Wager Races
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Choose Balance-Based Rain, Wager-Based Equal Pot Rain, or compete in live{' '}
            <span className="text-red-600 dark:text-red-400 font-semibold">Wager Races</span>.
          </p>
        </div>
        {user && (
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            {user.rainBypassRequirements && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border bg-yellow-500/15 border-yellow-400/45 text-yellow-700 dark:text-yellow-300 font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                VIP Rain Pass Active
              </span>
            )}
            <span
              className={`px-2.5 py-1 rounded-lg border ${
                user.joinedThisRound
                  ? 'bg-yellow-500/15 border-yellow-400/45 text-yellow-700 dark:text-yellow-300'
                  : 'bg-white dark:bg-[#18171A] border-slate-200 dark:border-amber-500/[0.14] text-slate-600 dark:text-slate-400'
              }`}
            >
              Balance Rain: {user.joinedThisRound ? 'Joined ✓' : user.rainEligible ? 'Eligible' : 'Locked'}
            </span>
            <span
              className={`px-2.5 py-1 rounded-lg border ${
                user.joinedWagerRound
                  ? 'bg-blue-500/15 border-blue-500/45 text-blue-700 dark:text-blue-300'
                  : 'bg-white dark:bg-[#18171A] border-slate-200 dark:border-amber-500/[0.14] text-slate-600 dark:text-slate-400'
              }`}
            >
              Wager Rain: {user.joinedWagerRound ? 'Joined ✓' : user.wagerRainEligible ? 'Eligible' : 'Locked'}
            </span>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-mono ${
            feedback.ok
              ? 'bg-blue-500/10 border-blue-500/40 text-blue-700 dark:text-blue-300'
              : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {/* Dual Rain Cards Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 1. BALANCE-BASED RAIN (Yellow) */}
        <div className="bg-white dark:bg-[#18171A] border border-yellow-500/40 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-yellow-600 dark:text-yellow-400 text-xs font-medium">
                  <CloudRain className="w-4 h-4" />
                  <span>Balance-Based Rain</span>
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  {rainConfig.rewardPercent}% Hourly Balance Airdrop
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Every {rainConfig.dropIntervalMinutes}m ({waitPhaseMins}m wait + last{' '}
                  <span className="font-mono text-yellow-600 dark:text-yellow-400">{joinWindowMinutes}m</span> join), hold{' '}
                  <span className="font-mono text-slate-900 dark:text-white font-semibold">
                    ≥ {formatUsd(rainConfig.minBalanceUsd)}
                  </span>{' '}
                  in Main Wallet to earn{' '}
                  <span className="font-mono text-yellow-600 dark:text-yellow-400">{rainConfig.rewardPercent}%</span> (max{' '}
                  {formatUsd(rainConfig.maxClaimUsd ?? 1)}).
                </p>
              </div>

              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl px-3.5 py-2.5 min-w-[150px] text-right">
                <div className="flex items-center justify-end gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <Clock className="w-3 h-3" />
                  <span>{isLive ? 'Ends In' : 'Next Drop'}</span>
                </div>
                <div
                  className={`text-lg font-mono tabular-nums font-bold ${
                    isLive ? 'text-yellow-600 dark:text-yellow-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatTimer(remaining)}
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  {currentRainRound ? currentRainRound.roundId : 'Scheduled'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Main Balance</div>
                <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
                  {user ? formatUsd(user.totalBalanceUsd) : '$0.00'}
                </div>
                <div className="text-[10px] text-slate-500">Min {formatUsd(rainConfig.minBalanceUsd)}</div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Your Est. Drop</div>
                <div className="text-base font-mono tabular-nums font-bold text-yellow-600 dark:text-yellow-400 mt-0.5">
                  {user ? `$${user.estimatedRainUsd.toFixed(4)}` : '$0.0000'}
                </div>
                <div className="text-[10px] text-slate-500 flex items-center gap-1">
                  <CurrencyBadge currency={rainConfig.payoutCurrency} size="sm" />
                  <span>3x Rain Wager</span>
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Joiners</div>
                <div className="text-base font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                  {currentRainRound?.participants?.length ?? 0}
                </div>
                <div className="text-[10px] text-slate-500">
                  Max {formatUsd(rainConfig.maxClaimUsd ?? 1)}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-xs">
              {user?.rainEligible ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-yellow-600 dark:text-yellow-400 shrink-0" />
                  <span className="text-yellow-700 dark:text-yellow-300 font-medium">
                    {user.joinedThisRound ? 'Joined Balance Rain' : 'Eligible to Join'}
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                  <span className="text-red-600 dark:text-red-400 font-medium">
                    {user ? `Need ≥ ${formatUsd(rainConfig.minBalanceUsd)} Main Bal` : 'Sign In Required'}
                  </span>
                </>
              )}
            </div>

            <div className="w-full sm:w-auto">
              {!inJoinWindow ? (
                <div className="py-2 px-4 rounded-lg bg-slate-100 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] text-slate-700 dark:text-slate-300 font-mono text-xs text-center">
                  {isLive
                    ? `Opens in ${formatTimer(msUntilJoinOpens)} (last ${effectiveJoinMins}m)`
                    : `Next drop ${formatTimer(remaining)}`}
                </div>
              ) : user ? (
                user.rainEligible ? (
                  <button
                    type="button"
                    disabled={claimingType !== null || user.joinedThisRound}
                    onClick={() => void handleJoinRain('balance')}
                    className={`w-full sm:w-auto py-2.5 px-5 rounded-lg font-semibold text-xs transition-colors cursor-pointer ${
                      user.joinedThisRound
                        ? 'bg-yellow-400/20 border border-yellow-400/50 text-yellow-700 dark:text-yellow-300 cursor-default'
                        : 'bg-yellow-400 hover:bg-yellow-300 text-slate-950 disabled:opacity-40'
                    }`}
                  >
                    {claimingType === 'balance'
                      ? 'Joining...'
                      : user.joinedThisRound
                      ? 'Joined Balance Rain ✓'
                      : 'Join Balance Rain'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToWallet}
                    className="w-full sm:w-auto py-2.5 px-5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white font-medium text-xs cursor-pointer"
                  >
                    Fund Main Wallet
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="w-full sm:w-auto py-2.5 px-5 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. WAGER-BASED RAIN (Blue) */}
        <div className="bg-white dark:bg-[#18171A] border border-blue-500/40 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-xs font-medium">
                  <Flame className="w-4 h-4" />
                  <span>Wager-Based Rain · Equal Pot Split</span>
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  ${wagerPotUsd.toFixed(2)} USDT Wager Rain Pot
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Every {wagerCycleMins}m ({wagerWaitMins}m wait + last{' '}
                  <span className="font-mono text-blue-600 dark:text-blue-400">
                    {wagerJoinWindowMinutes}m
                  </span>{' '}
                  join), wager{' '}
                  <span className="font-mono text-slate-900 dark:text-white font-semibold">
                    ${wagerMinUsd.toLocaleString()}
                  </span>{' '}
                  on{' '}
                  <span className="font-mono text-blue-600 dark:text-blue-400">
                    ≥ {wagerMinOdd.toFixed(2)}x odd
                  </span>{' '}
                  within{' '}
                  <span className="font-mono text-slate-900 dark:text-white font-semibold">
                    {wagerLookbackDays} days
                  </span>
                  . Pot splits equally across all joiners (humans + bots) into Rain Wallet!
                </p>
              </div>

              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl px-3.5 py-2.5 min-w-[150px] text-right">
                <div className="flex items-center justify-end gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <Clock className="w-3 h-3" />
                  <span>{isWagerLive ? 'Ends In' : 'Next Drop'}</span>
                </div>
                <div
                  className={`text-lg font-mono tabular-nums font-bold ${
                    isWagerLive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatTimer(wagerRemaining)}
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  {currentWagerRainRound ? currentWagerRainRound.roundId : 'Scheduled'}
                </div>
              </div>
            </div>

            {/* 7-Day Qualified Wager Progress Bar */}
            <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-600 dark:text-slate-400">
                  Your {wagerLookbackDays}d Wager (≥ {wagerMinOdd.toFixed(2)}x odd)
                </span>
                <span className="font-mono text-slate-900 dark:text-white font-semibold">
                  ${userQualifiedWager.toFixed(2)} / ${wagerMinUsd.toLocaleString()}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    wagerProgressPct >= 100 ? 'bg-yellow-400' : 'bg-blue-600'
                  }`}
                  style={{ width: `${wagerProgressPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Total Pot</div>
                <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
                  ${wagerPotUsd.toFixed(2)}
                </div>
                <div className="text-[10px] text-slate-500">Equal Share</div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Est. Per Joiner</div>
                <div className="text-base font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                  ${user ? (user.estimatedWagerRainUsd || 0).toFixed(4) : wagerPotUsd.toFixed(2)}
                </div>
                <div className="text-[10px] text-slate-500">3x Rain Wager</div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg p-3">
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Active Joiners</div>
                <div className="text-base font-mono tabular-nums font-bold text-yellow-600 dark:text-yellow-400 mt-0.5">
                  {currentWagerRainRound?.participants?.length ?? 0}
                </div>
                <div className="text-[10px] text-slate-500">Players + Bots</div>
              </div>
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-xs">
              {user?.wagerRainEligible ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-blue-700 dark:text-blue-300 font-medium">
                    {user.joinedWagerRound ? 'Joined Wager Rain' : 'Eligible to Join'}
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-blue-700 dark:text-blue-300 font-medium">
                    {user
                      ? `Need $${Math.max(0, wagerMinUsd - userQualifiedWager).toFixed(2)} more wager @ ≥${wagerMinOdd.toFixed(2)}x`
                      : 'Sign In Required'}
                  </span>
                </>
              )}
            </div>

            <div className="w-full sm:w-auto">
              {!rainConfig.wagerRainEnabled ? (
                <div className="py-2 px-4 rounded-lg bg-slate-100 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] text-slate-500 dark:text-slate-400 font-mono text-xs text-center">
                  Paused by Admin
                </div>
              ) : !inWagerJoinWindow ? (
                <div className="py-2 px-4 rounded-lg bg-slate-100 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] text-slate-700 dark:text-slate-300 font-mono text-xs text-center">
                  {isWagerLive
                    ? `Opens in ${formatTimer(wagerMsUntilJoinOpens)} (last ${effectiveWagerJoinMins}m)`
                    : `Next drop ${formatTimer(wagerRemaining)}`}
                </div>
              ) : user ? (
                user.wagerRainEligible ? (
                  <button
                    type="button"
                    disabled={claimingType !== null || user.joinedWagerRound}
                    onClick={() => void handleJoinRain('wager')}
                    className={`w-full sm:w-auto py-2.5 px-5 rounded-lg font-semibold text-xs transition-colors cursor-pointer ${
                      user.joinedWagerRound
                        ? 'bg-blue-600/20 border border-blue-500/50 text-blue-700 dark:text-blue-300 cursor-default'
                        : 'bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40'
                    }`}
                  >
                    {claimingType === 'wager'
                      ? 'Joining...'
                      : user.joinedWagerRound
                      ? 'Joined Wager Rain ✓'
                      : 'Join Wager Rain'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToGames || onGoToWallet}
                    className="w-full sm:w-auto py-2.5 px-5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white font-medium text-xs cursor-pointer"
                  >
                    Play Games to Qualify
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="w-full sm:w-auto py-2.5 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs cursor-pointer"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Redeem Shared Cash Code Bar */}
      <div className="bg-white dark:bg-[#18171A] border border-yellow-500/35 rounded-xl p-5">
        <form
          onSubmit={handleRedeemCashCode}
          className="flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Ticket className="w-4 h-4 text-yellow-500 dark:text-yellow-400" />
              <span>Redeem Admin Cash Code</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Got a cash code from Admin? Enter it below — no-wager codes credit Main Wallet directly; wagered codes credit Bonus Wallet.
            </p>
          </div>
          <div className="flex items-center gap-2 w-full md:w-auto md:min-w-[340px]">
            <input
              type="text"
              value={cashCodeInput}
              onChange={(e) => setCashCodeInput(e.target.value.toUpperCase())}
              placeholder="Enter cash code (e.g. VAL-8F3A1C)"
              className="flex-1 bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3.5 py-2.5 text-xs font-mono uppercase text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-yellow-400"
            />
            <button
              type="submit"
              disabled={redeemBusy || !cashCodeInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              <Gift className="w-3.5 h-3.5" />
              {redeemBusy ? 'Claiming...' : 'Claim Code'}
            </button>
          </div>
        </form>
        {redeemMsg && (
          <div
            className={`mt-3 text-xs font-mono px-3 py-2 rounded-lg border ${
              redeemMsg.ok
                ? 'bg-blue-500/10 border-blue-500/40 text-blue-700 dark:text-blue-300'
                : 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
            }`}
          >
            {redeemMsg.text}
          </div>
        )}
      </div>

      {/* Live Wager Race & Personal Wager Milestones */}
      {(liveRace || pastRaces.length > 0 || userMilestones.length > 0) && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Live / Recent Wager Race Leaderboard */}
          <div className={`${userMilestones.length > 0 ? 'xl:col-span-7' : 'xl:col-span-12'} bg-white dark:bg-[#18171A] border border-red-500/40 rounded-xl p-5 space-y-4`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-red-600 dark:text-red-400 text-xs font-mono font-bold uppercase">
                  <Trophy className="w-4 h-4 text-yellow-500 dark:text-yellow-400" />
                  <span>{liveRace ? 'Live Wager Race' : 'Recent Wager Races'}</span>
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {liveRace ? liveRace.title : 'Leaderboard & Past Winners'}
                </h2>
                {liveRace && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Min odd{' '}
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                      ≥ {liveRace.minOdd.toFixed(2)}x
                    </span>{' '}
                    · Splits ({liveRace.prizeSplits.join('% / ')}%) →{' '}
                    <span className="uppercase font-mono font-semibold">
                      {liveRace.walletType}
                    </span>{' '}
                    Wallet
                  </p>
                )}
              </div>

              {liveRace && (
                <div className="bg-slate-50 dark:bg-[#111113] border border-red-500/35 rounded-xl px-3.5 py-2.5 text-right">
                  <div className="text-[11px] font-mono text-yellow-600 dark:text-yellow-400 font-bold">
                    ${liveRace.prizePoolUsdt.toFixed(2)} USDT Pool
                  </div>
                  <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    {formatTimer(Math.max(0, liveRace.endsAt - now))}
                  </div>
                </div>
              )}
            </div>

            {liveRace ? (
              (() => {
                const sortedEntries = Object.values(liveRace.entries || {}).sort(
                  (a, b) => b.wagerUsd - a.wagerUsd
                );
                if (sortedEntries.length === 0) {
                  return (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] p-4 text-xs text-slate-600 dark:text-slate-400">
                      No qualifying wagers recorded yet in this race. Play any game at ≥ {liveRace.minOdd.toFixed(2)}x to climb the leaderboard!
                    </div>
                  );
                }
                return (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-amber-500/[0.14] bg-slate-50 dark:bg-[#111113]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-amber-500/[0.14] text-[11px] text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-3">Rank</th>
                          <th className="py-2 px-3">Player</th>
                          <th className="py-2 px-3 text-right">Qualified Wager</th>
                          <th className="py-2 px-3 text-right">Est. Prize</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                        {sortedEntries.slice(0, 10).map((entry, idx) => {
                          const pct = liveRace.prizeSplits[idx] || 0;
                          const estPrize = (liveRace.prizePoolUsdt * pct) / 100;
                          const isMe = user?.id === entry.userId;
                          return (
                            <tr
                              key={entry.userId}
                              className={isMe ? 'bg-blue-500/10' : ''}
                            >
                              <td className="py-2 px-3 font-mono font-bold text-yellow-600 dark:text-yellow-400">
                                #{idx + 1}
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-2">
                                  <PlayerAvatar
                                    username={entry.username}
                                    avatarUrl={entry.avatarUrl}
                                    size="xs"
                                  />
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {entry.username}
                                  </span>
                                  {isMe && (
                                    <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400">
                                      (You)
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                                {formatUsd(entry.wagerUsd)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-yellow-600 dark:text-yellow-400">
                                {pct > 0 ? `$${estPrize.toFixed(2)} (${pct}%)` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()
            ) : null}

            {pastRaces.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">
                  Recent Settled Races
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {pastRaces.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-lg bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white truncate">
                          {r.title}
                        </span>
                        <span className="font-mono text-[10px] uppercase text-slate-500">
                          {r.status}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-yellow-600 dark:text-yellow-400">
                        Paid ${r.totalDistributedUsdt.toFixed(2)} USDT · {r.winners.length} winner(s)
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Personal Wager Milestones */}
          {userMilestones.length > 0 && (
            <div className="xl:col-span-5 bg-white dark:bg-[#18171A] border border-blue-500/40 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-yellow-500 dark:text-yellow-400" />
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Personal Wager Milestones
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  {userMilestones.filter((m) => m.status === 'ACTIVE').length} active
                </span>
              </div>

              <div className="space-y-2.5">
                {userMilestones.map((m) => {
                  const pct =
                    m.targetWagerUsd > 0
                      ? Math.min(100, (m.progressWagerUsd / m.targetWagerUsd) * 100)
                      : 100;
                  return (
                    <div
                      key={m.id}
                      className="rounded-xl bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {m.title}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${
                            m.status === 'COMPLETED'
                              ? 'bg-yellow-400/15 border-yellow-400/45 text-yellow-700 dark:text-yellow-300'
                              : m.status === 'CANCELLED'
                                ? 'bg-red-500/15 border-red-500/40 text-red-600 dark:text-red-400'
                                : 'bg-blue-500/15 border-blue-500/40 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {m.status}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            m.status === 'COMPLETED'
                              ? 'bg-yellow-400'
                              : 'bg-blue-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                        <span>
                          ${m.progressWagerUsd.toFixed(2)} / ${m.targetWagerUsd.toFixed(2)} (≥{' '}
                          {m.minOdd.toFixed(2)}x)
                        </span>
                        <span className="text-yellow-600 dark:text-yellow-400 font-semibold">
                          +${m.rewardUsdt.toFixed(2)} USDT ({m.walletType.toUpperCase()})
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ledger Type Switcher */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex items-center gap-1 bg-white dark:bg-[#18171A] p-1 rounded-xl border border-slate-200 dark:border-amber-500/[0.14]">
          <button
            type="button"
            onClick={() => setLedgerTab('wager')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              ledgerTab === 'wager'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Wager Rain Listings ({currentWagerRainRound?.participants?.length ?? 0} live)
          </button>
          <button
            type="button"
            onClick={() => setLedgerTab('balance')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              ledgerTab === 'balance'
                ? 'bg-yellow-400 text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Balance Rain Listings ({currentRainRound?.participants?.length ?? 0} live)
          </button>
        </div>
        <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
          {ledgerTab === 'wager'
            ? `$${wagerPotUsd.toFixed(2)} equal split across all joiners (humans + bots)`
            : `${rainConfig.rewardPercent}% of balance capped at ${formatUsd(rainConfig.maxClaimUsd ?? 1)}`}
        </span>
      </div>

      {/* Current Round Joiners */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-amber-500/[0.14] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {ledgerTab === 'wager' ? 'Wager Rain' : 'Balance Rain'} Current Joiners (
            {selectedRound?.participants?.length ?? 0})
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {selectedRound?.roundId || '–'} · Only joiners receive payout at drop
          </span>
        </div>

        {!selectedRound || !selectedRound.participants || selectedRound.participants.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            No joiners in {ledgerTab === 'wager' ? 'Wager Rain' : 'Balance Rain'} yet. Join window opens during the last{' '}
            {ledgerTab === 'wager' ? effectiveWagerJoinMins : effectiveJoinMins} minutes before the drop.
          </div>
        ) : (
          <div className="p-4 flex flex-wrap gap-2">
            {selectedRound.participants.map((p) => (
              <div
                key={p.userId}
                className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] text-xs flex items-center gap-2"
              >
                <PlayerAvatar username={p.username} avatarUrl={p.avatarUrl} size="xs" />
                <span
                  className={`font-medium ${
                    p.isBot
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-yellow-600 dark:text-yellow-400'
                  }`}
                >
                  {p.username}
                </span>
                {typeof p.wagerUsdAtJoin === 'number' && ledgerTab === 'wager' && (
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    (${p.wagerUsdAtJoin.toFixed(0)}w)
                  </span>
                )}
                <span className="text-[11px] font-mono text-slate-500">
                  {new Date(p.joinedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Current Round Payout Ledger */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-amber-500/[0.14] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {ledgerTab === 'wager' ? 'Wager Rain' : 'Balance Rain'} Payout Listing (
              {selectedRound?.roundId || '–'})
            </h2>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              All human drops credit directly to each player&apos;s Rain Wallet (3x wager @ ≥1.20x)
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-yellow-600 dark:text-yellow-400 font-semibold">
            {selectedRound?.claims.length
              ? `${selectedRound.claims.length} Paid · $${selectedRound.totalUsdDistributed.toFixed(4)} USDT`
              : 'Pays at cycle end'}
          </span>
        </div>

        {!selectedRound || selectedRound.claims.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Payout listings populate automatically once the round countdown finishes.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-amber-500/[0.14] text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#111113]">
                  <th className="py-2.5 px-4 w-12">#</th>
                  <th className="py-2.5 px-4">Joiner</th>
                  <th className="py-2.5 px-4 text-right">
                    {ledgerTab === 'wager' ? 'Qualified Wager' : 'Balance Snapshot'}
                  </th>
                  <th className="py-2.5 px-4 text-right">
                    {ledgerTab === 'wager' ? 'Equal Share' : 'Rate'}
                  </th>
                  <th className="py-2.5 px-4 text-right">Reward (USD)</th>
                  <th className="py-2.5 px-4 text-right">Credit (USDT)</th>
                  <th className="py-2.5 px-4 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06] text-xs">
                {selectedRound.claims.map((c, idx) => (
                  <tr
                    key={`${c.userId}-${c.claimedAt}-${idx}`}
                    className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                      #{idx + 1}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                      <div className="flex items-center gap-2">
                        <PlayerAvatar username={c.username} avatarUrl={c.avatarUrl} size="xs" />
                        <span>{c.username}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {ledgerTab === 'wager'
                        ? formatUsd(c.wagerUsdAtClaim ?? 0)
                        : formatUsd(c.balanceUsdAtClaim)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-yellow-600 dark:text-yellow-400">
                      {c.percent}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
                      ${c.usdAmount.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-yellow-600 dark:text-yellow-400 font-semibold">
                      +{formatCryptoAmount(c.cryptoAmount, c.currency)} {c.currency}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {new Date(c.claimedAt).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Completed History */}
      {selectedHistory.length > 0 && (
        <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-amber-500/[0.14] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Completed {ledgerTab === 'wager' ? 'Wager Rain' : 'Balance Rain'} Payout Listings
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {selectedHistory.length} recent round{selectedHistory.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
            {selectedHistory.map((r) => (
              <div key={r.roundId} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                      {r.roundId}
                    </span>
                    {r.wagerPotUsd && (
                      <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                        · ${r.wagerPotUsd.toFixed(2)} Pot
                      </span>
                    )}
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      ·{' '}
                      {new Date(r.endsAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-xs font-semibold text-yellow-600 dark:text-yellow-400">
                    {r.claims.length} payout{r.claims.length === 1 ? '' : 's'} · $
                    {r.totalUsdDistributed.toFixed(4)} USD (
                    {formatCryptoAmount(r.totalCryptoDistributed, r.payoutCurrency)}{' '}
                    {r.payoutCurrency})
                  </div>
                </div>

                {r.claims.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No claims recorded during this round.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                    {r.claims.map((c, idx) => (
                      <div
                        key={`${r.roundId}-${c.userId}-${idx}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono tabular-nums text-slate-500 w-5 shrink-0">
                            #{idx + 1}
                          </span>
                          <PlayerAvatar username={c.username} avatarUrl={c.avatarUrl} size="xs" />
                          <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                            {c.username}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-yellow-600 dark:text-yellow-400 shrink-0">
                          +${c.usdAmount.toFixed(4)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
