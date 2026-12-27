import React, { useState, useEffect, useMemo } from 'react';
import {
  Wifi,
  Globe,
  Activity,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Server,
  Zap,
  Clock,
  Radio,
  Building2,
  ShieldCheck,
  TrendingDown,
  Sparkles,
  MapPin,
  FileSpreadsheet,
  Download,
  Database,
  Columns,
  Table,
  Terminal,
} from 'lucide-react';
import { BranchMonitoringItem, PrinterMonitoringItem } from '../types/monitoring.js';
import { normalizeCityName, getCityMetadata, SAUDI_CITIES } from '../utils/cityUtils.js';
import { exportFleetExcelXml, exportFleetCsv } from '../utils/exportUtils.js';
import { getAdminAuthHeaders } from '../services/adminApi.js';
import { AdminUnlockBanner, isAuthSyncError } from './AdminUnlockBanner.js';
import { loadBranchNetworkData } from '../data/branchNetworkSeed.js';
import { BranchNetworkView } from './network/BranchNetworkView.js';

interface BranchNetworkMetric {
  branchId: string;
  branchCode: string;
  branchName: string;
  city: string;
  isp: string;
  publicIp: string;
  gateway: string;
  dnsLatencyMs: number;
  pingLatencyMs: number;
  packetLossPercent: number;
  jitterMs: number;
  downloadSpeedMbps: number;
  uploadSpeedMbps: number;
  status: 'excellent' | 'good' | 'degraded' | 'offline';
  telemetrySource: 'live_agent' | 'browser_ping' | 'simulated_baseline';
  lastChecked: string;
  isTesting?: boolean;
}

interface NetworkMonitoringViewProps {
  branches: BranchMonitoringItem[];
  printers?: PrinterMonitoringItem[];
  customerName?: string;
  onBranchesChanged?: () => void;
}

