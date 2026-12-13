import { useState } from 'react';
import {
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  Gift,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import type { AdminTxRequestAlert, TxNotification } from '../types';
import { formatCryptoAmount } from './CryptoIcon';

interface NotificationBarProps {
  isAdmin: boolean;
  userNotifications: TxNotification[];
  adminAlerts: AdminTxRequestAlert[];
  onDismissUserNotification: (id: string) => void;
  onDismissAdminAlert: (id: string) => void;
  onClearAll: () => void;
  onGoToWallet: () => void;
  onGoToAdmin: () => void;
}

export function NotificationBar({
  isAdmin,
  userNotifications,
  adminAlerts,
  onDismissUserNotification,
  onDismissAdminAlert,
  onClearAll,
  onGoToWallet,
  onGoToAdmin,
}: NotificationBarProps) {
  const unreadUser = userNotifications.filter((n) => !n.read);
  const unreadAdmin = isAdmin ? adminAlerts.filter((a) => !a.read) : [];

  if (unreadUser.length === 0 && unreadAdmin.length === 0) {
    return null;
  }

  const latestAdmin = unreadAdmin[0];
  const latestUser = unreadUser[0];

  return (
    <div className="border-b border-stone-200 dark:border-amber-500/[0.12] bg-white dark:bg-[#131215]">
      <div className="max-w-[1640px] mx-auto px-4 sm:px-6 py-2 flex flex-col gap-2">
        {isAdmin && latestAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-red-50 dark:bg-red-500/12 border border-red-300 dark:border-red-500/40 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-1.5 rounded-md bg-red-500/15 dark:bg-red-500/20 text-red-700 dark:text-red-400 shrink-0">
                <Bell className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <span className="font-semibold text-red-700 dark:text-red-400 uppercase font-mono text-[11px] mr-2">
                  Admin Alert · {unreadAdmin.length} New Request{unreadAdmin.length > 1 ? 's' : ''}
                </span>
                <span className="text-slate-700 dark:text-slate-100">
                  <span className="font-semibold text-slate-900 dark:text-white">{latestAdmin.username}</span> requested a{' '}
                  <span className="font-mono font-semibold text-yellow-700 dark:text-yellow-300">
                    {formatCryptoAmount(latestAdmin.amount)} USDT
                  </span>{' '}
                  {latestAdmin.type}
                  {latestAdmin.network ? ` (${latestAdmin.network})` : ''}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onDismissAdminAlert(latestAdmin.id);
                  onGoToAdmin();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-bold text-[11px] cursor-pointer"
              >
                <span>Review Request</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onDismissAdminAlert(latestAdmin.id)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                aria-label="Dismiss admin alert"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {latestUser && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 rounded-lg border text-xs ${
              latestUser.status === 'approved'
                ? 'bg-blue-50 dark:bg-blue-600/12 border-blue-300 dark:border-blue-500/40'
                : latestUser.status === 'rejected'
                ? 'bg-red-50 dark:bg-red-500/12 border-red-300 dark:border-red-500/40'
                : 'bg-yellow-50 dark:bg-yellow-400/10 border-yellow-300 dark:border-yellow-400/35'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`p-1.5 rounded-md shrink-0 ${
                  latestUser.type === 'tip'
                    ? 'bg-yellow-400/15 dark:bg-yellow-400/20 text-yellow-700 dark:text-yellow-300'
                    : latestUser.status === 'approved'
                    ? 'bg-blue-500/15 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400'
                    : latestUser.status === 'rejected'
                    ? 'bg-red-500/15 dark:bg-red-500/20 text-red-600 dark:text-red-400'
                    : 'bg-yellow-400/15 dark:bg-yellow-400/20 text-yellow-700 dark:text-yellow-300'
                }`}
              >
                {latestUser.type === 'tip' ? (
                  <Gift className="w-3.5 h-3.5" />
                ) : latestUser.status === 'approved' ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : latestUser.status === 'rejected' ? (
                  <XCircle className="w-3.5 h-3.5" />
                ) : (
                  <Clock className="w-3.5 h-3.5" />
                )}
              </span>
              <div className="min-w-0">
                <span className="text-slate-800 dark:text-slate-100">{latestUser.message}</span>
                {unreadUser.length > 1 && (
                  <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    (+{unreadUser.length - 1} more in bell)
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onDismissUserNotification(latestUser.id);
                  onGoToWallet();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-stone-100 dark:bg-[#111113] dark:hover:bg-[#221F25] border border-stone-300 dark:border-amber-500/[0.16] text-[11px] font-medium text-amber-700 dark:text-amber-400 cursor-pointer"
              >
                <span>Open Wallet</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onClearAll}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                title="Dismiss notification"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface NotificationBellProps {
  isAdmin: boolean;
  userNotifications: TxNotification[];
  adminAlerts: AdminTxRequestAlert[];
  onMarkAllRead: () => void;
  onGoToWallet: () => void;
  onGoToAdmin: () => void;
}

export function NotificationBell({
  isAdmin,
  userNotifications,
  adminAlerts,
  onMarkAllRead,
  onGoToWallet,
  onGoToAdmin,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const unreadCount =
    userNotifications.filter((n) => !n.read).length +
    (isAdmin ? adminAlerts.filter((a) => !a.read).length : 0);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative p-2 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#1B1A1E] dark:hover:bg-[#242228] border border-stone-200 dark:border-amber-500/[0.16] text-stone-700 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white cursor-pointer"
        aria-label="Notifications"
        title="Transaction notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded bg-red-600 text-white font-mono text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.16] rounded-xl shadow-2xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-200 dark:border-amber-500/[0.12] flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">Notifications Center</span>
            <button
              type="button"
              onClick={() => {
                onMarkAllRead();
              }}
              className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-white/[0.06]">
            {isAdmin &&
              adminAlerts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onGoToAdmin();
                  }}
                  className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors flex items-start gap-2.5 cursor-pointer ${
                    !a.read ? 'bg-red-50/80 dark:bg-red-500/10' : ''
                  }`}
                >
                  <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 text-xs">
                    <div className="font-semibold text-red-700 dark:text-red-400">
                      New {a.type} request from {a.username}
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 mt-0.5 font-mono">
                      {formatCryptoAmount(a.amount)} USDT {a.network ? `(${a.network})` : ''}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                      {new Date(a.createdAt).toLocaleString()}
                    </div>
                  </div>
                </button>
              ))}

            {userNotifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onGoToWallet();
                }}
                className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors flex items-start gap-2.5 cursor-pointer ${
                  !n.read ? 'bg-blue-50/70 dark:bg-blue-600/10' : ''
                }`}
              >
                {n.type === 'tip' ? (
                  <Gift className="w-4 h-4 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
                ) : n.status === 'approved' ? (
                  <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                ) : n.status === 'rejected' ? (
                  <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="w-4 h-4 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1 text-xs">
                  <div className="text-slate-800 dark:text-slate-100 leading-snug">{n.message}</div>
                  <div className="text-[10px] text-slate-500 mt-1 font-mono">
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
              </button>
            ))}

            {userNotifications.length === 0 && (!isAdmin || adminAlerts.length === 0) && (
              <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No notifications yet. Deposit, withdrawal, and tip updates appear here live.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
