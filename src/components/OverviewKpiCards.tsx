/**
 * OverviewKpiCards Component
 * 
 * Displays top-level fleet operational telemetry numbers:
 * Branches, Total Printers, Connected, Problem States, and Disconnected.
 */

import React from 'react';
import {
  Building2,
  Printer,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Activity,
} from 'lucide-react';
import { MonitoringSummary } from '../types/monitoring.js';

interface OverviewKpiCardsProps {
  summary: MonitoringSummary;
  selectedStatus: string;
  onFilterByStatus: (status: string) => void;
}

export const OverviewKpiCards: React.FC<OverviewKpiCardsProps> = ({
  summary,
  selectedStatus,
  onFilterByStatus,
}) => {
  const cards = [
    {
      id: 'branches',
      label: 'Branches Monitored',
      value: summary.total_branches,
      subValue: `${summary.active_branches} Active Sites`,
      icon: Building2,
      iconBg: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400',
      borderClass: 'border-slate-200 dark:border-slate-800',
      actionable: false,
    },
    {
      id: 'total_printers',
      label: 'Total Printer Fleet',
      value: summary.total_printers,
      subValue: 'Managed hardware nodes',
      icon: Printer,
      iconBg: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
      borderClass: selectedStatus === 'all' ? 'border-indigo-400 dark:border-indigo-600' : 'border-slate-200 dark:border-slate-800',
      actionable: true,
      statusKey: 'all',
    },
    {
      id: 'connected',
      label: 'Connected & Active',
      value: summary.connected_printers,
      subValue: summary.total_printers > 0
        ? `${Math.round((summary.connected_printers / summary.total_printers) * 100)}% fleet online`
        : '0% fleet online',
      icon: CheckCircle2,
      iconBg: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400',
      borderClass:
        selectedStatus === 'connected' || selectedStatus === 'online'
          ? 'border-emerald-500 ring-1 ring-emerald-500'
          : 'border-slate-200 dark:border-slate-800',
      actionable: true,
      statusKey: 'online',
    },
    {
      id: 'problems',
      label: 'Problem Hardware',
      value: summary.problem_printers,
      subValue: 'Jam, paper out, door open, low toner',
      icon: AlertTriangle,
      iconBg: summary.problem_printers > 0
        ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-400 animate-pulse'
        : 'bg-slate-100 dark:bg-slate-800 text-slate-400',
      borderClass:
        selectedStatus === 'warning'
          ? 'border-amber-500 ring-1 ring-amber-500 bg-amber-50/30 dark:bg-amber-950/30'
          : summary.problem_printers > 0
          ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/20 dark:bg-amber-950/20'
          : 'border-slate-200 dark:border-slate-800',
      actionable: true,
      statusKey: 'warning',
    },
    {
      id: 'disconnected',
      label: 'Disconnected / Offline',
      value: summary.disconnected_printers,
      subValue: 'Unreachable or unassigned',
      icon: AlertCircle,
      iconBg: 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400',
      borderClass:
        selectedStatus === 'disconnected' || selectedStatus === 'offline'
          ? 'border-rose-500 ring-1 ring-rose-500'
          : 'border-slate-200 dark:border-slate-800',
      actionable: true,
      statusKey: 'offline',
    },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
      {cards.map((card) => {
        const Icon = card.icon;
        const isClickable = card.actionable && card.statusKey !== undefined;

        const content = (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {card.label}
              </span>
              <div className={`p-1.5 rounded-lg shrink-0 ${card.iconBg}`}>
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {card.value}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 block truncate">
              {card.subValue}
            </span>
          </>
        );

        if (isClickable) {
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onFilterByStatus(card.statusKey!)}
              className={`p-3.5 rounded-xl border bg-white dark:bg-slate-900 text-left transition-all hover:border-slate-300 dark:hover:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${card.borderClass}`}
              aria-label={`Filter by ${card.label}`}
            >
              {content}
            </button>
          );
        }

        return (
          <div
            key={card.id}
            className={`p-3.5 rounded-xl border bg-white dark:bg-slate-900 ${card.borderClass}`}
          >
            {content}
          </div>
        );
      })}
    </div>
  );
};
