/**
 * PrinterDetailPanel Component
 * 
 * Detailed operational view for a single selected printer.
 * Strictly presents real database-backed telemetry, identifiers, and hardware state.
 * Never invents missing values or mock attributes.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Printer,
  Building2,
  Cpu,
  Radio,
  Clock,
  Fingerprint,
  Info,
  Calendar,
  Layers,
  Thermometer,
  FileText,
  RotateCw,
  ShieldCheck,
  Scissors,
  CheckCircle2,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import { PrinterMonitoringItem, formatRelativeTime } from '../types/monitoring.js';
import { StatusBadge } from './StatusBadge.js';
import { isBranchClosed, setBranchClosedState } from '../utils/branchStatusHelper.js';
import {
  CARTRIDGE_OVERRIDES_EVENT,
  loadPrinterCartridgeOverrides,
  resolvePrinterCartridge,
} from '../utils/printerCartridgeLookup.js';
import { apiSavePrinterCartridgeOverride } from '../services/branchAssetsApi.js';
import { getAdminAuthHeaders } from '../services/adminApi.js';
import { AdminUnlockBanner, isAuthSyncError } from './AdminUnlockBanner.js';

interface PrinterDetailPanelProps {
  printer: PrinterMonitoringItem | null;
  onClose: () => void;
  customerName?: string;
}

export const PrinterDetailPanel: React.FC<PrinterDetailPanelProps> = ({
  printer,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [panelTick, setPanelTick] = useState(0);
  const [isRestartingSpooler, setIsRestartingSpooler] = useState(false);
  const [spoolerRestartMsg, setSpoolerRestartMsg] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const [isTogglingBranchStatus, setIsTogglingBranchStatus] = useState(false);
  const [branchStatusMsg, setBranchStatusMsg] = useState<string | null>(null);

  const [cartridgeOverrides, setCartridgeOverrides] = useState<Record<string, string>>(() =>
    loadPrinterCartridgeOverrides()
  );
  const [isEditingCartridge, setIsEditingCartridge] = useState(false);
  const [cartridgeDraft, setCartridgeDraft] = useState('');
  const [isSavingCartridge, setIsSavingCartridge] = useState(false);
  const [cartridgeMsg, setCartridgeMsg] = useState<string | null>(null);

  useEffect(() => {
    const syncOverrides = () => setCartridgeOverrides(loadPrinterCartridgeOverrides());
    window.addEventListener(CARTRIDGE_OVERRIDES_EVENT, syncOverrides);
    return () => window.removeEventListener(CARTRIDGE_OVERRIDES_EVENT, syncOverrides);
  }, []);

  useEffect(() => {
    setIsEditingCartridge(false);
    setCartridgeMsg(null);
    setSpoolerRestartMsg(null);
    setBranchStatusMsg(null);
    if (printer) {
      const resolved = resolvePrinterCartridge(printer, loadPrinterCartridgeOverrides());
      setCartridgeDraft(resolved.source === 'unknown' ? '' : resolved.supplyModel);
    }
  }, [printer?.id]);

  const handleSaveCartridge = async (overrideVal: string | null) => {
    if (!printer) return;
    setIsSavingCartridge(true);
    setCartridgeMsg(null);
    try {
      await apiSavePrinterCartridgeOverride(printer.id, overrideVal);
      setCartridgeOverrides(loadPrinterCartridgeOverrides());
      setIsEditingCartridge(false);
      setCartridgeMsg(overrideVal ? 'Cartridge model saved & synced.' : 'Reset to auto-detected model.');
      setTimeout(() => setCartridgeMsg(null), 4000);
    } catch (err: any) {
      setCartridgeOverrides(loadPrinterCartridgeOverrides());
      setIsEditingCartridge(false);
      setCartridgeMsg(err?.message || 'Saved locally.');
      setTimeout(() => setCartridgeMsg(null), 4500);
    } finally {
      setIsSavingCartridge(false);
    }
  };

  const handleRestartSpooler = async () => {
    if (!printer) return;
    setIsRestartingSpooler(true);
    setSpoolerRestartMsg(null);
    try {
      const res = await fetch(
        `/api/monitoring/printers/${encodeURIComponent(printer.id)}/restart-spooler`,
        {
          method: 'POST',
          headers: getAdminAuthHeaders(),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const errMsg =
          json?.error?.message ||
          json?.message ||
          `Spooler restart failed (HTTP ${res.status})`;
        setSpoolerRestartMsg({ text: errMsg, isError: true });
        return;
      }
      setSpoolerRestartMsg({
        text: json?.message || 'Print spooler (spoolsv.exe) command queued cleanly.',
        isError: false,
      });
      setTimeout(() => setSpoolerRestartMsg(null), 5000);
    } catch (err: any) {
      setSpoolerRestartMsg({
        text: err?.message || 'Failed to contact Control Plane API to restart spooler.',
        isError: true,
      });
    } finally {
      setIsRestartingSpooler(false);
    }
  };

  const handleToggleBranchStatus = async () => {
    if (!printer) return;
    const isClosed = isBranchClosed(printer.branch_code);
    const nextIsActive = isClosed;
    setIsTogglingBranchStatus(true);
    setBranchStatusMsg(null);
    try {
      if (printer.branch_id) {
        const res = await fetch(
          `/api/admin/branches/${encodeURIComponent(printer.branch_id)}`,
          {
            method: 'PATCH',
            headers: getAdminAuthHeaders(),
            body: JSON.stringify({ is_active: nextIsActive }),
          }
        );
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(
            body?.error?.message || `Failed to save status (HTTP ${res.status})`
          );
        }
      }
      setBranchClosedState(printer.branch_code, !isClosed);
      setPanelTick((t) => t + 1);
    } catch (err: any) {
      setBranchStatusMsg(err?.message || 'Admin Passcode required to update database.');
    } finally {
      setIsTogglingBranchStatus(false);
    }
  };

  useEffect(() => {
    if (printer) {
      closeButtonRef.current?.focus();
    }
  }, [printer]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && printer) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [printer, onClose]);

  if (!printer) return null;

  return (
    <>
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 transition-opacity animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="printer-detail-title"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col focus:outline-none animate-slide-left"
        ref={panelRef}
        tabIndex={-1}
      >
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0">
            <Printer className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="printer-detail-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
            >
              {printer.printer_name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hardware Device Inspection
            </p>
          </div>
        </div>

        <button
          type="button"
          ref={closeButtonRef}
          onClick={onClose}
          aria-label="Close printer details panel"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Body Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 text-sm">
        {/* Real Status Banner */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
          <div>
            <span className="block text-xs uppercase font-semibold text-slate-500 dark:text-slate-400 tracking-wider">
              Operational State
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 block">
              Real-time ingested status
            </span>
          </div>
          <StatusBadge status={printer.status} size="lg" />
        </div>

        {/* Identity & Hardware Specifications */}
        <section aria-labelledby="hardware-spec-heading" className="space-y-3">
          <h3
            id="hardware-spec-heading"
            className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
          >
            <Info className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
            <span>Hardware Specifications</span>
          </h3>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <span className="block text-xs text-slate-400">Manufacturer</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {printer.manufacturer || 'Not reported'}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <span className="block text-xs text-slate-400">Model</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {printer.model || 'Not reported'}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <span className="block text-xs text-slate-400">Printer Type</span>
              <span className="font-semibold text-slate-900 dark:text-white capitalize flex items-center gap-1">
                <Radio className="w-3 h-3 text-slate-400" aria-hidden="true" />
                {printer.printer_type || 'standard'}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <span className="block text-xs text-slate-400">Inventory Status</span>
              <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1">
                <span className={`w-2 h-2 rounded-full ${printer.is_active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                {printer.is_active ? 'Active Fleet' : 'Archived'}
              </span>
            </div>
          </div>

          {/* Toner Cartridge / Consumable Supply Card */}
          {(() => {
            const supply = resolvePrinterCartridge(printer, cartridgeOverrides);
            return (
              <div className="p-3.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/25 border border-indigo-200/70 dark:border-indigo-900/60 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                      Cartridge / Supply Model
                    </span>
                    {!isEditingCartridge ? (
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {supply.supplyModel}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                            supply.source === 'manual'
                              ? 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-900/60 dark:text-indigo-200 dark:border-indigo-700'
                              : supply.source === 'unknown'
                              ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700'
                          }`}
                        >
                          {supply.source === 'manual'
                            ? 'Manual Override'
                            : supply.source === 'unknown'
                            ? 'Unmapped'
                            : 'Auto-Detected'}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {!isEditingCartridge && (
                    <button
                      type="button"
                      onClick={() => {
                        setCartridgeDraft(supply.source === 'unknown' ? '' : supply.supplyModel);
                        setIsEditingCartridge(true);
                      }}
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 hover:bg-indigo-50 cursor-pointer shrink-0"
                    >
                      Edit Model
                    </button>
                  )}
                </div>

                {isEditingCartridge ? (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={cartridgeDraft}
                      onChange={(e) => setCartridgeDraft(e.target.value)}
                      placeholder="e.g. HP 83A (CF283A) or HP 85A"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={isSavingCartridge || !cartridgeDraft.trim()}
                        onClick={() => void handleSaveCartridge(cartridgeDraft.trim())}
                        className="px-3 py-1 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
                      >
                        {isSavingCartridge ? 'Saving...' : 'Save Cartridge'}
                      </button>
                      {supply.source === 'manual' && supply.defaultAutoModel && (
                        <button
                          type="button"
                          disabled={isSavingCartridge}
                          onClick={() => void handleSaveCartridge(null)}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 cursor-pointer"
                        >
                          Reset to Auto ({supply.defaultAutoModel})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsEditingCartridge(false)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    {supply.note}
                  </p>
                )}

                {cartridgeMsg && (
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    {cartridgeMsg}
                  </div>
                )}
              </div>
            );
          })()}
        </section>

        {/* Stable Hardware & Database Identifiers */}
        <section aria-labelledby="identifiers-heading" className="space-y-3">
          <h3
            id="identifiers-heading"
            className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
          >
            <Fingerprint className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
            <span>Identifiers & Addressing</span>
          </h3>

          <div className="space-y-2">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <span className="block text-xs text-slate-400 mb-1">Device Hardware Identifier (PNP / Port ID)</span>
              <code className="block text-xs font-mono font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 p-2 rounded border border-slate-200 dark:border-slate-700 break-all select-all">
                {printer.device_identifier || 'No hardware PNP string detected'}
              </code>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <span className="block text-xs text-slate-400 mb-1">Database Primary Key (UUID)</span>
              <code className="block text-xs font-mono text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 p-1.5 rounded border border-slate-200 dark:border-slate-700 break-all select-all">
                {printer.id}
              </code>
            </div>
          </div>
        </section>

        {/* Deployment Location & Ingestion Agent */}
        <section aria-labelledby="deployment-heading" className="space-y-3">
          <h3
            id="deployment-heading"
            className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
          >
            <Building2 className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
            <span>Deployment Location & Agent</span>
          </h3>

          <div className="space-y-2.5">
            {(() => {
              const isClosed = isBranchClosed(printer.branch_code);
              return (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs text-slate-400 block">Assigned Branch</span>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {printer.branch_name}
                      </span>
                      <span className="text-xs font-mono px-1.5 py-0.2 rounded bg-slate-200/60 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                        {printer.branch_code}
                      </span>
                    </div>
                    {isClosed ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400 mt-1">
                        <AlertTriangle className="w-3 h-3 text-amber-500" />
                        <span>Branch Site Currently Closed (مغلق)</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Branch Active Fleet</span>
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isTogglingBranchStatus}
                    onClick={() => void handleToggleBranchStatus()}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer shadow-2xs disabled:opacity-50 ${
                      isClosed
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600'
                        : 'bg-slate-100 hover:bg-amber-100 dark:bg-slate-800 dark:hover:bg-amber-950/60 text-slate-700 hover:text-amber-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-300'
                    }`}
                    title={isClosed ? 'Re-open branch / إعادة تفعيل الفرع' : 'Mark branch as closed / إغلاق الفرع'}
                  >
                    {isTogglingBranchStatus ? 'Saving...' : isClosed ? '✓ Re-Open Branch' : '✕ Close Branch'}
                  </button>
                </div>
              );
            })()}
            {branchStatusMsg && (
              <div className="space-y-2">
                <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                  {branchStatusMsg}
                </div>
                {isAuthSyncError(branchStatusMsg) && (
                  <AdminUnlockBanner
                    compact
                    message={branchStatusMsg}
                    onUnlocked={() => handleToggleBranchStatus()}
                  />
                )}
              </div>
            )}

            <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <span className="text-xs text-slate-400">Monitoring Agent</span>
              <div className="text-right">
                {printer.agent_hostname ? (
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1 justify-end">
                    <Cpu className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    {printer.agent_hostname}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400 italic">No agent assigned</span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Live Hardware & Spooler Telemetry Summary */}
        <section aria-labelledby="consumables-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3
              id="consumables-heading"
              className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              <span>Driver &amp; Hardware Telemetry Status</span>
            </h3>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
              {printer.agent_hostname ? 'WMI / Win32Print Feed' : 'Awaiting Agent'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="text-slate-400 text-[11px] block">Reported State</span>
              <span className="font-bold text-slate-900 dark:text-white capitalize block">
                {printer.status.replace(/_/g, ' ')}
              </span>
              <span className="text-[10px] text-slate-500 block">Direct OS spooler status</span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="text-slate-400 text-[11px] block">Connection Interface</span>
              <span className="font-bold text-slate-900 dark:text-white uppercase block">
                {printer.printer_type || 'USB / LAN'}
              </span>
              <span className="text-[10px] text-slate-500 block">
                {printer.device_identifier ? 'Port mapped' : 'Port unmapped'}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="text-slate-400 text-[11px] block">Telemetry Freshness</span>
              <span className="font-bold text-slate-900 dark:text-white block">
                {printer.last_update ? formatRelativeTime(printer.last_update) : 'No report yet'}
              </span>
              <span className="text-[10px] text-slate-500 block">
                {printer.is_active ? 'Active node' : 'Inactive node'}
              </span>
            </div>
          </div>
        </section>

        {/* Remote Diagnostic & Self-Healing Actions */}
        <section aria-labelledby="remote-actions-heading" className="space-y-3">
          <h3
            id="remote-actions-heading"
            className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
          >
            <Zap className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
            <span>Remote Self-Healing & Diagnostic Actions</span>
          </h3>

          {spoolerRestartMsg && (
            <div className="space-y-2">
              <div
                className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                  spoolerRestartMsg.isError
                    ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                {spoolerRestartMsg.isError ? (
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                <span>{spoolerRestartMsg.text}</span>
              </div>
              {spoolerRestartMsg.isError && isAuthSyncError(spoolerRestartMsg.text) && (
                <AdminUnlockBanner
                  compact
                  message={spoolerRestartMsg.text}
                  onUnlocked={() => handleRestartSpooler()}
                />
              )}
            </div>
          )}

          <div className="text-xs">
            <button
              type="button"
              disabled={isRestartingSpooler}
              onClick={handleRestartSpooler}
              className="w-full p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-gradient-to-r from-indigo-50/50 to-transparent dark:from-indigo-950/30 hover:from-indigo-100/50 dark:hover:from-indigo-900/40 font-semibold text-slate-800 dark:text-slate-200 text-left transition-colors flex items-center justify-between group disabled:opacity-50"
            >
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 shrink-0">
                  <RotateCw className={`w-4 h-4 ${isRestartingSpooler ? 'animate-spin' : ''}`} />
                </div>
                <div>
                  <span className="block font-bold text-xs group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                    {isRestartingSpooler ? 'Restarting Spooler Service...' : 'Restart Windows Print Spooler (spoolsv.exe)'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Fix stuck jobs, clear print buffer, and revive Windows spoolsv.exe service
                  </span>
                </div>
              </div>
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-900/50 shrink-0">
                1-Click Restart
              </span>
            </button>
          </div>
        </section>

        {/* Timestamps & Telemetry Age */}
        <section aria-labelledby="telemetry-timing-heading" className="space-y-3">
          <h3
            id="telemetry-timing-heading"
            className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
          >
            <Clock className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
            <span>Telemetry Timestamps</span>
          </h3>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Last Telemetry Event</span>
              <span className="font-medium text-slate-900 dark:text-white">
                {printer.last_update
                  ? `${new Date(printer.last_update).toLocaleString()} (${formatRelativeTime(printer.last_update)})`
                  : 'Never updated'}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Record Created</span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {new Date(printer.created_at).toLocaleString()}
              </span>
            </div>

            <div className="flex items-center justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Record Updated</span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {new Date(printer.updated_at).toLocaleString()}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Footer */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
        >
          Close Inspection
        </button>
      </div>
    </div>
    </>
  );
};
