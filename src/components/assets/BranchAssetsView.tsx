/**
 * BranchAssetsView Component — Complete Branch IT Hardware Register & CEO Export
 *
 * Combines live auto-discovered telemetry (HP printers + Cartridge Model, Zebra,
 * Bixolon, SIM / Router fleet records, Warehouse deliveries) with editable per-branch
 * IT hardware inventory (PCs, CPU/RAM specs, Monitors, Keyboards, Mice, Geidea POS,
 * CCTV Cameras/DVR, Mobiles, Scanners, Cash Drawers, UPS).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  Download,
  Edit3,
  FileSpreadsheet,
  HardDrive,
  Keyboard,
  Laptop,
  Monitor,
  Mouse,
  PackageCheck,
  Printer,
  RefreshCw,
  Save,
  Search,
  Smartphone,
  Upload,
  Wifi,
  X,
  CreditCard,
} from 'lucide-react';
import { BranchMonitoringItem, PrinterMonitoringItem } from '../../types/monitoring.js';
import {
  BranchAssetRecord,
  CeoMasterInventoryRow,
} from '../../types/branchAssets.js';
import { BranchNetworkRecord } from '../../types/branchNetwork.js';
import { DispatchVoucher, WarehouseItem } from '../../types/warehouse.js';
import { getCityMetadata, normalizeCityName } from '../../utils/cityUtils.js';
import {
  loadBranchNetworkData,
  saveBranchNetworkData,
} from '../../data/branchNetworkSeed.js';
import {
  CARTRIDGE_OVERRIDES_EVENT,
  loadPrinterCartridgeOverrides,
} from '../../utils/printerCartridgeLookup.js';
import {
  apiImportBranchAssets,
  apiUpsertBranchAsset,
  fetchBranchAssetsState,
  loadBranchAssetsLocal,
  saveBranchAssetsLocal,
} from '../../services/branchAssetsApi.js';
import { getAdminAuthHeaders } from '../../services/adminApi.js';
import { AdminUnlockBanner } from '../AdminUnlockBanner.js';
import {
  buildCeoMasterInventoryRows,
  computeCeoInventoryTotals,
  downloadBranchAssetCsvTemplate,
  exportCeoMasterInventoryCsv,
  exportCeoMasterInventoryExcelXml,
} from '../../utils/exportUtils.js';
import { BranchSpecCount, SmartSpecCombobox } from './SmartSpecCombobox.js';
import { CpuSpecPanelInput } from './CpuSpecPanelInput.js';
import { PcSpecTableDropdown } from './PcSpecTableDropdown.js';
import {
  loadSavedSpecPresets,
  mergeOsIntoComputerSoftware,
  saveSpecPresetsToStorage,
} from '../../utils/specPresets.js';

interface BranchAssetsViewProps {
  branches: BranchMonitoringItem[];
  printers: PrinterMonitoringItem[];
  customerName?: string;
}

function parseSimpleCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseIntSafe(val: string | undefined): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

export const BranchAssetsView: React.FC<BranchAssetsViewProps> = ({
  branches,
  printers,
  customerName,
}) => {
  const [branchAssets, setBranchAssets] = useState<BranchAssetRecord[]>(() => loadBranchAssetsLocal());
  const [networkRecords, setNetworkRecords] = useState<BranchNetworkRecord[]>(() =>
    loadBranchNetworkData()
  );
  const [warehouseItems, setWarehouseItems] = useState<WarehouseItem[]>([]);
  const [warehouseDispatches, setWarehouseDispatches] = useState<DispatchVoucher[]>([]);
  const [cartridgeOverrides, setCartridgeOverrides] = useState<Record<string, string>>(() =>
    loadPrinterCartridgeOverrides()
  );

  const [isLoading, setIsLoading] = useState(false);
  const [needsAdminAuth, setNeedsAdminAuth] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState('all');

  // Inline editing state for one branch at a time
  const [editingBranchCode, setEditingBranchCode] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<BranchAssetRecord>>({});
  const [isSavingRow, setIsSavingRow] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadAllSources = async () => {
    setIsLoading(true);
    setNeedsAdminAuth(false);
    const headers = getAdminAuthHeaders();

    const [assetsRes, netRes, whRes] = await Promise.allSettled([
      fetchBranchAssetsState(),
      fetch('/api/branch-network', { headers }),
      fetch('/api/warehouse', { headers }),
    ]);

    if (assetsRes.status === 'fulfilled') {
      setBranchAssets(assetsRes.value.assets);
      setCartridgeOverrides(assetsRes.value.printerCartridgeOverrides);
    } else {
      const msg = String(assetsRes.reason?.message || '').toLowerCase();
      if (msg.includes('unauthorized') || msg.includes('passcode') || msg.includes('forbidden')) {
        setNeedsAdminAuth(true);
      }
    }

    if (netRes.status === 'fulfilled' && netRes.value.ok) {
      const json = await netRes.value.json().catch(() => null);
      if (Array.isArray(json?.data?.branches)) {
        setNetworkRecords(json.data.branches);
        saveBranchNetworkData(json.data.branches);
      }
    }

    if (whRes.status === 'fulfilled' && whRes.value.ok) {
      const json = await whRes.value.json().catch(() => null);
      if (Array.isArray(json?.data?.items)) setWarehouseItems(json.data.items);
      if (Array.isArray(json?.data?.dispatches)) setWarehouseDispatches(json.data.dispatches);
    }

    setIsLoading(false);
  };

  const branchesSignature = useMemo(
    () => branches.map((b) => `${b.id}:${b.branch_code}:${b.name}:${b.city || ''}:${b.is_active}`).join('|'),
    [branches]
  );

  useEffect(() => {
    void loadAllSources();
  }, [branchesSignature]);

  useEffect(() => {
    const syncOverrides = () => setCartridgeOverrides(loadPrinterCartridgeOverrides());
    window.addEventListener(CARTRIDGE_OVERRIDES_EVENT, syncOverrides);
    return () => window.removeEventListener(CARTRIDGE_OVERRIDES_EVENT, syncOverrides);
  }, []);

  const masterRows = useMemo(
    () =>
      buildCeoMasterInventoryRows({
        branches,
        printers,
        branchAssets,
        networkRecords,
        warehouseItems,
        warehouseDispatches,
        cartridgeOverrides,
      }),
    [
      branches,
      printers,
      branchAssets,
      networkRecords,
      warehouseItems,
      warehouseDispatches,
      cartridgeOverrides,
    ]
  );

  const cities = useMemo(() => {
    const set = new Set<string>();
    masterRows.forEach((r) => {
      const norm = normalizeCityName(r.city);
      if (norm && norm !== 'Unknown') set.add(norm);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [masterRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return masterRows.filter((r) => {
      if (selectedCity !== 'all') {
        if (normalizeCityName(r.city) !== selectedCity) return false;
      }
      if (!q) return true;
      return (
        r.branch_code.toLowerCase().includes(q) ||
        r.branch_name.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        r.cpu_ram_spec.toLowerCase().includes(q) ||
        r.pc_profiles.some(
          (p) =>
            p.computer_name.toLowerCase().includes(q) ||
            p.model.toLowerCase().includes(q) ||
            p.serial_number.toLowerCase().includes(q) ||
            p.processor.toLowerCase().includes(q) ||
            p.operating_system.toLowerCase().includes(q)
        ) ||
        r.hp_cartridge_models.toLowerCase().includes(q) ||
        r.sim_number.toLowerCase().includes(q) ||
        r.operator.toLowerCase().includes(q) ||
        r.computer_software.toLowerCase().includes(q) ||
        r.antivirus_program.toLowerCase().includes(q) ||
        r.branch_email.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q)
      );
    });
  }, [masterRows, searchQuery, selectedCity]);

  const totals = useMemo(() => computeCeoInventoryTotals(filteredRows), [filteredRows]);

  const branchSpecCatalog = useMemo(() => {
    const buildCounts = (extractor: (row: CeoMasterInventoryRow) => string): BranchSpecCount[] => {
      const map = new Map<string, { value: string; branchCount: number }>();
      for (const row of masterRows) {
        const val = extractor(row).trim();
        if (!val) continue;
        const key = val.toLowerCase();
        const hit = map.get(key);
        if (hit) hit.branchCount += 1;
        else map.set(key, { value: val, branchCount: 1 });
      }
      return Array.from(map.values());
    };
    return {
      cpu: buildCounts((r) => r.cpu_ram_spec),
      dvr: buildCounts((r) => r.dvr_nvr_spec),
      software: buildCounts((r) => r.computer_software),
      antivirus: buildCounts((r) => r.antivirus_program),
    };
  }, [masterRows]);

  const persistDraftSpecsToQuickDropdowns = () => {
    if (draft.cpu_ram_spec?.trim()) {
      saveSpecPresetsToStorage('cpu', [draft.cpu_ram_spec.trim(), ...loadSavedSpecPresets('cpu')]);
    }
    if (draft.dvr_nvr_spec?.trim()) {
      saveSpecPresetsToStorage('dvr', [draft.dvr_nvr_spec.trim(), ...loadSavedSpecPresets('dvr')]);
    }
    if (draft.computer_software?.trim()) {
      saveSpecPresetsToStorage('software', [
        draft.computer_software.trim(),
        ...loadSavedSpecPresets('software'),
      ]);
    }
    if (draft.antivirus_program?.trim()) {
      saveSpecPresetsToStorage('antivirus', [
        draft.antivirus_program.trim(),
        ...loadSavedSpecPresets('antivirus'),
      ]);
    }
  };

  const beginEdit = (row: CeoMasterInventoryRow) => {
    setEditingBranchCode(row.branch_code);
    setDraft({
      branch_code: row.branch_code,
      branch_name: row.branch_name,
      city: row.city,
      pcs_count: row.pcs_count,
      cpu_ram_spec: row.cpu_ram_spec,
      pc_profiles: row.pc_profiles || [],
      monitors_count: row.monitors_count,
      keyboards_count: row.keyboards_count,
      mice_count: row.mice_count,
      mouse_pads_count: row.mouse_pads_count,
      geidea_count: row.geidea_count,
      cameras_count: row.cameras_count,
      large_camera_screens_count: row.large_camera_screens_count,
      small_camera_screens_count: row.small_camera_screens_count,
      dvr_nvr_spec: row.dvr_nvr_spec,
      printer_wires_count: row.printer_wires_count,
      mobiles_count: row.mobiles_count,
      telephones_count: row.telephones_count,
      thermometers_count: row.thermometers_count,
      barcode_scanners_count: row.barcode_scanners_count,
      cash_drawers_count: row.cash_drawers_count,
      ups_count: row.ups_count,
      computer_software: row.computer_software,
      antivirus_program: row.antivirus_program,
      branch_email: row.branch_email,
      notes: row.notes,
    });
    setStatusMessage(null);
  };

  const handleSaveRow = async (branchCode: string) => {
    setIsSavingRow(true);
    setStatusMessage(null);
    persistDraftSpecsToQuickDropdowns();
    try {
      const res = await apiUpsertBranchAsset(branchCode, draft);
      setBranchAssets(res.snapshot.assets);
      setEditingBranchCode(null);
      setStatusMessage({
        type: 'ok',
        text: `Saved & synced IT hardware inventory for ${branchCode}.`,
      });
    } catch (err: any) {
      // Save local fallback so work is never lost, while prompting unlock
      const now = new Date().toISOString();
      const updatedLocal: BranchAssetRecord = {
        branch_code: branchCode,
        branch_name: draft.branch_name || branchCode,
        city: draft.city || '',
        pcs_count: Number(draft.pcs_count || 0),
        cpu_ram_spec: draft.cpu_ram_spec || '',
        pc_profiles: draft.pc_profiles || [],
        monitors_count: Number(draft.monitors_count || 0),
        keyboards_count: Number(draft.keyboards_count || 0),
        mice_count: Number(draft.mice_count || 0),
        mouse_pads_count: Number(draft.mouse_pads_count || 0),
        geidea_count: Number(draft.geidea_count || 0),
        cameras_count: Number(draft.cameras_count || 0),
        large_camera_screens_count: Number(draft.large_camera_screens_count || 0),
        small_camera_screens_count: Number(draft.small_camera_screens_count || 0),
        dvr_nvr_spec: draft.dvr_nvr_spec || '',
        printer_wires_count: Number(draft.printer_wires_count || 0),
        mobiles_count: Number(draft.mobiles_count || 0),
        telephones_count: Number(draft.telephones_count || 0),
        thermometers_count: Number(draft.thermometers_count || 0),
        barcode_scanners_count: Number(draft.barcode_scanners_count || 0),
        cash_drawers_count: Number(draft.cash_drawers_count || 0),
        ups_count: Number(draft.ups_count || 0),
        computer_software: draft.computer_software || '',
        antivirus_program: draft.antivirus_program || '',
        branch_email: draft.branch_email || '',
        notes: draft.notes || '',
        updated_at: now,
        updated_by: 'Local Cache',
      };
      const next = [...branchAssets.filter((a) => a.branch_code !== branchCode), updatedLocal];
      setBranchAssets(next);
      saveBranchAssetsLocal(next);
      setEditingBranchCode(null);
      setNeedsAdminAuth(true);
      setStatusMessage({
        type: 'err',
        text: `Saved locally on this browser. Unlock Admin Passcode to sync ${branchCode} to server (${err?.message || 'Auth needed'}).`,
      });
    } finally {
      setIsSavingRow(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const cleanText = text.replace(/^\uFEFF/, '');
      const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        setStatusMessage({ type: 'err', text: 'CSV must include header row and at least 1 branch row.' });
        return;
      }

      const headers = parseSimpleCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
      const parsedRecords: Partial<BranchAssetRecord>[] = [];

      for (let i = 1; i < lines.length; i += 1) {
        const cols = parseSimpleCsvLine(lines[i]);
        const getCol = (...aliases: string[]) => {
          const idx = headers.findIndex((h) => aliases.includes(h));
          return idx !== -1 ? cols[idx] : undefined;
        };

        const code = (getCol('branch_code', 'branch code', 'code') || '').trim().toUpperCase();
        if (
          !code ||
          code === 'GRAND TOTAL' ||
          code.startsWith('[CITY') ||
          code.startsWith('SUBTOTAL')
        ) {
          continue;
        }

        parsedRecords.push({
          branch_code: code,
          branch_name: getCol('branch_name', 'branch name', 'name') || code,
          city: getCol('city') || '',
          pcs_count: parseIntSafe(getCol('pcs_count', 'pcs', 'pcs count')),
          cpu_ram_spec: getCol('cpu_ram_spec', 'cpu / ram spec', 'cpu ram', 'cpu') || '',
          monitors_count: parseIntSafe(getCol('monitors_count', 'monitors', 'monitors (lcd)', 'lcd')),
          keyboards_count: parseIntSafe(getCol('keyboards_count', 'keyboards')),
          mice_count: parseIntSafe(getCol('mice_count', 'mice', 'mouse')),
          mouse_pads_count: parseIntSafe(getCol('mouse_pads_count', 'mouse pads', 'mousepad')),
          geidea_count: parseIntSafe(getCol('geidea_count', 'geidea', 'geidea pos devices', 'span / geidea machines', 'span machine')),
          printer_wires_count: parseIntSafe(getCol('printer_wires_count', 'printer wires')),
          cameras_count: parseIntSafe(getCol('cameras_count', 'cameras', 'cctv cameras')),
          large_camera_screens_count: parseIntSafe(getCol('large_camera_screens_count', 'bari camera screen', 'large camera screen')),
          small_camera_screens_count: parseIntSafe(getCol('small_camera_screens_count', 'choti camera screen', 'small camera screen')),
          dvr_nvr_spec: getCol('dvr_nvr_spec', 'dvr / nvr spec', 'dvr') || '',
          mobiles_count: parseIntSafe(getCol('mobiles_count', 'mobiles', 'mobile devices', 'pharmacy mobiles')),
          telephones_count: parseIntSafe(getCol('telephones_count', 'telephone / central set', 'telephones', 'central phone')),
          thermometers_count: parseIntSafe(getCol('thermometers_count', 'electronic thermometers', 'thermometers')),
          barcode_scanners_count: parseIntSafe(getCol('barcode_scanners_count', 'scanners', 'barcode scanners')),
          cash_drawers_count: parseIntSafe(getCol('cash_drawers_count', 'cash drawers')),
          ups_count: parseIntSafe(getCol('ups_count', 'ups', 'ups units')),
          computer_software: getCol('computer_software', 'computer software', 'software') || '',
          antivirus_program: getCol('antivirus_program', 'antivirus program', 'antivirus') || '',
          branch_email: getCol('branch_email', 'branch email', 'email') || '',
          notes: getCol('notes', 'audit notes') || '',
        });
      }

      if (parsedRecords.length === 0) {
        setStatusMessage({ type: 'err', text: 'No valid branch_code rows detected in CSV file.' });
        return;
      }

      const res = await apiImportBranchAssets(parsedRecords, false);
      setBranchAssets(res.snapshot.assets);
      setStatusMessage({
        type: 'ok',
        text: `Imported ${res.imported} branch IT asset rows cleanly.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'err',
        text: err?.message || 'Failed to import CSV file.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="p-2 rounded-xl bg-indigo-600 text-white">
              <Building2 className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Branch IT Hardware Register &amp; CEO Master Inventory
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live HP (+ Cartridge), Zebra, Bixolon &amp; SIM/Router merged with per-branch PCs, Screens, Keyboards/Mouse Pads, SPAN/Geidea, Printers Wires, Central Phone, Thermometers, Software, Antivirus &amp; Branch Email.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadAllSources()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync Fleet</span>
          </button>

          <button
            type="button"
            onClick={() => downloadBranchAssetCsvTemplate(masterRows)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 cursor-pointer"
            title="Download pre-filled CSV template with all branch codes to fill in Excel and import back"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Audit CSV Template</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => void handleCsvUpload(e)}
          />

          <button
            type="button"
            onClick={() => exportCeoMasterInventoryExcelXml(filteredRows, customerName)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export CEO Excel (.xls)</span>
          </button>

          <button
            type="button"
            onClick={() => exportCeoMasterInventoryCsv(filteredRows, customerName)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CEO CSV</span>
          </button>
        </div>
      </div>

      {needsAdminAuth && (
        <AdminUnlockBanner
          message="Unlock Admin Passcode to save & sync branch IT asset counts across all PCs."
          onUnlocked={() => void loadAllSources()}
        />
      )}

      {statusMessage && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 hover:opacity-70 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Company Grand Totals Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Building2 className="w-3.5 h-3.5 text-indigo-500" />
            <span>Branches</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.branchesCount}
          </div>
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
            {totals.activeBranchesCount} Active
          </div>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Laptop className="w-3.5 h-3.5 text-blue-500" />
            <span>PCs / LCDs</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.pcs} <span className="text-xs font-normal text-slate-400">/ {totals.monitors}</span>
          </div>
          <div className="text-[10px] text-slate-400">Desktops &amp; Monitors</div>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Keyboard className="w-3.5 h-3.5 text-slate-500" />
            <span>KB / Mice / Pads</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.keyboards}/{totals.mice}/{totals.mousePads}
          </div>
          <div className="text-[10px] text-slate-400">Input Peripherals</div>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <CreditCard className="w-3.5 h-3.5 text-indigo-500" />
            <span>SPAN / Geidea</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-300 mt-1">
            {totals.geidea}
          </div>
          <div className="text-[10px] text-slate-400">Payment Machines</div>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Printer className="w-3.5 h-3.5 text-emerald-500" />
            <span>HP / Zeb / Bix</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.hpPrinters}/{totals.zebraPrinters}/{totals.bixolonPrinters}
          </div>
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
            Live: {totals.totalPrinters} • Wires: {totals.printerWires}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Camera className="w-3.5 h-3.5 text-rose-500" />
            <span>Cam / Screens</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.cameras} <span className="text-xs font-normal text-slate-400">/ {totals.largeCameraScreens}+{totals.smallCameraScreens}</span>
          </div>
          <div className="text-[10px] text-slate-400">CCTV • Bari / Choti</div>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Smartphone className="w-3.5 h-3.5 text-amber-500" />
            <span>Mob / Phone / Thm</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.mobiles}/{totals.telephones}/{totals.thermometers}
          </div>
          <div className="text-[10px] text-slate-400">Scan: {totals.scanners} • Drawer: {totals.cashDrawers}</div>
        </div>

        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Wifi className="w-3.5 h-3.5 text-teal-500" />
            <span>SIMs / WH</span>
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {totals.linkedSims} <span className="text-xs font-normal text-slate-400">/ {totals.warehouseDelivered}</span>
          </div>
          <div className="text-[10px] text-slate-400">SIMs &amp; Dispatches</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search branch code (e.g. PHA-70), HP cartridge, CPU/RAM spec, SIM..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <select
          value={selectedCity}
          onChange={(e) => setSelectedCity(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200 font-medium"
        >
          <option value="all">All Cities ({masterRows.length} Branches)</option>
          {cities.map((c) => {
            const meta = getCityMetadata(c);
            return (
              <option key={c} value={c}>
                {meta.emoji} {meta.nameEn}
              </option>
            );
          })}
        </select>
      </div>

      {/* Master Branch Hardware Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-3 whitespace-nowrap">Branch</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">PCs / LCD</th>
                <th className="px-3 py-3 whitespace-nowrap">CPU / RAM Spec</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">KB / Mouse / Pad</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">SPAN / Geidea</th>
                <th className="px-3 py-3 whitespace-nowrap">HP + Cartridge (Live)</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Zebra / Bix / Wires</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Cam / Bari / Choti</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Mob / Phone / Therm / Scan</th>
                <th className="px-3 py-3 whitespace-nowrap">SIM / Router (Live)</th>
                <th className="px-3 py-3 whitespace-nowrap">Software / AV / Email</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filteredRows.map((row) => {
                const isEditing = editingBranchCode === row.branch_code;
                const cityMeta = getCityMetadata(row.city);

                if (isEditing) {
                  return (
                    <tr key={row.branch_code} className="bg-indigo-50/70 dark:bg-indigo-950/30">
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <div className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                          {row.branch_code}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-800 dark:text-white max-w-[160px] truncate">
                          {row.branch_name}
                        </div>
                      </td>
                      <td colSpan={10} className="px-3 py-3 space-y-3">
                        {/* Group 1: Physical Computing, Peripherals & POS */}
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                            1. Computing, Peripherals, POS &amp; Pharmacy Equipment (Quantities)
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Computer (PCs)</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.pcs_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, pcs_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <div className="block sm:col-span-2">
                              <span className="text-[10px] font-bold uppercase text-slate-500">
                                CPU / RAM / SSD Spec (Click to Enter / Paste)
                              </span>
                              <CpuSpecPanelInput
                                summaryValue={draft.cpu_ram_spec ?? ''}
                                profiles={draft.pc_profiles || []}
                                onUpdate={({ summary, profiles, detectedOs }) => {
                                  setDraft((prev) => ({
                                    ...prev,
                                    cpu_ram_spec: summary,
                                    pc_profiles: profiles,
                                    pcs_count:
                                      profiles.length > 0
                                        ? Math.max(Number(prev.pcs_count || 0), profiles.length)
                                        : prev.pcs_count,
                                    computer_software: detectedOs
                                      ? mergeOsIntoComputerSoftware(
                                          prev.computer_software || '',
                                          detectedOs
                                        )
                                      : prev.computer_software,
                                  }));
                                }}
                              />
                            </div>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Computer Monitor</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.monitors_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, monitors_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Keyboard</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.keyboards_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, keyboards_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Mouse</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.mice_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, mice_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Mouse Pad</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.mouse_pads_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, mouse_pads_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">SPAN / Geidea Machine</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.geidea_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, geidea_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Barcode Scanner</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.barcode_scanners_count ?? 0}
                                onChange={(e) =>
                                  setDraft({ ...draft, barcode_scanners_count: Number(e.target.value) })
                                }
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Cash Drawer</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.cash_drawers_count ?? 0}
                                onChange={(e) =>
                                  setDraft({ ...draft, cash_drawers_count: Number(e.target.value) })
                                }
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Pharmacy Mobile Phone</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.mobiles_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, mobiles_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Telephone / Central Set</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.telephones_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, telephones_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Electronic Thermometers</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.thermometers_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, thermometers_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">UPS Units</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.ups_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, ups_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                          </div>
                        </div>

                        {/* Group 2: Cameras, Screens & Printer Cables */}
                        <div className="space-y-1.5 pt-2 border-t border-indigo-200/70 dark:border-indigo-800/60">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                            2. CCTV Cameras, Camera Screens &amp; Printer Wires (Quantities)
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">CCTV Cameras</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.cameras_count ?? 0}
                                onChange={(e) => setDraft({ ...draft, cameras_count: Number(e.target.value) })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Bari Camera Screen</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.large_camera_screens_count ?? 0}
                                onChange={(e) =>
                                  setDraft({ ...draft, large_camera_screens_count: Number(e.target.value) })
                                }
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Choti Camera Screen</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.small_camera_screens_count ?? 0}
                                onChange={(e) =>
                                  setDraft({ ...draft, small_camera_screens_count: Number(e.target.value) })
                                }
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <div className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">DVR / NVR Model</span>
                              <SmartSpecCombobox
                                kind="dvr"
                                placeholder="DVR / NVR model..."
                                value={draft.dvr_nvr_spec ?? ''}
                                onChange={(next) => setDraft({ ...draft, dvr_nvr_spec: next })}
                                branchSpecs={branchSpecCatalog.dvr}
                              />
                            </div>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Printer Wires (USB / Power)</span>
                              <input
                                type="number"
                                min={0}
                                value={draft.printer_wires_count ?? 0}
                                onChange={(e) =>
                                  setDraft({ ...draft, printer_wires_count: Number(e.target.value) })
                                }
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                          </div>
                        </div>

                        {/* Group 3: Software & Branch Account Inventory (Text / Specs) */}
                        <div className="space-y-1.5 pt-2 border-t border-indigo-200/70 dark:border-indigo-800/60">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                            3. Software, Antivirus, Branch Email &amp; Audit Notes (Written Inventory)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                            <div className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Computer Software</span>
                              <SmartSpecCombobox
                                kind="software"
                                placeholder="Software..."
                                value={draft.computer_software ?? ''}
                                onChange={(next) => setDraft({ ...draft, computer_software: next })}
                                branchSpecs={branchSpecCatalog.software}
                              />
                            </div>
                            <div className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Antivirus Program</span>
                              <SmartSpecCombobox
                                kind="antivirus"
                                placeholder="Antivirus..."
                                value={draft.antivirus_program ?? ''}
                                onChange={(next) => setDraft({ ...draft, antivirus_program: next })}
                                branchSpecs={branchSpecCatalog.antivirus}
                              />
                            </div>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Branch Email (Type Manually)</span>
                              <input
                                type="text"
                                placeholder="Type branch email later..."
                                value={draft.branch_email ?? ''}
                                onChange={(e) => setDraft({ ...draft, branch_email: e.target.value })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 font-mono"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-bold uppercase text-slate-500">Audit Notes</span>
                              <input
                                type="text"
                                placeholder="Extra cables, spare notes..."
                                value={draft.notes ?? ''}
                                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                                className="mt-0.5 w-full px-2 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900"
                              />
                            </label>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top text-right whitespace-nowrap">
                        <div className="flex flex-col gap-1.5 items-end">
                          <button
                            type="button"
                            disabled={isSavingRow}
                            onClick={() => void handleSaveRow(row.branch_code)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{isSavingRow ? 'Saving...' : 'Save'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingBranchCode(null)}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr
                    key={row.branch_code}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white">
                          {row.branch_code}
                        </span>
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white max-w-[180px] truncate">
                            {row.branch_name}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {cityMeta.emoji} {cityMeta.nameEn}
                            {row.is_closed ? ' • Closed' : ''}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3 text-center font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {row.pcs_count} <span className="text-slate-400 font-normal">/ {row.monitors_count}</span>
                    </td>

                    <td className="px-3 py-3 max-w-[195px]">
                      <PcSpecTableDropdown
                        branchCode={row.branch_code}
                        cpuRamSpec={row.cpu_ram_spec}
                        profiles={row.pc_profiles}
                        onEditClick={() => beginEdit(row)}
                      />
                    </td>

                    <td className="px-3 py-3 text-center font-mono whitespace-nowrap">
                      {row.keyboards_count}/{row.mice_count}/{row.mouse_pads_count}
                    </td>

                    <td className="px-3 py-3 text-center font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      {row.geidea_count}
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {row.hp_printers_count}
                        </span>
                        {row.hp_printers_count > 0 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-semibold">
                            {row.hp_cartridge_models}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-3 py-3 text-center font-mono whitespace-nowrap">
                      <span className="text-slate-900 dark:text-white font-semibold">
                        {row.zebra_printers_count}/{row.bixolon_printers_count}
                      </span>
                      <span className="text-slate-400 text-[10px] ml-1">({row.printer_wires_count}w)</span>
                    </td>

                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      <span className="font-mono font-semibold">
                        {row.cameras_count} <span className="text-slate-400 font-normal">/ {row.large_camera_screens_count}+{row.small_camera_screens_count}</span>
                      </span>
                      {row.dvr_nvr_spec && (
                        <span className="block text-[10px] text-slate-400 truncate max-w-[110px]">
                          {row.dvr_nvr_spec}
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-3 text-center font-mono whitespace-nowrap">
                      {row.mobiles_count}/{row.telephones_count}/{row.thermometers_count}/{row.barcode_scanners_count}
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                        {row.sim_number}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {row.operator !== '—' ? `${row.operator} • ${row.router_model}` : 'Unlinked'}
                      </div>
                    </td>

                    <td className="px-3 py-3 max-w-[180px]">
                      <div className="text-[11px] truncate text-slate-800 dark:text-slate-200" title={row.computer_software || undefined}>
                        {row.computer_software || <span className="text-slate-400 italic">SW: —</span>}
                      </div>
                      <div className="text-[10px] truncate text-slate-500" title={`${row.antivirus_program || ''} ${row.branch_email || ''}`}>
                        {row.antivirus_program || 'AV: —'}
                        {row.branch_email ? ` • ${row.branch_email}` : ''}
                      </div>
                    </td>

                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => beginEdit(row)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/60 text-slate-700 hover:text-indigo-700 dark:text-slate-200 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit Assets</span>
                      </button>
                    </td>
                  </tr>
                );
              })}

              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={12} className="px-4 py-10 text-center text-slate-400">
                    No branches match your search or city filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
