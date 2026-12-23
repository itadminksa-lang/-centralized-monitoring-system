/**
 * Central Control Plane — Live Refresh & Sync Toolbar
 * Phase 4 Part 3: Realtime Telemetry, Alarms & Operations Engine
 */

import React, { useState } from 'react';
import {
  RefreshCw,
  Download,
  Activity,
  Play,
  Pause,
  ChevronDown,
  FileSpreadsheet,
  FileCode,
  Radio,
} from 'lucide-react';
import { exportFleetCsv, exportFleetExcelXml, exportFleetJson } from '../utils/exportUtils.js';
import { PrinterMonitoringRecord, BranchMonitoringRecord } from '../../server/repositories/types';

export type SyncInterval = 3 | 5 | 10 | 30 | 0; // 0 = paused

interface LiveRefreshBarProps {
  intervalSeconds: SyncInterval;
  onChangeInterval: (sec: SyncInterval) => void;
  onRefreshNow: () => void;
  isRefreshing: boolean;
  lastSyncedAt: Date | null;
  printers: PrinterMonitoringRecord[];
  branches: BranchMonitoringRecord[];
  customerName?: string;
}

export const LiveRefreshBar: React.FC<LiveRefreshBarProps> = ({
  intervalSeconds,
  onChangeInterval,
  onRefreshNow,
  isRefreshing,
  lastSyncedAt,
  printers,
  branches,
  customerName,
}) => {
  const [showExportMenu, setShowExportMenu] = useState(false);

  const handleExportExcel = () => {
    exportFleetExcelXml(printers, branches, customerName);
    setShowExportMenu(false);
  };

  const handleExportCsv = () => {
    exportFleetCsv(printers, branches, customerName);
    setShowExportMenu(false);
  };

  const handleExportJson = () => {
    exportFleetJson(printers, branches, customerName);
    setShowExportMenu(false);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs mb-6 text-xs">
      {/* Left: Realtime sync status & cadence selector */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-semibold">
          <span className="relative flex h-2 w-2">
            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${intervalSeconds === 0 ? 'bg-amber-400' : 'bg-emerald-400'} opacity-75`}></span>
            <span className={`relative inline-flex rounded-full h-2 w-2 ${intervalSeconds === 0 ? 'bg-amber-500' : 'bg-emerald-500'}`}></span>
          </span>
          <span className="flex items-center gap-1">
            <Radio className="w-3.5 h-3.5" />
            {intervalSeconds === 0 ? 'Sync Paused' : `Live Polling (${intervalSeconds}s)`}
          </span>
        </div>

        {/* Interval Selector */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-700/60 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => onChangeInterval(3)}
            className={`px-2 py-0.5 rounded font-medium transition-colors ${
              intervalSeconds === 3
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            3s Ultra
          </button>
          <button
            type="button"
            onClick={() => onChangeInterval(5)}
            className={`px-2 py-0.5 rounded font-medium transition-colors ${
              intervalSeconds === 5
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            5s Live
          </button>
          <button
            type="button"
            onClick={() => onChangeInterval(10)}
            className={`px-2 py-0.5 rounded font-medium transition-colors ${
              intervalSeconds === 10
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            10s
          </button>
          <button
            type="button"
            onClick={() => onChangeInterval(30)}
            className={`px-2 py-0.5 rounded font-medium transition-colors ${
              intervalSeconds === 30
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            30s
          </button>
          <button
            type="button"
            onClick={() => onChangeInterval(intervalSeconds === 0 ? 10 : 0)}
            title={intervalSeconds === 0 ? 'Resume Polling' : 'Pause Polling'}
            className={`p-1 rounded font-medium transition-colors ${
              intervalSeconds === 0
                ? 'bg-amber-500 text-white'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
            }`}
          >
            {intervalSeconds === 0 ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
          </button>
        </div>

        {/* Last Synced Text */}
        <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
          {lastSyncedAt ? `Last updated: ${lastSyncedAt.toLocaleTimeString()}` : 'Initializing...'}
        </span>
      </div>

      {/* Right: Manual Actions & Export */}
      <div className="flex items-center gap-2">
        {/* Sync Now */}
        <button
          type="button"
          onClick={onRefreshNow}
          disabled={isRefreshing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
          <span>Sync Now</span>
        </button>

        {/* Export Telemetry Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowExportMenu(!showExportMenu)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition-colors shadow-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Excel / CSV</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {showExportMenu && (
            <div className="absolute right-0 top-full mt-2 w-72 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-30 p-1.5 text-xs animate-in fade-in duration-100">
              <div className="px-2 py-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-700 mb-1">
                Complete Saudi Fleet Report
              </div>
              <button
                type="button"
                onClick={handleExportExcel}
                className="w-full flex items-start gap-2.5 p-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-colors group"
              >
                <div className="p-1 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 shrink-0 mt-0.5">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                    Excel Master Report (.xls)
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                    Formatted Excel table with printer connection states, ISP internet availability & timestamps.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="w-full flex items-start gap-2.5 p-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors group mt-1"
              >
                <div className="p-1 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 shrink-0 mt-0.5">
                  <Download className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    Excel CSV Spreadsheet (.csv)
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                    UTF-8 BOM encoded CSV (compatible with Excel, includes Arabic city names).
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="w-full flex items-start gap-2.5 p-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors group mt-1"
              >
                <div className="p-1 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                  <FileCode className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    Raw JSON Telemetry (.json)
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                    Complete machine-readable fleet audit object.
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
