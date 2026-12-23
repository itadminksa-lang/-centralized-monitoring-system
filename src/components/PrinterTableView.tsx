/**
 * PrinterTableView Component
 *
 * Clean, high-density, accessible view of monitored printers.
 * Supports two display modes:
 * - 'grouped' (default): Groups each branch's printers into one unified collapsible branch panel (e.g. PHA-70).
 * - 'flat': Classic flat hardware table across all branches.
 */

import React, { useMemo, useState } from 'react';
import {
  Printer,
  ChevronRight,
  ChevronDown,
  Building2,
  Cpu,
  Radio,
  RotateCw,
  Power,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import {
  PrinterMonitoringItem,
  BranchMonitoringItem,
  formatRelativeTime,
  groupPrintersByBranch,
} from '../types/monitoring.js';
import { StatusBadge } from './StatusBadge.js';
import { getCityMetadata } from '../utils/cityUtils.js';
import { isBranchClosed } from '../utils/branchStatusHelper.js';
import {
  CARTRIDGE_OVERRIDES_EVENT,
  loadPrinterCartridgeOverrides,
  resolvePrinterCartridge,
} from '../utils/printerCartridgeLookup.js';

interface PrinterTableViewProps {
  printers: PrinterMonitoringItem[];
  selectedPrinterId: string | null;
  onSelectPrinter: (printer: PrinterMonitoringItem) => void;
  branches?: BranchMonitoringItem[];
  onRestartSpooler?: (printer: PrinterMonitoringItem) => void;
  onToggleStatus?: (printer: PrinterMonitoringItem) => void;
  viewMode?: 'grouped' | 'flat';
  onOpenBranchPanel?: (branch: BranchMonitoringItem) => void;
}

export const PrinterTableView: React.FC<PrinterTableViewProps> = ({
  printers,
  selectedPrinterId,
  onSelectPrinter,
  branches = [],
  onRestartSpooler,
  onToggleStatus,
  viewMode = 'grouped',
  onOpenBranchPanel,
}) => {
  const [collapsedBranchIds, setCollapsedBranchIds] = useState<Record<string, boolean>>({});
  const [cartridgeOverrides, setCartridgeOverrides] = useState<Record<string, string>>(() =>
    loadPrinterCartridgeOverrides()
  );

  React.useEffect(() => {
    const syncOverrides = () => setCartridgeOverrides(loadPrinterCartridgeOverrides());
    window.addEventListener(CARTRIDGE_OVERRIDES_EVENT, syncOverrides);
    window.addEventListener('storage', syncOverrides);
    return () => {
      window.removeEventListener(CARTRIDGE_OVERRIDES_EVENT, syncOverrides);
      window.removeEventListener('storage', syncOverrides);
    };
  }, []);

  // Map branch_id to branch record for fast lookup
  const branchMap = useMemo(() => {
    const map = new Map<string, BranchMonitoringItem>();
    branches.forEach((b) => map.set(b.id, b));
    return map;
  }, [branches]);

  const branchGroups = useMemo(
    () => groupPrintersByBranch(printers, branches),
    [printers, branches]
  );

  const toggleBranchCollapse = (branchKey: string) => {
    setCollapsedBranchIds((prev) => ({
      ...prev,
      [branchKey]: !prev[branchKey],
    }));
  };

  const renderPrinterRow = (printer: PrinterMonitoringItem, showBranchColumn: boolean) => {
    const isSelected = selectedPrinterId === printer.id;
    const branch = branchMap.get(printer.branch_id);
    const cityMeta = getCityMetadata(branch?.city);
    const isClosed = isBranchClosed(printer.branch_code || branch?.branch_code, branch?.is_active);

    return (
      <tr
        key={printer.id}
        onClick={() => onSelectPrinter(printer)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectPrinter(printer);
          }
        }}
        tabIndex={0}
        role="button"
        aria-pressed={isSelected}
        aria-label={`Select printer ${printer.printer_name}, status ${printer.status}`}
        className={`group cursor-pointer transition-colors focus:outline-none focus:bg-indigo-50/50 dark:focus:bg-indigo-950/30 ${
          isSelected
            ? 'bg-indigo-50/70 dark:bg-indigo-950/40 font-medium'
            : isClosed
            ? 'bg-amber-50/15 dark:bg-amber-950/10 hover:bg-amber-50/30 dark:hover:bg-amber-950/20'
            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/50'
        }`}
      >
        {/* Printer Name & Type */}
        <td className="px-4 py-3 whitespace-nowrap">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-lg shrink-0 ${
                isSelected
                  ? 'bg-indigo-600 text-white'
                  : isClosed
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400'
              }`}
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="block font-semibold text-slate-900 dark:text-white truncate max-w-[220px]">
                {printer.printer_name}
              </span>
              {printer.device_identifier && (
                <span
                  className="block text-[11px] font-mono text-slate-400 truncate max-w-[200px]"
                  title={printer.device_identifier}
                >
                  {printer.device_identifier}
                </span>
              )}
            </div>
          </div>
        </td>

        {/* Make, Model & Supply / Cartridge */}
        <td className="px-4 py-3 whitespace-nowrap">
          <div className="space-y-1">
            <div className="text-slate-900 dark:text-slate-200 text-xs sm:text-sm">
              <span className="font-semibold">{printer.manufacturer || '—'}</span>
              {printer.model && (
                <span className="text-slate-500 dark:text-slate-400 ml-1.5">{printer.model}</span>
              )}
            </div>
            {(() => {
              const supply = resolvePrinterCartridge(printer, cartridgeOverrides);
              if (supply.source === 'unknown') return null;
              return (
                <div className="flex items-center gap-1">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                      supply.source === 'manual'
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
                        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    }`}
                    title={supply.note}
                  >
                    <span>Cartridge/Supply: {supply.supplyModel}</span>
                  </span>
                </div>
              );
            })()}
          </div>
        </td>

        {/* Branch Location & Saudi City Badge (shown only in flat view) */}
        {showBranchColumn && (
          <td className="px-4 py-3 whitespace-nowrap">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="text-slate-900 dark:text-white text-xs sm:text-sm font-medium">
                  {printer.branch_name}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {printer.branch_code}
                </span>
              </div>
              {branch?.city && (
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    <span>{cityMeta.emoji}</span>
                    <span>{cityMeta.nameEn}</span>
                    {cityMeta.nameAr && cityMeta.nameAr !== cityMeta.nameEn && (
                      <span className="text-slate-400 font-normal">({cityMeta.nameAr})</span>
                    )}
                  </span>
                  {isClosed && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                      <AlertTriangle className="w-3 h-3 text-amber-500" />
                      <span>Closed Site (مغلق)</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </td>
        )}

        {/* Agent Hostname */}
        <td className="px-4 py-3 whitespace-nowrap">
          {printer.agent_hostname ? (
            <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-700 dark:text-slate-300">
              <Cpu className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>{printer.agent_hostname}</span>
            </span>
          ) : (
            <span className="text-xs text-slate-400 italic">Unassigned</span>
          )}
        </td>

        {/* Interface / Connection Type */}
        <td className="px-4 py-3 whitespace-nowrap">
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 capitalize border border-slate-200 dark:border-slate-700">
            <Radio className="w-3 h-3 text-slate-400" aria-hidden="true" />
            <span>{printer.printer_type || 'standard'}</span>
          </span>
        </td>

        {/* Current Status Badge */}
        <td className="px-4 py-3 whitespace-nowrap">
          {isClosed ? (
            <div className="flex flex-col gap-0.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-md">
                <AlertTriangle className="w-3 h-3 text-amber-500" />
                <span>Branch Closed</span>
              </span>
              <span className="text-[10px] text-slate-400">Site Operations Paused</span>
            </div>
          ) : (
            <StatusBadge status={printer.status} size="sm" />
          )}
        </td>

        {/* Last Telemetry */}
        <td className="px-4 py-3 whitespace-nowrap text-right text-xs text-slate-500 dark:text-slate-400">
          <span title={printer.last_update || undefined}>
            {formatRelativeTime(printer.last_update)}
          </span>
        </td>

        {/* Remote Tool: Restart Spooler & Quick Toggle */}
        <td
          className="px-4 py-3 whitespace-nowrap text-center"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => onToggleStatus?.(printer)}
              title={
                printer.status === 'connected'
                  ? 'Test Disconnecting this printer (Sirens will sound)'
                  : 'Test Reconnecting this printer'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-lg border transition-all active:scale-95 shadow-2xs cursor-pointer ${
                printer.status === 'connected'
                  ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-200'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-200'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{printer.status === 'connected' ? 'Test Disconnect 🔴' : 'Test Connect 🟢'}</span>
            </button>

            <button
              type="button"
              onClick={() => onRestartSpooler?.(printer)}
              title={`Restart Windows Print Spooler (spoolsv.exe) on ${printer.agent_hostname || 'host'}`}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
            >
              <RotateCw className="w-3 h-3 text-slate-500" />
              <span>Restart</span>
            </button>
          </div>
        </td>

        {/* Action Chevron */}
        <td className="px-3 py-3 whitespace-nowrap text-center">
          <div className="inline-flex items-center justify-center p-1 rounded-lg text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 group-hover:bg-indigo-50 dark:group-hover:bg-indigo-950/60 transition-colors">
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </div>
        </td>
      </tr>
    );
  };

  if (viewMode === 'flat') {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-700 dark:text-slate-300">
            <caption className="sr-only">Monitored printers inventory and real-time operational states</caption>
            <thead className="text-xs uppercase bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th scope="col" className="px-4 py-3.5">Printer / Device</th>
                <th scope="col" className="px-4 py-3.5">Make &amp; Model</th>
                <th scope="col" className="px-4 py-3.5">Branch Location &amp; City</th>
                <th scope="col" className="px-4 py-3.5">Agent Host</th>
                <th scope="col" className="px-4 py-3.5">Interface Type</th>
                <th scope="col" className="px-4 py-3.5">Current Status</th>
                <th scope="col" className="px-4 py-3.5 text-right">Last Telemetry</th>
                <th scope="col" className="px-4 py-3.5 text-center">Remote Tool</th>
                <th scope="col" className="px-3 py-3.5 text-center">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-normal">
              {printers.map((printer) => renderPrinterRow(printer, true))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // GROUPED BY BRANCH PANEL VIEW (Default)
  const allCollapsed =
    branchGroups.length > 0 &&
    branchGroups.every((g) => Boolean(collapsedBranchIds[g.branchId || g.branchCode]));

  const toggleAllBranches = () => {
    if (allCollapsed) {
      setCollapsedBranchIds({});
    } else {
      const next: Record<string, boolean> = {};
      branchGroups.forEach((g) => {
        next[g.branchId || g.branchCode] = true;
      });
      setCollapsedBranchIds(next);
    }
  };

  return (
    <div className="space-y-3">
      {branchGroups.length > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
          <span>
            Showing <strong className="text-slate-700 dark:text-slate-200">{branchGroups.length}</strong> branch panel{branchGroups.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={toggleAllBranches}
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            {allCollapsed ? 'Expand All Panels' : 'Collapse All Panels'}
          </button>
        </div>
      )}

      {branchGroups.map((group) => {
        const branchKey = group.branchId || group.branchCode;
        const isCollapsed = Boolean(collapsedBranchIds[branchKey]);
        const cityMeta = getCityMetadata(group.branch?.city);
        const isClosed = isBranchClosed(group.branchCode, group.branch?.is_active);
        const hasIssues = group.offlineCount > 0 || group.warningCount > 0;

        return (
          <section
            key={branchKey}
            className={`bg-white dark:bg-slate-900 rounded-xl border shadow-sm overflow-hidden transition-colors ${
              isClosed
                ? 'border-amber-300/80 dark:border-amber-800/70'
                : hasIssues
                ? 'border-rose-200 dark:border-rose-900/60'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            {/* Unified Branch Panel Header */}
            <div className="px-4 py-3 bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => toggleBranchCollapse(branchKey)}
                aria-expanded={!isCollapsed}
                className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer group"
              >
                <span className="p-1 rounded-md text-slate-400 group-hover:text-slate-700 dark:group-hover:text-white group-hover:bg-slate-200/70 dark:group-hover:bg-slate-700 transition-colors shrink-0">
                  {isCollapsed ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>

                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>

                <div className="min-w-0 flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {group.branchName}
                  </span>
                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 shadow-2xs">
                    {group.branchCode}
                  </span>
                  {group.branch?.city && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      <span>{cityMeta.emoji}</span>
                      <span>{cityMeta.nameEn}</span>
                      {cityMeta.nameAr && cityMeta.nameAr !== cityMeta.nameEn && (
                        <span className="text-slate-400 font-normal">({cityMeta.nameAr})</span>
                      )}
                    </span>
                  )}
                  {isClosed && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                      <AlertTriangle className="w-3 h-3 text-amber-500" />
                      <span>Closed Site (مغلق)</span>
                    </span>
                  )}
                </div>
              </button>

              {/* Branch Counts & Quick 360° Button */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded-lg tabular-nums">
                  {group.printers.length} Printer{group.printers.length === 1 ? '' : 's'}
                </span>

                {group.onlineCount > 0 && (
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-lg tabular-nums">
                    {group.onlineCount} Online
                  </span>
                )}

                {group.warningCount > 0 && (
                  <span className="text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-lg tabular-nums">
                    {group.warningCount} Warning
                  </span>
                )}

                {group.offlineCount > 0 && (
                  <span className="text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-2.5 py-1 rounded-lg tabular-nums">
                    {group.offlineCount} Offline
                  </span>
                )}

                {group.branch && onOpenBranchPanel && (
                  <button
                    type="button"
                    onClick={() => onOpenBranchPanel(group.branch!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
                    title={`Open full 360° drawer for ${group.branchCode}`}
                  >
                    <span>Branch 360°</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Branch's Printers Table */}
            {!isCollapsed && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-700 dark:text-slate-300">
                  <caption className="sr-only">
                    Printers inside {group.branchName} ({group.branchCode})
                  </caption>
                  <thead className="text-[11px] uppercase bg-slate-50/50 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th scope="col" className="px-4 py-2.5">Printer / Device</th>
                      <th scope="col" className="px-4 py-2.5">Make &amp; Model</th>
                      <th scope="col" className="px-4 py-2.5">Agent Host</th>
                      <th scope="col" className="px-4 py-2.5">Interface Type</th>
                      <th scope="col" className="px-4 py-2.5">Current Status</th>
                      <th scope="col" className="px-4 py-2.5 text-right">Last Telemetry</th>
                      <th scope="col" className="px-4 py-2.5 text-center">Remote Tool</th>
                      <th scope="col" className="px-3 py-2.5 text-center">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-normal">
                    {group.printers.map((printer) => renderPrinterRow(printer, false))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
