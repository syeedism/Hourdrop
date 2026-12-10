import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownUp,
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  Bot,
  Check,
  CloudRain,
  Coins,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Gift,
  HelpCircle,
  History,
  Image as ImageIcon,
  KeyRound,
  Megaphone,
  MessageCircle,
  MessageSquarePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  Shield,
  Sliders,
  Sparkles,
  Ticket,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  downloadAllUsersStatsImage,
  downloadAllUsersStatsPdf,
  downloadUserStatsImage,
  downloadUserStatsPdf,
} from '../lib/exportUserReport';
import {
  getPhoneNotificationPermission,
  isPhoneAlertsEnabledPref,
  isPhoneNotificationSupported,
  requestPhoneNotificationPermission,
  sendAdminPhoneNotification,
  setPhoneAlertsEnabledPref,
} from '../lib/phoneNotify';
import type {
  AdminAuditLog,
  AdminSupportThread,
  AdminUserDetailResponse,
  AdminUserRow,
  AdminWalletRequestRow,
  BotUserRow,
  CashCodeRecord,
  CoinDropRecord,
  DepositCurrencyConfig,
  KycStatus,
  PromoBannerConfig,
  RainConfig,
  SupportMessage,
  TransactionRecord,
  TriviaDropRecord,
  WalletType,
} from '../types';
import { CurrencyBadge, formatCryptoAmount, formatUsd, NetworkLabel } from './CryptoIcon';
import { PlayerAvatar } from './PlayerAvatar';

interface AdminConsoleViewProps {
  queueRefreshTick?: number;
  latestSupportMessage?: SupportMessage | null;
  focusPersonalChatUserId?: string | null;
  onConsumeFocusPersonalChat?: () => void;
  onConfigUpdated: (cfg: RainConfig) => void;
  onPromosUpdated?: (banners: PromoBannerConfig[]) => void;
  onDepositCurrenciesUpdated?: (currencies: DepositCurrencyConfig[]) => void;
  onDataSynced?: (snapshot: {
    rainConfig: RainConfig;
    promoBanners: PromoBannerConfig[];
    depositCurrencies?: DepositCurrencyConfig[];
    cashCodes?: CashCodeRecord[];
    bots: BotUserRow[];
    users: AdminUserRow[];
    transactions: TransactionRecord[];
  }) => void;
}

type AdminTab = 'requests' | 'history' | 'users' | 'chat' | 'platform';
type ChatSubTab = 'studio' | 'inbox';
type PlatformSubTab =
  | 'balance_rain'
  | 'wager_rain'
  | 'cash_codes'
  | 'currencies'
  | 'banners'
  | 'bots';

interface AdminAllTxRow extends TransactionRecord {
  status: 'pending' | 'approved' | 'rejected';
  username: string;
  email: string;
}

const TRIVIA_PRESETS = [
  {
    label: 'USDT Peg',
    question: 'What US Dollar value is 1 USDT designed to track 1:1?',
    answer: '1',
    hint: 'Single digit number',
  },
  {
    label: 'Wager Rain Min Odd',
    question: 'What is the minimum bet multiplier required to qualify for Wager Rain?',
    answer: '1.2x',
    hint: 'Starts with 1.2...',
  },
  {
    label: 'ERC20 Gas Token',
    question: 'Which cryptocurrency pays gas fees on the Ethereum ERC20 network?',
    answer: 'ETH',
    hint: '3-letter ticker',
  },
  {
    label: 'BEP20 Chain',
    question: 'Which network uses the BEP20 token standard for USDT deposits?',
    answer: 'BSC',
    hint: 'BNB Smart Chain (3 letters)',
  },
];

