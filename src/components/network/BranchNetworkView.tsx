import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Wifi,
  Radio,
  Server,
  Columns,
  Plus,
  Search,
  Filter,
  Download,
  Upload,
  ExternalLink,
  Copy,
  Check,
  Headphones,
  Activity,
  AlertTriangle,
  Building2,
  MapPin,
  Trash2,
  Edit2,
  RefreshCw,
  Eye,
  EyeOff,
  MoreVertical,
  CheckCircle2,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Layers,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  BranchNetworkRecord,
  CustomColumnDefinition,
} from '../../types/branchNetwork.js';
import {
  loadBranchNetworkData,
  saveBranchNetworkData,
  loadCustomColumns,
  saveCustomColumns,
  INITIAL_BRANCH_NETWORK_DATA,
  DEFAULT_CUSTOM_COLUMNS,
} from '../../data/branchNetworkSeed.js';
import { CustomColumnModal } from './CustomColumnModal.js';
import { VendorTicketModal } from './VendorTicketModal.js';
import { CsvImportExportModal } from './CsvImportExportModal.js';
import { BranchDetailPanel } from './BranchDetailPanel.js';
import { BranchFormModal } from './BranchFormModal.js';
import { BranchPingAgentModal } from './BranchPingAgentModal.js';
import { AdminUnlockBanner, isAuthSyncError } from '../AdminUnlockBanner.js';
import {
  BranchNetworkSnapshot,
  fetchBranchNetworkState,
  apiSaveBranchNetworkRecord,
  apiPatchBranchNetworkRecord,
  apiImportBranchNetworkRecords,
  apiPingSingleBranchNetwork,
  apiPingAllBranchNetwork,
  apiAddBranchNetworkColumn,
  apiToggleBranchNetworkColumn,
  apiDeleteBranchNetworkColumn,
  apiMigrateBranchNetworkLocalState,
} from '../../services/branchNetworkApi.js';

function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface BranchNetworkViewProps {
  onBranchesChanged?: () => void;
}