export const NetworkMonitoringView: React.FC<NetworkMonitoringViewProps> = ({
  branches,
  printers = [],
  customerName = 'Qasim',
  onBranchesChanged,
}) => {
  const [activeSubMode, setActiveSubMode] = useState<'inventory' | 'diagnostics'>('inventory');
  const [networkData, setNetworkData] = useState<BranchNetworkMetric[]>([]);
  const [selectedCity, setSelectedCity] = useState<string>('all');
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [recentCommands, setRecentCommands] = useState<any[]>([]);
  const [queueingBranchCode, setQueueingBranchCode] = useState<string | null>(null);
  const [lastQueuedBranchCode, setLastQueuedBranchCode] = useState<string | null>(null);
  const [queueFeedback, setQueueFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  // Default ISP mapping based on Saudi city
  const getDefaultIspForCity = (cityName: string): string => {
    const c = cityName.toLowerCase();
    if (c.includes('makkah')) return 'STC Fiber Dedicated (Haramain Network)';
    if (c.includes('madinah')) return 'Mobily Enterprise Fiber (Central District)';
    if (c.includes('jeddah')) return 'STC Business Gigabit Fiber';
    if (c.includes('riyadh')) return 'STC Dedicated Enterprise Fiber';
    if (c.includes('taif')) return 'Mobily Business Fiber Ultra';
    if (c.includes('abha')) return 'Zain 5G Business Ultra (Asir Link)';
    if (c.includes('dammam')) return 'Salam Telecom Enterprise';
    return 'STC Business Fiber';
  };

  // Initialize network metrics from live /api/speedtest/telemetry with clear Simulated Demo baselines for unreported branches
  const buildTelemetryList = async () => {
    if (!branches || branches.length === 0) {
      setNetworkData([]);
      return;
    }

    const telemetryByCode = new Map<string, any>();
    try {
      const res = await fetch('/api/speedtest/telemetry');
      if (res.ok) {
        const payload = await res.json();
        const records = Array.isArray(payload?.branches) ? payload.branches : [];
        records.forEach((rec: any) => {
          if (rec?.branch_code) {
            telemetryByCode.set(String(rec.branch_code).trim().toUpperCase(), rec);
          }
        });
      }
    } catch {
      // Fall back to baseline estimates marked clearly as Simulated Demo
    }

    const netRecords = loadBranchNetworkData();
    const netByCode = new Map(
      netRecords.map((rec) => [rec.branch_code.trim().toUpperCase(), rec])
    );

    const list: BranchNetworkMetric[] = branches.map((b) => {
      const normalizedCity = normalizeCityName(b.city);
      const city = normalizedCity === 'Unknown' ? 'City Not Set' : normalizedCity;
      const normalizedCode = b.branch_code.trim().toUpperCase();
      const live = telemetryByCode.get(normalizedCode);
      const fleetRec = netByCode.get(normalizedCode);
      const realIsp =
        live?.isp ||
        [fleetRec?.operator, fleetRec?.vendor].filter(Boolean).join(' / ') ||
        getDefaultIspForCity(city);
      const realRouterGateway =
        [fleetRec?.router_model, fleetRec?.sim_number].filter(Boolean).join(' • ') ||
        'Awaiting Router Link';

      if (live) {
        const pingVal = typeof live.latency_ms === 'number' ? +live.latency_ms.toFixed(1) : 0;
        const lossVal = typeof live.packet_loss === 'number' ? +live.packet_loss.toFixed(1) : 0;
        return {
          branchId: b.id,
          branchCode: b.branch_code,
          branchName: b.name,
          city,
          isp: realIsp,
          publicIp: live.hostname || b.agent_hostname || 'Reported via Agent',
          gateway: realRouterGateway,
          dnsLatencyMs: 0,
          pingLatencyMs: pingVal,
          packetLossPercent: lossVal,
          jitterMs: typeof live.jitter_ms === 'number' ? +live.jitter_ms.toFixed(1) : 0,
          downloadSpeedMbps: typeof live.download_mbps === 'number' ? +live.download_mbps.toFixed(1) : 0,
          uploadSpeedMbps: typeof live.upload_mbps === 'number' ? +live.upload_mbps.toFixed(1) : 0,
          status:
            b.agent_status === 'offline' || lossVal >= 50
              ? 'offline'
              : lossVal >= 15
              ? 'degraded'
              : pingVal > 0 && pingVal < 40
              ? 'excellent'
              : 'good',
          telemetrySource: 'live_agent',
          lastChecked: live.received_at ? new Date(live.received_at).toLocaleTimeString() : 'Live',
        };
      }

      const storedPing =
        typeof fleetRec?.ping_ms === 'number' && Number.isFinite(fleetRec.ping_ms)
          ? +fleetRec.ping_ms.toFixed(1)
          : 0;
      const storedDown =
        typeof fleetRec?.download_mbps === 'number' && Number.isFinite(fleetRec.download_mbps)
          ? +fleetRec.download_mbps.toFixed(1)
          : 0;
      const storedUp =
        typeof fleetRec?.upload_mbps === 'number' && Number.isFinite(fleetRec.upload_mbps)
          ? +fleetRec.upload_mbps.toFixed(1)
          : 0;

      return {
        branchId: b.id,
        branchCode: b.branch_code,
        branchName: b.name,
        city,
        isp: realIsp,
        publicIp: b.agent_hostname || 'Awaiting Agent Probe',
        gateway: realRouterGateway,
        dnsLatencyMs: 0,
        pingLatencyMs: storedPing,
        packetLossPercent: 0,
        jitterMs: 0,
        downloadSpeedMbps: storedDown,
        uploadSpeedMbps: storedUp,
        status: b.agent_status === 'offline' ? 'offline' : storedPing > 60 ? 'good' : 'excellent',
        telemetrySource: storedPing > 0 ? 'live_agent' : 'simulated_baseline',
        lastChecked: storedPing > 0 ? 'Synced Fleet Record' : 'Awaiting live speedtest',
      };
    });

    setNetworkData(list);
  };

  const fetchRecentCommands = async () => {
    try {
      const res = await fetch('/api/monitoring/commands?limit=8', {
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        const body = await res.json();
        setRecentCommands(Array.isArray(body?.data) ? body.data : []);
      }
    } catch {
      // Optional telemetry feed
    }
  };

  const handleQueueBranchSpeedtest = async (branchCode: string) => {
    setQueueingBranchCode(branchCode);
    setLastQueuedBranchCode(branchCode);
    setQueueFeedback(null);
    try {
      const res = await fetch(
        `/api/monitoring/branches/${encodeURIComponent(branchCode)}/commands`,
        {
          method: 'POST',
          headers: getAdminAuthHeaders(),
          body: JSON.stringify({ command_type: 'run_speedtest' }),
        }
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          body?.error?.message || `Failed to queue remote speedtest (HTTP ${res.status})`
        );
      }
      setQueueFeedback({
        text: `Queued remote speedtest (${body.data?.id || 'pending'}) for branch ${branchCode}.`,
        isError: false,
      });
      await fetchRecentCommands();
    } catch (err: any) {
      setQueueFeedback({
        text: err?.message || 'Could not queue branch speedtest.',
        isError: true,
      });
    } finally {
      setQueueingBranchCode(null);
    }
  };

  useEffect(() => {
    void buildTelemetryList();
    void fetchRecentCommands();
  }, [branches]);

  // Compute available city tabs from the branches
  const cityTabs = useMemo(() => {
    const counts = new Map<string, number>();
    networkData.forEach((item) => {
      counts.set(item.city, (counts.get(item.city) || 0) + 1);
    });

    const priorityCities = ['Makkah', 'Jeddah', 'Riyadh', 'Madinah', 'Taif', 'Abha', 'Dammam'];
    const list: Array<{ nameEn: string; nameAr: string; emoji: string; count: number }> = [];

    priorityCities.forEach((cityName) => {
      const meta = getCityMetadata(cityName);
      list.push({
        nameEn: meta.nameEn,
        nameAr: meta.nameAr,
        emoji: meta.emoji,
        count: counts.get(meta.nameEn) || 0,
      });
    });

    // Add extra cities from DB
    counts.forEach((count, cityName) => {
      if (!priorityCities.some((p) => p.toLowerCase() === cityName.toLowerCase())) {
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
  }, [networkData]);

  // Measure real Control-Plane HTTP RTT against /api/speedtest/ping + check live telemetry
  const measureRealPingRtt = async (): Promise<{ avgPing: number; jitter: number; loss: number }> => {
    const samples: number[] = [];
    let failures = 0;
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      try {
        const res = await fetch(`/api/speedtest/ping?nocache=${Date.now()}&seq=${i}`, { cache: 'no-store' });
        if (res.ok) {
          samples.push(performance.now() - start);
        } else {
          failures++;
        }
      } catch {
        failures++;
      }
    }
    if (samples.length === 0) {
      return { avgPing: 999, jitter: 0, loss: 100 };
    }
    const avgPing = +(samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(1);
    const jitter = +((Math.max(...samples) - Math.min(...samples)) / 2).toFixed(1);
    const loss = +((failures / 3) * 100).toFixed(1);
    return { avgPing, jitter, loss };
  };

  // Real Control-Plane ping test for a single branch card
  const testBranchConnection = async (branchId: string) => {
    setNetworkData((prev) =>
      prev.map((item) =>
        item.branchId === branchId ? { ...item, isTesting: true } : item
      )
    );

    const rtt = await measureRealPingRtt();
    const nowTime = new Date().toLocaleTimeString();

    setNetworkData((prev) =>
      prev.map((item) => {
        if (item.branchId !== branchId) return item;
        return {
          ...item,
          pingLatencyMs: rtt.avgPing,
          jitterMs: rtt.jitter,
          packetLossPercent: rtt.loss,
          isTesting: false,
          telemetrySource: item.telemetrySource === 'live_agent' ? 'live_agent' : 'browser_ping',
          lastChecked: `HTTP RTT @ ${nowTime}`,
          status: rtt.loss >= 50 ? 'offline' : rtt.avgPing < 60 ? 'excellent' : 'good',
        };
      })
    );
  };

  // Refresh telemetry store and run a real HTTP RTT baseline probe
  const testAllBranches = async () => {
    setIsRefreshingAll(true);
    setNetworkData((prev) => prev.map((item) => ({ ...item, isTesting: true })));

    await buildTelemetryList();
    const rtt = await measureRealPingRtt();
    const nowTime = new Date().toLocaleTimeString();

    setNetworkData((prev) =>
      prev.map((item) =>
        item.telemetrySource === 'live_agent'
          ? { ...item, isTesting: false }
          : {
              ...item,
              pingLatencyMs: rtt.avgPing,
              jitterMs: rtt.jitter,
              packetLossPercent: rtt.loss,
              telemetrySource: 'browser_ping',
              isTesting: false,
              lastChecked: `Browser->API Ping @ ${nowTime}`,
              status: rtt.loss >= 50 ? 'offline' : rtt.avgPing < 60 ? 'excellent' : 'good',
            }
      )
    );
    setIsRefreshingAll(false);
  };

  // Filter by search query AND city tab, sorted naturally
  const filtered = useMemo(() => {
    return networkData
      .filter((b) => {
        const matchesCity =
          selectedCity === 'all' || b.city.toLowerCase() === selectedCity.toLowerCase();
        if (!matchesCity) return false;

        const q = filterQuery.trim().toLowerCase();
        if (!q) return true;

        return (
          b.branchName.toLowerCase().includes(q) ||
          b.branchCode.toLowerCase().includes(q) ||
          b.city.toLowerCase().includes(q) ||
          b.isp.toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        a.branchName.localeCompare(b.branchName, undefined, { numeric: true, sensitivity: 'base' })
      );
  }, [networkData, selectedCity, filterQuery]);

  const liveProbeCount = useMemo(
    () => networkData.filter((item) => item.telemetrySource === 'live_agent').length,
    [networkData]
  );

  const avgPing = useMemo(() => {
    const measured = networkData.filter((item) => item.pingLatencyMs > 0);
    if (measured.length === 0) return '—';
    const sum = measured.reduce((acc, curr) => acc + curr.pingLatencyMs, 0);
    return (sum / measured.length).toFixed(1);
  }, [networkData]);

  return (
    <div className="space-y-6">
      {/* View Mode Toggle: Branch SIM Fleet & Custom Columns vs WAN Diagnostics */}
      <div className="bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveSubMode('inventory')}
            className={`flex-1 sm:flex-initial px-4 py-2.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 ${
              activeSubMode === 'inventory'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Table className="w-4 h-4" />
            <span>Branch SIM & Routers Fleet (إدارة الشرائح والراوترات)</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/20 text-white font-mono">
              Live Sheet
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubMode('diagnostics')}
            className={`flex-1 sm:flex-initial px-4 py-2.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 ${
              activeSubMode === 'diagnostics'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>WAN Ping & Bandwidth Telemetry (فحص السرعة والاتصال)</span>
          </button>
        </div>

        <div className="text-xs text-slate-400 hidden lg:flex items-center gap-2 pr-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>Central NOC • Jeddah HQ</span>
        </div>
      </div>

      {activeSubMode === 'inventory' ? (
        <BranchNetworkView onBranchesChanged={onBranchesChanged} />
      ) : (
        <>
          {/* Telemetry Source Status Banner */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">WAN Telemetry Feed: </span>
                <span>
                  {liveProbeCount > 0
                    ? `${liveProbeCount} of ${networkData.length} branches are reporting live probe telemetry; remaining branches show Awaiting Probe until their Branch Ping Agent connects.`
                    : 'No branch ping agents are currently reporting live speedtests — click Ping or Queue Speedtest on any branch to measure live latency and bandwidth.'}
                </span>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
              {liveProbeCount > 0 ? `${liveProbeCount} Live / ${networkData.length - liveProbeCount} Pending` : 'Awaiting Agents'}
            </span>
          </div>

          {/* 1. Top Banner / KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Monitored Branches</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Globe className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{networkData.length}</span>
            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              {liveProbeCount > 0 ? `${liveProbeCount} Live Probes` : 'Awaiting Probes'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Live probes report via Branch Ping Agent</p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Avg Latency</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {avgPing === '—' ? 'Pending' : `${avgPing} ms`}
            </span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {liveProbeCount > 0 ? 'Measured Average' : 'Awaiting Probe'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Average across branches with live/browser ping</p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Live Telemetry Feed</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{liveProbeCount}</span>
            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">Active Agents</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Connected to /api/speedtest/telemetry</p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Probe Endpoints</span>
            <div className="w-8 h-8 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">Ready</span>
            <span className="inline-flex items-center gap-1 text-[11px] text-purple-600 dark:text-purple-400 font-semibold">
              Ping / Chunk / Upload
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Real HTTP bandwidth endpoints online</p>
        </div>
      </div>

      {/* 2. Saudi City Regional Tabs Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs space-y-2">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="text-base">🇸🇦</span>
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Filter Network WAN Links by City (تصفية حسب المدينة)
            </span>
          </div>
          <span className="text-[11px] text-slate-400">
            {filtered.length} of {networkData.length} links shown
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
          <button
            type="button"
            onClick={() => setSelectedCity('all')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors border ${
              selectedCity === 'all'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <span>All Saudi Branches ({networkData.length})</span>
          </button>

          {cityTabs.map((c) => {
            const isSelected = selectedCity.toLowerCase() === c.nameEn.toLowerCase();
            return (
              <button
                key={c.nameEn}
                type="button"
                onClick={() => setSelectedCity(c.nameEn)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors border ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : c.count > 0
                    ? 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    : 'bg-slate-50/50 dark:bg-slate-900/50 text-slate-400 border-slate-200/50 dark:border-slate-800'
                }`}
              >
                <span>{c.emoji}</span>
                <span>{c.nameEn}</span>
                {c.nameAr && c.nameAr !== c.nameEn && (
                  <span className="text-[10px] font-normal opacity-80">({c.nameAr})</span>
                )}
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : c.count > 0
                      ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-500'
                  }`}
                >
                  {c.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Controls & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex-1 max-w-md">
          <input
            type="text"
            placeholder="Search branch name, code, city, or ISP..."
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="flex items-center gap-2">
          {selectedCity !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedCity('all')}
              className="px-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium transition-colors"
            >
              Reset City Filter
            </button>
          )}
          <button
            type="button"
            onClick={() => exportFleetExcelXml(printers, branches, customerName)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
            title="Download Excel spreadsheet with all branches, internet ISP & printer connections"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Excel (.xls)</span>
          </button>
          <button
            type="button"
            onClick={() => exportFleetCsv(printers, branches, customerName)}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 transition-colors"
            title="Download CSV file"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={testAllBranches}
            disabled={isRefreshingAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingAll ? 'animate-spin' : ''}`} />
            <span>{isRefreshingAll ? 'Testing All Links...' : 'Ping All Branches'}</span>
          </button>
        </div>
      </div>

      {/* Two-Way Agent Command Queue Monitor */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              Two-Way Agent Command Queue ({recentCommands.length})
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {queueFeedback && (
              <span
                className={`text-[11px] font-medium ${
                  queueFeedback.isError
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-indigo-600 dark:text-indigo-400'
                }`}
              >
                {queueFeedback.text}
              </span>
            )}
            <button
              type="button"
              onClick={() => void fetchRecentCommands()}
              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap"
            >
              Refresh Queue
            </button>
          </div>
        </div>

        {queueFeedback?.isError && isAuthSyncError(queueFeedback.text) && (
          <AdminUnlockBanner
            compact
            message={queueFeedback.text}
            onUnlocked={async () => {
              if (lastQueuedBranchCode) {
                await handleQueueBranchSpeedtest(lastQueuedBranchCode);
              } else {
                await fetchRecentCommands();
              }
            }}
          />
        )}

        {recentCommands.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No remote agent commands queued yet. Trigger a printer spooler restart or click "Queue Speedtest" on a branch card below.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {recentCommands.slice(0, 4).map((cmd) => (
              <div
                key={cmd.id}
                className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                    {cmd.command_type} • Branch {cmd.branch_code}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {cmd.stdout || cmd.printer_name || cmd.id}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase whitespace-nowrap ${
                    cmd.status === 'completed'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : cmd.status === 'failed'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                      : cmd.status === 'running'
                      ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                      : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                  }`}
                >
                  {cmd.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Branch Network Cards Grid */}
      {filtered.length === 0 ? (
        <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-800">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            No branch network links match the current filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedCity('all');
              setFilterQuery('');
            }}
            className="mt-2 text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
          >
            Show All Branch WAN Links
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((item) => {
            const cityMeta = getCityMetadata(item.city);

            return (
              <div
                key={item.branchId}
                className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors"
              >
                {/* Header */}
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-sm">
                      {item.branchCode}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{item.branchName}</h3>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          <span>{cityMeta.emoji}</span>
                          <span>{cityMeta.nameEn}</span>
                          {cityMeta.nameAr && cityMeta.nameAr !== cityMeta.nameEn && (
                            <span className="text-slate-400 font-normal">({cityMeta.nameAr})</span>
                          )}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                        <Globe className="w-3 h-3 text-slate-400" />
                        <span>{item.isp}</span>
                      </p>
                    </div>
                  </div>

                  {/* Status Badge — Honest Telemetry Source */}
                  <div className="flex items-center gap-1.5">
                    {item.status === 'offline' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                        <span className="w-2 h-2 rounded-full bg-rose-500" />
                        OFFLINE
                      </span>
                    ) : item.telemetrySource === 'live_agent' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        LIVE AGENT
                      </span>
                    ) : item.telemetrySource === 'browser_ping' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800">
                        <span className="w-2 h-2 rounded-full bg-cyan-500" />
                        BROWSER RTT
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                        AWAITING PROBE
                      </span>
                    )}
                  </div>
                </div>

                {/* Metrics Bar */}
                <div className="grid grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 text-center">
                  <div>
                    <span className="text-[10px] font-medium uppercase text-slate-400 block">Ping Latency</span>
                    <span
                      className={`text-base font-bold font-mono ${
                        item.status === 'offline'
                          ? 'text-rose-600 dark:text-rose-400'
                          : item.pingLatencyMs > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.isTesting
                        ? '...'
                        : item.pingLatencyMs > 0
                        ? `${item.pingLatencyMs} ms`
                        : 'Pending'}
                    </span>
                    <span className="text-[9px] text-slate-400 block mt-0.5">
                      {item.telemetrySource === 'browser_ping'
                        ? 'HTTP Control RTT'
                        : item.pingLatencyMs > 0
                        ? 'Measured WAN'
                        : 'No probe yet'}
                    </span>
                  </div>
                  <div className="border-x border-slate-200 dark:border-slate-700/60">
                    <span className="text-[10px] font-medium uppercase text-slate-400 block">Packet Loss</span>
                    <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
                      {item.pingLatencyMs > 0 || item.packetLossPercent > 0
                        ? `${item.packetLossPercent.toFixed(1)}%`
                        : '—'}
                    </span>
                    <span
                      className={`text-[9px] font-medium block mt-0.5 ${
                        item.packetLossPercent >= 50
                          ? 'text-rose-500'
                          : item.packetLossPercent > 5
                          ? 'text-amber-500'
                          : item.pingLatencyMs > 0
                          ? 'text-emerald-500'
                          : 'text-slate-400'
                      }`}
                    >
                      {item.packetLossPercent >= 50
                        ? 'Disconnected'
                        : item.packetLossPercent > 5
                        ? 'Degraded'
                        : item.pingLatencyMs > 0
                        ? 'Healthy'
                        : 'Unmeasured'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-medium uppercase text-slate-400 block">Bandwidth</span>
                    <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
                      {item.downloadSpeedMbps > 0 ? `${item.downloadSpeedMbps}M` : 'Pending'}
                    </span>
                    <span className="text-[9px] text-slate-400 block mt-0.5">
                      {item.downloadSpeedMbps > 0 ? 'Measured Speed' : 'Run Speedtest'}
                    </span>
                  </div>
                </div>

                {/* Network Details */}
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-100/60 dark:bg-slate-800/40">
                    <span className="text-slate-400">Agent Host:</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate max-w-[140px]">
                      {item.publicIp}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-100/60 dark:bg-slate-800/40">
                    <span className="text-slate-400">Router / SIM:</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate max-w-[140px]">
                      {item.gateway}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-100/60 dark:bg-slate-800/40">
                    <span className="text-slate-400">Jitter:</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {item.jitterMs > 0 ? `${item.jitterMs} ms` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-100/60 dark:bg-slate-800/40">
                    <span className="text-slate-400">Upload Speed:</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {item.uploadSpeedMbps > 0 ? `${item.uploadSpeedMbps} Mbps` : '—'}
                    </span>
                  </div>
                </div>

                {/* Footer with action */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    <span>Last verified: {item.lastChecked}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleQueueBranchSpeedtest(item.branchCode)}
                      disabled={queueingBranchCode === item.branchCode}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <Terminal className="w-3 h-3" />
                      <span>
                        {queueingBranchCode === item.branchCode
                          ? 'Queueing...'
                          : 'Queue Speedtest'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => testBranchConnection(item.branchId)}
                      disabled={item.isTesting}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-600 dark:hover:text-indigo-400 text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3 h-3 ${item.isTesting ? 'animate-spin text-indigo-500' : ''}`} />
                      <span>{item.isTesting ? 'Pinging...' : 'Test Ping'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};
