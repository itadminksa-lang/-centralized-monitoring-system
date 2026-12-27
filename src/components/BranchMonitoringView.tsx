/**
 * BranchMonitoringView Component
 * 
 * Displays physical branch infrastructure cards organized by Saudi Regional City Tabs
 * (Makkah, Jeddah, Riyadh, Madinah, Taif, Abha, etc.) with agent status and printer breakdown.
 * Selecting a branch or city filters the printer monitoring view.
 */

import React, { useMemo, useState, useEffect } from 'react';
import {
  Building2,
  Cpu,
  Printer,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  MapPin,
  Check,
  Plus,
  RotateCcw,
  Power,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { BranchMonitoringItem } from '../types/monitoring.js';
import { CityTabsBar } from './CityTabsBar.js';
import {
  normalizeCityName,
  getCityMetadata,
  detectBranchMetadataIssue,
} from '../utils/cityUtils.js';
import { isBranchClosed } from '../utils/branchStatusHelper.js';
import { getAdminAuthHeaders } from '../services/adminApi.js';
import { AdminUnlockBanner, isAuthSyncError } from './AdminUnlockBanner.js';

interface BranchMonitoringViewProps {
  branches: BranchMonitoringItem[];
  selectedBranchId: string | null;
  onSelectBranch: (branchId: string | null) => void;
  onOpenBranchPanel?: (branch: BranchMonitoringItem) => void;
  selectedCity: string;
  onSelectCity: (city: string) => void;
  totalPrintersCount: number;
  onOpenAddBranch?: (cityName?: string) => void;
  onOpenDeleteBranch?: (branch: BranchMonitoringItem) => void;
  onBranchesUpdated?: () => void;
}

export const BranchMonitoringView: React.FC<BranchMonitoringViewProps> = ({
  branches,
  selectedBranchId,
  onSelectBranch,
  onOpenBranchPanel,
  selectedCity,
  onSelectCity,
  totalPrintersCount,
  onOpenAddBranch,
  onOpenDeleteBranch: _onOpenDeleteBranch,
  onBranchesUpdated,
}) => {
  // Tick state to re-evaluate branch closed status upon localStorage/custom events
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'closed'>('all');
  const [isAutoFixing, setIsAutoFixing] = useState(false);
  const [autoFixMessage, setAutoFixMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleStatusChange = () => {
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener('cpm_branch_status_changed', handleStatusChange);
    window.addEventListener('storage', handleStatusChange);
    return () => {
      window.removeEventListener('cpm_branch_status_changed', handleStatusChange);
      window.removeEventListener('storage', handleStatusChange);
    };
  }, []);

  // Filter branches by selected city tab
  const cityBranches = useMemo(() => {
    if (selectedCity === 'all') return branches;
    return branches.filter((b) => normalizeCityName(b.city).toLowerCase() === selectedCity.toLowerCase());
  }, [branches, selectedCity]);

  // Compute active vs closed branch counts
  const { activeCount, closedCount } = useMemo(() => {
    let active = 0;
    let closed = 0;
    cityBranches.forEach((b) => {
      if (isBranchClosed(b.branch_code, b.is_active)) {
        closed++;
      } else {
        active++;
      }
    });
    return { activeCount: active, closedCount: closed };
  }, [cityBranches, refreshTick]);

  // Filter by Active / Closed pill and sort in natural numeric order (6, 7, 8 ... 37)
  const filteredBranches = useMemo(() => {
    return cityBranches
      .filter((b) => {
        const closed = isBranchClosed(b.branch_code, b.is_active);
        if (statusFilter === 'active') return !closed;
        if (statusFilter === 'closed') return closed;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [cityBranches, statusFilter, refreshTick]);

  // Detect branches with mismatched/missing cities or truncated names
  const metadataIssues = useMemo(() => {
    return branches
      .map((branch) => ({ branch, issue: detectBranchMetadataIssue(branch) }))
      .filter((entry): entry is { branch: BranchMonitoringItem; issue: NonNullable<ReturnType<typeof detectBranchMetadataIssue>> } =>
        Boolean(entry.issue)
      );
  }, [branches]);

  const autoFixableItems = useMemo(
    () => metadataIssues.filter((entry) => Boolean(entry.issue.suggestedCity || entry.issue.suggestedName)),
    [metadataIssues]
  );

  const handleAutoFixAll = async () => {
    if (autoFixableItems.length === 0 || isAutoFixing) return;
    setIsAutoFixing(true);
    setAutoFixMessage(null);

    try {
      const res = await fetch('/api/admin/branches/reconcile', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        const body = await res.json().catch(() => null);
        const updatedCount = body?.data?.updatedBranches ?? autoFixableItems.length;
        setAutoFixMessage(
          `Updated ${updatedCount} branch record${updatedCount === 1 ? '' : 's'} cleanly.`
        );
        onBranchesUpdated?.();
      } else {
        const errJson = await res.json().catch(() => null);
        setAutoFixMessage(
          `Could not auto-update branches: ${errJson?.error?.message || `HTTP ${res.status}`}`
        );
      }
    } catch (err: any) {
      setAutoFixMessage(`Could not auto-update branches: ${err?.message || 'Network error'}`);
    } finally {
      setIsAutoFixing(false);
    }
  };

  // Total printers count in the currently selected city
  const cityPrintersCount = useMemo(() => {
    return cityBranches.reduce((sum, b) => sum + (b.total_printers || 0), 0);
  }, [cityBranches]);

  const activeCityMeta = useMemo(() => {
    return selectedCity !== 'all' ? getCityMetadata(selectedCity) : null;
  }, [selectedCity]);

  return (
    <div className="space-y-4">
      {/* 1. Regional City Tabs Bar (Makkah, Jeddah, Riyadh, Madinah, Taif, Abha, etc.) */}
      <CityTabsBar
        branches={branches}
        selectedCity={selectedCity}
        onSelectCity={(city) => {
          onSelectCity(city);
          // If current selected branch does not belong to the selected city, reset branch selection
          if (city !== 'all' && selectedBranchId) {
            const currentBranch = branches.find((b) => b.id === selectedBranchId);
            if (currentBranch && normalizeCityName(currentBranch.city).toLowerCase() !== city.toLowerCase()) {
              onSelectBranch(null);
            }
          }
        }}
        onOpenAddBranchForCity={onOpenAddBranch}
      />

      {/* 2. Section Header & Quick Status Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <span>
              {activeCityMeta
                ? `${activeCityMeta.emoji} ${activeCityMeta.nameEn}${activeCityMeta.nameAr && activeCityMeta.nameAr !== activeCityMeta.nameEn ? ` (${activeCityMeta.nameAr})` : ''} Branches`
                : 'All Saudi Branch Locations'}
            </span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold border border-slate-200 dark:border-slate-700">
              {filteredBranches.length} {filteredBranches.length === 1 ? 'branch' : 'branches'}
            </span>
            {selectedCity !== 'all' && (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-semibold border border-indigo-200 dark:border-indigo-800">
                {cityPrintersCount} {cityPrintersCount === 1 ? 'printer' : 'printers'}
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {selectedCity !== 'all'
              ? `Displaying branch infrastructure isolated to ${activeCityMeta?.nameEn} region. Click any branch to focus its hardware.`
              : 'Select a branch card to isolate its assigned hardware, agent telemetry, and queue states.'}
          </p>
        </div>

        {/* Action Controls & Active/Closed Filter Pills */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Status Filter Pills (All / Active / Closed) */}
          <div className="flex items-center gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                statusFilter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              All ({cityBranches.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={`px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                statusFilter === 'active'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>Active ({activeCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('closed')}
              className={`px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                statusFilter === 'closed'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
              }`}
            >
              <AlertTriangle className="w-3 h-3" />
              <span>Closed ({closedCount})</span>
            </button>
          </div>

          {selectedBranchId && (
            <button
              type="button"
              onClick={() => onSelectBranch(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>
                Reset ({selectedCity !== 'all' ? cityPrintersCount : totalPrintersCount} printers)
              </span>
            </button>
          )}

          {selectedCity !== 'all' && (
            <button
              type="button"
              onClick={() => {
                onSelectCity('all');
                onSelectBranch(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors"
            >
              <span>View All Cities</span>
            </button>
          )}
        </div>
      </div>

      {/* Data Quality Banner for Mismatched Cities / Missing Cities */}
      {(metadataIssues.length > 0 || autoFixMessage) && (
        <div className="space-y-2">
          <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                {metadataIssues.length > 0 ? (
                  <>
                    <div className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5 flex-wrap">
                      <span>
                        {metadataIssues.length} branch{metadataIssues.length === 1 ? ' needs' : 'es need'} city/name verification:
                      </span>
                      {metadataIssues.slice(0, 4).map((m) => (
                        <button
                          key={m.branch.id}
                          type="button"
                          onClick={() => onOpenBranchPanel?.(m.branch)}
                          className="px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/70 hover:bg-amber-300 dark:hover:bg-amber-800 text-amber-950 dark:text-amber-100 font-mono text-[11px] font-bold underline decoration-dotted cursor-pointer transition-colors"
                          title={`Open ${m.branch.branch_code} to set City / Name`}
                        >
                          {m.branch.branch_code}
                        </button>
                      ))}
                      {metadataIssues.length > 4 && (
                        <span className="text-[11px]">+{metadataIssues.length - 4} more</span>
                      )}
                    </div>
                    <div className="text-[11px] text-amber-800/90 dark:text-amber-300/80">
                      Click {metadataIssues[0]?.branch.branch_code || 'any branch code'} above or click its branch card to set its City/Name, or auto-fix mismatches inferred from branch names.
                    </div>
                  </>
                ) : (
                  <div className="font-semibold text-emerald-800 dark:text-emerald-200">
                    {autoFixMessage}
                  </div>
                )}
                {metadataIssues.length > 0 && autoFixMessage && (
                  <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                    {autoFixMessage}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onOpenBranchPanel && metadataIssues.length > 0 && autoFixableItems.length === 0 && (
                <button
                  type="button"
                  onClick={() => onOpenBranchPanel(metadataIssues[0].branch)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <span>Edit {metadataIssues[0].branch.branch_code}</span>
                </button>
              )}
              {autoFixableItems.length > 0 && (
                <button
                  type="button"
                  disabled={isAutoFixing}
                  onClick={() => void handleAutoFixAll()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <span>
                    {isAutoFixing
                      ? 'Fixing...'
                      : `Auto-Fix ${autoFixableItems.length} Branch${autoFixableItems.length === 1 ? '' : 'es'}`}
                  </span>
                </button>
              )}
            </div>
          </div>
          {autoFixMessage && isAuthSyncError(autoFixMessage) && (
            <AdminUnlockBanner
              compact
              message={autoFixMessage}
              onUnlocked={() => handleAutoFixAll()}
            />
          )}
        </div>
      )}

      {/* 3. Empty City State if user selected a city with 0 branches */}
      {filteredBranches.length === 0 ? (
        <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xl">
            {activeCityMeta?.emoji || '📍'}
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              No branches registered in {activeCityMeta?.nameEn || selectedCity} yet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              You haven't added any physical branches for {activeCityMeta?.nameEn}
              {activeCityMeta?.nameAr ? ` (${activeCityMeta.nameAr})` : ''} yet. Click below to add your first branch in this region!
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            {onOpenAddBranch && (
              <button
                type="button"
                onClick={() => onOpenAddBranch(selectedCity)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>+ Add Branch in {activeCityMeta?.nameEn || selectedCity}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectCity('all')}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
            >
              Back to All Branches
            </button>
          </div>
        </div>
      ) : (
        /* 4. Branch Selection Grid */
        <div
          role="region"
          aria-label="Branch selection grid"
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-5 gap-3 max-h-[36rem] overflow-y-auto pt-1.5 pb-2 pr-1.5"
        >
          {/* "All Branches in Current City/Fleet" Selector Button */}
          <button
            type="button"
            onClick={() => onSelectBranch(null)}
            aria-pressed={selectedBranchId === null}
            className={`flex flex-col justify-between p-3.5 rounded-xl border text-left transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              selectedBranchId === null
                ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-500 shadow-sm ring-1 ring-indigo-500'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <div
                  className={`p-1.5 rounded-lg ${
                    selectedBranchId === null
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {selectedCity === 'all' ? 'All Branches' : `All in ${activeCityMeta?.nameEn}`}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {selectedCity === 'all' ? 'Global Fleet View' : `${activeCityMeta?.nameAr || activeCityMeta?.nameEn} Regional View`}
                  </span>
                </div>
              </div>
              {selectedBranchId === null && (
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-indigo-600 text-white text-xs">
                  <Check className="w-3 h-3" aria-hidden="true" />
                </span>
              )}
            </div>

            <div className="mt-4 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1 font-medium">
                <Printer className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                {selectedCity === 'all' ? totalPrintersCount : cityPrintersCount} Printers
              </span>
              <span className="text-slate-400">
                {selectedCity === 'all' ? 'Entire Estate' : `${filteredBranches.length} Sites`}
              </span>
            </div>
          </button>

          {/* Dynamic Branch Cards for the Active City Tab */}
          {filteredBranches.map((branch) => {
            const isSelected = selectedBranchId === branch.id;
            const branchCityMeta = getCityMetadata(branch.city);
            const isClosed = isBranchClosed(branch.branch_code, branch.is_active);

            let agentBadgeBg = 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
            let agentDotColor = 'bg-slate-400';
            let agentLabel = 'No Agent';

            if (branch.agent_status === 'online') {
              agentBadgeBg = 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800';
              agentDotColor = 'bg-emerald-500 animate-pulse';
              agentLabel = 'Agent Online';
            } else if (branch.agent_status === 'offline') {
              agentBadgeBg = 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800';
              agentDotColor = 'bg-rose-500';
              agentLabel = 'Agent Offline';
            }

            return (
              <div
                key={branch.id}
                onClick={() => {
                  onSelectBranch(branch.id);
                  onOpenBranchPanel?.(branch);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectBranch(branch.id);
                    onOpenBranchPanel?.(branch);
                  }
                }}
                aria-pressed={isSelected}
                className={`relative flex flex-col justify-between p-3.5 rounded-xl border text-left transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  isSelected
                    ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-500 shadow-sm ring-1 ring-indigo-500'
                    : isClosed
                    ? 'bg-amber-50/25 dark:bg-amber-950/15 border-amber-300 dark:border-amber-800/80 hover:border-amber-400 dark:hover:border-amber-700'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-sm font-semibold leading-snug ${
                            isClosed
                              ? 'text-amber-900 dark:text-amber-200 line-through decoration-amber-500/50'
                              : 'text-slate-900 dark:text-white'
                          }`}
                          title={branch.name}
                        >
                          {branch.name}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {branch.branch_code}
                        </span>
                      </div>

                      {/* City Badge & Operational Status */}
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                            detectBranchMetadataIssue(branch)
                              ? 'text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700'
                              : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700'
                          }`}
                          title={detectBranchMetadataIssue(branch)?.reasons.join(' • ') || undefined}
                        >
                          <span>{branchCityMeta.emoji}</span>
                          <span>{branchCityMeta.nameEn}</span>
                          {branchCityMeta.nameAr && branchCityMeta.nameAr !== branchCityMeta.nameEn && (
                            <span className="text-slate-400 font-normal">({branchCityMeta.nameAr})</span>
                          )}
                        </span>

                        {isClosed ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3 text-amber-500" />
                            <span>Closed (مغلق)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            <span>Active</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {isSelected && (
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-indigo-600 text-white text-xs shrink-0">
                        <Check className="w-3 h-3" aria-hidden="true" />
                      </span>
                    )}
                  </div>

                  {/* Agent status badge */}
                  <div className="mt-2.5 flex items-center justify-between">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                        isClosed
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20'
                          : agentBadgeBg
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isClosed ? 'bg-amber-500' : agentDotColor}`} aria-hidden="true" />
                      <span>{isClosed ? 'Site Offline (Closed)' : agentLabel}</span>
                    </span>

                    {branch.agent_hostname && (
                      <span
                        className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[120px]"
                        title={branch.agent_hostname}
                      >
                        {branch.agent_hostname}
                      </span>
                    )}
                  </div>
                </div>

                {/* Printer metric pills */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span
                    className={`font-semibold flex items-center gap-1 ${
                      isClosed ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'
                    }`}
                    title="Total printers registered in branch"
                  >
                    <Printer className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    <span>
                      {branch.total_printers} {isClosed ? '(Suspended)' : ''}
                    </span>
                  </span>

                  <div className="flex items-center gap-2">
                    {isClosed ? (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                        Operations Paused
                      </span>
                    ) : (
                      <>
                        <span
                          className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400 font-medium text-[11px]"
                          title="Connected printers"
                        >
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          <span>{branch.connected_printers}</span>
                        </span>

                        {branch.problem_printers > 0 && (
                          <span
                            className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium text-[11px]"
                            title="Problem printers"
                          >
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                            <span>{branch.problem_printers}</span>
                          </span>
                        )}

                        <span
                          className="inline-flex items-center gap-0.5 text-slate-500 dark:text-slate-400 font-medium text-[11px]"
                          title="Disconnected printers"
                        >
                          <AlertCircle className="w-3 h-3" aria-hidden="true" />
                          <span>{branch.disconnected_printers}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
