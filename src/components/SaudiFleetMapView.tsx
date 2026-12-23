/**
 * Saudi Arabia Interactive Geographic Fleet Map (خريطة الفروع التفاعلية)
 * 
 * Provides an interactive geographic visualization of physical branch infrastructure
 * across the Kingdom of Saudi Arabia (Makkah, Madinah, Jeddah, Riyadh, Taif, Abha, Dammam, etc.).
 * Displays live pulsating health beacons, ISP backbone links, printer counts, and WAN latency.
 */

import React, { useState, useMemo } from 'react';
import {
  Globe,
  MapPin,
  Building2,
  Printer,
  Wifi,
  Activity,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Zap,
  ShieldCheck,
  Maximize2,
  Compass,
  FileSpreadsheet,
  RotateCw,
  Radio,
} from 'lucide-react';
import { BranchMonitoringItem, PrinterMonitoringItem } from '../types/monitoring.js';
import { getCityMetadata, SAUDI_CITIES } from '../utils/cityUtils.js';
import { loadBranchNetworkData } from '../data/branchNetworkSeed.js';

interface SaudiFleetMapViewProps {
  branches: BranchMonitoringItem[];
  printers: PrinterMonitoringItem[];
  onSelectBranch: (branchId: string | null) => void;
  onSelectCity: (city: string) => void;
  selectedCity: string;
  onOpenPrinterDetail?: (printer: PrinterMonitoringItem) => void;
  onRestartSpooler?: (printer: PrinterMonitoringItem) => void;
}

// Geographic layout coordinates mapped to an 800x620 SVG viewBox of Saudi Arabia
interface CityGeoPoint {
  id: string;
  nameEn: string;
  nameAr: string;
  emoji: string;
  region: string;
  x: number; // SVG viewBox X
  y: number; // SVG viewBox Y
  ispDefault: string;
  labelAnchor?: 'middle' | 'start' | 'end';
  labelDx?: number;
  labelDy?: number;
  isHQ?: boolean;
}

const KSA_GEO_PINS: CityGeoPoint[] = [
  {
    id: 'jeddah',
    nameEn: 'Jeddah',
    nameAr: 'جدة (المقر الرئيسي)',
    emoji: '🏢',
    region: 'Western (الغربية)',
    x: 220,
    y: 345,
    ispDefault: 'STC Primary Tier-1 Core Backbone Fiber',
    labelAnchor: 'end',
    labelDx: -18,
    labelDy: 4,
    isHQ: true,
  },
  {
    id: 'makkah',
    nameEn: 'Makkah',
    nameAr: 'مكة المكرمة',
    emoji: '🕋',
    region: 'Western (الغربية)',
    x: 295,
    y: 390,
    ispDefault: 'STC Haramain Dedicated',
    labelAnchor: 'middle',
    labelDy: 24,
  },
  {
    id: 'taif',
    nameEn: 'Taif',
    nameAr: 'الطائف',
    emoji: '⛰️',
    region: 'Western (الغربية)',
    x: 365,
    y: 430,
    ispDefault: 'Mobily Ultra Fiber',
    labelAnchor: 'middle',
    labelDy: 24,
  },
  {
    id: 'madinah',
    nameEn: 'Madinah',
    nameAr: 'المدينة المنورة',
    emoji: '🌴',
    region: 'Western (الغربية)',
    x: 270,
    y: 255,
    ispDefault: 'Mobily Enterprise Fiber',
  },
  {
    id: 'riyadh',
    nameEn: 'Riyadh',
    nameAr: 'الرياض',
    emoji: '🏛️',
    region: 'Central (الوسطى)',
    x: 490,
    y: 310,
    ispDefault: 'STC Enterprise Fiber',
  },
  {
    id: 'dammam',
    nameEn: 'Dammam',
    nameAr: 'الدمام',
    emoji: '⚓',
    region: 'Eastern (الشرقية)',
    x: 625,
    y: 240,
    ispDefault: 'Salam Telecom',
  },
  {
    id: 'qassim',
    nameEn: 'Qassim',
    nameAr: 'القصيم',
    emoji: '🌴',
    region: 'Central (الوسطى)',
    x: 420,
    y: 235,
    ispDefault: 'Mobily Central Hub',
  },
  {
    id: 'tabuk',
    nameEn: 'Tabuk',
    nameAr: 'تبوك',
    emoji: '🏰',
    region: 'Northern (الشمالية)',
    x: 175,
    y: 140,
    ispDefault: 'STC Northern Link',
  },
  {
    id: 'abha',
    nameEn: 'Abha',
    nameAr: 'أبها',
    emoji: '🏔️',
    region: 'Southern (الجنوبية)',
    x: 350,
    y: 515,
    ispDefault: 'Zain 5G Business',
    labelDy: -16,
  },
];

