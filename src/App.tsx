/**
 * Centralized Printer Monitoring System — Operations Console
 * 
 * Phase 4 Part 2: Branch & Printer Monitoring Interface.
 * Powered strictly by real PostgreSQL / Supabase telemetry via the Control Plane API.
 * Never invents mock printers or hardcoded branch collections.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Printer,
  Activity,
  Building2,
  RefreshCw,
  Users,
  Sun,
  Moon,
  Wifi,
  Plus,
  FileSpreadsheet,
  Download,
  Compass,
  Package,
  List,
  AlertOctagon,
  Lock,
  Key,
  X,
} from 'lucide-react';
import {
  MonitoringOverviewData,
  BranchMonitoringItem,
  PrinterMonitoringItem,
  normalizeStatus,
  matchesPrinterStatusFilter,
} from './types/monitoring.js';
import { normalizeCityName } from './utils/cityUtils.js';
import { exportFleetExcelXml, exportFleetCsv } from './utils/exportUtils.js';
import { fetchMonitoringOverview } from './services/monitoringApi.js';
import { BranchMonitoringView } from './components/BranchMonitoringView.js';
import { BranchDetailPanel } from './components/BranchDetailPanel.js';
import { WarehouseView } from './components/warehouse/WarehouseView.js';
import { MobileDeliverySignOff } from './components/warehouse/MobileDeliverySignOff.js';
import { PrinterTableView } from './components/PrinterTableView.js';
import { PrinterDetailPanel } from './components/PrinterDetailPanel.js';
import { SearchAndFilterBar } from './components/SearchAndFilterBar.js';
import { OverviewKpiCards } from './components/OverviewKpiCards.js';
import { AudioAlarmControls } from './components/AudioAlarmControls.js';
import { AlarmCenterDrawer } from './components/AlarmCenterDrawer.js';
import { LiveRefreshBar, SyncInterval } from './components/LiveRefreshBar.js';
import { AdminConsole } from './components/admin/AdminConsole.js';
import { NetworkMonitoringView } from './components/NetworkMonitoringView.js';
import { SaudiFleetMapView } from './components/SaudiFleetMapView.js';
import { BranchAssetsView } from './components/assets/BranchAssetsView.js';
import { RestartSpoolerModal } from './components/RestartSpoolerModal.js';
import { AddBranchModal } from './components/AddBranchModal.js';
import { DeleteBranchModal, BranchToDeleteInfo } from './components/DeleteBranchModal.js';
import { fetchBranchAssetsState } from './services/branchAssetsApi.js';
import {
  deleteBranch,
  getAdminAuthHeaders,
  setOperatorIdentity,
  setSessionAdminToken,
} from './services/adminApi.js';
import { audioAlarmService } from './services/audioAlarmService.js';
import { AlarmIncident } from './types/alarm.js';
import {
  LoadingState,
  ErrorState,
  EmptyBranchesState,
  EmptyPrintersState,
  NoSearchResultsState,
} from './components/UIStates.js';

type WorkspaceRole = 'admin' | 'noc' | 'warehouse';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('cpm_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('cpm_theme', theme);
  }, [theme]);

  const [deliverToken, setDeliverToken] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('deliver_token');
      return param && param.trim() ? param.trim() : null;
    }
    return null;
  });

  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('cpm_workspace_role');
      if (saved === 'admin' || saved === 'noc' || saved === 'warehouse') return saved;
    }
    return 'admin';
  });

  useEffect(() => {
    setOperatorIdentity({ role: workspaceRole });
    try {
      localStorage.setItem('cpm_workspace_role', workspaceRole);
    } catch {}
  }, [workspaceRole]);

  const [activeTab, setActiveTab] = useState<'monitoring' | 'warehouse' | 'map' | 'network' | 'assets' | 'administration'>(() => {
    if (typeof window !== 'undefined') {
      const savedRole = localStorage.getItem('cpm_workspace_role');
      if (savedRole === 'warehouse') return 'warehouse';
    }
    return 'monitoring';
  });

  // Ensure active tab matches the selected workspace role
  useEffect(() => {
    if (workspaceRole === 'warehouse' && activeTab !== 'warehouse') {
      setActiveTab('warehouse');
    } else if (
      workspaceRole === 'noc' &&
      !['monitoring', 'map', 'network', 'assets'].includes(activeTab)
    ) {
      setActiveTab('monitoring');
    }
  }, [workspaceRole, activeTab]);

  // Hydrate server-persisted cartridge overrides & branch assets silently on load
  useEffect(() => {
    fetchBranchAssetsState().catch(() => {
      // Ignore if admin passcode isn't unlocked yet; local cache stays active
    });
  }, []);

  const [isAddBranchOpen, setIsAddBranchOpen] = useState(false);
  const [addBranchInitialCity, setAddBranchInitialCity] = useState<string | undefined>(undefined);
  const [pendingAgentDownload, setPendingAgentDownload] = useState<{
    branch?: BranchMonitoringItem;
    format: 'ps1' | 'vbs' | 'bat';
  } | null>(null);
  const [downloadPasscodeInput, setDownloadPasscodeInput] = useState('');
  const [downloadPasscodeError, setDownloadPasscodeError] = useState<string | null>(null);
  const [isUnlockingDownload, setIsUnlockingDownload] = useState(false);
  const [data, setData] = useState<MonitoringOverviewData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Client-side filtering state
  const [selectedCity, setSelectedCity] = useState<string>('all');
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [printerViewMode, setPrinterViewMode] = useState<'grouped' | 'flat'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('cpm_printer_view_mode');
      if (saved === 'flat' || saved === 'grouped') return saved;
    }
    return 'grouped';
  });

  useEffect(() => {
    try {
      localStorage.setItem('cpm_printer_view_mode', printerViewMode);
    } catch {}
  }, [printerViewMode]);

  // Selected printer & branch 360 drawer states
  const [selectedPrinter, setSelectedPrinter] = useState<PrinterMonitoringItem | null>(null);
  const [panelBranch, setPanelBranch] = useState<BranchMonitoringItem | null>(null);
  const [spoolerTargetPrinter, setSpoolerTargetPrinter] = useState<PrinterMonitoringItem | null>(null);

  // Phase 4 Part 3: Realtime Telemetry, Alarms & Operations Suite State
  const [incidents, setIncidents] = useState<AlarmIncident[]>([]);
  const [isAlarmCenterOpen, setIsAlarmCenterOpen] = useState<boolean>(false);
  const [syncInterval, setSyncInterval] = useState<SyncInterval>(3);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const previousPrintersRef = useRef<Map<string, string>>(new Map());
  const isInitialLoadRef = useRef<boolean>(true);

  // Branch Delete Confirmation State
  const [branchToDelete, setBranchToDelete] = useState<BranchToDeleteInfo | null>(null);

  const handleConfirmDeleteBranch = async (branchId: string, confirmName: string) => {
    await deleteBranch(branchId, confirmName);
    if (selectedBranchId === branchId) {
      setSelectedBranchId(null);
    }
    if (panelBranch?.id === branchId) {
      setPanelBranch(null);
    }
    setBranchToDelete(null);
    await loadData(true);
  };

  // Global user gesture listener to unlock Web Audio API Context (Browser Autoplay Policy)
  useEffect(() => {
    const handleUnlock = () => {
      audioAlarmService.unlockAudioContext();
    };
    window.addEventListener('click', handleUnlock);
    window.addEventListener('keydown', handleUnlock);
    window.addEventListener('touchstart', handleUnlock);
    return () => {
      window.removeEventListener('click', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      window.removeEventListener('touchstart', handleUnlock);
    };
  }, []);

  // Audio alarms only trigger on live state changes if sound is enabled

  // Real data fetcher with differential telemetry change detection & audio trigger
  const loadData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const overview = await fetchMonitoringOverview();
      setData(overview);

      // Analyze state transitions for audio alarm and incident recording
      const newPrinterMap = new Map<string, string>();
      const isFirst = isInitialLoadRef.current;

      overview.printers.forEach((p) => {
        const normStatus = normalizeStatus(p.status).toLowerCase();
        newPrinterMap.set(p.id, normStatus);
        const prevStatus = previousPrintersRef.current.get(p.id);

        const isCritical = ['paper_jam', 'door_open', 'paper_out', 'disconnected'].includes(normStatus);
        const isWarning = ['toner_low'].includes(normStatus);

        if (!isFirst && prevStatus && prevStatus !== normStatus) {
          if (isCritical) {
            audioAlarmService.playCriticalAlarm();
            setIncidents((prev) => [
              {
                id: `inc-${Date.now()}-${p.id}`,
                printerId: p.id,
                printerName: p.printer_name,
                branchId: p.branch_id,
                branchName: p.branch_name,
                branchCode: p.branch_code,
                agentHostname: p.agent_hostname,
                previousStatus: prevStatus,
                currentStatus: normStatus,
                severity: 'critical',
                detectedAt: new Date().toISOString(),
                acknowledged: false,
                recovered: false,
                message: `Printer transitioned to ${normStatus.toUpperCase()}`,
              },
              ...prev,
            ]);
          } else if (isWarning) {
            audioAlarmService.playWarningAlarm();
            setIncidents((prev) => [
              {
                id: `inc-${Date.now()}-${p.id}`,
                printerId: p.id,
                printerName: p.printer_name,
                branchId: p.branch_id,
                branchName: p.branch_name,
                branchCode: p.branch_code,
                agentHostname: p.agent_hostname,
                previousStatus: prevStatus,
                currentStatus: normStatus,
                severity: 'warning',
                detectedAt: new Date().toISOString(),
                acknowledged: false,
                recovered: false,
                message: `Printer warning: ${normStatus.toUpperCase()}`,
              },
              ...prev,
            ]);
          } else if (normStatus === 'connected' && ['paper_jam', 'door_open', 'paper_out', 'disconnected', 'toner_low'].includes(prevStatus)) {
            audioAlarmService.playRecoveryChime();
            setIncidents((prev) =>
              prev.map((inc) =>
                inc.printerId === p.id && !inc.recovered
                  ? { ...inc, recovered: true, recoveredAt: new Date().toISOString() }
                  : inc
              )
            );
          }
        } else if (isFirst && (isCritical || isWarning)) {
          // Pre-populate existing active faults on initial startup (silently, without audio beep)
          setIncidents((prev) => [
            {
              id: `init-${p.id}`,
              printerId: p.id,
              printerName: p.printer_name,
              branchId: p.branch_id,
              branchName: p.branch_name,
              branchCode: p.branch_code,
              agentHostname: p.agent_hostname,
              previousStatus: 'unknown',
              currentStatus: normStatus,
              severity: isCritical ? 'critical' : 'warning',
              detectedAt: new Date().toISOString(),
              acknowledged: false,
              recovered: false,
              message: `Active hardware fault: ${normStatus.toUpperCase()}`,
            },
            ...prev,
          ]);
        }
      });

      isInitialLoadRef.current = false;
      previousPrintersRef.current = newPrinterMap;
      setLastSyncedAt(new Date());
    } catch (err: any) {
      setError(err?.message || 'Failed to connect to database API. Verify server and Supabase connectivity.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (deliverToken) return;
    loadData();
  }, [loadData, deliverToken]);

  // Live auto-refresh polling loop (pauses automatically when browser tab is hidden or on public QR sign-off page)
  useEffect(() => {
    if (deliverToken || syncInterval === 0) return;

    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadData(true);
    }, syncInterval * 1000);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        loadData(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncInterval, loadData, deliverToken]);

  // Alarm acknowledgment actions
  const handleAcknowledge = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === id ? { ...inc, acknowledged: true, acknowledgedAt: new Date().toISOString() } : inc
      )
    );
  };

  const handleAcknowledgeAll = () => {
    const nowIso = new Date().toISOString();
    setIncidents((prev) =>
      prev.map((inc) => (!inc.acknowledged ? { ...inc, acknowledged: true, acknowledgedAt: nowIso } : inc))
    );
  };

  const handleTogglePrinterStatus = async (printer: PrinterMonitoringItem) => {
    const nextStatus = printer.status === 'connected' ? 'disconnected' : 'connected';
    try {
      const res = await fetch(`/api/monitoring/printers/${encodeURIComponent(printer.id)}/status`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          status: nextStatus,
          event_timestamp: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message || `HTTP ${res.status}`);
      }
      if (nextStatus === 'disconnected') {
        audioAlarmService.playCriticalAlarm();
      } else {
        audioAlarmService.playRecoveryChime();
      }
      await loadData(true);
    } catch (e: any) {
      setError(e?.message || 'Failed to toggle printer status');
    }
  };

  const activeDownloadBranch = useMemo(() => {
    if (!data?.branches?.length) return undefined;
    if (selectedBranchId) {
      const matched = data.branches.find((b) => b.id === selectedBranchId);
      if (matched) return matched;
    }
    return data.branches[0];
  }, [data, selectedBranchId]);

  const handleDownloadWindowsAgent = async (
    targetBranch?: BranchMonitoringItem,
    format: 'ps1' | 'vbs' | 'bat' = 'ps1',
    fromUnlockModal = false
  ): Promise<boolean> => {
    const resolvedBranch = targetBranch || activeDownloadBranch;
    const branchCode = resolvedBranch?.branch_code?.trim() || '01';
    const customerCode = data?.customer?.code?.trim() || '343';
    const safeBranchTag = branchCode.replace(/[^A-Za-z0-9_-]/g, '_');

    try {
      const params = new URLSearchParams({
        branch_code: branchCode,
        customer_code: customerCode,
        format,
        ...(typeof window !== 'undefined' && window.location?.origin
          ? { base_url: window.location.origin }
          : {}),
      });
      const res = await fetch(`/api/agent/download-windows-agent?${params.toString()}`, {
        method: 'GET',
        headers: getAdminAuthHeaders(),
      });
      if (res.status === 401 || res.status === 403) {
        setPendingAgentDownload({ branch: resolvedBranch, format });
        if (fromUnlockModal) {
          setDownloadPasscodeError('Invalid Admin Passcode. Please verify and try again.');
        } else {
          setDownloadPasscodeError(null);
        }
        return false;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message || `Download failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        format === 'ps1'
          ? `almujtama_agent_${safeBranchTag}.ps1`
          : format === 'vbs'
          ? `almujtama_silent_${safeBranchTag}.vbs`
          : `run_bixolon_agent_${safeBranchTag}.bat`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPendingAgentDownload(null);
      setDownloadPasscodeInput('');
      setDownloadPasscodeError(null);
      return true;
    } catch (e: any) {
      if (fromUnlockModal) {
        setDownloadPasscodeError(e?.message || 'Failed to download Windows agent');
      } else {
        setError(e?.message || 'Failed to download Windows agent');
      }
      return false;
    }
  };

  const handleUnlockAndDownloadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = downloadPasscodeInput.trim();
    if (!cleaned || !pendingAgentDownload) return;
    setIsUnlockingDownload(true);
    setDownloadPasscodeError(null);
    try {
      setSessionAdminToken(cleaned);
      await handleDownloadWindowsAgent(
        pendingAgentDownload.branch,
        pendingAgentDownload.format,
        true
      );
    } finally {
      setIsUnlockingDownload(false);
    }
  };

  // If selected printer or panel branch changes in background, keep drawers in sync
  useEffect(() => {
    if (selectedPrinter && data?.printers) {
      const updated = data.printers.find((p) => p.id === selectedPrinter.id);
      if (updated) {
        setSelectedPrinter(updated);
      }
    }
    if (panelBranch && data?.branches) {
      const updatedBranch = data.branches.find((b) => b.id === panelBranch.id);
      if (updatedBranch) {
        setPanelBranch(updatedBranch);
      }
    }
  }, [data, selectedPrinter, panelBranch]);

  // Filtered printers calculation using useMemo for responsive 450+ printer handling
  const filteredPrinters = useMemo(() => {
    if (!data?.printers) return [];

    let list = data.printers;

    // 0. Saudi City Tab filter
    if (selectedCity && selectedCity !== 'all' && data?.branches) {
      const cityLower = selectedCity.toLowerCase();
      const branchIdsInCity = new Set(
        data.branches
          .filter((b) => normalizeCityName(b.city).toLowerCase() === cityLower)
          .map((b) => b.id)
      );
      list = list.filter((p) => branchIdsInCity.has(p.branch_id));
    }

    // 1. Branch filter
    if (selectedBranchId) {
      list = list.filter((p) => p.branch_id === selectedBranchId);
    }

    // 2. Status filter (supports Online / Offline / Warning groups and specific statuses)
    if (selectedStatus && selectedStatus !== 'all') {
      list = list.filter((p) => matchesPrinterStatusFilter(p.status, selectedStatus));
    }

    // 3. Search query
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((p) =>
        p.printer_name.toLowerCase().includes(q) ||
        (p.model && p.model.toLowerCase().includes(q)) ||
        (p.manufacturer && p.manufacturer.toLowerCase().includes(q)) ||
        (p.device_identifier && p.device_identifier.toLowerCase().includes(q)) ||
        p.branch_name.toLowerCase().includes(q) ||
        p.branch_code.toLowerCase().includes(q)
      );
    }

    return list;
  }, [data, selectedCity, selectedBranchId, selectedStatus, searchQuery]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedStatus('all');
    setSelectedBranchId(null);
    setSelectedCity('all');
  };

  const selectedBranchName = useMemo(() => {
    if (!selectedBranchId || !data?.branches) return undefined;
    return data.branches.find((b) => b.id === selectedBranchId)?.name;
  }, [selectedBranchId, data]);

  // Public Branch QR Delivery Sign-Off route (`/?deliver_token=...`)
  if (deliverToken) {
    return (
      <MobileDeliverySignOff
        token={deliverToken}
        onExitToConsole={() => {
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', window.location.pathname);
          }
          setDeliverToken(null);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans antialiased">
      {/* Top Application Header */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30 shadow-xs">
        <div className="w-full px-3 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Printer className="w-5 h-5 text-indigo-400 dark:text-white" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  Al-Mujtama IT Operations Hub 360
                </h1>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enterprise Branch Hardware, Telecom SIMs &amp; IT Warehouse Operations
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Live Database status pill */}
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
              <span>Live System Online</span>
            </div>

            {/* Tenant badge if available */}
            {data?.customer && (
              <div className="hidden md:inline-flex items-center gap-1 text-xs font-mono font-medium px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                <span className="text-slate-400 font-sans">Organization:</span>
                <span>{data.customer.name} ({data.customer.code})</span>
              </div>
            )}

            {/* Audio Alarm Controls & Fleet Alarm Center */}
            <AudioAlarmControls
              incidents={incidents}
              onOpenAlarmCenter={() => setIsAlarmCenterOpen(true)}
            />

            {/* Global Dark / Light Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-indigo-600" aria-hidden="true" />
              )}
            </button>

            {/* Manual Refresh button */}
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={isRefreshing || isLoading}
              aria-label="Refresh live monitoring records from database"
              title="Refresh database records"
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-indigo-600' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            {/* 1-Click BIXOLON Agent Download (visible to NOC & Admin) */}
            {workspaceRole !== 'warehouse' && (
              <button
                type="button"
                onClick={() => void handleDownloadWindowsAgent(undefined, 'ps1')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500 whitespace-nowrap"
                title={`Download Unified Silent PowerShell Agent (.ps1) for Branch ${activeDownloadBranch?.branch_code || '01'} / Tenant ${data?.customer?.code || '343'}`}
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Branch Agent .ps1 ({activeDownloadBranch?.branch_code || '01'})</span>
              </button>
            )}

            {/* Primary Action: + Add Branch (Admin only) */}
            {workspaceRole === 'admin' && (
              <button
                type="button"
                onClick={() => setIsAddBranchOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>+ Add Branch</span>
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs + Role Workspace Switcher */}
        <div className="w-full px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/80 pt-2">
          <div className="flex gap-2 overflow-x-auto no-scrollbar">
            {workspaceRole !== 'warehouse' && (
              <button
                type="button"
                onClick={() => setActiveTab('monitoring')}
                aria-selected={activeTab === 'monitoring'}
                className={`pb-2.5 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'monitoring'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Branch & Printer Monitoring</span>
              </button>
            )}
            {workspaceRole !== 'noc' && (
              <button
                type="button"
                onClick={() => setActiveTab('warehouse')}
                aria-selected={activeTab === 'warehouse'}
                className={`pb-2.5 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'warehouse'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Package className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                <span>IT Warehouse & Dispatch (مستودع الأجهزة ونظام الصرف)</span>
              </button>
            )}
            {workspaceRole !== 'warehouse' && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('map')}
                  aria-selected={activeTab === 'map'}
                  className={`pb-2.5 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    activeTab === 'map'
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                  <span>KSA Geographic Fleet Map (خريطة المملكة)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('network')}
                  aria-selected={activeTab === 'network'}
                  className={`pb-2.5 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    activeTab === 'network'
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Wifi className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                  <span>Branch Network, SIM & Routers (إدارة الشبكات والشرائح)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('assets')}
                  aria-selected={activeTab === 'assets'}
                  className={`pb-2.5 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    activeTab === 'assets'
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                  <span>Branch IT Assets &amp; CEO Inventory (أصول الفروع)</span>
                </button>
              </>
            )}
            {workspaceRole === 'admin' && (
              <button
                type="button"
                onClick={() => setActiveTab('administration')}
                aria-selected={activeTab === 'administration'}
                className={`pb-2.5 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'administration'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Administration</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 pb-2 shrink-0">
            {/* Role-Based Workspace Switcher */}
            <div
              role="group"
              aria-label="Workspace role view"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
            >
              {(
                [
                  { id: 'admin', label: 'Full Admin' },
                  { id: 'noc', label: 'NOC Operator' },
                  { id: 'warehouse', label: 'Warehouse' },
                ] as const
              ).map((role) => (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setWorkspaceRole(role.id)}
                  className={`px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    workspaceRole === role.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {role.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="w-full px-3 sm:px-6 lg:px-8 py-5 space-y-5">
        {/* Error State */}
        {error && (
          <ErrorState message={error} onRetry={() => loadData(false)} />
        )}

        {/* Loading State */}
        {isLoading && !error && activeTab === 'monitoring' && (
          <LoadingState />
        )}

        {/* TAB: IT WAREHOUSE & BRANCH DISPATCH MANAGEMENT */}
        {activeTab === 'warehouse' && (
          <WarehouseView
            branches={
              data?.branches.map((b) => ({
                id: b.id,
                name: b.name,
                branch_code: b.branch_code,
                city: b.city,
              })) || []
            }
          />
        )}

        {/* TAB: ADMINISTRATION (CUSTOMERS & BRANCHES) */}
        {activeTab === 'administration' && (
          <AdminConsole onBranchesChanged={() => void loadData(true)} />
        )}

        {/* TAB: KSA GEOGRAPHIC FLEET MAP */}
        {activeTab === 'map' && data && (
          <SaudiFleetMapView
            branches={data.branches}
            printers={data.printers}
            onSelectBranch={(branchId) => {
              setSelectedBranchId(branchId);
              setActiveTab('monitoring');
            }}
            onSelectCity={(city) => {
              setSelectedCity(city);
              setSelectedBranchId(null);
              setActiveTab('monitoring');
            }}
            selectedCity={selectedCity}
            onOpenPrinterDetail={(p) => setSelectedPrinter(p)}
            onRestartSpooler={(p) => setSpoolerTargetPrinter(p)}
          />
        )}

        {/* TAB: BRANCH INTERNET & NETWORK MONITORING */}
        {activeTab === 'network' && (
          <NetworkMonitoringView
            branches={data?.branches || []}
            printers={data?.printers || []}
            customerName={data?.customer?.name}
            onBranchesChanged={() => void loadData(true)}
          />
        )}

        {/* TAB: BRANCH IT ASSETS & CEO MASTER INVENTORY */}
        {activeTab === 'assets' && (
          <BranchAssetsView
            branches={data?.branches || []}
            printers={data?.printers || []}
            customerName={data?.customer?.name}
          />
        )}

        {/* TAB 1: BRANCH + PRINTER MONITORING (REAL DB DATA) */}
        {!isLoading && !error && activeTab === 'monitoring' && data && (
          <div className="space-y-6">
            {/* Active Hardware Alert Banner if unacknowledged incidents exist */}
            {incidents.filter((i) => !i.acknowledged && !i.recovered).length > 0 && (
              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 bg-rose-100 dark:bg-rose-900/60 rounded-lg text-rose-600 dark:text-rose-300">
                    <AlertOctagon className="w-5 h-5 animate-pulse" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-rose-900 dark:text-rose-200 flex items-center gap-2">
                      <span>Operational Alert: {incidents.filter((i) => !i.acknowledged && !i.recovered).length} Unacknowledged Incident{incidents.filter((i) => !i.acknowledged && !i.recovered).length > 1 ? 's' : ''}</span>
                      <span className="text-[10px] px-2 py-0.2 rounded-full bg-rose-200 dark:bg-rose-900 text-rose-800 dark:text-rose-200 font-extrabold uppercase tracking-wide">
                        Urgent
                      </span>
                    </div>
                    <div className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5">
                      Hardware state anomaly detected across branch fleet. Synthetic audio chime sounded.
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAlarmCenterOpen(true)}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors"
                  >
                    Open Alarm Center
                  </button>
                  <button
                    type="button"
                    onClick={handleAcknowledgeAll}
                    className="px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-rose-300 dark:border-rose-800 rounded-lg text-xs font-semibold hover:bg-rose-50 dark:hover:bg-slate-700 transition-colors"
                  >
                    Acknowledge All
                  </button>
                </div>
              </div>
            )}

            {/* Live Refresh, Auto-Sync & Fleet Export Toolbar */}
            <LiveRefreshBar
              intervalSeconds={syncInterval}
              onChangeInterval={(sec) => setSyncInterval(sec)}
              onRefreshNow={() => loadData(true)}
              isRefreshing={isRefreshing}
              lastSyncedAt={lastSyncedAt}
              printers={data.printers}
              branches={data.branches}
              customerName={data.customer?.name}
            />

            {/* Top Operational KPI Strip */}
            <OverviewKpiCards
              summary={data.summary}
              selectedStatus={selectedStatus}
              onFilterByStatus={(st) => setSelectedStatus(st)}
            />

            {/* Branch Monitoring Section with Saudi Regional City Tabs & Branch Cards */}
            {data.branches.length === 0 ? (
              <EmptyBranchesState />
            ) : (
              <BranchMonitoringView
                branches={data.branches}
                selectedBranchId={selectedBranchId}
                onSelectBranch={(branchId) => setSelectedBranchId(branchId)}
                onOpenBranchPanel={(branch) => setPanelBranch(branch)}
                selectedCity={selectedCity}
                onSelectCity={(city) => setSelectedCity(city)}
                totalPrintersCount={data.printers.length}
                onOpenAddBranch={(cityName) => {
                  setAddBranchInitialCity(cityName);
                  setIsAddBranchOpen(true);
                }}
                onOpenDeleteBranch={(branch) => setBranchToDelete(branch)}
                onBranchesUpdated={() => void loadData(true)}
              />
            )}

            {/* Search, Branch Filter & Status Filter Bar */}
            <SearchAndFilterBar
              searchQuery={searchQuery}
              onSearchChange={(q) => setSearchQuery(q)}
              selectedCity={selectedCity}
              onCityChange={(city) => setSelectedCity(city)}
              selectedBranchId={selectedBranchId}
              onBranchChange={(bId) => setSelectedBranchId(bId)}
              selectedStatus={selectedStatus}
              onStatusChange={(st) => setSelectedStatus(st)}
              branches={data.branches}
              totalCount={data.printers.length}
              filteredCount={filteredPrinters.length}
              onResetFilters={handleResetFilters}
            />

            {/* Printer Monitoring Table / States */}
            {data.printers.length === 0 ? (
              <EmptyPrintersState branchName={selectedBranchName} />
            ) : filteredPrinters.length === 0 ? (
              <NoSearchResultsState
                query={searchQuery}
                onReset={handleResetFilters}
              />
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Live Hardware Fleet Table
                    </span>
                    <span className="text-[11px] text-slate-400">({filteredPrinters.length} printers)</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => setPrinterViewMode('grouped')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          printerViewMode === 'grouped'
                            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                        title="Group printers inside unified branch panels (e.g. all PHA-70 printers together)"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>By Branch</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrinterViewMode('flat')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          printerViewMode === 'flat'
                            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                        title="Show all printers in one flat table"
                      >
                        <List className="w-3.5 h-3.5" />
                        <span>Flat List</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => exportFleetExcelXml(data.printers, data.branches, data.customer?.name)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
                      title="Download Excel spreadsheet with all branches, internet availability, and printer connection details"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Export All Branches Excel (.xls)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportFleetCsv(data.printers, data.branches, data.customer?.name)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 transition-colors"
                      title="Export CSV file"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV</span>
                    </button>
                  </div>
                </div>
                <PrinterTableView
                  printers={filteredPrinters}
                  selectedPrinterId={selectedPrinter?.id || null}
                  onSelectPrinter={(printer) => setSelectedPrinter(printer)}
                  branches={data.branches}
                  onRestartSpooler={(p) => setSpoolerTargetPrinter(p)}
                  onToggleStatus={handleTogglePrinterStatus}
                  viewMode={printerViewMode}
                  onOpenBranchPanel={(branch) => setPanelBranch(branch)}
                />
              </div>
            )}
          </div>
        )}

      </main>

      {/* Fleet Alarm Center Slide-Over Drawer */}
      <AlarmCenterDrawer
        isOpen={isAlarmCenterOpen}
        onClose={() => setIsAlarmCenterOpen(false)}
        incidents={incidents}
        onAcknowledge={handleAcknowledge}
        onAcknowledgeAll={handleAcknowledgeAll}
      />

      {/* Add Branch & 1-Click Agent Setup Modal */}
      <AddBranchModal
        isOpen={isAddBranchOpen}
        onClose={() => {
          setIsAddBranchOpen(false);
          setAddBranchInitialCity(undefined);
        }}
        customerId={data?.customer?.id}
        customerName={data?.customer?.name}
        onBranchAdded={() => loadData(true)}
        initialCity={addBranchInitialCity}
      />

      {/* Branch 360° Slide-Over Panel (opens when any branch card is clicked) */}
      {panelBranch && (
        <BranchDetailPanel
          branch={panelBranch}
          printers={data?.printers || []}
          onClose={() => setPanelBranch(null)}
          onDownloadAgent={(b, fmt) => void handleDownloadWindowsAgent(b, fmt)}
          onOpenPrinterDetail={(p) => setSelectedPrinter(p)}
          onRestartSpooler={(p) => setSpoolerTargetPrinter(p)}
          onOpenDeleteBranch={
            workspaceRole === 'admin'
              ? (b) => {
                  setPanelBranch(null);
                  setBranchToDelete(b);
                }
              : undefined
          }
          onBranchStatusChanged={() => void loadData(true)}
          onNavigateToTab={(tab) => {
            if (tab === 'warehouse' && workspaceRole === 'noc') {
              setWorkspaceRole('admin');
            }
            setActiveTab(tab);
          }}
        />
      )}

      {/* Universal Slide-in Printer Detail Panel with Remote Self-Healing */}
      {selectedPrinter && (
        <PrinterDetailPanel
          printer={selectedPrinter}
          onClose={() => setSelectedPrinter(null)}
          customerName={data?.customer?.name}
        />
      )}

      {/* Windows Print Spooler (spoolsv.exe) Remote Restart Modal */}
      {spoolerTargetPrinter && (
        <RestartSpoolerModal
          isOpen={!!spoolerTargetPrinter}
          onClose={() => setSpoolerTargetPrinter(null)}
          printer={spoolerTargetPrinter}
          onSuccess={() => loadData(true)}
        />
      )}

      {/* Delete Branch Modal with Name Confirmation */}
      {branchToDelete && (
        <DeleteBranchModal
          isOpen={Boolean(branchToDelete)}
          branch={branchToDelete}
          onClose={() => setBranchToDelete(null)}
          onConfirmDelete={handleConfirmDeleteBranch}
        />
      )}

      {/* Admin Passcode Prompt Modal for Protected Agent Script Downloads */}
      {pendingAgentDownload && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isUnlockingDownload) {
              setPendingAgentDownload(null);
              setDownloadPasscodeError(null);
            }
          }}
        >
          <form
            onSubmit={(e) => void handleUnlockAndDownloadSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Unlock Script Download
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Branch: {pendingAgentDownload.branch?.branch_code || '01'} ({pendingAgentDownload.format.toUpperCase()})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingAgentDownload(null);
                  setDownloadPasscodeError(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Enter your Admin Passcode once to unlock this session and download the unified agent script with branch security credentials.
            </p>

            {downloadPasscodeError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
                {downloadPasscodeError}
              </div>
            )}

            <div className="relative">
              <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                autoFocus
                value={downloadPasscodeInput}
                onChange={(e) => setDownloadPasscodeInput(e.target.value)}
                placeholder="Enter Admin Passcode..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPendingAgentDownload(null);
                  setDownloadPasscodeError(null);
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUnlockingDownload || !downloadPasscodeInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isUnlockingDownload ? 'Verifying...' : 'Unlock & Download'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
