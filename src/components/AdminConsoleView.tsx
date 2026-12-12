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
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Gift,
  Globe,
  HelpCircle,
  History,
  Image as ImageIcon,
  KeyRound,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquarePlus,
  Pencil,
  Percent,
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
  UploadCloud,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { signInWithGooglePopup } from '../lib/firebase';
import {
  readLegacyFirestoreSnapshot,
  type LegacyFirestorePayload,
} from '../lib/firestoreLegacyImport';
import { ALL_GAME_LABELS, DEFAULT_SITE_SETTINGS } from '../lib/siteSettings';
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
  AnnouncementCtaTarget,
  AnnouncementTone,
  BotUserRow,
  CashCodeRecord,
  CoinDropRecord,
  DepositCurrencyConfig,
  EmailLogRecord,
  GameHouseEdges,
  GameType,
  KycStatus,
  PromoBannerConfig,
  RainConfig,
  SiteSettings,
  SupportMessage,
  TransactionRecord,
  TriviaDropRecord,
  WagerRaceRecord,
  WalletType,
} from '../types';
import { CurrencyBadge, formatCryptoAmount, formatUsd, NetworkLabel } from './CryptoIcon';
import { PlayerAvatar } from './PlayerAvatar';

interface AdminConsoleViewProps {
  queueRefreshTick?: number;
  latestSupportMessage?: SupportMessage | null;
  focusPersonalChatUserId?: string | null;
  siteSettings?: SiteSettings;
  onConsumeFocusPersonalChat?: () => void;
  onConfigUpdated: (cfg: RainConfig) => void;
  onSiteSettingsUpdated?: (settings: SiteSettings) => void;
  onPromosUpdated?: (banners: PromoBannerConfig[]) => void;
  onDepositCurrenciesUpdated?: (currencies: DepositCurrencyConfig[]) => void;
}

type AdminTab = 'requests' | 'history' | 'users' | 'chat' | 'platform';
type ChatSubTab = 'studio' | 'inbox';
type PlatformSubTab =
  | 'site_cms'
  | 'email_alerts'
  | 'data_recovery'
  | 'balance_rain'
  | 'wager_rain'
  | 'wager_race'
  | 'house_edge'
  | 'cash_codes'
  | 'currencies'
  | 'banners'
  | 'bots';

const ADMIN_GAME_EDGE_CONFIG: {
  id: GameType;
  label: string;
  defaultEdge: number;
  note: string;
}[] = [
  { id: 'mines', label: 'Mines', defaultEdge: 1, note: 'Scales gem cashout multipliers cleanly.' },
  { id: 'dice', label: 'Dice', defaultEdge: 1, note: 'Controls over/under multiplier (100 - edge) / winChance.' },
  { id: 'tower', label: 'Tower', defaultEdge: 1, note: 'Scales all 8 climbing tier multipliers.' },
  { id: 'blackjack', label: 'Blackjack', defaultEdge: 0.5, note: 'Scales winning payouts (3:2 natural & standard 1:1).' },
  { id: 'baccarat', label: 'Baccarat', defaultEdge: 1, note: 'Scales Player, Banker & Tie payout returns.' },
  { id: 'limbo', label: 'Limbo', defaultEdge: 1, note: 'Determines crash distribution and win chance ceiling.' },
  { id: 'keno', label: 'Keno', defaultEdge: 1, note: 'Scales all Keno risk-preset payout tables.' },
  { id: 'crash', label: 'Crash', defaultEdge: 1, note: 'Controls crash point distribution (100 - edge) / r.' },
  { id: 'slide', label: 'Slide', defaultEdge: 1, note: 'Controls landed reel multiplier curve.' },
  { id: 'color_game', label: 'Color Game', defaultEdge: 1, note: 'Scales Red (45%), Green (45%) & Violet (10%) payouts.' },
];

