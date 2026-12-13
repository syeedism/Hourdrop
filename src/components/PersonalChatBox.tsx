import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Headphones, MessageSquare, Minimize2, Send, Shield, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ClientUser, SupportMessage } from '../types';

interface PersonalChatBoxProps {
  user: ClientUser | null;
  latestSupportMessage: SupportMessage | null;
  liveSupportUrl?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnreadChange?: (count: number) => void;
  onRequireAuth: () => void;
}

export function PersonalChatBox({
  user,
  latestSupportMessage,
  liveSupportUrl = 'https://t.me/Hourdrop',
  open,
  onOpenChange,
  onUnreadChange,
  onRequireAuth,
}: PersonalChatBoxProps) {
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async () => {
    if (!user || user.isAdmin) {
      setMessages([]);
      setUnreadCount(0);
      onUnreadChange?.(0);
      return;
    }
    try {
      const res = await apiRequest<{ messages: SupportMessage[]; unreadCount: number }>(
        '/api/support/messages'
      );
      setMessages(res.messages || []);
      const count = res.unreadCount || 0;
      setUnreadCount(count);
      onUnreadChange?.(count);
    } catch {
      // Ignore transient poll errors
    }
  }, [user, onUnreadChange]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (!open || !user || user.isAdmin) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (unreadCount > 0) {
      void apiRequest('/api/support/read', { method: 'POST' })
        .then(() => {
          setUnreadCount(0);
          onUnreadChange?.(0);
        })
        .catch(() => {});
    }
  }, [open, messages.length, unreadCount, user, onUnreadChange]);

  useEffect(() => {
    if (!latestSupportMessage || !user || user.isAdmin) return;
    if (latestSupportMessage.userId !== user.id) return;

    setMessages((prev) =>
      prev.some((m) => m.id === latestSupportMessage.id)
        ? prev
        : [...prev, latestSupportMessage]
    );

    if (latestSupportMessage.senderRole === 'admin') {
      if (open) {
        void apiRequest('/api/support/read', { method: 'POST' }).catch(() => {});
        setUnreadCount(0);
        onUnreadChange?.(0);
      } else {
        setUnreadCount((c) => {
          const next = c + 1;
          onUnreadChange?.(next);
          return next;
        });
        onOpenChange(true);
      }
    }
  }, [latestSupportMessage, user, open, onOpenChange, onUnreadChange]);

  if (!user || user.isAdmin) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const clean = input.trim();
    if (!clean || sending) return;
    setError('');
    setSending(true);
    try {
      const res = await apiRequest<{ message: SupportMessage }>('/api/support/send', {
        method: 'POST',
        body: JSON.stringify({ text: clean }),
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed bottom-4 left-4 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-stone-50 dark:bg-[#18171A] dark:hover:bg-[#221F25] border border-amber-500/50 dark:border-amber-400/45 shadow-xl dark:shadow-2xl text-xs font-semibold text-stone-900 dark:text-white cursor-pointer transition-colors"
        >
          <span className="w-6 h-6 rounded-lg bg-amber-400/15 dark:bg-amber-400/20 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <MessageSquare className="w-3.5 h-3.5" />
          </span>
          <span>Personal Admin Chat</span>
          {unreadCount > 0 && (
            <span className="min-w-[18px] h-[18px] px-1 rounded bg-red-600 text-white font-mono text-[10px] font-bold flex items-center justify-center">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      ) : (
        <div className="w-[330px] sm:w-[360px] h-[420px] bg-white dark:bg-[#18171A] border border-amber-500/45 dark:border-amber-400/45 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-200 dark:border-amber-500/[0.14] bg-stone-50 dark:bg-[#111113] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-400/15 dark:bg-amber-400/20 border border-amber-400/40 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Shield className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-stone-900 dark:text-white truncate">
                  Personal Box · @{user.username}
                </div>
                <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                  Direct 1-on-1 with ADMIN
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <a
                href={liveSupportUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open Telegram Live Support (t.me/Hourdrop)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[10px] font-semibold text-sky-700 dark:text-sky-300 transition-colors"
              >
                <Headphones className="w-3 h-3" />
                <span>Live Support</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
                title="Minimize personal chat"
                aria-label="Minimize personal chat"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.06] cursor-pointer"
                title="Close personal chat"
                aria-label="Close personal chat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-stone-50/70 dark:bg-[#111113]/75">
            {messages.length === 0 ? (
              <div className="text-center text-xs text-slate-500 dark:text-slate-400 py-10 px-4 leading-relaxed">
                This is your private 1-on-1 inbox. Messages sent directly by ADMIN appear here in real time, and you can reply anytime.
              </div>
            ) : (
              messages.map((m) => {
                const isAdminMsg = m.senderRole === 'admin';
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isAdminMsg ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      className={`max-w-[86%] px-3 py-2 rounded-xl text-xs leading-relaxed border ${
                        isAdminMsg
                          ? 'bg-red-50 dark:bg-red-500/12 border-red-300 dark:border-red-500/35 text-slate-800 dark:text-slate-100'
                          : 'bg-blue-50 dark:bg-blue-600/15 border-blue-300 dark:border-blue-500/35 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span
                          className={`text-[10px] font-mono font-semibold ${
                            isAdminMsg ? 'text-red-700 dark:text-red-400' : 'text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {isAdminMsg ? 'ADMIN' : user.username}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="break-words whitespace-pre-wrap">{m.text}</p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={handleSend}
            className="p-3 border-t border-stone-200 dark:border-amber-500/[0.12] bg-white dark:bg-[#18171A] shrink-0 space-y-1.5"
          >
            {error && <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={500}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Write a personal message to Admin..."
                className="flex-1 bg-stone-50 dark:bg-[#111113] border border-stone-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-xs text-stone-900 dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="p-2 rounded-lg bg-gradient-to-r from-yellow-400 to-amber-500 hover:brightness-105 text-stone-950 disabled:opacity-40 cursor-pointer shrink-0"
                aria-label="Send personal message"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
