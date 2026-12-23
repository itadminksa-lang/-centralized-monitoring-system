/**
 * ConfirmDeliveryModal Component
 *
 * Captures the actual branch representative's name and delivery date/time
 * before marking a dispatch voucher as delivered.
 */

import React, { useState, useEffect } from 'react';
import { X, CheckCircle2, UserCheck, Building2, CalendarClock } from 'lucide-react';
import { DispatchVoucher } from '../../types/warehouse.js';
import { validateReceiverName } from '../../../shared/validation.js';

interface ConfirmDeliveryModalProps {
  voucher: DispatchVoucher | null;
  onClose: () => void;
  onConfirmDelivered: (
    voucherId: string,
    receivedBy: string,
    receivedAt: string
  ) => Promise<void> | void;
}

function getCurrentLocalDateTimeInput(): string {
  const now = new Date();
  const tzOffsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - tzOffsetMs).toISOString().slice(0, 16);
}

function formatDateTimeInputForDisplay(value: string): string {
  if (!value) {
    const now = new Date();
    return `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const datePart = value.split('T')[0] || parsed.toISOString().split('T')[0];
  const timePart = parsed.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} ${timePart}`;
}

export const ConfirmDeliveryModal: React.FC<ConfirmDeliveryModalProps> = ({
  voucher,
  onClose,
  onConfirmDelivered,
}) => {
  const [receivedBy, setReceivedBy] = useState<string>('');
  const [deliveryDateTime, setDeliveryDateTime] = useState<string>(getCurrentLocalDateTimeInput());
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!voucher) return;
    setReceivedBy('');
    setDeliveryDateTime(getCurrentLocalDateTimeInput());
    setError(null);
  }, [voucher]);

  if (!voucher) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateReceiverName(receivedBy);
    if (!check.valid) {
      setError(check.error || 'Please enter the actual name of the person who received the equipment at the branch.');
      return;
    }
    const cleanReceiver = check.value;

    setIsSubmitting(true);
    setError(null);
    try {
      const formattedTimestamp = formatDateTimeInputForDisplay(deliveryDateTime);
      await onConfirmDelivered(voucher.id, cleanReceiver, formattedTimestamp);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to confirm delivery.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-emerald-200 dark:border-emerald-900/60 overflow-hidden">
        <div className="px-6 py-4 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-100 dark:border-emerald-900/40 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Confirm Branch Receipt / تأكيد الاستلام بالفرع
              </h3>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                Enter actual recipient name & handover timestamp
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                {voucher.voucher_number}
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                {voucher.equipment_code}
              </span>
            </div>
            <div className="font-bold text-slate-900 dark:text-white text-sm">
              {voucher.equipment_name}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-indigo-500" />
              <span>
                {voucher.destination_branch_name} ({voucher.destination_branch_city})
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Received By (اسم المستلم الفعلي بالفرع) *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={receivedBy}
              onChange={(e) => setReceivedBy(e.target.value)}
              placeholder="e.g. Fahad Al-Zahrani (Branch Manager / Cashier Lead)"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
              <span>Delivery Date & Time (تاريخ ووقت الاستلام)</span>
            </label>
            <input
              type="datetime-local"
              value={deliveryDateTime}
              onChange={(e) => setDeliveryDateTime(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Saving...' : 'Confirm Delivered (تأكيد الاستلام)'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
