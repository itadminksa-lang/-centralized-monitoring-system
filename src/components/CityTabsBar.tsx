import React from 'react';
import { Building2, MapPin, Plus, Check } from 'lucide-react';
import { SAUDI_CITIES, normalizeCityName, getCityMetadata } from '../utils/cityUtils.js';
import { BranchMonitoringItem } from '../types/monitoring.js';

export interface CityTabsBarProps {
  branches: BranchMonitoringItem[];
  selectedCity: string; // 'all' or canonical city name e.g. 'Makkah'
  onSelectCity: (city: string) => void;
  onOpenAddBranchForCity?: (cityName?: string) => void;
}

export const CityTabsBar: React.FC<CityTabsBarProps> = ({
  branches,
  selectedCity,
  onSelectCity,
  onOpenAddBranchForCity,
}) => {
  // Compute counts per city from existing branches
  const cityCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    branches.forEach((b) => {
      const city = normalizeCityName(b.city);
      counts.set(city, (counts.get(city) || 0) + 1);
    });
    return counts;
  }, [branches]);

  // Build the list of city tabs:
  // Core Saudi cities requested by user: Makkah, Jeddah, Riyadh, Madinah, Taif, Abha
  // Plus any other city present in the database!
  const tabsList = React.useMemo(() => {
    const priorityCityNames = ['Makkah', 'Jeddah', 'Riyadh', 'Madinah', 'Taif', 'Abha', 'Dammam'];
    const list: Array<{ nameEn: string; nameAr: string; emoji: string; count: number }> = [];

    // 1. Priority cities
    priorityCityNames.forEach((name) => {
      const meta = getCityMetadata(name);
      list.push({
        nameEn: meta.nameEn,
        nameAr: meta.nameAr,
        emoji: meta.emoji,
        count: cityCounts.get(meta.nameEn) || 0,
      });
    });

    // 2. Any additional cities found in DB that aren't in priority list
    cityCounts.forEach((count, cityName) => {
      if (cityName !== 'Unknown' && !priorityCityNames.some((p) => p.toLowerCase() === cityName.toLowerCase())) {
        const meta = getCityMetadata(cityName);
        list.push({
          nameEn: meta.nameEn,
          nameAr: meta.nameAr,
          emoji: meta.emoji,
          count,
        });
      }
    });

    return list;
  }, [cityCounts]);

  const totalBranchesCount = branches.length;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs space-y-2.5">
      {/* City Tabs Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-sm">
            🇸🇦
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <span>Saudi Arabia Regional City Hubs</span>
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                (فروع المملكة العربية السعودية)
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Filter branch telemetry and printers by city tabs (Makkah, Jeddah, Riyadh, Madinah, Taif, Abha, etc.)
            </p>
          </div>
        </div>

        {onOpenAddBranchForCity && (
          <button
            type="button"
            onClick={() => onOpenAddBranchForCity(selectedCity !== 'all' ? selectedCity : undefined)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold shadow-2xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {selectedCity !== 'all' ? `+ Add Branch in ${selectedCity}` : '+ Add Branch'}
            </span>
          </button>
        )}
      </div>

      {/* Tabs Horizontal Scrolling Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 no-scrollbar">
        {/* ALL CITIES TAB */}
        <button
          type="button"
          onClick={() => onSelectCity('all')}
          className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all shrink-0 focus:outline-none focus:ring-2 focus:ring-indigo-500 border ${
            selectedCity === 'all'
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
              : 'bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
          }`}
        >
          <Building2 className="w-3.5 h-3.5 shrink-0" />
          <div className="text-left">
            <span className="block leading-tight">All Branches (الكل)</span>
          </div>
          <span
            className={`ml-1 text-[11px] px-2 py-0.5 rounded-full font-bold ${
              selectedCity === 'all'
                ? 'bg-white/20 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            {totalBranchesCount}
          </span>
        </button>

        {/* REGIONAL CITY TABS */}
        {tabsList.map((city) => {
          const isSelected = selectedCity.toLowerCase() === city.nameEn.toLowerCase();
          const hasBranches = city.count > 0;

          return (
            <button
              key={city.nameEn}
              type="button"
              onClick={() => onSelectCity(city.nameEn)}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all shrink-0 focus:outline-none focus:ring-2 focus:ring-indigo-500 border ${
                isSelected
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : hasBranches
                  ? 'bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  : 'bg-slate-50/50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-dashed border-slate-200 dark:border-slate-800'
              }`}
            >
              <span className="text-sm shrink-0" role="img" aria-label={city.nameEn}>
                {city.emoji}
              </span>
              <div className="text-left">
                <span className="block leading-tight font-bold">{city.nameEn}</span>
                <span
                  className={`block text-[10px] font-normal leading-none ${
                    isSelected ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {city.nameAr}
                </span>
              </div>
              <span
                className={`ml-1 text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                  isSelected
                    ? 'bg-white/25 text-white'
                    : hasBranches
                    ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                {city.count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