export function AdminConsoleView({
  queueRefreshTick = 0,
  latestSupportMessage = null,
  focusPersonalChatUserId = null,
  onConsumeFocusPersonalChat,
  onConfigUpdated,
  onPromosUpdated,
  onDepositCurrenciesUpdated,
  onDataSynced,
}: AdminConsoleViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('requests');
  const [chatSubTab, setChatSubTab] = useState<ChatSubTab>('studio');
  const [platformSubTab, setPlatformSubTab] = useState<PlatformSubTab>('balance_rain');
  const [mobileThreadView, setMobileThreadView] = useState(false);

  // Phone Push Notification Preferences
  const [phonePermission, setPhonePermission] = useState<NotificationPermission | 'unsupported'>(
    () => getPhoneNotificationPermission()
  );
  const [phoneAlertsEnabled, setPhoneAlertsEnabled] = useState<boolean>(() =>
    isPhoneAlertsEnabledPref()
  );
  const [phoneStatusMsg, setPhoneStatusMsg] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [metrics, setMetrics] = useState({
    totalUsers: 0,
    totalDepositsUsd: 0,
    activeRainEligibleCount: 0,
    kycVerifiedCount: 0,
    twoFactorCount: 0,
    pendingRequestsCount: 0,
    supportUnreadCount: 0,
  });
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [walletRequests, setWalletRequests] = useState<AdminWalletRequestRow[]>([]);
  const [allTransactions, setAllTransactions] = useState<AdminAllTxRow[]>([]);
  const [requestFilter, setRequestFilter] = useState<
    'pending' | 'pending_deposits' | 'pending_withdrawals' | 'all'
  >('pending');
  const [bots, setBots] = useState<BotUserRow[]>([]);
  const [promoBanners, setPromoBanners] = useState<PromoBannerConfig[]>([]);
  const [depositCurrencies, setDepositCurrencies] = useState<DepositCurrencyConfig[]>([]);
  const [cashCodes, setCashCodes] = useState<CashCodeRecord[]>([]);
  const [coinDrops, setCoinDrops] = useState<CoinDropRecord[]>([]);
  const [triviaDrops, setTriviaDrops] = useState<TriviaDropRecord[]>([]);
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  // Full history filters
  const [historyTypeFilter, setHistoryTypeFilter] = useState<string>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('all');
  const [historyChainFilter, setHistoryChainFilter] = useState<string>('all');
  const [historySearch, setHistorySearch] = useState('');

  // Config editor state (Balance Rain USDT)
  const [rewardPercent, setRewardPercent] = useState('0.3');
  const [minBalanceUsd, setMinBalanceUsd] = useState('0.10');
  const [maxClaimUsd, setMaxClaimUsd] = useState('1.00');
  const [dropIntervalMinutes, setDropIntervalMinutes] = useState('60');
  const [claimWindowMinutes, setClaimWindowMinutes] = useState('5');
  const [autoRainEnabled, setAutoRainEnabled] = useState(true);
  const [configMsg, setConfigMsg] = useState('');
  const [triggering, setTriggering] = useState(false);

  // Wager-Based Rain config state
  const [wagerRainEnabled, setWagerRainEnabled] = useState(true);
  const [wagerRainPotUsd, setWagerRainPotUsd] = useState('5.00');
  const [wagerRainMinWagerUsd, setWagerRainMinWagerUsd] = useState('1000');
  const [wagerRainMinOdd, setWagerRainMinOdd] = useState('1.20');
  const [wagerRainLookbackDays, setWagerRainLookbackDays] = useState('7');
  const [wagerRainIntervalMinutes, setWagerRainIntervalMinutes] = useState('60');
  const [wagerRainJoinWindowMinutes, setWagerRainJoinWindowMinutes] = useState('5');
  const [wagerRainMsg, setWagerRainMsg] = useState('');
  const [wagerTriggering, setWagerTriggering] = useState(false);

  // Admin Cash Codes Manager state
  const [ccCode, setCcCode] = useState('');
  const [ccAmount, setCcAmount] = useState('5.00');
  const [ccMaxUses, setCcMaxUses] = useState('25');
  const [ccWagerMultiplier, setCcWagerMultiplier] = useState('0');
  const [ccExpiresInHours, setCcExpiresInHours] = useState('');
  const [ccNote, setCcNote] = useState('');
  const [ccSaving, setCcSaving] = useState(false);
  const [ccMsg, setCcMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ccCopiedId, setCcCopiedId] = useState<string | null>(null);
  const [ccExpandedId, setCcExpandedId] = useState<string | null>(null);

  // Bot creation & editing state
  const [botUsername, setBotUsername] = useState('');
  const [botRainUsd, setBotRainUsd] = useState('0.50');
  const [botChatEnabled, setBotChatEnabled] = useState(true);
  const [botRainEnabled, setBotRainEnabled] = useState(true);
  const [botPhrasesInput, setBotPhrasesInput] = useState('');
  const [botRainDrafts, setBotRainDrafts] = useState<Record<string, string>>({});
  const [botMsg, setBotMsg] = useState('');
  const [botSaving, setBotSaving] = useState(false);

  // User balance modal state (Main USDT vs Bonus Credits)
  const [adjustTarget, setAdjustTarget] = useState<AdminUserRow | null>(null);
  const [adjustWalletType, setAdjustWalletType] = useState<WalletType>('bonus');
  const [adjustMode, setAdjustMode] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState('50');
  const [adjustWagerUsd, setAdjustWagerUsd] = useState('0');
  const [adjustReason, setAdjustReason] = useState('');
  const [actionError, setActionError] = useState('');

  // Tip player modal state
  const [tipTarget, setTipTarget] = useState<AdminUserRow | null>(null);
  const [tipAmount, setTipAmount] = useState('5.00');
  const [tipNote, setTipNote] = useState('');
  const [tipSaving, setTipSaving] = useState(false);
  const [tipFeedback, setTipFeedback] = useState('');

  // User details inspector & export state
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [userDetails, setUserDetails] = useState<AdminUserDetailResponse | null>(null);
  const [exportBusyId, setExportBusyId] = useState<string | null>(null);

  // Personal 1-on-1 chat inbox state
  const [threads, setThreads] = useState<AdminSupportThread[]>([]);
  const [selectedChatUserId, setSelectedChatUserId] = useState<string>('');
  const [chatSearch, setChatSearch] = useState('');
  const [chatReplyText, setChatReplyText] = useState('');
  const [chatReplyBusy, setChatReplyBusy] = useState(false);
  const [chatReplyError, setChatReplyError] = useState('');

  // Public Chat Studio state (Coin Drop, Trivia, Notice Post)
  const [cdTitle, setCdTitle] = useState('Flash Coin Drop');
  const [cdPot, setCdPot] = useState('10');
  const [cdMaxParticipants, setCdMaxParticipants] = useState('20');
  const [cdDuration, setCdDuration] = useState('5');
  const [cdMinBalance, setCdMinBalance] = useState('0');
  const [cdMinWager, setCdMinWager] = useState('0');
  const [cdLookbackDays, setCdLookbackDays] = useState('7');
  const [cdMinOdd, setCdMinOdd] = useState('1.20');
  const [cdWagerMult, setCdWagerMult] = useState('0');
  const [cdSaving, setCdSaving] = useState(false);
  const [cdMsg, setCdMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [trQuestion, setTrQuestion] = useState('');
  const [trAnswer, setTrAnswer] = useState('');
  const [trHint, setTrHint] = useState('');
  const [trReward, setTrReward] = useState('2.50');
  const [trMaxWinners, setTrMaxWinners] = useState('1');
  const [trWagerMult, setTrWagerMult] = useState('0');
  const [trDuration, setTrDuration] = useState('10');
  const [trSaving, setTrSaving] = useState(false);
  const [trMsg, setTrMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [ntTitle, setNtTitle] = useState('');
  const [ntBody, setNtBody] = useState('');
  const [ntCategory, setNtCategory] = useState<'info' | 'promo' | 'maintenance' | 'alert'>('promo');
  const [ntPinToTop, setNtPinToTop] = useState(true);
  const [ntCtaLabel, setNtCtaLabel] = useState('');
  const [ntCtaTarget, setNtCtaTarget] = useState<'wallet' | 'rain' | 'games'>('wallet');
  const [ntSaving, setNtSaving] = useState(false);
  const [ntMsg, setNtMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Homepage Multi-Banner manager state
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [promoEnabled, setPromoEnabled] = useState(true);
  const [promoBadge, setPromoBadge] = useState('DEPOSIT BONUS');
  const [promoTitle, setPromoTitle] = useState('');
  const [promoSubtitle, setPromoSubtitle] = useState('');
  const [promoCtaText, setPromoCtaText] = useState('Deposit Now');
  const [promoCtaTarget, setPromoCtaTarget] = useState<'wallet' | 'rain' | 'games'>('wallet');
  const [promoAccent, setPromoAccent] = useState<'aurora' | 'emerald' | 'amber'>('aurora');
  const [promoMsg, setPromoMsg] = useState('');
  const [promoSaving, setPromoSaving] = useState(false);

  // Individual deposit address modal state (ERC20 & BEP20)
  const [addressTarget, setAddressTarget] = useState<AdminUserRow | null>(null);
  const [editErc20Addr, setEditErc20Addr] = useState('');
  const [editBep20Addr, setEditBep20Addr] = useState('');
  const [addressMsg, setAddressMsg] = useState('');
  const [addressSaving, setAddressSaving] = useState(false);

  // Deposit Currencies manager state
  const [editingCurrencyId, setEditingCurrencyId] = useState<string | null>(null);
  const [editingCurrencyIsDefault, setEditingCurrencyIsDefault] = useState(false);
  const [curSymbol, setCurSymbol] = useState('');
  const [curName, setCurName] = useState('');
  const [curNetwork, setCurNetwork] = useState('');
  const [curAddress, setCurAddress] = useState('');
  const [curUsdRate, setCurUsdRate] = useState('1');
  const [curMinDepositUsd, setCurMinDepositUsd] = useState('1');
  const [curEnabled, setCurEnabled] = useState(true);
  const [curSaving, setCurSaving] = useState(false);
  const [curMsg, setCurMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Deposit / withdrawal review modal state
  const [reviewTarget, setReviewTarget] = useState<{
    tx: AdminWalletRequestRow;
    decision: 'approve' | 'reject';
  } | null>(null);
  const [reviewTxHash, setReviewTxHash] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [scanningOnchain, setScanningOnchain] = useState(false);
  const [onchainScanMsg, setOnchainScanMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const fetchOverview = useCallback(async () => {
    setError('');
    try {
      const res = await apiRequest<{
        metrics: typeof metrics;
        users: AdminUserRow[];
        walletRequests: AdminWalletRequestRow[];
        allTransactions?: AdminAllTxRow[];
        bots: BotUserRow[];
        rainConfig: RainConfig;
        promoBanners?: PromoBannerConfig[];
        depositCurrencies?: DepositCurrencyConfig[];
        cashCodes?: CashCodeRecord[];
        coinDrops?: CoinDropRecord[];
        triviaDrops?: TriviaDropRecord[];
        adminLogs: AdminAuditLog[];
      }>('/api/admin/overview');
      setMetrics(res.metrics);
      setUsers(res.users);
      setWalletRequests(res.walletRequests || []);
      const txRows = res.allTransactions || res.walletRequests || [];
      setAllTransactions(txRows);
      setBots(res.bots || []);
      const drafts: Record<string, string> = {};
      for (const b of res.bots || []) {
        drafts[b.id] = String(b.rainAmountUsd);
      }
      setBotRainDrafts(drafts);
      setLogs(res.adminLogs);

      setRewardPercent(String(res.rainConfig.rewardPercent));
      setMinBalanceUsd(String(res.rainConfig.minBalanceUsd));
      setMaxClaimUsd(String(res.rainConfig.maxClaimUsd ?? 1));
      setDropIntervalMinutes(String(res.rainConfig.dropIntervalMinutes));
      setClaimWindowMinutes(String(res.rainConfig.claimWindowMinutes));
      setAutoRainEnabled(res.rainConfig.autoRainEnabled);

      setWagerRainEnabled(res.rainConfig.wagerRainEnabled ?? true);
      setWagerRainPotUsd(String(res.rainConfig.wagerRainPotUsd ?? 5));
      setWagerRainMinWagerUsd(String(res.rainConfig.wagerRainMinWagerUsd ?? 1000));
      setWagerRainMinOdd(String(res.rainConfig.wagerRainMinOdd ?? 1.2));
      setWagerRainLookbackDays(String(res.rainConfig.wagerRainLookbackDays ?? 7));
      setWagerRainIntervalMinutes(String(res.rainConfig.wagerRainIntervalMinutes ?? 60));
      setWagerRainJoinWindowMinutes(String(res.rainConfig.wagerRainJoinWindowMinutes ?? 5));
      onConfigUpdated(res.rainConfig);

      const banners = Array.isArray(res.promoBanners) ? res.promoBanners : [];
      if (Array.isArray(res.promoBanners)) {
        setPromoBanners(banners);
        onPromosUpdated?.(banners);
      }

      const currencies = Array.isArray(res.depositCurrencies) ? res.depositCurrencies : [];
      if (Array.isArray(res.depositCurrencies)) {
        setDepositCurrencies(currencies);
        onDepositCurrenciesUpdated?.(currencies);
      }

      const codes = Array.isArray(res.cashCodes) ? res.cashCodes : [];
      if (Array.isArray(res.cashCodes)) {
        setCashCodes(codes);
      }
      if (Array.isArray(res.coinDrops)) {
        setCoinDrops(res.coinDrops);
      }
      if (Array.isArray(res.triviaDrops)) {
        setTriviaDrops(res.triviaDrops);
      }

      onDataSynced?.({
        rainConfig: res.rainConfig,
        promoBanners: banners,
        depositCurrencies: currencies,
        cashCodes: codes,
        bots: res.bots || [],
        users: res.users || [],
        transactions: txRows,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, [onConfigUpdated, onPromosUpdated, onDepositCurrenciesUpdated, onDataSynced]);

  const fetchSupportThreads = useCallback(async () => {
    try {
      const res = await apiRequest<{ threads: AdminSupportThread[] }>('/api/admin/support/threads');
      setThreads(res.threads || []);
      setSelectedChatUserId((prev) => {
        if (prev && res.threads.some((t) => t.userId === prev)) return prev;
        return res.threads[0]?.userId || '';
      });
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
    void fetchSupportThreads();
  }, [queueRefreshTick, fetchOverview, fetchSupportThreads]);

  useEffect(() => {
    if (!latestSupportMessage) return;
    void fetchSupportThreads();
    if (activeTab === 'chat' && selectedChatUserId === latestSupportMessage.userId) {
      void apiRequest(`/api/admin/support/${latestSupportMessage.userId}/read`, {
        method: 'POST',
      }).catch(() => {});
    }
  }, [latestSupportMessage, activeTab, selectedChatUserId, fetchSupportThreads]);

  useEffect(() => {
    if (focusPersonalChatUserId) {
      setActiveTab('chat');
      setChatSubTab('inbox');
      setMobileThreadView(true);
      setSelectedChatUserId(focusPersonalChatUserId);
      void apiRequest(`/api/admin/support/${focusPersonalChatUserId}/read`, { method: 'POST' })
        .then(() => fetchSupportThreads())
        .catch(() => {});
      onConsumeFocusPersonalChat?.();
    }
  }, [focusPersonalChatUserId, onConsumeFocusPersonalChat, fetchSupportThreads]);

  const openUserDetails = async (userId: string) => {
    setDetailTargetId(userId);
    setDetailLoading(true);
    setDetailError('');
    setUserDetails(null);
    try {
      const res = await apiRequest<AdminUserDetailResponse>(`/api/admin/users/${userId}/details`);
      setUserDetails(res);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Failed to load user details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleExportUser = async (userId: string, format: 'png' | 'pdf') => {
    setExportBusyId(`${userId}:${format}`);
    setError('');
    try {
      const details =
        userDetails && userDetails.user.id === userId
          ? userDetails
          : await apiRequest<AdminUserDetailResponse>(`/api/admin/users/${userId}/details`);
      if (format === 'png') {
        await downloadUserStatsImage(details);
      } else {
        downloadUserStatsPdf(details);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export user statistics.');
    } finally {
      setExportBusyId(null);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigMsg('');
    const totalDur = Math.max(1, Math.round(Number(dropIntervalMinutes) || 60));
    const joinDur = Math.min(totalDur, Math.max(1, Math.round(Number(claimWindowMinutes) || 5)));
    try {
      const res = await apiRequest<{ rainConfig: RainConfig }>('/api/admin/config', {
        method: 'POST',
        body: JSON.stringify({
          rewardPercent: Number(rewardPercent),
          minBalanceUsd: Number(minBalanceUsd),
          maxClaimUsd: Number(maxClaimUsd),
          dropIntervalMinutes: totalDur,
          claimWindowMinutes: joinDur,
          autoRainEnabled,
        }),
      });
      setDropIntervalMinutes(String(res.rainConfig.dropIntervalMinutes));
      setClaimWindowMinutes(String(res.rainConfig.claimWindowMinutes));
      onConfigUpdated(res.rainConfig);
      setConfigMsg('Configuration saved and applied live.');
      void fetchOverview();
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : 'Failed to save configuration.');
    }
  };

  const handleCreateBot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBotMsg('');
    setBotSaving(true);
    try {
      const customPhrases = botPhrasesInput
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      await apiRequest('/api/admin/bots', {
        method: 'POST',
        body: JSON.stringify({
          username: botUsername,
          rainAmountUsd: Number(botRainUsd),
          chatEnabled: botChatEnabled,
          rainEnabled: botRainEnabled,
          customPhrases: customPhrases.length > 0 ? customPhrases : undefined,
        }),
      });
      setBotUsername('');
      setBotPhrasesInput('');
      setBotMsg('Bot user created and activated.');
      void fetchOverview();
    } catch (err) {
      setBotMsg(err instanceof Error ? err.message : 'Failed to create bot user.');
    } finally {
      setBotSaving(false);
    }
  };

  const handleUpdateBot = async (bot: BotUserRow, updates: Partial<BotUserRow>) => {
    setBotMsg('');
    try {
      await apiRequest(`/api/admin/bots/${bot.id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      setBotMsg(`Updated bot ${bot.username}.`);
      void fetchOverview();
    } catch (err) {
      setBotMsg(err instanceof Error ? err.message : 'Failed to update bot.');
    }
  };

  const handleTriggerBotChat = async (bot: BotUserRow) => {
    setBotMsg('');
    try {
      await apiRequest(`/api/admin/bots/${bot.id}/chat`, { method: 'POST', body: JSON.stringify({}) });
      setBotMsg(`${bot.username} posted a random chat message.`);
      void fetchOverview();
    } catch (err) {
      setBotMsg(err instanceof Error ? err.message : 'Failed to post bot chat.');
    }
  };

  const handleTriggerBotRain = async (bot: BotUserRow) => {
    setBotMsg('');
    try {
      await apiRequest(`/api/admin/bots/${bot.id}/rain`, { method: 'POST' });
      setBotMsg(`${bot.username} joined the active rain round ($${bot.rainAmountUsd.toFixed(2)} USD payout at drop).`);
      void fetchOverview();
    } catch (err) {
      setBotMsg(err instanceof Error ? err.message : 'Failed to join rain for bot.');
    }
  };

  const handleDeleteBot = async (bot: BotUserRow) => {
    setBotMsg('');
    try {
      await apiRequest(`/api/admin/bots/${bot.id}`, { method: 'DELETE' });
      setBotMsg(`Deleted bot ${bot.username}.`);
      void fetchOverview();
    } catch (err) {
      setBotMsg(err instanceof Error ? err.message : 'Failed to delete bot.');
    }
  };

  const resetBannerForm = () => {
    setEditingBannerId(null);
    setPromoEnabled(true);
    setPromoBadge('DEPOSIT BONUS');
    setPromoTitle('');
    setPromoSubtitle('');
    setPromoCtaText('Deposit Now');
    setPromoCtaTarget('wallet');
    setPromoAccent('aurora');
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoMsg('');
    setPromoSaving(true);
    try {
      const payload = {
        enabled: promoEnabled,
        badge: promoBadge,
        title: promoTitle,
        subtitle: promoSubtitle,
        ctaText: promoCtaText,
        ctaTarget: promoCtaTarget,
        accentColor: promoAccent,
      };
      const res = editingBannerId
        ? await apiRequest<{ promoBanners: PromoBannerConfig[] }>(
            `/api/admin/promo-banners/${editingBannerId}`,
            {
              method: 'PATCH',
              body: JSON.stringify(payload),
            }
          )
        : await apiRequest<{ promoBanners: PromoBannerConfig[] }>('/api/admin/promo-banners', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      setPromoBanners(res.promoBanners);
      onPromosUpdated?.(res.promoBanners);
      setPromoMsg(
        editingBannerId ? 'Promotional banner updated live.' : 'New promotional banner added live.'
      );
      resetBannerForm();
      void fetchOverview();
    } catch (err) {
      setPromoMsg(err instanceof Error ? err.message : 'Failed to save promotional banner.');
    } finally {
      setPromoSaving(false);
    }
  };

  const handleToggleBanner = async (b: PromoBannerConfig) => {
    setPromoMsg('');
    try {
      const res = await apiRequest<{ promoBanners: PromoBannerConfig[] }>(
        `/api/admin/promo-banners/${b.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ enabled: !b.enabled }),
        }
      );
      setPromoBanners(res.promoBanners);
      onPromosUpdated?.(res.promoBanners);
      setPromoMsg(`Banner "${b.title}" ${!b.enabled ? 'shown' : 'hidden'}.`);
      void fetchOverview();
    } catch (err) {
      setPromoMsg(err instanceof Error ? err.message : 'Failed to toggle banner.');
    }
  };

  const handleDeleteBanner = async (b: PromoBannerConfig) => {
    setPromoMsg('');
    try {
      const res = await apiRequest<{ promoBanners: PromoBannerConfig[] }>(
        `/api/admin/promo-banners/${b.id}`,
        { method: 'DELETE' }
      );
      setPromoBanners(res.promoBanners);
      onPromosUpdated?.(res.promoBanners);
      if (editingBannerId === b.id) resetBannerForm();
      setPromoMsg(`Deleted banner "${b.title}".`);
      void fetchOverview();
    } catch (err) {
      setPromoMsg(err instanceof Error ? err.message : 'Failed to delete banner.');
    }
  };

  const resetCurrencyForm = () => {
    setEditingCurrencyId(null);
    setEditingCurrencyIsDefault(false);
    setCurSymbol('');
    setCurName('');
    setCurNetwork('');
    setCurAddress('');
    setCurUsdRate('1');
    setCurMinDepositUsd('1');
    setCurEnabled(true);
  };

  const handleSaveDepositCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    setCurMsg(null);
    setCurSaving(true);
    try {
      const payload = {
        symbol: curSymbol.trim().toUpperCase(),
        name: curName.trim() || curSymbol.trim().toUpperCase(),
        network: curNetwork.trim(),
        address: curAddress.trim(),
        usdRate: Number(curUsdRate),
        minDepositUsd: Number(curMinDepositUsd),
        enabled: curEnabled,
      };
      const res = editingCurrencyId
        ? await apiRequest<{ depositCurrencies: DepositCurrencyConfig[] }>(
            `/api/admin/deposit-currencies/${editingCurrencyId}`,
            { method: 'PATCH', body: JSON.stringify(payload) }
          )
        : await apiRequest<{ depositCurrencies: DepositCurrencyConfig[] }>(
            '/api/admin/deposit-currencies',
            { method: 'POST', body: JSON.stringify(payload) }
          );
      setDepositCurrencies(res.depositCurrencies);
      onDepositCurrenciesUpdated?.(res.depositCurrencies);
      setCurMsg({
        ok: true,
        text: editingCurrencyId
          ? 'Deposit currency updated live on user Wallet interface.'
          : 'New deposit currency added live to user Wallet interface.',
      });
      resetCurrencyForm();
      void fetchOverview();
    } catch (err) {
      setCurMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save deposit currency.',
      });
    } finally {
      setCurSaving(false);
    }
  };

  const handleToggleDepositCurrency = async (c: DepositCurrencyConfig) => {
    setCurMsg(null);
    try {
      const res = await apiRequest<{ depositCurrencies: DepositCurrencyConfig[] }>(
        `/api/admin/deposit-currencies/${c.id}`,
        { method: 'PATCH', body: JSON.stringify({ enabled: !c.enabled }) }
      );
      setDepositCurrencies(res.depositCurrencies);
      onDepositCurrenciesUpdated?.(res.depositCurrencies);
      setCurMsg({
        ok: true,
        text: `${c.symbol} (${c.network}) ${!c.enabled ? 'enabled' : 'hidden'} on user deposit page.`,
      });
      void fetchOverview();
    } catch (err) {
      setCurMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to toggle deposit currency.',
      });
    }
  };

  const handleDeleteDepositCurrency = async (c: DepositCurrencyConfig) => {
    setCurMsg(null);
    try {
      const res = await apiRequest<{ depositCurrencies: DepositCurrencyConfig[] }>(
        `/api/admin/deposit-currencies/${c.id}`,
        { method: 'DELETE' }
      );
      setDepositCurrencies(res.depositCurrencies);
      onDepositCurrenciesUpdated?.(res.depositCurrencies);
      if (editingCurrencyId === c.id) resetCurrencyForm();
      setCurMsg({
        ok: true,
        text: `Removed ${c.symbol} (${c.network}) from deposit currencies.`,
      });
      void fetchOverview();
    } catch (err) {
      setCurMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to delete deposit currency.',
      });
    }
  };

  const handleTriggerRain = async (windowMinutes?: number) => {
    setTriggering(true);
    setConfigMsg('');
    try {
      await apiRequest('/api/admin/rain/trigger', {
        method: 'POST',
        body: JSON.stringify(windowMinutes ? { windowMinutes } : {}),
      });
      setConfigMsg(
        windowMinutes
          ? `New ${windowMinutes}-minute rain join window is now live!`
          : 'New rain round started live and announced by Rainbot.'
      );
      void fetchOverview();
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : 'Failed to trigger rain.');
    } finally {
      setTriggering(false);
    }
  };

  const handleCloseRain = async () => {
    setTriggering(true);
    setConfigMsg('');
    try {
      const res = await apiRequest<{ round: { roundId: string; claims: unknown[]; totalUsdDistributed: number } }>(
        '/api/admin/rain/close',
        { method: 'POST', body: JSON.stringify({ rainType: 'balance' }) }
      );
      setConfigMsg(
        `Settled Balance Rain ${res.round.roundId}: ${res.round.claims.length} joiner(s) paid ($${res.round.totalUsdDistributed.toFixed(4)} USDT).`
      );
      void fetchOverview();
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : 'Failed to close rain round.');
    } finally {
      setTriggering(false);
    }
  };

  const handleSaveWagerRainConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setWagerRainMsg('');
    const totalDur = Math.max(1, Math.round(Number(wagerRainIntervalMinutes) || 60));
    const joinDur = Math.min(totalDur, Math.max(1, Math.round(Number(wagerRainJoinWindowMinutes) || 5)));
    try {
      const res = await apiRequest<{ rainConfig: RainConfig }>('/api/admin/config', {
        method: 'POST',
        body: JSON.stringify({
          wagerRainEnabled,
          wagerRainPotUsd: Number(wagerRainPotUsd),
          wagerRainMinWagerUsd: Number(wagerRainMinWagerUsd),
          wagerRainMinOdd: Number(wagerRainMinOdd),
          wagerRainLookbackDays: Math.max(1, Math.round(Number(wagerRainLookbackDays) || 7)),
          wagerRainIntervalMinutes: totalDur,
          wagerRainJoinWindowMinutes: joinDur,
        }),
      });
      setWagerRainIntervalMinutes(String(res.rainConfig.wagerRainIntervalMinutes));
      setWagerRainJoinWindowMinutes(String(res.rainConfig.wagerRainJoinWindowMinutes));
      onConfigUpdated(res.rainConfig);
      setWagerRainMsg('Wager-Based Rain settings saved and applied live.');
      void fetchOverview();
    } catch (err) {
      setWagerRainMsg(err instanceof Error ? err.message : 'Failed to save Wager Rain settings.');
    }
  };

  const handleTriggerWagerRain = async (windowMinutes?: number) => {
    setWagerTriggering(true);
    setWagerRainMsg('');
    try {
      await apiRequest('/api/admin/rain/trigger', {
        method: 'POST',
        body: JSON.stringify({
          rainType: 'wager',
          ...(windowMinutes ? { windowMinutes } : {}),
        }),
      });
      setWagerRainMsg(
        windowMinutes
          ? `Wager Rain ${windowMinutes}m join window live (10–15 bots auto-joining)!`
          : 'New Wager Rain round started live!'
      );
      void fetchOverview();
    } catch (err) {
      setWagerRainMsg(err instanceof Error ? err.message : 'Failed to trigger Wager Rain.');
    } finally {
      setWagerTriggering(false);
    }
  };

  const handleCloseWagerRain = async () => {
    setWagerTriggering(true);
    setWagerRainMsg('');
    try {
      const res = await apiRequest<{ round: { roundId: string; claims: unknown[]; totalUsdDistributed: number } }>(
        '/api/admin/rain/close',
        { method: 'POST', body: JSON.stringify({ rainType: 'wager' }) }
      );
      setWagerRainMsg(
        `Settled Wager Rain ${res.round.roundId}: ${res.round.claims.length} joiner(s) split $${res.round.totalUsdDistributed.toFixed(4)} USDT.`
      );
      void fetchOverview();
    } catch (err) {
      setWagerRainMsg(err instanceof Error ? err.message : 'Failed to close Wager Rain round.');
    } finally {
      setWagerTriggering(false);
    }
  };

  const handleCreateCashCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCcMsg(null);
    setCcSaving(true);
    try {
      const res = await apiRequest<{ cashCode: CashCodeRecord; cashCodes: CashCodeRecord[] }>(
        '/api/admin/cash-codes',
        {
          method: 'POST',
          body: JSON.stringify({
            code: ccCode.trim() || undefined,
            amountUsdt: Number(ccAmount),
            maxUses: Math.max(1, Math.round(Number(ccMaxUses) || 1)),
            wagerMultiplier: Math.max(0, Number(ccWagerMultiplier) || 0),
            expiresInHours: ccExpiresInHours.trim() ? Number(ccExpiresInHours) : undefined,
            note: ccNote.trim() || undefined,
          }),
        }
      );
      setCashCodes(res.cashCodes);
      setCcCode('');
      setCcNote('');
      setCcExpiresInHours('');
      setCcMsg({
        ok: true,
        text: `Created cash code ${res.cashCode.code} ($${res.cashCode.amountUsdt.toFixed(2)} USDT · ${
          res.cashCode.wagerMultiplier === 0
            ? '0x No Wager -> Main Wallet'
            : `${res.cashCode.wagerMultiplier}x Wager -> Bonus Wallet`
        }).`,
      });
      void fetchOverview();
    } catch (err) {
      setCcMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to create cash code.',
      });
    } finally {
      setCcSaving(false);
    }
  };

  const handleToggleCashCode = async (cc: CashCodeRecord) => {
    setCcMsg(null);
    try {
      const res = await apiRequest<{ cashCodes: CashCodeRecord[] }>(
        `/api/admin/cash-codes/${cc.id}`,
        { method: 'PATCH', body: JSON.stringify({ enabled: !cc.enabled }) }
      );
      setCashCodes(res.cashCodes);
      setCcMsg({
        ok: true,
        text: `Cash code ${cc.code} ${!cc.enabled ? 'enabled' : 'paused'}.`,
      });
      void fetchOverview();
    } catch (err) {
      setCcMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to update cash code.',
      });
    }
  };

  const handleShareCashCode = async (cc: CashCodeRecord) => {
    setCcMsg(null);
    try {
      await apiRequest(`/api/admin/cash-codes/${cc.id}/share`, { method: 'POST' });
      setCcMsg({
        ok: true,
        text: `Shared ${cc.code} to public live chat for players to claim.`,
      });
    } catch (err) {
      setCcMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to share cash code.',
      });
    }
  };

  const handleDeleteCashCode = async (cc: CashCodeRecord) => {
    setCcMsg(null);
    try {
      const res = await apiRequest<{ cashCodes: CashCodeRecord[] }>(
        `/api/admin/cash-codes/${cc.id}`,
        { method: 'DELETE' }
      );
      setCashCodes(res.cashCodes);
      setCcMsg({ ok: true, text: `Deleted cash code ${cc.code}.` });
      void fetchOverview();
    } catch (err) {
      setCcMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to delete cash code.',
      });
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setActionError('');
    try {
      await apiRequest(`/api/admin/users/${adjustTarget.id}/balance`, {
        method: 'POST',
        body: JSON.stringify({
          walletType: adjustWalletType,
          mode: adjustMode,
          amount: Number(adjustAmount),
          requiredWagerUsd:
            adjustMode === 'credit' && (adjustWalletType === 'bonus' || adjustWalletType === 'rain')
              ? Number(adjustWagerUsd) || 0
              : 0,
          reason: adjustReason,
        }),
      });
      setAdjustTarget(null);
      setAdjustWagerUsd('0');
      setAdjustReason('');
      void fetchOverview();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Balance adjustment failed.');
    }
  };

  const handleSendTip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tipTarget) return;
    setTipFeedback('');
    setTipSaving(true);
    try {
      await apiRequest('/api/admin/tip', {
        method: 'POST',
        body: JSON.stringify({
          userId: tipTarget.id,
          amountUsdt: Number(tipAmount),
          note: tipNote.trim() || undefined,
        }),
      });
      setTipTarget(null);
      setTipNote('');
      void fetchOverview();
    } catch (err) {
      setTipFeedback(err instanceof Error ? err.message : 'Failed to tip player.');
    } finally {
      setTipSaving(false);
    }
  };

  const handleKycOverride = async (userRow: AdminUserRow, status: KycStatus) => {
    try {
      await apiRequest(`/api/admin/users/${userRow.id}/kyc`, {
        method: 'POST',
        body: JSON.stringify({ status, reason: `Admin set KYC to ${status}` }),
      });
      void fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KYC override failed.');
    }
  };

  const handleToggleSuspend = async (userRow: AdminUserRow) => {
    try {
      await apiRequest(`/api/admin/users/${userRow.id}/suspend`, {
        method: 'POST',
        body: JSON.stringify({
          suspended: !userRow.suspended,
          reason: !userRow.suspended ? 'Suspended by admin console' : 'Restored by admin console',
        }),
      });
      void fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suspend update failed.');
    }
  };

  const handleSaveAddresses = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addressTarget) return;
    setAddressMsg('');
    setAddressSaving(true);
    try {
      await apiRequest(`/api/admin/users/${addressTarget.id}/deposit-addresses`, {
        method: 'POST',
        body: JSON.stringify({
          erc20Address: editErc20Addr,
          bep20Address: editBep20Addr,
        }),
      });
      setAddressTarget(null);
      void fetchOverview();
    } catch (err) {
      setAddressMsg(err instanceof Error ? err.message : 'Failed to update deposit addresses.');
    } finally {
      setAddressSaving(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewError('');
    setReviewSaving(true);
    try {
      await apiRequest(`/api/admin/transactions/${reviewTarget.tx.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision: reviewTarget.decision,
          txHash: reviewTxHash.trim() || undefined,
          note: reviewNote.trim() || undefined,
        }),
      });
      setReviewTarget(null);
      setReviewTxHash('');
      setReviewNote('');
      void fetchOverview();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Unable to process request.');
    } finally {
      setReviewSaving(false);
    }
  };

  const handleSendPersonalReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChatUserId || !chatReplyText.trim() || chatReplyBusy) return;
    setChatReplyError('');
    setChatReplyBusy(true);
    try {
      await apiRequest(`/api/admin/support/${selectedChatUserId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ text: chatReplyText.trim() }),
      });
      setChatReplyText('');
      await fetchSupportThreads();
    } catch (err) {
      setChatReplyError(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setChatReplyBusy(false);
    }
  };

  const handleEnablePhoneAlerts = async () => {
    setPhoneStatusMsg('');
    const perm = await requestPhoneNotificationPermission();
    setPhonePermission(perm);
    if (perm === 'granted') {
      setPhoneAlertsEnabledPref(true);
      setPhoneAlertsEnabled(true);
      setPhoneStatusMsg('Phone alerts enabled! Deposit & withdrawal requests will notify this device.');
    } else if (perm === 'denied') {
      setPhoneStatusMsg('Notifications are blocked in browser site settings. Allow notifications to receive phone alerts.');
    } else if (perm === 'unsupported') {
      setPhoneStatusMsg('This browser does not support Web Push Notifications.');
    }
  };

  const handleTogglePhoneAlerts = () => {
    const next = !phoneAlertsEnabled;
    setPhoneAlertsEnabledPref(next);
    setPhoneAlertsEnabled(next);
    setPhoneStatusMsg(next ? 'Phone alerts unmuted for this device.' : 'Phone alerts muted on this device.');
  };

  const handleSendTestPhoneAlert = async () => {
    setPhoneStatusMsg('');
    if (phonePermission !== 'granted') {
      const perm = await requestPhoneNotificationPermission();
      setPhonePermission(perm);
      if (perm !== 'granted') {
        setPhoneStatusMsg('Enable browser notification permission first to test phone alerts.');
        return;
      }
    }
    setPhoneAlertsEnabledPref(true);
    setPhoneAlertsEnabled(true);
    const ok = await sendAdminPhoneNotification({
      title: 'Valence Admin Alert Ready',
      body: 'Deposit & withdrawal requests will trigger instant alerts on this phone.',
      tag: `valence-test-${Date.now()}`,
    });
    setPhoneStatusMsg(
      ok
        ? 'Test notification dispatched to your device notification shade.'
        : 'Alert could not fire — check OS/browser notification permissions.'
    );
  };

  const handleCreateCoinDrop = async (e: React.FormEvent) => {
    e.preventDefault();
    setCdMsg(null);
    setCdSaving(true);
    try {
      const res = await apiRequest<{ drop: CoinDropRecord }>('/api/admin/chat/coindrop', {
        method: 'POST',
        body: JSON.stringify({
          title: cdTitle.trim() || 'Flash Coin Drop',
          potUsdt: Number(cdPot),
          maxParticipants: Math.round(Number(cdMaxParticipants)),
          durationMinutes: Math.round(Number(cdDuration)),
          minBalanceUsd: Number(cdMinBalance) || 0,
          minWagerUsd: Number(cdMinWager) || 0,
          lookbackDays: Math.round(Number(cdLookbackDays)) || 7,
          minOdd: Number(cdMinOdd) || 1.2,
          wagerMultiplier: Number(cdWagerMult) || 0,
        }),
      });
      setCoinDrops((prev) => [res.drop, ...prev.filter((d) => d.id !== res.drop.id)]);
      setCdMsg({
        ok: true,
        text: `Coin Drop "${res.drop.title}" ($${res.drop.potUsdt.toFixed(2)} USDT) is live in Public Chat!`,
      });
      void fetchOverview();
    } catch (err) {
      setCdMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to launch coin drop.',
      });
    } finally {
      setCdSaving(false);
    }
  };

  const handleSettleCoinDrop = async (dropId: string) => {
    setCdMsg(null);
    try {
      const res = await apiRequest<{ drop: CoinDropRecord }>(
        `/api/admin/chat/coindrop/${dropId}/settle`,
        { method: 'POST' }
      );
      setCoinDrops((prev) => prev.map((d) => (d.id === res.drop.id ? res.drop : d)));
      setCdMsg({
        ok: true,
        text: `Settled "${res.drop.title}" · ${res.drop.claims.length} joiner(s) split $${res.drop.totalDistributedUsd.toFixed(2)} USDT.`,
      });
      void fetchOverview();
    } catch (err) {
      setCdMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to settle coin drop.',
      });
    }
  };

  const handleCreateTrivia = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrMsg(null);
    setTrSaving(true);
    try {
      const res = await apiRequest<{ trivia: TriviaDropRecord }>('/api/admin/chat/trivia', {
        method: 'POST',
        body: JSON.stringify({
          question: trQuestion.trim(),
          answer: trAnswer.trim(),
          hint: trHint.trim() || undefined,
          rewardUsdt: Number(trReward),
          maxWinners: Math.round(Number(trMaxWinners)),
          wagerMultiplier: Number(trWagerMult) || 0,
          durationMinutes: Math.round(Number(trDuration)) || 10,
        }),
      });
      setTriviaDrops((prev) => [res.trivia, ...prev.filter((t) => t.id !== res.trivia.id)]);
      setTrMsg({
        ok: true,
        text: `Trivia posted live in Public Chat ($${res.trivia.rewardUsdt.toFixed(2)} USDT × ${res.trivia.maxWinners} winner${res.trivia.maxWinners > 1 ? 's' : ''})!`,
      });
      setTrQuestion('');
      setTrAnswer('');
      setTrHint('');
      void fetchOverview();
    } catch (err) {
      setTrMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to post trivia.',
      });
    } finally {
      setTrSaving(false);
    }
  };

  const handleCloseTrivia = async (triviaId: string) => {
    setTrMsg(null);
    try {
      const res = await apiRequest<{ trivia: TriviaDropRecord }>(
        `/api/admin/chat/trivia/${triviaId}/close`,
        { method: 'POST' }
      );
      setTriviaDrops((prev) => prev.map((t) => (t.id === res.trivia.id ? res.trivia : t)));
      setTrMsg({
        ok: true,
        text: `Closed trivia round (${res.trivia.winners.length} winner${res.trivia.winners.length === 1 ? '' : 's'}).`,
      });
      void fetchOverview();
    } catch (err) {
      setTrMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to close trivia.',
      });
    }
  };

  const handlePostNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    setNtMsg(null);
    setNtSaving(true);
    try {
      await apiRequest('/api/admin/chat/notice', {
        method: 'POST',
        body: JSON.stringify({
          title: ntTitle.trim(),
          body: ntBody.trim(),
          category: ntCategory,
          pinToTop: ntPinToTop,
          ctaLabel: ntCtaLabel.trim() || undefined,
          ctaTarget: ntCtaLabel.trim() ? ntCtaTarget : undefined,
        }),
      });
      setNtMsg({
        ok: true,
        text: ntPinToTop
          ? 'Notice posted & pinned to top of Public Chat!'
          : 'Notice posted to Public Chat!',
      });
      setNtTitle('');
      setNtBody('');
      setNtCtaLabel('');
    } catch (err) {
      setNtMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to post notice.',
      });
    } finally {
      setNtSaving(false);
    }
  };

  const pendingRequests = walletRequests.filter((r) => r.status === 'pending');
  const pendingDeposits = pendingRequests.filter((r) => r.type === 'deposit');
  const pendingWithdrawals = pendingRequests.filter((r) => r.type === 'withdrawal');
  const visibleRequests =
    requestFilter === 'pending'
      ? pendingRequests
      : requestFilter === 'pending_deposits'
      ? pendingDeposits
      : requestFilter === 'pending_withdrawals'
      ? pendingWithdrawals
      : walletRequests;

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q)
    );
  });

  const filteredHistory = allTransactions.filter((t) => {
    if (historyTypeFilter !== 'all' && t.type !== historyTypeFilter) return false;
    if (historyStatusFilter !== 'all' && t.status !== historyStatusFilter) return false;
    if (historyChainFilter !== 'all' && t.network !== historyChainFilter) return false;
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      t.username.toLowerCase().includes(q) ||
      t.email.toLowerCase().includes(q) ||
      t.id.toLowerCase().includes(q) ||
      (t.address || '').toLowerCase().includes(q) ||
      (t.txHash || '').toLowerCase().includes(q) ||
      (t.details || '').toLowerCase().includes(q)
    );
  });

  const filteredThreads = threads.filter((t) => {
    const q = chatSearch.trim().toLowerCase();
    if (!q) return true;
    return t.username.toLowerCase().includes(q) || t.email.toLowerCase().includes(q);
  });
  const activeThread =
    threads.find((t) => t.userId === selectedChatUserId) || filteredThreads[0] || null;
  const totalSupportUnread = threads.reduce((acc, t) => acc + t.unreadCount, 0);

  if (loading) {
    return (
      <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-8 text-sm text-slate-600 dark:text-slate-400">
        Loading Admin Operations Console...
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Shield className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-tight">
              Admin Operations Console
            </h1>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 hidden sm:block">
              Deposits, withdrawals, player wallets, chat events, and rain configuration
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void fetchOverview();
            void fetchSupportThreads();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#131722] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Phone Notifications Strip for Admin Deposit/Withdrawal Alerts */}
      <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
              phonePermission === 'granted' && phoneAlertsEnabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                : phonePermission === 'denied'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-400'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
            }`}
          >
            {phonePermission === 'granted' && phoneAlertsEnabled ? (
              <BellRing className="w-4 h-4" />
            ) : phoneAlertsEnabled ? (
              <Bell className="w-4 h-4" />
            ) : (
              <BellOff className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
              <span>Phone Alerts (Deposits &amp; Withdrawals)</span>
              <span
                className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                  phonePermission === 'granted' && phoneAlertsEnabled
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : phonePermission === 'granted'
                    ? 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    : phonePermission === 'denied'
                    ? 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300'
                    : 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                }`}
              >
                {phonePermission === 'unsupported'
                  ? 'UNSUPPORTED'
                  : phonePermission === 'denied'
                  ? 'BLOCKED'
                  : phonePermission === 'granted'
                  ? phoneAlertsEnabled
                    ? 'ACTIVE'
                    : 'MUTED'
                  : 'NOT ENABLED'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
              {phoneStatusMsg ||
                (phonePermission === 'granted'
                  ? 'Instant push alerts + vibration + sound on new deposit & withdrawal requests.'
                  : phonePermission === 'denied'
                  ? 'Allow notifications in your phone browser site settings to receive alerts.'
                  : isPhoneNotificationSupported()
                  ? 'Tap Enable Phone Alerts to get push alerts whenever a user requests deposit/withdraw.'
                  : 'In-app sound chimes remain active while this console is open.')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {phonePermission !== 'granted' && isPhoneNotificationSupported() && (
            <button
              type="button"
              onClick={() => void handleEnablePhoneAlerts()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              Enable Phone Alerts
            </button>
          )}
          {phonePermission === 'granted' && (
            <button
              type="button"
              onClick={handleTogglePhoneAlerts}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                phoneAlertsEnabled
                  ? 'bg-slate-50 dark:bg-[#0B0E14] border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A202E]'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
              }`}
            >
              {phoneAlertsEnabled ? (
                <>
                  <BellOff className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                  Mute
                </>
              ) : (
                <>
                  <Bell className="w-3.5 h-3.5" />
                  Unmute
                </>
              )}
            </button>
          )}
          {isPhoneNotificationSupported() && (
            <button
              type="button"
              onClick={() => void handleSendTestPhoneAlert()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-xs font-medium text-sky-700 dark:text-sky-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BellRing className="w-3.5 h-3.5" />
              Test Alert
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {/* KPI Metrics (2x2 on phones, 4-col on xl) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Registered Users</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5 sm:mt-1">
            {metrics.totalUsers}
          </div>
        </div>
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Total USDT Deposits</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 sm:mt-1">
            {formatUsd(metrics.totalDepositsUsd)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Pending Requests</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400 mt-0.5 sm:mt-1">
            {pendingRequests.length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Unread Chats</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-sky-600 dark:text-sky-400 mt-0.5 sm:mt-1">
            {totalSupportUnread}
          </div>
        </div>
      </div>

      {/* Sticky Horizontally Scrollable Navigation (Mobile-Friendly) */}
      <div className="sticky top-[56px] sm:top-[64px] z-20 flex items-center gap-1.5 bg-white/95 dark:bg-[#131722]/95 backdrop-blur-md p-1.5 rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-x-auto shadow-lg shadow-black/20">
        {(
          [
            {
              id: 'requests',
              label: `Requests (${pendingRequests.length})`,
              icon: ArrowDownUp,
            },
            {
              id: 'history',
              label: `History (${allTransactions.length})`,
              icon: History,
            },
            {
              id: 'users',
              label: `Users (${users.length})`,
              icon: Users,
            },
            {
              id: 'chat',
              label: `Chat & Drops${totalSupportUnread > 0 ? ` (${totalSupportUnread})` : ''}`,
              icon: MessageCircle,
            },
            {
              id: 'platform',
              label: 'Platform Controls',
              icon: Sliders,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isActive
                  ? 'bg-slate-100 dark:bg-[#1A202E] text-emerald-600 dark:text-emerald-400 border border-slate-300 dark:border-slate-700/80'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PENDING DEPOSITS & WITHDRAWALS QUEUE */}
      {activeTab === 'requests' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ArrowDownUp className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Deposits &amp; Withdrawals Queue (USDT ERC20 / BEP20)
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Deposits auto-scan public blockchain transactions every 20s for automatic approval, or approve/reject manually.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanningOnchain}
                  onClick={async () => {
                    setScanningOnchain(true);
                    setOnchainScanMsg(null);
                    try {
                      const scanRes = await apiRequest<{
                        checkedPending: number;
                        autoApproved: number;
                      }>('/api/admin/deposits/scan-onchain', { method: 'POST' });
                      await fetchOverview();
                      setOnchainScanMsg({
                        ok: true,
                        text:
                          scanRes.autoApproved > 0
                            ? `Auto-approved ${scanRes.autoApproved} of ${scanRes.checkedPending} pending deposits on-chain.`
                            : `Scanned ${scanRes.checkedPending} pending deposit${scanRes.checkedPending === 1 ? '' : 's'} — no new matching transfers yet.`,
                      });
                    } catch (err) {
                      setOnchainScanMsg({
                        ok: false,
                        text: err instanceof Error ? err.message : 'On-chain scan failed.',
                      });
                    } finally {
                      setScanningOnchain(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningOnchain ? 'animate-spin' : ''}`} />
                  {scanningOnchain ? 'Scanning...' : 'Scan On-Chain'}
                </button>
                <div className="flex flex-wrap items-center gap-1 bg-slate-50 dark:bg-[#0B0E14] p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setRequestFilter('pending')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    requestFilter === 'pending'
                      ? 'bg-slate-100 dark:bg-[#1A202E] text-amber-600 dark:text-amber-400'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  All Pending ({pendingRequests.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRequestFilter('pending_deposits')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    requestFilter === 'pending_deposits'
                      ? 'bg-slate-100 dark:bg-[#1A202E] text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Deposits ({pendingDeposits.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRequestFilter('pending_withdrawals')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    requestFilter === 'pending_withdrawals'
                      ? 'bg-slate-100 dark:bg-[#1A202E] text-amber-700 dark:text-amber-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Withdrawals ({pendingWithdrawals.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRequestFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    requestFilter === 'all'
                      ? 'bg-slate-100 dark:bg-[#1A202E] text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  All Dep/WD ({walletRequests.length})
                </button>
              </div>
              </div>
            </div>

            {onchainScanMsg && (
              <div
                className={`px-5 py-2 border-b text-xs ${
                  onchainScanMsg.ok
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-300'
                }`}
              >
                {onchainScanMsg.text}
              </div>
            )}

            {visibleRequests.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400">
                {requestFilter === 'pending'
                  ? 'No pending deposit or withdrawal requests right now.'
                  : 'No deposit or withdrawal history recorded yet.'}
              </div>
            ) : (
              <>
                {/* Mobile Card Queue */}
                <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/70">
                  {visibleRequests.map((reqRow) => (
                    <div key={`m_${reqRow.id}`} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-mono text-[11px] font-bold uppercase ${
                                reqRow.type === 'deposit' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {reqRow.type}
                            </span>
                            <span className="text-[11px] text-slate-600 dark:text-slate-400">
                              {reqRow.network ? <NetworkLabel network={reqRow.network} /> : 'USDT'}
                            </span>
                          </div>
                          <div className="text-slate-900 dark:text-white font-semibold mt-0.5">{reqRow.username}</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-[200px]">
                            {reqRow.email}
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {formatCryptoAmount(Math.abs(reqRow.amount))} USDT
                          </div>
                          <span
                            className={`text-[10px] font-mono uppercase font-semibold ${
                              reqRow.status === 'pending'
                                ? 'text-amber-600 dark:text-amber-400'
                                : reqRow.status === 'rejected'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {reqRow.status}
                          </span>
                        </div>
                      </div>

                      {reqRow.address ? (
                        <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-[11px]">
                          <span className="truncate text-slate-700 dark:text-slate-300">{reqRow.address}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(reqRow.address || '');
                              setCopiedId(reqRow.id);
                              setTimeout(() => setCopiedId(null), 1200);
                            }}
                            className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 shrink-0 cursor-pointer"
                          >
                            {copiedId === reqRow.id ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedId === reqRow.id ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">{reqRow.details}</div>
                      )}

                      {reqRow.txHash && (
                        <div className="text-[10px] font-mono text-sky-700 dark:text-sky-300 break-all">
                          TX: {reqRow.txHash}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[10px] font-mono text-slate-500">
                          {new Date(reqRow.createdAt).toLocaleString()}
                        </span>
                        {reqRow.status === 'pending' ? (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget({ tx: reqRow, decision: 'approve' });
                                setReviewTxHash(reqRow.txHash || '');
                                setReviewNote('');
                                setReviewError('');
                              }}
                              className="px-3.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget({ tx: reqRow, decision: 'reject' });
                                setReviewTxHash('');
                                setReviewNote('');
                                setReviewError('');
                              }}
                              className="px-3.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-semibold text-rose-700 dark:text-rose-300 cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500 font-mono">
                            {reqRow.reviewedAt
                              ? new Date(reqRow.reviewedAt).toLocaleTimeString()
                              : 'Completed'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table Queue */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0E14]/60">
                        <th className="py-2.5 px-4">Type</th>
                        <th className="py-2.5 px-4">Player</th>
                        <th className="py-2.5 px-4 text-right">Amount / Chain</th>
                        <th className="py-2.5 px-4">Address / TX Ref</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                      {visibleRequests.map((reqRow) => (
                        <tr key={reqRow.id} className="hover:bg-slate-50 dark:hover:bg-[#1A202E]/40">
                          <td className="py-2.5 px-4">
                            <span
                              className={`font-mono text-[11px] font-semibold uppercase ${
                                reqRow.type === 'deposit' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {reqRow.type}
                            </span>
                            <div className="text-[10px] font-mono text-slate-500">
                              {new Date(reqRow.createdAt).toLocaleString()}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900 dark:text-white">{reqRow.username}</div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400">{reqRow.email}</div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-white font-semibold">
                              {formatCryptoAmount(Math.abs(reqRow.amount))} USDT
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400">
                              {reqRow.network ? <NetworkLabel network={reqRow.network} /> : 'USDT'}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px] max-w-[260px]">
                            {reqRow.address ? (
                              <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                <span className="truncate" title={reqRow.address}>
                                  {reqRow.address}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(reqRow.address || '');
                                    setCopiedId(reqRow.id);
                                    setTimeout(() => setCopiedId(null), 1200);
                                  }}
                                  className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:text-emerald-300 shrink-0 cursor-pointer"
                                  title="Copy address"
                                >
                                  {copiedId === reqRow.id ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-500 truncate block">{reqRow.details}</span>
                            )}
                            {reqRow.txHash && (
                              <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate" title={reqRow.txHash}>
                                TX: {reqRow.txHash}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px] uppercase">
                            <span
                              className={
                                reqRow.status === 'pending'
                                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                  : reqRow.status === 'rejected'
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              {reqRow.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                            {reqRow.status === 'pending' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewTarget({ tx: reqRow, decision: 'approve' });
                                    setReviewTxHash(reqRow.txHash || '');
                                    setReviewNote('');
                                    setReviewError('');
                                  }}
                                  className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewTarget({ tx: reqRow, decision: 'reject' });
                                    setReviewTxHash('');
                                    setReviewNote('');
                                    setReviewError('');
                                  }}
                                  className="px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] font-medium text-rose-700 dark:text-rose-300 cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-500 font-mono">
                                {reqRow.reviewedAt
                                  ? new Date(reqRow.reviewedAt).toLocaleTimeString()
                                  : 'Completed'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {logs.length > 0 && (
            <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800/80">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Admin Audit Log</h2>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs max-h-64 overflow-y-auto">
                {logs.map((l) => (
                  <div
                    key={l.id}
                    className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">{l.action}</span>
                      {l.targetUsername && (
                        <span className="text-slate-700 dark:text-slate-300"> · {l.targetUsername}</span>
                      )}
                      <span className="text-slate-600 dark:text-slate-400"> — {l.reason}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">
                      {new Date(l.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: FULL PLATFORM TRANSACTION HISTORY */}
      {activeTab === 'history' && (
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Full Platform Transaction Ledger ({filteredHistory.length})
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Complete audit trail of deposits, withdrawals, tips, rain payouts, bonuses, and game settlements.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Player, TX ID, hash, address..."
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={historyTypeFilter}
                onChange={(e) => setHistoryTypeFilter(e.target.value)}
                className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Types</option>
                <option value="deposit">Deposits</option>
                <option value="withdrawal">Withdrawals</option>
                <option value="tip">Admin Tips</option>
                <option value="airdrop">Hourly Rain</option>
                <option value="admin_adjustment">Admin Adjustments</option>
                <option value="bonus_unlock">Bonus Unlocks</option>
                <option value="bet">Bets</option>
                <option value="payout">Payouts</option>
              </select>

              <select
                value={historyStatusFilter}
                onChange={(e) => setHistoryStatusFilter(e.target.value)}
                className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>

              <select
                value={historyChainFilter}
                onChange={(e) => setHistoryChainFilter(e.target.value)}
                className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Chains</option>
                {Array.from(
                  new Set([
                    'ERC20',
                    'BEP20',
                    ...allTransactions.map((t) => t.network).filter((n): n is string => Boolean(n)),
                  ])
                ).map((net) => (
                  <option key={net} value={net}>
                    {net}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-400">
              No transactions match your current filter.
            </div>
          ) : (
            <>
              {/* Mobile Transaction Cards */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/70">
                {filteredHistory.map((tx) => (
                  <div key={`mh_${tx.id}`} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase text-slate-800 dark:text-slate-200">
                          <span>{tx.type.replace('_', ' ')}</span>
                          {tx.network && <NetworkLabel network={tx.network} />}
                        </div>
                        <div className="text-slate-900 dark:text-white font-medium mt-0.5">{tx.username}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-[190px]">
                          {tx.email}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div
                          className={`font-semibold ${
                            tx.amount >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {tx.amount >= 0 ? '+' : ''}
                          {formatCryptoAmount(tx.amount)} USDT
                        </div>
                        <span
                          className={`text-[10px] uppercase ${
                            tx.status === 'pending'
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : tx.status === 'rejected'
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {tx.status}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-700 dark:text-slate-300 break-words">{tx.details}</div>
                    {tx.address && (
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0E14] rounded px-2 py-1">
                        <span className="truncate">{tx.address}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(tx.address || '');
                            setCopiedId(`addr_${tx.id}`);
                            setTimeout(() => setCopiedId(null), 1200);
                          }}
                          className="text-emerald-600 dark:text-emerald-400 shrink-0 cursor-pointer"
                        >
                          {copiedId === `addr_${tx.id}` ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}
                    {tx.txHash && (
                      <div className="text-[10px] font-mono text-sky-700 dark:text-sky-300 truncate">
                        TX: {tx.txHash}
                      </div>
                    )}
                    <div className="text-[10px] font-mono text-slate-500">
                      {new Date(tx.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Ledger Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0E14]/60">
                      <th className="py-2.5 px-4">Type &amp; Time</th>
                      <th className="py-2.5 px-4">Player</th>
                      <th className="py-2.5 px-4">Details / Address / Hash</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                    {filteredHistory.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-[#1A202E]/40">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-mono text-[11px] font-semibold uppercase text-slate-800 dark:text-slate-200">
                            {tx.type.replace('_', ' ')}
                            {tx.network && (
                              <span className="ml-1.5">
                                <NetworkLabel network={tx.network} />
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {new Date(tx.createdAt).toLocaleString()}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 dark:text-white">{tx.username}</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">{tx.email}</div>
                        </td>
                        <td className="py-2.5 px-4 max-w-[320px]">
                          <div className="text-slate-800 dark:text-slate-200 truncate" title={tx.details}>
                            {tx.details}
                          </div>
                          {tx.address && (
                            <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-600 dark:text-slate-400 mt-0.5">
                              <span className="truncate">{tx.address}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(tx.address || '');
                                  setCopiedId(`addr_${tx.id}`);
                                  setTimeout(() => setCopiedId(null), 1200);
                                }}
                                className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:text-emerald-300 shrink-0 cursor-pointer"
                              >
                                {copiedId === `addr_${tx.id}` ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          )}
                          {tx.txHash && (
                            <div className="flex items-center gap-1.5 text-[10px] font-mono text-sky-700 dark:text-sky-300 mt-0.5">
                              <span className="truncate">TX: {tx.txHash}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(tx.txHash || '');
                                  setCopiedId(`hash_${tx.id}`);
                                  setTimeout(() => setCopiedId(null), 1200);
                                }}
                                className="text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:text-sky-300 shrink-0 cursor-pointer"
                              >
                                {copiedId === `hash_${tx.id}` ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          )}
                          {tx.adminNote && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">Note: {tx.adminNote}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] uppercase">
                          <span
                            className={
                              tx.status === 'pending'
                                ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                : tx.status === 'rejected'
                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            tx.amount >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {tx.amount >= 0 ? '+' : ''}
                          {formatCryptoAmount(tx.amount)} USDT
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: ALL USERS & FULL DETAILS INSPECTOR */}
      {activeTab === 'users' && (
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                All Registered Players ({filteredUsers.length})
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Inspect complete account profiles, wallets, wager history, export PNG/PDF stats, or start 1-on-1 personal chats.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={filteredUsers.length === 0 || exportBusyId === 'all:png'}
                onClick={() => {
                  setExportBusyId('all:png');
                  void downloadAllUsersStatsImage(filteredUsers).finally(() => setExportBusyId(null));
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-cyan-500/40 text-xs font-medium text-cyan-700 dark:text-cyan-300 cursor-pointer disabled:opacity-45"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Export All PNG
              </button>
              <button
                type="button"
                disabled={filteredUsers.length === 0}
                onClick={() => downloadAllUsersStatsPdf(filteredUsers)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-amber-500/40 text-xs font-medium text-amber-700 dark:text-amber-300 cursor-pointer disabled:opacity-45"
              >
                <FileText className="w-3.5 h-3.5" />
                Export All PDF
              </button>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search username, email, ID..."
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* Mobile Users Cards */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/70">
            {filteredUsers.map((u) => (
              <div key={`mu_${u.id}`} className="p-3.5 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PlayerAvatar
                      username={u.username}
                      avatarUrl={u.avatarUrl}
                      size="sm"
                      isAdmin={u.isAdmin}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span className="truncate">{u.username}</span>
                        {u.isAdmin && (
                          <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">ADMIN</span>
                        )}
                        {u.suspended && <span className="text-rose-600 dark:text-rose-400">(Suspended)</span>}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{u.email}</div>
                    </div>
                  </div>
                  <div className="text-right font-mono text-[10px] text-slate-600 dark:text-slate-400 shrink-0">
                    <div>{formatUsd(u.totalDepositedUsd || 0)} In</div>
                    <div>{formatUsd(u.totalWithdrawnUsd || 0)} Out</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800/80 rounded-lg p-2 font-mono tabular-nums text-[11px]">
                  <div>
                    <div className="text-[10px] text-slate-500">Main</div>
                    <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      ${formatCryptoAmount(u.balances.USDT)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Rain</div>
                    <div className="text-cyan-700 dark:text-cyan-300 font-semibold">
                      ${formatCryptoAmount(u.rainBalanceUsdt || 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Bonus</div>
                    <div className="text-amber-700 dark:text-amber-300 font-semibold">
                      ${formatCryptoAmount(u.bonusBalanceUsdt || 0)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openUserDetails(u.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/40 text-[11px] font-medium text-sky-700 dark:text-sky-300 cursor-pointer"
                  >
                    <UserCheck className="w-3 h-3" />
                    Details
                  </button>
                  {!u.isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('chat');
                        setChatSubTab('inbox');
                        setMobileThreadView(true);
                        setSelectedChatUserId(u.id);
                        void apiRequest(`/api/admin/support/${u.id}/read`, { method: 'POST' })
                          .then(() => fetchSupportThreads())
                          .catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 cursor-pointer"
                    >
                      <MessageCircle className="w-3 h-3" />
                      Chat
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTipTarget(u);
                      setTipAmount('5.00');
                      setTipNote('');
                      setTipFeedback('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-[11px] font-medium text-amber-700 dark:text-amber-300 cursor-pointer"
                  >
                    <Gift className="w-3 h-3" />
                    Tip
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustTarget(u);
                      setAdjustWalletType('bonus');
                      setAdjustWagerUsd('0');
                      setActionError('');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    Credit/Debit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddressTarget(u);
                      setEditErc20Addr(u.depositAddresses?.ERC20 || '');
                      setEditBep20Addr(u.depositAddresses?.BEP20 || '');
                      setAddressMsg('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <KeyRound className="w-3 h-3" />
                    Addr
                  </button>
                  <button
                    type="button"
                    disabled={exportBusyId === `${u.id}:png`}
                    onClick={() => void handleExportUser(u.id, 'png')}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-[11px] text-cyan-700 dark:text-cyan-300 cursor-pointer disabled:opacity-45"
                  >
                    PNG
                  </button>
                  <button
                    type="button"
                    disabled={exportBusyId === `${u.id}:pdf`}
                    onClick={() => void handleExportUser(u.id, 'pdf')}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer disabled:opacity-45"
                  >
                    PDF
                  </button>
                  <select
                    value={u.kycStatus}
                    onChange={(e) => void handleKycOverride(u, e.target.value as KycStatus)}
                    className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200"
                    aria-label={`Override status for ${u.username}`}
                  >
                    <option value="unverified">KYC: Standard</option>
                    <option value="verified">KYC: Verified</option>
                    <option value="rejected">KYC: Flagged</option>
                  </select>
                  {!u.isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleToggleSuspend(u)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${
                        u.suspended
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {u.suspended ? 'Restore' : 'Suspend'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Users Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0E14]/60">
                  <th className="py-2.5 px-4">Player</th>
                  <th className="py-2.5 px-4 text-right">Main / Rain / Bonus</th>
                  <th className="py-2.5 px-4 text-right">Deposited / Withdrawn</th>
                  <th className="py-2.5 px-4">Activity &amp; Security</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-[#1A202E]/40">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <PlayerAvatar
                          username={u.username}
                          avatarUrl={u.avatarUrl}
                          size="sm"
                          isAdmin={u.isAdmin}
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span className="truncate">{u.username}</span>
                            {u.isAdmin && (
                              <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">ADMIN</span>
                            )}
                            {u.suspended && <span className="text-rose-600 dark:text-rose-400">(Suspended)</span>}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{u.email}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {u.authMethod.toUpperCase()} · Joined{' '}
                            {new Date(u.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        Main: {formatCryptoAmount(u.balances.USDT)} USDT
                      </div>
                      <div className="text-cyan-700 dark:text-cyan-300 text-[11px]">
                        Rain: {formatCryptoAmount(u.rainBalanceUsdt || 0)} USDT
                      </div>
                      <div className="text-amber-700 dark:text-amber-300 text-[11px]">
                        Bonus: {formatCryptoAmount(u.bonusBalanceUsdt || 0)} USDT
                      </div>
                      {((u.rainWagerRemainingUsd || 0) > 0.005 ||
                        (u.bonusWagerRemainingUsd || 0) > 0.005) && (
                        <div className="text-[10px] text-slate-600 dark:text-slate-400">
                          Wager Left:{' '}
                          {formatUsd(
                            (u.rainWagerRemainingUsd || 0) + (u.bonusWagerRemainingUsd || 0)
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div className="text-slate-800 dark:text-slate-200">{formatUsd(u.totalDepositedUsd || 0)} In</div>
                      <div className="text-slate-600 dark:text-slate-400 text-[11px]">
                        {formatUsd(u.totalWithdrawnUsd || 0)} Out
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {u.totalBetsCount || 0} bets · {u.totalTxCount || 0} txs
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      <div className={u.twoFactorEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'}>
                        {u.twoFactorEnabled ? '2FA ON' : 'No 2FA'} · KYC {u.kycStatus}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Active {new Date(u.lastActiveAt || u.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openUserDetails(u.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[11px] text-sky-700 dark:text-sky-300 cursor-pointer"
                        >
                          <UserCheck className="w-3 h-3" />
                          Details
                        </button>
                        <button
                          type="button"
                          disabled={exportBusyId === `${u.id}:png`}
                          onClick={() => void handleExportUser(u.id, 'png')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] text-cyan-700 dark:text-cyan-300 cursor-pointer disabled:opacity-45"
                          title={`Download ${u.username} full statistics as PNG`}
                        >
                          <ImageIcon className="w-3 h-3" />
                          PNG
                        </button>
                        <button
                          type="button"
                          disabled={exportBusyId === `${u.id}:pdf`}
                          onClick={() => void handleExportUser(u.id, 'pdf')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer disabled:opacity-45"
                          title={`Download ${u.username} full statistics as PDF`}
                        >
                          <Download className="w-3 h-3" />
                          PDF
                        </button>
                        {!u.isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('chat');
                              setChatSubTab('inbox');
                              setMobileThreadView(true);
                              setSelectedChatUserId(u.id);
                              void apiRequest(`/api/admin/support/${u.id}/read`, { method: 'POST' })
                                .then(() => fetchSupportThreads())
                                .catch(() => {});
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[11px] text-emerald-700 dark:text-emerald-300 cursor-pointer"
                          >
                            <MessageCircle className="w-3 h-3" />
                            Chat
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setTipTarget(u);
                            setTipAmount('5.00');
                            setTipNote('');
                            setTipFeedback('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
                        >
                          <Gift className="w-3 h-3" />
                          Tip
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddressTarget(u);
                            setEditErc20Addr(u.depositAddresses?.ERC20 || '');
                            setEditBep20Addr(u.depositAddresses?.BEP20 || '');
                            setAddressMsg('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          Addresses
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustTarget(u);
                            setAdjustWalletType('bonus');
                            setAdjustWagerUsd('0');
                            setActionError('');
                          }}
                          className="px-2 py-1 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          Credit/Debit
                        </button>
                        <select
                          value={u.kycStatus}
                          onChange={(e) => void handleKycOverride(u, e.target.value as KycStatus)}
                          className="px-2 py-1 rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200"
                          aria-label={`Override status for ${u.username}`}
                        >
                          <option value="unverified">KYC: Standard</option>
                          <option value="verified">KYC: Verified</option>
                          <option value="rejected">KYC: Flagged</option>
                        </select>
                        {!u.isAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleToggleSuspend(u)}
                            className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                              u.suspended
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {u.suspended ? 'Restore' : 'Suspend'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PUBLIC CHAT STUDIO & PERSONAL 1-ON-1 INBOX */}
      {activeTab === 'chat' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 bg-white dark:bg-[#131722] p-1.5 rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-x-auto">
            <button
              type="button"
              onClick={() => setChatSubTab('studio')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                chatSubTab === 'studio'
                  ? 'bg-slate-100 dark:bg-[#1A202E] text-amber-700 dark:text-amber-300 border border-slate-300 dark:border-slate-700/80'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Coins className="w-3.5 h-3.5" />
              Public Chat Studio (Coin Drop · Trivia · Notice)
            </button>
            <button
              type="button"
              onClick={() => setChatSubTab('inbox')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                chatSubTab === 'inbox'
                  ? 'bg-slate-100 dark:bg-[#1A202E] text-emerald-600 dark:text-emerald-400 border border-slate-300 dark:border-slate-700/80'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              1-on-1 Support Inbox ({threads.length}
              {totalSupportUnread > 0 ? ` · ${totalSupportUnread} new` : ''})
            </button>
          </div>

          {chatSubTab === 'studio' ? (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-5">
              {/* 1. Coin Drop Launcher */}
              <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <div>
                      <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                        Launch Chat Coin Drop
                      </h2>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Only players meeting your min balance or min wager can join and split the pot.
                      </p>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleCreateCoinDrop} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Drop Title</label>
                      <input
                        type="text"
                        maxLength={80}
                        value={cdTitle}
                        onChange={(e) => setCdTitle(e.target.value)}
                        placeholder="Flash Coin Drop"
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Pot (USDT)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        max="100000"
                        required
                        value={cdPot}
                        onChange={(e) => setCdPot(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Max Joiners</label>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        required
                        value={cdMaxParticipants}
                        onChange={(e) => setCdMaxParticipants(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Duration (Min)</label>
                      <input
                        type="number"
                        min="1"
                        max="180"
                        required
                        value={cdDuration}
                        onChange={(e) => setCdDuration(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Min Balance Req ($)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={cdMinBalance}
                        onChange={(e) => setCdMinBalance(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Min Wager Req ($)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={cdMinWager}
                        onChange={(e) => setCdMinWager(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Days</label>
                        <input
                          type="number"
                          min="1"
                          max="365"
                          value={cdLookbackDays}
                          onChange={(e) => setCdLookbackDays(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Min Odd</label>
                        <input
                          type="number"
                          step="0.05"
                          min="1.01"
                          value={cdMinOdd}
                          onChange={(e) => setCdMinOdd(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-slate-600 dark:text-slate-400">Wager:</span>
                      {[0, 1, 3, 5].map((mult) => (
                        <button
                          key={mult}
                          type="button"
                          onClick={() => setCdWagerMult(String(mult))}
                          className={`px-2 py-1 rounded border font-mono cursor-pointer ${
                            Number(cdWagerMult) === mult
                              ? 'bg-amber-500/20 border-amber-500/60 text-amber-700 dark:text-amber-300'
                              : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {mult === 0 ? '0x Main' : `${mult}x Bonus`}
                        </button>
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={cdSaving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Coins className="w-3.5 h-3.5" />
                      {cdSaving ? 'Launching...' : 'Drop Coins in Chat'}
                    </button>
                  </div>

                  {cdMsg && (
                    <div className={`text-xs font-mono ${cdMsg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {cdMsg.text}
                    </div>
                  )}
                </form>

                {coinDrops.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-800/80 pt-3 space-y-2 max-h-56 overflow-y-auto">
                    <div className="text-[11px] font-mono uppercase text-slate-600 dark:text-slate-400">
                      Recent Coin Drops ({coinDrops.length})
                    </div>
                    {coinDrops.slice(0, 6).map((d) => (
                      <div
                        key={d.id}
                        className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">{d.title}</span>
                            <span
                              className={`text-[10px] font-mono uppercase ${
                                d.status === 'LIVE' ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {d.status}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                            ${d.potUsdt.toFixed(2)} USDT · {d.participants.length}/{d.maxParticipants}{' '}
                            joined · Min ${d.minBalanceUsd}/${d.minWagerUsd} wager
                          </div>
                        </div>
                        {d.status === 'LIVE' && (
                          <button
                            type="button"
                            onClick={() => void handleSettleCoinDrop(d.id)}
                            className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0 cursor-pointer"
                          >
                            Settle Now
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Chat Trivia Drop */}
              <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <div>
                      <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                        Post Chat Trivia Drop
                      </h2>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        First player(s) to answer correctly via the card or live chat win USDT automatically.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">Quick Presets:</span>
                  {TRIVIA_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setTrQuestion(p.question);
                        setTrAnswer(p.answer);
                        setTrHint(p.hint);
                      }}
                      className="px-2 py-1 rounded bg-slate-50 dark:bg-[#0B0E14] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-slate-200 dark:border-slate-800 text-[11px] text-sky-700 dark:text-sky-300 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleCreateTrivia} className="space-y-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Trivia Question</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={220}
                      value={trQuestion}
                      onChange={(e) => setTrQuestion(e.target.value)}
                      placeholder="Which token pays gas on the BEP20 network?"
                      className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Exact Answer (case-insensitive)
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={trAnswer}
                        onChange={(e) => setTrAnswer(e.target.value)}
                        placeholder="BNB"
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Optional Hint
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={trHint}
                        onChange={(e) => setTrHint(e.target.value)}
                        placeholder="3-letter ticker"
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Reward / Winner (USDT)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min="0.05"
                        required
                        value={trReward}
                        onChange={(e) => setTrReward(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Winners</label>
                        <input
                          type="number"
                          min="1"
                          max="50"
                          required
                          value={trMaxWinners}
                          onChange={(e) => setTrMaxWinners(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Duration (m)</label>
                        <input
                          type="number"
                          min="1"
                          max="180"
                          required
                          value={trDuration}
                          onChange={(e) => setTrDuration(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-slate-600 dark:text-slate-400">Wager:</span>
                      {[0, 1, 3, 5].map((mult) => (
                        <button
                          key={mult}
                          type="button"
                          onClick={() => setTrWagerMult(String(mult))}
                          className={`px-2 py-1 rounded border font-mono cursor-pointer ${
                            Number(trWagerMult) === mult
                              ? 'bg-sky-500/20 border-sky-500/60 text-sky-700 dark:text-sky-300'
                              : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {mult === 0 ? '0x Main' : `${mult}x Bonus`}
                        </button>
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={trSaving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      {trSaving ? 'Posting...' : 'Post Trivia'}
                    </button>
                  </div>

                  {trMsg && (
                    <div className={`text-xs font-mono ${trMsg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {trMsg.text}
                    </div>
                  )}
                </form>

                {triviaDrops.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-800/80 pt-3 space-y-2 max-h-56 overflow-y-auto">
                    <div className="text-[11px] font-mono uppercase text-slate-600 dark:text-slate-400">
                      Recent Trivia Rounds ({triviaDrops.length})
                    </div>
                    {triviaDrops.slice(0, 6).map((t) => (
                      <div
                        key={t.id}
                        className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">{t.question}</span>
                            <span
                              className={`text-[10px] font-mono uppercase shrink-0 ${
                                t.status === 'LIVE' ? 'text-sky-600 dark:text-sky-400 font-bold' : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {t.status}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                            Ans: <span className="text-amber-700 dark:text-amber-300">{t.answer || 'Hidden'}</span> · $
                            {t.rewardUsdt.toFixed(2)} × {t.winners.length}/{t.maxWinners} winners
                          </div>
                        </div>
                        {t.status === 'LIVE' && (
                          <button
                            type="button"
                            onClick={() => void handleCloseTrivia(t.id)}
                            className="px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] font-semibold text-rose-700 dark:text-rose-300 shrink-0 cursor-pointer"
                          >
                            Close Now
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Notice Post Publisher */}
              <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                      Post Official Chat Notice
                    </h2>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Broadcast styled announcements with optional pinning &amp; direct action button.
                    </p>
                  </div>
                </div>

                <form onSubmit={handlePostNotice} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Notice Title</label>
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={ntTitle}
                        onChange={(e) => setNtTitle(e.target.value)}
                        placeholder="Weekend Wager Race & $25 Rain!"
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Category</label>
                      <select
                        value={ntCategory}
                        onChange={(e) =>
                          setNtCategory(
                            e.target.value as 'info' | 'promo' | 'maintenance' | 'alert'
                          )
                        }
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="promo">Promo / Bonus</option>
                        <option value="info">Announcement</option>
                        <option value="alert">Urgent Alert</option>
                        <option value="maintenance">Maintenance</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Notice Message</label>
                    <textarea
                      rows={2}
                      required
                      maxLength={280}
                      value={ntBody}
                      onChange={(e) => setNtBody(e.target.value)}
                      placeholder="Write your notice message for all online players..."
                      className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Optional Button Label
                      </label>
                      <input
                        type="text"
                        maxLength={36}
                        value={ntCtaLabel}
                        onChange={(e) => setNtCtaLabel(e.target.value)}
                        placeholder="Open Rain / Deposit Now"
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        Button Destination
                      </label>
                      <select
                        value={ntCtaTarget}
                        onChange={(e) =>
                          setNtCtaTarget(e.target.value as 'wallet' | 'rain' | 'games')
                        }
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="wallet">Wallet &amp; Cash Codes</option>
                        <option value="rain">Rain Pool</option>
                        <option value="games">Games Hub</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ntPinToTop}
                        onChange={(e) => setNtPinToTop(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>Pin notice to top of Public Chat</span>
                    </label>
                    <button
                      type="submit"
                      disabled={ntSaving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Megaphone className="w-3.5 h-3.5" />
                      {ntSaving ? 'Posting...' : 'Publish Notice'}
                    </button>
                  </div>

                  {ntMsg && (
                    <div className={`text-xs font-mono ${ntMsg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {ntMsg.text}
                    </div>
                  )}
                </form>
              </div>

              {/* 4. Quick Share Cash Codes in Chat */}
              <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                        Quick Share Cash Codes ({cashCodes.filter((c) => c.enabled).length} Active)
                      </h2>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Share claimable USDT Cash Code cards straight into live chat.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('platform');
                      setPlatformSubTab('cash_codes');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[11px] text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Create / Manage
                  </button>
                </div>

                {cashCodes.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0E14] rounded-lg border border-slate-200 dark:border-slate-800">
                    No cash codes yet — click Create / Manage to generate one.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                    {cashCodes.slice(0, 10).map((cc) => (
                      <div
                        key={`quick_${cc.id}`}
                        className="px-3 py-2.5 bg-slate-50/80 dark:bg-[#0B0E14]/50 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 dark:text-white">{cc.code}</span>
                            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                              ${cc.amountUsdt.toFixed(2)}
                            </span>
                            <span className="text-[10px] font-mono text-amber-700 dark:text-amber-300">
                              {cc.wagerMultiplier === 0 ? '0x Main' : `${cc.wagerMultiplier}x Bonus`}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                            {cc.claims.length}/{cc.maxUses} claimed
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(cc.code);
                              setCcCopiedId(cc.id);
                              setTimeout(() => setCcCopiedId(null), 1500);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            {ccCopiedId === cc.id ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleShareCashCode(cc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                          >
                            <Share2 className="w-3 h-3" />
                            Share to Chat
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] min-h-[500px]">
              <div
                className={`${
                  mobileThreadView ? 'hidden lg:flex' : 'flex'
                } border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800/80 flex-col bg-slate-50/80 dark:bg-[#0B0E14]/50`}
              >
                <div className="p-3 border-b border-slate-200 dark:border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Player Conversations ({filteredThreads.length})
                    </span>
                    {totalSupportUnread > 0 && (
                      <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                        {totalSupportUnread} unread
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={chatSearch}
                      onChange={(e) => setChatSearch(e.target.value)}
                      placeholder="Find player..."
                      className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800/60 max-h-[460px]">
                  {filteredThreads.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-600 dark:text-slate-400">
                      No registered players found yet.
                    </div>
                  ) : (
                    filteredThreads.map((t) => {
                      const isSel = activeThread?.userId === t.userId;
                      return (
                        <button
                          key={t.userId}
                          type="button"
                          onClick={() => {
                            setSelectedChatUserId(t.userId);
                            setMobileThreadView(true);
                            void apiRequest(`/api/admin/support/${t.userId}/read`, { method: 'POST' })
                              .then(() => fetchSupportThreads())
                              .catch(() => {});
                          }}
                          className={`w-full text-left px-3.5 py-3 flex items-start gap-2.5 transition-colors cursor-pointer ${
                            isSel ? 'bg-slate-100 dark:bg-[#1A202E]' : 'hover:bg-slate-100 dark:hover:bg-[#131722]'
                          }`}
                        >
                          <PlayerAvatar username={t.username} avatarUrl={t.avatarUrl} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                {t.username}
                              </span>
                              {t.unreadCount > 0 && (
                                <span className="text-[10px] font-mono font-bold text-amber-600 dark:text-amber-400 shrink-0">
                                  {t.unreadCount} new
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                              {formatCryptoAmount(t.balanceUsdt || 0)} USDT
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                              {t.lastMessage
                                ? `${t.lastMessage.senderRole === 'admin' ? 'You: ' : ''}${
                                    t.lastMessage.text
                                  }`
                                : 'No messages yet — start personal chat'}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div
                className={`${
                  mobileThreadView ? 'flex' : 'hidden lg:flex'
                } flex-col justify-between min-h-[460px]`}
              >
                {activeThread ? (
                  <>
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-[#131722]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setMobileThreadView(false)}
                          className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 shrink-0 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Players
                        </button>
                        <PlayerAvatar
                          username={activeThread.username}
                          avatarUrl={activeThread.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {activeThread.username}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                            <span className="font-mono text-emerald-600 dark:text-emerald-400">
                              {formatCryptoAmount(activeThread.balanceUsdt || 0)} USDT
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void openUserDetails(activeThread.userId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-xs text-sky-700 dark:text-sky-300 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const row = users.find((u) => u.id === activeThread.userId);
                            if (row) {
                              setTipTarget(row);
                              setTipAmount('5.00');
                              setTipNote('');
                              setTipFeedback('');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs text-amber-700 dark:text-amber-300 cursor-pointer"
                        >
                          <Gift className="w-3.5 h-3.5" />
                          Tip USDT
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 p-4 sm:p-5 space-y-3 overflow-y-auto max-h-[360px] bg-slate-50 dark:bg-[#0B0E14]/30">
                      {activeThread.messages.length === 0 ? (
                        <div className="text-center text-xs text-slate-600 dark:text-slate-400 py-10">
                          No direct messages with {activeThread.username} yet. Send a personal message
                          below.
                        </div>
                      ) : (
                        activeThread.messages.map((m) => {
                          const isAdminMsg = m.senderRole === 'admin';
                          return (
                            <div
                              key={m.id}
                              className={`flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}
                            >
                              <div
                                className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs ${
                                  isAdminMsg
                                    ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-950 dark:text-emerald-100'
                                    : 'bg-slate-100 dark:bg-[#1A202E] border border-slate-300 dark:border-slate-700/80 text-slate-800 dark:text-slate-100'
                                }`}
                              >
                                <div className="text-[10px] font-mono text-slate-600 dark:text-slate-400 mb-0.5">
                                  {isAdminMsg ? 'ADMIN Support' : m.username} ·{' '}
                                  {new Date(m.createdAt).toLocaleString()}
                                </div>
                                <p className="whitespace-pre-wrap break-words leading-relaxed">
                                  {m.text}
                                </p>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <form
                      onSubmit={handleSendPersonalReply}
                      className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#131722] space-y-2"
                    >
                      {chatReplyError && <p className="text-xs text-rose-600 dark:text-rose-400">{chatReplyError}</p>}
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={500}
                          value={chatReplyText}
                          onChange={(e) => setChatReplyText(e.target.value)}
                          placeholder={`Message ${activeThread.username}...`}
                          className="flex-1 bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="submit"
                          disabled={chatReplyBusy || !chatReplyText.trim()}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Send
                        </button>
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-600 dark:text-slate-400">
                    Select a player to open your private 1-on-1 conversation.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: PLATFORM CONTROLS (SUB-TABBED FOR MOBILE CONVENIENCE) */}
      {activeTab === 'platform' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 bg-white dark:bg-[#131722] p-1.5 rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-x-auto">
            {(
              [
                { id: 'balance_rain', label: 'Balance Rain', icon: CloudRain },
                { id: 'wager_rain', label: 'Wager Rain', icon: Trophy },
                { id: 'cash_codes', label: `Cash Codes (${cashCodes.length})`, icon: Ticket },
                {
                  id: 'currencies',
                  label: `Currencies (${depositCurrencies.length})`,
                  icon: Coins,
                },
                { id: 'banners', label: `Banners (${promoBanners.length})`, icon: Sparkles },
                { id: 'bots', label: `Bots (${bots.length})`, icon: Bot },
              ] as const
            ).map((sub) => {
              const Icon = sub.icon;
              const isAct = platformSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setPlatformSubTab(sub.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isAct
                      ? 'bg-slate-100 dark:bg-[#1A202E] text-emerald-600 dark:text-emerald-400 border border-slate-300 dark:border-slate-700/80'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>

          {/* Reward & Rain Configuration Panel */}
          {platformSubTab === 'balance_rain' && (
          <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Hourly USDT Rain Controls</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={triggering}
                  onClick={handleCloseRain}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  Drop Rain to Joiners Now
                </button>
                <button
                  type="button"
                  disabled={triggering}
                  onClick={() => void handleTriggerRain(5)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-700 dark:text-emerald-300 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <CloudRain className="w-3.5 h-3.5" />
                  Start 5m Join Window
                </button>
                <button
                  type="button"
                  disabled={triggering}
                  onClick={() => void handleTriggerRain()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <CloudRain className="w-3.5 h-3.5" />
                  Start New Rain Round
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveConfig} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Hourly Reward (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="25"
                    value={rewardPercent}
                    onChange={(e) => setRewardPercent(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Min Balance (USDT)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={minBalanceUsd}
                    onChange={(e) => setMinBalanceUsd(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Max Claim / Rain (USDT)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={maxClaimUsd}
                    onChange={(e) => setMaxClaimUsd(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Total Duration (Min)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    value={dropIntervalMinutes}
                    onChange={(e) => setDropIntervalMinutes(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Join Timer Duration (Min)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, Number(dropIntervalMinutes) || 60)}
                    value={claimWindowMinutes}
                    onChange={(e) => setClaimWindowMinutes(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <label className="flex items-center gap-2.5 h-[34px] px-3 bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoRainEnabled}
                    onChange={(e) => setAutoRainEnabled(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Auto-Rain Active</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    {(() => {
                      const totalM = Math.max(1, Math.round(Number(dropIntervalMinutes) || 60));
                      const joinM = Math.min(totalM, Math.max(1, Math.round(Number(claimWindowMinutes) || 5)));
                      const waitM = Math.max(0, totalM - joinM);
                      return `Cycle Split: ${totalM}m Total Duration = ${waitM}m Countdown + Last ${joinM}m Join Timer`;
                    })()}
                  </div>
                  {configMsg && <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{configMsg}</div>}
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Save Balance Rain
                </button>
              </div>
            </form>
          </div>
          )}

          {/* Wager-Based Rain Controls ($5 Pot · Auto Bots) */}
          {platformSubTab === 'wager_rain' && (
          <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Wager-Based Rain Controls (Equal Pot Split + 10–15 Auto Bots)
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Default: $5.00 USDT pot, $1,000 wager @ &gt;= 1.20x odd within 7 days. Random 10–15 bots auto-join both rains and win $0.20–$0.70 each without reducing human player splits.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={wagerTriggering}
                  onClick={handleCloseWagerRain}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  Drop Wager Rain Now
                </button>
                <button
                  type="button"
                  disabled={wagerTriggering}
                  onClick={() => void handleTriggerWagerRain(5)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-700 dark:text-emerald-300 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <CloudRain className="w-3.5 h-3.5" />
                  Start 5m Wager Join
                </button>
                <button
                  type="button"
                  disabled={wagerTriggering}
                  onClick={() => void handleTriggerWagerRain()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <CloudRain className="w-3.5 h-3.5" />
                  New Wager Round
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveWagerRainConfig} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Rain Pot (USDT)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    max="10000"
                    value={wagerRainPotUsd}
                    onChange={(e) => setWagerRainPotUsd(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Min Wager Req ($)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="10000000"
                    value={wagerRainMinWagerUsd}
                    onChange={(e) => setWagerRainMinWagerUsd(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Min Odd (x)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1.01"
                    max="100"
                    value={wagerRainMinOdd}
                    onChange={(e) => setWagerRainMinOdd(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Window (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={wagerRainLookbackDays}
                    onChange={(e) => setWagerRainLookbackDays(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Cycle (Min)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    value={wagerRainIntervalMinutes}
                    onChange={(e) => setWagerRainIntervalMinutes(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Join Timer (Min)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, Number(wagerRainIntervalMinutes) || 60)}
                    value={wagerRainJoinWindowMinutes}
                    onChange={(e) => setWagerRainJoinWindowMinutes(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <label className="flex items-center gap-2.5 h-[34px] px-3 bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wagerRainEnabled}
                    onChange={(e) => setWagerRainEnabled(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Wager Rain Active</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    {(() => {
                      const totalM = Math.max(1, Math.round(Number(wagerRainIntervalMinutes) || 60));
                      const joinM = Math.min(totalM, Math.max(1, Math.round(Number(wagerRainJoinWindowMinutes) || 5)));
                      const waitM = Math.max(0, totalM - joinM);
                      const pot = Number(wagerRainPotUsd) || 5;
                      return `Wager Cycle: ${totalM}m (${waitM}m wait + ${joinM}m join) · $${pot.toFixed(2)} pot split + 10–15 auto bots ($0.20–$0.70/bot)`;
                    })()}
                  </div>
                  {wagerRainMsg && <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{wagerRainMsg}</div>}
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Save Wager Rain Settings
                </button>
              </div>
            </form>
          </div>
          )}

          {/* Admin Cash Codes Manager */}
          {platformSubTab === 'cash_codes' && (
          <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Ticket className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Cash Codes Manager ({cashCodes.length})
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Create claimable USDT cash codes with 0x wager (instant Main Wallet) or Nx wager (Bonus Wallet @ &gt;= 1.20x), and share directly in public chat.
                  </p>
                </div>
              </div>
            </div>

            <form
              onSubmit={handleCreateCashCode}
              className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Code (blank = auto)
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={ccCode}
                    onChange={(e) => setCcCode(e.target.value.toUpperCase())}
                    placeholder="VAL-DROP10"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono uppercase text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Amount (USDT)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="10000"
                    required
                    value={ccAmount}
                    onChange={(e) => setCcAmount(e.target.value)}
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Max Claims
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    required
                    value={ccMaxUses}
                    onChange={(e) => setCcMaxUses(e.target.value)}
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Wager Multiplier (x)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    required
                    value={ccWagerMultiplier}
                    onChange={(e) => setCcWagerMultiplier(e.target.value)}
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Expires (Hours, opt)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max="8760"
                    value={ccExpiresInHours}
                    onChange={(e) => setCcExpiresInHours(e.target.value)}
                    placeholder="Never"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={ccSaving}
                  className="inline-flex items-center justify-center gap-1.5 h-[36px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {ccSaving ? 'Creating...' : 'Create Code'}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="text"
                  maxLength={120}
                  value={ccNote}
                  onChange={(e) => setCcNote(e.target.value)}
                  placeholder="Optional admin note (e.g. Community flash drop)"
                  className="flex-1 min-w-[220px] bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
                <div className="flex items-center gap-1.5 text-[11px]">
                  {[0, 1, 3, 5, 10].map((mult) => (
                    <button
                      key={mult}
                      type="button"
                      onClick={() => setCcWagerMultiplier(String(mult))}
                      className={`px-2 py-1 rounded border font-mono cursor-pointer ${
                        Number(ccWagerMultiplier) === mult
                          ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-[#131722] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {mult === 0 ? '0x (Main)' : `${mult}x`}
                    </button>
                  ))}
                </div>
              </div>

              {ccMsg && (
                <div className={`text-xs font-mono ${ccMsg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {ccMsg.text}
                </div>
              )}
            </form>

            {cashCodes.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
                {cashCodes.map((cc) => {
                  const isExpanded = ccExpandedId === cc.id;
                  const isExpired = Boolean(cc.expiresAt && cc.expiresAt <= Date.now());
                  return (
                    <div key={cc.id} className="bg-slate-50 dark:bg-[#0B0E14]/40 text-xs">
                      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1 min-w-[240px] flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-sm text-slate-900 dark:text-white tracking-wider">
                              {cc.code}
                            </span>
                            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                              ${cc.amountUsdt.toFixed(2)} USDT
                            </span>
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                cc.wagerMultiplier === 0
                                  ? 'text-emerald-700 dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                                  : 'text-amber-700 dark:text-amber-300 border-amber-500/40 bg-amber-500/10'
                              }`}
                            >
                              {cc.wagerMultiplier === 0
                                ? '0x NO WAGER -> MAIN'
                                : `${cc.wagerMultiplier}x WAGER -> BONUS`}
                            </span>
                            <span
                              className={`text-[10px] font-mono uppercase ${
                                cc.enabled && !isExpired ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
                              }`}
                            >
                              {isExpired ? 'EXPIRED' : cc.enabled ? 'ACTIVE' : 'PAUSED'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                            <span>
                              Claims: {cc.claims.length} / {cc.maxUses}
                            </span>
                            {cc.expiresAt && (
                              <span>Expires: {new Date(cc.expiresAt).toLocaleString()}</span>
                            )}
                            {cc.note && <span className="text-slate-700 dark:text-slate-300 font-sans">· {cc.note}</span>}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(cc.code);
                              setCcCopiedId(cc.id);
                              setTimeout(() => setCcCopiedId(null), 1500);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            {ccCopiedId === cc.id ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleShareCashCode(cc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[11px] text-emerald-700 dark:text-emerald-300 cursor-pointer"
                          >
                            <Share2 className="w-3 h-3" />
                            Share to Chat
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleCashCode(cc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                          >
                            {cc.enabled ? 'Pause' : 'Enable'}
                          </button>
                          {cc.claims.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setCcExpandedId(isExpanded ? null : cc.id)}
                              className="px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-sky-700 dark:text-sky-300 cursor-pointer"
                            >
                              {isExpanded ? 'Hide Claims' : `Claims (${cc.claims.length})`}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteCashCode(cc)}
                            className="inline-flex items-center p-1.5 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 cursor-pointer"
                            title="Delete cash code"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && cc.claims.length > 0 && (
                        <div className="px-4 pb-3 pt-1 border-t border-slate-200 dark:border-slate-800/60 bg-slate-50/90 dark:bg-[#0B0E14]/70">
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mb-1.5">Claimed Players:</div>
                          <div className="flex flex-wrap gap-2">
                            {cc.claims.map((cl) => (
                              <span
                                key={`${cc.id}-${cl.userId}`}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200"
                              >
                                <span className="text-emerald-600 dark:text-emerald-400">{cl.username}</span>
                                <span className="text-slate-500">
                                  · {new Date(cl.claimedAt).toLocaleTimeString()}
                                </span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}

          {/* Deposit Currencies & Chains Manager */}
          {platformSubTab === 'currencies' && (
          <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Coins className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Deposit Currencies &amp; Chains ({depositCurrencies.length})
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Default USDT (ERC20 &amp; BEP20) chains stay active with the global USDT address. Add extra coins/chains (BTC, ETH, SOL, TRX, BNB, USDC, etc.) and they appear immediately on every user&apos;s Deposit interface with a QR code.
                  </p>
                </div>
              </div>
              {editingCurrencyId && (
                <button
                  type="button"
                  onClick={resetCurrencyForm}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel Edit (Add New)
                </button>
              )}
            </div>

            <form
              onSubmit={handleSaveDepositCurrency}
              className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  {editingCurrencyId
                    ? `Edit ${curSymbol || 'Currency'} (${curNetwork || 'Chain'})${editingCurrencyIsDefault ? ' · Default Chain' : ''}`
                    : 'Add New Deposit Currency'}
                </span>
                <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={curEnabled}
                    onChange={(e) => setCurEnabled(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Visible on User Deposit Page</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Coin Symbol</label>
                  <input
                    type="text"
                    required
                    disabled={editingCurrencyIsDefault}
                    maxLength={12}
                    value={curSymbol}
                    onChange={(e) => setCurSymbol(e.target.value.toUpperCase())}
                    placeholder="BTC, ETH, SOL, TRX"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Coin Name</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={curName}
                    onChange={(e) => setCurName(e.target.value)}
                    placeholder="Bitcoin, Solana, TRON"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Chain / Network</label>
                  <input
                    type="text"
                    required
                    disabled={editingCurrencyIsDefault}
                    maxLength={20}
                    value={curNetwork}
                    onChange={(e) => setCurNetwork(e.target.value)}
                    placeholder="Bitcoin, TRC20, SOL"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    USD Value per 1 Token
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.000001"
                    required
                    value={curUsdRate}
                    onChange={(e) => setCurUsdRate(e.target.value)}
                    placeholder="1"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Min Deposit (USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    required
                    value={curMinDepositUsd}
                    onChange={(e) => setCurMinDepositUsd(e.target.value)}
                    placeholder="1"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Receiving Deposit Wallet Address (Shown + QR Code on User Deposit Page)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={10}
                    maxLength={140}
                    value={curAddress}
                    onChange={(e) => setCurAddress(e.target.value)}
                    placeholder="Paste receiving wallet address for this currency & chain"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={curSaving}
                  className="inline-flex items-center justify-center gap-1.5 h-[36px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {editingCurrencyId ? 'Save Currency' : 'Add Currency'}
                </button>
              </div>

              {curMsg && (
                <div
                  className={`text-xs font-mono ${
                    curMsg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {curMsg.text}
                </div>
              )}
            </form>

            {depositCurrencies.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
                {depositCurrencies.map((c) => (
                  <div
                    key={c.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#0B0E14]/40 text-xs"
                  >
                    <div className="space-y-1 min-w-[240px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CurrencyBadge symbol={c.symbol} size="sm" />
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {c.symbol} · {c.name}
                        </span>
                        <NetworkLabel network={c.network} />
                        {c.isDefault && (
                          <span className="text-[10px] font-mono uppercase text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                            Default
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-mono uppercase ${
                            c.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
                          }`}
                        >
                          {c.enabled ? 'ACTIVE' : 'HIDDEN'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                        <span className="break-all text-slate-700 dark:text-slate-300">{c.address}</span>
                        <span>1 {c.symbol} = ${c.usdRate.toLocaleString('en-US')} USD</span>
                        <span>Min ${c.minDepositUsd.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleDepositCurrency(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                      >
                        {c.enabled ? (
                          <EyeOff className="w-3 h-3" />
                        ) : (
                          <Eye className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        )}
                        {c.enabled ? 'Hide' : 'Show'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCurrencyId(c.id);
                          setEditingCurrencyIsDefault(Boolean(c.isDefault));
                          setCurSymbol(c.symbol);
                          setCurName(c.name);
                          setCurNetwork(c.network);
                          setCurAddress(c.address);
                          setCurUsdRate(String(c.usdRate));
                          setCurMinDepositUsd(String(c.minDepositUsd));
                          setCurEnabled(c.enabled);
                          setCurMsg(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                      {!c.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDepositCurrency(c)}
                          className="inline-flex items-center p-1.5 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 cursor-pointer"
                          title="Delete currency"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {/* Multi-Banner Promotional Manager */}
          {platformSubTab === 'banners' && (
          <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Homepage Promotional Banners ({promoBanners.length})
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Publish multiple deposit bonus or event banners simultaneously on the Games homepage.
                  </p>
                </div>
              </div>
              {editingBannerId && (
                <button
                  type="button"
                  onClick={resetBannerForm}
                  className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel Edit (New Banner)
                </button>
              )}
            </div>

            <form
              onSubmit={handleSavePromo}
              className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  {editingBannerId ? 'Edit Existing Banner' : 'Add New Promotional Banner'}
                </span>
                <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promoEnabled}
                    onChange={(e) => setPromoEnabled(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Visible on Homepage</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Badge Label</label>
                  <input
                    type="text"
                    required
                    value={promoBadge}
                    onChange={(e) => setPromoBadge(e.target.value)}
                    placeholder="DEPOSIT BONUS"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Banner Headline</label>
                  <input
                    type="text"
                    required
                    value={promoTitle}
                    onChange={(e) => setPromoTitle(e.target.value)}
                    placeholder="100% USDT Deposit Bonus up to $500"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                  Banner Details / Bonus Terms
                </label>
                <input
                  type="text"
                  value={promoSubtitle}
                  onChange={(e) => setPromoSubtitle(e.target.value)}
                  placeholder="Deposit USDT (ERC20 / BEP20) with 0x wager, plus optional Bonus Credits in your separate wallet."
                  className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    CTA Button Label
                  </label>
                  <input
                    type="text"
                    required
                    value={promoCtaText}
                    onChange={(e) => setPromoCtaText(e.target.value)}
                    placeholder="Deposit Now"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">CTA Destination</label>
                  <select
                    value={promoCtaTarget}
                    onChange={(e) =>
                      setPromoCtaTarget(e.target.value as 'wallet' | 'rain' | 'games')
                    }
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="wallet">Wallet &amp; Deposit</option>
                    <option value="rain">Hourly Rain</option>
                    <option value="games">Games Hub</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Highlight Accent</label>
                  <select
                    value={promoAccent}
                    onChange={(e) =>
                      setPromoAccent(e.target.value as 'aurora' | 'emerald' | 'amber')
                    }
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="aurora">Aurora (Colorful Multicolor)</option>
                    <option value="emerald">Emerald (Deposit Promo)</option>
                    <option value="amber">Amber (Bonus / Rain Promo)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{promoMsg}</span>
                <button
                  type="submit"
                  disabled={promoSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {editingBannerId ? 'Save Banner Changes' : 'Post New Banner'}
                </button>
              </div>
            </form>

            {promoBanners.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
                {promoBanners.map((b) => (
                  <div
                    key={b.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#0B0E14]/40 text-xs"
                  >
                    <div className="space-y-0.5 min-w-[220px] flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono text-[10px] font-semibold uppercase ${
                            b.accentColor === 'aurora'
                              ? 'text-cyan-700 dark:text-cyan-300'
                              : b.accentColor === 'amber'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {b.badge}
                        </span>
                        <span className="text-slate-400 dark:text-slate-600">·</span>
                        <span
                          className={`font-mono text-[10px] uppercase ${
                            b.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
                          }`}
                        >
                          {b.enabled ? 'VISIBLE' : 'HIDDEN'}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white">{b.title}</div>
                      {b.subtitle && <div className="text-[11px] text-slate-600 dark:text-slate-400">{b.subtitle}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleBanner(b)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                      >
                        {b.enabled ? (
                          <EyeOff className="w-3 h-3" />
                        ) : (
                          <Eye className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        )}
                        {b.enabled ? 'Hide' : 'Show'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBannerId(b.id);
                          setPromoEnabled(b.enabled);
                          setPromoBadge(b.badge);
                          setPromoTitle(b.title);
                          setPromoSubtitle(b.subtitle);
                          setPromoCtaText(b.ctaText);
                          setPromoCtaTarget(b.ctaTarget);
                          setPromoAccent(b.accentColor);
                          setPromoMsg('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBanner(b)}
                        className="inline-flex items-center p-1.5 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 cursor-pointer"
                        title="Delete banner"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {/* Bot Users Panel */}
          {platformSubTab === 'bots' && (
          <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Bot Users (Chat Activity &amp; Auto Rain Joiners)
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Bots chat randomly with unique avatars and automatically join both Balance &amp; Wager rains (10–15 bots per round winning $0.20–$0.70 each). Bots never drop standalone rains.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-slate-600 dark:text-slate-400">{bots.length} bots active</span>
            </div>

            <form
              onSubmit={handleCreateBot}
              className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Bot Username</label>
                  <input
                    type="text"
                    required
                    value={botUsername}
                    onChange={(e) => setBotUsername(e.target.value)}
                    placeholder="CryptoWhale_99"
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Manual Join Amount (USDT)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1000"
                    required
                    value={botRainUsd}
                    onChange={(e) => setBotRainUsd(e.target.value)}
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <label className="flex items-center gap-2 h-[34px] px-3 bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={botChatEnabled}
                    onChange={(e) => setBotChatEnabled(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Auto Random Chat</span>
                </label>
                <label className="flex items-center gap-2 h-[34px] px-3 bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={botRainEnabled}
                    onChange={(e) => setBotRainEnabled(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>Auto Rain Join</span>
                </label>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Optional Custom Chat Lines (one per line — leave blank for built-in pool)
                  </label>
                  <textarea
                    rows={2}
                    value={botPhrasesInput}
                    onChange={(e) => setBotPhrasesInput(e.target.value)}
                    placeholder={'Just hit 3.5x on Mines!\nWaiting for next Rainbot drop...'}
                    className="w-full bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={botSaving}
                  className="h-[38px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Create Bot User
                </button>
              </div>
              {botMsg && <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{botMsg}</div>}
            </form>

            {bots.length > 0 && (
              <>
                {/* Mobile Bot Cards */}
                <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
                  {bots.map((b) => (
                    <div key={`mb_${b.id}`} className="p-3 bg-slate-50 dark:bg-[#0B0E14]/40 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <PlayerAvatar username={b.username} avatarUrl={b.avatarUrl} size="sm" />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">{b.username}</div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {b.customPhrases?.length
                                ? `${b.customPhrases.length} custom lines`
                                : 'Default chat pool'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBot(b)}
                          className="p-1.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 shrink-0 cursor-pointer"
                          title="Delete bot"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-600 dark:text-slate-400 font-mono">$</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max="1000"
                            value={botRainDrafts[b.id] ?? String(b.rainAmountUsd)}
                            onChange={(e) =>
                              setBotRainDrafts((prev) => ({ ...prev, [b.id]: e.target.value }))
                            }
                            className="w-20 bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-600 dark:text-amber-400"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateBot(b, {
                                rainAmountUsd: Number(botRainDrafts[b.id] ?? b.rainAmountUsd),
                              })
                            }
                            className="px-2 py-1 rounded bg-slate-100 dark:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[11px] text-emerald-600 dark:text-emerald-400 cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleUpdateBot(b, { chatEnabled: !b.chatEnabled })}
                            className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                              b.chatEnabled
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Chat: {b.chatEnabled ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateBot(b, { rainEnabled: !b.rainEnabled })}
                            className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                              b.rainEnabled
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                                : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Rain: {b.rainEnabled ? 'ON' : 'OFF'}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleTriggerBotChat(b)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          <MessageSquarePlus className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          Post Chat
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTriggerBotRain(b)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
                        >
                          <CloudRain className="w-3 h-3" />
                          Join Rain
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Bot Table */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-800/80 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0E14]/60">
                        <th className="py-2.5 px-4">Bot Player</th>
                        <th className="py-2.5 px-4">Manual Join (USDT)</th>
                        <th className="py-2.5 px-4">Auto Chat</th>
                        <th className="py-2.5 px-4">Auto Rain</th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                      {bots.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-[#1A202E]/40">
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2.5">
                              <PlayerAvatar
                                username={b.username}
                                avatarUrl={b.avatarUrl}
                                size="sm"
                              />
                              <div>
                                <div className="font-medium text-slate-900 dark:text-white">{b.username}</div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  {b.customPhrases?.length
                                    ? `${b.customPhrases.length} custom lines`
                                    : 'Default chat pool'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="inline-flex items-center gap-1.5">
                              <span className="text-slate-600 dark:text-slate-400 font-mono">$</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max="1000"
                                value={botRainDrafts[b.id] ?? String(b.rainAmountUsd)}
                                onChange={(e) =>
                                  setBotRainDrafts((prev) => ({ ...prev, [b.id]: e.target.value }))
                                }
                                className="w-24 bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-600 dark:text-amber-400"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  void handleUpdateBot(b, {
                                    rainAmountUsd: Number(botRainDrafts[b.id] ?? b.rainAmountUsd),
                                  })
                                }
                                className="px-2 py-1 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-emerald-600 dark:text-emerald-400 cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => void handleUpdateBot(b, { chatEnabled: !b.chatEnabled })}
                              className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                                b.chatEnabled
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {b.chatEnabled ? 'ON' : 'OFF'}
                            </button>
                          </td>
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => void handleUpdateBot(b, { rainEnabled: !b.rainEnabled })}
                              className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                                b.rainEnabled
                                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                                  : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {b.rainEnabled ? 'ON' : 'OFF'}
                            </button>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => void handleTriggerBotChat(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                              title="Post random chat message now"
                            >
                              <MessageSquarePlus className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                              Chat
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTriggerBotRain(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-[#1A202E] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
                              title="Join active rain round for this bot"
                            >
                              <CloudRain className="w-3 h-3" />
                              Join Rain
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteBot(b)}
                              className="inline-flex items-center p-1.5 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 cursor-pointer"
                              title="Delete bot"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
          )}
        </div>
      )}

      {/* USER DETAILS INSPECTOR MODAL */}
      {detailTargetId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[88vh] bg-white dark:bg-[#131722] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                {userDetails && (
                  <PlayerAvatar
                    username={userDetails.user.username}
                    avatarUrl={userDetails.user.avatarUrl}
                    size="sm"
                    isAdmin={userDetails.user.isAdmin}
                  />
                )}
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {userDetails
                      ? `Player Profile Inspector — ${userDetails.user.username}`
                      : 'Loading Player Details...'}
                  </h3>
                  {userDetails && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                      {userDetails.user.email} · {userDetails.user.id}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailTargetId(null);
                  setUserDetails(null);
                }}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {detailLoading && <div className="text-slate-600 dark:text-slate-400">Loading player telemetry...</div>}
              {detailError && (
                <div className="text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3">
                  {detailError}
                </div>
              )}

              {userDetails && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Main Wallet</div>
                      <div className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {formatCryptoAmount(userDetails.user.balances.USDT)} USDT
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Rain Wallet</div>
                      <div className="text-sm font-mono font-bold text-cyan-700 dark:text-cyan-300 mt-0.5">
                        {formatCryptoAmount(userDetails.user.rainBalanceUsdt || 0)} USDT
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Bonus Wallet</div>
                      <div className="text-sm font-mono font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                        {formatCryptoAmount(userDetails.user.bonusBalanceUsdt)} USDT
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Dep / Wdr</div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                        {formatUsd(userDetails.user.totalDepositedUsd)} /{' '}
                        {formatUsd(userDetails.user.totalWithdrawnUsd || 0)}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Wagered Total</div>
                      <div className="font-mono font-semibold text-sky-700 dark:text-sky-300 mt-0.5">
                        {formatUsd(userDetails.user.wagerCompletedUsd || 0)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1.5">
                      <div className="font-semibold text-slate-900 dark:text-white">Account &amp; Security</div>
                      <div className="text-slate-600 dark:text-slate-400">
                        Auth Method:{' '}
                        <span className="font-mono text-slate-800 dark:text-slate-200 uppercase">
                          {userDetails.user.authMethod}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        2FA:{' '}
                        <span
                          className={`font-mono ${
                            userDetails.user.twoFactorEnabled
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {userDetails.user.twoFactorEnabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        KYC:{' '}
                        <span className="font-mono text-slate-800 dark:text-slate-200 uppercase">
                          {userDetails.user.kyc.status}
                        </span>
                        {userDetails.user.kyc.fullName && ` · ${userDetails.user.kyc.fullName}`}
                        {userDetails.user.kyc.country && ` (${userDetails.user.kyc.country})`}
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        Joined:{' '}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {new Date(userDetails.user.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        Last Active:{' '}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {new Date(userDetails.user.lastActiveAt).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1.5">
                      <div className="font-semibold text-slate-900 dark:text-white">Deposit Addresses &amp; Seeds</div>
                      <div className="text-slate-600 dark:text-slate-400">
                        ERC20:{' '}
                        <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                          {userDetails.user.depositAddresses.ERC20}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        BEP20:{' '}
                        <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                          {userDetails.user.depositAddresses.BEP20}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        Rain / Bonus Wager Left:{' '}
                        <span className="font-mono text-amber-700 dark:text-amber-300">
                          {formatUsd(userDetails.user.rainWagerRemainingUsd || 0)} /{' '}
                          {formatUsd(userDetails.user.bonusWagerRemainingUsd || 0)}
                        </span>
                      </div>
                      {userDetails.user.fairness && (
                        <div className="text-slate-600 dark:text-slate-400">
                          Seed / Nonce:{' '}
                          <span className="font-mono text-slate-800 dark:text-slate-200">
                            {userDetails.user.fairness.clientSeed} (#
                            {userDetails.user.fairness.nonce})
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Quick Admin Actions & Report Downloads */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={exportBusyId === `${userDetails.user.id}:png`}
                      onClick={() => void handleExportUser(userDetails.user.id, 'png')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-800 dark:text-cyan-200 font-semibold cursor-pointer disabled:opacity-45"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      Download Stats PNG
                    </button>
                    <button
                      type="button"
                      disabled={exportBusyId === `${userDetails.user.id}:pdf`}
                      onClick={() => void handleExportUser(userDetails.user.id, 'pdf')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-800 dark:text-sky-200 font-semibold cursor-pointer disabled:opacity-45"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Download Stats PDF
                    </button>
                    {!userDetails.user.isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const targetId = userDetails.user.id;
                            setDetailTargetId(null);
                            setActiveTab('chat');
                            setSelectedChatUserId(targetId);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Open Personal Chat
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const row = users.find((u) => u.id === userDetails.user.id);
                            if (row) {
                              setTipTarget(row);
                              setTipAmount('5.00');
                              setTipNote('');
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold cursor-pointer"
                        >
                          <Gift className="w-3.5 h-3.5" />
                          Tip USDT
                        </button>
                      </>
                    )}
                  </div>

                  {/* User Transactions */}
                  <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-900 dark:text-white">
                      Transactions ({userDetails.transactions.length})
                    </div>
                    {userDetails.transactions.length === 0 ? (
                      <div className="p-4 text-slate-600 dark:text-slate-400">No transactions yet.</div>
                    ) : (
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800/60">
                        {userDetails.transactions.map((t) => (
                          <div
                            key={t.id}
                            className="px-3.5 py-2 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-slate-800 dark:text-slate-200 truncate">
                                <span className="font-mono uppercase text-[10px] text-amber-600 dark:text-amber-400 mr-1.5">
                                  {t.type}
                                </span>
                                {t.details}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500">
                                {new Date(t.createdAt).toLocaleString()} · {t.status || 'approved'}
                              </div>
                            </div>
                            <span
                              className={`font-mono font-semibold shrink-0 ${
                                t.amount >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {t.amount >= 0 ? '+' : ''}
                              {formatCryptoAmount(t.amount)} USDT
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* User Recent Bets */}
                  <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-900 dark:text-white">
                      Recent Bets ({userDetails.recentBets.length})
                    </div>
                    {userDetails.recentBets.length === 0 ? (
                      <div className="p-4 text-slate-600 dark:text-slate-400">No bets placed yet.</div>
                    ) : (
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800/60">
                        {userDetails.recentBets.map((b) => (
                          <div
                            key={b.id}
                            className="px-3.5 py-2 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-slate-800 dark:text-slate-200 capitalize">
                                {b.game} ·{' '}
                                <span className="font-mono text-slate-600 dark:text-slate-400">{b.summary}</span>
                              </div>
                              <div className="text-[10px] font-mono text-slate-500">
                                {new Date(b.createdAt).toLocaleString()} · Wager{' '}
                                {formatCryptoAmount(b.betAmount)} USDT · {b.multiplier.toFixed(2)}x
                              </div>
                            </div>
                            <span
                              className={`font-mono font-semibold shrink-0 ${
                                b.won ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {formatCryptoAmount(b.payoutAmount)} USDT
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ADMIN TIP MODAL */}
      {tipTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131722] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Tip Player — {tipTarget.username}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTipTarget(null)}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSendTip} className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-400">
                Credits the player&apos;s Main USDT Balance immediately, notifies them live, and posts a tip alert in public chat.
              </p>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Tip Amount (USDT)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={tipAmount}
                  onChange={(e) => setTipAmount(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-amber-700 dark:text-amber-300 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Optional Message / Note</label>
                <input
                  type="text"
                  maxLength={120}
                  value={tipNote}
                  onChange={(e) => setTipNote(e.target.value)}
                  placeholder="Thanks for playing on Valence!"
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              {tipFeedback && <p className="text-rose-600 dark:text-rose-400">{tipFeedback}</p>}
              <button
                type="submit"
                disabled={tipSaving}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
              >
                {tipSaving ? 'Sending Tip...' : `Send +$${Number(tipAmount || 0).toFixed(2)} USDT Tip`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Balance Adjustment Modal (Main Balance vs Bonus Credits) */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131722] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Adjust USDT Wallet — {adjustTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdjustBalance} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustMode('credit')}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    adjustMode === 'credit'
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Credit (+)
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustMode('debit')}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    adjustMode === 'debit'
                      ? 'bg-rose-500/20 border-rose-500 text-rose-700 dark:text-rose-300'
                      : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Debit (-)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Target Wallet</label>
                  <select
                    value={adjustWalletType}
                    onChange={(e) => setAdjustWalletType(e.target.value as WalletType)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="bonus">Bonus Wallet (USDT)</option>
                    <option value="rain">Rain Wallet (USDT)</option>
                    <option value="main">Main Wallet (USDT)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Amount (USDT)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {adjustMode === 'credit' &&
                (adjustWalletType === 'bonus' || adjustWalletType === 'rain') && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-600 dark:text-slate-400">
                        Required {adjustWalletType === 'rain' ? 'Rain' : 'Bonus'} Wager (USD)
                      </label>
                      <div className="flex items-center gap-1">
                        {[0, 1, 3, 5].map((mult) => {
                          const usdBase = Number(adjustAmount) || 0;
                          return (
                            <button
                              key={mult}
                              type="button"
                              onClick={() => setAdjustWagerUsd((usdBase * mult).toFixed(2))}
                              className="px-1.5 py-0.5 rounded bg-slate-50 dark:bg-[#0B0E14] hover:bg-slate-100 dark:hover:bg-[#1A202E] border border-slate-300 dark:border-slate-700 text-[10px] font-mono text-amber-700 dark:text-amber-300 cursor-pointer"
                            >
                              {mult === 0 ? 'None' : `${mult}x`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={adjustWagerUsd}
                      onChange={(e) => setAdjustWagerUsd(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-amber-700 dark:text-amber-300 focus:outline-none focus:border-amber-500"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      {adjustWalletType === 'rain' ? 'Rain Wallet' : 'Bonus Wallet'} funds stay separate from Main Wallet and transfer to Main once required wager clears at ≥ 1.20x.
                    </p>
                  </div>
                )}

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Mandatory Audit Reason</label>
                <input
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Promotional bonus or manual reconciliation"
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>

              {actionError && <p className="text-rose-600 dark:text-rose-400">{actionError}</p>}

              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
              >
                Apply Balance Adjustment
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Individual Player USDT Deposit Addresses Modal */}
      {addressTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#131722] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Custom USDT Deposit Addresses — {addressTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setAddressTarget(null)}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAddresses} className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-400">
                Set your own USDT ERC20 and BEP20 deposit addresses for this player. Changes appear immediately in their Wallet Deposit tab.
              </p>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">USDT (ERC20) Deposit Address</label>
                <input
                  type="text"
                  required
                  value={editErc20Addr}
                  onChange={(e) => setEditErc20Addr(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">USDT (BEP20) Deposit Address</label>
                <input
                  type="text"
                  required
                  value={editBep20Addr}
                  onChange={(e) => setEditBep20Addr(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {addressMsg && <p className="text-rose-600 dark:text-rose-400">{addressMsg}</p>}

              <button
                type="submit"
                disabled={addressSaving}
                className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
              >
                Save Player Deposit Addresses
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Deposit / Withdrawal Review Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131722] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white capitalize">
                {reviewTarget.decision} {reviewTarget.tx.type} — {reviewTarget.tx.username}
              </h3>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReview} className="p-5 space-y-3 text-xs">
              <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1 font-mono">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Amount</span>
                  <span className="text-slate-900 dark:text-white font-semibold">
                    {formatCryptoAmount(Math.abs(reviewTarget.tx.amount))} USDT
                    {reviewTarget.tx.network ? ` (${reviewTarget.tx.network})` : ''}
                  </span>
                </div>
                {reviewTarget.tx.address && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 break-all pt-1">
                    Address: {reviewTarget.tx.address}
                  </div>
                )}
              </div>

              {reviewTarget.decision === 'approve' && (
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">
                    Blockchain TX Hash (Optional)
                  </label>
                  <input
                    type="text"
                    value={reviewTxHash}
                    onChange={(e) => setReviewTxHash(e.target.value)}
                    placeholder="0x..."
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">
                  {reviewTarget.decision === 'reject'
                    ? 'Rejection Reason'
                    : 'Admin Note (Optional)'}
                </label>
                <input
                  type="text"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder={
                    reviewTarget.decision === 'reject'
                      ? 'e.g. Deposit not received or invalid destination address'
                      : 'Optional confirmation note'
                  }
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>

              {reviewError && <p className="text-rose-600 dark:text-rose-400">{reviewError}</p>}

              <button
                type="submit"
                disabled={reviewSaving}
                className={`w-full py-2.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50 ${
                  reviewTarget.decision === 'approve'
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-rose-500 hover:bg-rose-400 text-white'
                }`}
              >
                {reviewTarget.decision === 'approve'
                  ? reviewTarget.tx.type === 'deposit'
                    ? 'Confirm & Credit Deposit'
                    : 'Confirm & Mark Paid'
                  : reviewTarget.tx.type === 'withdrawal'
                  ? 'Reject & Refund Balance'
                  : 'Reject Deposit'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
