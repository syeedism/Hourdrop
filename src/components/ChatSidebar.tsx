import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Bell,
  Bot,
  Check,
  CloudRain,
  Coins,
  Copy,
  ExternalLink,
  Gift,
  Headphones,
  HelpCircle,
  MessageSquare,
  Pin,
  PinOff,
  Send,
  Shield,
  Ticket,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { soundFX } from '../lib/sound';
import type {
  AdminSupportThread,
  ChatMessage,
  ClientUser,
  CoinDropRecord,
  RainConfig,
  RainRound,
  SiteSettings,
  SupportMessage,
  TriviaDropRecord,
} from '../types';
import { formatCryptoAmount, formatUsd } from './CryptoIcon';
import { PlayerAvatar } from './PlayerAvatar';

interface ChatSidebarProps {
  user: ClientUser | null;
  siteSettings?: SiteSettings;
  onlineCount: number;
  messages: ChatMessage[];
  pinnedMessage?: ChatMessage | null;
  coinDrops?: CoinDropRecord[];
  triviaDrops?: TriviaDropRecord[];
  latestSupportMessage?: SupportMessage | null;
  rainConfig: RainConfig;
  currentRainRound: RainRound | null;
  nextRainAt: number;
  currentWagerRainRound?: RainRound | null;
  nextWagerRainAt?: number;
  onUserUpdate: (u: ClientUser) => void;
  onRoundUpdate: (r: RainRound) => void;
  onWagerRoundUpdate?: (r: RainRound) => void;
  onCoinDropsUpdated?: (drops: CoinDropRecord[]) => void;
  onTriviaDropsUpdated?: (trivias: TriviaDropRecord[]) => void;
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
  onOpenAdminPersonalChat?: (userId: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  desktopOpen?: boolean;
  onToggleDesktop?: () => void;
}

const USERNAME_COLOR_CLASSES = [
  'text-blue-700 dark:text-blue-300',
  'text-yellow-700 dark:text-yellow-300',
  'text-red-700 dark:text-red-300',
  'text-blue-600 dark:text-blue-400',
  'text-yellow-600 dark:text-yellow-400',
  'text-red-600 dark:text-red-400',
  'text-sky-700 dark:text-sky-300',
  'text-amber-700 dark:text-amber-300',
];

const USER_BUBBLE_TINTS = [
  'bg-blue-500/[0.06] border-blue-500/20 hover:bg-blue-500/[0.10] dark:bg-blue-500/[0.04] dark:border-blue-500/15 dark:hover:bg-blue-500/[0.08]',
  'bg-yellow-400/[0.06] border-yellow-400/25 hover:bg-yellow-400/[0.10] dark:bg-yellow-400/[0.04] dark:border-yellow-400/15 dark:hover:bg-yellow-400/[0.08]',
  'bg-red-500/[0.06] border-red-500/20 hover:bg-red-500/[0.10] dark:bg-red-500/[0.04] dark:border-red-500/15 dark:hover:bg-red-500/[0.08]',
  'bg-slate-500/[0.05] border-slate-300/60 hover:bg-slate-500/[0.09] dark:bg-white/[0.025] dark:border-white/[0.08] dark:hover:bg-white/[0.05]',
];

function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function getUsernameColorClass(name: string): string {
  return USERNAME_COLOR_CLASSES[hashName(name || '?') % USERNAME_COLOR_CLASSES.length];
}

function getUserBubbleTint(name: string): string {
  return USER_BUBBLE_TINTS[hashName(name || '?') % USER_BUBBLE_TINTS.length];
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ChatSidebar({
  user,
  siteSettings,
  onlineCount,
  messages,
  pinnedMessage = null,
  coinDrops = [],
  triviaDrops = [],
  latestSupportMessage = null,
  rainConfig,
  currentRainRound,
  nextRainAt,
  currentWagerRainRound = null,
  nextWagerRainAt = Date.now() + 60 * 60_000,
  onUserUpdate,
  onRoundUpdate,
  onWagerRoundUpdate,
  onCoinDropsUpdated,
  onTriviaDropsUpdated,
  onRainJoined,
  onRequireAuth,
  onGoToWallet,
  onGoToGames,
  onOpenAdminPersonalChat,
  mobileOpen,
  onCloseMobile,
  desktopOpen = true,
  onToggleDesktop,
}: ChatSidebarProps) {
  const safeMessages = Array.isArray(messages) ? messages : [];
  const safeCoinDrops = Array.isArray(coinDrops) ? coinDrops : [];
  const safeTriviaDrops = Array.isArray(triviaDrops) ? triviaDrops : [];

  const [activeTab, setActiveTab] = useState<'public' | 'support'>('public');
  const [rainCardMode, setRainCardMode] = useState<'balance' | 'wager'>('balance');

  // Public chat state
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimFeedback, setClaimFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(
    null
  );
  const [chatError, setChatError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [joiningDropId, setJoiningDropId] = useState<string | null>(null);
  const [dropFeedback, setDropFeedback] = useState<
    Record<string, { ok: boolean; msg: string }>
  >({});
  const [triviaInputs, setTriviaInputs] = useState<Record<string, string>>({});
  const [triviaBusyId, setTriviaBusyId] = useState<string | null>(null);
  const [triviaFeedback, setTriviaFeedback] = useState<
    Record<string, { ok: boolean; msg: string }>
  >({});
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  // Admin inline tip popover inside chat
  const [tipTarget, setTipTarget] = useState<{ userId: string; username: string } | null>(null);
  const [tipAmount, setTipAmount] = useState('5.00');
  const [tipNote, setTipNote] = useState('');
  const [tipBusy, setTipBusy] = useState(false);
  const [modFeedback, setModFeedback] = useState('');

  // Private support chat state
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [supportUnread, setSupportUnread] = useState(0);
  const [adminThreads, setAdminThreads] = useState<AdminSupportThread[]>([]);
  const [selectedAdminUserId, setSelectedAdminUserId] = useState<string>('');
  const [supportInput, setSupportInput] = useState('');
  const [supportSending, setSupportSending] = useState(false);
  const [supportError, setSupportError] = useState('');
  const supportEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (activeTab === 'public') {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [safeMessages.length, activeTab]);

  useEffect(() => {
    if (activeTab === 'support') {
      supportEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [supportMessages.length, adminThreads.length, selectedAdminUserId, activeTab]);

  const loadSupportData = useCallback(async () => {
    if (!user) {
      setSupportMessages([]);
      setAdminThreads([]);
      setSupportUnread(0);
      return;
    }
    try {
      if (user.isAdmin) {
        const res = await apiRequest<{ threads?: AdminSupportThread[] }>(
          '/api/admin/support/threads'
        );
        const nextThreads = Array.isArray(res?.threads) ? res.threads : [];
        setAdminThreads(nextThreads);
        const totalUnread = nextThreads.reduce((acc, t) => acc + (t.unreadCount || 0), 0);
        setSupportUnread(totalUnread);
        if (!selectedAdminUserId && nextThreads.length > 0) {
          setSelectedAdminUserId(nextThreads[0].userId);
        }
      } else {
        const res = await apiRequest<{ messages?: SupportMessage[]; unreadCount?: number }>(
          '/api/support/messages'
        );
        setSupportMessages(Array.isArray(res?.messages) ? res.messages : []);
        setSupportUnread(res?.unreadCount || 0);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [user, selectedAdminUserId]);

  useEffect(() => {
    void loadSupportData();
  }, [loadSupportData]);

  // Mark messages read when Support tab is opened
  useEffect(() => {
    if (activeTab !== 'support' || !user) return;
    if (user.isAdmin) {
      if (selectedAdminUserId) {
        void apiRequest(`/api/admin/support/${selectedAdminUserId}/read`, { method: 'POST' })
          .then(() => loadSupportData())
          .catch(() => {});
      }
    } else if (supportUnread > 0) {
      void apiRequest('/api/support/read', { method: 'POST' })
        .then(() => setSupportUnread(0))
        .catch(() => {});
    }
  }, [activeTab, user, selectedAdminUserId, supportUnread, loadSupportData]);

  // Real-time incoming support message via WebSocket prop
  useEffect(() => {
    if (!latestSupportMessage || !user) return;
    if (user.isAdmin) {
      void loadSupportData();
      if (activeTab === 'support' && selectedAdminUserId === latestSupportMessage.userId) {
        void apiRequest(`/api/admin/support/${latestSupportMessage.userId}/read`, {
          method: 'POST',
        }).catch(() => {});
      }
    } else if (latestSupportMessage.userId === user.id) {
      setSupportMessages((prev) =>
        prev.some((m) => m.id === latestSupportMessage.id)
          ? prev
          : [...prev, latestSupportMessage]
      );
      if (activeTab === 'support') {
        void apiRequest('/api/support/read', { method: 'POST' }).catch(() => {});
        setSupportUnread(0);
      } else if (latestSupportMessage.senderRole === 'admin') {
        setSupportUnread((u) => u + 1);
      }
    }
  }, [latestSupportMessage, user, activeTab, selectedAdminUserId, loadSupportData]);

  const isLive = Boolean(
    currentRainRound && currentRainRound.status === 'LIVE' && now < currentRainRound.endsAt
  );
  const msUntilEnd = isLive ? Math.max(0, currentRainRound!.endsAt - now) : 0;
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
  const inJoinWindow = isLive && msUntilEnd <= joinWindowMs;
  const countdownMs = isLive ? msUntilEnd : Math.max(0, nextRainAt - now);
  const msUntilJoinOpens =
    isLive && !inJoinWindow ? Math.max(0, msUntilEnd - joinWindowMs) : countdownMs;

  // Wager-based rain countdown & window calculations
  const isWagerLive = Boolean(
    currentWagerRainRound &&
      currentWagerRainRound.status === 'LIVE' &&
      now < currentWagerRainRound.endsAt
  );
  const wagerMsUntilEnd = isWagerLive ? Math.max(0, currentWagerRainRound!.endsAt - now) : 0;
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
  const inWagerJoinWindow = isWagerLive && wagerMsUntilEnd <= wagerJoinWindowMs;
  const wagerCountdownMs = isWagerLive ? wagerMsUntilEnd : Math.max(0, nextWagerRainAt - now);
  const wagerMsUntilJoinOpens =
    isWagerLive && !inWagerJoinWindow
      ? Math.max(0, wagerMsUntilEnd - wagerJoinWindowMs)
      : wagerCountdownMs;

  const wagerPotUsd =
    currentWagerRainRound?.wagerPotUsd ?? rainConfig.wagerRainPotUsd ?? 5;
  const wagerMinUsd =
    currentWagerRainRound?.minWagerUsd ?? rainConfig.wagerRainMinWagerUsd ?? 1000;
  const wagerMinOdd =
    currentWagerRainRound?.minOdd ?? rainConfig.wagerRainMinOdd ?? 1.2;
  const wagerLookbackDays =
    currentWagerRainRound?.lookbackDays ?? rainConfig.wagerRainLookbackDays ?? 7;

  const handleJoinRain = async (targetType: 'balance' | 'wager') => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setClaimFeedback(null);
    setClaiming(true);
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
      const activeRound =
        targetType === 'wager' ? res.currentWagerRainRound : res.currentRainRound;
      if (targetType === 'wager' && res.currentWagerRainRound) {
        onWagerRoundUpdate?.(res.currentWagerRainRound);
      } else if (res.currentRainRound) {
        onRoundUpdate(res.currentRainRound);
      }
      if (onRainJoined && activeRound) {
        onRainJoined({
          roundId: activeRound.roundId,
          rainType: targetType,
          estimatedUsd: res.joined.estimatedUsd,
          estimatedCrypto: res.joined.estimatedCrypto,
          currency: res.joined.currency,
        });
      }
      setClaimFeedback({
        type: 'ok',
        msg: `Joined ${targetType === 'wager' ? 'Wager' : 'Balance'} Rain (${
          activeRound?.roundId || ''
        })! Est. ${formatUsd(res.joined.estimatedUsd)} (${res.joined.estimatedCrypto} ${
          res.joined.currency
        }) at drop.`,
      });
    } catch (err) {
      setClaimFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to join rain.',
      });
    } finally {
      setClaiming(false);
    }
  };

  const handleJoinCoinDrop = async (dropId: string) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setJoiningDropId(dropId);
    setDropFeedback((prev) => ({ ...prev, [dropId]: { ok: true, msg: '' } }));
    try {
      const res = await apiRequest<{
        drop: CoinDropRecord;
        settled: boolean;
        user: ClientUser;
      }>(`/api/chat/coindrops/${dropId}/join`, { method: 'POST' });
      soundFX.rain();
      onUserUpdate(res.user);
      if (res.drop && onCoinDropsUpdated) {
        onCoinDropsUpdated(
          safeCoinDrops.some((d) => d.id === res.drop.id)
            ? safeCoinDrops.map((d) => (d.id === res.drop.id ? res.drop : d))
            : [res.drop, ...safeCoinDrops]
        );
      }
      setDropFeedback((prev) => ({
        ...prev,
        [dropId]: {
          ok: true,
          msg: res.settled
            ? 'Joined and Coin Drop settled! Check your wallet.'
            : 'Joined Coin Drop! Payout credits when timer ends or spots fill.',
        },
      }));
    } catch (err) {
      setDropFeedback((prev) => ({
        ...prev,
        [dropId]: {
          ok: false,
          msg: err instanceof Error ? err.message : 'Unable to join coin drop.',
        },
      }));
    } finally {
      setJoiningDropId(null);
    }
  };

  const handleSubmitTriviaAnswer = async (e: React.FormEvent, triviaId: string) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const answer = (triviaInputs[triviaId] || '').trim();
    if (!answer) return;
    setTriviaBusyId(triviaId);
    try {
      const res = await apiRequest<{
        correct: boolean;
        alreadyWon?: boolean;
        wonAmountUsdt?: number;
        walletType?: 'main' | 'bonus';
        trivia?: TriviaDropRecord;
        user: ClientUser;
      }>(`/api/chat/trivia/${triviaId}/answer`, {
        method: 'POST',
        body: JSON.stringify({ answer }),
      });
      onUserUpdate(res.user);
      if (res.trivia && onTriviaDropsUpdated) {
        onTriviaDropsUpdated(
          safeTriviaDrops.some((t) => t.id === res.trivia!.id)
            ? safeTriviaDrops.map((t) => (t.id === res.trivia!.id ? res.trivia! : t))
            : [res.trivia, ...safeTriviaDrops]
        );
      }
      if (res.correct) {
        soundFX.rain();
        setTriviaInputs((prev) => ({ ...prev, [triviaId]: '' }));
        setTriviaFeedback((prev) => ({
          ...prev,
          [triviaId]: {
            ok: true,
            msg: `Correct! +$${(res.wonAmountUsdt || 0).toFixed(2)} USDT -> ${
              res.walletType === 'bonus' ? 'Bonus' : 'Main'
            } Wallet`,
          },
        }));
      } else if (res.alreadyWon) {
        setTriviaFeedback((prev) => ({
          ...prev,
          [triviaId]: { ok: true, msg: 'You already won this trivia round!' },
        }));
      } else {
        setTriviaFeedback((prev) => ({
          ...prev,
          [triviaId]: { ok: false, msg: 'Not quite — try again!' },
        }));
      }
    } catch (err) {
      setTriviaFeedback((prev) => ({
        ...prev,
        [triviaId]: {
          ok: false,
          msg: err instanceof Error ? err.message : 'Unable to submit answer.',
        },
      }));
    } finally {
      setTriviaBusyId(null);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!text.trim() || sending) return;
    setChatError('');
    setSending(true);
    try {
      const res = await apiRequest<{
        triviaWon?: { triviaId: string; amountUsdt: number; walletType: 'main' | 'bonus' } | null;
        user?: ClientUser;
      }>('/api/chat/send', {
        method: 'POST',
        body: JSON.stringify({ text: text.trim() }),
      });
      if (res.user) {
        onUserUpdate(res.user);
      }
      if (res.triviaWon) {
        soundFX.rain();
      }
      setText('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleTogglePin = async (messageId: string, forceUnpin = false) => {
    setModFeedback('');
    try {
      await apiRequest(`/api/admin/chat/${messageId}/pin`, {
        method: 'POST',
        body: JSON.stringify({ unpin: forceUnpin }),
      });
    } catch (err) {
      setModFeedback(err instanceof Error ? err.message : 'Failed to update pin.');
    }
  };

  const handleRemoveMessage = async (messageId: string) => {
    setModFeedback('');
    try {
      await apiRequest(`/api/admin/chat/${messageId}`, { method: 'DELETE' });
    } catch (err) {
      setModFeedback(err instanceof Error ? err.message : 'Failed to remove message.');
    }
  };

  const handleSendQuickTip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tipTarget) return;
    setTipBusy(true);
    setModFeedback('');
    try {
      await apiRequest('/api/admin/tip', {
        method: 'POST',
        body: JSON.stringify({
          userId: tipTarget.userId,
          amountUsdt: Number(tipAmount),
          note: tipNote.trim() || undefined,
        }),
      });
      setModFeedback(`Tipped @${tipTarget.username} +$${Number(tipAmount).toFixed(2)} USDT!`);
      setTipTarget(null);
      setTipNote('');
      setTimeout(() => setModFeedback(''), 3500);
    } catch (err) {
      setModFeedback(err instanceof Error ? err.message : 'Tip failed.');
    } finally {
      setTipBusy(false);
    }
  };

  const handleSendSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!supportInput.trim() || supportSending) return;
    setSupportError('');
    setSupportSending(true);
    try {
      if (user.isAdmin) {
        if (!selectedAdminUserId) {
          setSupportError('Select a player first.');
          return;
        }
        await apiRequest(`/api/admin/support/${selectedAdminUserId}/reply`, {
          method: 'POST',
          body: JSON.stringify({ text: supportInput.trim() }),
        });
        await loadSupportData();
      } else {
        const res = await apiRequest<{ message: SupportMessage }>('/api/support/send', {
          method: 'POST',
          body: JSON.stringify({ text: supportInput.trim() }),
        });
        setSupportMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
      setSupportInput('');
    } catch (err) {
      setSupportError(err instanceof Error ? err.message : 'Failed to send support message.');
    } finally {
      setSupportSending(false);
    }
  };

  const safeAdminThreads = Array.isArray(adminThreads) ? adminThreads : [];
  const safeSupportMessages = Array.isArray(supportMessages) ? supportMessages : [];
  const selectedAdminThread =
    safeAdminThreads.find((t) => t.userId === selectedAdminUserId) || safeAdminThreads[0] || null;
  const activeSupportFeed = user?.isAdmin
    ? Array.isArray(selectedAdminThread?.messages)
      ? selectedAdminThread.messages
      : []
    : safeSupportMessages;

  const content = (
    <aside className="flex flex-col h-full bg-white dark:bg-[#18171A] border-l border-slate-200 dark:border-amber-500/[0.14]">
      {/* Header + Public / Support Tabs */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-amber-500/[0.14] bg-slate-50/70 dark:bg-[#111113] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#18171A] p-1 rounded-lg border border-slate-200 dark:border-amber-500/[0.14] flex-1">
          <button
            type="button"
            onClick={() => setActiveTab('public')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'public'
                ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/40'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white border border-transparent'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat</span>
            <span className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums text-blue-700 dark:text-blue-300">
              <Users className="w-3 h-3" />
              {onlineCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('support')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'support'
                ? 'bg-yellow-400/15 text-yellow-700 dark:text-yellow-300 border border-yellow-400/40'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white border border-transparent'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>Personal</span>
            {supportUnread > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded bg-red-600 text-white font-mono text-[10px] font-bold flex items-center justify-center">
                {supportUnread > 9 ? '9+' : supportUnread}
              </span>
            )}
          </button>
        </div>

        {onToggleDesktop && (
          <button
            type="button"
            onClick={onToggleDesktop}
            className="hidden lg:inline-flex p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
            aria-label="Hide chat panel"
            title="Hide chat panel"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.06]"
          aria-label="Close chat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Interactive Dual Claim Airdrop Card (Balance Rain + Wager Rain) */}
      <div className="p-3 border-b border-slate-200 dark:border-amber-500/[0.14] bg-slate-50/80 dark:bg-[#111113]/80 shrink-0">
        <div
          className={`rounded-xl p-3 space-y-2.5 border ${
            rainCardMode === 'wager'
              ? 'bg-gradient-to-br from-blue-600/12 via-blue-50 to-white dark:from-blue-600/12 dark:via-[#161922] dark:to-[#18171A] border-blue-500/35'
              : 'bg-gradient-to-br from-amber-400/12 via-amber-50 to-white dark:from-amber-400/12 dark:via-[#1E1A14] dark:to-[#18171A] border-amber-400/35'
          }`}
        >
          {/* Switcher between Balance Rain and Wager Rain */}
          <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-[#111113] p-1 rounded-lg border border-slate-200 dark:border-amber-500/[0.14]">
            <button
              type="button"
              onClick={() => {
                setRainCardMode('balance');
                setClaimFeedback(null);
              }}
              className={`py-1 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                rainCardMode === 'balance'
                  ? 'bg-yellow-400/20 text-yellow-800 dark:text-yellow-300 border border-yellow-400/40'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white border border-transparent'
              }`}
            >
              <span>Balance Rain</span>
              {user?.joinedThisRound && <span className="text-blue-600 dark:text-blue-400">✓</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                setRainCardMode('wager');
                setClaimFeedback(null);
              }}
              className={`py-1 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                rainCardMode === 'wager'
                  ? 'bg-blue-600/20 text-blue-800 dark:text-blue-300 border border-blue-500/40'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white border border-transparent'
              }`}
            >
              <span>${wagerPotUsd.toFixed(0)} Wager Rain</span>
              {user?.joinedWagerRound && <span className="text-blue-600 dark:text-blue-400">✓</span>}
            </button>
          </div>

          {rainCardMode === 'balance' ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CloudRain className="w-4 h-4 text-yellow-600 dark:text-yellow-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    {rainConfig.rewardPercent}% Balance Rain
                  </span>
                </div>
                <span
                  className={`text-[11px] font-mono tabular-nums font-medium ${
                    isLive ? 'text-yellow-600 dark:text-yellow-400' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isLive
                    ? `Ends ${formatCountdown(countdownMs)}`
                    : `Next ${formatCountdown(countdownMs)}`}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px] bg-white dark:bg-[#111113] rounded-lg p-2 border border-slate-200 dark:border-amber-500/[0.14]">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Main Bal</div>
                  <div className="font-mono tabular-nums text-slate-900 dark:text-white font-medium">
                    {user ? formatUsd(user.totalBalanceUsd) : '$0.00'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Est. (Max ${(rainConfig.maxClaimUsd ?? 1).toFixed(2)})
                  </div>
                  <div className="font-mono tabular-nums text-yellow-600 dark:text-yellow-400 font-semibold">
                    {user ? `$${user.estimatedRainUsd.toFixed(4)}` : '$0.0000'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-slate-500 dark:text-slate-400">Joiners</div>
                  <div className="font-mono tabular-nums text-blue-600 dark:text-blue-400 font-medium">
                    {Array.isArray(currentRainRound?.participants)
                      ? currentRainRound.participants.length
                      : 0}
                  </div>
                </div>
              </div>

              {user?.rainBypassRequirements && (
                <div className="text-[10.5px] font-mono text-blue-700 dark:text-blue-300 flex items-center justify-between px-1">
                  <span>VIP Rain Bypass Active</span>
                  <span>No min balance required</span>
                </div>
              )}

              {!inJoinWindow ? (
                <div className="w-full py-1.5 px-3 rounded-lg bg-white dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] text-center text-[11px] font-mono text-slate-700 dark:text-slate-300">
                  {isLive
                    ? `Join opens in ${formatCountdown(msUntilJoinOpens)} (last ${effectiveJoinMins}m)`
                    : `Next drop in ${formatCountdown(countdownMs)}`}
                </div>
              ) : user ? (
                user.rainEligible ? (
                  <button
                    type="button"
                    disabled={claiming || user.joinedThisRound}
                    onClick={() => void handleJoinRain('balance')}
                    className={`w-full py-2 px-3 rounded-lg font-semibold text-xs transition-colors cursor-pointer ${
                      user.joinedThisRound
                        ? 'bg-blue-600/20 border border-blue-500/50 text-blue-700 dark:text-blue-300 cursor-default'
                        : 'bg-yellow-400 hover:bg-yellow-300 text-slate-950 disabled:opacity-45'
                    }`}
                  >
                    {user.joinedThisRound
                      ? 'Joined Balance Rain ✓ (Pays at Drop)'
                      : `Join Balance Rain (est. ${formatCryptoAmount(
                          user.estimatedRainCrypto,
                          rainConfig.payoutCurrency
                        )} ${rainConfig.payoutCurrency})`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToWallet}
                    className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#111113] dark:hover:bg-white/[0.06] border border-slate-300 dark:border-white/[0.1] text-yellow-700 dark:text-yellow-300 font-medium text-xs transition-colors cursor-pointer"
                  >
                    Hold ≥ ${rainConfig.minBalanceUsd.toFixed(2)} USD to Join
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="w-full py-2 px-3 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                >
                  Sign In to Join Balance Rain
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CloudRain className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    ${wagerPotUsd.toFixed(2)} Equal Wager Rain
                  </span>
                </div>
                <span
                  className={`text-[11px] font-mono tabular-nums font-medium ${
                    isWagerLive ? 'text-blue-700 dark:text-blue-300' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isWagerLive
                    ? `Ends ${formatCountdown(wagerCountdownMs)}`
                    : `Next ${formatCountdown(wagerCountdownMs)}`}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px] bg-white dark:bg-[#111113] rounded-lg p-2 border border-slate-200 dark:border-amber-500/[0.14]">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{wagerLookbackDays}d Wager</div>
                  <div className="font-mono tabular-nums text-slate-900 dark:text-white font-medium">
                    ${user ? (user.wagerRainQualifiedUsd || 0).toFixed(0) : '0'}/${wagerMinUsd}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Est. Equal</div>
                  <div className="font-mono tabular-nums text-blue-700 dark:text-blue-300 font-semibold">
                    ${user ? (user.estimatedWagerRainUsd || 0).toFixed(4) : '0.0000'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-slate-500 dark:text-slate-400">Joiners</div>
                  <div className="font-mono tabular-nums text-yellow-600 dark:text-yellow-400 font-medium">
                    {Array.isArray(currentWagerRainRound?.participants)
                      ? currentWagerRainRound.participants.length
                      : 0}
                  </div>
                </div>
              </div>

              {user?.rainBypassRequirements && (
                <div className="text-[10.5px] font-mono text-blue-700 dark:text-blue-300 flex items-center justify-between px-1">
                  <span>VIP Rain Bypass Active</span>
                  <span>No min wager required</span>
                </div>
              )}

              {!inWagerJoinWindow ? (
                <div className="w-full py-1.5 px-3 rounded-lg bg-white dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] text-center text-[11px] font-mono text-slate-700 dark:text-slate-300">
                  {isWagerLive
                    ? `Join opens in ${formatCountdown(wagerMsUntilJoinOpens)} (last ${effectiveWagerJoinMins}m)`
                    : `Next wager drop in ${formatCountdown(wagerCountdownMs)}`}
                </div>
              ) : user ? (
                user.wagerRainEligible ? (
                  <button
                    type="button"
                    disabled={claiming || user.joinedWagerRound}
                    onClick={() => void handleJoinRain('wager')}
                    className={`w-full py-2 px-3 rounded-lg font-semibold text-xs transition-colors cursor-pointer ${
                      user.joinedWagerRound
                        ? 'bg-blue-600/20 border border-blue-500/50 text-blue-700 dark:text-blue-300 cursor-default'
                        : 'bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-45'
                    }`}
                  >
                    {user.joinedWagerRound
                      ? 'Joined Wager Rain ✓ (Equal Split at Drop)'
                      : `Join Wager Rain (est. $${(user.estimatedWagerRainUsd || 0).toFixed(4)} USDT)`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToGames || onGoToWallet}
                    className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#111113] dark:hover:bg-white/[0.06] border border-slate-300 dark:border-white/[0.1] text-blue-700 dark:text-blue-300 font-medium text-xs transition-colors cursor-pointer"
                  >
                    Wager ${wagerMinUsd.toLocaleString()} @ ≥{wagerMinOdd.toFixed(2)}x ({wagerLookbackDays}d) to Join
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="w-full py-2 px-3 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                >
                  Sign In to Join Wager Rain
                </button>
              )}
            </>
          )}

          {claimFeedback && (
            <p
              className={`text-[11px] font-mono ${
                claimFeedback.type === 'ok' ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {claimFeedback.msg}
            </p>
          )}
        </div>
      </div>

      {activeTab === 'public' ? (
        <>
          {/* Pinned Chat Message Banner */}
          {pinnedMessage && (
            <div className="px-3 py-2 bg-yellow-400/12 border-b border-yellow-400/35 flex items-start justify-between gap-2 shrink-0">
              <div className="flex items-start gap-2 min-w-0 text-xs">
                <Pin className="w-3.5 h-3.5 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase text-yellow-700 dark:text-yellow-300 font-semibold">
                    Pinned · {pinnedMessage.isAdmin ? 'ADMIN' : pinnedMessage.username}
                  </div>
                  <p className="text-slate-800 dark:text-slate-100 text-[11px] break-words leading-snug">
                    {pinnedMessage.text}
                  </p>
                </div>
              </div>
              {user?.isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleTogglePin(pinnedMessage.id, true)}
                  className="p-1 rounded bg-white dark:bg-[#111113] border border-slate-300 dark:border-white/[0.1] text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white shrink-0 cursor-pointer"
                  title="Unpin message"
                >
                  <PinOff className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {/* Admin Quick Tip Mini-Bar */}
          {user?.isAdmin && tipTarget && (
            <form
              onSubmit={handleSendQuickTip}
              className="p-3 bg-slate-50 dark:bg-[#111113] border-b border-blue-500/40 space-y-2 shrink-0 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400">
                  <Gift className="w-3.5 h-3.5" />
                  Tip @{tipTarget.username} (USDT)
                </span>
                <button
                  type="button"
                  onClick={() => setTipTarget(null)}
                  className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={tipAmount}
                  onChange={(e) => setTipAmount(e.target.value)}
                  className="w-24 bg-white dark:bg-[#18171A] border border-slate-300 dark:border-white/[0.1] rounded px-2 py-1.5 font-mono text-slate-900 dark:text-white"
                  placeholder="5.00"
                />
                <input
                  type="text"
                  value={tipNote}
                  onChange={(e) => setTipNote(e.target.value)}
                  placeholder="Optional note"
                  className="flex-1 bg-white dark:bg-[#18171A] border border-slate-300 dark:border-white/[0.1] rounded px-2 py-1.5 text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={tipBusy}
                  className="px-2.5 py-1.5 rounded bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          )}

          {modFeedback && (
            <div className="px-3 py-1.5 bg-blue-500/10 border-b border-blue-500/30 text-[11px] font-mono text-blue-700 dark:text-blue-300 shrink-0">
              {modFeedback}
            </div>
          )}

          {/* Live Public Messages Feed */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {safeMessages.map((m) => {
              const timeStr = new Date(m.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              const isPinned = pinnedMessage?.id === m.id;
              const canAdminTipUser =
                Boolean(user?.isAdmin) &&
                Boolean(m.userId) &&
                m.userId !== 'system' &&
                m.userId !== 'rainbot' &&
                !m.userId.startsWith('bot_') &&
                m.userId !== user?.id;

              const modControls = user?.isAdmin && (
                <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                  {canAdminTipUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setTipTarget({ userId: m.userId, username: m.username });
                        setTipAmount('5.00');
                      }}
                      className="p-0.5 text-blue-600 hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
                      title={`Tip ${m.username}`}
                    >
                      <Gift className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleTogglePin(m.id)}
                    className={`p-0.5 cursor-pointer ${
                      isPinned ? 'text-yellow-600 dark:text-yellow-300' : 'text-slate-400 hover:text-yellow-600 dark:hover:text-yellow-300'
                    }`}
                    title={isPinned ? 'Unpin message' : 'Pin message'}
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveMessage(m.id)}
                    className="p-0.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    title="Remove message"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );

              // 1. Admin Notice Card
              if (m.type === 'admin_notice') {
                const cat =
                  m.meta?.category === 'promo' ||
                  m.meta?.category === 'maintenance' ||
                  m.meta?.category === 'alert'
                    ? (m.meta.category as 'promo' | 'maintenance' | 'alert')
                    : 'info';
                const noticeTitle =
                  typeof m.meta?.title === 'string' ? m.meta.title : 'Platform Notice';
                const noticeBody = typeof m.meta?.body === 'string' ? m.meta.body : m.text;
                const ctaLabel =
                  typeof m.meta?.ctaLabel === 'string' ? m.meta.ctaLabel : undefined;
                const ctaTarget =
                  m.meta?.ctaTarget === 'wallet' ||
                  m.meta?.ctaTarget === 'rain' ||
                  m.meta?.ctaTarget === 'games'
                    ? m.meta.ctaTarget
                    : undefined;

                const catTheme =
                  cat === 'promo'
                    ? 'from-amber-500/15 via-amber-50 to-white dark:via-[#1F1A14] dark:to-[#111113] border-amber-500/45 text-amber-700 dark:text-amber-300'
                    : cat === 'maintenance'
                    ? 'from-yellow-400/15 via-yellow-50 to-white dark:via-[#1E1A13] dark:to-[#111113] border-yellow-400/45 text-yellow-700 dark:text-yellow-300'
                    : cat === 'alert'
                    ? 'from-red-600/15 via-red-50 to-white dark:via-[#211315] dark:to-[#111113] border-red-500/45 text-red-700 dark:text-red-300'
                    : 'from-orange-500/15 via-orange-50 to-white dark:via-[#201714] dark:to-[#111113] border-orange-500/45 text-orange-700 dark:text-orange-300';

                return (
                  <div
                    key={m.id}
                    className={`group p-3 rounded-xl border bg-gradient-to-br text-xs space-y-2 ${catTheme}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide text-[11px]">
                        <Bell className="w-3.5 h-3.5" />
                        <span>{noticeTitle}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        {modControls}
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {timeStr}
                        </span>
                      </div>
                    </div>
                    <p className="text-slate-800 dark:text-slate-100 text-[11.5px] leading-relaxed break-words">
                      {noticeBody}
                    </p>
                    {ctaLabel && ctaTarget && (
                      <button
                        type="button"
                        onClick={() => {
                          if (ctaTarget === 'wallet') onGoToWallet();
                          else if (ctaTarget === 'games') onGoToGames?.();
                          else onCloseMobile();
                        }}
                        className="w-full py-1.5 px-3 rounded-lg bg-white/90 hover:bg-slate-100 dark:bg-[#111113]/90 dark:hover:bg-white/[0.06] border border-current/40 text-xs font-semibold cursor-pointer transition-colors"
                      >
                        {ctaLabel}
                      </button>
                    )}
                  </div>
                );
              }

              // 2. Coin Drop Live & Settlement Cards
              if (m.type === 'coindrop_live' || m.type === 'coindrop_report') {
                const dropId =
                  typeof m.meta?.coinDropId === 'string' ? m.meta.coinDropId : '';
                const liveDrop = safeCoinDrops.find((d) => d.id === dropId);
                const dropParticipants = Array.isArray(liveDrop?.participants)
                  ? liveDrop.participants
                  : [];
                const dropClaims = Array.isArray(liveDrop?.claims) ? liveDrop.claims : [];
                const isLiveDrop =
                  Boolean(liveDrop) && liveDrop!.status === 'LIVE' && now < liveDrop!.endsAt;
                const userJoinedDrop = Boolean(
                  user && dropParticipants.some((p) => p.userId === user.id)
                );
                const reportClaims = Array.isArray(m.meta?.claims)
                  ? (m.meta.claims as Array<{
                      userId?: string;
                      username: string;
                      avatarUrl?: string;
                      usdAmount: number;
                    }>)
                  : dropClaims;
                const fb = dropId ? dropFeedback[dropId] : undefined;

                return (
                  <div
                    key={m.id}
                    className="group p-3 rounded-xl border bg-gradient-to-br from-yellow-400/15 via-yellow-50 to-white dark:via-[#14120B] dark:to-[#111113] border-yellow-400/45 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-yellow-700 dark:text-yellow-300">
                        <Coins className="w-3.5 h-3.5 text-yellow-600 dark:text-yellow-400" />
                        <span>{liveDrop?.title || 'ADMIN Coin Drop'}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        {modControls}
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {isLiveDrop
                            ? formatCountdown(liveDrop!.endsAt - now)
                            : timeStr}
                        </span>
                      </div>
                    </div>

                    {liveDrop ? (
                      <>
                        <div className="grid grid-cols-3 gap-1.5 bg-white/85 dark:bg-[#111113]/85 border border-yellow-400/20 rounded-lg px-2.5 py-1.5 text-[11px] font-mono tabular-nums">
                          <div>
                            <div className="text-[9px] text-slate-500 dark:text-slate-400">Pot</div>
                            <div className="text-blue-700 dark:text-blue-300 font-bold">
                              ${liveDrop.potUsdt.toFixed(2)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] text-slate-500 dark:text-slate-400">Spots</div>
                            <div className="text-yellow-700 dark:text-yellow-300 font-semibold">
                              {dropParticipants.length}/{liveDrop.maxParticipants}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[9px] text-slate-500 dark:text-slate-400">Wager</div>
                            <div className="text-red-600 dark:text-red-400 font-semibold">
                              {liveDrop.wagerMultiplier > 0
                                ? `${liveDrop.wagerMultiplier}x Bonus`
                                : '0x Main'}
                            </div>
                          </div>
                        </div>

                        {(liveDrop.minBalanceUsd > 0 || liveDrop.minWagerUsd > 0) && (
                          <div className="text-[10px] font-mono text-slate-700 dark:text-slate-300">
                            Req:{' '}
                            {[
                              liveDrop.minBalanceUsd > 0
                                ? `Bal ≥ $${liveDrop.minBalanceUsd.toFixed(2)}`
                                : '',
                              liveDrop.minWagerUsd > 0
                                ? `Wager ≥ $${liveDrop.minWagerUsd.toLocaleString()} (${liveDrop.lookbackDays}d @ ≥${liveDrop.minOdd.toFixed(2)}x)`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}

                        {dropParticipants.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {dropParticipants.slice(0, 12).map((p) => (
                              <span
                                key={p.userId}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/90 dark:bg-[#111113]/90 border border-slate-200 dark:border-amber-500/[0.14] text-[10px]"
                              >
                                <PlayerAvatar
                                  username={p.username}
                                  avatarUrl={p.avatarUrl}
                                  size="xs"
                                />
                                <span className={getUsernameColorClass(p.username)}>
                                  {p.username}
                                </span>
                              </span>
                            ))}
                            {dropParticipants.length > 12 && (
                              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 px-1">
                                +{dropParticipants.length - 12} more
                              </span>
                            )}
                          </div>
                        )}

                        {m.type === 'coindrop_live' && (
                          isLiveDrop ? (
                            <button
                              type="button"
                              disabled={
                                joiningDropId === liveDrop.id ||
                                userJoinedDrop ||
                                dropParticipants.length >= liveDrop.maxParticipants
                              }
                              onClick={() => void handleJoinCoinDrop(liveDrop.id)}
                              className={`w-full py-1.5 px-3 rounded-lg font-semibold text-xs cursor-pointer transition-colors ${
                                userJoinedDrop
                                  ? 'bg-blue-600/20 border border-blue-500/45 text-blue-700 dark:text-blue-300 cursor-default'
                                  : 'bg-yellow-400 hover:bg-yellow-300 text-slate-950 disabled:opacity-50'
                              }`}
                            >
                              {joiningDropId === liveDrop.id
                                ? 'Joining Coin Drop...'
                                : userJoinedDrop
                                ? 'Joined Coin Drop ✓'
                                : !user
                                ? 'Sign In to Join Coin Drop'
                                : 'Join Coin Drop'}
                            </button>
                          ) : (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              Coin Drop closed · {dropClaims.length} paid ($
                              {liveDrop.totalDistributedUsd.toFixed(2)} USDT)
                            </div>
                          )
                        )}
                      </>
                    ) : (
                      <p className="text-slate-700 dark:text-slate-200 break-words">{m.text}</p>
                    )}

                    {m.type === 'coindrop_report' && reportClaims.length > 0 && (
                      <div className="max-h-32 overflow-y-auto divide-y divide-slate-200 dark:divide-white/[0.06] bg-white/80 dark:bg-[#111113]/80 border border-slate-200 dark:border-amber-500/[0.14] rounded-lg">
                        {reportClaims.map((c, idx) => (
                          <div
                            key={`${c.userId || c.username}-${idx}`}
                            className="flex items-center justify-between gap-2 px-2.5 py-1 text-[11px]"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <PlayerAvatar
                                username={c.username}
                                avatarUrl={c.avatarUrl}
                                size="xs"
                              />
                              <span className={`font-medium truncate ${getUsernameColorClass(c.username)}`}>
                                {c.username}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-300 shrink-0">
                              +${c.usdAmount.toFixed(4)} USDT
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {fb?.msg && (
                      <div
                        className={`text-[10.5px] font-mono ${
                          fb.ok ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {fb.msg}
                      </div>
                    )}
                  </div>
                );
              }

              // 3. Trivia Live & Winner Cards
              if (m.type === 'trivia_live' || m.type === 'trivia_winner') {
                const triviaId =
                  typeof m.meta?.triviaId === 'string' ? m.meta.triviaId : '';
                const liveTrivia = safeTriviaDrops.find((t) => t.id === triviaId);
                const triviaWinners = Array.isArray(liveTrivia?.winners)
                  ? liveTrivia.winners
                  : [];
                const isLiveTrivia =
                  Boolean(liveTrivia) &&
                  liveTrivia!.status === 'LIVE' &&
                  now < liveTrivia!.endsAt;
                const alreadyWon = Boolean(
                  user && triviaWinners.some((w) => w.userId === user.id)
                );
                const fb = triviaId ? triviaFeedback[triviaId] : undefined;

                if (m.type === 'trivia_winner') {
                  const winnerName =
                    typeof m.meta?.username === 'string' ? m.meta.username : '';
                  const winnerAvatar =
                    typeof m.meta?.avatarUrl === 'string' ? m.meta.avatarUrl : undefined;
                  return (
                    <div
                      key={m.id}
                      className="group p-2.5 rounded-xl border bg-gradient-to-r from-blue-600/15 via-blue-50 to-white dark:via-[#17161B] dark:to-[#111113] border-blue-500/40 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 dark:text-blue-300">
                          <Trophy className="w-3.5 h-3.5 text-yellow-600 dark:text-yellow-400" />
                          <span>Trivia Result</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {modControls}
                          <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {timeStr}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        {winnerName && (
                          <PlayerAvatar
                            username={winnerName}
                            avatarUrl={winnerAvatar}
                            size="xs"
                          />
                        )}
                        <p className="text-slate-800 dark:text-slate-100 break-words leading-snug">{m.text}</p>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={m.id}
                    className="group p-3 rounded-xl border bg-gradient-to-br from-blue-600/15 via-blue-50 to-white dark:via-[#17161B] dark:to-[#111113] border-blue-500/45 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 dark:text-blue-300">
                        <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>Live Chat Trivia</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        {modControls}
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {isLiveTrivia
                            ? formatCountdown(liveTrivia!.endsAt - now)
                            : timeStr}
                        </span>
                      </div>
                    </div>

                    {liveTrivia ? (
                      <>
                        <div className="font-semibold text-slate-900 dark:text-white text-[12px] leading-snug">
                          {liveTrivia.question}
                        </div>
                        {liveTrivia.hint && (
                          <div className="text-[11px] font-mono text-yellow-700 dark:text-yellow-300">
                            Hint: {liveTrivia.hint}
                          </div>
                        )}
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums bg-white/80 dark:bg-[#111113]/80 border border-blue-500/25 rounded-lg px-2.5 py-1.5">
                          <span className="text-blue-700 dark:text-blue-300 font-bold">
                            Reward: ${liveTrivia.rewardUsdt.toFixed(2)} USDT
                          </span>
                          <span className="text-slate-700 dark:text-slate-300">
                            Winners: {triviaWinners.length}/{liveTrivia.maxWinners}
                          </span>
                        </div>

                        {triviaWinners.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {triviaWinners.map((w) => (
                              <span
                                key={w.userId}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/90 dark:bg-[#111113]/90 border border-blue-500/35 text-[10px]"
                              >
                                <PlayerAvatar
                                  username={w.username}
                                  avatarUrl={w.avatarUrl}
                                  size="xs"
                                />
                                <span className="text-blue-700 dark:text-blue-300 font-medium">{w.username}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        {isLiveTrivia && !alreadyWon && (
                          <form
                            onSubmit={(e) => void handleSubmitTriviaAnswer(e, liveTrivia.id)}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              value={triviaInputs[liveTrivia.id] || ''}
                              onChange={(e) =>
                                setTriviaInputs((prev) => ({
                                  ...prev,
                                  [liveTrivia.id]: e.target.value,
                                }))
                              }
                              placeholder="Type exact answer..."
                              className="flex-1 min-w-0 bg-white dark:bg-[#111113] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                            />
                            <button
                              type="submit"
                              disabled={
                                triviaBusyId === liveTrivia.id ||
                                !(triviaInputs[liveTrivia.id] || '').trim()
                              }
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs cursor-pointer disabled:opacity-45 shrink-0"
                            >
                              Answer
                            </button>
                          </form>
                        )}
                        {alreadyWon && (
                          <div className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                            You won this Trivia round!
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-slate-700 dark:text-slate-200 break-words">{m.text}</p>
                    )}

                    {fb?.msg && (
                      <div
                        className={`text-[10.5px] font-mono ${
                          fb.ok ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {fb.msg}
                      </div>
                    )}
                  </div>
                );
              }

              // 4. Rainbot Reports & Live / Claim Announcements
              const isRainbot = m.type !== 'user' && m.type !== 'system';
              if (isRainbot) {
                const reportClaims =
                  m.type === 'rainbot_report' && Array.isArray(m.meta?.claims)
                    ? (m.meta.claims as Array<{
                        userId?: string;
                        username: string;
                        avatarUrl?: string;
                        usdAmount: number;
                        cryptoAmount: number;
                        currency: string;
                      }>)
                    : null;
                const reportRoundId =
                  typeof m.meta?.roundId === 'string' ? m.meta.roundId : '';
                const reportRainType = m.meta?.rainType === 'wager' ? 'wager' : 'balance';
                const reportTotalUsd =
                  typeof m.meta?.totalUsdDistributed === 'number'
                    ? m.meta.totalUsdDistributed
                    : 0;

                return (
                  <div
                    key={m.id}
                    className={`group p-3 rounded-xl border text-xs leading-relaxed ${
                      m.type === 'rainbot_report'
                        ? reportRainType === 'wager'
                          ? 'bg-gradient-to-br from-blue-600/15 via-blue-50 to-white dark:via-[#17161B] dark:to-[#111113] border-blue-500/45 text-slate-800 dark:text-slate-100'
                          : 'bg-gradient-to-br from-yellow-400/15 via-yellow-50 to-white dark:via-[#14120B] dark:to-[#111113] border-yellow-400/45 text-slate-800 dark:text-slate-100'
                        : m.type === 'rainbot_live'
                        ? 'bg-gradient-to-r from-yellow-400/14 via-yellow-50 to-white dark:via-[#14120B] dark:to-[#111113] border-yellow-400/35 text-slate-800 dark:text-slate-100'
                        : 'bg-slate-100 dark:bg-white/[0.04] border-blue-500/25 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-yellow-700 dark:text-yellow-300">
                        <Bot className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>Rainbot</span>
                        {m.type === 'rainbot_report' && (
                          <span
                            className={`text-[10px] font-mono uppercase font-semibold ${
                              reportRainType === 'wager' ? 'text-blue-700 dark:text-blue-300' : 'text-yellow-700 dark:text-yellow-300'
                            }`}
                          >
                            · {reportRainType === 'wager' ? 'Wager Rain Drop' : 'Balance Rain Drop'}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {modControls}
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {timeStr}
                        </span>
                      </div>
                    </div>

                    {reportClaims ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] bg-white/85 dark:bg-[#111113]/85 border border-blue-500/25 rounded-lg px-2.5 py-2">
                          <div className="space-y-0.5">
                            <div className="text-slate-900 dark:text-white font-semibold">
                              {reportClaims.length} Player{reportClaims.length === 1 ? '' : 's'} Paid
                            </div>
                            {reportRoundId && (
                              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                Round {reportRoundId}
                              </div>
                            )}
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-sm font-bold text-blue-600 dark:text-blue-400">
                              ${reportTotalUsd.toFixed(4)}
                            </div>
                            <div className="text-[10px] text-yellow-700 dark:text-yellow-300">USDT Distributed</div>
                          </div>
                        </div>

                        {reportClaims.length === 0 ? (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
                            No eligible joiners recorded this round.
                          </p>
                        ) : (
                          <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-white/[0.06] bg-white/80 dark:bg-[#111113]/80 border border-slate-200 dark:border-amber-500/[0.14] rounded-lg">
                            {reportClaims.map((c, idx) => (
                              <div
                                key={`${c.userId || c.username}-${idx}`}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] hover:bg-slate-50 dark:hover:bg-[#18171A]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-[10px] font-mono tabular-nums text-slate-500 w-5 shrink-0">
                                    #{idx + 1}
                                  </span>
                                  <PlayerAvatar
                                    username={c.username}
                                    avatarUrl={c.avatarUrl}
                                    size="xs"
                                  />
                                  <span
                                    className={`font-semibold truncate ${getUsernameColorClass(
                                      c.username
                                    )}`}
                                  >
                                    {c.username}
                                  </span>
                                </div>
                                <span className="font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-300 shrink-0">
                                  +{formatCryptoAmount(c.cryptoAmount, 'USDT')} {c.currency}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-slate-700 dark:text-slate-200 break-words">{m.text}</p>
                    )}
                  </div>
                );
              }

              // 5. Standard User & Admin Messages (+ Interactive Cash Code Drop Card)
              const isAdminChat = Boolean(m.isAdmin || m.username === 'ADMIN');
              const sharedCashCode =
                typeof m.meta?.cashCode === 'string' ? m.meta.cashCode : null;
              const sharedAmount =
                typeof m.meta?.amountUsdt === 'number' ? m.meta.amountUsdt : 0;
              const sharedWagerMult =
                typeof m.meta?.wagerMultiplier === 'number' ? m.meta.wagerMultiplier : 0;
              const sharedRemaining =
                typeof m.meta?.remaining === 'number' ? m.meta.remaining : null;
              const sharedMaxUses =
                typeof m.meta?.maxUses === 'number' ? m.meta.maxUses : null;

              return (
                <div
                  key={m.id}
                  className={`group px-2.5 py-2 rounded-xl border transition-colors text-xs ${
                    isPinned
                      ? 'bg-yellow-400/15 border-yellow-400/40'
                      : isAdminChat
                      ? 'bg-gradient-to-r from-yellow-400/12 to-red-500/8 border-yellow-400/35'
                      : getUserBubbleTint(m.username)
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold truncate ${
                        isAdminChat ? 'text-yellow-700 dark:text-yellow-300 font-mono' : getUsernameColorClass(m.username)
                      }`}
                    >
                      <PlayerAvatar
                        username={isAdminChat ? 'ADMIN' : m.username}
                        avatarUrl={m.avatarUrl}
                        size="xs"
                        isAdmin={isAdminChat}
                      />
                      {isAdminChat && <Shield className="w-3 h-3 shrink-0" />}
                      <span className="truncate">{isAdminChat ? 'ADMIN' : m.username}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {modControls}
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {timeStr}
                      </span>
                    </div>
                  </div>
                  <p className="text-slate-800 dark:text-slate-100 mt-1 break-words leading-relaxed">{m.text}</p>

                  {sharedCashCode && (
                    <div className="mt-2 p-2.5 rounded-lg bg-gradient-to-r from-blue-600/12 to-yellow-400/10 border border-blue-500/35 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-slate-900 dark:text-white">
                          <Ticket className="w-3.5 h-3.5 text-yellow-600 dark:text-yellow-400 shrink-0" />
                          <span className="tracking-wider truncate">{sharedCashCode}</span>
                          <span className="text-blue-700 dark:text-blue-300">${sharedAmount.toFixed(2)}</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                          {sharedWagerMult > 0 ? `${sharedWagerMult}x Bonus` : '0x Main'}
                          {sharedRemaining !== null && sharedMaxUses !== null
                            ? ` · ${sharedRemaining}/${sharedMaxUses} left`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(sharedCashCode);
                          setCopiedCode(sharedCashCode);
                          setTimeout(() => setCopiedCode(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-[11px] shrink-0 cursor-pointer"
                      >
                        {copiedCode === sharedCashCode ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={feedEndRef} />
          </div>

          {/* Public Chat Input */}
          <form
            onSubmit={handleSend}
            className="p-3 border-t border-slate-200 dark:border-amber-500/[0.14] bg-slate-50/80 dark:bg-[#111113] shrink-0 space-y-1.5"
          >
            {chatError && <p className="text-[11px] text-red-600 dark:text-red-400">{chatError}</p>}
            {siteSettings?.chatEnabled === false && !user?.isAdmin ? (
              <div className="w-full py-2 px-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-300 text-center">
                Public chatroom is paused by Admin. Support tab remains open.
              </div>
            ) : user ? (
              user.canChat ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={280}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Message player chat..."
                    className="flex-1 bg-white dark:bg-[#18171A] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={sending || !text.trim()}
                    className="p-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer shrink-0"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onGoToWallet}
                  className="w-full py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#18171A] dark:hover:bg-white/[0.06] border border-slate-300 dark:border-white/[0.1] text-xs text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
                >
                  Deposit or fund wallet to unlock chat messaging
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={onRequireAuth}
                className="w-full py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#18171A] dark:hover:bg-white/[0.06] border border-slate-300 dark:border-white/[0.1] text-xs text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white cursor-pointer"
              >
                Sign in with a funded wallet to chat
              </button>
            )}
          </form>
        </>
      ) : (
        /* Private 1-on-1 Support Chat Box */
        <div className="flex-1 flex flex-col min-h-0">
          {!user ? (
            <div className="flex-1 flex flex-col items-center justify-center p-5 text-center gap-3">
              <Headphones className="w-8 h-8 text-yellow-600 dark:text-yellow-400" />
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Direct Support Chat</div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Sign in to message Admin &amp; Support privately about deposits, withdrawals, or
                your account, or reach our Live Support desk directly on Telegram.
              </p>
              <div className="flex flex-col w-full max-w-[220px] gap-2">
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="w-full px-4 py-2 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Sign In to Chat
                </button>
                <a
                  href={
                    siteSettings?.telegramUrl?.startsWith('https://')
                      ? siteSettings.telegramUrl
                      : 'https://t.me/Hourdrop'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Live Support</span>
                  <ExternalLink className="w-3 h-3 opacity-85" />
                </a>
              </div>
            </div>
          ) : (
            <>
              {user.isAdmin ? (
                <div className="px-3 py-2 bg-slate-50 dark:bg-[#111113] border-b border-slate-200 dark:border-amber-500/[0.14] space-y-2 shrink-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-yellow-700 dark:text-yellow-300">Direct Player Chat</span>
                    <div className="flex items-center gap-2">
                      <a
                        href={
                          siteSettings?.telegramUrl?.startsWith('https://')
                            ? siteSettings.telegramUrl
                            : 'https://t.me/Hourdrop'
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        Live Support <ExternalLink className="w-3 h-3" />
                      </a>
                      {onOpenAdminPersonalChat && (
                        <button
                          type="button"
                          onClick={() => onOpenAdminPersonalChat(selectedAdminUserId)}
                          className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Open Full Inbox
                        </button>
                      )}
                    </div>
                  </div>
                  <select
                    value={selectedAdminUserId}
                    onChange={(e) => setSelectedAdminUserId(e.target.value)}
                    className="w-full bg-white dark:bg-[#18171A] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  >
                    {safeAdminThreads.map((t) => (
                      <option key={t.userId} value={t.userId}>
                        {t.username} {t.unreadCount > 0 ? `(${t.unreadCount} new)` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="px-3 py-2 bg-slate-50 dark:bg-[#111113] border-b border-slate-200 dark:border-amber-500/[0.14] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 text-xs min-w-0">
                    <Shield className="w-3.5 h-3.5 text-yellow-600 dark:text-yellow-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-white truncate">Personal Box · ADMIN</span>
                  </div>
                  <a
                    href={
                      siteSettings?.telegramUrl?.startsWith('https://')
                        ? siteSettings.telegramUrl
                        : 'https://t.me/Hourdrop'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[10px] font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap transition-colors shrink-0"
                  >
                    <Headphones className="w-3 h-3" />
                    <span>Live Support</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {activeSupportFeed.length === 0 ? (
                  <div className="text-center text-xs text-slate-500 dark:text-slate-400 py-8 px-3">
                    {user.isAdmin
                      ? 'No personal messages with this player yet. Send a direct message below.'
                      : 'Need help with a deposit, withdrawal, or bonus? Send a private message to ADMIN Support.'}
                  </div>
                ) : (
                  activeSupportFeed.map((m) => {
                    const isMine = user.isAdmin
                      ? m.senderRole === 'admin'
                      : m.senderRole === 'user';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] px-3 py-2 rounded-xl text-xs leading-relaxed border ${
                            m.senderRole === 'admin'
                              ? 'bg-yellow-400/15 border-yellow-400/40 text-slate-800 dark:text-slate-100'
                              : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-amber-500/[0.14] text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <span
                              className={`text-[10px] font-mono font-semibold ${
                                m.senderRole === 'admin' ? 'text-yellow-700 dark:text-yellow-300' : 'text-blue-600 dark:text-blue-400'
                              }`}
                            >
                              {m.senderRole === 'admin' ? 'ADMIN Support' : m.username}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500">
                              {new Date(m.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="break-words">{m.text}</p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={supportEndRef} />
              </div>

              <form
                onSubmit={handleSendSupport}
                className="p-3 border-t border-slate-200 dark:border-amber-500/[0.14] bg-slate-50/80 dark:bg-[#111113] shrink-0 space-y-1.5"
              >
                {supportError && <p className="text-[11px] text-red-600 dark:text-red-400">{supportError}</p>}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={500}
                    value={supportInput}
                    onChange={(e) => setSupportInput(e.target.value)}
                    placeholder={
                      user.isAdmin
                        ? `Message ${selectedAdminThread?.username || 'player'}...`
                        : 'Message Support privately...'
                    }
                    className="flex-1 bg-white dark:bg-[#18171A] border border-slate-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-yellow-400"
                  />
                  <button
                    type="submit"
                    disabled={supportSending || !supportInput.trim()}
                    className="p-2 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 disabled:opacity-40 cursor-pointer shrink-0"
                    aria-label="Send support message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      )}
    </aside>
  );

  return (
    <>
      {/* Desktop docked sidebar */}
      {desktopOpen && (
        <div className="hidden lg:block w-[300px] xl:w-[320px] 2xl:w-[340px] shrink-0 h-[calc(100dvh-59px)] sticky top-[59px]">
          {content}
        </div>
      )}

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end bg-slate-900/50 dark:bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-sm h-full">{content}</div>
        </div>
      )}
    </>
  );
}
