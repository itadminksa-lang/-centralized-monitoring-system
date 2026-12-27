/**
 * DeleteBranchModal Component
 * 
 * Safety confirmation modal requiring the user to explicitly type the branch name
 * before the destructive delete action is unlocked.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Trash2,
  X,
  Building2,
  Printer,
  Copy,
  Check,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { AdminUnlockBanner, isAuthSyncError } from './AdminUnlockBanner.js';

export interface BranchToDeleteInfo {
  id: string;
  name: string;
  branch_code: string;
  city?: string | null;
  total_printers?: number;
}

interface DeleteBranchModalProps {
  isOpen: boolean;
  branch: BranchToDeleteInfo | null;
  onClose: () => void;
  onConfirmDelete: (branchId: string, branchName: string) => Promise<void>;
}

export const DeleteBranchModal: React.FC<DeleteBranchModalProps> = ({
  isOpen,
  branch,
  onClose,
  onConfirmDelete,
}) => {
  const [typedName, setTypedName] = useState<string>('');
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset state whenever modal opens with a new branch
  useEffect(() => {
    if (isOpen) {
      setTypedName('');
      setErrorMessage(null);
      setIsDeleting(false);
      setIsCopied(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [isOpen, branch]);

  // Handle escape key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isDeleting, onClose]);

  if (!isOpen || !branch) return null;

  const targetName = branch.name.trim();
  // Safe case-insensitive trimmed matching
  const isMatch = typedName.trim().toLowerCase() === targetName.toLowerCase();

  const handleCopyName = () => {
    navigator.clipboard.writeText(targetName);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const executeDelete = async () => {
    if (!isMatch || isDeleting) return;

    try {
      setIsDeleting(true);
      setErrorMessage(null);
      await onConfirmDelete(branch.id, typedName.trim());
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to delete branch. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeDelete();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-branch-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs transition-opacity animate-in fade-in duration-150"
    >
      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-rose-200 dark:border-rose-900/60 overflow-hidden transform transition-all">
        {/* Top Danger Header Stripe */}
        <div className="bg-rose-50 dark:bg-rose-950/50 px-6 py-4 border-b border-rose-100 dark:border-rose-900/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-900/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
              <Trash2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="delete-branch-title" className="text-base font-bold text-slate-900 dark:text-white">
                Delete Branch / حذف الفرع
              </h2>
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                High-Impact Destruction Confirmation
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Target Branch Card */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-500" />
                <span className="font-bold text-slate-900 dark:text-white text-sm">
                  {branch.name}
                </span>
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  {branch.branch_code}
                </span>
              </div>
              {branch.city && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {branch.city}
                </span>
              )}
            </div>

            {branch.total_printers !== undefined && branch.total_printers > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 font-medium">
                <Printer className="w-3.5 h-3.5" />
                <span>
                  {branch.total_printers} printer(s) in this branch will also be removed.
                </span>
              </div>
            )}
          </div>

          {/* Warning Message */}
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <p className="font-semibold">
                This action is permanent and cannot be undone.
              </p>
              <p className="text-amber-700 dark:text-amber-400 text-[11px]">
                Yeh action permanent hai. Branch aur is se juray tamam printers aur telemetry records delete ho jayenge.
              </p>
            </div>
          </div>

          {/* Confirmation Prompt & Input Field */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="confirm-branch-input" className="font-medium text-slate-700 dark:text-slate-200">
                To confirm, type branch name{' '}
                <button
                  type="button"
                  onClick={handleCopyName}
                  className="inline-flex items-center gap-1 font-mono font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-800 hover:bg-rose-100 transition-colors"
                  title="Click to copy name"
                >
                  <span>{targetName}</span>
                  {isCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-rose-500" />}
                </button>{' '}
                below:
              </label>
            </div>

            <div className="relative">
              <input
                id="confirm-branch-input"
                ref={inputRef}
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                disabled={isDeleting}
                placeholder={`Type "${targetName}" here...`}
                className={`w-full px-3.5 py-2.5 text-sm rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white transition-all shadow-2xs focus:outline-none focus:ring-2 ${
                  isMatch
                    ? 'border-emerald-500 focus:ring-emerald-500 bg-emerald-50/10'
                    : typedName.length > 0
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-indigo-500'
                }`}
                autoComplete="off"
              />

              {isMatch && (
                <div className="absolute right-3 top-2.5 text-emerald-500 flex items-center gap-1 text-xs font-semibold animate-in fade-in">
                  <Check className="w-4 h-4" />
                  <span>Matched</span>
                </div>
              )}
            </div>

            {/* Helper status text */}
            <div className="text-[11px] min-h-[18px]">
              {isMatch ? (
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                  ✓ Name verified. The delete action is now unlocked.
                </span>
              ) : typedName.length > 0 ? (
                <span className="text-rose-500 dark:text-rose-400 font-medium">
                  Name does not match yet. Enter "{targetName}" to unlock button.
                </span>
              ) : (
                <span className="text-slate-400 dark:text-slate-500">
                  Type the exact branch name above to enable the delete button.
                </span>
              )}
            </div>
          </div>

          {/* Error Message if API fails */}
          {errorMessage && (
            <div className="space-y-2.5">
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
              {isAuthSyncError(errorMessage) && (
                <AdminUnlockBanner
                  compact
                  message={errorMessage}
                  onUnlocked={() => executeDelete()}
                />
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isDeleting}
              className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
            >
              Cancel / إلغاء
            </button>

            <button
              type="submit"
              disabled={!isMatch || isDeleting}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl transition-all shadow-xs ${
                isMatch && !isDeleting
                  ? 'bg-rose-600 hover:bg-rose-700 active:scale-95 text-white cursor-pointer ring-2 ring-rose-500/50'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed border border-slate-300 dark:border-slate-700'
              }`}
            >
              {isDeleting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Deleting Branch...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Branch / حذف الفرع</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
