/**
 * SearchAndFilterBar Component
 * 
 * Provides accessible, responsive controls to search printer name/model/manufacturer,
 * filter by Saudi regional city tabs (Makkah, Jeddah, Riyadh, etc.),
 * filter by dynamically retrieved branches, and filter by valid statuses.
 */

import React, { useMemo } from 'react';
import { Search, X, Filter, RotateCcw, MapPin } from 'lucide-react';
import { BranchMonitoringItem } from '../types/monitoring.js';
import { normalizeCityName, getCityMetadata, SAUDI_CITIES } from '../utils/cityUtils.js';

interface SearchAndFilterBarProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  selectedCity?: string;
  onCityChange?: (city: string) => void;
  selectedBranchId: string | null;
  onBranchChange: (branchId: string | null) => void;
  selectedStatus: string;
  onStatusChange: (status: string) => void;
  branches: BranchMonitoringItem[];
  totalCount: number;
  filteredCount: number;
  onResetFilters: () => void;
}

export const SearchAndFilterBar: React.FC<SearchAndFilterBarProps> = ({
  searchQuery,
  onSearchChange,
  selectedCity = 'all',
  onCityChange,
  selectedBranchId,
  onBranchChange,
  selectedStatus,
  onStatusChange,
  branches,
  totalCount,
  filteredCount,
  onResetFilters,
}) => {
  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    (selectedCity && selectedCity !== 'all') ||
    selectedBranchId !== null ||
    selectedStatus !== 'all';

  // Compute available cities from branches
  const availableCities = useMemo(() => {
    const set = new Set<string>();
    branches.forEach((b) => {
      const c = normalizeCityName(b.city);
      if (c && c !== 'Unknown') set.add(c);
    });
    // Ensure priority Saudi cities are always present in options
    ['Makkah', 'Jeddah', 'Riyadh', 'Madinah', 'Taif', 'Abha'].forEach((c) => set.add(c));
    return Array.from(set);
  }, [branches]);

  // Filter branches visible in the dropdown based on selected city and sort naturally
  const visibleBranches = useMemo(() => {
    const list =
      !selectedCity || selectedCity === 'all'
        ? branches
        : branches.filter((b) => normalizeCityName(b.city).toLowerCase() === selectedCity.toLowerCase());
    return [...list].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [branches, selectedCity]);

  return (
    <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Search Input */}
        <div className="relative flex-1">
          <label htmlFor="printer-search-input" className="sr-only">
            Search printers by name, manufacturer, model, or hardware identifier
          </label>
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" aria-hidden="true" />
          </div>
          <input
            id="printer-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search printer name, model, serial, branch, or city..."
            className="w-full pl-9 pr-9 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search input"
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Filters and Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Saudi City Filter Select */}
          {onCityChange && (
            <div className="min-w-[150px] flex-1 sm:flex-initial">
              <label htmlFor="city-filter-select" className="sr-only">
                Filter by City
              </label>
              <select
                id="city-filter-select"
                value={selectedCity}
                onChange={(e) => {
                  const newCity = e.target.value;
                  onCityChange(newCity);
                  // Reset branch filter if it does not belong to new city
                  if (newCity !== 'all' && selectedBranchId) {
                    const currentBranch = branches.find((b) => b.id === selectedBranchId);
                    if (currentBranch && normalizeCityName(currentBranch.city).toLowerCase() !== newCity.toLowerCase()) {
                      onBranchChange(null);
                    }
                  }
                }}
                className="w-full py-2 px-3 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              >
                <option value="all">🇸🇦 All Cities (الكل)</option>
                {availableCities.map((cityName) => {
                  const meta = getCityMetadata(cityName);
                  return (
                    <option key={cityName} value={cityName}>
                      {meta.emoji} {meta.nameEn}{meta.nameAr && meta.nameAr !== meta.nameEn ? ` (${meta.nameAr})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Branch Filter Select */}
          <div className="min-w-[150px] flex-1 sm:flex-initial">
            <label htmlFor="branch-filter-select" className="sr-only">
              Filter by Branch
            </label>
            <select
              id="branch-filter-select"
              value={selectedBranchId || 'all'}
              onChange={(e) => onBranchChange(e.target.value === 'all' ? null : e.target.value)}
              className="w-full py-2 px-3 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
            >
              <option value="all">
                {selectedCity && selectedCity !== 'all'
                  ? `All ${selectedCity} Branches (${visibleBranches.length})`
                  : `All Branches (${branches.length})`}
              </option>
              {visibleBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.branch_code})
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter Select */}
          <div className="min-w-[165px] flex-1 sm:flex-initial">
            <label htmlFor="status-filter-select" className="sr-only">
              Filter by Printer Status
            </label>
            <select
              id="status-filter-select"
              value={selectedStatus}
              onChange={(e) => onStatusChange(e.target.value)}
              className="w-full py-2 px-3 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
            >
              <option value="all">All Statuses</option>
              <optgroup label="Printer Status Groups">
                <option value="online">Online (Connected / Printing / Busy)</option>
                <option value="offline">Offline (Disconnected)</option>
                <option value="warning">Warning (Jam / Paper / Door / Toner / Paused)</option>
              </optgroup>
              <optgroup label="Specific Hardware Statuses">
                <option value="connected">Connected</option>
                <option value="disconnected">Disconnected</option>
                <option value="printing">Printing</option>
                <option value="busy">Busy</option>
                <option value="paused">Paused</option>
                <option value="paper_jam">Paper Jam</option>
                <option value="paper_out">Paper Out</option>
                <option value="door_open">Door Open</option>
                <option value="toner_low">Toner Low</option>
              </optgroup>
            </select>
          </div>

          {/* Reset Filters Button */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              aria-label="Reset all search and status filters"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Result Count and Active Filters Feedback */}
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            Showing {filteredCount} of {totalCount} {totalCount === 1 ? 'printer' : 'printers'}
          </span>
          {selectedCity && selectedCity !== 'all' && (
            <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800">
              City: {selectedCity}
            </span>
          )}
          {hasActiveFilters && (
            <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800">
              Filtered
            </span>
          )}
        </div>

        <div className="text-[11px] text-slate-400">
          Real database records • Multi-City Fleet
        </div>
      </div>
    </div>
  );
};
