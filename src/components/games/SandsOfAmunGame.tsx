import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Info, Sparkles } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, RainConfig, WalletType } from '../../types';
import { CanopicBonusModal } from './sandsOfAmun/CanopicBonusModal';
import {
  DEFAULT_GRID,
  JACKPOT_BASE_MULTIPLIERS,
  SANDS_BET_OPTIONS,
  SYMBOLS,
  TEMPLE_BACKDROP_URL,
} from './sandsOfAmun/symbols';
import {
  GoldenParticlesCanvas,
  type ParticleBurstSignal,
} from './sandsOfAmun/GoldenParticlesCanvas';
import { PaytableView } from './sandsOfAmun/PaytableView';
import { SlotMachine3x3 } from './sandsOfAmun/SlotMachine3x3';
import { EgyptianSoundEngine } from './sandsOfAmun/soundEngine';
import type {
  CanopicBonusState,
  SlotGameState,
  SpinResult,
  SymbolId,
  WheelOfRaState,
} from './sandsOfAmun/types';
import { WheelOfRaModal } from './sandsOfAmun/WheelOfRaModal';

interface SandsOfAmunGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

type ViewTab = 'machine' | 'paytable' | 'rules';

function formatUsdtVal(n: number): string {
  const num = Number(n) || 0;
  if (Math.abs(num - Number(num.toFixed(2))) < 0.0001) {
    return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function getUserWalletBalance(user: ClientUser | null, walletType: WalletType): number {
  if (!user) return 0;
  if (walletType === 'rain') return Number(user.rainBalanceUsdt || 0);
  if (walletType === 'bonus') return Number(user.bonusBalanceUsdt || 0);
  return Number(user.balances.USDT || 0);
}

function buildInitialState(user: ClientUser | null, walletType: WalletType): SlotGameState {
  const bet = 1;
  return {
    balance: getUserWalletBalance(user, walletType),
    bet,
    betOptions: SANDS_BET_OPTIONS,
    currency: 'USDT',
    grid: DEFAULT_GRID.map((c) => [...c]),
    expandedColumns: [],
    phase: 'IDLE',
    freeSpinsRemaining: 0,
    freeSpinsTotal: 0,
    freeSpinMultiplier: 1,
    freeSpinsWinTotal: 0,
    scarabMeter: 0,
    scarabMeterMax: 6,
    jackpots: {
      MINI: bet * JACKPOT_BASE_MULTIPLIERS.MINI,
      MINOR: bet * JACKPOT_BASE_MULTIPLIERS.MINOR,
      MAJOR: bet * JACKPOT_BASE_MULTIPLIERS.MAJOR,
      GRAND: bet * JACKPOT_BASE_MULTIPLIERS.GRAND,
    },
    jackpotMultipliers: { ...JACKPOT_BASE_MULTIPLIERS },
    lastSpin: null,
    canopicBonus: null,
    wheelOfRa: null,
    totalSpins: 0,
    totalWagered: 0,
    totalWon: 0,
    biggestWin: 0,
  };
}

export function SandsOfAmunGame({
  user,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: SandsOfAmunGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;

  const [viewTab, setViewTab] = useState<ViewTab>('machine');
  const [selectedBet, setSelectedBet] = useState<number>(1);
  const [serverState, setServerState] = useState<SlotGameState>(() =>
    buildInitialState(user, walletType)
  );
  const [displayGrid, setDisplayGrid] = useState<SymbolId[][]>(() =>
    DEFAULT_GRID.map((c) => [...c])
  );
  const [spinningCols, setSpinningCols] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ]);
  const [landedCols, setLandedCols] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ]);
  const [isSpinning, setIsSpinning] = useState(false);
  const [activeResult, setActiveResult] = useState<SpinResult | null>(null);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [bannerTone, setBannerTone] = useState<'gold' | 'teal' | 'neutral'>('neutral');
  const [autoSpin, setAutoSpin] = useState(false);
  const [turbo, setTurbo] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => !soundFX.muted);
  const [musicEnabled, setMusicEnabled] = useState(() => !soundFX.muted);
  const [burst, setBurst] = useState<ParticleBurstSignal | null>(null);
  const [showCanopicModal, setShowCanopicModal] = useState(false);
  const [showWheelModal, setShowWheelModal] = useState(false);
  const [pickingJar, setPickingJar] = useState(false);
  const [collectingCanopic, setCollectingCanopic] = useState(false);
  const [spinningWheel, setSpinningWheel] = useState(false);
  const [collectingWheel, setCollectingWheel] = useState(false);

  const soundRef = useRef<EgyptianSoundEngine | null>(null);
  if (!soundRef.current) {
    soundRef.current = new EgyptianSoundEngine();
  }
  const sound = soundRef.current;

  const timersRef = useRef<number[]>([]);
  const tickIntervalRef = useRef<number | null>(null);
  const isSpinningRef = useRef(false);
  const burstCounterRef = useRef(0);
  const pendingOutcomeRef = useRef<{ user?: ClientUser; bet?: BetRecord } | null>(null);
  const onUserUpdateRef = useRef(onUserUpdate);
  const onBetCompletedRef = useRef(onBetCompleted);
  onUserUpdateRef.current = onUserUpdate;
  onBetCompletedRef.current = onBetCompleted;

  const emitBurst = useCallback((intensity: ParticleBurstSignal['intensity']) => {
    burstCounterRef.current += 1;
    setBurst({ id: burstCounterRef.current, intensity });
  }, []);

  // Stop music & flush any settled bet callbacks if closed cleanly
  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
      if (tickIntervalRef.current !== null) {
        window.clearInterval(tickIntervalRef.current);
        tickIntervalRef.current = null;
      }
      if (pendingOutcomeRef.current) {
        if (pendingOutcomeRef.current.user) {
          onUserUpdateRef.current(pendingOutcomeRef.current.user);
        }
        if (pendingOutcomeRef.current.bet) {
          onBetCompletedRef.current(pendingOutcomeRef.current.bet);
        }
        pendingOutcomeRef.current = null;
      }
      sound.dispose();
    };
  }, [sound]);

  useEffect(() => {
    sound.setEnabled(soundEnabled);
  }, [sound, soundEnabled]);

  useEffect(() => {
    sound.setMusicEnabled(musicEnabled);
  }, [sound, musicEnabled]);

  // Keep synced with global mute flag from GameWindow header
  useEffect(() => {
    const id = window.setInterval(() => {
      if (soundFX.muted && (soundEnabled || musicEnabled)) {
        sound.stopBackgroundMusic();
      }
    }, 350);
    return () => window.clearInterval(id);
  }, [sound, soundEnabled, musicEnabled]);

  useEffect(() => {
    const handleFirstGesture = () => {
      if (sound.isEnabled() && sound.isMusicEnabled() && !soundFX.muted) {
        sound.unlockAudio();
      }
    };
    window.addEventListener('pointerdown', handleFirstGesture, { once: true });
    window.addEventListener('keydown', handleFirstGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [sound]);

  // Fetch Sands of Amun state on mount / user / walletType change
  useEffect(() => {
    let active = true;
    const loadState = async () => {
      try {
        const res = await apiRequest<{
          state: SlotGameState;
          user: ClientUser | null;
        }>(
          `/api/games/sands-of-amun/state?walletType=${encodeURIComponent(walletType)}&bet=${encodeURIComponent(String(selectedBet))}`
        );
        if (!active || isSpinningRef.current) return;
        setServerState(res.state);
        setDisplayGrid(res.state.grid);
        if (res.state.canopicBonus?.active) {
          setShowCanopicModal(true);
        }
        if (res.state.wheelOfRa?.active) {
          setShowWheelModal(true);
        }
      } catch {
        // Fallback to local state if transient network error
      }
    };
    void loadState();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, walletType]);

  const effectiveBet =
    serverState.freeSpinsRemaining > 0 ? serverState.bet : selectedBet;
  const liveBalance = user ? getUserWalletBalance(user, walletType) : 0;

  const machineState: SlotGameState = useMemo(() => {
    const mults = serverState.jackpotMultipliers || JACKPOT_BASE_MULTIPLIERS;
    return {
      ...serverState,
      balance: isSpinning ? serverState.balance : liveBalance,
      bet: effectiveBet,
      jackpots: {
        MINI: Number((effectiveBet * mults.MINI).toFixed(4)),
        MINOR: Number((effectiveBet * mults.MINOR).toFixed(4)),
        MAJOR: Number((effectiveBet * mults.MAJOR).toFixed(4)),
        GRAND: Number((effectiveBet * mults.GRAND).toFixed(4)),
      },
    };
  }, [serverState, isSpinning, liveBalance, effectiveBet]);

  const handleToggleSound = useCallback(() => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next && soundFX.muted) {
      soundFX.muted = false;
    }
    sound.setEnabled(next);
    if (next) sound.playButtonClick();
  }, [soundEnabled, sound]);

  const handleToggleMusic = useCallback(() => {
    const next = !musicEnabled;
    setMusicEnabled(next);
    if (next && soundFX.muted) {
      soundFX.muted = false;
    }
    sound.setMusicEnabled(next);
    if (next) sound.unlockAudio();
  }, [musicEnabled, sound]);

  const triggerSpin = useCallback(async () => {
    if (isSpinningRef.current) return;
    if (showCanopicModal || showWheelModal) return;

    if (!user) {
      setAutoSpin(false);
      onRequireAuth();
      return;
    }

    const isFreeSpin = serverState.freeSpinsRemaining > 0;
    const currentBal = getUserWalletBalance(user, walletType);
    if (!isFreeSpin && currentBal < selectedBet) {
      setAutoSpin(false);
      setBannerTone('neutral');
      setBannerText('Insufficient balance in selected wallet — lower bet or switch wallet.');
      return;
    }

    sound.unlockAudio();
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    if (tickIntervalRef.current !== null) {
      window.clearInterval(tickIntervalRef.current);
      tickIntervalRef.current = null;
    }

    isSpinningRef.current = true;
    setIsSpinning(true);
    setActiveResult(null);
    setLandedCols([false, false, false]);
    setSpinningCols([true, true, true]);
    setBannerTone(isFreeSpin ? 'teal' : 'neutral');
    setBannerText(
      isFreeSpin
        ? `Free Spin active (${serverState.freeSpinMultiplier}× win multiplier)...`
        : 'Spinning the sanctuary reels...'
    );
    sound.playSpinStart();

    tickIntervalRef.current = window.setInterval(() => {
      sound.playReelTick();
    }, turbo ? 85 : 115);

    const spinStartAt = Date.now();

    try {
      const res = await apiRequest<{
        result: SpinResult;
        state: SlotGameState;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/sands-of-amun/spin', {
        method: 'POST',
        body: JSON.stringify({
          betAmount: selectedBet,
          walletType,
        }),
      });

      const { result, state: nextServerState, bet, user: updatedUser } = res;
      pendingOutcomeRef.current = { user: updatedUser, bet };

      const elapsed = Date.now() - spinStartAt;
      const col0Special =
        result.rawGrid[0].includes('SCATTER') || result.rawGrid[0].includes('JACKPOT');
      const col1Special =
        result.rawGrid[1].includes('SCATTER') || result.rawGrid[1].includes('JACKPOT');
      const suspenseThird = col0Special && col1Special;

      const t0 = Math.max(0, (turbo ? 280 : 540) - elapsed);
      const t1 = Math.max(t0 + (turbo ? 160 : 280), (turbo ? 500 : 900) - elapsed);
      const t2 = Math.max(
        t1 + (turbo ? 160 : 280),
        (turbo ? 720 : suspenseThird ? 1480 : 1240) - elapsed
      );

      const spinningColsRef = { current: [true, true, true] as [boolean, boolean, boolean] };

      const stopColumn = (colIdx: 0 | 1 | 2, delayMs: number) => {
        const id = window.setTimeout(() => {
          spinningColsRef.current[colIdx] = false;
          setSpinningCols([...spinningColsRef.current] as [boolean, boolean, boolean]);
          setDisplayGrid((prev) => {
            const next = prev.map((c) => [...c]);
            next[colIdx] = [...result.rawGrid[colIdx]];
            return next;
          });
          setLandedCols((prev) => {
            const next: [boolean, boolean, boolean] = [...prev];
            next[colIdx] = true;
            return next;
          });

          const colHasSpecial =
            result.rawGrid[colIdx].includes('SCATTER') ||
            result.rawGrid[colIdx].includes('JACKPOT') ||
            result.rawGrid[colIdx].includes('WILD');
          sound.playReelStop(colIdx, colHasSpecial);
          if (result.rawGrid[colIdx].includes('SCATTER')) {
            sound.playScarabChime(colIdx + 1);
          }
        }, delayMs);
        timersRef.current.push(id);
      };

      stopColumn(0, t0);
      stopColumn(1, t1);
      stopColumn(2, t2);

      const settleDelay = t2 + (result.expandedColumns.length > 0 ? 360 : 150);
      const settleId = window.setTimeout(() => {
        if (tickIntervalRef.current !== null) {
          window.clearInterval(tickIntervalRef.current);
          tickIntervalRef.current = null;
        }
        isSpinningRef.current = false;
        setIsSpinning(false);
        setDisplayGrid(result.grid);
        setActiveResult(result);
        setServerState(nextServerState);

        pendingOutcomeRef.current = null;
        onUserUpdate(updatedUser);
        onBetCompleted(bet);

        if (result.triggeredWheelOfRa) {
          sound.playExpandingJackpot();
          emitBurst('jackpot');
          setAutoSpin(false);
          setBannerTone('gold');
          setBannerText('Three Anubis Pillars Expanded — Opening Wheel of Ra!');
          const openWheelId = window.setTimeout(() => setShowWheelModal(true), 860);
          timersRef.current.push(openWheelId);
        } else if (result.expandingJackpotTier) {
          sound.playExpandingJackpot();
          emitBurst('jackpot');
          setBannerTone('gold');
          setBannerText(
            `Expanding Anubis ${result.expandingJackpotTier} Jackpot — Won $${formatUsdtVal(result.totalWin)} USDT!`
          );
        } else if (result.triggeredFreeSpins > 0) {
          sound.playFreeSpinsTrigger();
          emitBurst('scatter');
          setBannerTone('teal');
          setBannerText(
            `${result.scatterCount} Winged Scarabs — ${result.triggeredFreeSpins} Free Spins Unlocked (+$${formatUsdtVal(result.totalWin)} USDT)!`
          );
        } else if (result.triggeredCanopicBonus) {
          sound.playFreeSpinsTrigger();
          emitBurst('scatter');
          setAutoSpin(false);
          setBannerTone('teal');
          setBannerText('Scarab Vault Full — Entering Chamber of Canopic Jars!');
          const openCanopicId = window.setTimeout(() => setShowCanopicModal(true), 800);
          timersRef.current.push(openCanopicId);
        } else if (result.totalWin > 0) {
          const isBig = result.totalWin >= result.bet * 8;
          sound.playWin(isBig);
          sound.playCoinCascade(isBig ? 9 : 5);
          emitBurst(isBig ? 'big' : 'win');
          setBannerTone('gold');
          const topSym = result.lineWins[0]
            ? SYMBOLS[result.lineWins[0].symbol].name
            : 'Scarab Scatter';
          setBannerText(
            `${isBig ? 'Royal Win' : 'Winning Spin'} — ${topSym} paid $${formatUsdtVal(result.totalWin)} USDT`
          );
        } else {
          setBannerTone('neutral');
          setBannerText(
            result.scatterCount === 1
              ? '1 Winged Scarab charged the Scarab Vault.'
              : 'No payline match — spin again.'
          );
        }
      }, settleDelay);
      timersRef.current.push(settleId);
    } catch (err) {
      if (tickIntervalRef.current !== null) {
        window.clearInterval(tickIntervalRef.current);
        tickIntervalRef.current = null;
      }
      isSpinningRef.current = false;
      pendingOutcomeRef.current = null;
      setIsSpinning(false);
      setSpinningCols([false, false, false]);
      setAutoSpin(false);
      setBannerTone('neutral');
      setBannerText(err instanceof Error ? err.message : 'Spin failed. Please try again.');
    }
  }, [
    user,
    walletType,
    selectedBet,
    serverState.freeSpinsRemaining,
    serverState.freeSpinMultiplier,
    showCanopicModal,
    showWheelModal,
    turbo,
    sound,
    emitBurst,
    onRequireAuth,
    onUserUpdate,
    onBetCompleted,
  ]);

  // Auto-spin loop
  useEffect(() => {
    if (!autoSpin || isSpinning || showCanopicModal || showWheelModal || viewTab !== 'machine') {
      return;
    }
    if (serverState.canopicBonus?.active || serverState.wheelOfRa?.active) {
      setAutoSpin(false);
      return;
    }
    if (!user) {
      setAutoSpin(false);
      return;
    }
    if (serverState.freeSpinsRemaining === 0 && getUserWalletBalance(user, walletType) < selectedBet) {
      setAutoSpin(false);
      return;
    }
    const delay = turbo ? 520 : 950;
    const id = window.setTimeout(() => {
      void triggerSpin();
    }, delay);
    return () => window.clearTimeout(id);
  }, [
    autoSpin,
    isSpinning,
    showCanopicModal,
    showWheelModal,
    viewTab,
    turbo,
    user,
    walletType,
    selectedBet,
    serverState.freeSpinsRemaining,
    serverState.canopicBonus?.active,
    serverState.wheelOfRa?.active,
    triggerSpin,
  ]);

  // Spacebar spin shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || viewTab !== 'machine') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return;
      if (showCanopicModal || showWheelModal) return;
      e.preventDefault();
      void triggerSpin();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewTab, showCanopicModal, showWheelModal, triggerSpin]);

  const handleStepBet = (dir: -1 | 1) => {
    if (isSpinning || serverState.freeSpinsRemaining > 0) return;
    sound.playButtonClick();
    const idx = SANDS_BET_OPTIONS.indexOf(selectedBet);
    const currentIndex = idx >= 0 ? idx : SANDS_BET_OPTIONS.findIndex((b) => b >= selectedBet);
    const baseIdx = currentIndex >= 0 ? currentIndex : 3;
    const nextIdx = Math.min(SANDS_BET_OPTIONS.length - 1, Math.max(0, baseIdx + dir));
    setSelectedBet(SANDS_BET_OPTIONS[nextIdx]);
  };

  const handleMaxBet = () => {
    if (isSpinning || serverState.freeSpinsRemaining > 0) return;
    sound.playButtonClick();
    const bal = getUserWalletBalance(user, walletType);
    const affordable = [...SANDS_BET_OPTIONS].reverse().find((b) => b <= bal);
    setSelectedBet(affordable ?? SANDS_BET_OPTIONS[SANDS_BET_OPTIONS.length - 1]);
  };

  const handlePickJar = async (jarIndex: number) => {
    if (pickingJar) return;
    setPickingJar(true);
    try {
      const res = await apiRequest<{
        canopicBonus: CanopicBonusState;
        state: SlotGameState;
        bet?: BetRecord;
        user: ClientUser;
      }>('/api/games/sands-of-amun/canopic-pick', {
        method: 'POST',
        body: JSON.stringify({ jarIndex }),
      });
      const picked = res.canopicBonus.jars[jarIndex];
      sound.playJarOpen(picked?.rewardType === 'MUMMY_SEAL');
      if (picked && picked.rewardType !== 'MUMMY_SEAL') {
        emitBurst(picked.rewardType === 'SCARAB_KEY' ? 'big' : 'win');
      }
      setServerState(res.state);
      onUserUpdate(res.user);
      if (res.bet) {
        onBetCompleted(res.bet);
      }
    } catch (err) {
      setBannerTone('neutral');
      setBannerText(err instanceof Error ? err.message : 'Unable to unseal Canopic jar.');
    } finally {
      setPickingJar(false);
    }
  };

  const handleCollectCanopic = async () => {
    if (collectingCanopic) return;
    setCollectingCanopic(true);
    const awarded = serverState.canopicBonus?.totalAwarded ?? 0;
    try {
      const res = await apiRequest<{
        state: SlotGameState;
        user: ClientUser;
      }>('/api/games/sands-of-amun/canopic-collect', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      sound.playCoinCascade(8);
      emitBurst('big');
      setServerState(res.state);
      onUserUpdate(res.user);
      setShowCanopicModal(false);
      setBannerTone('gold');
      setBannerText(
        `Claimed $${formatUsdtVal(awarded)} USDT from the Chamber of Canopic Jars!`
      );
    } catch (err) {
      setBannerTone('neutral');
      setBannerText(err instanceof Error ? err.message : 'Unable to claim Canopic treasure.');
    } finally {
      setCollectingCanopic(false);
    }
  };

  const handleSpinWheel = async () => {
    if (spinningWheel) return;
    setSpinningWheel(true);
    sound.playSpinStart();
    try {
      const res = await apiRequest<{
        wheelOfRa: WheelOfRaState;
        state: SlotGameState;
        user: ClientUser;
      }>('/api/games/sands-of-amun/wheel-spin', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setServerState(res.state);
    } catch (err) {
      setBannerTone('neutral');
      setBannerText(err instanceof Error ? err.message : 'Unable to spin Wheel of Ra.');
    } finally {
      setSpinningWheel(false);
    }
  };

  const handleWheelFinished = useCallback(() => {
    sound.playExpandingJackpot();
    emitBurst('jackpot');
  }, [sound, emitBurst]);

  const handleCollectWheel = async () => {
    if (collectingWheel) return;
    setCollectingWheel(true);
    const awarded = serverState.wheelOfRa?.awardedAmount ?? 0;
    try {
      const res = await apiRequest<{
        state: SlotGameState;
        bet?: BetRecord;
        user: ClientUser;
      }>('/api/games/sands-of-amun/wheel-collect', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      sound.playCoinCascade(10);
      setServerState(res.state);
      onUserUpdate(res.user);
      if (res.bet) {
        onBetCompleted(res.bet);
      }
      setShowWheelModal(false);
      setBannerTone('gold');
      setBannerText(`Wheel of Ra awarded $${formatUsdtVal(awarded)} USDT!`);
    } catch (err) {
      setBannerTone('neutral');
      setBannerText(err instanceof Error ? err.message : 'Unable to collect Wheel of Ra prize.');
    } finally {
      setCollectingWheel(false);
    }
  };

  const edge = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const rtpPct = (100 - edge).toFixed(1);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[#8E6A2A]/50 bg-[#0B0907] text-[#F4ECE0] shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
      {/* Temple Sanctuary Backdrop */}
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-25"
        style={{ backgroundImage: `url(${TEMPLE_BACKDROP_URL})` }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(245,200,76,0.12)_0%,rgba(11,9,7,0.92)_62%,#0B0907_100%)]"
        aria-hidden="true"
      />

      <GoldenParticlesCanvas burst={burst} />

      {/* Compact In-Game Header & Tabs */}
      <div className="relative z-10 border-b border-[#2E2417] bg-[#0F0C09]/85 backdrop-blur-md px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex flex-col">
            <h2 className="font-egyptian text-base sm:text-lg font-bold tracking-[0.06em] text-[#FCE394] leading-tight">
              Sands of Amun
            </h2>
            <span className="text-[11px] font-mono text-[#B7A68C]">
              3×3 Sanctuary Slot · {rtpPct}% RTP · Provably Fair
            </span>
          </div>
        </div>

        <nav className="flex items-center gap-1.5" aria-label="Sands of Amun views">
          {(
            [
              { id: 'machine', label: 'Slot Machine', Icon: Sparkles },
              { id: 'paytable', label: 'Paytable', Icon: Info },
              { id: 'rules', label: 'Bonus Rules', Icon: BookOpen },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = viewTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  sound.playButtonClick();
                  setViewTab(id);
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#2C210F] text-[#FFE28A] border border-[#9E7831]'
                    : 'text-[#C5B69F] hover:text-[#FFF0BE] hover:bg-[#1E1811] border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Content */}
      <div className="relative z-10 p-4 sm:p-6">
        {viewTab === 'machine' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-9">
              <SlotMachine3x3
                state={machineState}
                displayGrid={displayGrid}
                spinningCols={spinningCols}
                landedCols={landedCols}
                isSpinning={isSpinning}
                autoSpin={autoSpin}
                turbo={turbo}
                soundEnabled={soundEnabled}
                musicEnabled={musicEnabled}
                activeResult={activeResult}
                bannerText={bannerText}
                bannerTone={bannerTone}
                isAuthenticated={Boolean(user)}
                walletType={walletType}
                walletBalances={{
                  main: getUserWalletBalance(user, 'main'),
                  rain: getUserWalletBalance(user, 'rain'),
                  bonus: getUserWalletBalance(user, 'bonus'),
                }}
                onWalletTypeChange={(w) => {
                  if (!isSpinning && serverState.freeSpinsRemaining === 0) {
                    sound.playButtonClick();
                    setWalletType(w);
                  }
                }}
                onRequireAuth={onRequireAuth}
                onSpin={() => void triggerSpin()}
                onStepBet={handleStepBet}
                onMaxBet={handleMaxBet}
                onToggleAutoSpin={() => {
                  sound.playButtonClick();
                  setAutoSpin((prev) => !prev);
                }}
                onToggleTurbo={() => {
                  sound.playButtonClick();
                  setTurbo((prev) => !prev);
                }}
                onToggleSound={handleToggleSound}
                onToggleMusic={handleToggleMusic}
              />
            </div>

            <aside className="lg:col-span-3 space-y-4">
              <div className="rounded-xl border border-[#322719] bg-[#14100C]/92 p-4 space-y-3.5">
                <div className="border-b border-[#2A2116] pb-2.5">
                  <h3 className="font-egyptian text-base font-bold text-[#FCE394]">
                    Sanctuary Ledger
                  </h3>
                  <p className="text-[11px] text-[#9E8E76] mt-0.5">
                    Live USDT session stats &amp; progressive pools.
                  </p>
                </div>

                <dl className="grid grid-cols-2 lg:grid-cols-1 gap-3 text-xs">
                  <div>
                    <dt className="text-[#8E7F6B]">Total Spins</dt>
                    <dd className="font-mono tabular-nums text-sm font-bold text-[#F4ECE0] mt-0.5">
                      {machineState.totalSpins.toLocaleString()}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#8E7F6B]">Biggest Win</dt>
                    <dd className="font-mono tabular-nums text-sm font-bold text-[#FFE28A] mt-0.5">
                      ${formatUsdtVal(machineState.biggestWin)} USDT
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#8E7F6B]">Total Wagered</dt>
                    <dd className="font-mono tabular-nums text-sm font-semibold text-[#D6C7B2] mt-0.5">
                      ${formatUsdtVal(machineState.totalWagered)} USDT
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#8E7F6B]">Total Won</dt>
                    <dd className="font-mono tabular-nums text-sm font-semibold text-[#5BF0E2] mt-0.5">
                      ${formatUsdtVal(machineState.totalWon)} USDT
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-xl border border-[#322719] bg-[#14100C]/92 p-4 space-y-2 text-[11px] text-[#BFB09A] leading-relaxed">
                <div className="font-egyptian text-xs font-bold text-[#FCE394]">
                  Quick Relics Guide
                </div>
                <p>
                  <strong className="text-[#FFE28A]">Pharaoh Wild:</strong> 2× payout &amp; expands during Free Spins.
                </p>
                <p>
                  <strong className="text-[#5BF0E2]">3 Scarabs:</strong> Awards 8 Free Spins + charges the 6-gem Canopic Vault.
                </p>
                <p>
                  <strong className="text-[#F3BA49]">2–3 Anubis:</strong> Expands columns for Mini/Minor or opens the Wheel of Ra.
                </p>
              </div>
            </aside>
          </div>
        )}

        {viewTab === 'paytable' && (
          <PaytableView
            currentBet={effectiveBet}
            currency="USDT"
            houseEdge={houseEdge}
            mode="paytable"
          />
        )}

        {viewTab === 'rules' && (
          <PaytableView
            currentBet={effectiveBet}
            currency="USDT"
            houseEdge={houseEdge}
            mode="rules"
          />
        )}
      </div>

      <AnimatePresence>
        {showCanopicModal && serverState.canopicBonus && (
          <CanopicBonusModal
            bonus={serverState.canopicBonus}
            currency="USDT"
            picking={pickingJar}
            collecting={collectingCanopic}
            onPickJar={(idx) => void handlePickJar(idx)}
            onCollect={() => void handleCollectCanopic()}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showWheelModal && serverState.wheelOfRa && (
          <WheelOfRaModal
            wheel={serverState.wheelOfRa}
            currency="USDT"
            spinning={spinningWheel}
            collecting={collectingWheel}
            onSpinWheel={() => void handleSpinWheel()}
            onSpinAnimationFinished={handleWheelFinished}
            onWheelTick={(pitch) => sound.playWheelTick(pitch)}
            onCollect={() => void handleCollectWheel()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
