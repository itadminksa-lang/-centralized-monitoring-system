import React, { useState } from 'react';
import { Lock, Key, CheckCircle2 } from 'lucide-react';
import { setSessionAdminToken } from '../services/adminApi.js';

interface AdminUnlockBannerProps {
  message?: string | null;
  onUnlocked: () => void | Promise<void>;
  compact?: boolean;
}

export function isAuthSyncError(msg?: string | null): boolean {
  if (!msg) return false;
  const lower = msg.toLowerCase();
  return (
    lower.includes('authentication') ||
    lower.includes('unauthorized') ||
    lower.includes('bearer token') ||
    lower.includes('credentials') ||
    lower.includes('401') ||
    lower.includes('403')
  );
}

export const AdminUnlockBanner: React.FC<AdminUnlockBannerProps> = ({
  message,
  onUnlocked,
  compact = false,
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleUnlock = async () => {
    const cleaned = tokenInput.trim();
    if (!cleaned || isSubmitting) return;
    setIsSubmitting(true);
    try {
      setSessionAdminToken(cleaned);
      await onUnlocked();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Admin passcode unlock"
      className={`rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3 ${
        compact ? 'p-2.5 text-[11px]' : 'p-3.5 text-xs'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        <div className="min-w-0">
          <span className="font-bold">Live Server Sync Protected: </span>
          <span className="opacity-90">
            {message && (message.toLowerCase().includes('invalid') || message.includes('403'))
              ? 'Incorrect Admin Passcode. Please enter the valid Admin Passcode configured on the server.'
              : isAuthSyncError(message)
              ? 'Enter your Admin Passcode once to enable real-time database edits & sync.'
              : message || 'Enter Admin Passcode to unlock server synchronization.'}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="relative">
          <Key className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                void handleUnlock();
              }
            }}
            placeholder="Admin Passcode..."
            className="pl-8 pr-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/40 w-44"
          />
        </div>
        <button
          type="button"
          onClick={() => void handleUnlock()}
          disabled={isSubmitting || !tokenInput.trim()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors disabled:opacity-50 cursor-pointer"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{isSubmitting ? 'Unlocking...' : 'Unlock Sync'}</span>
        </button>
      </div>
    </div>
  );
};
