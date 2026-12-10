import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, LogOut, MessageSquare, Moon, Sun, Wallet, X } from 'lucide-react';
import { applyTheme, getStoredTheme, type ThemeMode } from './lib/theme';
import {
  apiRequest,
  getSessionToken,
  registerUnauthorizedResumeHandler,
  setSessionToken,
} from './lib/api';
import {
  auth,
  getCurrentFirebaseIdToken,
  signOutFirebase,
  subscribeFirebaseAuth,
  testFirestoreConnection,
  waitForFirebaseAuthReady,
} from './lib/firebase';
import {
  fetchPublicStateFromFirestore,
  pullAdminStateFromFirestore,
  pullCurrentPlayerFromFirestore,
  pushAdminStateToFirestore,
  syncCurrentPlayerToFirestore,
  syncPlatformRainStateToFirestore,
} from './lib/firestoreSync';
import {
  registerNotificationServiceWorker,
  sendAdminPhoneNotification,
} from './lib/phoneNotify';
import { soundFX } from './lib/sound';
import type {
  AdminTxRequestAlert,
  AdminUserRow,
  BetRecord,
  BotUserRow,
  CashCodeRecord,
  ChatMessage,
  ClientUser,
  CoinDropRecord,
  DepositCurrencyConfig,
  PromoBannerConfig,
  RainConfig,
  RainRound,
  SupportMessage,
  TransactionRecord,
  TriviaDropRecord,
  TxNotification,
} from './types';
import { formatUsd } from './components/CryptoIcon';
import { AuthModal } from './components/AuthModal';
import { ProvablyFairModal } from './components/ProvablyFairModal';
import { ChatSidebar } from './components/ChatSidebar';
import { GamesHub } from './components/games/GamesHub';
import { RainView } from './components/RainView';
import { WalletView } from './components/WalletView';
import { ProfileView } from './components/ProfileView';
import { SecurityView } from './components/SecurityView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { PlayerAvatar } from './components/PlayerAvatar';
import { NotificationBar, NotificationBell } from './components/NotificationBar';
import { PersonalChatBox } from './components/PersonalChatBox';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallPrompt';

type SectionId = 'games' | 'rain' | 'wallet' | 'profile' | 'security' | 'admin';

const DEFAULT_RAIN_CONFIG: RainConfig = {
  rewardPercent: 0.3,
  minBalanceUsd: 0.1,
  maxClaimUsd: 1,
  dropIntervalMinutes: 60,
  claimWindowMinutes: 5,
  payoutCurrency: 'USDT',
  autoRainEnabled: true,
  wagerRainEnabled: true,
  wagerRainPotUsd: 5,
  wagerRainMinWagerUsd: 1000,
  wagerRainMinOdd: 1.2,
  wagerRainLookbackDays: 7,
  wagerRainIntervalMinutes: 60,
  wagerRainJoinWindowMinutes: 5,
  rates: { USDT: 1 },
};

function buildUserNotificationsFromTxs(txs: TransactionRecord[]): TxNotification[] {
  return txs
    .filter((t) => (t.type === 'deposit' || t.type === 'withdrawal') && t.status)
    .slice(0, 15)
    .map((t) => {
      const actionLabel = t.type === 'deposit' ? 'Deposit' : 'Withdrawal';
      const statusLabel =
        t.status === 'approved'
          ? 'approved'
          : t.status === 'rejected'
            ? 'rejected'
            : 'pending admin review';
      return {
        id: `notif_${t.id}`,
        txId: t.id,
        type: t.type as 'deposit' | 'withdrawal',
        status: t.status!,
        amount: Math.abs(t.amount),
        network: t.network,
        address: t.address,
        txHash: t.txHash,
        adminNote: t.adminNote,
        message: `${actionLabel} of $${Math.abs(t.amount).toFixed(2)} USDT is ${statusLabel}.`,
        createdAt: t.reviewedAt || t.createdAt,
        read: t.status !== 'pending',
      };
    });
}

