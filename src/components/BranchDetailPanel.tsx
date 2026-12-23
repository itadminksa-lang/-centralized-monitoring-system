/**
 * BranchDetailPanel Component (Branch 360° Slide-Over Drawer)
 *
 * Opens immediately when any branch card is clicked so operators can inspect
 * and manage everything for that site in one place without scrolling:
 * - Branch status (Active/Closed), Delete, and 1-Click branch-specific Windows Agent download
 * - Registered printers & two-way Spooler restart + live agent command queue
 * - Branch Network / SIM / Router telemetry & remote speedtest queuing
 * - Warehouse hardware dispatches & custody history (with Gate Pass PDF & QR sign-off)
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Building2,
  Printer,
  Wifi,
  Package,
  RotateCw,
  Trash2,
  Download,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Terminal,
  ExternalLink,
  Truck,
  QrCode,
  Activity,
  Cpu,
  HardDrive,
  Monitor,
  ArrowUpRight,
  Loader2,
  Link2,
  Plus,
  Search,
  Unlink,
  Headphones,
  Pencil,
} from 'lucide-react';
import { VendorTicketModal } from './network/VendorTicketModal.js';
import { AdminUnlockBanner, isAuthSyncError } from './AdminUnlockBanner.js';
import { BranchMonitoringItem, PrinterMonitoringItem } from '../types/monitoring.js';
import { BranchAssetRecord } from '../types/branchAssets.js';
import { BranchNetworkRecord, CustomColumnDefinition } from '../types/branchNetwork.js';
import { DispatchVoucher, WarehouseItem } from '../types/warehouse.js';
import { StatusBadge } from './StatusBadge.js';
import {
  SAUDI_CITIES,
  getCityMetadata,
  normalizeCityName,
  detectBranchMetadataIssue,
} from '../utils/cityUtils.js';
import { isBranchClosed, setBranchClosedState } from '../utils/branchStatusHelper.js';
import { getAdminAuthHeaders } from '../services/adminApi.js';
import { downloadGatePassPdf } from '../utils/gatePassPdf.js';
import { buildDeliverySignOffUrl } from '../utils/qrDeliveryUrl.js';
import {
  loadBranchNetworkData,
  saveBranchNetworkData,
  loadCustomColumns,
  saveCustomColumns,
} from '../data/branchNetworkSeed.js';
import {
  apiPatchBranchNetworkRecord,
  apiSaveBranchNetworkRecord,
} from '../services/branchNetworkApi.js';
import {
  BranchMatchReason,
  matchBranchNetworkRecord,
  saveBranchNetworkLink,
} from '../utils/branchMatching.js';
import {
  loadPrinterCartridgeOverrides,
  resolvePrinterCartridge,
} from '../utils/printerCartridgeLookup.js';

interface BranchDetailPanelProps {
  branch: BranchMonitoringItem | null;
  printers: PrinterMonitoringItem[];
  onClose: () => void;
  onDownloadAgent: (branch: BranchMonitoringItem, format?: 'ps1' | 'vbs' | 'bat') => void;
  onOpenPrinterDetail: (printer: PrinterMonitoringItem) => void;
  onRestartSpooler: (printer: PrinterMonitoringItem) => void;
  onOpenDeleteBranch?: (branch: BranchMonitoringItem) => void;
  onBranchStatusChanged?: () => void;
  onNavigateToTab?: (tab: 'warehouse' | 'network') => void;
}

type PanelTab = 'printers' | 'specs' | 'network' | 'warehouse';

function isSafeMapsUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const BranchDetailPanel: React.FC<BranchDetailPanelProps> = ({
  branch,
  printers,
  onClose,
  onDownloadAgent,
  onOpenPrinterDetail,
  onRestartSpooler,
  onOpenDeleteBranch,
  onBranchStatusChanged,
  onNavigateToTab,
}) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [activeTab, setActiveTab] = useState<PanelTab>('printers');
  const [statusTick, setStatusTick] = useState(0);

  // Lazy-fetched unified branch datasets (Network + Warehouse + Agent Commands)
  const [isLoadingExtras, setIsLoadingExtras] = useState(false);
  const [allNetworkRecords, setAllNetworkRecords] = useState<BranchNetworkRecord[]>([]);
  const [networkColumns, setNetworkColumns] = useState<CustomColumnDefinition[]>(() =>
    loadCustomColumns()
  );
  const [networkRecord, setNetworkRecord] = useState<BranchNetworkRecord | null>(null);
  const [networkMatchReason, setNetworkMatchReason] = useState<BranchMatchReason | null>(null);
  const [usedLocalNetworkFallback, setUsedLocalNetworkFallback] = useState(false);
  const [isLinkPickerOpen, setIsLinkPickerOpen] = useState(false);
  const [linkSearchQuery, setLinkSearchQuery] = useState('');
  const [isAddNetworkOpen, setIsAddNetworkOpen] = useState(false);
  const [isSavingNetwork, setIsSavingNetwork] = useState(false);
  const [networkFormError, setNetworkFormError] = useState<string | null>(null);
  const [newOperator, setNewOperator] = useState<BranchNetworkRecord['operator']>('STC');
  const [newVendor, setNewVendor] = useState<BranchNetworkRecord['vendor']>('STC');
  const [newRouterModel, setNewRouterModel] = useState<BranchNetworkRecord['router_model']>('ZTE');
  const [newSimNumber, setNewSimNumber] = useState('');
  const [newSimSerial, setNewSimSerial] = useState('');
  const [newServiceNumber, setNewServiceNumber] = useState('');
  const [newDistrict, setNewDistrict] = useState('');
  const [newAddress, setNewAddress] = useState('');

  const [branchDispatches, setBranchDispatches] = useState<DispatchVoucher[]>([]);
  const [branchWarehouseItems, setBranchWarehouseItems] = useState<WarehouseItem[]>([]);
  const [branchCommands, setBranchCommands] = useState<any[]>([]);
  const [branchAssetRecord, setBranchAssetRecord] = useState<BranchAssetRecord | null>(null);
  const [commandActionMsg, setCommandActionMsg] = useState<string | null>(null);
  const [isQueueingSpeedtest, setIsQueueingSpeedtest] = useState(false);
  const [isQueueingDiagnostics, setIsQueueingDiagnostics] = useState(false);
  const [isTicketModalOpen, setIsTicketModalOpen] = useState(false);
  const [isEditingBranchMeta, setIsEditingBranchMeta] = useState(false);
  const [editBranchName, setEditBranchName] = useState('');
  const [editBranchCode, setEditBranchCode] = useState('');
  const [editBranchCity, setEditBranchCity] = useState('');
  const [isSavingBranchMeta, setIsSavingBranchMeta] = useState(false);
  const [branchMetaError, setBranchMetaError] = useState<string | null>(null);
  const [isTogglingClosed, setIsTogglingClosed] = useState(false);
  const [branchStatusError, setBranchStatusError] = useState<string | null>(null);

  const branchPrinters = useMemo(() => {
    if (!branch) return [];
    return printers.filter((p) => p.branch_id === branch.id);
  }, [branch, printers]);

  useEffect(() => {
    if (branch) {
      closeButtonRef.current?.focus();
    }
  }, [branch?.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && branch) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [branch, onClose]);

  useEffect(() => {
    if (!branch) return;
    let active = true;
    setCommandActionMsg(null);
    setNetworkFormError(null);
    setIsLinkPickerOpen(false);
    setIsAddNetworkOpen(false);
    setIsTicketModalOpen(false);
    setIsEditingBranchMeta(false);
    setBranchMetaError(null);
    setBranchStatusError(null);
    setEditBranchName(branch.name || '');
    setEditBranchCode(branch.branch_code || '');
    const normCity = normalizeCityName(branch.city);
    setEditBranchCity(normCity === 'Unknown' ? '' : normCity);
    setLinkSearchQuery('');
    setIsLoadingExtras(true);

    const loadUnifiedBranchData = async () => {
      const headers = getAdminAuthHeaders();
      const targetCode = branch.branch_code.trim().toLowerCase();
      const targetName = branch.name.trim().toLowerCase();

      const [netRes, whRes, cmdRes, assetRes] = await Promise.allSettled([
        fetch('/api/branch-network', { headers }),
        fetch('/api/warehouse', { headers }),
        fetch(
          `/api/monitoring/commands?branch_code=${encodeURIComponent(branch.branch_code)}&limit=6`,
          { headers }
        ),
        fetch('/api/branch-assets', { headers }),
      ]);

      if (!active) return;

      let netList: BranchNetworkRecord[] = [];
      let fellBackToLocal = false;

      if (netRes.status === 'fulfilled' && netRes.value.ok) {
        const netJson = await netRes.value.json().catch(() => null);
        if (Array.isArray(netJson?.data?.branches)) {
          netList = netJson.data.branches;
          saveBranchNetworkData(netList);
        }
        if (Array.isArray(netJson?.data?.columns)) {
          setNetworkColumns(netJson.data.columns);
          saveCustomColumns(netJson.data.columns);
        }
      } else {
        setNetworkColumns(loadCustomColumns());
      }

      if (netList.length === 0) {
        netList = loadBranchNetworkData();
        fellBackToLocal = true;
      }

      setAllNetworkRecords(netList);
      setUsedLocalNetworkFallback(fellBackToLocal);

      const matchResult = matchBranchNetworkRecord(branch, netList);
      setNetworkRecord(matchResult.record);
      setNetworkMatchReason(matchResult.reason);

      if (whRes.status === 'fulfilled' && whRes.value.ok) {
        const whJson = await whRes.value.json().catch(() => null);
        const allDispatches: DispatchVoucher[] = Array.isArray(whJson?.data?.dispatches)
          ? whJson.data.dispatches
          : [];
        const allItems: WarehouseItem[] = Array.isArray(whJson?.data?.items)
          ? whJson.data.items
          : [];

        const matchedDispatches = allDispatches.filter(
          (d) =>
            d.destination_branch_id === branch.id ||
            d.destination_branch_id.trim().toLowerCase() === targetCode ||
            d.destination_branch_name.trim().toLowerCase() === targetName
        );
        const matchedItems = allItems.filter(
          (i) =>
            i.current_branch_id === branch.id ||
            (i.current_branch_id && i.current_branch_id.trim().toLowerCase() === targetCode) ||
            (i.current_branch_name && i.current_branch_name.trim().toLowerCase() === targetName)
        );
        setBranchDispatches(matchedDispatches);
        setBranchWarehouseItems(matchedItems);
      } else {
        setBranchDispatches([]);
        setBranchWarehouseItems([]);
      }

      if (cmdRes.status === 'fulfilled' && cmdRes.value.ok) {
        const cmdJson = await cmdRes.value.json().catch(() => null);
        setBranchCommands(Array.isArray(cmdJson?.data) ? cmdJson.data : []);
      } else {
        setBranchCommands([]);
      }

      if (assetRes.status === 'fulfilled' && assetRes.value.ok) {
        const assetJson = await assetRes.value.json().catch(() => null);
        const list: BranchAssetRecord[] = Array.isArray(assetJson?.data?.assets)
          ? assetJson.data.assets
          : [];
        const matchedAsset =
          list.find((a) => a.branch_code.trim().toLowerCase() === targetCode) || null;
        setBranchAssetRecord(matchedAsset);
      } else {
        setBranchAssetRecord(null);
      }

      if (active) setIsLoadingExtras(false);
    };

    void loadUnifiedBranchData();
    return () => {
      active = false;
    };
  }, [branch?.id, branch?.branch_code, branch?.name]);

  const candidateNetworkRecords = useMemo(() => {
    const q = linkSearchQuery.trim().toLowerCase();
    const branchCityNorm = branch?.city ? normalizeCityName(branch.city).toLowerCase() : '';
    const filtered = allNetworkRecords.filter((r) => {
      if (!q) return true;
      return (
        r.branch_code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        (r.district || '').toLowerCase().includes(q) ||
        (r.sim_number || '').toLowerCase().includes(q) ||
        (r.operator || '').toLowerCase().includes(q) ||
        (r.router_model || '').toLowerCase().includes(q)
      );
    });
    return [...filtered]
      .sort((a, b) => {
        const aSameCity = branchCityNorm && normalizeCityName(a.city).toLowerCase() === branchCityNorm ? 0 : 1;
        const bSameCity = branchCityNorm && normalizeCityName(b.city).toLowerCase() === branchCityNorm ? 0 : 1;
        if (aSameCity !== bSameCity) return aSameCity - bSameCity;
        return a.branch_code.localeCompare(b.branch_code, undefined, { numeric: true, sensitivity: 'base' });
      })
      .slice(0, 30);
  }, [allNetworkRecords, linkSearchQuery, branch?.city]);

  if (!branch) return null;

  const cityMeta = getCityMetadata(branch.city);
  const closed = isBranchClosed(branch.branch_code, branch.is_active);
  void statusTick;

  const handleToggleClosed = async () => {
    const nextIsActive = closed;
    setIsTogglingClosed(true);
    setBranchStatusError(null);
    try {
      const res = await fetch(`/api/admin/branches/${encodeURIComponent(branch.id)}`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({ is_active: nextIsActive }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          body?.error?.message ||
            (res.status === 401 || res.status === 403
              ? 'Authentication required (401): Enter Admin Passcode to update branch status.'
              : 'Failed to update branch status in database')
        );
      }
      setBranchClosedState(branch.branch_code, !nextIsActive);
      setStatusTick((t) => t + 1);
      onBranchStatusChanged?.();
    } catch (err: any) {
      setBranchStatusError(err?.message || 'Unable to update branch status in database.');
    } finally {
      setIsTogglingClosed(false);
    }
  };

  const handleLinkNetworkRecord = async (record: BranchNetworkRecord) => {
    setNetworkFormError(null);
    saveBranchNetworkLink(branch.branch_code, record.id);
    setNetworkRecord(record);
    setNetworkMatchReason('manual');
    setIsLinkPickerOpen(false);
    setIsAddNetworkOpen(false);

    try {
      const patched = await apiPatchBranchNetworkRecord(record.id, {
        custom_fields: {
          ...(record.custom_fields || {}),
          linked_branch_code: branch.branch_code.trim().toUpperCase(),
        },
      });
      setAllNetworkRecords(patched.snapshot.branches);
      saveBranchNetworkData(patched.snapshot.branches);
      setNetworkRecord(patched.branch);
    } catch {
      // Local browser link persists even when unauthenticated or offline
    }
  };

  const handleUnlinkNetworkRecord = async () => {
    const prev = networkRecord;
    saveBranchNetworkLink(branch.branch_code, '__UNLINKED__');
    setNetworkRecord(null);
    setNetworkMatchReason(null);
    setIsLinkPickerOpen(true);

    if (prev?.custom_fields?.linked_branch_code) {
      try {
        const nextFields = { ...prev.custom_fields, linked_branch_code: '' };
        const patched = await apiPatchBranchNetworkRecord(prev.id, { custom_fields: nextFields });
        setAllNetworkRecords(patched.snapshot.branches);
        saveBranchNetworkData(patched.snapshot.branches);
      } catch {
        // Ignore if server auth is locked
      }
    }
  };

  const handleCreateNetworkRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingNetwork(true);
    setNetworkFormError(null);
    try {
      const code = branch.branch_code.trim().toUpperCase();
      const recordPayload: BranchNetworkRecord = {
        id: code.toLowerCase().replace(/[^a-z0-9]/g, '') || `branch_${Date.now()}`,
        branch_code: code,
        name: branch.name,
        city: cityMeta.nameEn,
        district: newDistrict.trim(),
        address: newAddress.trim() || branch.name,
        google_maps_url: '',
        sim_number: newSimNumber.trim(),
        sim_serial: newSimSerial.trim() || 'ACTIVE-SIM',
        service_number: newServiceNumber.trim() || '—',
        router_model: newRouterModel,
        operator: newOperator,
        vendor: newVendor,
        status: closed ? 'closed' : 'active',
        custom_fields: {
          linked_branch_code: code,
        },
      };

      const saved = await apiSaveBranchNetworkRecord(recordPayload);
      saveBranchNetworkLink(code, saved.branch.id);
      setAllNetworkRecords(saved.snapshot.branches);
      saveBranchNetworkData(saved.snapshot.branches);
      setNetworkRecord(saved.branch);
      setNetworkMatchReason('exact_code');
      setIsAddNetworkOpen(false);
      setIsLinkPickerOpen(false);
      setUsedLocalNetworkFallback(false);
    } catch (err: any) {
      setNetworkFormError(err?.message || 'Unable to save SIM/Router record.');
    } finally {
      setIsSavingNetwork(false);
    }
  };

  const handleQueueBranchSpeedtest = async () => {
    setIsQueueingSpeedtest(true);
    setCommandActionMsg(null);
    try {
      const res = await fetch(
        `/api/monitoring/branches/${encodeURIComponent(branch.branch_code)}/commands`,
        {
          method: 'POST',
          headers: getAdminAuthHeaders(),
          body: JSON.stringify({ command_type: 'run_speedtest' }),
        }
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(body?.error?.message || 'Failed to queue speedtest command');
      }
      setCommandActionMsg(`Queued speedtest command (${body.data?.id || 'pending'}) for ${branch.branch_code}.`);
      if (body?.data) {
        setBranchCommands((prev) => [body.data, ...prev].slice(0, 6));
      }
    } catch (err: any) {
      setCommandActionMsg(err?.message || 'Unable to queue speedtest.');
    } finally {
      setIsQueueingSpeedtest(false);
    }
  };

  const handleQueueBranchDiagnostics = async () => {
    setIsQueueingDiagnostics(true);
    setCommandActionMsg(null);
    try {
      const res = await fetch(
        `/api/monitoring/branches/${encodeURIComponent(branch.branch_code)}/commands`,
        {
          method: 'POST',
          headers: getAdminAuthHeaders(),
          body: JSON.stringify({ command_type: 'diagnostics' }),
        }
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(body?.error?.message || 'Failed to queue PC hardware scan');
      }
      setCommandActionMsg(
        `Queued live PC hardware scan (${body.data?.id || 'pending'}) for ${branch.branch_code}.`
      );
      if (body?.data) {
        setBranchCommands((prev) => [body.data, ...prev].slice(0, 6));
      }
    } catch (err: any) {
      setCommandActionMsg(err?.message || 'Unable to queue hardware scan.');
    } finally {
      setIsQueueingDiagnostics(false);
    }
  };

  const branchPcProfiles = branchAssetRecord?.pc_profiles || [];
  const branchMetaIssue = detectBranchMetadataIssue(branch);

  const saveBranchMeta = async () => {
    const cleanName = editBranchName.trim();
    const cleanCode = editBranchCode.trim().toUpperCase();
    const cleanCity = editBranchCity.trim();
    if (!cleanName || !cleanCode) {
      setBranchMetaError('Branch Name and Branch Code are required.');
      return;
    }
    setIsSavingBranchMeta(true);
    setBranchMetaError(null);
    try {
      const res = await fetch(`/api/admin/branches/${encodeURIComponent(branch.id)}`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          name: cleanName,
          branch_code: cleanCode,
          city: cleanCity || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          body?.error?.message ||
            (res.status === 401 || res.status === 403
              ? 'Authentication required (401): Enter Admin Passcode to save branch changes.'
              : 'Failed to update branch details')
        );
      }
      setIsEditingBranchMeta(false);
      onBranchStatusChanged?.();
    } catch (err: any) {
      setBranchMetaError(err?.message || 'Unable to update branch.');
    } finally {
      setIsSavingBranchMeta(false);
    }
  };

  const handleSaveBranchMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveBranchMeta();
  };

  return (
    <>
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs z-50 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="branch-360-title"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col focus:outline-none"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0">
                <Building2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2
                    id="branch-360-title"
                    className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug"
                  >
                    {branch.name}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    {branch.branch_code}
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap mt-1 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      branchMetaIssue
                        ? 'text-amber-700 dark:text-amber-300 font-semibold'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span>{cityMeta.emoji}</span>
                    <span>{cityMeta.nameEn}</span>
                    {cityMeta.nameAr && cityMeta.nameAr !== cityMeta.nameEn && (
                      <span className="text-slate-400">({cityMeta.nameAr})</span>
                    )}
                  </span>

                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                      closed
                        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                    }`}
                  >
                    {closed ? 'Closed Site' : 'Active Site'}
                  </span>

                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                      branch.agent_status === 'online'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                        : branch.agent_status === 'offline'
                        ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                        : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {branch.agent_status === 'online'
                      ? `Agent Online${branch.agent_hostname ? ` (${branch.agent_hostname})` : ''}`
                      : branch.agent_status === 'offline'
                      ? 'Agent Offline'
                      : 'No Agent Installed'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setBranchMetaError(null);
                  setEditBranchName(branch.name || '');
                  setEditBranchCode(branch.branch_code || '');
                  const normCity = normalizeCityName(branch.city);
                  setEditBranchCity(normCity === 'Unknown' ? '' : normCity);
                  setIsEditingBranchMeta((v) => !v);
                }}
                title="Edit Branch Name, Code, or City"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                ref={closeButtonRef}
                onClick={onClose}
                aria-label="Close branch panel"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {isEditingBranchMeta && (
            <form
              onSubmit={(e) => void handleSaveBranchMeta(e)}
              className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  Edit Branch Name, Code & City
                </span>
                {branchMetaIssue && (branchMetaIssue.suggestedCity || branchMetaIssue.suggestedName) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (branchMetaIssue.suggestedCity) setEditBranchCity(branchMetaIssue.suggestedCity);
                      if (branchMetaIssue.suggestedName) setEditBranchName(branchMetaIssue.suggestedName);
                    }}
                    className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[11px] font-semibold cursor-pointer"
                  >
                    Apply Suggested Fix
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="block sm:col-span-2">
                  <span className="text-[10px] font-semibold uppercase text-slate-400">Branch Name</span>
                  <input
                    type="text"
                    value={editBranchName}
                    onChange={(e) => setEditBranchName(e.target.value)}
                    required
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] font-semibold uppercase text-slate-400">Branch Code</span>
                  <input
                    type="text"
                    value={editBranchCode}
                    onChange={(e) => setEditBranchCode(e.target.value)}
                    required
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs uppercase"
                  />
                </label>

                <label className="block sm:col-span-2">
                  <span className="text-[10px] font-semibold uppercase text-slate-400">City</span>
                  <select
                    value={
                      !editBranchCity
                        ? ''
                        : SAUDI_CITIES.some((c) => c.nameEn === editBranchCity)
                        ? editBranchCity
                        : '__custom__'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val !== '__custom__') setEditBranchCity(val);
                    }}
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                  >
                    <option value="">-- Select Saudi City --</option>
                    {SAUDI_CITIES.map((c) => (
                      <option key={c.id} value={c.nameEn}>
                        {c.emoji} {c.nameEn}{c.nameAr && c.nameAr !== c.nameEn ? ` (${c.nameAr})` : ''}
                      </option>
                    ))}
                    <option value="__custom__">Other / Custom City</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] font-semibold uppercase text-slate-400">Custom City</span>
                  <input
                    type="text"
                    value={editBranchCity}
                    onChange={(e) => setEditBranchCity(e.target.value)}
                    placeholder="e.g. Jeddah"
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                  />
                </label>
              </div>

              {branchMetaError && (
                isAuthSyncError(branchMetaError) ? (
                  <AdminUnlockBanner
                    compact
                    message={branchMetaError}
                    onUnlocked={() => saveBranchMeta()}
                  />
                ) : (
                  <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                    {branchMetaError}
                  </div>
                )
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingBranchMeta(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingBranchMeta}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSavingBranchMeta ? 'Saving...' : 'Save Branch'}
                </button>
              </div>
            </form>
          )}

          {/* Quick Branch Actions */}
          <div className="space-y-2">
            <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Unified Branch Agent ({branch.branch_code}) — Printers + Net + PC Specs
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Silent (No Window)
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => onDownloadAgent(branch, 'ps1')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PowerShell (.ps1 — All-in-One)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadAgent(branch, 'vbs')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Zero-Window (.vbs)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadAgent(branch, 'bat')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Console (.bat)</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isTogglingClosed}
                onClick={() => void handleToggleClosed()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  closed
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200'
                }`}
              >
                <span>
                  {isTogglingClosed
                    ? 'Saving...'
                    : closed
                    ? 'Re-Open Site'
                    : 'Mark Closed'}
                </span>
              </button>

              {onOpenDeleteBranch && (
                <button
                  type="button"
                  onClick={() => onOpenDeleteBranch(branch)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Branch</span>
                </button>
              )}
            </div>

            {branchStatusError && (
              isAuthSyncError(branchStatusError) ? (
                <AdminUnlockBanner
                  compact
                  message={branchStatusError}
                  onUnlocked={() => handleToggleClosed()}
                />
              ) : (
                <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-200">
                  {branchStatusError}
                </div>
              )
            )}
          </div>
        </div>

        {/* Unified Panel Section Tabs */}
        <div className="px-4 sm:px-5 pt-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('printers')}
            className={`pb-2.5 px-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'printers'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Printers ({branchPrinters.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('specs')}
            className={`pb-2.5 px-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'specs'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>PC Specs ({branchPcProfiles.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('network')}
            className={`pb-2.5 px-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'network'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>Network & SIM {networkRecord ? '• Linked' : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('warehouse')}
            className={`pb-2.5 px-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'warehouse'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Warehouse Custody ({branchDispatches.length})</span>
          </button>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {activeTab === 'printers' && (
            <>
              {/* Printer KPI Strip */}
              <div className="grid grid-cols-4 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block">Total</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {branch.total_printers}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60">
                  <span className="text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400 block">Online</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    {branch.connected_printers}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
                  <span className="text-[10px] font-semibold uppercase text-amber-700 dark:text-amber-400 block">Problem</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
                    {branch.problem_printers}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60">
                  <span className="text-[10px] font-semibold uppercase text-rose-700 dark:text-rose-400 block">Offline</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300">
                    {branch.disconnected_printers}
                  </span>
                </div>
              </div>

              {/* Branch Printers List */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Assigned Hardware Printers
                </h3>

                {branchPrinters.length === 0 ? (
                  <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2.5">
                    <Cpu className="w-7 h-7 text-slate-400 mx-auto" />
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      No printers registered at {branch.branch_code} yet
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      Download and run the 1-Click BIXOLON Agent for {branch.branch_code} on this branch's cashier PC to auto-discover USB thermal & label printers.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {branchPrinters.map((p) => (
                      <div
                        key={p.id}
                        className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {p.printer_name}
                            </span>
                            <StatusBadge status={p.status} size="sm" />
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            {[p.manufacturer, p.model, p.device_identifier].filter(Boolean).join(' • ') || p.printer_type}
                          </div>
                          {(() => {
                            const supply = resolvePrinterCartridge(p, loadPrinterCartridgeOverrides());
                            if (supply.source === 'unknown') return null;
                            return (
                              <div className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                <span>Supply / Cartridge: {supply.supplyModel}</span>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onRestartSpooler(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 whitespace-nowrap cursor-pointer"
                          >
                            <RotateCw className="w-3 h-3" />
                            <span>Restart Spooler</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenPrinterDetail(p)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 whitespace-nowrap cursor-pointer"
                          >
                            Inspect
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Agent Commands for this Branch */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Recent Agent Commands</span>
                  </h3>
                  <button
                    type="button"
                    disabled={isQueueingSpeedtest}
                    onClick={() => void handleQueueBranchSpeedtest()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Activity className="w-3 h-3 text-indigo-500" />
                    <span>{isQueueingSpeedtest ? 'Queueing...' : 'Queue Speedtest'}</span>
                  </button>
                </div>

                {commandActionMsg && (
                  <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-800 dark:text-indigo-200">
                    {commandActionMsg}
                  </div>
                )}

                {branchCommands.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No remote commands queued for {branch.branch_code} yet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {branchCommands.slice(0, 4).map((cmd) => (
                      <div
                        key={cmd.id}
                        className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                            {cmd.command_type}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {cmd.stdout || cmd.printer_name || cmd.id}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {cmd.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'network' && (
            <div className="space-y-4">
              {isLoadingExtras ? (
                <div className="p-8 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-600 mx-auto" />
                </div>
              ) : (
                <>
                  {usedLocalNetworkFallback && (
                    <AdminUnlockBanner
                      compact
                      message="Showing cached SIM & Router fleet data. Enter Admin Passcode to sync live changes."
                      onUnlocked={() => {
                        setUsedLocalNetworkFallback(false);
                        const headers = getAdminAuthHeaders();
                        void fetch('/api/branch-network', { headers })
                          .then((r) => (r.ok ? r.json() : null))
                          .then((j) => {
                            if (Array.isArray(j?.data?.branches)) {
                              setAllNetworkRecords(j.data.branches);
                              saveBranchNetworkData(j.data.branches);
                              const m = matchBranchNetworkRecord(branch, j.data.branches);
                              setNetworkRecord(m.record);
                              setNetworkMatchReason(m.reason);
                            }
                            if (Array.isArray(j?.data?.columns)) {
                              setNetworkColumns(j.data.columns);
                              saveCustomColumns(j.data.columns);
                            }
                          })
                          .catch(() => {});
                      }}
                    />
                  )}

                  {networkRecord && (
                    <>
                      {/* Linked Record Banner */}
                      <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                              {networkRecord.branch_code}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                networkRecord.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : networkRecord.status === 'maintenance'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                              }`}
                            >
                              {networkRecord.status}
                            </span>
                            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              {networkMatchReason === 'manual'
                                ? 'Manually Linked'
                                : networkMatchReason === 'numeric_code'
                                ? 'Auto-Matched by Branch #'
                                : networkMatchReason === 'name'
                                ? 'Matched by Name'
                                : 'Exact Code Match'}
                            </span>
                          </div>
                          <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {networkRecord.name}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setIsLinkPickerOpen((v) => !v)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>{isLinkPickerOpen ? 'Close' : 'Change'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUnlinkNetworkRecord()}
                            title="Unlink SIM/Router record"
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 cursor-pointer"
                          >
                            <Unlink className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Core Connectivity & SIM Grid */}
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            ISP / Operator & Vendor
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white mt-0.5 block">
                            {networkRecord.operator} ({networkRecord.vendor})
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            Router Hardware
                          </span>
                          <span className="font-bold font-mono text-slate-900 dark:text-white mt-0.5 block">
                            {networkRecord.router_model}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            SIM Number (MSISDN)
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5 block">
                            {networkRecord.sim_number || 'N/A'}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            SIM ICCID / Serial
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5 block break-all">
                            {networkRecord.sim_serial || 'N/A'}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            Service / Circuit #
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5 block">
                            {networkRecord.service_number || 'N/A'}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            District / Region
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">
                            {[networkRecord.city, networkRecord.district].filter(Boolean).join(' • ') || 'N/A'}
                          </span>
                        </div>
                      </div>

                      {/* WAN Speed & Ping Telemetry */}
                      {(networkRecord.ping_ms !== undefined ||
                        networkRecord.download_mbps !== undefined ||
                        networkRecord.upload_mbps !== undefined ||
                        networkRecord.packet_loss !== undefined ||
                        networkRecord.last_checked) && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] uppercase font-semibold text-slate-400">
                              WAN Latency & Speed Metrics
                            </span>
                            {networkRecord.last_checked && (
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                Checked: {networkRecord.last_checked}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-4 gap-2 text-center">
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                              <span className="text-[10px] text-slate-400 block">Ping</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {networkRecord.ping_ms !== undefined ? `${networkRecord.ping_ms} ms` : '—'}
                              </span>
                            </div>
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                              <span className="text-[10px] text-slate-400 block">Down</span>
                              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                                {networkRecord.download_mbps !== undefined ? `${networkRecord.download_mbps} Mbps` : '—'}
                              </span>
                            </div>
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                              <span className="text-[10px] text-slate-400 block">Up</span>
                              <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                                {networkRecord.upload_mbps !== undefined ? `${networkRecord.upload_mbps} Mbps` : '—'}
                              </span>
                            </div>
                            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                              <span className="text-[10px] text-slate-400 block">Loss</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {networkRecord.packet_loss !== undefined ? `${networkRecord.packet_loss}%` : '—'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Site Location & Maps */}
                      {(networkRecord.district || networkRecord.address || networkRecord.google_maps_url) && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 text-xs space-y-1">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            Site Location
                          </span>
                          <p className="text-slate-700 dark:text-slate-200">
                            {[networkRecord.district, networkRecord.address].filter(Boolean).join(' — ') || branch.name}
                          </p>
                          {isSafeMapsUrl(networkRecord.google_maps_url) && (
                            <a
                              href={networkRecord.google_maps_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold hover:underline pt-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Open in Google Maps</span>
                            </a>
                          )}
                        </div>
                      )}

                      {/* Notes & Custom Columns */}
                      {(networkRecord.notes ||
                        (networkRecord.custom_fields &&
                          Object.entries(networkRecord.custom_fields).some(
                            ([k, v]) => k !== 'linked_branch_code' && String(v).trim() !== ''
                          ))) && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 text-xs space-y-2">
                          {networkRecord.notes && (
                            <div>
                              <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                                Network Notes
                              </span>
                              <p className="text-slate-700 dark:text-slate-200 mt-0.5">{networkRecord.notes}</p>
                            </div>
                          )}
                          {networkRecord.custom_fields &&
                            Object.entries(networkRecord.custom_fields)
                              .filter(([k, v]) => k !== 'linked_branch_code' && String(v).trim() !== '')
                              .map(([key, val]) => (
                                <div key={key} className="flex items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-700/60 pt-1.5">
                                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    {key}
                                  </span>
                                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                                    {String(val)}
                                  </span>
                                </div>
                              ))}
                        </div>
                      )}
                    </>
                  )}

                  {/* Unmatched State Banner */}
                  {!networkRecord && !isAddNetworkOpen && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2.5">
                      <Wifi className="w-6 h-6 text-slate-400 mx-auto" />
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        No automatic SIM / Router row matched for {branch.branch_code}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Select an existing Branch Network row below to link it permanently, or add a new SIM/Router entry.
                      </p>
                      <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                        <button
                          type="button"
                          onClick={() => setIsAddNetworkOpen(true)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Internet / SIM for {branch.branch_code}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Quick Add Form */}
                  {isAddNetworkOpen && (
                    <form
                      onSubmit={(e) => void handleCreateNetworkRecord(e)}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-900 dark:text-white">
                          Add Internet / SIM Record ({branch.branch_code})
                        </h4>
                        <button
                          type="button"
                          onClick={() => setIsAddNetworkOpen(false)}
                          className="text-slate-400 hover:text-slate-600 text-[11px] font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>

                      {networkFormError && (
                        <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-[11px]">
                          {networkFormError}
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2">
                        <label className="space-y-1">
                          <span className="text-[10px] font-semibold text-slate-500 block">Operator</span>
                          <select
                            value={newOperator}
                            onChange={(e) => setNewOperator(e.target.value as BranchNetworkRecord['operator'])}
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                          >
                            <option value="STC">STC</option>
                            <option value="Mobily">Mobily</option>
                            <option value="Zain">Zain</option>
                            <option value="GLOBAL IT">GLOBAL IT</option>
                            <option value="FIBER">FIBER</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-semibold text-slate-500 block">Vendor</span>
                          <select
                            value={newVendor}
                            onChange={(e) => setNewVendor(e.target.value as BranchNetworkRecord['vendor'])}
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                          >
                            <option value="STC">STC</option>
                            <option value="Mobily">Mobily</option>
                            <option value="Global IT">Global IT</option>
                            <option value="Zain">Zain</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-semibold text-slate-500 block">Router</span>
                          <select
                            value={newRouterModel}
                            onChange={(e) => setNewRouterModel(e.target.value as BranchNetworkRecord['router_model'])}
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                          >
                            <option value="ZTE">ZTE</option>
                            <option value="RUTX50">RUTX50</option>
                            <option value="HUAWEI">HUAWEI</option>
                            <option value="FIBER">FIBER</option>
                            <option value="STC">STC</option>
                            <option value="Other">Other</option>
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={newSimNumber}
                          onChange={(e) => setNewSimNumber(e.target.value)}
                          placeholder="SIM Number (e.g. 05...)"
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                        <input
                          type="text"
                          value={newServiceNumber}
                          onChange={(e) => setNewServiceNumber(e.target.value)}
                          placeholder="Service / Circuit #"
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={newSimSerial}
                          onChange={(e) => setNewSimSerial(e.target.value)}
                          placeholder="SIM ICCID / Serial"
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                        <input
                          type="text"
                          value={newDistrict}
                          onChange={(e) => setNewDistrict(e.target.value)}
                          placeholder="District"
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                      </div>

                      <input
                        type="text"
                        value={newAddress}
                        onChange={(e) => setNewAddress(e.target.value)}
                        placeholder="Street Address (optional)"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                      />

                      <button
                        type="submit"
                        disabled={isSavingNetwork}
                        className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {isSavingNetwork ? 'Saving...' : `Save & Link to ${branch.branch_code}`}
                      </button>
                    </form>
                  )}

                  {/* Link Existing Record Picker (shown when unmatched or when user clicks Change) */}
                  {(!networkRecord || isLinkPickerOpen) && !isAddNetworkOpen && allNetworkRecords.length > 0 && (
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Link From Branch Network & SIM Sheet
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {allNetworkRecords.length} total rows
                        </span>
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={linkSearchQuery}
                          onChange={(e) => setLinkSearchQuery(e.target.value)}
                          placeholder="Search code (PHA-107), city, SIM, router, or Arabic street..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                        {candidateNetworkRecords.length === 0 ? (
                          <p className="text-[11px] text-slate-400 text-center py-3">
                            No SIM/Router records match your search.
                          </p>
                        ) : (
                          candidateNetworkRecords.map((rec) => (
                            <div
                              key={rec.id}
                              className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                    {rec.branch_code}
                                  </span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                    {rec.city}
                                  </span>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                    {rec.operator} • {rec.router_model}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-700 dark:text-slate-200 truncate">
                                  {rec.name} {rec.sim_number ? `• ${rec.sim_number}` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleLinkNetworkRecord(rec)}
                                className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shrink-0 cursor-pointer"
                              >
                                Link
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={isQueueingSpeedtest}
                        onClick={() => void handleQueueBranchSpeedtest()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                        <span>{isQueueingSpeedtest ? 'Queueing...' : 'Queue Agent Speedtest'}</span>
                      </button>

                      {networkRecord && (
                        <button
                          type="button"
                          onClick={() => setIsTicketModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        >
                          <Headphones className="w-3.5 h-3.5" />
                          <span>Support Ticket</span>
                        </button>
                      )}
                    </div>

                    {onNavigateToTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateToTab('network');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <span>Full SIM Fleet</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {commandActionMsg && (
                    <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-800 dark:text-indigo-200">
                      {commandActionMsg}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'warehouse' && (
            <div className="space-y-4">
              {isLoadingExtras ? (
                <div className="p-8 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-600 mx-auto" />
                </div>
              ) : (
                <>
                  {branchWarehouseItems.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Active Hardware Custody at Branch ({branchWarehouseItems.length})
                      </h3>
                      <div className="space-y-2">
                        {branchWarehouseItems.map((item) => (
                          <div
                            key={item.id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900 dark:text-white">
                                {item.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {item.item_code} • SN: {item.serial_number}
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {item.status.replace('_', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Dispatch Gate Passes ({branchDispatches.length})
                      </h3>
                      {onNavigateToTab && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateToTab('warehouse');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          <span>Dispatch Equipment</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {branchDispatches.length === 0 ? (
                      <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                        <Truck className="w-7 h-7 text-slate-400 mx-auto" />
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          No warehouse dispatches recorded for {branch.branch_code}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {branchDispatches.map((v) => {
                          const qrUrl = buildDeliverySignOffUrl(v.delivery_token);
                          return (
                            <div
                              key={v.id}
                              className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                  {v.voucher_number}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    v.status === 'delivered'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : v.status === 'returned'
                                      ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  }`}
                                >
                                  {v.status.replace('_', ' ')}
                                </span>
                              </div>

                              <div className="font-semibold text-slate-900 dark:text-white">
                                {v.equipment_name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {v.received_by
                                  ? `Received by ${v.received_by} (${v.received_at || 'Recorded'})`
                                  : `Courier: ${v.courier_or_driver} • Dispatched ${v.dispatched_at}`}
                              </div>

                              <div className="flex items-center gap-2 pt-1 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => void downloadGatePassPdf(v)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Gate Pass PDF</span>
                                </button>
                                {qrUrl && v.status === 'in_transit' && (
                                  <a
                                    href={qrUrl}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100"
                                  >
                                    <QrCode className="w-3 h-3" />
                                    <span>QR Mobile Sign-Off</span>
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'specs' && (
            <div className="space-y-4">
              {isLoadingExtras ? (
                <div className="p-8 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-600 mx-auto" />
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Workstation Hardware Specifications
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Auto-collected by the branch agent (Model, CPU Cores, RAM, SSD/HDD & Serial).
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isQueueingDiagnostics}
                      onClick={() => void handleQueueBranchDiagnostics()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                    >
                      <RotateCw className={`w-3.5 h-3.5 ${isQueueingDiagnostics ? 'animate-spin' : ''}`} />
                      <span>{isQueueingDiagnostics ? 'Requesting...' : 'Refresh Specs via Agent'}</span>
                    </button>
                  </div>

                  {commandActionMsg && (
                    <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-800 dark:text-indigo-200">
                      {commandActionMsg}
                    </div>
                  )}

                  {branchPcProfiles.length === 0 ? (
                    <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
                      <Monitor className="w-8 h-8 text-slate-400 mx-auto" />
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          No workstation hardware specs reported yet for {branch.branch_code}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Download and run the Zero-Window (.vbs) or PowerShell (.ps1) agent on this branch&apos;s PC to auto-capture Model, CPU Cores, RAM, and SSD/HDD.
                        </p>
                      </div>
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onDownloadAgent(branch, 'ps1')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download .ps1</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDownloadAgent(branch, 'vbs')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download .vbs</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {branchPcProfiles.map((pc) => (
                        <div
                          key={pc.id}
                          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                                <Monitor className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                  {[pc.manufacturer, pc.model].filter(Boolean).join(' ') || pc.computer_name || pc.label}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                  {pc.label} {pc.computer_name ? `• ${pc.computer_name}` : ''}
                                  {pc.serial_number ? ` • S/N: ${pc.serial_number}` : ''}
                                </div>
                              </div>
                            </div>
                            {pc.operating_system && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 shrink-0">
                                {pc.operating_system}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                              <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                                Processor & Cores
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                {pc.processor || '—'}
                              </span>
                            </div>

                            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                              <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                                Memory (RAM)
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                {pc.ram_summary || '—'}
                              </span>
                            </div>

                            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 sm:col-span-2">
                              <span className="text-[10px] font-semibold uppercase text-slate-400 flex items-center gap-1">
                                <HardDrive className="w-3 h-3" />
                                <span>SSD / Hard Drive Storage</span>
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                {pc.storage_summary || '—'}
                              </span>
                              {pc.storage_details && pc.storage_details.length > 0 && (
                                <ul className="mt-1.5 space-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {pc.storage_details.map((d, idx) => (
                                    <li key={idx}>• {d}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>

                          {(pc.motherboard || pc.bios_version || pc.os_version) && (
                            <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                              {pc.motherboard && <span>Board: {pc.motherboard}</span>}
                              {pc.bios_version && <span>BIOS: {pc.bios_version}</span>}
                              {pc.os_version && <span>OS Build: {pc.os_version}</span>}
                            </div>
                          )}
                        </div>
                      ))}

                      {branchAssetRecord?.updated_by && (
                        <div className="text-[11px] text-slate-400 text-right">
                          Last synced by {branchAssetRecord.updated_by}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <VendorTicketModal
        isOpen={isTicketModalOpen}
        onClose={() => setIsTicketModalOpen(false)}
        branch={networkRecord}
        columns={networkColumns}
      />
    </>
  );
};
