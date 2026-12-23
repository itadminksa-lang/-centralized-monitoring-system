/**
 * Central IT Warehouse & Branch Dispatch Management View
 * 
 * Provides end-to-end hardware stock tracking, CEO audit compliance,
 * and branch requisition dispatching with official printable delivery vouchers.
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  Package,
  Send,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Printer,
  FileSpreadsheet,
  Download,
  Building2,
  User,
  ShieldCheck,
  Truck,
  RotateCcw,
  Trash2,
  Check,
  Copy,
  X,
  Tag,
  Lock,
  RefreshCw,
  Pencil,
  Barcode,
  Layers,
} from 'lucide-react';
import {
  WarehouseItem,
  DispatchVoucher,
  EquipmentCondition,
} from '../../types/warehouse.js';
import {
  INITIAL_WAREHOUSE_ITEMS,
  INITIAL_DISPATCH_VOUCHERS,
} from '../../data/warehouseSeed.js';
import { AddEquipmentModal } from './AddEquipmentModal.js';
import { EditEquipmentModal } from './EditEquipmentModal.js';
import { ReturnEquipmentModal } from './ReturnEquipmentModal.js';
import { ConfirmDeliveryModal } from './ConfirmDeliveryModal.js';
import { CreateDispatchModal } from './CreateDispatchModal.js';
import { DeliveryVoucherModal } from './DeliveryVoucherModal.js';
import { ZebraCartonLabelModal } from './ZebraCartonLabelModal.js';
import { downloadGatePassPdf } from '../../utils/gatePassPdf.js';
import {
  CartonLabelData,
  CartonLabelItem,
  createDefaultCartonLabel,
  generateCartonCode,
} from '../../utils/zebraCartonLabel.js';
import { AdminUnlockBanner, isAuthSyncError } from '../AdminUnlockBanner.js';
import {
  WarehouseStateSnapshot,
  fetchWarehouseState,
  apiAddWarehouseItem,
  apiUpdateWarehouseItem,
  apiToggleWarehouseCondition,
  apiReturnWarehouseItem,
  apiDeleteWarehouseItem,
  apiCreateDispatch,
  apiMarkDispatchDelivered,
  apiDeleteDispatch,
  apiAddCustomCategory,
  apiRenameCustomCategory,
  apiDeleteCustomCategory,
  apiMigrateWarehouseLocalState,
} from '../../services/warehouseApi.js';

interface BranchOption {
  id: string;
  name: string;
  branch_code: string;
  city?: string | null;
}

interface WarehouseViewProps {
  branches: BranchOption[];
}

export const WarehouseView: React.FC<WarehouseViewProps> = ({ branches }) => {
  // Local cache fallback for fast initial paint; server /api/warehouse is single source of truth
  const [items, setItems] = useState<WarehouseItem[]>(() => {
    try {
      const saved = localStorage.getItem('cpm_warehouse_items');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((item: WarehouseItem) => ({
            ...item,
            name: item.name?.replace(/\(Kharab\s*-/gi, '(Faulty -') || item.name,
            notes: item.notes?.replace(/IR Department|IR Dept/gi, 'IT Department') || item.notes,
          }));
        }
      }
    } catch {}
    return INITIAL_WAREHOUSE_ITEMS;
  });

  const [dispatches, setDispatches] = useState<DispatchVoucher[]>(() => {
    try {
      const saved = localStorage.getItem('cpm_warehouse_dispatches');
      if (saved) return JSON.parse(saved);
    } catch {}
    return INITIAL_DISPATCH_VOUCHERS;
  });

  // Custom Categories state (synced with server + local cache)
  const [customCategories, setCustomCategories] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('cpm_custom_categories');
      if (stored) return JSON.parse(stored);
    } catch {}
    return ['Barcode Scanners', 'Biometric / Attendance', 'CCTV & Security', 'UPS & Power Backup'];
  });
  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState<boolean>(false);
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [editingCategoryName, setEditingCategoryName] = useState<string | null>(null);
  const [editingCategoryDraft, setEditingCategoryDraft] = useState<string>('');
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Toast notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const applySnapshot = (snapshot: WarehouseStateSnapshot) => {
    setItems(snapshot.items);
    setDispatches(snapshot.dispatches);
    setCustomCategories(snapshot.customCategories);
    setSyncError(null);
    try {
      localStorage.setItem('cpm_warehouse_items', JSON.stringify(snapshot.items));
      localStorage.setItem('cpm_warehouse_dispatches', JSON.stringify(snapshot.dispatches));
      localStorage.setItem('cpm_custom_categories', JSON.stringify(snapshot.customCategories));
    } catch {}
  };

  const syncWithServer = async (signal?: AbortSignal) => {
    setIsSyncing(true);
    try {
      const snapshot = await fetchWarehouseState(signal);
      let migrated = false;

      if (snapshot.revision === 0 && !localStorage.getItem('cpm_warehouse_migrated_v1')) {
        const rawItems = localStorage.getItem('cpm_warehouse_items');
        const rawDispatches = localStorage.getItem('cpm_warehouse_dispatches');
        const rawCats = localStorage.getItem('cpm_custom_categories');
        if (rawItems || rawDispatches || rawCats) {
          const parsedItems = rawItems ? JSON.parse(rawItems) : undefined;
          const parsedDispatches = rawDispatches ? JSON.parse(rawDispatches) : undefined;
          const parsedCats = rawCats ? JSON.parse(rawCats) : undefined;
          const itemsDiffers = Array.isArray(parsedItems) && JSON.stringify(parsedItems) !== JSON.stringify(INITIAL_WAREHOUSE_ITEMS);
          const dispatchesDiffers = Array.isArray(parsedDispatches) && JSON.stringify(parsedDispatches) !== JSON.stringify(INITIAL_DISPATCH_VOUCHERS);
          const catsDiffers = Array.isArray(parsedCats) && parsedCats.length > 4;

          if (itemsDiffers || dispatchesDiffers || catsDiffers) {
            const migRes = await apiMigrateWarehouseLocalState({
              items: parsedItems,
              dispatches: parsedDispatches,
              customCategories: parsedCats,
            });
            applySnapshot(migRes.snapshot);
            migrated = true;
          }
        }
        localStorage.setItem('cpm_warehouse_migrated_v1', '1');
      } else {
        localStorage.setItem('cpm_warehouse_migrated_v1', '1');
      }

      if (!migrated) {
        applySnapshot(snapshot);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSyncError(err?.message || 'Unable to sync warehouse state with server');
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

  // Active view tab inside warehouse
  const [activeSubTab, setActiveSubTab] = useState<'inventory' | 'dispatches'>('inventory');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [itemToEdit, setItemToEdit] = useState<WarehouseItem | null>(null);
  const [itemToReturn, setItemToReturn] = useState<WarehouseItem | null>(null);
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState<boolean>(false);
  const [preselectedItemForDispatch, setPreselectedItemForDispatch] = useState<WarehouseItem | null>(null);
  const [selectedVoucherForView, setSelectedVoucherForView] = useState<DispatchVoucher | null>(null);
  const [voucherToDeliver, setVoucherToDeliver] = useState<DispatchVoucher | null>(null);
  const [isZebraLabelModalOpen, setIsZebraLabelModalOpen] = useState<boolean>(false);
  const [zebraInitialLabels, setZebraInitialLabels] = useState<CartonLabelData[] | null>(null);
  const [selectedStockIdsForLabel, setSelectedStockIdsForLabel] = useState<string[]>([]);

  // Item deletion state with mandatory verification
  const [itemToDelete, setItemToDelete] = useState<WarehouseItem | null>(null);
  const [verifyDeleteInput, setVerifyDeleteInput] = useState<string>('');
  const [isCodeCopied, setIsCodeCopied] = useState<boolean>(false);

  // Check if item delete input matches item code or DELETE
  const isDeleteVerified = useMemo(() => {
    if (!itemToDelete) return false;
    const cleanInput = verifyDeleteInput.trim().toUpperCase();
    return cleanInput === itemToDelete.item_code.toUpperCase() || cleanInput === 'DELETE';
  }, [verifyDeleteInput, itemToDelete]);

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setIsCodeCopied(true);
    setVerifyDeleteInput(code);
    setTimeout(() => setIsCodeCopied(false), 2000);
  };

  // Dispatch voucher deletion state with mandatory verification
  const [voucherToDelete, setVoucherToDelete] = useState<DispatchVoucher | null>(null);
  const [verifyVoucherDeleteInput, setVerifyVoucherDeleteInput] = useState<string>('');
  const [isVoucherCodeCopied, setIsVoucherCodeCopied] = useState<boolean>(false);

  const isVoucherDeleteVerified = useMemo(() => {
    if (!voucherToDelete) return false;
    const cleanInput = verifyVoucherDeleteInput.trim().toUpperCase();
    return cleanInput === voucherToDelete.voucher_number.toUpperCase() || cleanInput === 'DELETE';
  }, [verifyVoucherDeleteInput, voucherToDelete]);

  const handleCopyVoucherCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setIsVoucherCodeCopied(true);
    setVerifyVoucherDeleteInput(code);
    setTimeout(() => setIsVoucherCodeCopied(false), 2000);
  };

  // Search & Filters for Inventory
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [conditionFilter, setConditionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Search for Dispatches
  const [dispatchSearch, setDispatchSearch] = useState<string>('');

  // KPI Metrics Calculation
  const kpis = useMemo(() => {
    const totalItems = items.length;
    const workingItems = items.filter((i) => i.condition === 'working').length;
    const faultyItems = items.filter((i) => i.condition === 'faulty').length;
    const inWarehouse = items.filter((i) => i.status === 'in_warehouse').length;
    const inTransitDispatches = dispatches.filter((d) => d.status === 'in_transit').length;
    const deliveredDispatches = dispatches.filter((d) => d.status === 'delivered').length;

    return {
      totalItems,
      workingItems,
      faultyItems,
      inWarehouse,
      inTransitDispatches,
      deliveredDispatches,
    };
  }, [items, dispatches]);

  // Filtered inventory items
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (conditionFilter !== 'all' && item.condition !== conditionFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesCode = item.item_code.toLowerCase().includes(q);
        const matchesBrand = item.brand.toLowerCase().includes(q);
        const matchesSerial = item.serial_number.toLowerCase().includes(q);
        const matchesBin = item.location_bin.toLowerCase().includes(q);
        if (!matchesName && !matchesCode && !matchesBrand && !matchesSerial && !matchesBin) {
          return false;
        }
      }

      return true;
    });
  }, [items, categoryFilter, conditionFilter, statusFilter, searchQuery]);

  // Filtered dispatches
  const filteredDispatches = useMemo(() => {
    return dispatches.filter((d) => {
      if (dispatchSearch.trim()) {
        const q = dispatchSearch.toLowerCase();
        return (
          d.voucher_number.toLowerCase().includes(q) ||
          d.destination_branch_name.toLowerCase().includes(q) ||
          d.equipment_name.toLowerCase().includes(q) ||
          d.equipment_serial.toLowerCase().includes(q) ||
          d.requested_by.toLowerCase().includes(q) ||
          d.dispatched_by.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [dispatches, dispatchSearch]);

  // Action: Add new equipment to stock (persisted to server)
  const handleAddEquipment = async (
    newItem: Omit<WarehouseItem, 'id' | 'item_code' | 'added_date' | 'status'>
  ) => {
    try {
      const res = await apiAddWarehouseItem(newItem);
      applySnapshot(res.snapshot);
      showToast(`✓ Equipment "${res.item.name}" (${res.item.item_code}) saved to central stock.`);
    } catch (err: any) {
      showToast(`⚠ Failed to save equipment: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Create and issue a new dispatch voucher (persisted to server)
  const handleCreateDispatch = async (
    newDispatch: Omit<DispatchVoucher, 'id' | 'voucher_number'>
  ) => {
    try {
      const res = await apiCreateDispatch(newDispatch);
      applySnapshot(res.snapshot);
      setSelectedVoucherForView(res.voucher);
    } catch (err: any) {
      showToast(`⚠ Failed to create dispatch: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Open delivery confirmation modal (Audit [8])
  const handleOpenDeliverModal = (voucherId: string) => {
    const found = dispatches.find((d) => d.id === voucherId) || null;
    if (found) {
      setVoucherToDeliver(found);
    }
  };

  // Action: Mark dispatch as delivered with real receiver & timestamp (persisted to server)
  const handleConfirmDelivered = async (
    voucherId: string,
    receivedBy: string,
    receivedAt: string
  ) => {
    try {
      const res = await apiMarkDispatchDelivered(voucherId, receivedBy, receivedAt);
      applySnapshot(res.snapshot);
      if (selectedVoucherForView && selectedVoucherForView.id === voucherId) {
        setSelectedVoucherForView(res.voucher);
      }
      showToast(`✓ Voucher "${res.voucher.voucher_number}" delivered to ${receivedBy}.`);
    } catch (err: any) {
      showToast(`⚠ Failed to mark delivered: ${err?.message || 'Server error'}`);
      throw err;
    }
  };

  // Action: Update equipment fields (Audit [9])
  const handleUpdateEquipment = async (
    itemId: string,
    updates: Partial<Pick<WarehouseItem, 'name' | 'brand' | 'category' | 'model' | 'serial_number' | 'condition' | 'location_bin' | 'notes'>>
  ) => {
    try {
      const res = await apiUpdateWarehouseItem(itemId, updates);
      applySnapshot(res.snapshot);
      showToast(`✓ Updated "${res.item.name}" (${res.item.item_code}).`);
    } catch (err: any) {
      showToast(`⚠ Failed to update item: ${err?.message || 'Server error'}`);
      throw err;
    }
  };

  // Action: Return equipment from branch back into Central Warehouse (Audit [10])
  const handleReturnToWarehouse = async (
    itemId: string,
    payload: {
      condition: EquipmentCondition;
      location_bin: string;
      returned_by?: string;
      notes?: string;
    }
  ) => {
    try {
      const res = await apiReturnWarehouseItem(itemId, payload);
      applySnapshot(res.snapshot);
      showToast(`✓ "${res.item.name}" (${res.item.item_code}) checked back into Central Warehouse.`);
    } catch (err: any) {
      showToast(`⚠ Failed to return item: ${err?.message || 'Server error'}`);
      throw err;
    }
  };

  // Action: Toggle item condition (Working ⇄ Faulty) (persisted to server)
  const handleToggleCondition = async (itemId: string) => {
    try {
      const res = await apiToggleWarehouseCondition(itemId);
      applySnapshot(res.snapshot);
    } catch (err: any) {
      showToast(`⚠ Failed to update condition: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Permanently Delete Item from stock with safety verification (blocked if In Transit)
  const handleConfirmDeleteItem = async () => {
    if (!itemToDelete || !isDeleteVerified) return;
    const targetItem = itemToDelete;
    if (targetItem.status === 'in_transit') {
      showToast(`⚠ Cannot delete "${targetItem.item_code}" while In Transit. Delete its dispatch voucher first.`);
      setItemToDelete(null);
      return;
    }
    try {
      const res = await apiDeleteWarehouseItem(targetItem.id);
      applySnapshot(res.snapshot);
      setItemToDelete(null);
      setVerifyDeleteInput('');
      showToast(`✓ Equipment "${targetItem.name}" (${targetItem.item_code}) deleted from warehouse stock.`);
    } catch (err: any) {
      showToast(`⚠ Failed to delete item: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Permanently Delete Dispatch Voucher from history & restore in-transit stock (Audit [7])
  const handleConfirmDeleteVoucher = async () => {
    if (!voucherToDelete || !isVoucherDeleteVerified) return;
    const targetVoucher = voucherToDelete;
    try {
      const res = await apiDeleteDispatch(targetVoucher.id);
      applySnapshot(res.snapshot);
      setVoucherToDelete(null);
      setVerifyVoucherDeleteInput('');
      if (targetVoucher.status === 'in_transit') {
        showToast(
          `✓ Voucher "${targetVoucher.voucher_number}" deleted and "${targetVoucher.equipment_name}" returned to Central Warehouse stock.`
        );
      } else {
        showToast(`✓ Dispatch voucher "${targetVoucher.voucher_number}" deleted successfully.`);
      }
    } catch (err: any) {
      showToast(`⚠ Failed to delete voucher: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Add custom category (persisted to server)
  const handleAddCustomCategory = async (categoryName: string) => {
    const trimmed = categoryName.trim();
    if (!trimmed) return;
    try {
      const res = await apiAddCustomCategory(trimmed);
      applySnapshot(res.snapshot);
    } catch (err: any) {
      showToast(`⚠ Failed to save custom category: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Rename custom category (Audit [11])
  const handleRenameCustomCategory = async (oldName: string, newName: string) => {
    const cleanNew = newName.trim();
    if (!cleanNew || cleanNew === oldName) {
      setEditingCategoryName(null);
      setEditingCategoryDraft('');
      return;
    }
    try {
      const res = await apiRenameCustomCategory(oldName, cleanNew);
      applySnapshot(res.snapshot);
      if (categoryFilter === oldName) {
        setCategoryFilter(res.newName);
      }
      setEditingCategoryName(null);
      setEditingCategoryDraft('');
      showToast(`✓ Category renamed from "${oldName}" to "${res.newName}".`);
    } catch (err: any) {
      showToast(`⚠ Failed to rename category: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Delete custom category (Audit [11])
  const handleDeleteCustomCategory = async (categoryName: string) => {
    try {
      const res = await apiDeleteCustomCategory(categoryName);
      applySnapshot(res.snapshot);
      if (categoryFilter === categoryName) {
        setCategoryFilter('all');
      }
      showToast(`✓ Custom category "${categoryName}" removed.`);
    } catch (err: any) {
      showToast(`⚠ Failed to delete category: ${err?.message || 'Server error'}`);
    }
  };

  // Action: Export Excel CSV report of all dispatches
  const handleExportCsv = () => {
    const csvCell = (val: unknown): string => {
      const str = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
        return `"${safe.replace(/"/g, '""')}"`;
      }
      return safe;
    };

    const headers = [
      'Voucher No',
      'Destination Branch',
      'Branch City',
      'Equipment Name',
      'Asset Code',
      'Serial Number',
      'Requested By',
      'Dispatched By',
      'Dispatched Date & Time',
      'Status',
      'Courier / Driver',
      'Received By',
      'Received Date & Time',
      'Reason / Ticket',
    ];

    const rows = dispatches.map((d) => [
      csvCell(d.voucher_number),
      csvCell(d.destination_branch_name),
      csvCell(d.destination_branch_city),
      csvCell(d.equipment_name),
      csvCell(d.equipment_code),
      csvCell(d.equipment_serial),
      csvCell(d.requested_by),
      csvCell(d.dispatched_by),
      csvCell(d.dispatched_at),
      csvCell(d.status.toUpperCase()),
      csvCell(d.courier_or_driver),
      csvCell(d.received_by || 'Pending'),
      csvCell(d.received_at || 'Pending'),
      csvCell(d.reason_or_ticket),
    ]);

    const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `IT_Warehouse_Dispatch_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Action: Open Zebra Carton Label Studio (empty/draft or pre-filled from stock/dispatches)
  const handleOpenZebraStudioBlank = () => {
    setZebraInitialLabels(null);
    setIsZebraLabelModalOpen(true);
  };

  const handleOpenZebraLabelForItems = (targetItems: WarehouseItem[]) => {
    if (targetItems.length === 0) {
      handleOpenZebraStudioBlank();
      return;
    }

    // Group matching item names into qty (1 PC / N PCS)
    const grouped = new Map<string, { name: string; qty: number }>();
    for (const it of targetItems) {
      const key = it.name.trim().toLowerCase();
      const prev = grouped.get(key);
      if (prev) {
        prev.qty += 1;
      } else {
        grouped.set(key, { name: it.name, qty: 1 });
      }
    }

    const contents: CartonLabelItem[] = Array.from(grouped.values()).map((entry, idx) => ({
      id: `ctn_item_${idx}_${Date.now().toString(36)}`,
      name: entry.name,
      qty: entry.qty,
    }));

    const first = targetItems[0];
    const allWorking = targetItems.every((i) => i.condition === 'working');
    const noteText =
      first.status !== 'in_warehouse' && first.current_branch_name
        ? `Branch: ${first.current_branch_name}`
        : first.location_bin
        ? `Bin: ${first.location_bin}`
        : allWorking
        ? 'Note: WORKING STOCK - READY FOR ISSUE'
        : 'Note: FAULTY / CHECK CONDITION';

    const label = createDefaultCartonLabel(
      {
        destination:
          first.status !== 'in_warehouse' && first.current_branch_name
            ? first.current_branch_name.toUpperCase()
            : 'IT WAREHOUSE',
        cartonCode: generateCartonCode(1),
        contents,
        approxWeightKg: String(Math.max(1.5, Number((targetItems.length * 2.8).toFixed(1)))),
        noteOrBin: noteText,
        preparedBy: 'MUJTAMA IT',
      },
      1
    );

    setZebraInitialLabels([label]);
    setIsZebraLabelModalOpen(true);
  };

  const handleOpenZebraLabelForVoucher = (voucher: DispatchVoucher) => {
    const label = createDefaultCartonLabel(
      {
        destination: `${voucher.destination_branch_name}${
          voucher.destination_branch_city ? ` (${voucher.destination_branch_city})` : ''
        }`.toUpperCase(),
        cartonCode: generateCartonCode(1),
        contents: [
          {
            id: `vch_${voucher.id}`,
            name: voucher.equipment_name,
            qty: 1,
          },
        ],
        approxWeightKg: '3.5',
        noteOrBin: `Gate Pass: ${voucher.voucher_number} | SN: ${voucher.equipment_serial}`,
        preparedBy: (voucher.dispatched_by || 'MUJTAMA IT').toUpperCase(),
      },
      1
    );

    setZebraInitialLabels([label]);
    setIsZebraLabelModalOpen(true);
  };

  const toggleSelectStockForLabel = (itemId: string) => {
    setSelectedStockIdsForLabel((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  return (
    <div className="space-y-6">
      {syncError && isAuthSyncError(syncError) && (
        <AdminUnlockBanner message={syncError} onUnlocked={() => syncWithServer()} />
      )}

      {/* Top Banner & Control Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 flex items-center justify-center shadow-xs">
              <Package className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                  Central IT Warehouse & Branch Dispatch (مستودع الأجهزة ونظام الصرف)
                </h1>
                <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  Audit &amp; Custody Compliant
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Centralized hardware stock (HP, Bixolon, Zebra, Cash Drawers, Routers, Cables, CPU, LCD) & branch delivery tracking with gate passes.
              </p>
            </div>
          </div>

          {/* Top Actions */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => syncWithServer()}
              disabled={isSyncing}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors shadow-2xs cursor-pointer ${
                syncError
                  ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                  : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100/70'
              }`}
              title={syncError || 'Synchronized across all PCs via Control Plane API'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : syncError ? 'Retry Sync' : 'Server Synced'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-2xs cursor-pointer"
              title="Download official dispatch report for CEO / Audit"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export Audit Report</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 transition-colors shadow-2xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Equipment to Stock</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingCategoryName(null);
                setEditingCategoryDraft('');
                setIsAddCategoryOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors shadow-2xs cursor-pointer"
              title="Add, edit, or remove custom equipment categories"
            >
              <Tag className="w-3.5 h-3.5 text-indigo-500" />
              <span>Manage Categories (إدارة الفئات)</span>
            </button>

            <button
              type="button"
              onClick={handleOpenZebraStudioBlank}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl text-white bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-700 dark:hover:bg-zinc-600 transition-colors shadow-2xs cursor-pointer"
              title="Open 10.00 × 5.00 cm Zebra Carton & Box Label Printing Studio"
            >
              <Barcode className="w-3.5 h-3.5 text-amber-400" />
              <span>Zebra Labels (ملصقات زيبرا)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPreselectedItemForDispatch(null);
                setIsDispatchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white shadow-xs transition-all cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send to Branch (صرف جهاز لفرع)</span>
            </button>
          </div>

        </div>

        {/* Operational KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80">
            <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Cataloged</span>
            <span className="text-xl font-black text-slate-900 dark:text-white mt-0.5 block">{kpis.totalItems}</span>
            <span className="text-[10px] text-slate-500">All IT Hardware</span>
          </div>

          <div className="p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/50">
            <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 block">🟢 Ready for Branch</span>
            <span className="text-xl font-black text-emerald-800 dark:text-emerald-300 mt-0.5 block">{kpis.workingItems}</span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400">Working / Ready (شغال)</span>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50">
            <span className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-400 block">🟡 Faulty / Repair</span>
            <span className="text-xl font-black text-amber-800 dark:text-amber-300 mt-0.5 block">{kpis.faultyItems}</span>
            <span className="text-[10px] text-amber-600 dark:text-amber-400">Needs Workshop Fix</span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80">
            <span className="text-[10px] uppercase font-bold text-slate-400 block">In Warehouse Now</span>
            <span className="text-xl font-black text-slate-800 dark:text-slate-200 mt-0.5 block">{kpis.inWarehouse}</span>
            <span className="text-[10px] text-slate-500">Available to Ship</span>
          </div>

          <div className="p-3 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/50">
            <span className="text-[10px] uppercase font-bold text-indigo-700 dark:text-indigo-400 block">🚚 In Transit</span>
            <span className="text-xl font-black text-indigo-800 dark:text-indigo-300 mt-0.5 block">{kpis.inTransitDispatches}</span>
            <span className="text-[10px] text-indigo-600 dark:text-indigo-400">On the way to branch</span>
          </div>

          <div className="p-3 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/50">
            <span className="text-[10px] uppercase font-bold text-blue-700 dark:text-blue-400 block">✓ Delivered & Active</span>
            <span className="text-xl font-black text-blue-800 dark:text-blue-300 mt-0.5 block">{kpis.deliveredDispatches}</span>
            <span className="text-[10px] text-blue-600 dark:text-blue-400">Signed Vouchers</span>
          </div>
        </div>

      </div>

      {/* Sub Navigation (Stock vs Dispatch History) */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('inventory')}
            className={`px-4 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === 'inventory'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Warehouse Stock Inventory (مخزون المستودع)</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
              activeSubTab === 'inventory' ? 'bg-indigo-500 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
            }`}>
              {items.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('dispatches')}
            className={`px-4 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === 'dispatches'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Branch Dispatches & Gate Passes (سجلات الصرف والتسليم)</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
              activeSubTab === 'dispatches' ? 'bg-indigo-500 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
            }`}>
              {dispatches.length}
            </span>
          </button>
        </div>

        <span className="text-[11px] text-slate-400 hidden sm:inline">
          Custody Policy: Record destination branch, requester, dispatcher, time &amp; date for every item
        </span>
      </div>

      {/* VIEW 1: WAREHOUSE STOCK INVENTORY */}
      {activeSubTab === 'inventory' && (
        <div className="space-y-4">
          
          {/* Search & Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[260px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search HP, Bixolon, Zebra, Geidea, Routers, Serial, Bin location..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap text-xs">
              {/* Category Filter */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium"
              >
                <option value="all">All Categories (جميع الفئات)</option>
                <optgroup label="Standard Categories">
                  <option value="printer">Printers (HP / Bixolon / Zebra)</option>
                  <option value="pos_hardware">POS (Cash Drawer / Geidea Stand)</option>
                  <option value="network">Network (Routers)</option>
                  <option value="computing">Computing (CPU / LCD Monitors)</option>
                  <option value="cables_accessories">Cables & Adapters</option>
                </optgroup>
                {customCategories.length > 0 && (
                  <optgroup label="Custom Categories (فئات مخصصة)">
                    {customCategories.map((c) => (
                      <option key={c} value={c}>
                        ✨ {c}
                      </option>
                    ))}
                  </optgroup>
                )}
                {categoryFilter !== 'all' &&
                  !['printer', 'pos_hardware', 'network', 'computing', 'cables_accessories'].includes(categoryFilter) &&
                  !customCategories.includes(categoryFilter) && (
                    <option value={categoryFilter}>{categoryFilter}</option>
                  )}
              </select>

              {/* Condition Filter */}
              <select
                value={conditionFilter}
                onChange={(e) => setConditionFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold"
              >
                <option value="all">Condition: All</option>
                <option value="working">🟢 Ready to Deploy (Working / شغال)</option>
                <option value="faulty">🟡 Faulty / Maintenance (صيانة / خراب)</option>
                <option value="scrap">🔴 Scrap / Decommissioned (تالف)</option>
              </select>

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs"
              >
                <option value="all">Status: All</option>
                <option value="in_warehouse">In Warehouse (بالمستودع)</option>
                <option value="in_transit">In Transit (جاري التوصيل)</option>
                <option value="delivered">Delivered (مسلم للفرع)</option>
              </select>
            </div>
          </div>

          {/* Selected Stock Pack-to-Carton Bar */}
          {selectedStockIdsForLabel.length > 0 && (
            <div className="bg-zinc-900 text-white rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Layers className="w-4 h-4 text-amber-400" />
                <span>
                  {selectedStockIdsForLabel.length} item(s) selected for Zebra Carton Label
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedStockIdsForLabel([])}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const picked = items.filter((i) => selectedStockIdsForLabel.includes(i.id));
                    handleOpenZebraLabelForItems(picked);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                >
                  <Barcode className="w-3.5 h-3.5" />
                  <span>Pack &amp; Print Zebra Label ({selectedStockIdsForLabel.length})</span>
                </button>
              </div>
            </div>
          )}

          {/* Stock Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-8">
                      <input
                        type="checkbox"
                        checked={
                          filteredItems.length > 0 &&
                          filteredItems.every((i) => selectedStockIdsForLabel.includes(i.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedStockIdsForLabel(filteredItems.map((i) => i.id));
                          } else {
                            setSelectedStockIdsForLabel([]);
                          }
                        }}
                        title="Select all visible items for Zebra carton label"
                        className="rounded border-slate-300 dark:border-slate-600 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-4">Asset Code / Item</th>
                    <th className="py-3 px-4">Brand & Category</th>
                    <th className="py-3 px-4">Serial Number</th>
                    <th className="py-3 px-4">Condition (الحالة)</th>
                    <th className="py-3 px-4">Warehouse Location</th>
                    <th className="py-3 px-4">Current Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No equipment found matching criteria. Click "Add Equipment to Stock" to add items.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 pl-4 pr-2">
                          <input
                            type="checkbox"
                            checked={selectedStockIdsForLabel.includes(item.id)}
                            onChange={() => toggleSelectStockForLabel(item.id)}
                            aria-label={`Select ${item.name} for Zebra label`}
                            className="rounded border-slate-300 dark:border-slate-600 cursor-pointer"
                          />
                        </td>
                        
                        {/* Name & Code */}
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {item.name}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                              {item.item_code}
                            </span>
                            <span>Model: {item.model}</span>
                          </div>
                        </td>

                        {/* Brand & Category */}
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {item.brand}
                          </span>
                          <span className="block text-[11px] text-slate-400 uppercase">
                            {item.category.replace(/_/g, ' ')}
                          </span>
                        </td>

                        {/* Serial Number */}
                        <td className="py-3 px-4 font-mono font-medium text-slate-700 dark:text-slate-300">
                          {item.serial_number}
                        </td>

                        {/* Condition Tag */}
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => handleToggleCondition(item.id)}
                            className="inline-flex items-center gap-1 cursor-pointer"
                            title="Click to toggle condition (Working ⇄ Faulty)"
                          >
                            {item.condition === 'working' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:opacity-80">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                <span>🟢 Ready (شغال)</span>
                              </span>
                            ) : item.condition === 'faulty' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:opacity-80">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                <span>🟡 Faulty (صيانة)</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                <span>🔴 Scrap (تالف)</span>
                              </span>
                            )}
                          </button>
                        </td>

                        {/* Location */}
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">
                          {item.location_bin}
                        </td>

                        {/* Status */}
                        <td className="py-3 px-4">
                          {item.status === 'in_warehouse' ? (
                            <span className="inline-block px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              In Warehouse
                            </span>
                          ) : item.status === 'in_transit' ? (
                            <div>
                              <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                                🚚 In Transit
                              </span>
                              <span className="text-[10px] text-slate-500 block mt-0.5">
                                To: {item.current_branch_name}
                              </span>
                            </div>
                          ) : (
                            <div>
                              <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                ✓ At Branch
                              </span>
                              <span className="text-[10px] text-slate-500 block mt-0.5">
                                {item.current_branch_name}
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {item.status === 'in_warehouse' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreselectedItemForDispatch(item);
                                  setIsDispatchModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg text-white bg-indigo-600 hover:bg-indigo-500 shadow-2xs transition-colors cursor-pointer"
                                title="Dispatch this item to a branch"
                              >
                                <Send className="w-3 h-3" />
                                <span>Send to Branch</span>
                              </button>
                            )}

                            {(item.status === 'delivered' || item.status === 'in_transit') && (
                              <button
                                type="button"
                                onClick={() => setItemToReturn(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg text-amber-800 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800 transition-colors cursor-pointer"
                                title="Return equipment from branch back to Central Warehouse"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Return</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleOpenZebraLabelForItems([item])}
                              className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              title="Print 10×5 cm Zebra Carton Label / طباعة ملصق زيبرا"
                            >
                              <Barcode className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setItemToEdit(item)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                              title="Edit equipment details / تعديل البيانات"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={item.status === 'in_transit'}
                              onClick={() => {
                                if (item.status === 'in_transit') {
                                  showToast(`⚠ "${item.item_code}" is In Transit. Delete its dispatch voucher first.`);
                                  return;
                                }
                                setItemToDelete(item);
                                setVerifyDeleteInput('');
                                setIsCodeCopied(false);
                              }}
                              className={`p-1.5 rounded-lg transition-colors ${
                                item.status === 'in_transit'
                                  ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed opacity-60'
                                  : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer'
                              }`}
                              title={
                                item.status === 'in_transit'
                                  ? 'Protected: Delete or return the active In-Transit dispatch voucher first'
                                  : 'Delete from stock / حذف من المستودع'
                              }
                            >
                              {item.status === 'in_transit' ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                              )}
                            </button>
                          </div>
                        </td>

                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* VIEW 2: BRANCH DISPATCHES & AUDIT HISTORY */}
      {activeSubTab === 'dispatches' && (
        <div className="space-y-4">
          
          {/* Search Bar for Dispatches */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs flex items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search by Voucher #, Branch Name, Equipment, Requester or Dispatcher name..."
                value={dispatchSearch}
                onChange={(e) => setDispatchSearch(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setPreselectedItemForDispatch(null);
                setIsDispatchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-2xs transition-all cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Dispatch (صرف جديد)</span>
            </button>
          </div>

          {/* Dispatches Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="py-3 px-4">Voucher No</th>
                    <th className="py-3 px-4">Destination Branch (المستلم)</th>
                    <th className="py-3 px-4">Equipment & Serial</th>
                    <th className="py-3 px-4">Requested By (طالب العهدة)</th>
                    <th className="py-3 px-4">Dispatched By (مسؤول الصرف)</th>
                    <th className="py-3 px-4">Date & Time</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDispatches.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No dispatch records found. Use "New Dispatch" to send equipment to a branch.
                      </td>
                    </tr>
                  ) : (
                    filteredDispatches.map((voucher) => (
                      <tr key={voucher.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                        
                        {/* Voucher # */}
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setSelectedVoucherForView(voucher)}
                            className="font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            <span>{voucher.voucher_number}</span>
                          </button>
                          <span className="text-[10px] text-slate-400 block font-sans">
                            {voucher.urgency.replace(/_/g, ' ')}
                          </span>
                        </td>

                        {/* Destination Branch */}
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                            <span>{voucher.destination_branch_name}</span>
                          </div>
                          <span className="text-[11px] text-slate-500 block">
                            City: {voucher.destination_branch_city}
                          </span>
                        </td>

                        {/* Equipment */}
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {voucher.equipment_name}
                          </span>
                          <span className="block font-mono text-[11px] text-slate-400">
                            SN: {voucher.equipment_serial}
                          </span>
                        </td>

                        {/* Requested By (CEO Requirement) */}
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-slate-400" />
                            <span>{voucher.requested_by}</span>
                          </div>
                        </td>

                        {/* Dispatched By (CEO Requirement) */}
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                            <span>{voucher.dispatched_by}</span>
                          </div>
                        </td>

                        {/* Date & Time (CEO Requirement) */}
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {voucher.dispatched_at}
                        </td>

                        {/* Status */}
                        <td className="py-3 px-4">
                          {voucher.status === 'delivered' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Delivered</span>
                              </span>
                              <span className="text-[10px] text-slate-400 block mt-0.5" title={voucher.received_by || ''}>
                                Recv: {voucher.received_by || 'Recorded'}
                              </span>
                            </div>
                          ) : voucher.status === 'returned' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                                <RotateCcw className="w-3 h-3 text-purple-600" />
                                <span>Returned</span>
                              </span>
                              <span className="text-[10px] text-slate-400 block mt-0.5">
                                {voucher.returned_at || 'Back in Warehouse'}
                              </span>
                            </div>
                          ) : (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                <Truck className="w-3 h-3 text-amber-600" />
                                <span>In Transit</span>
                              </span>
                              <span className="text-[10px] text-slate-400 block mt-0.5">
                                Courier: {voucher.courier_or_driver.slice(0, 18)}{voucher.courier_or_driver.length > 18 ? '...' : ''}
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {voucher.status === 'in_transit' && (
                              <button
                                type="button"
                                onClick={() => handleOpenDeliverModal(voucher.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors cursor-pointer"
                                title="Enter branch receiver name and mark delivered"
                              >
                                <Check className="w-3 h-3" />
                                <span>Mark Delivered</span>
                              </button>
                            )}

                            {/* Direct 1-Click Print Gate Pass */}
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await downloadGatePassPdf(voucher);
                                  showToast(`✓ Official Gate Pass (${voucher.voucher_number}) PDF downloaded & ready to print!`);
                                } catch (e) {
                                  setSelectedVoucherForView(voucher);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg text-indigo-700 dark:text-indigo-300 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
                              title="Print / Download official PDF Gate Pass"
                            >
                              <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>Print Gate Pass</span>
                            </button>

                            {/* Direct 1-Click Print Zebra Carton Label for Dispatch */}
                            <button
                              type="button"
                              onClick={() => handleOpenZebraLabelForVoucher(voucher)}
                              className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-300 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 transition-colors cursor-pointer"
                              title="Print 10×5 cm Zebra Box Label for this dispatch"
                            >
                              <Barcode className="w-3.5 h-3.5" />
                            </button>

                            {/* View Full Voucher Modal */}
                            <button
                              type="button"
                              onClick={() => setSelectedVoucherForView(voucher)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                              title="View delivery voucher slip & audit signatures"
                            >
                              <FileSpreadsheet className="w-3 h-3" />
                              <span>View Slip</span>
                            </button>

                            {/* Delete Dispatch Voucher Action */}
                            <button
                              type="button"
                              onClick={() => {
                                setVoucherToDelete(voucher);
                                setVerifyVoucherDeleteInput('');
                                setIsVoucherCodeCopied(false);
                              }}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                              title="Delete dispatch voucher / حذف السجل"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                            </button>
                          </div>
                        </td>

                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* Add Equipment Modal */}
      {isAddModalOpen && (
        <AddEquipmentModal
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          onAddEquipment={handleAddEquipment}
          customCategories={customCategories}
          onAddCustomCategory={handleAddCustomCategory}
        />
      )}

      {/* Create Dispatch Requisition Modal */}
      {isDispatchModalOpen && (
        <CreateDispatchModal
          isOpen={isDispatchModalOpen}
          onClose={() => {
            setIsDispatchModalOpen(false);
            setPreselectedItemForDispatch(null);
          }}
          availableItems={items.filter((i) => i.status === 'in_warehouse')}
          preselectedItem={preselectedItemForDispatch}
          branches={branches}
          onCreateDispatch={handleCreateDispatch}
        />
      )}

      {/* Edit Equipment Modal (Audit [9]) */}
      <EditEquipmentModal
        item={itemToEdit}
        onClose={() => setItemToEdit(null)}
        onSaveEquipment={handleUpdateEquipment}
        customCategories={customCategories}
        onAddCustomCategory={handleAddCustomCategory}
      />

      {/* Return Equipment to Warehouse Modal (Audit [10]) */}
      <ReturnEquipmentModal
        item={itemToReturn}
        onClose={() => setItemToReturn(null)}
        onConfirmReturn={handleReturnToWarehouse}
      />

      {/* Confirm Delivery & Actual Receiver Name Modal (Audit [8]) */}
      <ConfirmDeliveryModal
        voucher={voucherToDeliver}
        onClose={() => setVoucherToDeliver(null)}
        onConfirmDelivered={handleConfirmDelivered}
      />

      {/* Official Delivery Voucher / Gate Pass Printable Modal */}
      {selectedVoucherForView && (
        <DeliveryVoucherModal
          voucher={selectedVoucherForView}
          onClose={() => setSelectedVoucherForView(null)}
          onMarkDelivered={handleOpenDeliverModal}
        />
      )}

      {/* Zebra 4x2 Thermal Carton & Box Label Printing Studio */}
      <ZebraCartonLabelModal
        isOpen={isZebraLabelModalOpen}
        onClose={() => {
          setIsZebraLabelModalOpen(false);
          setZebraInitialLabels(null);
        }}
        initialLabels={zebraInitialLabels}
        warehouseItems={items}
        branches={branches}
      />

      {/* In-App Delete Confirmation Modal with Mandatory Security Verification */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-rose-200 dark:border-rose-900/60 overflow-hidden">
            <div className="px-6 py-4 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-100 dark:border-rose-900/40 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Verify Delete / تأكيد حذف العهدة من المستودع
                  </h3>
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    Permanent Warehouse Stock Removal
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setItemToDelete(null);
                  setVerifyDeleteInput('');
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  {itemToDelete.name}
                </div>
                <div className="font-mono text-xs text-slate-500 flex items-center gap-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300">Tag: {itemToDelete.item_code}</span>
                  <span>•</span>
                  <span>SN: {itemToDelete.serial_number}</span>
                </div>
                <div className="text-xs text-slate-500">
                  Location: {itemToDelete.location_bin} ({itemToDelete.condition.toUpperCase()})
                </div>
              </div>

              {/* Security Verification Input requested by user */}
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                    <span>Security Verification / تأكيد الحذف *</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(itemToDelete.item_code)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    title="1-Click Copy Tag to Verification Box"
                  >
                    {isCodeCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{isCodeCopied ? 'Copied & Pasted!' : '1-Click Paste Tag'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  To confirm deletion, please type <strong className="font-mono text-rose-600 dark:text-rose-400">{itemToDelete.item_code}</strong> or <strong className="font-mono text-rose-600 dark:text-rose-400">DELETE</strong> below:
                </p>
                <div className="relative">
                  <input
                    type="text"
                    value={verifyDeleteInput}
                    onChange={(e) => setVerifyDeleteInput(e.target.value)}
                    placeholder={`Type ${itemToDelete.item_code} or DELETE`}
                    className={`w-full px-3 py-2 text-xs font-mono font-bold rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none transition-all ${
                      isDeleteVerified
                        ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                    autoFocus
                  />
                  {isDeleteVerified && (
                    <span className="absolute right-2.5 top-2 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/80 px-1.5 py-0.5 rounded-md">
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                      <span>Verified</span>
                    </span>
                  )}
                </div>
                {!isDeleteVerified && (
                  <p className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span>Delete button is locked until code is entered.</span>
                  </p>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setItemToDelete(null);
                    setVerifyDeleteInput('');
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  Cancel / إلغاء
                </button>
                <button
                  type="button"
                  disabled={!isDeleteVerified}
                  onClick={handleConfirmDeleteItem}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl transition-all shadow-xs ${
                    isDeleteVerified
                      ? 'bg-rose-600 hover:bg-rose-700 text-white cursor-pointer active:scale-95'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed border border-slate-300/40'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeleteVerified ? '✓ Yes, Delete from Stock (تأكيد الحذف)' : '🔒 Locked (Verify Above)'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Dispatch Voucher Modal with Mandatory Verification */}
      {voucherToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-rose-200 dark:border-rose-900/60 overflow-hidden">
            <div className="px-6 py-4 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-100 dark:border-rose-900/40 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Delete Dispatch Record / حذف سجل الصرف
                  </h3>
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    Permanent Voucher Log Removal
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setVoucherToDelete(null);
                  setVerifyVoucherDeleteInput('');
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  Voucher: {voucherToDelete.voucher_number}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Destination: {voucherToDelete.destination_branch_name} ({voucherToDelete.destination_branch_city})
                </div>
                <div className="text-xs text-slate-500">
                  Item: {voucherToDelete.equipment_name} (SN: {voucherToDelete.equipment_serial})
                </div>
              </div>

              {voucherToDelete.status === 'in_transit' && (
                <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 text-xs text-indigo-800 dark:text-indigo-200">
                  <strong>Stock Restoration:</strong> Because this dispatch is currently <em>In Transit</em>, deleting the voucher will automatically return <strong>{voucherToDelete.equipment_code}</strong> back to Central Warehouse stock (<code>in_warehouse</code>).
                </div>
              )}

              {/* Security Verification Input */}
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                    <span>Security Verification / تأكيد الحذف *</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleCopyVoucherCode(voucherToDelete.voucher_number)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {isVoucherCodeCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{isVoucherCodeCopied ? 'Copied & Pasted!' : '1-Click Paste No.'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  To confirm deletion, type <strong className="font-mono text-rose-600 dark:text-rose-400">{voucherToDelete.voucher_number}</strong> or <strong className="font-mono text-rose-600 dark:text-rose-400">DELETE</strong> below:
                </p>
                <div className="relative">
                  <input
                    type="text"
                    value={verifyVoucherDeleteInput}
                    onChange={(e) => setVerifyVoucherDeleteInput(e.target.value)}
                    placeholder={`Type ${voucherToDelete.voucher_number} or DELETE`}
                    className={`w-full px-3 py-2 text-xs font-mono font-bold rounded-xl border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none transition-all ${
                      isVoucherDeleteVerified
                        ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                    autoFocus
                  />
                  {isVoucherDeleteVerified && (
                    <span className="absolute right-2.5 top-2 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/80 px-1.5 py-0.5 rounded-md">
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                      <span>Verified</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setVoucherToDelete(null);
                    setVerifyVoucherDeleteInput('');
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel / إلغاء
                </button>
                <button
                  type="button"
                  disabled={!isVoucherDeleteVerified}
                  onClick={handleConfirmDeleteVoucher}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl transition-all shadow-xs ${
                    isVoucherDeleteVerified
                      ? 'bg-rose-600 hover:bg-rose-700 text-white cursor-pointer active:scale-95'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed border border-slate-300/40'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isVoucherDeleteVerified ? '✓ Delete Voucher (حذف السجل)' : '🔒 Locked (Verify Above)'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manage Custom Categories Modal (Add / Edit / Delete + Live Sync) */}
      {isAddCategoryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 bg-indigo-50 dark:bg-indigo-950/50 border-b border-indigo-100 dark:border-indigo-900/40 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Manage Custom Categories / إدارة الفئات المخصصة
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAddCategoryOpen(false);
                  setNewCategoryName('');
                  setEditingCategoryName(null);
                  setEditingCategoryDraft('');
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Add New Category (إضافة فئة جديدة)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="e.g. Barcode Scanners / CCTV / Biometric"
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const trimmed = newCategoryName.trim();
                      if (!trimmed) return;
                      await handleAddCustomCategory(trimmed);
                      showToast(`✓ Custom category "${trimmed}" saved and synced!`);
                      setNewCategoryName('');
                    }}
                    className="px-3.5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </div>

              {/* Manage Existing Custom Categories */}
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5">
                  Custom Categories (Edit / Delete syncs Filters & Equipment Modals):
                </span>
                {customCategories.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">No custom categories added yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {customCategories.map((cat) => (
                      <div
                        key={cat}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-900/40"
                      >
                        {editingCategoryName === cat ? (
                          <div className="flex-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingCategoryDraft}
                              onChange={(e) => setEditingCategoryDraft(e.target.value)}
                              className="flex-1 px-2 py-1 text-xs rounded-lg border border-indigo-400 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => handleRenameCustomCategory(cat, editingCategoryDraft)}
                              className="px-2 py-1 text-[11px] font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCategoryName(null);
                                setEditingCategoryDraft('');
                              }}
                              className="px-2 py-1 text-[11px] rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="text-xs font-semibold text-indigo-800 dark:text-indigo-200 truncate">
                              ✨ {cat}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCategoryName(cat);
                                  setEditingCategoryDraft(cat);
                                }}
                                className="p-1 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                                title="Rename category"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomCategory(cat)}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                                title="Delete category"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Standard System Categories */}
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  Built-in Standard Categories:
                </span>
                <div className="flex flex-wrap gap-1">
                  {['Printers', 'POS Hardware', 'Network', 'Computing', 'Cables'].map((c) => (
                    <span key={c} className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                      {c}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddCategoryOpen(false);
                    setNewCategoryName('');
                    setEditingCategoryName(null);
                    setEditingCategoryDraft('');
                  }}
                  className="px-4 py-1.5 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating System Toast Alert */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xl border border-slate-700 dark:border-slate-200 animate-in fade-in slide-in-from-bottom-2 duration-200 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="ml-2 text-slate-400 hover:text-white dark:hover:text-slate-900"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

    </div>
  );
};
