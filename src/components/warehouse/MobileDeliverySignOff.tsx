/**
 * MobileDeliverySignOff Component
 *
 * Public token-scoped branch delivery confirmation view opened by scanning
 * the Gate Pass QR code (`/?deliver_token=<token>`). Allows a branch manager
 * or receiver on mobile to inspect the voucher and submit a verified sign-off
 * without needing full Control-Plane admin credentials.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  Package,
  Building2,
  AlertTriangle,
  ShieldCheck,
  Truck,
  UserCheck,
  RotateCcw,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { validateReceiverName } from '../../../shared/validation.js';

interface PublicVoucherDetails {
  voucher_number: string;
  equipment_code: string;
  equipment_name: string;
  equipment_brand: string;
  equipment_serial: string;
  destination_branch_name: string;
  destination_branch_city: string;
  courier_or_driver: string;
  urgency: string;
  status: 'in_transit' | 'delivered' | 'returned';
  dispatched_at: string;
  received_by?: string | null;
  received_at?: string | null;
  returned_at?: string | null;
}

interface MobileDeliverySignOffProps {
  token: string;
  onExitToConsole?: () => void;
}

export const MobileDeliverySignOff: React.FC<MobileDeliverySignOffProps> = ({
  token,
  onExitToConsole,
}) => {
  const [voucher, setVoucher] = useState<PublicVoucherDetails | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [receivedBy, setReceivedBy] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [justConfirmed, setJustConfirmed] = useState<boolean>(false);

  const loadVoucher = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/warehouse/public/deliver/${encodeURIComponent(token)}`
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          body?.error?.message || 'Delivery pass not found or link expired.'
        );
      }
      setVoucher(body.data || body.voucher);
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to verify delivery QR token.');
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadVoucher();
  }, [loadVoucher]);

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateReceiverName(receivedBy);
    if (!check.valid) {
      setSubmitError(
        check.error || 'Receiver full name is required (minimum 2 characters).'
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch(
        `/api/warehouse/public/deliver/${encodeURIComponent(token)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            received_by: check.value,
            notes: notes.trim() || undefined,
          }),
        }
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (body?.data || body?.voucher) {
          setVoucher(body.data || body.voucher);
        }
        throw new Error(
          body?.error?.message || 'Could not record delivery confirmation.'
        );
      }
      setVoucher(body.data || body.voucher);
      setJustConfirmed(true);
    } catch (err: any) {
      setSubmitError(err?.message || 'Failed to confirm delivery.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-4 py-6 sm:py-10 flex flex-col items-center justify-center">
      <div className="w-full max-w-md space-y-4">
        {/* Compact Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white font-bold text-sm flex items-center justify-center">
              IT
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                Branch Equipment Sign-Off
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                تأكيد استلام عهدة أجهزة الفروع
              </p>
            </div>
          </div>

          {onExitToConsole && (
            <button
              type="button"
              onClick={onExitToConsole}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Console</span>
            </button>
          )}
        </div>

        {/* Main Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          {isLoading ? (
            <div className="p-8 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-indigo-600 mx-auto" />
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Verifying Gate Pass QR token...
              </p>
            </div>
          ) : loadError || !voucher ? (
            <div className="p-6 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Invalid or Expired Delivery Pass
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {loadError || 'This QR delivery link could not be verified.'}
              </p>
              <button
                type="button"
                onClick={loadVoucher}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : (
            <div className="p-5 space-y-4">
              {/* Voucher Number + Status */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                    Gate Pass Voucher
                  </span>
                  <span className="font-mono tabular-nums font-bold text-base text-indigo-600 dark:text-indigo-400">
                    {voucher.voucher_number}
                  </span>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap ${
                    voucher.status === 'delivered'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : voucher.status === 'returned'
                      ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                  }`}
                >
                  {voucher.status === 'delivered'
                    ? 'Delivered'
                    : voucher.status === 'returned'
                    ? 'Returned'
                    : 'Awaiting Receipt'}
                </span>
              </div>

              {/* Equipment & Destination Summary */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-2.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <Package className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {voucher.equipment_name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      {voucher.equipment_code} • SN: {voucher.equipment_serial}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="font-medium">
                    {voucher.destination_branch_name} ({voucher.destination_branch_city})
                  </span>
                </div>

                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                  <Truck className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>{voucher.courier_or_driver}</span>
                </div>
              </div>

              {/* Conditional Sign-Off or Receipt Confirmation */}
              {voucher.status === 'delivered' ? (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      {justConfirmed
                        ? 'Delivery Confirmed & Logged!'
                        : 'Already Signed & Delivered'}
                    </span>
                  </div>
                  <p className="text-xs text-emerald-900 dark:text-emerald-200">
                    Received by: <strong>{voucher.received_by}</strong>
                  </p>
                  {voucher.received_at && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      Timestamp: {voucher.received_at}
                    </p>
                  )}
                </div>
              ) : voucher.status === 'returned' ? (
                <div className="p-4 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-xs text-purple-800 dark:text-purple-200">
                  This dispatch voucher was cancelled and the hardware was returned to the Central Warehouse.
                </div>
              ) : (
                <form onSubmit={handleConfirmSubmit} className="space-y-3.5">
                  {submitError && (
                    <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
                      {submitError}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="qr-receiver-name"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1"
                    >
                      Receiver Full Name (اسم المستلم بالفرع) *
                    </label>
                    <input
                      id="qr-receiver-name"
                      type="text"
                      required
                      autoFocus
                      value={receivedBy}
                      onChange={(e) => setReceivedBy(e.target.value)}
                      placeholder="e.g. Fahad Al-Zahrani"
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="qr-receiver-notes"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Handover Notes (Optional)
                    </label>
                    <input
                      id="qr-receiver-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Box seal intact, installed at Cashier 1..."
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>
                      {isSubmitting
                        ? 'Recording Receipt...'
                        : 'Confirm Delivery Receipt (تأكيد الاستلام)'}
                    </span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>Single-use cryptographic QR custody verification</span>
        </div>
      </div>
    </div>
  );
};