export const BranchNetworkView: React.FC<BranchNetworkViewProps> = ({
  onBranchesChanged,
}) => {
  // Initial fast render from cache; /api/branch-network is single source of truth
  const [branches, setBranches] = useState<BranchNetworkRecord[]>(() => loadBranchNetworkData());
  const [columns, setColumns] = useState<CustomColumnDefinition[]>(() => loadCustomColumns());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [columnToDelete, setColumnToDelete] = useState<CustomColumnDefinition | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>('all');
  const [selectedOperator, setSelectedOperator] = useState<string>('all');
  const [selectedRouter, setSelectedRouter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'closed'>('all');

  // Selected branch for detail inspection panel (like PrinterDetailPanel)
  const [selectedBranch, setSelectedBranch] = useState<BranchNetworkRecord | null>(null);

  // Branch create / edit modal state
  const [isBranchFormOpen, setIsBranchFormOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchNetworkRecord | null>(null);

  // Free Ping & Speed Agent Modal state
  const [isPingAgentModalOpen, setIsPingAgentModalOpen] = useState(false);
  const [selectedAgentBranchId, setSelectedAgentBranchId] = useState<string | undefined>(undefined);

  // Modals
  const [isAddColumnModalOpen, setIsAddColumnModalOpen] = useState(false);
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [ticketBranch, setTicketBranch] = useState<BranchNetworkRecord | null>(null);

  // Column visibility menu dropdown
  const [isColumnMenuOpen, setIsColumnMenuOpen] = useState(false);

  // In-line editing
  const [editingCell, setEditingCell] = useState<{ branchId: string; field: string } | null>(null);
  const [editValue, setEditValue] = useState<string>('');

  // Ping testing states
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [isPingingAll, setIsPingingAll] = useState(false);

  // Copied feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 🌟 Top horizontal scroll and slider state
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [scrollPercentage, setScrollPercentage] = useState(0);

  // Sync scroll progress from table
  const handleTableScroll = () => {
    if (tableContainerRef.current) {
      const el = tableContainerRef.current;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll > 0) {
        const pct = Math.min(100, Math.max(0, Math.round((el.scrollLeft / maxScroll) * 100)));
        setScrollPercentage(pct);
      }
    }
  };

  // Drag or click slider track
  const handleSliderChange = (percent: number) => {
    if (tableContainerRef.current) {
      const el = tableContainerRef.current;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll > 0) {
        el.scrollLeft = (percent / 100) * maxScroll;
        setScrollPercentage(percent);
      }
    }
  };

  // Quick button scroll (left, right, start, end)
  const scrollTable = (direction: 'left' | 'right' | 'start' | 'end') => {
    if (tableContainerRef.current) {
      const el = tableContainerRef.current;
      if (direction === 'start') {
        el.scrollTo({ left: 0, behavior: 'smooth' });
      } else if (direction === 'end') {
        el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
      } else {
        const offset = direction === 'left' ? -400 : 400;
        el.scrollBy({ left: offset, behavior: 'smooth' });
      }
    }
  };

  const applySnapshot = (snapshot: BranchNetworkSnapshot) => {
    setBranches(snapshot.branches);
    setColumns(snapshot.columns);
    setSyncError(null);
    saveBranchNetworkData(snapshot.branches);
    saveCustomColumns(snapshot.columns);
    setSelectedBranch((prev) =>
      prev ? snapshot.branches.find((b) => b.id === prev.id) || null : null
    );
  };

  const syncWithServer = async (signal?: AbortSignal) => {
    setIsSyncing(true);
    try {
      const snapshot = await fetchBranchNetworkState(signal);
      let migrated = false;

      if (snapshot.revision === 0 && !localStorage.getItem('cpm_branch_network_migrated_v1')) {
        const localBranches = loadBranchNetworkData();
        const localCols = loadCustomColumns();
        const branchesDiffer = JSON.stringify(localBranches) !== JSON.stringify(INITIAL_BRANCH_NETWORK_DATA);
        const colsDiffer = JSON.stringify(localCols) !== JSON.stringify(DEFAULT_CUSTOM_COLUMNS);

        if (branchesDiffer || colsDiffer) {
          const migRes = await apiMigrateBranchNetworkLocalState({
            branches: localBranches,
            columns: localCols,
          });
          applySnapshot(migRes.snapshot);
          migrated = true;
        }
        localStorage.setItem('cpm_branch_network_migrated_v1', '1');
      } else {
        localStorage.setItem('cpm_branch_network_migrated_v1', '1');
      }

      if (!migrated) {
        applySnapshot(snapshot);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSyncError(err?.message || 'Unable to sync branch network with server');
      }
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    syncWithServer(controller.signal);

    const intervalId = setInterval(() => {
      if (!document.hidden) {
        syncWithServer();
      }
    }, 15000);

    return () => {
      controller.abort();
      clearInterval(intervalId);
    };
  }, []);

  // Statistics
  const stats = useMemo(() => {
    const total = branches.length;
    const active = branches.filter((b) => b.status === 'active').length;
    const closed = branches.filter((b) => b.status === 'closed').length;

    const mobilyCount = branches.filter(
      (b) => b.operator === 'Mobily' || b.vendor === 'Mobily'
    ).length;
    const stcCount = branches.filter(
      (b) => b.operator === 'STC' || b.vendor === 'STC'
    ).length;
    const globalItCount = branches.filter(
      (b) => b.operator === 'GLOBAL IT' || b.vendor === 'Global IT'
    ).length;
    const rutx50Count = branches.filter((b) => b.router_model === 'RUTX50').length;
    const zteCount = branches.filter((b) => b.router_model === 'ZTE').length;
    const fiberCount = branches.filter(
      (b) => b.operator === 'FIBER' || b.router_model === 'FIBER'
    ).length;

    return {
      total,
      active,
      closed,
      mobilyCount,
      stcCount,
      globalItCount,
      rutx50Count,
      zteCount,
      fiberCount,
    };
  }, [branches]);

  // Distinct cities for tabs
  const cityTabs = useMemo(() => {
    const cityMap = new Map<string, number>();
    branches.forEach((b) => {
      const c = b.city || 'Other';
      cityMap.set(c, (cityMap.get(c) || 0) + 1);
    });

    const ordered = ['Jeddah', 'Makkah', 'Taif', 'Riyadh', 'Madina', 'Jazan', 'Yanbu', 'Saabar'];
    const list: Array<{ name: string; count: number }> = [];

    ordered.forEach((c) => {
      if (cityMap.has(c)) {
        list.push({ name: c, count: cityMap.get(c)! });
        cityMap.delete(c);
      }
    });

    cityMap.forEach((count, name) => {
      list.push({ name, count });
    });

    return list;
  }, [branches]);

  // Filtered branches
  const filteredBranches = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return branches.filter((b) => {
      // City filter
      if (selectedCity !== 'all' && b.city.toLowerCase() !== selectedCity.toLowerCase()) {
        return false;
      }

      // Status filter
      if (statusFilter !== 'all' && b.status !== statusFilter) {
        return false;
      }

      // Operator filter
      if (selectedOperator !== 'all') {
        const opMatch =
          b.operator?.toLowerCase() === selectedOperator.toLowerCase() ||
          b.vendor?.toLowerCase() === selectedOperator.toLowerCase();
        if (!opMatch) return false;
      }

      // Router filter
      if (selectedRouter !== 'all' && b.router_model !== selectedRouter) {
        return false;
      }

      // Search query
      if (q) {
        const matchCode = b.branch_code?.toLowerCase().includes(q);
        const matchName = b.name?.toLowerCase().includes(q);
        const matchDistrict = b.district?.toLowerCase().includes(q);
        const matchAddress = b.address?.toLowerCase().includes(q);
        const matchSim = b.sim_number?.toLowerCase().includes(q);
        const matchSerial = b.sim_serial?.toLowerCase().includes(q);
        const matchService = b.service_number?.toLowerCase().includes(q);
        const matchRouter = b.router_model?.toLowerCase().includes(q);

        // Check custom fields
        let matchCustom = false;
        if (b.custom_fields) {
          matchCustom = Object.values(b.custom_fields).some((v) =>
            String(v).toLowerCase().includes(q)
          );
        }

        return (
          matchCode ||
          matchName ||
          matchDistrict ||
          matchAddress ||
          matchSim ||
          matchSerial ||
          matchService ||
          matchRouter ||
          matchCustom
        );
      }

      return true;
    });
  }, [branches, selectedCity, statusFilter, selectedOperator, selectedRouter, searchQuery]);

  // Column Actions (persisted to server)
  const handleAddColumn = async (newCol: CustomColumnDefinition) => {
    try {
      const res = await apiAddBranchNetworkColumn(newCol);
      applySnapshot(res.snapshot);
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to add custom column');
    }
  };

  const toggleColumnVisibility = async (colId: string) => {
    try {
      const res = await apiToggleBranchNetworkColumn(colId);
      applySnapshot(res.snapshot);
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to toggle column visibility');
    }
  };

  const handleDeleteCustomColumn = (colId: string) => {
    const target = columns.find((c) => c.id === colId && c.isCustom);
    if (target) {
      setColumnToDelete(target);
    }
  };

  const handleConfirmDeleteColumn = async () => {
    if (!columnToDelete) return;
    try {
      const res = await apiDeleteBranchNetworkColumn(columnToDelete.id);
      applySnapshot(res.snapshot);
      setColumnToDelete(null);
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to delete custom column');
    }
  };

  // Save created or edited branch record (persisted to server)
  const handleSaveBranch = async (savedBranch: BranchNetworkRecord) => {
    try {
      const res = await apiSaveBranchNetworkRecord(savedBranch);
      applySnapshot(res.snapshot);
      if (selectedBranch?.id === savedBranch.id) {
        setSelectedBranch(res.branch);
      }
      onBranchesChanged?.();
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to save branch');
    }
  };

  // Apply live speed and ping probe result to a branch (persisted to server)
  const handleApplyTestResult = async (
    branchId: string,
    pingMs: number,
    downloadMbps: number,
    packetLoss: number
  ) => {
    try {
      const res = await apiPatchBranchNetworkRecord(branchId, {
        ping_ms: pingMs,
        download_mbps: downloadMbps,
        packet_loss: packetLoss,
        last_checked: 'Just now (Live Test)',
      });
      applySnapshot(res.snapshot);
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to save live test result');
    }
  };

  // In-line cell edit handlers (persisted to server)
  const handleStartEdit = (branchId: string, field: string, currentValue: any) => {
    setEditingCell({ branchId, field });
    setEditValue(currentValue != null ? String(currentValue) : '');
  };

  const handleSaveEdit = async (branchId: string, field: string) => {
    setEditingCell(null);
    const trimmed = editValue.trim();

    try {
      if (field === 'branch_code') {
        const clean = trimmed.toUpperCase();
        if (!clean) return;
        const res = await apiPatchBranchNetworkRecord(branchId, { branch_code: clean });
        applySnapshot(res.snapshot);
        onBranchesChanged?.();
        return;
      }

      if (field.startsWith('custom_')) {
        const res = await apiPatchBranchNetworkRecord(branchId, {
          custom_fields: { [field]: trimmed },
        });
        applySnapshot(res.snapshot);
        return;
      }

      const res = await apiPatchBranchNetworkRecord(branchId, {
        [field]: trimmed,
      } as Partial<BranchNetworkRecord>);
      applySnapshot(res.snapshot);
      if (['name', 'city', 'status'].includes(field)) {
        onBranchesChanged?.();
      }
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to save inline edit');
    }
  };

  // Live HTTP RTT Ping check + optional online agent speedtest queue (persisted to server)
  const handlePingBranch = async (branchId: string) => {
    setPingingId(branchId);
    setSyncError(null);
    const samples: number[] = [];
    let failed = 0;

    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      try {
        const res = await fetch(`/api/speedtest/ping?nocache=${Date.now()}_${i}`, {
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        samples.push(Math.max(1, Math.round(performance.now() - start)));
      } catch {
        failed++;
      }
    }

    const lossPct = Math.round((failed / 3) * 100);
    try {
      if (samples.length === 0) {
        setSyncError('Live probe failed: all 3 network ping samples timed out or errored.');
        const res = await apiPingSingleBranchNetwork(branchId, {
          packet_loss: 100,
        });
        applySnapshot(res.snapshot);
      } else {
        const avgMs = +(samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(1);
        const res = await apiPingSingleBranchNetwork(branchId, {
          latency_ms: avgMs,
          packet_loss: lossPct,
        });
        applySnapshot(res.snapshot);
      }
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to persist ping result');
    } finally {
      setPingingId(null);
    }
  };

  const handlePingAll = async () => {
    setIsPingingAll(true);
    try {
      const res = await apiPingAllBranchNetwork();
      applySnapshot(res.snapshot);
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to persist fleet ping sweep');
    } finally {
      setIsPingingAll(false);
    }
  };

  // 1-Click Copy
  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // 1-Click Toggle branch status between active & closed (persisted to server)
  const handleToggleBranchStatus = async (branchId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const target = branches.find((b) => b.id === branchId);
    if (!target) return;
    const newStatus = target.status === 'closed' ? 'active' : 'closed';
    try {
      const res = await apiPatchBranchNetworkRecord(branchId, {
        status: newStatus,
        last_checked: new Date().toISOString(),
      });
      applySnapshot(res.snapshot);
      onBranchesChanged?.();
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to update branch status');
    }
  };

  // Import handler (persisted to server)
  const handleImportBranches = async (imported: BranchNetworkRecord[], replace: boolean) => {
    try {
      const res = await apiImportBranchNetworkRecords(imported, replace);
      applySnapshot(res.snapshot);
      onBranchesChanged?.();
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to import branch records');
    }
  };

  // Quick 1-Click Excel Export (.xls) with 100% of all default and custom columns
  const handleQuickExportExcel = () => {
    const exportCols = columns.filter((c) => c.visible && c.id !== 'actions');

    const headerHtml = exportCols
      .map((col) => {
        const bgColor = col.isCustom ? '#312e81' : '#0f172a';
        const label = col.isCustom ? `[CUSTOM] ${col.label}` : col.label;
        return `<th style="background-color:${bgColor};color:#ffffff;font-weight:bold;padding:10px 14px;border:1px solid #cbd5e1;font-size:12px;text-align:left;white-space:nowrap;">${escapeHtml(label)}</th>`;
      })
      .join('');

    const rowsHtml = branches
      .map((b, idx) => {
        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        const cells = exportCols
          .map((col) => {
            let val: any = '';
            if (col.id === 'branch_code') val = b.branch_code;
            else if (col.id === 'city') val = b.city;
            else if (col.id === 'district') val = b.district;
            else if (col.id === 'address') val = b.address;
            else if (col.id === 'sim_number') val = b.sim_number;
            else if (col.id === 'operator') val = b.operator;
            else if (col.id === 'sim_serial') val = b.sim_serial;
            else if (col.id === 'service_number') val = b.service_number;
            else if (col.id === 'router_model') val = b.router_model;
            else if (col.id === 'vendor') val = b.vendor;
            else if (col.id === 'status') val = b.status?.toUpperCase();
            else if (col.id === 'google_maps') val = b.google_maps_url;
            else {
              val = b.custom_fields?.[col.id] ?? (b as any)[col.id] ?? '';
            }

            const isStatus = col.id === 'status';
            const statusColor = isStatus
              ? String(val).toLowerCase().includes('active')
                ? 'color:#15803d;font-weight:bold;'
                : 'color:#b91c1c;font-weight:bold;'
              : '';

            const customColBg = col.isCustom ? 'background-color:#f5f3ff;' : '';

            return `<td style="padding:8px 12px;border:1px solid #e2e8f0;font-size:11px;${statusColor}${customColBg}">${escapeHtml(
              val || '—'
            )}</td>`;
          })
          .join('');

        return `<tr style="background-color:${bgColor};">${cells}</tr>`;
      })
      .join('');

    const excelHtml = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
        <head>
          <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
          <!--[if gte mso 9]>
          <xml>
            <x:ExcelWorkbook>
              <x:ExcelWorksheets>
                <x:ExcelWorksheet>
                  <x:Name>Branch Network Fleet</x:Name>
                  <x:WorksheetOptions>
                    <x:DisplayGridlines/>
                  </x:WorksheetOptions>
                </x:ExcelWorksheet>
              </x:ExcelWorksheets>
            </x:ExcelWorkbook>
          </xml>
          <![endif]-->
        </head>
        <body style="font-family:Segoe UI,Tahoma,Geneva,Verdana,sans-serif;">
          <h2 style="color:#0f172a;margin-bottom:4px;">Al-Mujtama IT Operations Hub 360 — KSA Branch Network & SIM Fleet (قائمة شبكات الفروع والشرائح)</h2>
          <p style="color:#64748b;font-size:11px;margin-top:0;">Exported: ${new Date().toLocaleString()} • Branches: ${branches.length} • Columns: ${exportCols.length} (including custom columns)</p>
          <table border="1" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Segoe UI,Tahoma,Geneva,Verdana,sans-serif;">
            <thead>
              <tr>${headerHtml}</tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </body>
      </html>
    `;

    const blob = new Blob([excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `KSA_Branch_Network_Fleet_${new Date().toISOString().slice(0, 10)}.xls`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Total Branches */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">Total Branches</span>
            <Building2 className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {stats.total}
            </span>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
              {stats.active} Active
            </span>
          </div>
          {stats.closed > 0 && (
            <div className="mt-1 text-[11px] text-amber-600 dark:text-amber-400 font-medium">
              ⚠️ {stats.closed} Branches Closed
            </div>
          )}
        </div>

        {/* Industrial Routers (Teltonika RUTX50) */}
        <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent border border-amber-500/20 shadow-sm">
          <div className="flex items-center justify-between text-amber-700 dark:text-amber-400 mb-1">
            <span className="text-xs font-bold">RUTX50 Industrial</span>
            <Radio className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
            {stats.rutx50Count}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
            Teltonika 5G/4G Routers
          </div>
        </div>

        {/* ZTE Routers */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">ZTE Routers</span>
            <Server className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">
            {stats.zteCount}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
            High-speed Wireless CPE
          </div>
        </div>

        {/* Mobily Network */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">Mobily SIMs</span>
            <Wifi className="w-4 h-4 text-cyan-500" />
          </div>
          <div className="text-2xl font-bold text-cyan-600 dark:text-cyan-400">
            {stats.mobilyCount}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
            Mobily Business Network
          </div>
        </div>

        {/* STC Network */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">STC Network</span>
            <Activity className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            {stats.stcCount}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
            STC Enterprise Lines
          </div>
        </div>

        {/* Dedicated Fiber & Global IT */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">Fiber Dedicated</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {stats.fiberCount}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
            FTTH / High-Speed Fiber
          </div>
        </div>
      </div>

      {syncError && isAuthSyncError(syncError) && (
        <AdminUnlockBanner message={syncError} onUnlocked={() => syncWithServer()} />
      )}

      {/* Main Operations Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        {/* Toolbar Header */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between bg-slate-50/50 dark:bg-slate-800/20">
          {/* Left: Search input */}
          <div className="flex-1 max-w-md relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search code (PHA-107), SIM, ICCID serial, router, address..."
              className="w-full pl-10 pr-4 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>

          {/* Right: Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Server Sync Button */}
            <button
              type="button"
              onClick={() => syncWithServer()}
              disabled={isSyncing}
              className={`px-3 py-2 text-xs font-bold rounded-xl border flex items-center gap-1.5 transition-colors ${
                syncError
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100/70'
              }`}
              title={syncError || 'Synchronized across all PCs via Control Plane API'}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSyncing ? 'Syncing...' : syncError ? 'Retry Sync' : 'Server Synced'}</span>
            </button>

            {/* Ping All Button */}
            <button
              type="button"
              onClick={handlePingAll}
              disabled={isPingingAll}
              className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isPingingAll ? 'animate-spin text-indigo-500' : ''}`} />
              {isPingingAll ? 'Pinging Fleet...' : 'Ping All Routers'}
            </button>

            {/* Manage / Toggle Columns Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsColumnMenuOpen(!isColumnMenuOpen)}
                className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                Columns
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {isColumnMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-30 space-y-2 animate-in fade-in duration-150">
                  <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider pb-1 border-b border-slate-100 dark:border-slate-800">
                    Visible Columns
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-1.5">
                    {columns.map((col) => (
                      <div
                        key={col.id}
                        className="flex items-center justify-between py-1 px-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-xs"
                      >
                        <label className="flex items-center gap-2 cursor-pointer flex-1 select-none">
                          <input
                            type="checkbox"
                            checked={col.visible}
                            onChange={() => toggleColumnVisibility(col.id)}
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className={col.visible ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 line-through'}>
                            {col.label}
                          </span>
                        </label>
                        {col.isCustom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomColumn(col.id)}
                            className="text-slate-400 hover:text-rose-500 p-1"
                            title="Delete custom column"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 🚀 Test My PC Connection Now Button */}
            <button
              type="button"
              onClick={() => {
                setSelectedAgentBranchId(selectedBranch ? selectedBranch.id : branches[0]?.id);
                setIsPingAgentModalOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white shadow-md shadow-indigo-600/25 flex items-center gap-1.5 transition-all active:scale-95"
              title="Test My PC Internet & Speed Now / فحص جهازي الحالي فوراً"
            >
              <Activity className="w-3.5 h-3.5 text-cyan-300 animate-spin" />
              <span>🚀 Test My PC Now (فحص جهازي فوراً)</span>
            </button>

            {/* ⚡ Free Branch Ping & Speed Agent Button */}
            <button
              type="button"
              onClick={() => {
                setSelectedAgentBranchId(selectedBranch ? selectedBranch.id : branches[0]?.id);
                setIsPingAgentModalOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-500 hover:to-teal-500 text-white shadow-sm flex items-center gap-1.5 transition-all active:scale-95"
              title="Free Branch Ping & Speed Agent / سكربت فحص الاتصال والسرعة المجاني"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300" />
              <span>⚡ Free Ping Agent (سكربت الفحص)</span>
            </button>

            {/* + Add Branch Button */}
            <button
              type="button"
              onClick={() => {
                setEditingBranch(null);
                setIsBranchFormOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm flex items-center gap-1.5 transition-all active:scale-95"
              title="Add New Branch with All Details / إضافة فرع جديد"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Add Branch (إضافة فرع)</span>
            </button>

            {/* + Add Custom Column Button */}
            <button
              type="button"
              onClick={() => setIsAddColumnModalOpen(true)}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              + Add Column
            </button>

            {/* Direct 1-Click Excel Export Button (All Columns + Custom Columns) */}
            <button
              type="button"
              onClick={handleQuickExportExcel}
              className="px-3 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs flex items-center gap-1.5 transition-all active:scale-95"
              title="Download Microsoft Excel (.xls) file with 100% of all columns including new custom columns"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel (.xls)</span>
            </button>

            {/* Excel Import / Export Button */}
            <button
              type="button"
              onClick={() => setIsCsvModalOpen(true)}
              className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-indigo-500" />
              Import / Export
            </button>
          </div>
        </div>

        {/* City Filter Tabs Bar */}
        <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto text-xs scrollbar-none bg-slate-50/30 dark:bg-slate-900/40">
          <button
            type="button"
            onClick={() => setSelectedCity('all')}
            className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all ${
              selectedCity === 'all'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            All Cities ({branches.length})
          </button>

          {cityTabs.map((c) => (
            <button
              type="button"
              key={c.name}
              onClick={() => setSelectedCity(c.name)}
              className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                selectedCity.toLowerCase() === c.name.toLowerCase()
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span>{c.name}</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                selectedCity.toLowerCase() === c.name.toLowerCase()
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
              }`}>
                {c.count}
              </span>
            </button>
          ))}

          {/* Quick status filters */}
          <div className="ml-auto flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'closed' ? 'all' : 'closed')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                statusFilter === 'closed'
                  ? 'bg-amber-500 text-white'
                  : 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
              }`}
            >
              ⚠️ Closed Only ({stats.closed})
            </button>
          </div>
        </div>

        {/* 🌟 ALWAYS-VISIBLE TOP HORIZONTAL SCROLL BAR & COLUMN SLIDER */}
        <div className="bg-slate-100/95 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20 backdrop-blur-md shadow-xs">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
            <span className="flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 shadow-2xs text-indigo-600 dark:text-indigo-400">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Scroll Columns (تمرير الأعمدة):</span>
            </span>

            {/* Quick left/right & start/end buttons */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => scrollTable('start')}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 shadow-2xs hover:text-indigo-600 transition-all text-[11px] font-bold active:scale-95"
                title="Jump to Start / البداية"
              >
                ⏮ Start
              </button>
              <button
                type="button"
                onClick={() => scrollTable('left')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 shadow-2xs hover:text-indigo-600 transition-all flex items-center gap-1 active:scale-95"
                title="Scroll Left / يسار"
              >
                <ChevronLeft className="w-4 h-4 text-indigo-500" />
                <span className="text-[11px] font-bold">Left</span>
              </button>
              <button
                type="button"
                onClick={() => scrollTable('right')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 shadow-2xs hover:text-indigo-600 transition-all flex items-center gap-1 active:scale-95"
                title="Scroll Right / يمين"
              >
                <span className="text-[11px] font-bold">Right</span>
                <ChevronRight className="w-4 h-4 text-indigo-500" />
              </button>
              <button
                type="button"
                onClick={() => scrollTable('end')}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 shadow-2xs hover:text-indigo-600 transition-all text-[11px] font-bold active:scale-95"
                title="Jump to End (Actions & Status) / النهاية"
              >
                End ⏭
              </button>
            </div>
          </div>

          {/* Smooth Draggable Range Slider Track */}
          <div
            className="flex-1 min-w-[180px] max-w-xl flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 shadow-2xs"
            onWheel={(e) => {
              const delta = e.deltaY > 0 ? 8 : -8;
              handleSliderChange(Math.min(100, Math.max(0, scrollPercentage + delta)));
            }}
          >
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">
              Drag Slider:
            </span>
            <input
              type="range"
              min="0"
              max="100"
              value={scrollPercentage}
              onChange={(e) => handleSliderChange(Number(e.target.value))}
              className="w-full accent-indigo-600 dark:accent-indigo-500 cursor-pointer h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none"
              title="Click or drag anywhere on this bar to scroll columns instantly"
            />
            <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 shrink-0 min-w-[36px] text-right">
              {scrollPercentage}%
            </span>
          </div>

          <span className="text-[10px] text-slate-400 font-medium shrink-0 hidden xl:inline">
            Showing all {columns.filter((c) => c.visible).length} columns
          </span>
        </div>

        {/* High-Density Branch Table (Scrolls UP & DOWN smoothly with Mouse Wheel) */}
        <div
          ref={tableContainerRef}
          onScroll={handleTableScroll}
          className="overflow-x-auto overflow-y-auto max-h-[68vh] scroll-smooth overscroll-contain"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 shadow-xs border-b border-slate-200 dark:border-slate-700">
              <tr className="text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                {columns
                  .filter((c) => c.visible)
                  .map((col) => (
                    <th key={col.id} className="py-3 px-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{col.label}</span>
                        {col.isCustom && (
                          <span className="px-1 py-0.2 rounded text-[9px] font-mono bg-indigo-500/10 text-indigo-500 font-bold">
                            CUSTOM
                          </span>
                        )}
                      </div>
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-sans">
              {filteredBranches.length === 0 ? (
                <tr>
                  <td colSpan={columns.filter((c) => c.visible).length} className="py-12 text-center text-slate-400">
                    <Building2 className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    No branches match the current search or filters.
                  </td>
                </tr>
              ) : (
                filteredBranches.map((branch) => {
                  const isClosed = branch.status === 'closed';

                  return (
                    <tr
                      key={branch.id}
                      onClick={() => setSelectedBranch(branch)}
                      className={`hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 transition-colors cursor-pointer group ${
                        isClosed ? 'bg-amber-500/5 dark:bg-amber-500/5' : ''
                      } ${selectedBranch?.id === branch.id ? 'ring-2 ring-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/40' : ''}`}
                    >
                      {columns
                        .filter((c) => c.visible)
                        .map((col) => {
                          // Render each column cell
                          if (col.id === 'branch_code') {
                            const isEditing = editingCell?.branchId === branch.id && editingCell.field === 'branch_code';
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  {isEditing ? (
                                    <input
                                      type="text"
                                      autoFocus
                                      value={editValue}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => setEditValue(e.target.value.toUpperCase())}
                                      onBlur={() => handleSaveEdit(branch.id, 'branch_code')}
                                      onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(branch.id, 'branch_code')}
                                      className="px-2 py-0.5 text-xs rounded border border-indigo-500 font-mono font-bold bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                                    />
                                  ) : (
                                    <span
                                      onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        handleStartEdit(branch.id, 'branch_code', branch.branch_code);
                                      }}
                                      title="Double click to edit Branch Code (كود الفرع)"
                                      className="font-mono font-bold text-slate-900 dark:text-white px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors"
                                    >
                                      {branch.branch_code}
                                    </span>
                                  )}
                                  {branch.district.includes('HQ') || branch.district.includes('الادارة') ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                      🏢 HQ
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                            );
                          }

                          if (col.id === 'city') {
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {branch.city}
                                </span>
                              </td>
                            );
                          }

                          if (col.id === 'district') {
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap font-medium text-slate-700 dark:text-slate-300">
                                {branch.district || '—'}
                              </td>
                            );
                          }

                          if (col.id === 'address') {
                            return (
                              <td
                                key={col.id}
                                className="py-2.5 px-3.5 max-w-xs truncate text-slate-600 dark:text-slate-400"
                                title={branch.address}
                              >
                                {branch.address}
                              </td>
                            );
                          }

                          if (col.id === 'sim_number') {
                            const isEditing = editingCell?.branchId === branch.id && editingCell.field === 'sim_number';
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    value={editValue}
                                    onChange={(e) => setEditValue(e.target.value)}
                                    onBlur={() => handleSaveEdit(branch.id, 'sim_number')}
                                    onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(branch.id, 'sim_number')}
                                    className="px-2 py-1 text-xs rounded border border-indigo-500 font-mono bg-white dark:bg-slate-800"
                                  />
                                ) : (
                                  <div
                                    onDoubleClick={() => handleStartEdit(branch.id, 'sim_number', branch.sim_number)}
                                    className="flex items-center gap-1.5 font-mono text-slate-800 dark:text-slate-200 group cursor-pointer"
                                    title="Double click to edit SIM number"
                                  >
                                    <span>{branch.sim_number || '—'}</span>
                                    {branch.sim_number && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleCopy(branch.sim_number, `sim_${branch.id}`);
                                        }}
                                        className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-indigo-600 transition-opacity p-0.5"
                                        title="Copy SIM number"
                                      >
                                        {copiedKey === `sim_${branch.id}` ? (
                                          <Check className="w-3 h-3 text-emerald-500" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          }

                          if (col.id === 'operator') {
                            const op = branch.operator;
                            const badgeColor =
                              op === 'Mobily'
                                ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20'
                                : op === 'STC'
                                ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20'
                                : op === 'Zain'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                                : op === 'GLOBAL IT'
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                                : 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20';

                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] border ${badgeColor}`}>
                                  {op}
                                </span>
                              </td>
                            );
                          }

                          if (col.id === 'sim_serial') {
                            const isEditing = editingCell?.branchId === branch.id && editingCell.field === 'sim_serial';
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    value={editValue}
                                    onChange={(e) => setEditValue(e.target.value)}
                                    onBlur={() => handleSaveEdit(branch.id, 'sim_serial')}
                                    onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(branch.id, 'sim_serial')}
                                    className="px-2 py-1 text-xs rounded border border-indigo-500 font-mono bg-white dark:bg-slate-800"
                                  />
                                ) : (
                                  <div
                                    onDoubleClick={() => handleStartEdit(branch.id, 'sim_serial', branch.sim_serial)}
                                    className="flex items-center gap-1.5 font-mono text-slate-700 dark:text-slate-300 group cursor-pointer"
                                    title="Double click to edit SIM serial"
                                  >
                                    <span className="font-semibold">{branch.sim_serial || '—'}</span>
                                    {branch.sim_serial && branch.sim_serial !== 'FIBER' && branch.sim_serial !== 'Closed' && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleCopy(branch.sim_serial, `serial_${branch.id}`);
                                        }}
                                        className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-indigo-600 transition-opacity p-0.5"
                                        title="Copy SIM ICCID serial"
                                      >
                                        {copiedKey === `serial_${branch.id}` ? (
                                          <Check className="w-3 h-3 text-emerald-500" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          }

                          if (col.id === 'service_number') {
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap font-mono text-slate-700 dark:text-slate-300">
                                {branch.service_number || '—'}
                              </td>
                            );
                          }

                          if (col.id === 'router_model') {
                            const isRUTX = branch.router_model === 'RUTX50';
                            const isZTE = branch.router_model === 'ZTE';
                            const isHuawei = branch.router_model === 'HUAWEI';

                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-lg font-bold text-[10px] inline-flex items-center gap-1 ${
                                    isRUTX
                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                                      : isZTE
                                      ? 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/30'
                                      : isHuawei
                                      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/30'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  {isRUTX && <Radio className="w-3 h-3 text-amber-500" />}
                                  {branch.router_model}
                                </span>
                              </td>
                            );
                          }

                          if (col.id === 'vendor') {
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap font-medium text-slate-600 dark:text-slate-400">
                                {branch.vendor || '—'}
                              </td>
                            );
                          }

                          if (col.id === 'status') {
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleBranchStatus(branch.id, e)}
                                  className={`group/status px-2.5 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                                    isClosed
                                      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-emerald-500/15 hover:text-emerald-600 hover:border-emerald-500/40 shadow-2xs'
                                      : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-amber-500/15 hover:text-amber-600 hover:border-amber-500/40 shadow-2xs'
                                  }`}
                                  title={
                                    isClosed
                                      ? 'Click to RE-OPEN Branch / انقر لإعادة تفعيل الفرع'
                                      : 'Click to MARK AS CLOSED / انقر لإغلاق الفرع'
                                  }
                                >
                                  {isClosed ? (
                                    <>
                                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                                      <span>Closed (مغلق)</span>
                                      <span className="text-[10px] opacity-0 group-hover/status:opacity-100 text-slate-400 dark:text-slate-500 transition-opacity font-normal">
                                        ⇄ Open
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                      <span>Active</span>
                                      {branch.ping_ms ? (
                                        <span className="text-[10px] font-mono opacity-70">
                                          ({branch.ping_ms}ms)
                                        </span>
                                      ) : null}
                                      <span className="text-[10px] opacity-0 group-hover/status:opacity-100 text-slate-400 dark:text-slate-500 transition-opacity font-normal">
                                        ⇄ Close
                                      </span>
                                    </>
                                  )}
                                </button>
                              </td>
                            );
                          }

                          if (col.id === 'google_maps') {
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                {branch.google_maps_url ? (
                                  <a
                                    href={branch.google_maps_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                  >
                                    <MapPin className="w-3.5 h-3.5" />
                                    Maps GPS
                                    <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                                  </a>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          }

                          if (col.id === 'actions') {
                            const isPinging = pingingId === branch.id;
                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  {/* Quick 1-Click Status Toggle (Close / Re-open) */}
                                  <button
                                    type="button"
                                    onClick={(e) => handleToggleBranchStatus(branch.id, e)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors flex items-center gap-1 ${
                                      isClosed
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-amber-50 hover:text-amber-600 hover:border-amber-300'
                                    }`}
                                    title={isClosed ? 'Re-activate branch / إعادة تفعيل الفرع' : 'Mark branch as closed / إغلاق الفرع'}
                                  >
                                    {isClosed ? '✓ Open' : '✕ Close'}
                                  </button>

                                  {/* Inspect Branch Details Panel (Like Printer Panel) */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedBranch(branch);
                                    }}
                                    className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                                    title="Inspect Branch Details & Hardware / كشف وفحص الفرع والشبكة"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Edit Branch Code & All Details */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingBranch(branch);
                                      setIsBranchFormOpen(true);
                                    }}
                                    className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
                                    title="Edit Branch Code & All Details / تعديل كود وبيانات الفرع"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Ping router button */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handlePingBranch(branch.id);
                                    }}
                                    disabled={isPinging || isClosed}
                                    className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors disabled:opacity-30"
                                    title={isClosed ? 'Branch is closed (Ping disabled)' : 'Ping router / فحص الاتصال'}
                                  >
                                    <Activity className={`w-3.5 h-3.5 ${isPinging ? 'animate-spin text-indigo-600' : ''}`} />
                                  </button>

                                  {/* 1-Click Support Ticket Generator */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setTicketBranch(branch);
                                    }}
                                    className="px-2 py-1 rounded-lg text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 transition-colors flex items-center gap-1"
                                    title="Generate Support Ticket / فتح تذكرة دعم فني"
                                  >
                                    <Headphones className="w-3 h-3" />
                                    Ticket
                                  </button>
                                </div>
                              </td>
                            );
                          }

                          // Custom dynamic column render
                          if (col.isCustom) {
                            const isEditing = editingCell?.branchId === branch.id && editingCell.field === col.id;
                            const val = branch.custom_fields?.[col.id] ?? '';

                            return (
                              <td key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    autoFocus
                                    value={editValue}
                                    onChange={(e) => setEditValue(e.target.value)}
                                    onBlur={() => handleSaveEdit(branch.id, col.id)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(branch.id, col.id)}
                                    className="px-2 py-1 text-xs rounded border border-indigo-500 font-sans bg-white dark:bg-slate-800"
                                  />
                                ) : (
                                  <div
                                    onDoubleClick={() => handleStartEdit(branch.id, col.id, val)}
                                    className="cursor-pointer group flex items-center gap-1 text-slate-700 dark:text-slate-300"
                                    title="Double click to edit cell value"
                                  >
                                    <span>{val ? String(val) : <span className="text-slate-400 italic">Click to enter</span>}</span>
                                    <Edit2 className="w-2.5 h-2.5 opacity-0 group-hover:opacity-40 ml-1" />
                                  </div>
                                )}
                              </td>
                            );
                          }

                          return <td key={col.id} className="py-2.5 px-3.5">—</td>;
                        })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer info bar */}
        <div className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span>Showing {filteredBranches.length} of {branches.length} branches</span>
            <span>•</span>
            <span className="text-indigo-600 dark:text-indigo-400 text-[11px] font-medium">
              💡 Click any branch row to open the Network & Hardware Inspection Panel (كشف تفاصيل الفرع)
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span>Corporate Head Office: 🏢 Jeddah (PHA-26)</span>
          </div>
        </div>
      </div>

      {/* Modals & Slide-over Panels */}
      <CustomColumnModal
        isOpen={isAddColumnModalOpen}
        onClose={() => setIsAddColumnModalOpen(false)}
        onAddColumn={handleAddColumn}
        existingColumns={columns}
      />

      <VendorTicketModal
        isOpen={!!ticketBranch}
        onClose={() => setTicketBranch(null)}
        branch={ticketBranch}
        columns={columns}
      />

      <CsvImportExportModal
        isOpen={isCsvModalOpen}
        onClose={() => setIsCsvModalOpen(false)}
        branches={branches}
        customColumns={columns}
        onImportBranches={handleImportBranches}
      />

      {/* Universal Slide-in Branch Detail & Hardware Inspection Panel (Matches Printer Detail Panel) */}
      {selectedBranch && (
        <BranchDetailPanel
          branch={selectedBranch}
          columns={columns}
          onClose={() => setSelectedBranch(null)}
          onUpdateBranch={handleSaveBranch}
          onEditBranch={(b) => {
            setEditingBranch(b);
            setIsBranchFormOpen(true);
          }}
          onOpenTicket={(b) => {
            setTicketBranch(b);
          }}
          onPingBranch={handlePingBranch}
          onOpenAgentModal={(b) => {
            setSelectedAgentBranchId(b.id);
            setIsPingAgentModalOpen(true);
          }}
        />
      )}

      {/* Branch Form Modal: Add New Branch or Edit Any Branch Details & Code */}
      <BranchFormModal
        isOpen={isBranchFormOpen}
        onClose={() => {
          setIsBranchFormOpen(false);
          setEditingBranch(null);
        }}
        branchToEdit={editingBranch}
        existingBranches={branches}
        customColumns={columns}
        onSaveBranch={handleSaveBranch}
      />

      {/* ⚡ Free Branch Ping & Speed Agent Modal (100% Free - PowerShell, Batch & Live In-Browser Test) */}
      <BranchPingAgentModal
        isOpen={isPingAgentModalOpen}
        onClose={() => setIsPingAgentModalOpen(false)}
        branches={branches}
        initialBranchId={selectedAgentBranchId}
        onApplyTestResult={handleApplyTestResult}
      />

      {/* In-App Delete Custom Column Confirmation Modal */}
      {columnToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <Trash2 className="w-5 h-5" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Remove Custom Column?
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Are you sure you want to remove column <strong>{columnToDelete.label}</strong> across all branches?
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setColumnToDelete(null)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteColumn}
                className="px-4 py-1.5 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-700 text-white"
              >
                Yes, Remove Column
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