function buildDefaultEdgeDraft(): Record<GameType, string> {
  return {
    mines: '1',
    dice: '1',
    tower: '1',
    blackjack: '0.5',
    baccarat: '1',
    limbo: '1',
    keno: '1',
    crash: '1',
    slide: '1',
    color_game: '1',
  };
}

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
  siteSettings: propSiteSettings,
  onConsumeFocusPersonalChat,
  onConfigUpdated,
  onSiteSettingsUpdated,
  onPromosUpdated,
  onDepositCurrenciesUpdated,
}: AdminConsoleViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('requests');
  const [chatSubTab, setChatSubTab] = useState<ChatSubTab>('studio');
  const [platformSubTab, setPlatformSubTab] = useState<PlatformSubTab>('site_cms');
  const [mobileThreadView, setMobileThreadView] = useState(false);

  const [siteDraft, setSiteDraft] = useState<SiteSettings>(() => ({
    ...DEFAULT_SITE_SETTINGS,
    ...(propSiteSettings || {}),
  }));
  const [siteSaving, setSiteSaving] = useState(false);
  const [siteMsg, setSiteMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [clearChatConfirm, setClearChatConfirm] = useState(false);
  const [clearChatBusy, setClearChatBusy] = useState(false);
  const [clearChatMsg, setClearChatMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Legacy Firestore Data Recovery State
  const [legacyPayload, setLegacyPayload] = useState<LegacyFirestorePayload | null>(null);
  const [legacyScanning, setLegacyScanning] = useState(false);
  const [legacyImporting, setLegacyImporting] = useState(false);
  const [legacyGoogleBusy, setLegacyGoogleBusy] = useState(false);
  const [legacyMode, setLegacyMode] = useState<'merge_restore' | 'overwrite'>('merge_restore');
  const [legacyStatus, setLegacyStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [flushDbBusy, setFlushDbBusy] = useState(false);
  const [flushDbMsg, setFlushDbMsg] = useState<{ ok: boolean; text: string } | null>(null);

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
  const [wagerRaces, setWagerRaces] = useState<WagerRaceRecord[]>([]);
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  // Wager Race Manager state
  const [wrTitle, setWrTitle] = useState('Hourly USDT Wager Sprint');
  const [wrPrizePool, setWrPrizePool] = useState('25.00');
  const [wrPrizeSplits, setWrPrizeSplits] = useState('50, 30, 20');
  const [wrDurationMins, setWrDurationMins] = useState('60');
  const [wrMinOdd, setWrMinOdd] = useState('1.20');
  const [wrWalletType, setWrWalletType] = useState<'main' | 'bonus'>('main');
  const [wrWagerMult, setWrWagerMult] = useState('0');
  const [wrNotifyEmail, setWrNotifyEmail] = useState(false);
  const [wrSaving, setWrSaving] = useState(false);
  const [wrMsg, setWrMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Per-user Rain Bypass / Adjust Wager / Milestone state
  const [rainBypassBusyId, setRainBypassBusyId] = useState<string | null>(null);
  const [addWagerMode, setAddWagerMode] = useState<'add' | 'remove'>('add');
  const [addWagerScope, setAddWagerScope] = useState<'total' | 'bonus' | 'rain'>('total');
  const [addWagerAmount, setAddWagerAmount] = useState('100');
  const [addWagerOdd, setAddWagerOdd] = useState('1.25');
  const [addWagerReason, setAddWagerReason] = useState('');
  const [addWagerSaving, setAddWagerSaving] = useState(false);
  const [addWagerMsg, setAddWagerMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [msTitle, setMsTitle] = useState('VIP Wager Milestone');
  const [msTargetWager, setMsTargetWager] = useState('500');
  const [msMinOdd, setMsMinOdd] = useState('1.20');
  const [msRewardUsdt, setMsRewardUsdt] = useState('10.00');
  const [msWalletType, setMsWalletType] = useState<'main' | 'bonus'>('main');
  const [msWagerMult, setMsWagerMult] = useState('0');
  const [msSaving, setMsSaving] = useState(false);
  const [msMsg, setMsMsg] = useState<{ ok: boolean; text: string } | null>(null);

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

  // Per-game House Edge (%) state
  const [gameEdgesDraft, setGameEdgesDraft] = useState<Record<GameType, string>>(buildDefaultEdgeDraft);
  const [edgeSaving, setEdgeSaving] = useState(false);
  const [edgeMsg, setEdgeMsg] = useState<{ ok: boolean; text: string } | null>(null);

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
  const [ccNotifyEmail, setCcNotifyEmail] = useState(false);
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

  // Quick Wager Add/Remove modal state (Users table)
  const [wagerTargetUser, setWagerTargetUser] = useState<AdminUserRow | null>(null);
  const [modalWagerMode, setModalWagerMode] = useState<'add' | 'remove'>('add');
  const [modalWagerScope, setModalWagerScope] = useState<'total' | 'bonus' | 'rain'>('total');
  const [modalWagerAmount, setModalWagerAmount] = useState('100');
  const [modalWagerOdd, setModalWagerOdd] = useState('1.25');
  const [modalWagerReason, setModalWagerReason] = useState('');
  const [modalWagerSaving, setModalWagerSaving] = useState(false);
  const [modalWagerError, setModalWagerError] = useState('');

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
  const [promoNotifyEmail, setPromoNotifyEmail] = useState(true);
  const [promoMsg, setPromoMsg] = useState('');
  const [promoSaving, setPromoSaving] = useState(false);

  // Email Alerts & Promotional Blast state
  const [emailProviderInfo, setEmailProviderInfo] = useState<{
    configured: boolean;
    provider: 'smtp' | 'resend' | 'none';
    fromAddress: string;
    resendAccessLevel?: 'full' | 'sending_only' | 'unknown';
    resendDomains?: Array<{ id: string; name: string; status: string; region?: string }>;
  } | null>(null);
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [emailStatusLoading, setEmailStatusLoading] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testEmailBusy, setTestEmailBusy] = useState(false);
  const [testEmailMsg, setTestEmailMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [promoEmailAudience, setPromoEmailAudience] = useState<'all' | 'deposited' | 'no_deposit'>('all');
  const [promoEmailBadge, setPromoEmailBadge] = useState('SPECIAL PROMOTION');
  const [promoEmailSubject, setPromoEmailSubject] = useState('');
  const [promoEmailHeadline, setPromoEmailHeadline] = useState('');
  const [promoEmailMessage, setPromoEmailMessage] = useState('');
  const [promoEmailCode, setPromoEmailCode] = useState('');
  const [promoEmailCta, setPromoEmailCta] = useState('Claim Bonus Now');
  const [promoEmailBusy, setPromoEmailBusy] = useState(false);
  const [promoEmailMsg, setPromoEmailMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [emailAutoSaving, setEmailAutoSaving] = useState(false);
  const [emailAutoMsg, setEmailAutoMsg] = useState<{ ok: boolean; text: string } | null>(null);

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
        siteSettings?: SiteSettings;
        promoBanners?: PromoBannerConfig[];
        depositCurrencies?: DepositCurrencyConfig[];
        cashCodes?: CashCodeRecord[];
        coinDrops?: CoinDropRecord[];
        triviaDrops?: TriviaDropRecord[];
        wagerRaces?: WagerRaceRecord[];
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
      if (res.rainConfig.gameHouseEdges) {
        const nextEdges = buildDefaultEdgeDraft();
        for (const item of ADMIN_GAME_EDGE_CONFIG) {
          const val = res.rainConfig.gameHouseEdges[item.id];
          if (typeof val === 'number' && Number.isFinite(val)) {
            nextEdges[item.id] = String(val);
          }
        }
        setGameEdgesDraft(nextEdges);
      }
      onConfigUpdated(res.rainConfig);

      const resolvedSite = res.siteSettings ?? res.rainConfig.siteSettings;
      if (resolvedSite) {
        const mergedSite = { ...DEFAULT_SITE_SETTINGS, ...resolvedSite };
        setSiteDraft(mergedSite);
        onSiteSettingsUpdated?.(mergedSite);
      }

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
      if (Array.isArray(res.wagerRaces)) {
        setWagerRaces(res.wagerRaces);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, [onConfigUpdated, onSiteSettingsUpdated, onPromosUpdated, onDepositCurrenciesUpdated]);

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

  const fetchEmailStatus = useCallback(async (forceRefresh = false) => {
    setEmailStatusLoading(true);
    try {
      const res = await apiRequest<{
        provider: {
          configured: boolean;
          provider: 'smtp' | 'resend' | 'none';
          fromAddress: string;
          resendAccessLevel?: 'full' | 'sending_only' | 'unknown';
          resendDomains?: Array<{ id: string; name: string; status: string; region?: string }>;
        };
        logs: EmailLogRecord[];
      }>(forceRefresh ? '/api/admin/emails/status?refresh=1' : '/api/admin/emails/status');
      setEmailProviderInfo(res.provider);
      setEmailLogs(res.logs || []);
    } catch {
      // Ignore transient poll errors
    } finally {
      setEmailStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
    void fetchSupportThreads();
    void fetchEmailStatus();
  }, [queueRefreshTick, fetchOverview, fetchSupportThreads, fetchEmailStatus]);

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

  const handleScanLegacyFirestore = async () => {
    setLegacyStatus(null);
    setLegacyScanning(true);
    try {
      const payload = await readLegacyFirestoreSnapshot();
      setLegacyPayload(payload);
      const s = payload.summary;
      setLegacyStatus({
        ok: true,
        text: `Scanned Firestore (${s.databaseId}): found ${s.adminUsersCount} admin user docs, ${s.playersCount} player profiles, $${s.totalUsdBalancesPreview.toFixed(2)} combined USDT, $${s.totalWageredPreview.toFixed(2)} total wagered, ${s.adminTransactionsCount + s.playerTransactionsCount} transactions, and ${s.recentBetsCount} bets.`,
      });
    } catch (err) {
      setLegacyStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to scan legacy Firestore database.',
      });
    } finally {
      setLegacyScanning(false);
    }
  };

  const handleGoogleUnlockFirestore = async () => {
    setLegacyStatus(null);
    setLegacyGoogleBusy(true);
    try {
      await signInWithGooglePopup();
      await handleScanLegacyFirestore();
    } catch (err) {
      setLegacyStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Google sign-in failed.',
      });
    } finally {
      setLegacyGoogleBusy(false);
    }
  };

  const handleImportLegacyFirestore = async () => {
    if (!legacyPayload) return;
    setLegacyStatus(null);
    setLegacyImporting(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        imported: {
          createdUsers: number;
          restoredUsers: number;
          transactions: number;
          bets: number;
          supportMessages: number;
          chatMessages: number;
          bots: number;
          promoBanners: number;
          depositCurrencies: number;
          cashCodes: number;
        };
      }>('/api/admin/import-firestore', {
        method: 'POST',
        body: JSON.stringify({
          mode: legacyMode,
          adminUsers: legacyPayload.adminUsers,
          players: legacyPayload.players,
          adminTransactions: legacyPayload.adminTransactions,
          playerTransactions: legacyPayload.playerTransactions,
          supportMessages: legacyPayload.supportMessages,
          recentBets: legacyPayload.recentBets,
          chatMessages: legacyPayload.chatMessages,
          bots: legacyPayload.bots,
          promoBanners: legacyPayload.promoBanners,
          depositCurrencies: legacyPayload.depositCurrencies,
          cashCodes: legacyPayload.cashCodes,
          platformConfig: legacyPayload.platformConfig,
          rainState: legacyPayload.rainState,
        }),
      });
      const imp = res.imported;
      setLegacyStatus({
        ok: true,
        text: `Restored into Cloud SQL PostgreSQL: +${imp.createdUsers} new users, ${imp.restoredUsers} updated accounts, ${imp.transactions} transactions, ${imp.bets} bets, ${imp.supportMessages} support messages, ${imp.cashCodes} cash codes.`,
      });
      await fetchOverview();
      await fetchSupportThreads();
    } catch (err) {
      setLegacyStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to import legacy data into PostgreSQL.',
      });
    } finally {
      setLegacyImporting(false);
    }
  };

  const handleFlushToPostgres = async () => {
    setFlushDbMsg(null);
    setFlushDbBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        savedAt: number;
        counts: {
          users: number;
          transactions: number;
          bets: number;
          cashCodes: number;
          bots: number;
          promoBanners: number;
          depositCurrencies: number;
          chatMessages: number;
          supportMessages: number;
        };
      }>('/api/admin/flush-db', { method: 'POST', body: JSON.stringify({}) });
      const timeLabel = new Date(res.savedAt).toLocaleTimeString();
      setFlushDbMsg({
        ok: true,
        text: `Saved all data to PostgreSQL at ${timeLabel}: ${res.counts.users} users, ${res.counts.transactions} txs, ${res.counts.bets} bets, ${res.counts.cashCodes} cash codes, ${res.counts.supportMessages} support msgs.`,
      });
      void fetchOverview();
    } catch (err) {
      setFlushDbMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save state to PostgreSQL.',
      });
    } finally {
      setFlushDbBusy(false);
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

  const handleSaveGameEdges = async (e: React.FormEvent) => {
    e.preventDefault();
    setEdgeMsg(null);
    setEdgeSaving(true);
    try {
      const payload: Partial<GameHouseEdges> = {};
      for (const item of ADMIN_GAME_EDGE_CONFIG) {
        const parsed = Number(gameEdgesDraft[item.id]);
        if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 25) {
          throw new Error(`${item.label} house edge must be between 0.1% and 25%.`);
        }
        payload[item.id] = Number(parsed.toFixed(2));
      }
      const res = await apiRequest<{ rainConfig: RainConfig }>('/api/admin/game-edges', {
        method: 'POST',
        body: JSON.stringify({ gameHouseEdges: payload }),
      });
      onConfigUpdated(res.rainConfig);
      setEdgeMsg({
        ok: true,
        text: 'House edge & RTP rules saved to PostgreSQL and applied live across all 10 games.',
      });
      void fetchOverview();
    } catch (err) {
      setEdgeMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to update game house edges.',
      });
    } finally {
      setEdgeSaving(false);
    }
  };

  const handleResetGameEdges = async () => {
    setEdgeMsg(null);
    setEdgeSaving(true);
    try {
      const res = await apiRequest<{ rainConfig: RainConfig }>('/api/admin/game-edges', {
        method: 'POST',
        body: JSON.stringify({ resetDefaults: true }),
      });
      setGameEdgesDraft(buildDefaultEdgeDraft());
      onConfigUpdated(res.rainConfig);
      setEdgeMsg({
        ok: true,
        text: 'All 10 game house edges reset to factory defaults.',
      });
      void fetchOverview();
    } catch (err) {
      setEdgeMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to reset house edges.',
      });
    } finally {
      setEdgeSaving(false);
    }
  };

  const handleSaveSiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSiteMsg(null);
    setSiteSaving(true);
    try {
      const res = await apiRequest<{ siteSettings: SiteSettings; rainConfig: RainConfig }>(
        '/api/admin/site-settings',
        {
          method: 'POST',
          body: JSON.stringify(siteDraft),
        }
      );
      const merged = { ...DEFAULT_SITE_SETTINGS, ...res.siteSettings };
      setSiteDraft(merged);
      onSiteSettingsUpdated?.(merged);
      if (res.rainConfig) onConfigUpdated(res.rainConfig);
      setSiteMsg({
        ok: true,
        text: 'Website settings saved to PostgreSQL and broadcast live.',
      });
      void fetchOverview();
    } catch (err) {
      setSiteMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save website settings.',
      });
    } finally {
      setSiteSaving(false);
    }
  };

  const handleResetSiteSettings = async () => {
    setSiteMsg(null);
    setSiteSaving(true);
    try {
      const res = await apiRequest<{ siteSettings: SiteSettings; rainConfig: RainConfig }>(
        '/api/admin/site-settings',
        {
          method: 'POST',
          body: JSON.stringify({ resetDefaults: true }),
        }
      );
      const merged = { ...DEFAULT_SITE_SETTINGS, ...res.siteSettings };
      setSiteDraft(merged);
      onSiteSettingsUpdated?.(merged);
      if (res.rainConfig) onConfigUpdated(res.rainConfig);
      setSiteMsg({
        ok: true,
        text: 'Website controls reset to factory defaults.',
      });
      void fetchOverview();
    } catch (err) {
      setSiteMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to reset website controls.',
      });
    } finally {
      setSiteSaving(false);
    }
  };

  const handleSaveEmailAutomation = async () => {
    setEmailAutoMsg(null);
    setEmailAutoSaving(true);
    try {
      const res = await apiRequest<{ siteSettings: SiteSettings; rainConfig: RainConfig }>(
        '/api/admin/site-settings',
        {
          method: 'POST',
          body: JSON.stringify(siteDraft),
        }
      );
      const merged = { ...DEFAULT_SITE_SETTINGS, ...res.siteSettings };
      setSiteDraft(merged);
      onSiteSettingsUpdated?.(merged);
      if (res.rainConfig) onConfigUpdated(res.rainConfig);
      setEmailAutoMsg({
        ok: true,
        text: 'Automatic email notification switches saved to PostgreSQL.',
      });
    } catch (err) {
      setEmailAutoMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save email automation switches.',
      });
    } finally {
      setEmailAutoSaving(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestEmailMsg(null);
    setTestEmailBusy(true);
    try {
      const res = await apiRequest<{
        status: 'sent' | 'queued_no_provider' | 'failed';
        provider: 'smtp' | 'resend' | 'none';
        emailId?: string;
        error?: string;
        providerInfo: { configured: boolean; provider: 'smtp' | 'resend' | 'none'; fromAddress: string };
        logs: EmailLogRecord[];
      }>('/api/admin/emails/test', {
        method: 'POST',
        body: JSON.stringify({ recipientEmail: testEmailTo.trim() || undefined }),
      });
      setEmailProviderInfo(res.providerInfo);
      setEmailLogs(res.logs || []);
      if (res.status === 'sent') {
        setTestEmailMsg({
          ok: true,
          text: `Test email sent successfully via ${res.provider.toUpperCase()}${res.emailId ? ` (ID: ${res.emailId})` : ''}!`,
        });
      } else if (res.status === 'queued_no_provider') {
        setTestEmailMsg({
          ok: false,
          text: 'Test email logged, but no email provider (RESEND_API_KEY or SMTP) is configured in Settings -> Secrets yet.',
        });
      } else {
        setTestEmailMsg({
          ok: false,
          text: res.error || 'Email delivery failed. Check your SMTP/Resend credentials in Secrets.',
        });
      }
    } catch (err) {
      setTestEmailMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to send test email.',
      });
    } finally {
      setTestEmailBusy(false);
    }
  };

  const handleSendPromoEmailBlast = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoEmailMsg(null);
    setPromoEmailBusy(true);
    try {
      const res = await apiRequest<{
        summary: {
          totalMatched: number;
          sent: number;
          queuedNoProvider: number;
          failed: number;
          skippedOptOut: number;
        };
        providerInfo: { configured: boolean; provider: 'smtp' | 'resend' | 'none'; fromAddress: string };
        logs: EmailLogRecord[];
      }>('/api/admin/emails/send-promotion', {
        method: 'POST',
        body: JSON.stringify({
          audience: promoEmailAudience,
          badge: promoEmailBadge.trim() || 'PROMOTION',
          subject: promoEmailSubject.trim(),
          headline: promoEmailHeadline.trim(),
          message: promoEmailMessage.trim(),
          promoCode: promoEmailCode.trim() || undefined,
          ctaLabel: promoEmailCta.trim() || undefined,
        }),
      });
      setEmailProviderInfo(res.providerInfo);
      setEmailLogs(res.logs || []);
      const s = res.summary;
      setPromoEmailMsg({
        ok: s.sent > 0 || (s.totalMatched === 0 && s.failed === 0),
        text: `Processed ${s.totalMatched} players: ${s.sent} sent, ${s.queuedNoProvider} awaiting SMTP/Resend key, ${s.skippedOptOut} opted out, ${s.failed} failed.`,
      });
      if (s.sent > 0) {
        setPromoEmailSubject('');
        setPromoEmailHeadline('');
        setPromoEmailMessage('');
        setPromoEmailCode('');
      }
    } catch (err) {
      setPromoEmailMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to send promotional email campaign.',
      });
    } finally {
      setPromoEmailBusy(false);
    }
  };

  const handleClearPublicChat = async () => {
    setClearChatMsg(null);
    setClearChatBusy(true);
    try {
      await apiRequest('/api/admin/chat/clear', { method: 'POST' });
      setClearChatConfirm(false);
      setClearChatMsg({ ok: true, text: 'Public chatroom cleared for all players.' });
    } catch (err) {
      setClearChatMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to clear public chat.',
      });
    } finally {
      setClearChatBusy(false);
    }
  };

  const toggleDisabledGame = (game: GameType) => {
    setSiteDraft((prev) => {
      const exists = prev.disabledGames.includes(game);
      return {
        ...prev,
        disabledGames: exists
          ? prev.disabledGames.filter((g) => g !== game)
          : [...prev.disabledGames, game],
      };
    });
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
        ...(editingBannerId ? {} : { notifyUsersByEmail: promoNotifyEmail }),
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
        editingBannerId
          ? 'Promotional banner updated live.'
          : promoNotifyEmail && promoEnabled
            ? 'New promotional banner added live & player promo emails queued.'
            : 'New promotional banner added live.'
      );
      resetBannerForm();
      void fetchOverview();
      void fetchEmailStatus();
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

  const handleStartWagerRace = async (e: React.FormEvent) => {
    e.preventDefault();
    setWrMsg(null);
    setWrSaving(true);
    try {
      const splits = wrPrizeSplits
        .split(/[\s,]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
      const res = await apiRequest<{ race: WagerRaceRecord; wagerRaces: WagerRaceRecord[] }>(
        '/api/admin/wager-race/start',
        {
          method: 'POST',
          body: JSON.stringify({
            title: wrTitle.trim(),
            prizePoolUsdt: Number(wrPrizePool),
            prizeSplits: splits.length > 0 ? splits : [50, 30, 20],
            durationMinutes: Math.max(1, Math.round(Number(wrDurationMins) || 60)),
            minOdd: Math.max(1.01, Number(wrMinOdd) || 1.2),
            walletType: wrWalletType,
            wagerMultiplier: wrWalletType === 'bonus' ? Math.max(0, Number(wrWagerMult) || 0) : 0,
            notifyUsersByEmail: wrNotifyEmail,
          }),
        }
      );
      setWagerRaces(res.wagerRaces);
      setWrMsg({
        ok: true,
        text: `Started Wager Race "${res.race.title}" ($${res.race.prizePoolUsdt.toFixed(2)} USDT pool)${wrNotifyEmail ? ' & emailed subscribed players' : ''}!`,
      });
      void fetchOverview();
      if (wrNotifyEmail) void fetchEmailStatus();
    } catch (err) {
      setWrMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to start wager race.',
      });
    } finally {
      setWrSaving(false);
    }
  };

  const handleSettleWagerRace = async (raceId: string) => {
    setWrMsg(null);
    try {
      const res = await apiRequest<{ race: WagerRaceRecord; wagerRaces: WagerRaceRecord[] }>(
        `/api/admin/wager-race/${raceId}/settle`,
        { method: 'POST' }
      );
      setWagerRaces(res.wagerRaces);
      setWrMsg({
        ok: true,
        text: `Settled "${res.race.title}" · $${res.race.totalDistributedUsdt.toFixed(2)} USDT distributed.`,
      });
      void fetchOverview();
    } catch (err) {
      setWrMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to settle wager race.',
      });
    }
  };

  const handleCancelWagerRace = async (raceId: string) => {
    setWrMsg(null);
    try {
      const res = await apiRequest<{ wagerRaces: WagerRaceRecord[] }>(
        `/api/admin/wager-race/${raceId}`,
        { method: 'DELETE' }
      );
      setWagerRaces(res.wagerRaces);
      setWrMsg({ ok: true, text: 'Wager race cancelled/removed.' });
      void fetchOverview();
    } catch (err) {
      setWrMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to remove wager race.',
      });
    }
  };

  const handleToggleRainBypass = async (targetUserId: string, nextBypass: boolean) => {
    setRainBypassBusyId(targetUserId);
    setError('');
    try {
      await apiRequest(`/api/admin/users/${targetUserId}/rain-bypass`, {
        method: 'POST',
        body: JSON.stringify({
          bypass: nextBypass,
          reason: nextBypass ? 'Admin VIP Rain Pass enabled' : 'Admin VIP Rain Pass revoked',
        }),
      });
      setUsers((prev) =>
        prev.map((u) =>
          u.id === targetUserId ? { ...u, rainBypassRequirements: nextBypass } : u
        )
      );
      setUserDetails((prev) =>
        prev && prev.user.id === targetUserId
          ? { ...prev, user: { ...prev.user, rainBypassRequirements: nextBypass } }
          : prev
      );
      void fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update rain bypass.');
    } finally {
      setRainBypassBusyId(null);
    }
  };

  const handleAddUserWager = async (e: React.FormEvent, targetUserId: string) => {
    e.preventDefault();
    setAddWagerMsg(null);
    setAddWagerSaving(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        mode: 'add' | 'remove';
        wagerTarget: 'total' | 'bonus' | 'rain';
        adjustedAmountUsd: number;
        totalWagerCompletedUsd: number;
        rainWagerRemainingUsd: number;
        bonusWagerRemainingUsd: number;
      }>(`/api/admin/users/${targetUserId}/wager`, {
        method: 'POST',
        body: JSON.stringify({
          mode: addWagerMode,
          wagerTarget: addWagerScope,
          amountUsd: Number(addWagerAmount),
          odd: Number(addWagerOdd) || 1.25,
          reason:
            addWagerReason.trim() ||
            (addWagerMode === 'remove' ? 'Admin wager deduction' : 'Admin manual wager credit'),
        }),
      });
      const scopeName =
        res.wagerTarget === 'bonus'
          ? 'Bonus Wager Req'
          : res.wagerTarget === 'rain'
            ? 'Rain Wager Req'
            : 'Total Wager';
      const updatedVal =
        res.wagerTarget === 'bonus'
          ? res.bonusWagerRemainingUsd
          : res.wagerTarget === 'rain'
            ? res.rainWagerRemainingUsd
            : res.totalWagerCompletedUsd;
      setAddWagerMsg({
        ok: true,
        text: `${res.mode === 'remove' ? 'Removed -' : 'Added +'}$${res.adjustedAmountUsd.toFixed(2)} ${scopeName} (now $${updatedVal.toFixed(2)}).`,
      });
      setAddWagerReason('');
      await openUserDetails(targetUserId);
      void fetchOverview();
    } catch (err) {
      setAddWagerMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to adjust player wager.',
      });
    } finally {
      setAddWagerSaving(false);
    }
  };

  const handleModalAdjustWager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wagerTargetUser) return;
    setModalWagerError('');
    setModalWagerSaving(true);
    try {
      await apiRequest(`/api/admin/users/${wagerTargetUser.id}/wager`, {
        method: 'POST',
        body: JSON.stringify({
          mode: modalWagerMode,
          wagerTarget: modalWagerScope,
          amountUsd: Number(modalWagerAmount),
          odd: Number(modalWagerOdd) || 1.25,
          reason:
            modalWagerReason.trim() ||
            (modalWagerMode === 'remove' ? 'Admin wager deduction' : 'Admin manual wager credit'),
        }),
      });
      setWagerTargetUser(null);
      setModalWagerReason('');
      void fetchOverview();
      if (detailTargetId === wagerTargetUser.id) {
        await openUserDetails(wagerTargetUser.id);
      }
    } catch (err) {
      setModalWagerError(err instanceof Error ? err.message : 'Wager adjustment failed.');
    } finally {
      setModalWagerSaving(false);
    }
  };

  const handleCreateMilestone = async (e: React.FormEvent, targetUserId: string) => {
    e.preventDefault();
    setMsMsg(null);
    setMsSaving(true);
    try {
      await apiRequest(`/api/admin/users/${targetUserId}/milestones`, {
        method: 'POST',
        body: JSON.stringify({
          title: msTitle.trim(),
          targetWagerUsd: Number(msTargetWager),
          minOdd: Number(msMinOdd) || 1.2,
          rewardUsdt: Number(msRewardUsdt),
          walletType: msWalletType,
          wagerMultiplier: msWalletType === 'bonus' ? Math.max(0, Number(msWagerMult) || 0) : 0,
        }),
      });
      setMsMsg({ ok: true, text: 'Personal wager milestone assigned to player.' });
      await openUserDetails(targetUserId);
      void fetchOverview();
    } catch (err) {
      setMsMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to create wager milestone.',
      });
    } finally {
      setMsSaving(false);
    }
  };

  const handleCancelMilestone = async (targetUserId: string, milestoneId: string) => {
    setMsMsg(null);
    try {
      await apiRequest(`/api/admin/users/${targetUserId}/milestones/${milestoneId}`, {
        method: 'DELETE',
      });
      setMsMsg({ ok: true, text: 'Milestone cancelled.' });
      await openUserDetails(targetUserId);
      void fetchOverview();
    } catch (err) {
      setMsMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to cancel milestone.',
      });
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
            notifyUsersByEmail: ccNotifyEmail,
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
        })${ccNotifyEmail ? ' & queued promo emails' : ''}.`,
      });
      void fetchOverview();
      if (ccNotifyEmail) void fetchEmailStatus();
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
      <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-8 text-sm text-slate-600 dark:text-slate-400">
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
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={flushDbBusy}
            onClick={() => void handleFlushToPostgres()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            {flushDbBusy ? 'Saving to PostgreSQL...' : 'Save All to PostgreSQL'}
          </button>
          <button
            type="button"
            onClick={() => {
              void fetchOverview();
              void fetchSupportThreads();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#0B0E16] hover:bg-slate-100 dark:hover:bg-[#111624] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {flushDbMsg && (
        <div
          className={`text-xs rounded-lg px-4 py-2.5 border flex items-center justify-between gap-2 ${
            flushDbMsg.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span>{flushDbMsg.text}</span>
          <button
            type="button"
            onClick={() => setFlushDbMsg(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Phone Notifications Strip for Admin Deposit/Withdrawal Alerts */}
      <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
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
                  ? 'bg-slate-50 dark:bg-[#06070A] border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#111624]'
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
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] hover:bg-slate-100 dark:hover:bg-[#111624] border border-slate-300 dark:border-slate-700 text-xs font-medium text-sky-700 dark:text-sky-300 whitespace-nowrap shrink-0 cursor-pointer"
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
        <div className="bg-gradient-to-br from-indigo-500/12 via-white to-white dark:from-indigo-500/18 dark:via-[#131722] dark:to-[#131722] border border-indigo-500/35 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Registered Users</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5 sm:mt-1">
            {metrics.totalUsers}
          </div>
        </div>
        <div className="bg-gradient-to-br from-emerald-500/12 via-white to-white dark:from-emerald-500/18 dark:via-[#131722] dark:to-[#131722] border border-emerald-500/35 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Total USDT Deposits</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 sm:mt-1">
            {formatUsd(metrics.totalDepositsUsd)}
          </div>
        </div>
        <div className="bg-gradient-to-br from-amber-500/12 via-white to-white dark:from-amber-500/18 dark:via-[#131722] dark:to-[#131722] border border-amber-500/35 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Pending Requests</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400 mt-0.5 sm:mt-1">
            {pendingRequests.length}
          </div>
        </div>
        <div className="bg-gradient-to-br from-cyan-500/12 via-white to-white dark:from-cyan-500/18 dark:via-[#131722] dark:to-[#131722] border border-cyan-500/35 rounded-xl p-3.5 sm:p-4">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">Unread Chats</div>
          <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-cyan-600 dark:text-cyan-400 mt-0.5 sm:mt-1">
            {totalSupportUnread}
          </div>
        </div>
      </div>

      {/* Legacy Firestore Recovery Callout when PostgreSQL starts fresh */}
      {users.length <= 5 && metrics.totalDepositsUsd === 0 && (
        <div className="bg-gradient-to-r from-amber-500/12 via-cyan-500/10 to-emerald-500/10 border border-amber-500/40 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-slate-900 dark:text-white">
                Migrated to fresh Cloud SQL PostgreSQL — Restore Old Accounts &amp; Statistics
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Your previous user accounts, balances, wager stats, bets, and transaction logs remain in the old Firestore database. Scan and import them into PostgreSQL with one click.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('platform');
              setPlatformSubTab('data_recovery');
              void handleScanLegacyFirestore();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Scan &amp; Restore Old Data
          </button>
        </div>
      )}

      {/* Sticky Horizontally Scrollable Navigation (Mobile-Friendly) */}
      <div className="sticky top-[56px] sm:top-[64px] z-20 flex items-center gap-1.5 bg-white/95 dark:bg-[#0B0E16]/95 backdrop-blur-md p-1.5 rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-x-auto shadow-lg shadow-black/20">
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
                  ? 'bg-slate-100 dark:bg-[#111624] text-emerald-600 dark:text-emerald-400 border border-slate-300 dark:border-slate-700/80'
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
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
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
                <div className="flex flex-wrap items-center gap-1 bg-slate-50 dark:bg-[#06070A] p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setRequestFilter('pending')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    requestFilter === 'pending'
                      ? 'bg-slate-100 dark:bg-[#111624] text-amber-600 dark:text-amber-400'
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
                      ? 'bg-slate-100 dark:bg-[#111624] text-emerald-600 dark:text-emerald-400'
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
                      ? 'bg-slate-100 dark:bg-[#111624] text-amber-700 dark:text-amber-300'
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
                      ? 'bg-slate-100 dark:bg-[#111624] text-slate-900 dark:text-white'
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
                        <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-[11px]">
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
                      <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#06070A]/60">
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
                        <tr key={reqRow.id} className="hover:bg-slate-50 dark:hover:bg-[#111624]/40">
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
            <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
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
        <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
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
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={historyTypeFilter}
                onChange={(e) => setHistoryTypeFilter(e.target.value)}
                className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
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
                className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>

              <select
                value={historyChainFilter}
                onChange={(e) => setHistoryChainFilter(e.target.value)}
                className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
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
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#06070A] rounded px-2 py-1">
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
                    <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#06070A]/60">
                      <th className="py-2.5 px-4">Type &amp; Time</th>
                      <th className="py-2.5 px-4">Player</th>
                      <th className="py-2.5 px-4">Details / Address / Hash</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                    {filteredHistory.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-[#111624]/40">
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
        <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden">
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
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] hover:bg-slate-100 dark:hover:bg-[#111624] border border-cyan-500/40 text-xs font-medium text-cyan-700 dark:text-cyan-300 cursor-pointer disabled:opacity-45"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Export All PNG
              </button>
              <button
                type="button"
                disabled={filteredUsers.length === 0}
                onClick={() => downloadAllUsersStatsPdf(filteredUsers)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] hover:bg-slate-100 dark:hover:bg-[#111624] border border-amber-500/40 text-xs font-medium text-amber-700 dark:text-amber-300 cursor-pointer disabled:opacity-45"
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
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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

                <div className="grid grid-cols-3 gap-1.5 bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800/80 rounded-lg p-2 font-mono tabular-nums text-[11px]">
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
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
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
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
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
                    className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200"
                    aria-label={`Override status for ${u.username}`}
                  >
                    <option value="unverified">KYC: Standard</option>
                    <option value="verified">KYC: Verified</option>
                    <option value="rejected">KYC: Flagged</option>
                  </select>
                  <button
                    type="button"
                    disabled={rainBypassBusyId === u.id}
                    onClick={() => void handleToggleRainBypass(u.id, !u.rainBypassRequirements)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer disabled:opacity-45 ${
                      u.rainBypassRequirements
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300 font-semibold'
                        : 'bg-slate-100 dark:bg-[#111624] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <CloudRain className="w-3 h-3" />
                    {u.rainBypassRequirements ? 'Rain Free: ON' : 'Rain Free: OFF'}
                  </button>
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
                <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#06070A]/60">
                  <th className="py-2.5 px-4">Player</th>
                  <th className="py-2.5 px-4 text-right">Main / Rain / Bonus</th>
                  <th className="py-2.5 px-4 text-right">Deposited / Withdrawn</th>
                  <th className="py-2.5 px-4">Activity &amp; Security</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-[#111624]/40">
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
                      <div className="text-[10px] text-sky-600 dark:text-sky-400">
                        Wagered: {formatUsd(u.wagerCompletedUsd || 0)}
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
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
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
                          className="px-2 py-1 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          Credit/Debit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setWagerTargetUser(u);
                            setModalWagerMode('add');
                            setModalWagerScope('total');
                            setModalWagerAmount('100');
                            setModalWagerOdd('1.25');
                            setModalWagerReason('');
                            setModalWagerError('');
                          }}
                          className="px-2 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] text-cyan-700 dark:text-cyan-300 font-medium cursor-pointer"
                          title="Add or remove player wager & playthrough requirements"
                        >
                          Wager +/-
                        </button>
                        <select
                          value={u.kycStatus}
                          onChange={(e) => void handleKycOverride(u, e.target.value as KycStatus)}
                          className="px-2 py-1 rounded bg-slate-50 dark:bg-[#06070A] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200"
                          aria-label={`Override status for ${u.username}`}
                        >
                          <option value="unverified">KYC: Standard</option>
                          <option value="verified">KYC: Verified</option>
                          <option value="rejected">KYC: Flagged</option>
                        </select>
                        <button
                          type="button"
                          disabled={rainBypassBusyId === u.id}
                          onClick={() =>
                            void handleToggleRainBypass(u.id, !u.rainBypassRequirements)
                          }
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer disabled:opacity-45 ${
                            u.rainBypassRequirements
                              ? 'bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300 font-semibold'
                              : 'bg-slate-100 dark:bg-[#111624] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                          title="Allow user to join all Rains & Coin Drops without balance/wager requirements"
                        >
                          <CloudRain className="w-3 h-3" />
                          {u.rainBypassRequirements ? 'Rain Free' : 'Rain Req'}
                        </button>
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
          <div className="flex items-center gap-1.5 bg-white dark:bg-[#0B0E16] p-1.5 rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-x-auto">
            <button
              type="button"
              onClick={() => setChatSubTab('studio')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                chatSubTab === 'studio'
                  ? 'bg-slate-100 dark:bg-[#111624] text-amber-700 dark:text-amber-300 border border-slate-300 dark:border-slate-700/80'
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
                  ? 'bg-slate-100 dark:bg-[#111624] text-emerald-600 dark:text-emerald-400 border border-slate-300 dark:border-slate-700/80'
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
              <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                          className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                          className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                              : 'bg-slate-50 dark:bg-[#06070A] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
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
                        className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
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
              <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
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
                      className="px-2 py-1 rounded bg-slate-50 dark:bg-[#06070A] hover:bg-slate-100 dark:hover:bg-[#111624] border border-slate-200 dark:border-slate-800 text-[11px] text-sky-700 dark:text-sky-300 cursor-pointer"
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
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                          className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                          className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                              : 'bg-slate-50 dark:bg-[#06070A] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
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
                        className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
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
              <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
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
              <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-3">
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
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] hover:bg-slate-100 dark:hover:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[11px] text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Create / Manage
                  </button>
                </div>

                {cashCodes.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#06070A] rounded-lg border border-slate-200 dark:border-slate-800">
                    No cash codes yet — click Create / Manage to generate one.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                    {cashCodes.slice(0, 10).map((cc) => (
                      <div
                        key={`quick_${cc.id}`}
                        className="px-3 py-2.5 bg-slate-50/80 dark:bg-[#06070A]/50 flex flex-wrap items-center justify-between gap-2 text-xs"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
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

              {/* 5. Public Chat Moderation */}
              <div className="xl:col-span-2 bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Trash2 className="w-4 h-4 text-rose-500" />
                    Public Chatroom Moderation
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Clear all public chat messages and unpin active notices across all connected players immediately.
                  </p>
                  {clearChatMsg && (
                    <div
                      className={`mt-1 text-xs font-mono ${
                        clearChatMsg.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {clearChatMsg.text}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {clearChatConfirm ? (
                    <>
                      <button
                        type="button"
                        disabled={clearChatBusy}
                        onClick={() => void handleClearPublicChat()}
                        className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        {clearChatBusy ? 'Clearing...' : 'Confirm Clear All Messages'}
                      </button>
                      <button
                        type="button"
                        disabled={clearChatBusy}
                        onClick={() => setClearChatConfirm(false)}
                        className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setClearChatMsg(null);
                        setClearChatConfirm(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-700 dark:text-rose-300 font-semibold text-xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Public Chat
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] min-h-[500px]">
              <div
                className={`${
                  mobileThreadView ? 'hidden lg:flex' : 'flex'
                } border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800/80 flex-col bg-slate-50/80 dark:bg-[#06070A]/50`}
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
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                            isSel ? 'bg-slate-100 dark:bg-[#111624]' : 'hover:bg-slate-100 dark:hover:bg-[#0B0E16]'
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
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-[#0B0E16]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setMobileThreadView(false)}
                          className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 shrink-0 cursor-pointer"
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
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] hover:bg-slate-100 dark:hover:bg-[#111624] border border-slate-300 dark:border-slate-700 text-xs text-sky-700 dark:text-sky-300 cursor-pointer"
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

                    <div className="flex-1 p-4 sm:p-5 space-y-3 overflow-y-auto max-h-[360px] bg-slate-50 dark:bg-[#06070A]/30">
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
                                    : 'bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700/80 text-slate-800 dark:text-slate-100'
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
                      className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0E16] space-y-2"
                    >
                      {chatReplyError && <p className="text-xs text-rose-600 dark:text-rose-400">{chatReplyError}</p>}
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={500}
                          value={chatReplyText}
                          onChange={(e) => setChatReplyText(e.target.value)}
                          placeholder={`Message ${activeThread.username}...`}
                          className="flex-1 bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
          <div className="flex items-center gap-1.5 bg-white dark:bg-[#0B0E16] p-1.5 rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-x-auto">
            {(
              [
                { id: 'site_cms', label: 'Site & CMS', icon: Globe },
                { id: 'email_alerts', label: 'Email Alerts', icon: Mail },
                { id: 'data_recovery', label: 'Data Recovery', icon: Database },
                { id: 'balance_rain', label: 'Balance Rain', icon: CloudRain },
                { id: 'wager_rain', label: 'Wager Rain', icon: Trophy },
                { id: 'wager_race', label: `Wager Races (${wagerRaces.length})`, icon: Trophy },
                { id: 'house_edge', label: 'House Edge & RTP', icon: Percent },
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
                      ? 'bg-slate-100 dark:bg-[#111624] text-emerald-600 dark:text-emerald-400 border border-slate-300 dark:border-slate-700/80'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>

          {/* Site & CMS Global Controls */}
          {platformSubTab === 'site_cms' && (
            <form
              onSubmit={handleSaveSiteSettings}
              className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Website Control, Brand CMS &amp; Feature Switches
                    </h2>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Manage site identity, hero copy, announcements, maintenance mode, cashier/game limits, and welcome bonuses in PostgreSQL.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={siteSaving}
                  onClick={() => void handleResetSiteSettings()}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Reset Defaults
                </button>
              </div>

              {/* 1. Brand & Copy */}
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800/80 pt-4">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  1. Brand &amp; Homepage Hero Copy
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Website Name
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={siteDraft.siteName}
                      onChange={(e) => setSiteDraft((p) => ({ ...p, siteName: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Hero Primary CTA Label
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={siteDraft.heroCtaLabel}
                      onChange={(e) => setSiteDraft((p) => ({ ...p, heroCtaLabel: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Hero Headline
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={siteDraft.heroHeadline}
                      onChange={(e) => setSiteDraft((p) => ({ ...p, heroHeadline: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Hero Subtitle
                    </label>
                    <textarea
                      rows={2}
                      maxLength={240}
                      value={siteDraft.heroSubtitle}
                      onChange={(e) => setSiteDraft((p) => ({ ...p, heroSubtitle: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Footer Tagline
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={siteDraft.footerTagline}
                      onChange={(e) => setSiteDraft((p) => ({ ...p, footerTagline: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Top Announcement Banner */}
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800/80 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    2. Global Announcement Strip
                  </h3>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={siteDraft.announcementEnabled}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, announcementEnabled: e.target.checked }))
                      }
                      className="accent-emerald-500"
                    />
                    <span>Show announcement bar sitewide</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Announcement Text
                    </label>
                    <input
                      type="text"
                      maxLength={220}
                      value={siteDraft.announcementText}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, announcementText: e.target.value }))
                      }
                      placeholder="Double Hourly Rain & Zero-Fee Deposits this weekend!"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Tone
                    </label>
                    <select
                      value={siteDraft.announcementTone}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          announcementTone: e.target.value as AnnouncementTone,
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="emerald">Emerald</option>
                      <option value="cyan">Cyan</option>
                      <option value="amber">Amber</option>
                      <option value="rose">Rose</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      CTA Target
                    </label>
                    <select
                      value={siteDraft.announcementCtaTarget}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          announcementCtaTarget: e.target.value as AnnouncementCtaTarget,
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="none">No CTA Button</option>
                      <option value="wallet">Wallet &amp; Cash</option>
                      <option value="rain">Rain &amp; Races</option>
                      <option value="games">Games Hub</option>
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      CTA Button Label
                    </label>
                    <input
                      type="text"
                      maxLength={32}
                      value={siteDraft.announcementCtaLabel}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, announcementCtaLabel: e.target.value }))
                      }
                      placeholder="View Pools"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Feature & Maintenance Switches */}
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800/80 pt-4">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  3. Maintenance &amp; Live Platform Toggles
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {(
                    [
                      { key: 'maintenanceMode', label: 'Maintenance Mode (Non-Admins Paused)' },
                      { key: 'registrationsOpen', label: 'Allow New Account Registrations' },
                      { key: 'chatEnabled', label: 'Public Chatroom Open' },
                      { key: 'botsEnabled', label: 'Simulated Bots Active' },
                      { key: 'cashCodesEnabled', label: 'Cash Code Redemptions Open' },
                      { key: 'depositsEnabled', label: 'Deposits Enabled' },
                      { key: 'withdrawalsEnabled', label: 'Withdrawals Enabled' },
                      { key: 'requireKycForWithdrawal', label: 'Require KYC Before Withdrawal' },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={siteDraft[item.key]}
                        onChange={(e) =>
                          setSiteDraft((p) => ({ ...p, [item.key]: e.target.checked }))
                        }
                        className="accent-emerald-500"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    Maintenance Banner Message
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={siteDraft.maintenanceMessage}
                    onChange={(e) =>
                      setSiteDraft((p) => ({ ...p, maintenanceMessage: e.target.value }))
                    }
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* 4. Cashier Limits, Game Bet Limits & Per-Game Kill Switches */}
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800/80 pt-4">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  4. Cashier Limits, Bet Ceilings &amp; Game Availability
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Min Withdraw ($)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={siteDraft.minWithdrawalUsd}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          minWithdrawalUsd: Math.max(0.01, Number(e.target.value) || 0.01),
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Max Withdraw ($)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={siteDraft.maxWithdrawalUsd}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          maxWithdrawalUsd: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Min Bet (USDT)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={siteDraft.minBetUsdt}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          minBetUsdt: Math.max(0.01, Number(e.target.value) || 0.01),
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Max Bet (USDT)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={siteDraft.maxBetUsdt}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          maxBetUsdt: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Max Payout (USDT)
                    </label>
                    <input
                      type="number"
                      step="10"
                      min="10"
                      value={siteDraft.maxPayoutUsdt}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          maxPayoutUsdt: Math.max(10, Number(e.target.value) || 10),
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mb-1.5">
                    Game Availability (click any game to Pause or Enable live wagering)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(Object.keys(ALL_GAME_LABELS) as GameType[]).map((g) => {
                      const paused = siteDraft.disabledGames.includes(g);
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => toggleDisabledGame(g)}
                          className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
                            paused
                              ? 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300'
                              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          <span className="truncate">{ALL_GAME_LABELS[g]}</span>
                          <span className="font-mono text-[10px] font-bold">
                            {paused ? 'PAUSED' : 'LIVE'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 5. Welcome Bonus & Support/Social Links */}
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800/80 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    5. Welcome Bonus &amp; Support Links
                  </h3>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={siteDraft.welcomeBonusEnabled}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, welcomeBonusEnabled: e.target.checked }))
                      }
                      className="accent-emerald-500"
                    />
                    <span>Grant Welcome Bonus on new registration</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Welcome Amount (USDT)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={siteDraft.welcomeBonusUsdt}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          welcomeBonusUsdt: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Target Wallet
                    </label>
                    <select
                      value={siteDraft.welcomeBonusWallet}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          welcomeBonusWallet: e.target.value as 'bonus' | 'main',
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="bonus">Bonus Wallet</option>
                      <option value="main">Main Wallet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Bonus Wager Multiplier (x)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={siteDraft.welcomeBonusWagerMult}
                      onChange={(e) =>
                        setSiteDraft((p) => ({
                          ...p,
                          welcomeBonusWagerMult: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Support Email
                    </label>
                    <input
                      type="email"
                      value={siteDraft.supportEmail}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, supportEmail: e.target.value }))
                      }
                      placeholder="support@valence.casino"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Telegram URL (https://)
                    </label>
                    <input
                      type="url"
                      value={siteDraft.telegramUrl}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, telegramUrl: e.target.value }))
                      }
                      placeholder="https://t.me/..."
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Discord URL (https://)
                    </label>
                    <input
                      type="url"
                      value={siteDraft.discordUrl}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, discordUrl: e.target.value }))
                      }
                      placeholder="https://discord.gg/..."
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      X / Twitter URL (https://)
                    </label>
                    <input
                      type="url"
                      value={siteDraft.xUrl}
                      onChange={(e) => setSiteDraft((p) => ({ ...p, xUrl: e.target.value }))}
                      placeholder="https://x.com/..."
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800/80">
                <div className="text-xs font-mono">
                  {siteMsg && (
                    <span
                      className={
                        siteMsg.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {siteMsg.text}
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={siteSaving}
                  className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {siteSaving ? 'Saving...' : 'Save Website Settings'}
                </button>
              </div>
            </form>
          )}

          {/* Automated Email Alerts & Promotional Campaigns */}
          {platformSubTab === 'email_alerts' && (
            <div className="space-y-5">
              {/* 1. Provider Status & Test Email */}
              <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Mail className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                        Email Delivery Provider &amp; Live Test
                      </h2>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Automatic emails trigger on every deposit request/approval, withdrawal request/approval, and promotions.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold border ${
                        emailProviderInfo?.configured
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {emailProviderInfo?.configured
                        ? `ACTIVE (${emailProviderInfo.provider.toUpperCase()})`
                        : 'NOT CONFIGURED'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void fetchEmailStatus(true)}
                      disabled={emailStatusLoading}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#111624] border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${emailStatusLoading ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>
                </div>

                {emailProviderInfo && !emailProviderInfo.configured && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
                    <div className="font-semibold">
                      Add your Email Secrets in AI Studio (Settings → Secrets) to start delivering live emails:
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      Option A (Resend): verify your sending domain in Resend, create a sending-only key, and set <code className="font-mono font-bold">RESEND_API_KEY</code> + <code className="font-mono font-bold">EMAIL_FROM</code> (for sandbox tests use <code className="font-mono">Valence &lt;onboarding@resend.dev&gt;</code>).
                      <br />
                      Option B (SMTP / Gmail App Password / Brevo / SendGrid): set <code className="font-mono font-bold">SMTP_HOST</code>, <code className="font-mono font-bold">SMTP_PORT</code> (587 or 465), <code className="font-mono font-bold">SMTP_USER</code>, <code className="font-mono font-bold">SMTP_PASS</code>, and optional <code className="font-mono font-bold">EMAIL_FROM</code>.
                    </p>
                  </div>
                )}

                {emailProviderInfo?.configured && (
                  <div className="space-y-2">
                    <div className="text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Sender Identity:{' '}
                        <span className="text-slate-900 dark:text-white font-semibold">
                          {emailProviderInfo.fromAddress}
                        </span>
                      </span>
                      {emailProviderInfo.provider === 'resend' && emailProviderInfo.resendAccessLevel && (
                        <span className="text-[10px] uppercase text-slate-500">
                          Key scope: {emailProviderInfo.resendAccessLevel.replace('_', ' ')}
                        </span>
                      )}
                    </div>

                    {emailProviderInfo.provider === 'resend' &&
                      emailProviderInfo.resendDomains &&
                      emailProviderInfo.resendDomains.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="text-slate-500 font-mono">Resend Domains:</span>
                          {emailProviderInfo.resendDomains.map((d) => (
                            <span
                              key={d.id || d.name}
                              className={`px-2 py-0.5 rounded font-mono border ${
                                d.status === 'verified'
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {d.name} ({d.status})
                            </span>
                          ))}
                        </div>
                      )}

                    {emailProviderInfo.provider === 'resend' &&
                      emailProviderInfo.resendAccessLevel === 'full' &&
                      (!emailProviderInfo.resendDomains || emailProviderInfo.resendDomains.length === 0) && (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                          Resend API key is connected, but no sending domain is verified on your Resend account yet. Add &amp; verify a domain at resend.com/domains (or set <code className="font-mono font-bold">EMAIL_FROM=Valence &lt;onboarding@resend.dev&gt;</code> in Secrets for sandbox testing).
                        </div>
                      )}
                  </div>
                )}

                <form onSubmit={handleSendTestEmail} className="flex flex-wrap items-end gap-3 pt-1">
                  <div className="flex-1 min-w-[240px]">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Send Test Email To (leave blank for Admin email, or use delivered@resend.dev)
                    </label>
                    <input
                      type="email"
                      value={testEmailTo}
                      onChange={(e) => setTestEmailTo(e.target.value)}
                      placeholder="delivered@resend.dev"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={testEmailBusy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50 h-[36px]"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {testEmailBusy ? 'Sending...' : 'Send Test Email'}
                  </button>
                </form>

                {testEmailMsg && (
                  <div
                    className={`text-xs font-mono px-3 py-2 rounded-lg border ${
                      testEmailMsg.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {testEmailMsg.text}
                  </div>
                )}
              </div>

              {/* 2. Automatic Trigger Switches */}
              <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Automatic Email Triggers
                  </h3>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Choose which events automatically email players.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Deposit Requested &amp; Approved/Rejected
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Emails player when a deposit is submitted, auto-verified on-chain, or manually approved/declined.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={siteDraft.emailDepositAlertsEnabled !== false}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, emailDepositAlertsEnabled: e.target.checked }))
                      }
                      className="mt-1 h-4 w-4 accent-emerald-500 shrink-0"
                    />
                  </label>

                  <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Withdrawal Requested &amp; Approved/Refunded
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Emails player when a withdrawal request is queued and when funds are paid or refunded.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={siteDraft.emailWithdrawAlertsEnabled !== false}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, emailWithdrawAlertsEnabled: e.target.checked }))
                      }
                      className="mt-1 h-4 w-4 accent-emerald-500 shrink-0"
                    />
                  </label>

                  <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Promotional &amp; Bonus Email Campaigns
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Master switch for promotional blasts sent to subscribed players (respects player opt-outs).
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={siteDraft.emailPromotionsEnabled !== false}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, emailPromotionsEnabled: e.target.checked }))
                      }
                      className="mt-1 h-4 w-4 accent-emerald-500 shrink-0"
                    />
                  </label>

                  <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 cursor-pointer">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Auto-Email on New Homepage Banner
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Automatically email subscribed players whenever you publish a new visible Promo Banner.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={siteDraft.emailAutoPromoOnBanner !== false}
                      onChange={(e) =>
                        setSiteDraft((p) => ({ ...p, emailAutoPromoOnBanner: e.target.checked }))
                      }
                      className="mt-1 h-4 w-4 accent-emerald-500 shrink-0"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-mono">
                    {emailAutoMsg && (
                      <span className={emailAutoMsg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                        {emailAutoMsg.text}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={emailAutoSaving}
                    onClick={() => void handleSaveEmailAutomation()}
                    className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {emailAutoSaving ? 'Saving...' : 'Save Automation Switches'}
                  </button>
                </div>
              </div>

              {/* 3. Promotional Email Blast Composer */}
              <form
                onSubmit={handleSendPromoEmailBlast}
                className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-amber-500" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Send Promotional Email Blast
                      </h3>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Email active, non-suspended players who have promotional emails enabled in their profile.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Target Audience
                    </label>
                    <select
                      value={promoEmailAudience}
                      onChange={(e) =>
                        setPromoEmailAudience(e.target.value as 'all' | 'deposited' | 'no_deposit')
                      }
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="all">All Subscribed Players</option>
                      <option value="deposited">Deposited Players Only</option>
                      <option value="no_deposit">Players Without Deposit Yet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Badge Tag
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={promoEmailBadge}
                      onChange={(e) => setPromoEmailBadge(e.target.value)}
                      placeholder="SPECIAL PROMOTION"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Optional Cash Code Highlight
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={32}
                        value={promoEmailCode}
                        onChange={(e) => setPromoEmailCode(e.target.value.toUpperCase())}
                        placeholder="VAL-DROP10"
                        className="flex-1 bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono uppercase text-slate-900 dark:text-white"
                      />
                      {cashCodes.filter((c) => c.enabled).length > 0 && (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) setPromoEmailCode(e.target.value);
                          }}
                          className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-2 text-[11px] text-slate-700 dark:text-slate-200 max-w-[110px]"
                        >
                          <option value="">Pick code...</option>
                          {cashCodes
                            .filter((c) => c.enabled)
                            .map((c) => (
                              <option key={c.id} value={c.code}>
                                {c.code} (${c.amountUsdt})
                              </option>
                            ))}
                        </select>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Email Subject Line
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={promoEmailSubject}
                      onChange={(e) => setPromoEmailSubject(e.target.value)}
                      placeholder="Weekend 50% Deposit Bonus + Free Cash Code Inside!"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Email Headline
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={promoEmailHeadline}
                      onChange={(e) => setPromoEmailHeadline(e.target.value)}
                      placeholder="Claim Your Exclusive Weekend USDT Bonus"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Message Body
                    </label>
                    <textarea
                      required
                      rows={3}
                      maxLength={2000}
                      value={promoEmailMessage}
                      onChange={(e) => setPromoEmailMessage(e.target.value)}
                      placeholder="Deposit USDT today with 0x wager and join our Hourly Rain & Wager Races!"
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                        CTA Button Label
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={promoEmailCta}
                        onChange={(e) => setPromoEmailCta(e.target.value)}
                        placeholder="Claim Bonus Now"
                        className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={promoEmailBusy}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {promoEmailBusy ? 'Sending Blast...' : 'Send Promo Email Blast'}
                    </button>
                  </div>
                </div>

                {promoEmailMsg && (
                  <div
                    className={`text-xs font-mono px-3 py-2 rounded-lg border ${
                      promoEmailMsg.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    {promoEmailMsg.text}
                  </div>
                )}
              </form>

              {/* 4. Email Delivery Outbox Log */}
              <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Automated Email Delivery Log ({emailLogs.length})
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Persisted PostgreSQL record of deposit, withdrawal, and promotional emails.
                    </p>
                  </div>
                </div>

                {emailLogs.length === 0 ? (
                  <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                    No emails logged yet. Deposit, withdrawal, and promotional alerts will appear here automatically.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-[#06070A] text-[10px] uppercase font-mono text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5">Time</th>
                          <th className="px-3 py-2.5">Recipient</th>
                          <th className="px-3 py-2.5">Trigger</th>
                          <th className="px-3 py-2.5">Subject</th>
                          <th className="px-3 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                        {emailLogs.slice(0, 60).map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString()}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                              {log.recipientEmail}
                            </td>
                            <td className="px-3 py-2 font-mono text-[10px] uppercase text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                              {log.category.replace(/_/g, ' ')}
                            </td>
                            <td className="px-3 py-2 text-slate-700 dark:text-slate-300 max-w-[280px] truncate">
                              {log.subject}
                              {log.errorMessage && (
                                <div className="text-[10px] text-rose-500 truncate">{log.errorMessage}</div>
                              )}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border ${
                                  log.status === 'sent'
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                    : log.status === 'queued_no_provider'
                                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                                      : 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {log.status === 'sent'
                                  ? `SENT (${log.provider.toUpperCase()})`
                                  : log.status === 'queued_no_provider'
                                    ? 'NO PROVIDER'
                                    : log.status.toUpperCase()}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Legacy Firestore -> Cloud SQL PostgreSQL Data Recovery */}
          {platformSubTab === 'data_recovery' && (
            <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Database className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Legacy Firestore Database Recovery
                    </h2>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Read historical accounts, USDT balances, wager statistics, transaction history, recent bets, support chats, cash codes, and rain history from your previous Firestore database and import them permanently into Cloud SQL PostgreSQL.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={legacyGoogleBusy || legacyScanning || legacyImporting}
                    onClick={() => void handleGoogleUnlockFirestore()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {legacyGoogleBusy ? 'Signing In...' : 'Re-Auth Google'}
                  </button>
                  <button
                    type="button"
                    disabled={legacyScanning || legacyImporting}
                    onClick={() => void handleScanLegacyFirestore()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    <Search className="w-3.5 h-3.5" />
                    {legacyScanning ? 'Scanning Firestore...' : 'Scan Old Firestore DB'}
                  </button>
                </div>
              </div>

              {legacyStatus && (
                <div
                  className={`text-xs rounded-lg px-3.5 py-2.5 border ${
                    legacyStatus.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {legacyStatus.text}
                </div>
              )}

              {legacyPayload && (
                <div className="space-y-4 border-t border-slate-200 dark:border-slate-800/80 pt-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-[10px] text-slate-500 uppercase">Admin / Player Docs</div>
                      <div className="text-base font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                        {legacyPayload.summary.adminUsersCount} / {legacyPayload.summary.playersCount}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-[10px] text-slate-500 uppercase">Combined Balances</div>
                      <div className="text-base font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        ${legacyPayload.summary.totalUsdBalancesPreview.toFixed(2)}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-[10px] text-slate-500 uppercase">Total Wagered</div>
                      <div className="text-base font-mono font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                        ${legacyPayload.summary.totalWageredPreview.toFixed(2)}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-[10px] text-slate-500 uppercase">Txs / Bets / Codes</div>
                      <div className="text-base font-mono font-bold text-cyan-600 dark:text-cyan-400 mt-0.5">
                        {legacyPayload.summary.adminTransactionsCount +
                          legacyPayload.summary.playerTransactionsCount}{' '}
                        / {legacyPayload.summary.recentBetsCount} /{' '}
                        {legacyPayload.summary.cashCodesCount}
                      </div>
                    </div>
                  </div>

                  {legacyPayload.summary.warnings.length > 0 && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 text-[11px] text-amber-800 dark:text-amber-200 space-y-1">
                      <div className="font-semibold">Partial Read Notes:</div>
                      {legacyPayload.summary.warnings.slice(0, 6).map((w, idx) => (
                        <div key={idx} className="font-mono break-all">
                          • {w}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-400 font-medium">
                        Import Mode:
                      </span>
                      <select
                        value={legacyMode}
                        onChange={(e) =>
                          setLegacyMode(
                            e.target.value === 'overwrite' ? 'overwrite' : 'merge_restore'
                          )
                        }
                        className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="merge_restore">
                          Merge &amp; Restore Empty/Missing Accounts (Safe)
                        </option>
                        <option value="overwrite">
                          Overwrite Matching Accounts from Firestore
                        </option>
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={legacyImporting || legacyScanning}
                      onClick={() => void handleImportLegacyFirestore()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      <UploadCloud className="w-4 h-4" />
                      {legacyImporting
                        ? 'Importing into PostgreSQL...'
                        : 'Restore All Data to PostgreSQL'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Reward & Rain Configuration Panel */}
          {platformSubTab === 'balance_rain' && (
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold text-xs cursor-pointer disabled:opacity-50"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <label className="flex items-center gap-2.5 h-[34px] px-3 bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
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
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-semibold text-xs cursor-pointer disabled:opacity-50"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <label className="flex items-center gap-2.5 h-[34px] px-3 bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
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

          {/* Admin Wager Race Manager */}
          {platformSubTab === 'wager_race' && (
            <div className="bg-white dark:bg-[#0B0E16] border border-indigo-500/35 rounded-xl p-4 sm:p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-500" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Wager Race Competitions ({wagerRaces.length})
                    </h2>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Launch timed USDT Wager Races with configurable prize splits, minimum odds, and instant leaderboard settlement.
                    </p>
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleStartWagerRace}
                className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Race Title
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={wrTitle}
                      onChange={(e) => setWrTitle(e.target.value)}
                      placeholder="Hourly USDT Wager Sprint"
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Prize Pool (USDT)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      required
                      value={wrPrizePool}
                      onChange={(e) => setWrPrizePool(e.target.value)}
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Duration (Min)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="43200"
                      required
                      value={wrDurationMins}
                      onChange={(e) => setWrDurationMins(e.target.value)}
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Rank Splits (% comma list)
                    </label>
                    <input
                      type="text"
                      required
                      value={wrPrizeSplits}
                      onChange={(e) => setWrPrizeSplits(e.target.value)}
                      placeholder="50, 30, 20"
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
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
                      required
                      value={wrMinOdd}
                      onChange={(e) => setWrMinOdd(e.target.value)}
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Payout Wallet
                    </label>
                    <select
                      value={wrWalletType}
                      onChange={(e) => setWrWalletType(e.target.value as 'main' | 'bonus')}
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="main">Main Wallet (0x Wager)</option>
                      <option value="bonus">Bonus Wallet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                      Bonus Wager Mult (x)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      disabled={wrWalletType === 'main'}
                      value={wrWalletType === 'main' ? '0' : wrWagerMult}
                      onChange={(e) => setWrWagerMult(e.target.value)}
                      className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wrNotifyEmail}
                        onChange={(e) => setWrNotifyEmail(e.target.checked)}
                        className="accent-indigo-500"
                      />
                      <span>Also email subscribed players when race starts</span>
                    </label>
                    <div>
                      {wrMsg ? (
                        <span
                          className={`text-xs font-mono ${
                            wrMsg.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {wrMsg.text}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Splits normalize automatically across top ranked players.
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={wrSaving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    {wrSaving ? 'Starting...' : 'Start Wager Race'}
                  </button>
                </div>
              </form>

              {wagerRaces.length > 0 && (
                <div className="divide-y divide-slate-200 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {wagerRaces.map((race) => {
                    const topEntries = Object.values(race.entries || {})
                      .sort((a, b) => b.wagerUsd - a.wagerUsd)
                      .slice(0, 5);
                    return (
                      <div
                        key={race.id}
                        className="p-4 bg-slate-50/70 dark:bg-[#06070A]/50 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">
                                {race.title}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase border ${
                                  race.status === 'LIVE'
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {race.status}
                              </span>
                              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                ${race.prizePoolUsdt.toFixed(2)} Pool
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              Splits: {race.prizeSplits.join('% / ')}% · Min Odd ≥{' '}
                              {race.minOdd.toFixed(2)}x · Ends{' '}
                              {new Date(race.endsAt).toLocaleString()}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {race.status === 'LIVE' && (
                              <button
                                type="button"
                                onClick={() => void handleSettleWagerRace(race.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-[11px] cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                Settle &amp; Pay Now
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCancelWagerRace(race.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-700 dark:text-rose-300 font-semibold text-[11px] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              {race.status === 'LIVE' ? 'Cancel' : 'Remove'}
                            </button>
                          </div>
                        </div>

                        {topEntries.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {topEntries.map((ent, idx) => (
                              <span
                                key={ent.userId}
                                className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                              >
                                #{idx + 1} {ent.username}:{' '}
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  {formatUsd(ent.wagerUsd)}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Admin Cash Codes Manager */}
          {platformSubTab === 'cash_codes' && (
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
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
              className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono uppercase text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                  className="flex-1 min-w-[220px] bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                          : 'bg-white dark:bg-[#0B0E16] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {mult === 0 ? '0x (Main)' : `${mult}x`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ccNotifyEmail}
                    onChange={(e) => setCcNotifyEmail(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Also email subscribed players about this Cash Code drop</span>
                </label>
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
                    <div key={cc.id} className="bg-slate-50 dark:bg-[#06070A]/40 text-xs">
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
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                          >
                            {cc.enabled ? 'Pause' : 'Enable'}
                          </button>
                          {cc.claims.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setCcExpandedId(isExpanded ? null : cc.id)}
                              className="px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-sky-700 dark:text-sky-300 cursor-pointer"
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
                        <div className="px-4 pb-3 pt-1 border-t border-slate-200 dark:border-slate-800/60 bg-slate-50/90 dark:bg-[#06070A]/70">
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mb-1.5">Claimed Players:</div>
                          <div className="flex flex-wrap gap-2">
                            {cc.claims.map((cl) => (
                              <span
                                key={`${cc.id}-${cl.userId}`}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200"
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
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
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
                  className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel Edit (Add New)
                </button>
              )}
            </div>

            <form
              onSubmit={handleSaveDepositCurrency}
              className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#06070A]/40 text-xs"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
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
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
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
                  className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#06070A] border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel Edit (New Banner)
                </button>
              )}
            </div>

            <form
              onSubmit={handleSavePromo}
              className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  {editingBannerId ? 'Edit Existing Banner' : 'Add New Promotional Banner'}
                </span>
                <div className="flex flex-wrap items-center gap-4">
                  {!editingBannerId && (
                    <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={promoNotifyEmail}
                        onChange={(e) => setPromoNotifyEmail(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>Email subscribed players</span>
                    </label>
                  )}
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                  className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">CTA Destination</label>
                  <select
                    value={promoCtaTarget}
                    onChange={(e) =>
                      setPromoCtaTarget(e.target.value as 'wallet' | 'rain' | 'games')
                    }
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#06070A]/40 text-xs"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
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
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-5">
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
              className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <label className="flex items-center gap-2 h-[34px] px-3 bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={botChatEnabled}
                    onChange={(e) => setBotChatEnabled(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Auto Random Chat</span>
                </label>
                <label className="flex items-center gap-2 h-[34px] px-3 bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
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
                    className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
                    <div key={`mb_${b.id}`} className="p-3 bg-slate-50 dark:bg-[#06070A]/40 space-y-2.5 text-xs">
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
                            className="w-20 bg-slate-50 dark:bg-[#06070A] border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-600 dark:text-amber-400"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateBot(b, {
                                rainAmountUsd: Number(botRainDrafts[b.id] ?? b.rainAmountUsd),
                              })
                            }
                            className="px-2 py-1 rounded bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[11px] text-emerald-600 dark:text-emerald-400 cursor-pointer"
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
                                : 'bg-slate-50 dark:bg-[#06070A] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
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
                                : 'bg-slate-50 dark:bg-[#06070A] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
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
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          <MessageSquarePlus className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          Post Chat
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTriggerBotRain(b)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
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
                      <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#06070A]/60">
                        <th className="py-2.5 px-4">Bot Player</th>
                        <th className="py-2.5 px-4">Manual Join (USDT)</th>
                        <th className="py-2.5 px-4">Auto Chat</th>
                        <th className="py-2.5 px-4">Auto Rain</th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                      {bots.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-[#111624]/40">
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
                                className="w-24 bg-slate-50 dark:bg-[#06070A] border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-600 dark:text-amber-400"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  void handleUpdateBot(b, {
                                    rainAmountUsd: Number(botRainDrafts[b.id] ?? b.rainAmountUsd),
                                  })
                                }
                                className="px-2 py-1 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-emerald-600 dark:text-emerald-400 cursor-pointer"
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
                                  : 'bg-slate-50 dark:bg-[#06070A] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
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
                                  : 'bg-slate-50 dark:bg-[#06070A] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {b.rainEnabled ? 'ON' : 'OFF'}
                            </button>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => void handleTriggerBotChat(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer"
                              title="Post random chat message now"
                            >
                              <MessageSquarePlus className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                              Chat
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTriggerBotRain(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer"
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

          {/* House Edge & RTP Control Panel */}
          {platformSubTab === 'house_edge' && (
          <div className="bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Percent className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Per-Game House Edge &amp; RTP Controls
                  </h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Configure each game&apos;s house edge (0.1% – 25.0%). Changes persist in PostgreSQL and update live game payouts and Fairness proofs immediately.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 2, 3, 5].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      const next = buildDefaultEdgeDraft();
                      for (const item of ADMIN_GAME_EDGE_CONFIG) {
                        next[item.id] = String(preset);
                      }
                      setGameEdgesDraft(next);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#111624] hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Set All {preset}%
                  </button>
                ))}
                <button
                  type="button"
                  disabled={edgeSaving}
                  onClick={() => void handleResetGameEdges()}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Reset Defaults
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveGameEdges} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {ADMIN_GAME_EDGE_CONFIG.map((item) => {
                  const val = Number(gameEdgesDraft[item.id]);
                  const clamped = Number.isFinite(val) ? Math.min(25, Math.max(0.1, val)) : item.defaultEdge;
                  const rtp = (100 - clamped).toFixed(2);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">
                          {item.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          {rtp}% RTP
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                        {item.note}
                      </p>
                      <div className="flex items-center gap-2.5">
                        <input
                          type="range"
                          min="0.1"
                          max="25"
                          step="0.1"
                          value={Number.isFinite(val) ? Math.min(25, Math.max(0.1, val)) : item.defaultEdge}
                          onChange={(e) =>
                            setGameEdgesDraft((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          className="flex-1 accent-emerald-500 cursor-pointer"
                        />
                        <div className="flex items-center gap-1 w-24 shrink-0">
                          <input
                            type="number"
                            min="0.1"
                            max="25"
                            step="0.1"
                            value={gameEdgesDraft[item.id]}
                            onChange={(e) =>
                              setGameEdgesDraft((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="w-full bg-white dark:bg-[#0B0E16] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-mono text-right text-slate-900 dark:text-white"
                          />
                          <span className="text-xs font-mono text-slate-500">%</span>
                        </div>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        Default: {item.defaultEdge}% edge ({(100 - item.defaultEdge).toFixed(1)}% RTP)
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-xs font-mono">
                  {edgeMsg && (
                    <span className={edgeMsg.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {edgeMsg.text}
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={edgeSaving}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  {edgeSaving ? 'Saving...' : 'Save House Edges'}
                </button>
              </div>
            </form>
          </div>
          )}
        </div>
      )}

      {/* USER DETAILS INSPECTOR MODAL */}
      {detailTargetId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[88vh] bg-white dark:bg-[#0B0E16] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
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
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Main Wallet</div>
                      <div className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {formatCryptoAmount(userDetails.user.balances.USDT)} USDT
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Rain Wallet</div>
                      <div className="text-sm font-mono font-bold text-cyan-700 dark:text-cyan-300 mt-0.5">
                        {formatCryptoAmount(userDetails.user.rainBalanceUsdt || 0)} USDT
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Bonus Wallet</div>
                      <div className="text-sm font-mono font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                        {formatCryptoAmount(userDetails.user.bonusBalanceUsdt)} USDT
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Dep / Wdr</div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                        {formatUsd(userDetails.user.totalDepositedUsd)} /{' '}
                        {formatUsd(userDetails.user.totalWithdrawnUsd || 0)}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                      <div className="text-slate-600 dark:text-slate-400">Wagered Total</div>
                      <div className="font-mono font-semibold text-sky-700 dark:text-sky-300 mt-0.5">
                        {formatUsd(userDetails.user.wagerCompletedUsd || 0)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1.5">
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

                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1.5">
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
                    <button
                      type="button"
                      disabled={rainBypassBusyId === userDetails.user.id}
                      onClick={() =>
                        void handleToggleRainBypass(
                          userDetails.user.id,
                          !userDetails.user.rainBypassRequirements
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer disabled:opacity-45 ${
                        userDetails.user.rainBypassRequirements
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300'
                          : 'bg-slate-100 dark:bg-[#111624] border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <CloudRain className="w-3.5 h-3.5" />
                      {userDetails.user.rainBypassRequirements
                        ? 'Rain Bypass: ENABLED'
                        : 'Allow Rain Without Requirements'}
                    </button>
                  </div>

                  {/* Admin: Add Qualified Wager + Individual Wager Milestones */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {/* Adjust Wager (Add / Remove) on User Account */}
                    <form
                      onSubmit={(e) => void handleAddUserWager(e, userDetails.user.id)}
                      className="bg-slate-50 dark:bg-[#06070A] border border-cyan-500/35 rounded-lg p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <ArrowDownUp className="w-3.5 h-3.5 text-cyan-500" />
                          <span>Adjust Player Wager (Add / Remove)</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setAddWagerMode('add')}
                            className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                              addWagerMode === 'add'
                                ? 'bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                : 'bg-white dark:bg-[#0B0E16] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Add (+)
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddWagerMode('remove')}
                            className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                              addWagerMode === 'remove'
                                ? 'bg-rose-500/20 border-rose-500 text-rose-700 dark:text-rose-300'
                                : 'bg-white dark:bg-[#0B0E16] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Remove (-)
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Adjusts total qualified wager (Wager Rain, Races, Milestones) or Bonus / Rain playthrough remaining.
                      </p>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-1">Wager Target</label>
                        <select
                          value={addWagerScope}
                          onChange={(e) =>
                            setAddWagerScope(e.target.value as 'total' | 'bonus' | 'rain')
                          }
                          className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white"
                        >
                          <option value="total">
                            Qualified Total Wager ({formatUsd(userDetails.user.wagerCompletedUsd || 0)})
                          </option>
                          <option value="bonus">
                            Bonus Wager Req Left ({formatUsd(userDetails.user.bonusWagerRemainingUsd || 0)})
                          </option>
                          <option value="rain">
                            Rain Wager Req Left ({formatUsd(userDetails.user.rainWagerRemainingUsd || 0)})
                          </option>
                        </select>
                      </div>
                      <div className={`grid gap-2 ${addWagerScope === 'total' && addWagerMode === 'add' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] text-slate-500">Amount ($)</label>
                            {addWagerMode === 'remove' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const maxVal =
                                    addWagerScope === 'bonus'
                                      ? userDetails.user.bonusWagerRemainingUsd || 0
                                      : addWagerScope === 'rain'
                                        ? userDetails.user.rainWagerRemainingUsd || 0
                                        : userDetails.user.wagerCompletedUsd || 0;
                                  setAddWagerAmount(maxVal > 0 ? maxVal.toFixed(2) : '0.01');
                                }}
                                className="text-[10px] font-mono text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                              >
                                Clear Full Balance
                              </button>
                            )}
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={addWagerAmount}
                            onChange={(e) => setAddWagerAmount(e.target.value)}
                            className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
                          />
                        </div>
                        {addWagerScope === 'total' && addWagerMode === 'add' && (
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-1">Bet Odd (x)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="1.01"
                              required
                              value={addWagerOdd}
                              onChange={(e) => setAddWagerOdd(e.target.value)}
                              className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
                            />
                          </div>
                        )}
                      </div>
                      <input
                        type="text"
                        maxLength={100}
                        value={addWagerReason}
                        onChange={(e) => setAddWagerReason(e.target.value)}
                        placeholder={
                          addWagerMode === 'remove'
                            ? 'Optional reason (e.g. Manual wager removal)'
                            : 'Optional reason (e.g. VIP wager adjustment)'
                        }
                        className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white"
                      />
                      {addWagerMsg && (
                        <div
                          className={`text-[11px] font-mono ${
                            addWagerMsg.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {addWagerMsg.text}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={addWagerSaving}
                        className={`w-full py-2 rounded-lg font-semibold cursor-pointer disabled:opacity-50 ${
                          addWagerMode === 'remove'
                            ? 'bg-rose-500 hover:bg-rose-400 text-white'
                            : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                        }`}
                      >
                        {addWagerSaving
                          ? 'Updating Wager...'
                          : addWagerMode === 'remove'
                            ? `Remove -$${Number(addWagerAmount || 0).toFixed(2)} Wager`
                            : `Add +$${Number(addWagerAmount || 0).toFixed(2)} Wager`}
                      </button>
                    </form>

                    {/* Create Individual Wager Milestone */}
                    <form
                      onSubmit={(e) => void handleCreateMilestone(e, userDetails.user.id)}
                      className="bg-slate-50 dark:bg-[#06070A] border border-emerald-500/35 rounded-lg p-3.5 space-y-2.5"
                    >
                      <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Trophy className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Assign Wager Milestone Bonus</span>
                      </div>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={msTitle}
                        onChange={(e) => setMsTitle(e.target.value)}
                        placeholder="Milestone title"
                        className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white"
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-1">Target ($)</label>
                          <input
                            type="number"
                            step="1"
                            min="1"
                            required
                            value={msTargetWager}
                            onChange={(e) => setMsTargetWager(e.target.value)}
                            className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 font-mono text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-1">Min Odd</label>
                          <input
                            type="number"
                            step="0.01"
                            min="1"
                            required
                            value={msMinOdd}
                            onChange={(e) => setMsMinOdd(e.target.value)}
                            className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 font-mono text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-1">Reward USDT</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={msRewardUsdt}
                            onChange={(e) => setMsRewardUsdt(e.target.value)}
                            className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 font-mono text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={msWalletType}
                          onChange={(e) => setMsWalletType(e.target.value as 'main' | 'bonus')}
                          className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white"
                        >
                          <option value="main">Main Wallet (0x)</option>
                          <option value="bonus">Bonus Wallet</option>
                        </select>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          disabled={msWalletType === 'main'}
                          value={msWalletType === 'main' ? '0' : msWagerMult}
                          onChange={(e) => setMsWagerMult(e.target.value)}
                          placeholder="Wager mult (x)"
                          className="w-full bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-white disabled:opacity-50"
                        />
                      </div>
                      {msMsg && (
                        <div
                          className={`text-[11px] font-mono ${
                            msMsg.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {msMsg.text}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={msSaving}
                        className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {msSaving ? 'Assigning...' : 'Assign Personal Milestone'}
                      </button>
                    </form>
                  </div>

                  {/* Active & Completed Milestones List for this User */}
                  {(userDetails.user.wagerMilestones?.length || 0) > 0 && (
                    <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Player Milestones ({userDetails.user.wagerMilestones!.length})
                      </div>
                      <div className="space-y-2">
                        {userDetails.user.wagerMilestones!.map((m) => {
                          const pct =
                            m.targetWagerUsd > 0
                              ? Math.min(100, (m.progressWagerUsd / m.targetWagerUsd) * 100)
                              : 100;
                          return (
                            <div
                              key={m.id}
                              className="rounded-lg bg-white dark:bg-[#0B0E16] border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {m.title}
                                </span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-[10px] uppercase text-emerald-600 dark:text-emerald-400">
                                    +${m.rewardUsdt.toFixed(2)} ({m.walletType}) · {m.status}
                                  </span>
                                  {m.status === 'ACTIVE' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCancelMilestone(userDetails.user.id, m.id)
                                      }
                                      className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-400 text-[10px] font-semibold cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full bg-emerald-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="text-[10px] font-mono text-slate-500">
                                Progress: ${m.progressWagerUsd.toFixed(2)} / $
                                {m.targetWagerUsd.toFixed(2)} @ ≥ {m.minOdd.toFixed(2)}x
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* User Transactions */}
                  <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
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
                  <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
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
          <div className="w-full max-w-md bg-white dark:bg-[#0B0E16] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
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
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-amber-700 dark:text-amber-300 focus:outline-none focus:border-amber-500"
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
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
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

      {/* Quick Player Wager Add / Remove Modal */}
      {wagerTargetUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#0B0E16] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <ArrowDownUp className="w-4 h-4 text-cyan-500" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Adjust Player Wager — {wagerTargetUser.username}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWagerTargetUser(null)}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleModalAdjustWager} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setModalWagerMode('add')}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    modalWagerMode === 'add'
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-[#06070A] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Add Wager (+)
                </button>
                <button
                  type="button"
                  onClick={() => setModalWagerMode('remove')}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    modalWagerMode === 'remove'
                      ? 'bg-rose-500/20 border-rose-500 text-rose-700 dark:text-rose-300'
                      : 'bg-slate-50 dark:bg-[#06070A] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Remove Wager (-)
                </button>
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Wager Field</label>
                <select
                  value={modalWagerScope}
                  onChange={(e) =>
                    setModalWagerScope(e.target.value as 'total' | 'bonus' | 'rain')
                  }
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                >
                  <option value="total">
                    Qualified Total Wager ({formatUsd(wagerTargetUser.wagerCompletedUsd || 0)})
                  </option>
                  <option value="bonus">
                    Bonus Wager Requirement ({formatUsd(wagerTargetUser.bonusWagerRemainingUsd || 0)})
                  </option>
                  <option value="rain">
                    Rain Wager Requirement ({formatUsd(wagerTargetUser.rainWagerRemainingUsd || 0)})
                  </option>
                </select>
              </div>

              <div className={`grid gap-2 ${modalWagerScope === 'total' && modalWagerMode === 'add' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-600 dark:text-slate-400">Amount (USD)</label>
                    {modalWagerMode === 'remove' && (
                      <button
                        type="button"
                        onClick={() => {
                          const maxVal =
                            modalWagerScope === 'bonus'
                              ? wagerTargetUser.bonusWagerRemainingUsd || 0
                              : modalWagerScope === 'rain'
                                ? wagerTargetUser.rainWagerRemainingUsd || 0
                                : wagerTargetUser.wagerCompletedUsd || 0;
                          setModalWagerAmount(maxVal > 0 ? maxVal.toFixed(2) : '0.01');
                        }}
                        className="text-[10px] font-mono text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={modalWagerAmount}
                    onChange={(e) => setModalWagerAmount(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
                {modalWagerScope === 'total' && modalWagerMode === 'add' && (
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">Bet Odd (x)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="1.01"
                      required
                      value={modalWagerOdd}
                      onChange={(e) => setModalWagerOdd(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Audit Reason (Optional)</label>
                <input
                  type="text"
                  maxLength={120}
                  value={modalWagerReason}
                  onChange={(e) => setModalWagerReason(e.target.value)}
                  placeholder={
                    modalWagerMode === 'remove'
                      ? 'Manual wager deduction or playthrough cleared'
                      : 'VIP wager credit or milestone adjustment'
                  }
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>

              {modalWagerError && <p className="text-rose-600 dark:text-rose-400">{modalWagerError}</p>}

              <button
                type="submit"
                disabled={modalWagerSaving}
                className={`w-full py-2.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50 ${
                  modalWagerMode === 'remove'
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                }`}
              >
                {modalWagerSaving
                  ? 'Applying...'
                  : modalWagerMode === 'remove'
                    ? `Remove -$${Number(modalWagerAmount || 0).toFixed(2)} Wager`
                    : `Add +$${Number(modalWagerAmount || 0).toFixed(2)} Wager`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Balance Adjustment Modal (Main Balance vs Bonus Credits) */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#0B0E16] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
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
                      : 'bg-slate-50 dark:bg-[#06070A] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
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
                      : 'bg-slate-50 dark:bg-[#06070A] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white"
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
                              className="px-1.5 py-0.5 rounded bg-slate-50 dark:bg-[#06070A] hover:bg-slate-100 dark:hover:bg-[#111624] border border-slate-300 dark:border-slate-700 text-[10px] font-mono text-amber-700 dark:text-amber-300 cursor-pointer"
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
                      className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-amber-700 dark:text-amber-300 focus:outline-none focus:border-amber-500"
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
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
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
          <div className="w-full max-w-lg bg-white dark:bg-[#0B0E16] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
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
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">USDT (BEP20) Deposit Address</label>
                <input
                  type="text"
                  required
                  value={editBep20Addr}
                  onChange={(e) => setEditBep20Addr(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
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
          <div className="w-full max-w-md bg-white dark:bg-[#0B0E16] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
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
              <div className="bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1 font-mono">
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
                    className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white"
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
                  className="w-full bg-slate-50 dark:bg-[#06070A] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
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