export const SaudiFleetMapView: React.FC<SaudiFleetMapViewProps> = ({
  branches,
  printers,
  onSelectBranch,
  onSelectCity,
  selectedCity,
  onOpenPrinterDetail,
  onRestartSpooler,
}) => {
  const [hoveredCity, setHoveredCity] = useState<CityGeoPoint | null>(null);
  const [activePin, setActivePin] = useState<string | null>(null);

  // Group branches by city name
  const cityBranchMap = useMemo(() => {
    const map = new Map<string, BranchMonitoringItem[]>();
    branches.forEach((b) => {
      const meta = getCityMetadata(b.city);
      const key = meta.nameEn.toLowerCase();
      const list = map.get(key) || [];
      list.push(b);
      map.set(key, list);
    });
    return map;
  }, [branches]);

  // Group printers by branch
  const printersByBranch = useMemo(() => {
    const map = new Map<string, PrinterMonitoringItem[]>();
    printers.forEach((p) => {
      const list = map.get(p.branch_id) || [];
      list.push(p);
      map.set(p.branch_id, list);
    });
    return map;
  }, [printers]);

  // Aggregate stats for a city
  const getCityStats = (cityId: string) => {
    const branchList = cityBranchMap.get(cityId.toLowerCase()) || [];
    let totalPrinters = 0;
    let connectedPrinters = 0;
    let problemPrinters = 0;

    branchList.forEach((b) => {
      const bPrinters = printersByBranch.get(b.id) || [];
      totalPrinters += bPrinters.length;
      connectedPrinters += bPrinters.filter((p) => p.status.toLowerCase() === 'connected').length;
      problemPrinters += bPrinters.filter((p) => p.status.toLowerCase() !== 'connected').length;
    });

    const isOnline = branchList.some((b) => b.agent_status === 'online');
    return {
      branchesCount: branchList.length,
      branches: branchList,
      totalPrinters,
      connectedPrinters,
      problemPrinters,
      isOnline,
      hasBranches: branchList.length > 0,
    };
  };

  const selectedPinDetails = useMemo(() => {
    if (!activePin) return null;
    return KSA_GEO_PINS.find((p) => p.id === activePin) || null;
  }, [activePin]);

  const networkFleetByCity = useMemo(() => {
    const records = loadBranchNetworkData();
    const map = new Map<string, typeof records>();
    records.forEach((rec) => {
      const key = getCityMetadata(rec.city).nameEn.toLowerCase();
      const list = map.get(key) || [];
      list.push(rec);
      map.set(key, list);
    });
    return map;
  }, []);

  const ksaBackboneMetrics = useMemo(() => {
    const onlineAgents = branches.filter((b) => b.agent_status === 'online').length;
    const onlinePct = branches.length > 0 ? Math.round((onlineAgents / branches.length) * 100) : 0;
    const connectedPrinters = printers.filter((p) => p.status.toLowerCase() === 'connected').length;

    const allPings = loadBranchNetworkData()
      .map((r) => r.ping_ms)
      .filter((p): p is number => typeof p === 'number' && Number.isFinite(p));
    const avgLatency =
      allPings.length > 0
        ? `${(allPings.reduce((s, p) => s + p, 0) / allPings.length).toFixed(1)} ms`
        : 'Pending Probe';

    return { onlineAgents, onlinePct, connectedPrinters, avgLatency };
  }, [branches, printers]);

  return (
    <div className="space-y-6">
      {/* 1. Header Banner & KSA Backbone KPIs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl">🇸🇦</span>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Kingdom of Saudi Arabia — Fleet Geographic Topology
              </h2>
              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 font-semibold border border-emerald-300 dark:border-emerald-800">
                Live Interactive Map
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Click any city beacon on the map or region card below to inspect branch internet WAN and live POS thermal printer hardware.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap text-xs">
            <div className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  ksaBackboneMetrics.onlineAgents > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
              />
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Agents Online: {ksaBackboneMetrics.onlineAgents}/{branches.length} ({ksaBackboneMetrics.onlinePct}%)
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-indigo-500" />
              <span className="text-slate-600 dark:text-slate-300">
                Avg KSA Latency: <strong>{ksaBackboneMetrics.avgLatency}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Quick Regional KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
            <span className="text-amber-600 dark:text-amber-400 block text-[11px] font-semibold">Corporate Head Office</span>
            <span className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mt-0.5">
              <span>🏢</span>
              <span>Jeddah Central HQ</span>
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-400 block text-[11px]">Registered Branches</span>
            <span className="text-lg font-bold text-slate-900 dark:text-white">
              {branches.length} Branches
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-400 block text-[11px]">Connected Printers</span>
            <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
              {ksaBackboneMetrics.connectedPrinters} / {printers.length} Live
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-400 block text-[11px]">Print Spooler Fleet</span>
            <span
              className={`text-lg font-bold flex items-center gap-1 ${
                ksaBackboneMetrics.onlineAgents > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              {ksaBackboneMetrics.onlineAgents > 0
                ? `${ksaBackboneMetrics.onlineAgents} Agents Active`
                : 'Awaiting Agent'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Interactive SVG Map & Inspector Side Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Map Container */}
        <div className="lg:col-span-8 bg-slate-900 dark:bg-slate-950 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl relative overflow-hidden text-white">
          {/* Subtle Grid Background */}
          <div className="absolute inset-0 bg-[radial-gradient(#334155_1px,transparent_1px)] [background-size:24px_24px] opacity-25 pointer-events-none" />

          {/* Map Top Bar */}
          <div className="relative z-10 flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 text-xs text-slate-400 flex-wrap">
              <Compass className="w-4 h-4 text-emerald-400 animate-spin-slow" />
              <span className="font-semibold text-slate-300">Central WAN Telemetry Grid</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[11px] border border-amber-500/30 flex items-center gap-1">
                <span>🏢</span> Head Office: Jeddah
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm" /> Connected POS
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> Jeddah Core Fiber
              </span>
            </div>
          </div>

          {/* SVG Map of Saudi Arabia */}
          <div className="relative w-full aspect-[4/3] max-h-[520px]">
            <svg
              viewBox="0 0 800 620"
              className="w-full h-full select-none"
              style={{ filter: 'drop-shadow(0 10px 25px rgba(0, 0, 0, 0.4))' }}
            >
              <defs>
                {/* Gradient for KSA landmass */}
                <linearGradient id="ksaGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#1e293b" />
                  <stop offset="50%" stopColor="#0f172a" />
                  <stop offset="100%" stopColor="#020617" />
                </linearGradient>

                {/* Fiber line glow */}
                <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3" result="glow" />
                  <feComposite in="SourceGraphic" in2="glow" operator="over" />
                </filter>
              </defs>

              {/* Simplified Kingdom of Saudi Arabia boundary path */}
              <path
                d="M 120 130 
                   Q 150 110, 200 105 
                   L 320 100 
                   Q 390 140, 460 170 
                   L 550 200 
                   Q 640 215, 680 250 
                   L 710 320 
                   Q 720 380, 680 430 
                   L 600 480 
                   Q 510 520, 420 560 
                   L 330 550 
                   Q 290 510, 280 460 
                   L 230 400 
                   Q 210 360, 220 310 
                   L 170 240 
                   Q 130 190, 120 130 Z"
                fill="url(#ksaGradient)"
                stroke="#334155"
                strokeWidth="2.5"
                className="transition-colors duration-300"
              />

              {/* Red Sea label */}
              <text x="120" y="420" fill="#475569" fontSize="12" fontStyle="italic" opacity="0.6">
                Red Sea (البحر الأحمر)
              </text>

              {/* Arabian Gulf label */}
              <text x="630" y="190" fill="#475569" fontSize="12" fontStyle="italic" opacity="0.6">
                Arabian Gulf (الخليج العربي)
              </text>

              {/* Fiber Backbone Connections Radiating from JEDDAH HEAD OFFICE */}
              <g strokeWidth="1.6" opacity="0.65">
                {KSA_GEO_PINS.filter((p) => p.id !== 'jeddah').map((pin) => {
                  const jeddahPin = KSA_GEO_PINS.find((p) => p.id === 'jeddah') || { x: 220, y: 345 };
                  return (
                    <g key={`backbone-from-jeddah-${pin.id}`}>
                      {/* Ambient glow beam */}
                      <line
                        x1={jeddahPin.x}
                        y1={jeddahPin.y}
                        x2={pin.x}
                        y2={pin.y}
                        stroke="#0284c7"
                        strokeWidth="2.5"
                        strokeDasharray="6,4"
                        opacity="0.3"
                      />
                      {/* Active transmission line */}
                      <line
                        x1={jeddahPin.x}
                        y1={jeddahPin.y}
                        x2={pin.x}
                        y2={pin.y}
                        stroke="#38bdf8"
                        strokeWidth="1.6"
                        strokeDasharray="4,4"
                        opacity="0.85"
                      />
                    </g>
                  );
                })}
              </g>

              {/* City Geo Pins */}
              {KSA_GEO_PINS.map((pin) => {
                const stats = getCityStats(pin.id);
                const isHovered = hoveredCity?.id === pin.id;
                const isSelected = activePin === pin.id || selectedCity.toLowerCase() === pin.nameEn.toLowerCase();

                return (
                  <g
                    key={pin.id}
                    className="cursor-pointer transition-transform duration-200"
                    transform={`translate(${pin.x}, ${pin.y})`}
                    onClick={() => {
                      setActivePin(pin.id);
                      onSelectCity(pin.nameEn);
                    }}
                    onMouseEnter={() => setHoveredCity(pin)}
                    onMouseLeave={() => setHoveredCity(null)}
                  >
                    {/* Head Office (HQ) Crown Badge */}
                    {pin.isHQ && (
                      <g transform="translate(-16, -26)">
                        <rect
                          width="32"
                          height="13.5"
                          rx="3.5"
                          fill="#d97706"
                          stroke="#fef08a"
                          strokeWidth="1.2"
                          filter="url(#glow)"
                        />
                        <text
                          x="16"
                          y="9.5"
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="8.5"
                          fontWeight="bold"
                          letterSpacing="0.8"
                        >
                          HQ
                        </text>
                      </g>
                    )}

                    {/* Pulsing Beacon Ring if Active */}
                    {stats.hasBranches && (
                      <circle
                        r={isSelected ? '22' : '15'}
                        fill="none"
                        stroke={pin.isHQ ? '#f59e0b' : stats.isOnline ? '#10b981' : '#f59e0b'}
                        strokeWidth="1.5"
                        opacity="0.7"
                        className="animate-ping"
                      />
                    )}

                    {/* Outer Pin Body */}
                    <circle
                      r={pin.isHQ ? (isSelected ? '16' : '13') : (isSelected ? '14' : isHovered ? '12' : '9')}
                      fill={pin.isHQ ? '#042f2e' : stats.hasBranches ? (isSelected ? '#6366f1' : '#0f172a') : '#1e293b'}
                      stroke={pin.isHQ ? '#fbbf24' : stats.hasBranches ? (stats.isOnline ? '#10b981' : '#f59e0b') : '#475569'}
                      strokeWidth={pin.isHQ ? '2.8' : isSelected ? '3' : '2'}
                      filter="url(#glow)"
                    />

                    {/* Inner Core Dot */}
                    <circle
                      r={pin.isHQ ? '6' : isSelected ? '6' : '4'}
                      fill={pin.isHQ ? '#f59e0b' : stats.hasBranches ? (stats.isOnline ? '#34d399' : '#fbbf24') : '#64748b'}
                    />

                    {/* City Label */}
                    <text
                      x={pin.labelDx ?? 0}
                      y={pin.labelDy !== undefined ? pin.labelDy : (pin.y > 470 ? -16 : 22)}
                      textAnchor={pin.labelAnchor ?? 'middle'}
                      fill={pin.isHQ ? '#fde047' : isSelected ? '#ffffff' : stats.hasBranches ? '#e2e8f0' : '#64748b'}
                      fontSize={pin.isHQ ? '12' : isSelected ? '12' : '11'}
                      fontWeight={pin.isHQ || isSelected ? 'bold' : 'normal'}
                      className="drop-shadow-md pointer-events-none"
                    >
                      {pin.emoji} {pin.nameEn} {pin.isHQ ? '(Head Office)' : ''}
                    </text>

                    {/* Branch Count Badge if has branches */}
                    {stats.hasBranches && (
                      <g transform="translate(10, -12)">
                        <rect
                          width="16"
                          height="14"
                          rx="4"
                          fill="#4338ca"
                          stroke="#818cf8"
                          strokeWidth="1"
                        />
                        <text
                          x="8"
                          y="10.5"
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="9"
                          fontWeight="bold"
                        >
                          {stats.branchesCount}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Quick interactive hint */}
          <div className="relative z-10 mt-3 pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>💡 Click on any green beacon (Makkah, Madinah, Jeddah, Riyadh, Taif, Abha) to inspect.</span>
            <span>Target: Multi-branch Saudi scale (150+ nodes)</span>
          </div>
        </div>

        {/* Side Inspector Panel for Selected / Hovered City */}
        <div className="lg:col-span-4 space-y-4">
          {(() => {
            const currentPin = selectedPinDetails || hoveredCity || KSA_GEO_PINS[0]; // default Jeddah (Head Office)
            const stats = getCityStats(currentPin.id);

            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
                {/* City Header */}
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                        {currentPin.region}
                      </span>
                      {currentPin.isHQ && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
                          <span>👑</span> Head Office (المقر الرئيسي)
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 mt-0.5">
                      <span>{currentPin.emoji}</span>
                      <span>{currentPin.nameEn}</span>
                      {currentPin.isHQ && (
                        <span className="text-xs px-1.5 py-0.2 rounded bg-amber-500 text-white font-extrabold">HQ</span>
                      )}
                      <span className="text-sm font-normal text-slate-500">({currentPin.nameAr})</span>
                    </h3>
                  </div>
                  <span
                    className={`text-xs px-2.5 py-1 rounded-full font-semibold border ${
                      currentPin.isHQ
                        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                        : stats.hasBranches
                        ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {currentPin.isHQ ? 'Corporate HQ & NOC' : stats.hasBranches ? 'Operational Hub' : 'Coverage Planned'}
                  </span>
                </div>

                {/* City Hardware Metrics */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                    <span className="text-slate-400 block text-[11px]">Assigned Branches</span>
                    <span className="text-base font-bold text-slate-900 dark:text-white">
                      {stats.branchesCount} {stats.branchesCount === 1 ? 'Site' : 'Sites'}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                    <span className="text-slate-400 block text-[11px]">Monitored Printers</span>
                    <span className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                      {stats.connectedPrinters} Online
                    </span>
                  </div>
                </div>

                {/* Network & ISP Telemetry */}
                {(() => {
                  const netBranches = networkFleetByCity.get(currentPin.id.toLowerCase()) || [];
                  const cityPings = netBranches
                    .map((nb) => nb.ping_ms)
                    .filter((p): p is number => typeof p === 'number' && Number.isFinite(p));
                  const cityAvgPing =
                    cityPings.length > 0
                      ? `${(cityPings.reduce((s, p) => s + p, 0) / cityPings.length).toFixed(1)} ms`
                      : 'Pending Probe';
                  const operatorsSummary = Array.from(
                    new Set(netBranches.map((nb) => nb.operator).filter(Boolean))
                  ).join(' / ');

                  return (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-1.5">
                          <Wifi className="w-3.5 h-3.5 text-indigo-500" /> Primary WAN ISP
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {operatorsSummary || currentPin.ispDefault}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                        <span>Measured Latency</span>
                        <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                          {cityAvgPing}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                        <span>Print Spooler</span>
                        <span
                          className={`font-bold ${
                            stats.isOnline
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {stats.isOnline ? 'spoolsv.exe Online' : 'Agent Offline'}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* Branch Network Hardware & SIM Quick Card */}
                {(() => {
                  const netBranches = networkFleetByCity.get(currentPin.id.toLowerCase()) || [];
                  const rutx = netBranches.filter((nb) => nb.router_model === 'RUTX50').length;
                  const zte = netBranches.filter((nb) => nb.router_model === 'ZTE').length;
                  const huawei = netBranches.filter((nb) => nb.router_model === 'HUAWEI').length;
                  const fiber = netBranches.filter((nb) => nb.router_model === 'FIBER').length;

                  if (netBranches.length === 0) return null;

                  return (
                    <div className="p-3 rounded-xl bg-indigo-500/5 border border-indigo-500/15 space-y-2 text-xs">
                      <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300 font-bold">
                        <span className="flex items-center gap-1.5">
                          <Radio className="w-3.5 h-3.5 text-indigo-500" />
                          <span>SIM & Router Fleet ({netBranches.length})</span>
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10">
                          {currentPin.nameEn}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {rutx > 0 && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                            {rutx} RUTX50 5G
                          </span>
                        )}
                        {zte > 0 && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                            {zte} ZTE Routers
                          </span>
                        )}
                        {huawei > 0 && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                            {huawei} HUAWEI
                          </span>
                        )}
                        {fiber > 0 && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            {fiber} Fiber Lines
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Branches in this City List */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Branches in {currentPin.nameEn} ({stats.branches.length})
                  </div>

                  {stats.branches.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                      No physical branch registered in this city yet.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {stats.branches.map((b) => {
                        const bPrinters = printersByBranch.get(b.id) || [];
                        return (
                          <div
                            key={b.id}
                            onClick={() => onSelectBranch(b.id)}
                            className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 cursor-pointer transition-all hover:shadow-xs group"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-xs text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                                {b.name}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                {b.branch_code}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                              <span className="flex items-center gap-1">
                                <Printer className="w-3 h-3 text-slate-400" />
                                {bPrinters.length} {bPrinters.length === 1 ? 'Printer' : 'Printers'}
                              </span>
                              <div className="flex items-center gap-2">
                                {bPrinters.length > 0 && onRestartSpooler && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onRestartSpooler(bPrinters[0]);
                                    }}
                                    title="Restart Windows Print Spooler (spoolsv.exe)"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 font-semibold text-[10px] border border-indigo-200 dark:border-indigo-800 transition-colors"
                                  >
                                    <RotateCw className="w-2.5 h-2.5" />
                                    <span>Restart Spooler</span>
                                  </button>
                                )}
                                <span
                                  className={`flex items-center gap-1 font-medium ${
                                    b.agent_status === 'online'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      b.agent_status === 'online' ? 'bg-emerald-500' : 'bg-amber-500'
                                    }`}
                                  />
                                  {b.agent_status === 'online' ? 'Online' : 'Offline'}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Action button to switch view */}
                <button
                  type="button"
                  onClick={() => {
                    onSelectCity(currentPin.nameEn);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors flex items-center justify-center gap-2"
                >
                  <span>Filter All Printers for {currentPin.nameEn}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      {/* 3. Regional Grid Cards (All Saudi Hubs) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Saudi Regional Branch Hubs (توزيع الفروع حسب المناطق)
          </h3>
          <span className="text-xs text-slate-400">Click any card to isolate city</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {KSA_GEO_PINS.filter((p) => getCityStats(p.id).hasBranches).map((pin) => {
            const stats = getCityStats(pin.id);
            const isSelected = selectedCity.toLowerCase() === pin.nameEn.toLowerCase();

            return (
              <div
                key={pin.id}
                onClick={() => onSelectCity(pin.nameEn)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-500 shadow-md ring-2 ring-indigo-500/20'
                    : pin.isHQ
                    ? 'border-amber-400/80 dark:border-amber-600/80 bg-gradient-to-br from-amber-50/40 via-white to-amber-50/10 dark:from-amber-950/20 dark:via-slate-900 dark:to-amber-950/10 shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-xs'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="text-2xl">{pin.emoji}</span>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {pin.nameEn}
                        </h4>
                        {pin.isHQ && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-extrabold uppercase bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-800">
                            HQ
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {pin.nameAr} • {pin.region}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                    {stats.branchesCount}
                  </span>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <Printer className="w-3.5 h-3.5 text-indigo-500" />
                    <strong>{stats.totalPrinters}</strong> Printers
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {stats.connectedPrinters} Connected
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