export default function App() {
  const [section, setSection] = useState<SectionId>('games');
  const [theme, setTheme] = useState<ThemeMode>(() => applyTheme(getStoredTheme()));
  const [user, setUser] = useState<ClientUser | null>(null);
  const [rainConfig, setRainConfig] = useState<RainConfig>(DEFAULT_RAIN_CONFIG);
  const [promoBanners, setPromoBanners] = useState<PromoBannerConfig[]>([]);
  const [depositCurrencies, setDepositCurrencies] = useState<DepositCurrencyConfig[]>([]);
  const [currentRainRound, setCurrentRainRound] = useState<RainRound | null>(null);
  const [nextRainAt, setNextRainAt] = useState<number>(Date.now() + 60 * 60_000);
  const [rainHistory, setRainHistory] = useState<RainRound[]>([]);
  const [currentWagerRainRound, setCurrentWagerRainRound] = useState<RainRound | null>(null);
  const [nextWagerRainAt, setNextWagerRainAt] = useState<number>(Date.now() + 60 * 60_000);
  const [wagerRainHistory, setWagerRainHistory] = useState<RainRound[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [pinnedChatMessage, setPinnedChatMessage] = useState<ChatMessage | null>(null);
  const [coinDrops, setCoinDrops] = useState<CoinDropRecord[]>([]);
  const [triviaDrops, setTriviaDrops] = useState<TriviaDropRecord[]>([]);
  const [recentBets, setRecentBets] = useState<BetRecord[]>([]);
  const [onlineCount, setOnlineCount] = useState<number>(1);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [fairnessModalOpen, setFairnessModalOpen] = useState(false);
  const [inspectBet, setInspectBet] = useState<BetRecord | null>(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [walletRefreshTick, setWalletRefreshTick] = useState(0);
  const [adminQueueTick, setAdminQueueTick] = useState(0);
  const [focusPersonalChatUserId, setFocusPersonalChatUserId] = useState<string | null>(null);
  const [latestSupportMessage, setLatestSupportMessage] = useState<SupportMessage | null>(null);
  const [personalChatOpen, setPersonalChatOpen] = useState(false);
  const [personalUnreadCount, setPersonalUnreadCount] = useState(0);

  const [userNotifications, setUserNotifications] = useState<TxNotification[]>([]);
  const [adminAlerts, setAdminAlerts] = useState<AdminTxRequestAlert[]>([]);

  const [rainToast, setRainToast] = useState<{
    roundId: string;
    rainType?: 'balance' | 'wager';
    estimatedUsd: number;
    estimatedCrypto: number;
    currency: string;
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverBootIdRef = useRef<string | null>(null);
  const resumePromiseRef = useRef<Promise<ClientUser | null> | null>(null);
  const explicitSignOutRef = useRef<boolean>(false);
  const adminHydratedBootIdRef = useRef<string | null>(null);
  const adminHydrationPromiseRef = useRef<Promise<void> | null>(null);
  const adminSyncPromiseRef = useRef<Promise<void> | null>(null);
  const adminSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rainStateSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userRef = useRef<ClientUser | null>(null);
  const themeRef = useRef<ThemeMode>(theme);
  const transactionsRef = useRef<TransactionRecord[]>([]);
  const txSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rainStateRef = useRef<{
    currentRainRound: RainRound | null;
    nextRainAt: number;
    rainHistory: RainRound[];
    currentWagerRainRound: RainRound | null;
    nextWagerRainAt: number;
    wagerRainHistory: RainRound[];
    coinDrops: CoinDropRecord[];
    triviaDrops: TriviaDropRecord[];
  }>({
    currentRainRound,
    nextRainAt,
    rainHistory,
    currentWagerRainRound,
    nextWagerRainAt,
    wagerRainHistory,
    coinDrops,
    triviaDrops,
  });

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    rainStateRef.current = {
      currentRainRound,
      nextRainAt,
      rainHistory,
      currentWagerRainRound,
      nextWagerRainAt,
      wagerRainHistory,
      coinDrops,
      triviaDrops,
    };
  }, [
    currentRainRound,
    nextRainAt,
    rainHistory,
    currentWagerRainRound,
    nextWagerRainAt,
    wagerRainHistory,
    coinDrops,
    triviaDrops,
  ]);

  const scheduleRainStateSync = useCallback((delayMs = 2200) => {
    if (!auth.currentUser) return;
    if (rainStateSyncTimerRef.current) clearTimeout(rainStateSyncTimerRef.current);
    rainStateSyncTimerRef.current = setTimeout(() => {
      rainStateSyncTimerRef.current = null;
      if (!auth.currentUser) return;
      void syncPlatformRainStateToFirestore(rainStateRef.current).catch((err) => {
        console.error('Firestore rain_state sync error:', err);
      });
    }, delayMs);
  }, []);

  const persistPlayerToFirestore = useCallback(
    async (
      activeUser: ClientUser,
      refreshTransactions = false,
      explicitTheme?: ThemeMode
    ) => {
      if (!auth.currentUser) return;
      const targetTheme = explicitTheme || themeRef.current;
      await syncCurrentPlayerToFirestore(activeUser, transactionsRef.current, targetTheme).catch(
        (err) => {
          console.error('Firestore player sync error:', err);
        }
      );

      const syncTxs = async (targetUser: ClientUser) => {
        if (!getSessionToken() || explicitSignOutRef.current || !auth.currentUser) return;
        try {
          const walletRes = await apiRequest<{ transactions: TransactionRecord[] }>('/api/wallet');
          if (Array.isArray(walletRes.transactions)) {
            transactionsRef.current = walletRes.transactions;
            setUserNotifications((prev) => {
              const existingIds = new Set(prev.map((n) => n.id));
              const derived = buildUserNotificationsFromTxs(walletRes.transactions);
              const merged = [...prev];
              for (const d of derived) {
                if (!existingIds.has(d.id)) merged.push(d);
              }
              return merged.slice(0, 40);
            });
            await syncCurrentPlayerToFirestore(
              userRef.current || targetUser,
              walletRes.transactions,
              themeRef.current
            );
          }
        } catch (err) {
          console.error('Failed to fetch wallet transactions for Firestore sync:', err);
        }
      };

      if (refreshTransactions) {
        if (txSyncTimerRef.current) {
          clearTimeout(txSyncTimerRef.current);
          txSyncTimerRef.current = null;
        }
        await syncTxs(activeUser);
      } else {
        if (txSyncTimerRef.current) clearTimeout(txSyncTimerRef.current);
        txSyncTimerRef.current = setTimeout(() => {
          txSyncTimerRef.current = null;
          void syncTxs(activeUser);
        }, 1200);
      }
    },
    []
  );

  const handleSetTheme = useCallback(
    (nextTheme: ThemeMode) => {
      const applied = applyTheme(nextTheme);
      setTheme(applied);
      if (userRef.current) {
        void persistPlayerToFirestore(userRef.current, false, applied);
      }
    },
    [persistPlayerToFirestore]
  );

  const handleToggleTheme = useCallback(() => {
    const next: ThemeMode = themeRef.current === 'dark' ? 'light' : 'dark';
    handleSetTheme(next);
  }, [handleSetTheme]);

  const showRainJoinedNotification = useCallback(
    (info: {
      roundId: string;
      rainType?: 'balance' | 'wager';
      estimatedUsd: number;
      estimatedCrypto: number;
      currency: string;
    }) => {
      setRainToast(info);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setRainToast(null);
      }, 6500);
    },
    []
  );

  const pushAdminSnapshotSafely = useCallback(
    async (snapshot: {
      rainConfig: RainConfig;
      promoBanners: PromoBannerConfig[];
      depositCurrencies?: DepositCurrencyConfig[];
      cashCodes?: CashCodeRecord[];
      bots: BotUserRow[];
      users: AdminUserRow[];
      transactions: TransactionRecord[];
    }) => {
      if (adminHydrationPromiseRef.current) {
        await adminHydrationPromiseRef.current;
      }
      const curBoot = serverBootIdRef.current || 'boot';
      if (adminHydratedBootIdRef.current !== curBoot) {
        return;
      }
      await pushAdminStateToFirestore(snapshot);
    },
    []
  );

  const syncAdminSnapshotToFirestore = useCallback(async () => {
    if (!userRef.current?.isAdmin || !getSessionToken() || explicitSignOutRef.current) return;
    if (adminSyncPromiseRef.current) {
      await adminSyncPromiseRef.current;
      return;
    }
    const run = async () => {
      try {
        if (adminHydrationPromiseRef.current) {
          await adminHydrationPromiseRef.current;
        }
        const curBoot = serverBootIdRef.current || 'boot';
        if (adminHydratedBootIdRef.current !== curBoot) return;
        const overview = await apiRequest<{
          rainConfig: RainConfig;
          promoBanners?: PromoBannerConfig[];
          depositCurrencies?: DepositCurrencyConfig[];
          cashCodes?: CashCodeRecord[];
          bots: BotUserRow[];
          users: AdminUserRow[];
          allTransactions?: TransactionRecord[];
          walletRequests?: TransactionRecord[];
        }>('/api/admin/overview');
        await pushAdminSnapshotSafely({
          rainConfig: overview.rainConfig,
          promoBanners: Array.isArray(overview.promoBanners) ? overview.promoBanners : [],
          depositCurrencies: Array.isArray(overview.depositCurrencies)
            ? overview.depositCurrencies
            : [],
          cashCodes: Array.isArray(overview.cashCodes) ? overview.cashCodes : [],
          bots: overview.bots || [],
          users: overview.users || [],
          transactions: overview.allTransactions || overview.walletRequests || [],
        });
      } catch (err) {
        console.error('Background Firestore admin sync error:', err);
      } finally {
        adminSyncPromiseRef.current = null;
      }
    };
    const p = run();
    adminSyncPromiseRef.current = p;
    await p;
  }, [pushAdminSnapshotSafely]);

  const scheduleAdminBackgroundSync = useCallback(
    (delayMs = 1200) => {
      if (!userRef.current?.isAdmin) return;
      if (adminSyncTimerRef.current) {
        clearTimeout(adminSyncTimerRef.current);
      }
      adminSyncTimerRef.current = setTimeout(() => {
        adminSyncTimerRef.current = null;
        void syncAdminSnapshotToFirestore();
      }, delayMs);
    },
    [syncAdminSnapshotToFirestore]
  );

  // Hydrate server from Firestore when Admin signs in or server restarts
  const ensureAdminHydrated = useCallback(
    async (force = false) => {
      const curBoot = serverBootIdRef.current || 'boot';
      if (!force && adminHydratedBootIdRef.current === curBoot) {
        if (adminHydrationPromiseRef.current) {
          await adminHydrationPromiseRef.current;
        }
        return;
      }
      if (adminHydrationPromiseRef.current && !force) {
        await adminHydrationPromiseRef.current;
        return;
      }

      const runHydration = async () => {
        try {
          const fsState = await pullAdminStateFromFirestore();
          if (!fsState) return;

          if (
            fsState.rainConfig ||
            fsState.promoBanners.length > 0 ||
            fsState.depositCurrencies.length > 0 ||
            fsState.cashCodes.length > 0 ||
            fsState.bots.length > 0 ||
            fsState.users.length > 0 ||
            fsState.transactions.length > 0
          ) {
            const res = await apiRequest<{
              ok: boolean;
              restored: {
                users: number;
                banners: number;
                currencies?: number;
                cashCodes?: number;
                bots: number;
                transactions: number;
              };
            }>('/api/admin/hydrate', {
              method: 'POST',
              body: JSON.stringify({
                rainConfig: fsState.rainConfig,
                promoBanners: fsState.promoBanners,
                depositCurrencies: fsState.depositCurrencies,
                cashCodes: fsState.cashCodes,
                bots: fsState.bots,
                users: fsState.users,
                transactions: fsState.transactions,
              }),
            });
            if (
              res.restored.users > 0 ||
              res.restored.banners > 0 ||
              (res.restored.currencies || 0) > 0 ||
              (res.restored.cashCodes || 0) > 0 ||
              res.restored.bots > 0 ||
              res.restored.transactions > 0
            ) {
              setAdminQueueTick((t) => t + 1);
            }
          }

          // Hydrate pending Admin alerts directly from recovered transactions
          const usersById = new Map(fsState.users.map((u) => [String(u.id), u]));
          const pendingAlerts: AdminTxRequestAlert[] = fsState.transactions
            .filter(
              (t) =>
                (t.type === 'deposit' || t.type === 'withdrawal') && t.status === 'pending'
            )
            .slice(0, 20)
            .map((t) => {
              const owner = usersById.get(String(t.userId));
              return {
                id: `req_${String(t.id)}`,
                txId: String(t.id),
                userId: String(t.userId),
                username: String(owner?.username || 'Player'),
                email: String(owner?.email || ''),
                type: t.type as 'deposit' | 'withdrawal',
                amount: Math.abs(Number(t.amount) || 0),
                network: typeof t.network === 'string' ? t.network : undefined,
                address: typeof t.address === 'string' ? t.address : undefined,
                txHash: typeof t.txHash === 'string' ? t.txHash : undefined,
                createdAt: Number(t.createdAtMs) || Date.now(),
                read: false,
              };
            });
          if (pendingAlerts.length > 0) {
            setAdminAlerts((prev) => {
              const existing = new Set(prev.map((a) => a.id));
              const next = [...prev];
              for (const alert of pendingAlerts) {
                if (!existing.has(alert.id)) next.push(alert);
              }
              return next.slice(0, 40);
            });
          }

          adminHydratedBootIdRef.current = curBoot;
          scheduleAdminBackgroundSync(800);
        } catch (err) {
          console.error('Admin Firestore hydration failed:', err);
        } finally {
          adminHydrationPromiseRef.current = null;
        }
      };

      const p = runHydration();
      adminHydrationPromiseRef.current = p;
      await p;
    },
    [scheduleAdminBackgroundSync]
  );

  const syncWebSocketToken = useCallback((token: string | null) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && token) {
      ws.send(JSON.stringify({ type: 'auth', token }));
    }
  }, []);

  // Automatically restore any Firebase Auth session (Google OR Email/Password) directly from Firestore
  const attemptAutoResume = useCallback(async (): Promise<ClientUser | null> => {
    if (explicitSignOutRef.current) return null;
    if (resumePromiseRef.current) {
      return await resumePromiseRef.current;
    }

    const runResume = async (): Promise<ClientUser | null> => {
      try {
        await waitForFirebaseAuthReady();
        const fbToken = await getCurrentFirebaseIdToken(false);
        if (!fbToken || !auth.currentUser) return null;

        const fsPlayer = await pullCurrentPlayerFromFirestore(auth.currentUser.uid).catch(
          () => null
        );

        const res = await apiRequest<{
          token: string;
          user: ClientUser;
          transactions?: TransactionRecord[];
        }>('/api/auth/firebase-resume', {
          method: 'POST',
          body: JSON.stringify({ idToken: fbToken }),
        });

        if (res.token && res.user) {
          setSessionToken(res.token);
          setUser(res.user);
          const txs =
            res.transactions && res.transactions.length > 0
              ? res.transactions
              : fsPlayer?.transactions || [];
          transactionsRef.current = txs;
          setUserNotifications(buildUserNotificationsFromTxs(txs));

          if (fsPlayer?.theme && fsPlayer.theme !== themeRef.current) {
            setTheme(applyTheme(fsPlayer.theme));
          }

          syncWebSocketToken(res.token);
          if (res.user.isAdmin) {
            await ensureAdminHydrated(true);
          } else {
            void syncCurrentPlayerToFirestore(
              res.user,
              txs,
              fsPlayer?.theme || themeRef.current
            );
          }
          return res.user;
        }
        return null;
      } catch (err) {
        console.error('Firebase session auto-resume failed:', err);
        return null;
      } finally {
        resumePromiseRef.current = null;
      }
    };

    const promise = runResume();
    resumePromiseRef.current = promise;
    return await promise;
  }, [ensureAdminHydrated, syncWebSocketToken]);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await apiRequest<{
        user: ClientUser | null;
        rainConfig: RainConfig;
        promoBanners?: PromoBannerConfig[];
        depositCurrencies?: DepositCurrencyConfig[];
        currentRainRound: RainRound | null;
        nextRainAt: number;
        rainHistory: RainRound[];
        currentWagerRainRound?: RainRound | null;
        nextWagerRainAt?: number;
        wagerRainHistory?: RainRound[];
        chatMessages: ChatMessage[];
        pinnedChatMessage?: ChatMessage | null;
        coinDrops?: CoinDropRecord[];
        triviaDrops?: TriviaDropRecord[];
        recentBets: BetRecord[];
        onlineCount: number;
        serverBootId?: string;
      }>('/api/bootstrap');

      const bootChanged =
        Boolean(res.serverBootId) &&
        serverBootIdRef.current !== null &&
        serverBootIdRef.current !== res.serverBootId;
      if (res.serverBootId) {
        serverBootIdRef.current = res.serverBootId;
      }

      if (res.user) {
        setUser(res.user);
        void persistPlayerToFirestore(res.user, true);
        if (res.user.isAdmin) {
          void ensureAdminHydrated(bootChanged);
        }
      } else {
        const resumed = await attemptAutoResume();
        if (resumed) {
          const retry = await apiRequest<{
            rainConfig: RainConfig;
            promoBanners?: PromoBannerConfig[];
            depositCurrencies?: DepositCurrencyConfig[];
            currentRainRound: RainRound | null;
            nextRainAt: number;
            rainHistory: RainRound[];
            currentWagerRainRound?: RainRound | null;
            nextWagerRainAt?: number;
            wagerRainHistory?: RainRound[];
            chatMessages: ChatMessage[];
            pinnedChatMessage?: ChatMessage | null;
            coinDrops?: CoinDropRecord[];
            triviaDrops?: TriviaDropRecord[];
            recentBets: BetRecord[];
            onlineCount: number;
          }>('/api/bootstrap');
          setRainConfig(retry.rainConfig);
          if (Array.isArray(retry.promoBanners)) {
            if (retry.promoBanners.length > 0) {
              setPromoBanners(retry.promoBanners);
            } else {
              const fsPublic = await fetchPublicStateFromFirestore().catch(() => null);
              setPromoBanners(
                fsPublic && fsPublic.promoBanners.length > 0
                  ? fsPublic.promoBanners
                  : retry.promoBanners
              );
            }
          }
          if (Array.isArray(retry.depositCurrencies)) {
            setDepositCurrencies(retry.depositCurrencies);
          }
          setCurrentRainRound(retry.currentRainRound);
          setNextRainAt(retry.nextRainAt);
          setRainHistory(retry.rainHistory);
          if (retry.currentWagerRainRound !== undefined) {
            setCurrentWagerRainRound(retry.currentWagerRainRound);
          }
          if (typeof retry.nextWagerRainAt === 'number') {
            setNextWagerRainAt(retry.nextWagerRainAt);
          }
          if (Array.isArray(retry.wagerRainHistory)) {
            setWagerRainHistory(retry.wagerRainHistory);
          }
          setChatMessages(retry.chatMessages);
          setPinnedChatMessage(retry.pinnedChatMessage || null);
          if (Array.isArray(retry.coinDrops)) {
            setCoinDrops(retry.coinDrops);
          }
          if (Array.isArray(retry.triviaDrops)) {
            setTriviaDrops(retry.triviaDrops);
          }
          setRecentBets(retry.recentBets);
          setOnlineCount(retry.onlineCount);
          return;
        }
      }

      setRainConfig(res.rainConfig);
      if (Array.isArray(res.promoBanners)) {
        if (res.promoBanners.length > 0) {
          setPromoBanners(res.promoBanners);
        } else {
          const fsPublic = await fetchPublicStateFromFirestore().catch(() => null);
          if (fsPublic && fsPublic.promoBanners.length > 0) {
            setPromoBanners(fsPublic.promoBanners);
          } else {
            setPromoBanners(res.promoBanners);
          }
        }
      }
      if (Array.isArray(res.depositCurrencies)) {
        setDepositCurrencies(res.depositCurrencies);
      }
      setCurrentRainRound(res.currentRainRound);
      setNextRainAt(res.nextRainAt);
      setRainHistory(res.rainHistory);
      if (res.currentWagerRainRound !== undefined) {
        setCurrentWagerRainRound(res.currentWagerRainRound);
      }
      if (typeof res.nextWagerRainAt === 'number') {
        setNextWagerRainAt(res.nextWagerRainAt);
      }
      if (Array.isArray(res.wagerRainHistory)) {
        setWagerRainHistory(res.wagerRainHistory);
      }
      setChatMessages(res.chatMessages);
      setPinnedChatMessage(res.pinnedChatMessage || null);
      if (Array.isArray(res.coinDrops)) {
        setCoinDrops(res.coinDrops);
      }
      if (Array.isArray(res.triviaDrops)) {
        setTriviaDrops(res.triviaDrops);
      }
      setRecentBets(res.recentBets);
      setOnlineCount(res.onlineCount);
    } catch (err) {
      console.error('Bootstrap error:', err);
    }
  }, [attemptAutoResume, ensureAdminHydrated, persistPlayerToFirestore]);

  useEffect(() => {
    registerUnauthorizedResumeHandler(async () => {
      if (explicitSignOutRef.current) return false;
      const resumed = await attemptAutoResume();
      return Boolean(resumed && getSessionToken());
    });
  }, [attemptAutoResume]);

  useEffect(() => {
    let active = true;
    void testFirestoreConnection();
    void registerNotificationServiceWorker();

    const boot = async () => {
      await waitForFirebaseAuthReady();
      if (!active) return;
      await refreshBootstrap();

      if (active && !userRef.current && !explicitSignOutRef.current && auth.currentUser) {
        setTimeout(() => {
          if (active && !userRef.current && !explicitSignOutRef.current) {
            void attemptAutoResume().then((resumed) => {
              if (resumed) void refreshBootstrap();
            });
          }
        }, 1600);
      }
    };
    void boot();

    const unsubscribe = subscribeFirebaseAuth((fbUser) => {
      if (fbUser && !userRef.current && !explicitSignOutRef.current) {
        void attemptAutoResume().then((resumed) => {
          if (resumed) {
            void refreshBootstrap();
          }
        });
      }
    });

    const handleResumeTrigger = () => {
      if (document.visibilityState === 'hidden') {
        if (userRef.current) {
          void persistPlayerToFirestore(userRef.current, false);
        }
        if (userRef.current?.isAdmin) {
          void syncAdminSnapshotToFirestore();
        }
        if (auth.currentUser) {
          void syncPlatformRainStateToFirestore(rainStateRef.current);
        }
        return;
      }
      if (!userRef.current && !explicitSignOutRef.current) {
        void attemptAutoResume().then((resumed) => {
          if (resumed) void refreshBootstrap();
        });
      } else if (userRef.current) {
        void persistPlayerToFirestore(userRef.current, false);
      }
    };

    window.addEventListener('online', handleResumeTrigger);
    document.addEventListener('visibilitychange', handleResumeTrigger);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', handleResumeTrigger);
      document.removeEventListener('visibilitychange', handleResumeTrigger);
    };
  }, [refreshBootstrap, attemptAutoResume, persistPlayerToFirestore, syncAdminSnapshotToFirestore]);

  // WebSocket real-time synchronization
  useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        const token = getSessionToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as { event: string; data: unknown };
          if (payload.event === 'init') {
            const d = payload.data as {
              onlineCount: number;
              rainConfig: RainConfig;
              promoBanners?: PromoBannerConfig[];
              depositCurrencies?: DepositCurrencyConfig[];
              currentRainRound: RainRound | null;
              nextRainAt: number;
              rainHistory: RainRound[];
              currentWagerRainRound?: RainRound | null;
              nextWagerRainAt?: number;
              wagerRainHistory?: RainRound[];
              chatMessages: ChatMessage[];
              pinnedChatMessage?: ChatMessage | null;
              coinDrops?: CoinDropRecord[];
              triviaDrops?: TriviaDropRecord[];
              serverBootId?: string;
              recentBets: BetRecord[];
            };
            const bootChanged =
              Boolean(d.serverBootId) &&
              serverBootIdRef.current !== null &&
              serverBootIdRef.current !== d.serverBootId;
            if (d.serverBootId) {
              serverBootIdRef.current = d.serverBootId;
            }
            if (bootChanged) {
              void refreshBootstrap();
            }

            setOnlineCount(d.onlineCount);
            setRainConfig(d.rainConfig);
            if (Array.isArray(d.promoBanners) && d.promoBanners.length > 0) {
              setPromoBanners(d.promoBanners);
            }
            if (Array.isArray(d.depositCurrencies) && d.depositCurrencies.length > 0) {
              setDepositCurrencies(d.depositCurrencies);
            }
            setCurrentRainRound(d.currentRainRound);
            setNextRainAt(d.nextRainAt);
            setRainHistory(d.rainHistory);
            if (d.currentWagerRainRound !== undefined) {
              setCurrentWagerRainRound(d.currentWagerRainRound);
            }
            if (typeof d.nextWagerRainAt === 'number') {
              setNextWagerRainAt(d.nextWagerRainAt);
            }
            if (Array.isArray(d.wagerRainHistory)) {
              setWagerRainHistory(d.wagerRainHistory);
            }
            setChatMessages(d.chatMessages);
            setPinnedChatMessage(d.pinnedChatMessage || null);
            if (Array.isArray(d.coinDrops)) {
              setCoinDrops(d.coinDrops);
            }
            if (Array.isArray(d.triviaDrops)) {
              setTriviaDrops(d.triviaDrops);
            }
            setRecentBets(d.recentBets);
          } else if (payload.event === 'presence:count') {
            const d = payload.data as { onlineCount: number };
            setOnlineCount(d.onlineCount);
          } else if (payload.event === 'chat:message') {
            const msg = payload.data as ChatMessage;
            setChatMessages((prev) =>
              prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-149), msg]
            );
          } else if (payload.event === 'chat:pin') {
            const d = payload.data as { pinnedMessage: ChatMessage | null };
            setPinnedChatMessage(d.pinnedMessage || null);
          } else if (payload.event === 'chat:remove') {
            const d = payload.data as { messageId: string; pinnedMessage: ChatMessage | null };
            setChatMessages((prev) => prev.filter((m) => m.id !== d.messageId));
            setPinnedChatMessage(d.pinnedMessage || null);
          } else if (payload.event === 'coindrop:updated') {
            if (Array.isArray(payload.data)) {
              setCoinDrops(payload.data as CoinDropRecord[]);
              scheduleRainStateSync(2200);
            }
          } else if (payload.event === 'trivia:updated') {
            if (Array.isArray(payload.data)) {
              setTriviaDrops(payload.data as TriviaDropRecord[]);
              scheduleRainStateSync(2200);
            }
          } else if (payload.event === 'support:message') {
            const msg = payload.data as SupportMessage;
            setLatestSupportMessage(msg);
          } else if (payload.event === 'tx:notification') {
            const notif = payload.data as TxNotification;
            setUserNotifications((prev) =>
              prev.some((n) => n.id === notif.id)
                ? prev
                : [{ ...notif, read: false }, ...prev.slice(0, 39)]
            );
          } else if (payload.event === 'admin:tx_request') {
            const alert = payload.data as AdminTxRequestAlert;
            setAdminAlerts((prev) =>
              prev.some((a) => a.id === alert.id)
                ? prev
                : [{ ...alert, read: false }, ...prev.slice(0, 39)]
            );
            setAdminQueueTick((t) => t + 1);
            scheduleAdminBackgroundSync(1000);
            if (userRef.current?.isAdmin) {
              soundFX.rain();
              const actionLabel = alert.type === 'deposit' ? 'Deposit' : 'Withdrawal';
              void sendAdminPhoneNotification({
                title: `New ${actionLabel} Request ($${alert.amount.toFixed(2)} USDT)`,
                body: `${alert.username} requested a ${actionLabel.toLowerCase()} of $${alert.amount.toFixed(2)} USDT${alert.network ? ` (${alert.network})` : ''}. Tap to review in Admin Console.`,
                tag: `valence-tx-${alert.txId}`,
              });
            }
          } else if (payload.event === 'bet:new') {
            const bet = payload.data as BetRecord;
            setRecentBets((prev) =>
              prev.some((b) => b.id === bet.id) ? prev : [bet, ...prev.slice(0, 49)]
            );
          } else if (payload.event === 'rain:state') {
            const d = payload.data as {
              rainConfig: RainConfig;
              currentRainRound: RainRound | null;
              nextRainAt: number;
              rainHistory: RainRound[];
              currentWagerRainRound?: RainRound | null;
              nextWagerRainAt?: number;
              wagerRainHistory?: RainRound[];
            };
            setRainConfig(d.rainConfig);
            setCurrentRainRound(d.currentRainRound);
            setNextRainAt(d.nextRainAt);
            setRainHistory(d.rainHistory);
            if (d.currentWagerRainRound !== undefined) {
              setCurrentWagerRainRound(d.currentWagerRainRound);
            }
            if (typeof d.nextWagerRainAt === 'number') {
              setNextWagerRainAt(d.nextWagerRainAt);
            }
            if (Array.isArray(d.wagerRainHistory)) {
              setWagerRainHistory(d.wagerRainHistory);
            }
            scheduleRainStateSync(2200);
            if (getSessionToken()) {
              void refreshBootstrap();
            }
          } else if (payload.event === 'promos:updated') {
            if (Array.isArray(payload.data)) {
              setPromoBanners(payload.data as PromoBannerConfig[]);
            }
          } else if (payload.event === 'deposit_currencies:updated') {
            if (Array.isArray(payload.data)) {
              setDepositCurrencies(payload.data as DepositCurrencyConfig[]);
            }
          } else if (payload.event === 'rain:joined') {
            const d = payload.data as {
              roundId: string;
              rainType?: 'balance' | 'wager';
              estimatedUsd: number;
              estimatedCrypto: number;
              currency: string;
            };
            showRainJoinedNotification(d);
          } else if (payload.event === 'wallet:updated') {
            if (getSessionToken()) {
              void refreshBootstrap();
              setWalletRefreshTick((t) => t + 1);
            }
          } else if (payload.event === 'admin:wallet_queue') {
            setAdminQueueTick((t) => t + 1);
            scheduleAdminBackgroundSync(1000);
          } else if (payload.event === 'admin:sync_needed') {
            scheduleAdminBackgroundSync(1200);
          } else if (payload.event === 'profile:updated') {
            const d = payload.data as {
              userId: string;
              username: string;
              avatarUrl: string | null;
            };
            const nextAvatar = d.avatarUrl || undefined;
            setChatMessages((prev) =>
              prev.map((m) =>
                m.userId === d.userId
                  ? {
                      ...m,
                      username: m.isAdmin ? m.username : d.username,
                      avatarUrl: nextAvatar,
                    }
                  : m
              )
            );
            setRecentBets((prev) =>
              prev.map((b) =>
                b.userId === d.userId
                  ? { ...b, username: d.username, avatarUrl: nextAvatar }
                  : b
              )
            );
            setUser((prev) => {
              if (prev && prev.id === d.userId) {
                const updated = { ...prev, username: d.username, avatarUrl: nextAvatar };
                void persistPlayerToFirestore(updated);
                return updated;
              }
              return prev;
            });
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (adminSyncTimerRef.current) clearTimeout(adminSyncTimerRef.current);
      if (rainStateSyncTimerRef.current) clearTimeout(rainStateSyncTimerRef.current);
      wsRef.current?.close();
    };
  }, [
    refreshBootstrap,
    showRainJoinedNotification,
    persistPlayerToFirestore,
    scheduleAdminBackgroundSync,
    scheduleRainStateSync,
  ]);

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'auth', token: getSessionToken() }));
    }
  }, [user?.id]);

  const handleUserUpdate = useCallback(
    (updated: ClientUser) => {
      setUser(updated);
      void persistPlayerToFirestore(updated, true);
    },
    [persistPlayerToFirestore]
  );

  const handleAuthenticated = (
    authedUser: ClientUser,
    txs?: TransactionRecord[],
    savedTheme?: ThemeMode
  ) => {
    explicitSignOutRef.current = false;
    setUser(authedUser);
    if (txs && txs.length > 0) {
      transactionsRef.current = txs;
      setUserNotifications(buildUserNotificationsFromTxs(txs));
    }
    if (savedTheme) {
      setTheme(applyTheme(savedTheme));
    }
    void persistPlayerToFirestore(authedUser, true, savedTheme || themeRef.current);
    void syncPlatformRainStateToFirestore(rainStateRef.current);
    if (authedUser.isAdmin) {
      void ensureAdminHydrated(true);
      setSection('admin');
    }
  };

  const handleLogout = async () => {
    explicitSignOutRef.current = true;
    transactionsRef.current = [];
    setSessionToken(null);
    setUser(null);
    setUserNotifications([]);
    setAdminAlerts([]);
    if (section === 'admin') {
      setSection('games');
    }
    await signOutFirebase();
  };

  const handleAdminDataSynced = useCallback(
    async (snapshot: {
      rainConfig: RainConfig;
      promoBanners: PromoBannerConfig[];
      depositCurrencies?: DepositCurrencyConfig[];
      cashCodes?: CashCodeRecord[];
      bots: BotUserRow[];
      users: AdminUserRow[];
      transactions: TransactionRecord[];
    }) => {
      await pushAdminSnapshotSafely(snapshot);
    },
    [pushAdminSnapshotSafely]
  );

  const handleBetCompleted = (bet: BetRecord) => {
    setRecentBets((prev) => (prev.some((b) => b.id === bet.id) ? prev : [bet, ...prev.slice(0, 49)]));
  };

  const navItems: { id: SectionId; label: string }[] = [
    { id: 'games', label: 'Games' },
    { id: 'rain', label: 'Hourly Rain' },
    { id: 'wallet', label: 'Wallet' },
    { id: 'profile', label: 'Profile' },
    { id: 'security', label: 'Security' },
    ...(user?.isAdmin ? [{ id: 'admin' as const, label: 'Admin' }] : []),
  ];

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200">
      <header className="sticky top-0 z-40 h-[65px] bg-white/95 dark:bg-[#0B0E14]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={() => setSection('games')}
          className="text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          Valence
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                section === item.id
                  ? 'text-emerald-600 dark:text-emerald-400 border-emerald-600 dark:border-emerald-400'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />

          <button
            type="button"
            onClick={handleToggleTheme}
            className="inline-flex items-center gap-1.5 p-2 sm:px-2.5 sm:py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#131722] dark:hover:bg-[#1A202E] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer transition-colors"
            title={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
            aria-label={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-600" />
            )}
            <span className="hidden xl:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {user ? (
            <div className="flex items-center gap-2">
              <NotificationBell
                isAdmin={user.isAdmin}
                userNotifications={userNotifications}
                adminAlerts={adminAlerts}
                onMarkAllRead={() => {
                  setUserNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
                  setAdminAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
                }}
                onGoToWallet={() => setSection('wallet')}
                onGoToAdmin={() => setSection('admin')}
              />
              <button
                type="button"
                onClick={() => setSection('profile')}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#131722] dark:hover:bg-[#1A202E] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                title="Open Profile & Avatar settings"
              >
                <PlayerAvatar
                  username={user.username}
                  avatarUrl={user.avatarUrl}
                  size="xs"
                  isAdmin={user.isAdmin}
                />
                <span className="hidden sm:inline max-w-[96px] truncate">{user.username}</span>
              </button>
              {!user.isAdmin && (
                <button
                  type="button"
                  onClick={() => setPersonalChatOpen((o) => !o)}
                  className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-[#131722] dark:hover:bg-[#1A202E] border border-amber-300 dark:border-amber-500/40 text-xs font-medium text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
                  title="Open your Personal Admin Chat Box"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">Inbox</span>
                  {personalUnreadCount > 0 && (
                    <span className="min-w-[16px] h-4 px-1 rounded bg-amber-500 text-slate-950 font-mono text-[10px] font-bold flex items-center justify-center">
                      {personalUnreadCount > 9 ? '9+' : personalUnreadCount}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSection('wallet')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>{formatUsd(user.totalBalanceUsd)}</span>
                {(user.rainBalanceUsdt || 0) > 0 && (
                  <span className="text-[10px] opacity-85 hidden sm:inline">
                    +{formatUsd(user.rainBalanceUsdt)} Rain
                  </span>
                )}
                {(user.bonusBalanceUsdt || 0) > 0 && (
                  <span className="text-[10px] opacity-85 hidden sm:inline">
                    +{formatUsd(user.bonusBalanceUsdt)} Bonus
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#131722] dark:hover:bg-[#1A202E] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                title={`Sign out (${user.username})`}
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileChatOpen(true)}
            className="lg:hidden p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#131722] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
            aria-label="Open player chatroom"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
        </div>
      </header>

      {user && (
        <NotificationBar
          isAdmin={user.isAdmin}
          userNotifications={userNotifications}
          adminAlerts={adminAlerts}
          onDismissUserNotification={(id) =>
            setUserNotifications((prev) =>
              prev.map((n) => (n.id === id ? { ...n, read: true } : n))
            )
          }
          onDismissAdminAlert={(id) =>
            setAdminAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, read: true } : a)))
          }
          onClearAll={() => {
            setUserNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
            setAdminAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
          }}
          onGoToWallet={() => setSection('wallet')}
          onGoToAdmin={() => setSection('admin')}
        />
      )}

      <div className="md:hidden flex items-center gap-1 px-4 py-2 bg-white dark:bg-[#131722] border-b border-slate-200 dark:border-slate-800/80 overflow-x-auto">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
              section === item.id
                ? 'bg-emerald-50 text-emerald-700 dark:bg-[#1A202E] dark:text-emerald-400 font-semibold'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="flex-1 flex min-w-0">
        <main className="flex-1 min-w-0 p-3 sm:p-4 lg:p-5 max-w-[1280px] mx-auto w-full">
          {section === 'games' && (
            <GamesHub
              user={user}
              rates={rainConfig.rates}
              promoBanners={promoBanners}
              recentBets={recentBets}
              onUserUpdate={handleUserUpdate}
              onBetCompleted={handleBetCompleted}
              onRequireAuth={() => setAuthModalOpen(true)}
              onNavigateSection={setSection}
              onOpenFairness={(bet) => {
                setInspectBet(bet);
                setFairnessModalOpen(true);
              }}
            />
          )}

          {section === 'rain' && (
            <RainView
              user={user}
              rainConfig={rainConfig}
              currentRainRound={currentRainRound}
              nextRainAt={nextRainAt}
              rainHistory={rainHistory}
              currentWagerRainRound={currentWagerRainRound}
              nextWagerRainAt={nextWagerRainAt}
              wagerRainHistory={wagerRainHistory}
              onUserUpdate={handleUserUpdate}
              onRoundUpdate={setCurrentRainRound}
              onWagerRoundUpdate={setCurrentWagerRainRound}
              onRainJoined={showRainJoinedNotification}
              onRequireAuth={() => setAuthModalOpen(true)}
              onGoToWallet={() => setSection('wallet')}
              onGoToGames={() => setSection('games')}
            />
          )}

          {section === 'wallet' && (
            <WalletView
              user={user}
              depositCurrencies={depositCurrencies}
              refreshTick={walletRefreshTick}
              onUserUpdate={handleUserUpdate}
              onDepositCurrenciesUpdated={setDepositCurrencies}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
          )}

          {section === 'profile' && (
            <ProfileView
              user={user}
              theme={theme}
              onThemeChange={handleSetTheme}
              onUserUpdate={handleUserUpdate}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
          )}

          {section === 'security' && (
            <SecurityView
              user={user}
              onUserUpdate={handleUserUpdate}
              onRequireAuth={() => setAuthModalOpen(true)}
              onOpenFairness={() => {
                setInspectBet(null);
                setFairnessModalOpen(true);
              }}
            />
          )}

          {section === 'admin' && user?.isAdmin && (
            <AdminConsoleView
              queueRefreshTick={adminQueueTick}
              latestSupportMessage={latestSupportMessage}
              focusPersonalChatUserId={focusPersonalChatUserId}
              onConsumeFocusPersonalChat={() => setFocusPersonalChatUserId(null)}
              onConfigUpdated={setRainConfig}
              onPromosUpdated={setPromoBanners}
              onDepositCurrenciesUpdated={setDepositCurrencies}
              onDataSynced={handleAdminDataSynced}
            />
          )}
        </main>

        <ChatSidebar
          user={user}
          onlineCount={onlineCount}
          messages={chatMessages}
          pinnedMessage={pinnedChatMessage}
          coinDrops={coinDrops}
          triviaDrops={triviaDrops}
          latestSupportMessage={latestSupportMessage}
          rainConfig={rainConfig}
          currentRainRound={currentRainRound}
          nextRainAt={nextRainAt}
          currentWagerRainRound={currentWagerRainRound}
          nextWagerRainAt={nextWagerRainAt}
          onUserUpdate={handleUserUpdate}
          onRoundUpdate={setCurrentRainRound}
          onWagerRoundUpdate={setCurrentWagerRainRound}
          onCoinDropsUpdated={setCoinDrops}
          onTriviaDropsUpdated={setTriviaDrops}
          onRainJoined={showRainJoinedNotification}
          onRequireAuth={() => setAuthModalOpen(true)}
          onGoToWallet={() => {
            setMobileChatOpen(false);
            setSection('wallet');
          }}
          onGoToGames={() => {
            setMobileChatOpen(false);
            setSection('games');
          }}
          onOpenAdminPersonalChat={(uid) => {
            if (!user?.isAdmin) return;
            setMobileChatOpen(false);
            setSection('admin');
            setFocusPersonalChatUserId(uid);
          }}
          mobileOpen={mobileChatOpen}
          onCloseMobile={() => setMobileChatOpen(false)}
        />
      </div>

      {rainToast && (
        <div className="fixed bottom-5 left-5 z-50 max-w-sm bg-white dark:bg-[#131722] border border-emerald-500/50 dark:border-emerald-500/60 shadow-2xl rounded-xl p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0 text-xs">
            <div className="font-semibold text-slate-900 dark:text-white">
              You Joined {rainToast.rainType === 'wager' ? 'Wager Rain' : 'Balance Rain'} ({rainToast.roundId})
            </div>
            <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              Entry confirmed! Est. payout{' '}
              <span className="font-mono text-amber-600 dark:text-amber-400 font-semibold">
                {formatUsd(rainToast.estimatedUsd)}
              </span>{' '}
              ({rainToast.estimatedCrypto} {rainToast.currency}) will be credited when the timer
              ends.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRainToast(null)}
            className="text-slate-400 hover:text-slate-800 dark:hover:text-white p-0.5 shrink-0 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <ProvablyFairModal
        open={fairnessModalOpen}
        onClose={() => setFairnessModalOpen(false)}
        user={user}
        onUserUpdate={handleUserUpdate}
        inspectBet={inspectBet}
        onBetsUpdate={setRecentBets}
      />

      <PersonalChatBox
        user={user}
        latestSupportMessage={latestSupportMessage}
        open={personalChatOpen}
        onOpenChange={setPersonalChatOpen}
        onUnreadChange={setPersonalUnreadCount}
        onRequireAuth={() => setAuthModalOpen(true)}
      />

      <OfflineIndicator />
    </div>
  );
}
