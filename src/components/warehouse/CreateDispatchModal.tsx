/**
 * CreateDispatchModal Component
 * 
 * Captures all required dispatch details per CEO requirement:
 * Destination Branch Name, Requested By, Dispatched By, Time & Date, Courier/Driver, and Hardware Item.
 */

import React, { useState } from 'react';
import {
  X,
  Send,
  Building2,
  User,
  Clock,
  Calendar,
  Truck,
  AlertTriangle,
  Package,
  ShieldCheck,
} from 'lucide-react';
import { WarehouseItem, DispatchVoucher, DispatchUrgency } from '../../types/warehouse.js';

interface BranchOption {
  id: string;
  name: string;
  branch_code: string;
  city?: string | null;
}

interface CreateDispatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableItems: WarehouseItem[];
  preselectedItem?: WarehouseItem | null;
  branches: BranchOption[];
  onCreateDispatch: (dispatch: Omit<DispatchVoucher, 'id' | 'voucher_number'>) => void;
}

export const CreateDispatchModal: React.FC<CreateDispatchModalProps> = ({
  isOpen,
  onClose,
  availableItems,
  preselectedItem,
  branches,
  onCreateDispatch,
}) => {
  const [selectedItemId, setSelectedItemId] = useState<string>(
    preselectedItem?.id || availableItems[0]?.id || ''
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    branches[0]?.id || ''
  );
  const [requestedBy, setRequestedBy] = useState<string>('');
  const [dispatchedBy, setDispatchedBy] = useState<string>('IT Central Warehouse Custodian');
  
  // Format current date and time
  const now = new Date();
  const defaultDateStr = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const [dispatchedAt, setDispatchedAt] = useState<string>(defaultDateStr);

  const [courierOrDriver, setCourierOrDriver] = useState<string>('Company Delivery Van (Driver: Saleh - 0501234567)');
  const [urgency, setUrgency] = useState<DispatchUrgency>('urgent');
  const [reason, setReason] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const selectedItem = availableItems.find((i) => i.id === selectedItemId) || preselectedItem;
  const selectedBranch = branches.find((b) => b.id === selectedBranchId) || branches[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedItem) {
      setError('Please select an equipment to dispatch.');
      return;
    }

    if (!selectedBranch) {
      setError('Please select a destination branch.');
      return;
    }

    if (!requestedBy.trim()) {
      setError('Please enter the name of the person who requested this item (Requested By).');
      return;
    }

    if (!dispatchedBy.trim()) {
      setError('Please enter the name of the dispatcher (Dispatched By).');
      return;
    }

    onCreateDispatch({
      destination_branch_id: selectedBranch.id,
      destination_branch_name: `${selectedBranch.name} (${selectedBranch.branch_code})`,
      destination_branch_city: selectedBranch.city || 'Saudi Arabia',
      equipment_id: selectedItem.id,
      equipment_code: selectedItem.item_code,
      equipment_name: selectedItem.name,
      equipment_category: selectedItem.category,
      equipment_brand: selectedItem.brand,
      equipment_serial: selectedItem.serial_number,
      requested_by: requestedBy.trim(),
      dispatched_by: dispatchedBy.trim(),
      dispatched_at: dispatchedAt.trim(),
      received_by: null,
      received_at: null,
      courier_or_driver: courierOrDriver.trim(),
      urgency,
      status: 'in_transit',
      reason_or_ticket: reason.trim() || 'Branch hardware replenishment / replacement',
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-6">
        
        {/* Header */}
        <div className="px-6 py-4 bg-indigo-50 dark:bg-indigo-950/50 border-b border-indigo-100 dark:border-indigo-900/50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                New Branch Dispatch Voucher / طلب صرف عهدة لفرع
              </h2>
              <p className="text-xs text-indigo-700 dark:text-indigo-300">
                Authorized Central Warehouse to Branch Hardware Transfer
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Row 1: Select Equipment */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              1. Select Equipment to Dispatch (اختيار الجهاز من المستودع) *
            </label>
            <select
              value={selectedItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {availableItems.map((item) => (
                <option key={item.id} value={item.id}>
                  [{item.item_code}] {item.name} — S/N: {item.serial_number} ({item.condition.toUpperCase()})
                </option>
              ))}
            </select>

            {selectedItem?.condition === 'faulty' && (
              <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Notice: This item is tagged as 'Faulty / Under Repair' in warehouse.</span>
              </p>
            )}
          </div>

          {/* Row 2: Destination Branch */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              2. Destination Branch (الفرع المستلم) *
            </label>
            <div className="relative">
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.branch_code}) — {b.city || 'KSA'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 3: Requested By & Dispatched By (CEO Audit Trail) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                3. Requested By (اسم طالب الجهاز بالفرع) *
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  placeholder="e.g. Tariq (Branch Ops Manager)"
                  value={requestedBy}
                  onChange={(e) => setRequestedBy(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Branch Manager, Cashier, or On-site Engineer name
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                4. Dispatched By (اسم مسؤول الصرف بالمستودع) *
              </label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  placeholder="e.g. Khalid (Warehouse IT Admin)"
                  value={dispatchedBy}
                  onChange={(e) => setDispatchedBy(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Officer handing over equipment at Central Warehouse
              </p>
            </div>
          </div>

          {/* Row 4: Dispatch Date/Time & Courier */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                5. Date & Time (تاريخ ووقت الإرسال) *
              </label>
              <div className="relative">
                <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  value={dispatchedAt}
                  onChange={(e) => setDispatchedAt(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                6. Logistics / Driver / Courier (الناقل)
              </label>
              <div className="relative">
                <Truck className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="e.g. Driver Abu Salem - Van #441 / SMSA"
                  value={courierOrDriver}
                  onChange={(e) => setCourierOrDriver(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Row 5: Urgency & Reason */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                7. Urgency Level (درجة الأهمية)
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as DispatchUrgency)}
                className="w-full px-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="routine">Routine Stock / Expansion (عادي)</option>
                <option value="urgent">Urgent Hardware Replacement (عاجل)</option>
                <option value="critical_pos_down">🚨 Critical — POS / Counter Down (طارئ جداً)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                8. Reason / Ticket Note (سبب الصرف)
              </label>
              <input
                type="text"
                placeholder="e.g. Counter 2 Bixolon printer breakdown"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-4 flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors"
            >
              Cancel
            </button>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white shadow-md transition-all cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Issue Dispatch & Print Gate Pass</span>
            </button>
          </div>

        </form>

      </div>
    </div>
  );
};
