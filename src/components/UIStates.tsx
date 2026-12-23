/**
 * UI State Components
 * 
 * Handles:
 * - Loading skeleton
 * - Empty branches
 * - Empty printers
 * - No search results
 * - Database / Query error
 * Strictly avoids creating fake/demo printers.
 */

import React from 'react';
import {
  AlertTriangle,
  Building2,
  Printer,
  Search,
  RefreshCw,
  Database,
  Terminal,
} from 'lucide-react';

export const LoadingState: React.FC = () => {
  return (
    <div
      role="status"
      aria-label="Loading real monitoring records from database"
      className="space-y-4 animate-pulse"
    >
      {/* Top KPI Skeleton */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {[...Array(5)].map((_, i) => (
          <div
            key={i}
            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-800/40 h-24"
          />
        ))}
      </div>

      {/* Branch Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[...Array(4)].map((_, i) => (
          <div
            key={i}
            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-800/40 h-32"
          />
        ))}
      </div>

      {/* Table Skeleton */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded w-1/4" />
        <div className="space-y-2 pt-2">
          {[...Array(6)].map((_, i) => (
            <div
              key={i}
              className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded w-full"
            />
          ))}
        </div>
      </div>
      <span className="sr-only">Fetching live database telemetry...</span>
    </div>
  );
};

interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({ message, onRetry }) => {
  return (
    <div
      role="alert"
      className="p-8 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 text-center space-y-4 max-w-xl mx-auto my-8"
    >
      <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
        <AlertTriangle className="w-6 h-6" aria-hidden="true" />
      </div>

      <div className="space-y-1">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Database Telemetry Query Failed
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {message}
        </p>
      </div>

      <div className="pt-2">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-sm transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Retry Database Request</span>
        </button>
      </div>
    </div>
  );
};

export const EmptyBranchesState: React.FC = () => {
  return (
    <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
      <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
        <Building2 className="w-6 h-6" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
        No Branches Found in Database
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
        The database tables are configured and active, but no branch records have been provisioned yet for this tenant.
      </p>
      <div className="inline-flex items-center gap-1.5 text-xs text-slate-400 font-mono bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
        <Terminal className="w-3.5 h-3.5" />
        <span>Awaiting agent registration or branch provisioning</span>
      </div>
    </div>
  );
};

interface EmptyPrintersStateProps {
  branchName?: string;
}

export const EmptyPrintersState: React.FC<EmptyPrintersStateProps> = ({ branchName }) => {
  return (
    <div className="p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
      <div className="w-12 h-12 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
        <Printer className="w-6 h-6" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
        {branchName ? `No Printers Registered in ${branchName}` : 'No Monitored Printers Registered'}
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
        Windows monitoring agents report discovered USB, Network, and Virtual printer devices via the Control Plane ingestion API.
      </p>
      <div className="pt-2 flex justify-center">
        <span className="text-xs text-slate-400 font-mono bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
          POST /api/agent/printers/snapshot
        </span>
      </div>
    </div>
  );
};

interface NoSearchResultsStateProps {
  query: string;
  onReset: () => void;
}

export const NoSearchResultsState: React.FC<NoSearchResultsStateProps> = ({ query, onReset }) => {
  return (
    <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50 text-center space-y-3">
      <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
        <Search className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
        No Matching Printers Found
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
        No printers in the fleet match your active search and status filter criteria.
      </p>
      <div className="pt-1">
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 rounded-lg border border-indigo-200 dark:border-indigo-800 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <span>Clear Search & Filters</span>
        </button>
      </div>
    </div>
  );
};
