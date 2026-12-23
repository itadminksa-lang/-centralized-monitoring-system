/**
 * Central Control Plane — Alarm Center Drawer
 * Phase 4 Part 3: Realtime Telemetry, Alarms & Operations Engine
 */

import React, { useState } from 'react';
import {
  X,
  AlertTriangle,
  AlertOctagon,
  CheckCircle,
  BellRing,
  CheckCheck,
  Building,
  Clock,
  Printer as PrinterIcon,
} from 'lucide-react';
import { AlarmIncident, AlarmSeverity } from '../types/alarm';

interface AlarmCenterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  incidents: AlarmIncident[];
  onAcknowledge: (id: string) => void;
  onAcknowledgeAll: () => void;
}

export const AlarmCenterDrawer: React.FC<AlarmCenterDrawerProps> = ({
  isOpen,
  onClose,
  incidents,
  onAcknowledge,
  onAcknowledgeAll,
}) => {
  const [filter, setFilter] = useState<'active' | 'all' | 'critical' | 'recovered'>('active');

  if (!isOpen) return null;

  const filteredIncidents = incidents.filter(inc => {
    if (filter === 'active') return !inc.acknowledged && !inc.recovered;
    if (filter === 'critical') return inc.severity === 'critical' && !inc.recovered;
    if (filter === 'recovered') return inc.recovered;
    return true;
  });

  const unacknowledgedCount = incidents.filter(i => !i.acknowledged && !i.recovered).length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-opacity animate-fade-in">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col border-l border-slate-200 dark:border-slate-800">
        {/* Drawer Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-rose-100 dark:bg-rose-950/60 rounded-lg text-rose-600 dark:text-rose-400">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Fleet Alarm Center</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {unacknowledgedCount} unacknowledged operational alert{unacknowledgedCount === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Tabs & Quick Actions */}
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setFilter('active')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                filter === 'active'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Active ({unacknowledgedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('critical')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                filter === 'critical'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Critical
            </button>
            <button
              type="button"
              onClick={() => setFilter('recovered')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                filter === 'recovered'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Recovered
            </button>
          </div>

          {unacknowledgedCount > 0 && (
            <button
              type="button"
              onClick={onAcknowledgeAll}
              className="flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Ack All
            </button>
          )}
        </div>

        {/* Incidents List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {filteredIncidents.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
              <CheckCircle className="w-12 h-12 text-emerald-400 dark:text-emerald-500 mb-3" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No matching alarms</p>
              <p className="text-xs text-slate-400 mt-1">All branch printers operating within normal parameters.</p>
            </div>
          ) : (
            filteredIncidents.map(inc => {
              const isCrit = inc.severity === 'critical';
              return (
                <div
                  key={inc.id}
                  className={`p-3.5 rounded-xl border transition-all ${
                    inc.recovered
                      ? 'bg-slate-50 dark:bg-slate-800/30 border-slate-200 dark:border-slate-800 opacity-75'
                      : isCrit
                      ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900'
                      : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isCrit ? (
                        <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      )}
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                        {inc.currentStatus.replace('_', ' ')}
                      </span>
                    </div>

                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                        inc.recovered
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : inc.acknowledged
                          ? 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                          : isCrit
                          ? 'bg-rose-200 dark:bg-rose-900 text-rose-800 dark:text-rose-200'
                          : 'bg-amber-200 dark:bg-amber-900 text-amber-800 dark:text-amber-200'
                      }`}
                    >
                      {inc.recovered ? 'Recovered' : inc.acknowledged ? 'Acknowledged' : 'Active'}
                    </span>
                  </div>

                  <div className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
                      <PrinterIcon className="w-3.5 h-3.5 text-slate-400" />
                      <span>{inc.printerName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                      <Building className="w-3.5 h-3.5" />
                      <span>{inc.branchCode} — {inc.branchName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{new Date(inc.detectedAt).toLocaleTimeString()} ({new Date(inc.detectedAt).toLocaleDateString()})</span>
                    </div>
                  </div>

                  {!inc.acknowledged && !inc.recovered && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200/60 dark:border-slate-800 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onAcknowledge(inc.id)}
                        className="px-2.5 py-1 text-xs font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 transition-colors shadow-xs"
                      >
                        Acknowledge
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Drawer Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-xs text-slate-500">
          <span>Audio Synthesizer: Active</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 rounded-lg font-semibold hover:opacity-90"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
