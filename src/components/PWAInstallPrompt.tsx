import { useState } from 'react';
import { Check, Copy, Download, Share2, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [busy, setBusy] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      setBusy(true);
      try {
        await install();
      } finally {
        setBusy(false);
      }
      return;
    }
    setShowGuide(true);
  };

  // Show in header when Chromium prompt is ready, or on Android/iOS mobile devices
  if (!isInstallable && !isAndroid && !isIOS) {
    return null;
  }

  const copyCurrentUrl = () => {
    try {
      navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleInstallClick()}
        className={`inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          isInstallable
            ? 'bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 text-amber-700 dark:text-amber-300'
            : 'bg-stone-100 hover:bg-stone-200 dark:bg-[#1B1A1E] dark:hover:bg-[#242228] border border-stone-200 dark:border-amber-500/[0.16] text-stone-700 dark:text-stone-200'
        } ${compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-2.5 py-2 text-xs'}`}
        title={isIOS ? 'Install HourDrop on iPhone / iPad' : 'Install HourDrop Android Web App'}
        aria-label="Install HourDrop Web App"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? '' : 'hidden md:inline'}>
          {busy ? 'Installing...' : isIOS ? 'Add App' : 'Install App'}
        </span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 bg-stone-950/75 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.16] rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 dark:border-amber-500/[0.12] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <h3 className="text-sm font-bold text-stone-900 dark:text-white">
                  {isIOS ? 'Install on iPhone / iPad' : 'Install HourDrop Android App'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white rounded-lg hover:bg-stone-100 dark:hover:bg-white/[0.06] cursor-pointer"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
              {isIOS ? (
                <ol className="space-y-2 list-decimal pl-4">
                  <li>
                    Open this site in <span className="font-semibold text-stone-900 dark:text-white">Safari</span>.
                  </li>
                  <li className="flex items-center gap-1 flex-wrap">
                    <span>Tap the</span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-100 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] font-semibold text-stone-900 dark:text-white">
                      <Share2 className="w-3 h-3" /> Share
                    </span>
                    <span>button at the bottom bar.</span>
                  </li>
                  <li>
                    Tap <span className="font-semibold text-stone-900 dark:text-white">Add to Home Screen</span> to launch HourDrop full-screen.
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2 list-decimal pl-4">
                  <li>
                    Open HourDrop in <span className="font-semibold text-stone-900 dark:text-white">Chrome</span> or{' '}
                    <span className="font-semibold text-stone-900 dark:text-white">Samsung Internet</span> on Android.
                  </li>
                  <li>
                    Tap the top-right <span className="font-mono font-semibold text-stone-900 dark:text-white">⋮</span> browser menu.
                  </li>
                  <li>
                    Select <span className="font-semibold text-amber-700 dark:text-amber-400">Install app</span> or{' '}
                    <span className="font-semibold text-stone-900 dark:text-white">Add to Home screen</span>.
                  </li>
                </ol>
              )}

              <div className="bg-stone-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-3 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-stone-700 dark:text-stone-300 truncate">
                  {typeof window !== 'undefined' ? window.location.origin : ''}
                </span>
                <button
                  type="button"
                  onClick={copyCurrentUrl}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-yellow-400 to-amber-500 hover:brightness-105 text-stone-950 font-bold text-[11px] shrink-0 cursor-pointer"
                >
                  {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedUrl ? 'Copied' : 'Copy Link'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full py-2.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2B2730] text-stone-900 dark:text-white font-semibold text-xs cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function PWAInstallCard() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  return (
    <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2">
              <span>Android &amp; Mobile Web App</span>
              {isInstalled && (
                <span className="text-[10px] font-mono font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded">
                  Installed
                </span>
              )}
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
              {isInstalled
                ? 'You are running HourDrop as an installed standalone mobile app.'
                : 'Install HourDrop on your Android home screen for full-screen gameplay, instant launch, and offline shell caching.'}
            </p>
          </div>
        </div>

        {!isInstalled && (
          <div className="shrink-0">
            {isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Install Android App</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setGuideOpen((o) => !o)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2B2730] border border-stone-300 dark:border-amber-500/[0.16] text-stone-800 dark:text-stone-200 font-semibold text-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isIOS ? 'iOS Install Guide' : 'How to Install on Android'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {guideOpen && !isInstalled && !isInstallable && (
        <div className="w-full bg-stone-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] rounded-lg p-3.5 text-xs text-stone-600 dark:text-stone-300 flex flex-wrap items-center justify-between gap-3">
          <div>
            In Android Chrome, tap <span className="font-mono font-semibold text-stone-900 dark:text-white">⋮</span> →{' '}
            <span className="font-semibold text-amber-700 dark:text-amber-400">Install app</span> or{' '}
            <span className="font-semibold text-stone-900 dark:text-white">Add to Home screen</span>.
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(window.location.origin);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-yellow-400 to-amber-500 hover:brightness-105 text-stone-950 text-[11px] font-bold cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Link Copied' : 'Copy App Link'}
          </button>
        </div>
      )}
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xl">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Reconnecting when network returns</span>
    </div>
  );
}
