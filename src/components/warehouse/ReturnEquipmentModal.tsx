/**
 * ReturnEquipmentModal Component
 *
 * Allows IT/Warehouse staff to check faulty or extra hardware back into Central
 * Warehouse stock from a branch, updating condition, rack bin, and return notes.
 */

import React, { useState, useEffect } from 'react';
import { X, RotateCcw, Building2, PackageCheck } from 'lucide-react';
import { WarehouseItem, EquipmentCondition } from '../../types/warehouse.js';

interface ReturnEquipmentModalProps {
  item: WarehouseItem | null;
  onClose: () => void;
  onConfirmReturn: (
    itemId: string,
    payload: {
      condition: EquipmentCondition;
      location_bin: string;
      returned_by?: string;
      notes?: string;
    }
  ) => Promise<void> | void;
}

export const ReturnEquipmentModal: React.FC<ReturnEquipmentModalProps> = ({
  item,
  onClose,
  onConfirmReturn,
}) => {
  const [condition, setCondition] = useState<EquipmentCondition>('faulty');
  const [locationBin, setLocationBin] = useState<string>('Rack D - Return Inspection Bay');
  const [returnedBy, setReturnedBy] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!item) return;
    setCondition(item.condition || 'working');
    setLocationBin(item.location_bin || 'Rack D - Return Inspection Bay');
    setReturnedBy('');
    setNotes('');
    setError(null);
  }, [item]);

  if (!item) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationBin.trim()) {
      setError('Please enter the Central Warehouse rack or bin location.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await onConfirmReturn(item.id, {
        condition,
        location_bin: locationBin.trim(),
        returned_by: returnedBy.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to return equipment to warehouse.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-100 dark:border-amber-900/40 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Return to Warehouse / إرجاع عهدة للمستودع
              </h3>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                Check hardware back into Central Stock from branch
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
            <div className="font-bold text-slate-900 dark:text-white text-sm">{item.name}</div>
            <div className="font-mono text-xs text-slate-500 flex items-center gap-2">
              <span className="font-bold text-slate-700 dark:text-slate-300">{item.item_code}</span>
              <span>•</span>
              <span>SN: {item.serial_number}</span>
            </div>
            <div className="text-xs text-indigo-600 dark:text-indigo-400 flex items-center gap-1 pt-0.5 font-medium">
              <Building2 className="w-3.5 h-3.5" />
              <span>Returning from: {item.current_branch_name || 'Active Dispatch / Branch'}</span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Returned Condition / حالة الجهاز عند الاسترجاع *
            </label>
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as EquipmentCondition)}
              className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="working">🟢 Working / Spare Ready (شغال وجاهز)</option>
              <option value="faulty">🟡 Faulty / Needs Repair (يحتاج صيانة / خراب)</option>
              <option value="scrap">🔴 Scrap / Beyond Repair (تالف خردة)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Receiving Bin / Rack Location (موقع التخزين) *
            </label>
            <input
              type="text"
              required
              value={locationBin}
              onChange={(e) => setLocationBin(e.target.value)}
              placeholder="e.g. Rack D - Maintenance Bin 01"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Returned By (اسم المرسل / السائق)
            </label>
            <input
              type="text"
              value={returnedBy}
              onChange={(e) => setReturnedBy(e.target.value)}
              placeholder="e.g. Branch Supervisor / Driver Name"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Return Reason / Fault Notes (سبب الإرجاع)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Paper cutter jammed at POS 2, swapped with replacement unit"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <PackageCheck className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Checking In...' : 'Check In to Warehouse'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
