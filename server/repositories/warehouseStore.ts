/**
 * Central Control Plane API — Persistent Warehouse Store
 *
 * File-backed + in-memory repository for IT Warehouse equipment stock,
 * branch dispatch vouchers, and custom equipment categories.
 * Enables real cross-PC / cross-browser state synchronization via /api/warehouse.
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import {
  WarehouseItem,
  DispatchVoucher,
  EquipmentCondition,
} from '../../src/types/warehouse.js';
import {
  INITIAL_WAREHOUSE_ITEMS,
  INITIAL_DISPATCH_VOUCHERS,
} from '../../src/data/warehouseSeed.js';
import { supabaseOpsSync } from '../db/supabaseOpsSync.js';

export const DEFAULT_CUSTOM_CATEGORIES: string[] = [
  'Barcode Scanners',
  'Biometric / Attendance',
  'CCTV & Security',
  'UPS & Power Backup',
];

export interface WarehouseStateSnapshot {
  revision: number;
  updated_at: string;
  items: WarehouseItem[];
  dispatches: DispatchVoucher[];
  customCategories: string[];
  lastItemSeq?: number;
  lastDispatchSeq?: number;
}

export interface WarehouseStoreOptions {
  persistToDisk?: boolean;
  dataFilePath?: string;
  seedDefaults?: boolean;
}

export class WarehouseConflictError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'WarehouseConflictError';
  }
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_DATA_FILE = path.join(DEFAULT_DATA_DIR, 'warehouse-store.json');

function formatDisplayDateTime(date: Date = new Date()): string {
  return `${date.toISOString().split('T')[0]} ${date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export class WarehouseStore {
  private items: WarehouseItem[] = [];
  private dispatches: DispatchVoucher[] = [];
  private customCategories: string[] = [];
  private revision = 0;
  private lastItemSeq = 0;
  private lastDispatchSeq = 0;
  private updatedAt = new Date().toISOString();
  private persistToDisk: boolean;
  private dataFilePath: string;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: WarehouseStoreOptions = {}) {
    const isTest = process.env.NODE_ENV === 'test';
    this.persistToDisk = options.persistToDisk ?? !isTest;
    this.dataFilePath = options.dataFilePath
      ? path.resolve(options.dataFilePath)
      : DEFAULT_DATA_FILE;

    const seedDefaults = options.seedDefaults ?? true;
    if (seedDefaults) {
      this.seedInitialData();
    }
  }

  private extractMaxItemSeq(items: WarehouseItem[]): number {
    let max = items.length;
    for (const item of items) {
      const match = /-(\d+)$/.exec(item.item_code || '');
      if (match) {
        const num = parseInt(match[1], 10);
        if (!Number.isNaN(num) && num > max) {
          max = num;
        }
      }
    }
    return max;
  }

  private extractMaxDispatchSeq(dispatches: DispatchVoucher[]): number {
    let max = dispatches.length;
    for (const d of dispatches) {
      const match = /-(\d+)$/.exec(d.voucher_number || '');
      if (match) {
        const num = parseInt(match[1], 10);
        if (!Number.isNaN(num) && num > max) {
          max = num;
        }
      }
    }
    return max;
  }

  private seedInitialData(): void {
    this.items = INITIAL_WAREHOUSE_ITEMS.map((item) => ({ ...item }));
    this.dispatches = INITIAL_DISPATCH_VOUCHERS.map((d) => ({
      ...d,
      delivery_token: d.delivery_token || crypto.randomBytes(16).toString('hex'),
    }));
    this.customCategories = [...DEFAULT_CUSTOM_CATEGORIES];
    this.revision = 0;
    this.lastItemSeq = this.extractMaxItemSeq(this.items);
    this.lastDispatchSeq = this.extractMaxDispatchSeq(this.dispatches);
    this.updatedAt = new Date().toISOString();
  }

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (this.persistToDisk) {
        try {
          const raw = await fs.readFile(this.dataFilePath, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<WarehouseStateSnapshot>;
          if (Array.isArray(parsed.items) && Array.isArray(parsed.dispatches)) {
            this.items = parsed.items;
            this.dispatches = parsed.dispatches.map((d) => ({
              ...d,
              delivery_token: d.delivery_token || crypto.randomBytes(16).toString('hex'),
            }));
            this.customCategories = Array.isArray(parsed.customCategories)
              ? parsed.customCategories
              : [...DEFAULT_CUSTOM_CATEGORIES];
            this.revision = typeof parsed.revision === 'number' ? parsed.revision : 1;
            const persistedItemSeq =
              typeof parsed.lastItemSeq === 'number' && !Number.isNaN(parsed.lastItemSeq)
                ? parsed.lastItemSeq
                : 0;
            const persistedDispatchSeq =
              typeof parsed.lastDispatchSeq === 'number' && !Number.isNaN(parsed.lastDispatchSeq)
                ? parsed.lastDispatchSeq
                : 0;
            this.lastItemSeq = Math.max(persistedItemSeq, this.extractMaxItemSeq(this.items));
            this.lastDispatchSeq = Math.max(
              persistedDispatchSeq,
              this.extractMaxDispatchSeq(this.dispatches)
            );
            this.updatedAt =
              typeof parsed.updated_at === 'string'
                ? parsed.updated_at
                : new Date().toISOString();
          }
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[WarehouseStore] Failed to load persisted state, using defaults:', err?.message);
          }
          await this.saveToDisk();
        }

        const remoteSnapshot = await supabaseOpsSync.loadWarehouseSnapshot();
        if (remoteSnapshot && remoteSnapshot.revision > this.revision) {
          this.items = remoteSnapshot.items;
          this.dispatches = remoteSnapshot.dispatches.map((d) => ({
            ...d,
            delivery_token: d.delivery_token || crypto.randomBytes(16).toString('hex'),
          }));
          if (remoteSnapshot.customCategories.length > 0) {
            this.customCategories = Array.from(
              new Set([...DEFAULT_CUSTOM_CATEGORIES, ...remoteSnapshot.customCategories])
            );
          }
          this.revision = remoteSnapshot.revision;
          this.lastItemSeq = Math.max(remoteSnapshot.lastItemSeq, this.extractMaxItemSeq(this.items));
          this.lastDispatchSeq = Math.max(
            remoteSnapshot.lastDispatchSeq,
            this.extractMaxDispatchSeq(this.dispatches)
          );
          this.updatedAt = remoteSnapshot.updated_at;
        }
      }
      this.initialized = true;
    })();

    return this.initPromise;
  }

  private async saveToDisk(): Promise<void> {
    if (!this.persistToDisk) return;
    const snapshot = this.getSnapshotInternal();

    this.writeQueue = this.writeQueue
      .then(async () => {
        const dir = path.dirname(this.dataFilePath);
        await fs.mkdir(dir, { recursive: true });
        const tmpPath = `${this.dataFilePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
        await fs.rename(tmpPath, this.dataFilePath);
      })
      .catch((err) => {
        console.error('[WarehouseStore] Failed writing state to disk:', err);
      });

    await this.writeQueue;
    void supabaseOpsSync.saveWarehouseSnapshot(snapshot);
  }

  private bumpRevision(): void {
    this.revision += 1;
    this.updatedAt = new Date().toISOString();
  }

  private getSnapshotInternal(): WarehouseStateSnapshot {
    return {
      revision: this.revision,
      updated_at: this.updatedAt,
      items: this.items.map((i) => ({ ...i })),
      dispatches: this.dispatches.map((d) => ({ ...d })),
      customCategories: [...this.customCategories],
      lastItemSeq: this.lastItemSeq,
      lastDispatchSeq: this.lastDispatchSeq,
    };
  }

  public async getSnapshot(): Promise<WarehouseStateSnapshot> {
    await this.ensureInitialized();
    return this.getSnapshotInternal();
  }

  public async addEquipment(
    input: Omit<WarehouseItem, 'id' | 'item_code' | 'added_date' | 'status'>
  ): Promise<{ item: WarehouseItem; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const id = `wh-item-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const prefix = input.category.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'EQP';

    // Audit [6]: Monotonic sequence persisted in snapshot so deleted codes are never reused
    let nextNum = Math.max(this.lastItemSeq, this.extractMaxItemSeq(this.items)) + 1;
    let item_code = `WH-${prefix}-${String(nextNum).padStart(3, '0')}`;
    while (this.items.some((i) => i.item_code === item_code)) {
      nextNum += 1;
      item_code = `WH-${prefix}-${String(nextNum).padStart(3, '0')}`;
    }
    this.lastItemSeq = nextNum;

    const added_date = formatDisplayDateTime();

    const created: WarehouseItem = {
      ...input,
      id,
      item_code,
      added_date,
      status: 'in_warehouse',
    };

    this.items = [created, ...this.items];
    this.bumpRevision();
    await this.saveToDisk();

    return { item: created, snapshot: this.getSnapshotInternal() };
  }

  public async updateEquipment(
    id: string,
    updates: Partial<Pick<WarehouseItem, 'name' | 'brand' | 'category' | 'model' | 'serial_number' | 'condition' | 'location_bin' | 'notes'>>
  ): Promise<{ item: WarehouseItem | null; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) {
      return { item: null, snapshot: this.getSnapshotInternal() };
    }

    const updated: WarehouseItem = {
      ...this.items[idx],
      ...updates,
    };
    this.items[idx] = updated;

    // Keep open/in-transit dispatch metadata synchronized if edited before delivery
    this.dispatches = this.dispatches.map((d) =>
      d.equipment_id === id && d.status === 'in_transit'
        ? {
            ...d,
            equipment_name: updated.name,
            equipment_brand: updated.brand,
            equipment_category: updated.category,
            equipment_serial: updated.serial_number,
          }
        : d
    );

    this.bumpRevision();
    await this.saveToDisk();

    return { item: updated, snapshot: this.getSnapshotInternal() };
  }

  public async toggleCondition(id: string): Promise<{ item: WarehouseItem | null; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) {
      return { item: null, snapshot: this.getSnapshotInternal() };
    }

    const current = this.items[idx];
    const nextCondition: EquipmentCondition = current.condition === 'working' ? 'faulty' : 'working';
    const updated: WarehouseItem = {
      ...current,
      condition: nextCondition,
    };
    this.items[idx] = updated;
    this.bumpRevision();
    await this.saveToDisk();

    return { item: updated, snapshot: this.getSnapshotInternal() };
  }

  /**
   * Audit [9]: Prevents deleting an item while it is In Transit to a branch.
   */
  public async deleteEquipment(id: string): Promise<{ deleted: WarehouseItem | null; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const target = this.items.find((i) => i.id === id) || null;
    if (!target) {
      return { deleted: null, snapshot: this.getSnapshotInternal() };
    }

    if (target.status === 'in_transit') {
      throw new WarehouseConflictError(
        'ITEM_IN_TRANSIT',
        `Cannot delete "${target.name}" (${target.item_code}) while it is In Transit. Delete or return its active dispatch voucher first.`
      );
    }

    this.items = this.items.filter((i) => i.id !== id);
    this.bumpRevision();
    await this.saveToDisk();

    return { deleted: target, snapshot: this.getSnapshotInternal() };
  }

  /**
   * Audit [10]: Checks hardware back into Central Warehouse from a branch (delivered or in_transit).
   */
  public async returnToWarehouse(
    id: string,
    options: {
      condition?: EquipmentCondition;
      location_bin?: string;
      returned_by?: string;
      notes?: string;
    } = {}
  ): Promise<{ item: WarehouseItem | null; voucher: DispatchVoucher | null; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) {
      return { item: null, voucher: null, snapshot: this.getSnapshotInternal() };
    }

    const current = this.items[idx];
    if (current.status === 'in_warehouse') {
      throw new WarehouseConflictError(
        'ALREADY_IN_WAREHOUSE',
        `"${current.name}" (${current.item_code}) is already checked into Central Warehouse.`
      );
    }

    const returnDateStr = formatDisplayDateTime();
    const returnedFrom = current.current_branch_name || 'Branch';
    const returnedBy = options.returned_by?.trim() || '';
    const returnNoteText = options.notes?.trim() || '';

    const notePrefix = `[Returned ${returnDateStr} from ${returnedFrom}${
      returnedBy ? ` by ${returnedBy}` : ''
    }${returnNoteText ? `: ${returnNoteText}` : ''}]`;

    const updatedNotes = current.notes
      ? `${notePrefix} ${current.notes}`.slice(0, 600)
      : notePrefix.slice(0, 600);

    const updatedItem: WarehouseItem = {
      ...current,
      status: 'in_warehouse',
      condition: options.condition ?? current.condition,
      location_bin: options.location_bin?.trim() || current.location_bin || 'Central Return Bay',
      current_branch_id: null,
      current_branch_name: null,
      notes: updatedNotes,
    };

    this.items[idx] = updatedItem;

    // Mark the latest active dispatch voucher for this equipment as 'returned'
    let updatedVoucher: DispatchVoucher | null = null;
    const voucherIdx = this.dispatches.findIndex(
      (d) => d.equipment_id === id && (d.status === 'delivered' || d.status === 'in_transit')
    );
    if (voucherIdx !== -1) {
      const targetVoucher = this.dispatches[voucherIdx];
      updatedVoucher = {
        ...targetVoucher,
        status: 'returned',
        returned_by: returnedBy || targetVoucher.received_by || 'Branch Return',
        returned_at: returnDateStr,
        return_reason: returnNoteText || 'Returned to Central Warehouse',
      };
      this.dispatches[voucherIdx] = updatedVoucher;
    }

    this.bumpRevision();
    await this.saveToDisk();

    return {
      item: updatedItem,
      voucher: updatedVoucher,
      snapshot: this.getSnapshotInternal(),
    };
  }

  public async createDispatch(
    input: Omit<DispatchVoucher, 'id' | 'voucher_number'>
  ): Promise<{ voucher: DispatchVoucher; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();

    const targetItem = this.items.find((i) => i.id === input.equipment_id);
    if (targetItem && targetItem.status !== 'in_warehouse') {
      throw new WarehouseConflictError(
        'ITEM_NOT_AVAILABLE',
        `Equipment "${targetItem.name}" (${targetItem.item_code}) is currently ${targetItem.status.replace('_', ' ')} and cannot be dispatched again until returned.`
      );
    }

    // Audit [6]: Monotonic dispatch counter so deleted voucher numbers are never reused
    let nextNum = Math.max(this.lastDispatchSeq, this.extractMaxDispatchSeq(this.dispatches)) + 1;
    const year = new Date().getFullYear();
    let voucher_number = `DSP-${year}-${String(nextNum).padStart(3, '0')}`;
    while (this.dispatches.some((d) => d.voucher_number === voucher_number)) {
      nextNum += 1;
      voucher_number = `DSP-${year}-${String(nextNum).padStart(3, '0')}`;
    }
    this.lastDispatchSeq = nextNum;

    const id = `dsp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const delivery_token = input.delivery_token || crypto.randomBytes(16).toString('hex');

    const createdVoucher: DispatchVoucher = {
      ...input,
      id,
      voucher_number,
      delivery_token,
    };

    this.dispatches = [createdVoucher, ...this.dispatches];
    this.items = this.items.map((item) =>
      item.id === input.equipment_id
        ? {
            ...item,
            status: 'in_transit',
            current_branch_id: input.destination_branch_id,
            current_branch_name: input.destination_branch_name,
          }
        : item
    );

    this.bumpRevision();
    await this.saveToDisk();

    return { voucher: createdVoucher, snapshot: this.getSnapshotInternal() };
  }

  public async markDelivered(
    voucherId: string,
    receivedBy?: string,
    receivedAt?: string
  ): Promise<{ voucher: DispatchVoucher | null; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const idx = this.dispatches.findIndex((d) => d.id === voucherId);
    if (idx === -1) {
      return { voucher: null, snapshot: this.getSnapshotInternal() };
    }

    const dateStr = (receivedAt && receivedAt.trim()) || formatDisplayDateTime();
    const target = this.dispatches[idx];

    const updatedVoucher: DispatchVoucher = {
      ...target,
      status: 'delivered',
      received_by:
        (receivedBy && receivedBy.trim()) ||
        target.received_by ||
        'Branch Operations Representative (تم الاستلام)',
      received_at: dateStr,
    };

    this.dispatches[idx] = updatedVoucher;
    this.items = this.items.map((item) =>
      item.id === target.equipment_id
        ? {
            ...item,
            status: 'delivered',
            current_branch_id: target.destination_branch_id,
            current_branch_name: target.destination_branch_name,
          }
        : item
    );

    this.bumpRevision();
    await this.saveToDisk();

    return { voucher: updatedVoucher, snapshot: this.getSnapshotInternal() };
  }

  public async findVoucherByDeliveryToken(token: string): Promise<DispatchVoucher | null> {
    await this.ensureInitialized();
    const cleanToken = token.trim();
    if (!cleanToken) return null;
    const found = this.dispatches.find((d) => d.delivery_token === cleanToken);
    return found ? { ...found } : null;
  }

  public async deliverByToken(
    token: string,
    receivedBy: string,
    receivedAt?: string,
    notes?: string
  ): Promise<{ voucher: DispatchVoucher | null; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const cleanToken = token.trim();
    const idx = this.dispatches.findIndex((d) => d.delivery_token === cleanToken);
    if (idx === -1) {
      return { voucher: null, snapshot: this.getSnapshotInternal() };
    }

    const target = this.dispatches[idx];
    if (target.status === 'delivered') {
      throw new WarehouseConflictError(
        'ALREADY_DELIVERED',
        `Voucher ${target.voucher_number} was already signed off by ${target.received_by || 'branch staff'}.`
      );
    }
    if (target.status === 'returned') {
      throw new WarehouseConflictError(
        'VOUCHER_RETURNED',
        `Voucher ${target.voucher_number} was returned to Central Warehouse and cannot be delivered.`
      );
    }

    const dateStr = (receivedAt && receivedAt.trim()) || formatDisplayDateTime();
    const cleanNote = notes?.trim();
    const updatedNotes = cleanNote
      ? target.notes
        ? `${target.notes} | [QR Sign-Off: ${cleanNote}]`.slice(0, 600)
        : `[QR Sign-Off: ${cleanNote}]`.slice(0, 600)
      : target.notes;

    const updatedVoucher: DispatchVoucher = {
      ...target,
      status: 'delivered',
      received_by: receivedBy.trim(),
      received_at: dateStr,
      notes: updatedNotes,
    };

    this.dispatches[idx] = updatedVoucher;
    this.items = this.items.map((item) =>
      item.id === target.equipment_id
        ? {
            ...item,
            status: 'delivered',
            current_branch_id: target.destination_branch_id,
            current_branch_name: target.destination_branch_name,
          }
        : item
    );

    this.bumpRevision();
    await this.saveToDisk();

    return { voucher: { ...updatedVoucher }, snapshot: this.getSnapshotInternal() };
  }

  public async deleteDispatch(voucherId: string): Promise<{ deleted: DispatchVoucher | null; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const target = this.dispatches.find((d) => d.id === voucherId) || null;
    if (!target) {
      return { deleted: null, snapshot: this.getSnapshotInternal() };
    }

    this.dispatches = this.dispatches.filter((d) => d.id !== voucherId);

    // Audit [7]: Restore in-transit item back to Central Warehouse stock when voucher is deleted/cancelled
    if (target.status === 'in_transit' || target.status === 'pending') {
      this.items = this.items.map((item) =>
        item.id === target.equipment_id && item.status === 'in_transit'
          ? {
              ...item,
              status: 'in_warehouse',
              current_branch_id: null,
              current_branch_name: null,
            }
          : item
      );
    }

    this.bumpRevision();
    await this.saveToDisk();

    return { deleted: target, snapshot: this.getSnapshotInternal() };
  }

  public async addCustomCategory(name: string): Promise<{ added: boolean; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const trimmed = name.trim();
    const exists = this.customCategories.some((c) => c.toLowerCase() === trimmed.toLowerCase());
    if (!exists && trimmed.length > 0) {
      this.customCategories = [...this.customCategories, trimmed];
      this.bumpRevision();
      await this.saveToDisk();
      return { added: true, snapshot: this.getSnapshotInternal() };
    }
    return { added: false, snapshot: this.getSnapshotInternal() };
  }

  /**
   * Audit [11]: Rename a custom category and cascade the update across existing items & dispatches.
   */
  public async renameCustomCategory(
    oldName: string,
    newName: string
  ): Promise<{ renamed: boolean; oldName: string; newName: string; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const cleanOld = oldName.trim();
    const cleanNew = newName.trim();
    if (!cleanOld || !cleanNew) {
      return { renamed: false, oldName: cleanOld, newName: cleanNew, snapshot: this.getSnapshotInternal() };
    }

    const oldIdx = this.customCategories.findIndex(
      (c) => c.toLowerCase() === cleanOld.toLowerCase()
    );
    if (oldIdx === -1) {
      return { renamed: false, oldName: cleanOld, newName: cleanNew, snapshot: this.getSnapshotInternal() };
    }

    const actualOldName = this.customCategories[oldIdx];
    const duplicate = this.customCategories.some(
      (c, i) => i !== oldIdx && c.toLowerCase() === cleanNew.toLowerCase()
    );
    if (duplicate) {
      throw new WarehouseConflictError(
        'CATEGORY_EXISTS',
        `Custom category "${cleanNew}" already exists.`
      );
    }

    this.customCategories = this.customCategories.map((c, i) => (i === oldIdx ? cleanNew : c));
    this.items = this.items.map((item) =>
      item.category === actualOldName ? { ...item, category: cleanNew } : item
    );
    this.dispatches = this.dispatches.map((d) =>
      d.equipment_category === actualOldName ? { ...d, equipment_category: cleanNew } : d
    );

    this.bumpRevision();
    await this.saveToDisk();
    return {
      renamed: true,
      oldName: actualOldName,
      newName: cleanNew,
      snapshot: this.getSnapshotInternal(),
    };
  }

  public async deleteCustomCategory(name: string): Promise<{ deleted: boolean; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    const trimmed = name.trim();
    const before = this.customCategories.length;
    this.customCategories = this.customCategories.filter(
      (c) => c.toLowerCase() !== trimmed.toLowerCase()
    );
    if (this.customCategories.length !== before) {
      this.bumpRevision();
      await this.saveToDisk();
      return { deleted: true, snapshot: this.getSnapshotInternal() };
    }
    return { deleted: false, snapshot: this.getSnapshotInternal() };
  }

  /**
   * One-time safe migration from legacy browser localStorage ONLY when server is at revision 0.
   */
  public async migrateLegacyState(payload: {
    items?: WarehouseItem[];
    dispatches?: DispatchVoucher[];
    customCategories?: string[];
  }): Promise<{ migrated: boolean; snapshot: WarehouseStateSnapshot }> {
    await this.ensureInitialized();
    if (this.revision > 0) {
      return { migrated: false, snapshot: this.getSnapshotInternal() };
    }

    if (Array.isArray(payload.items) && payload.items.length > 0) {
      this.items = payload.items.map((item) => ({
        ...item,
        notes: item.notes?.replace(/IR Department|IR Dept/gi, 'IT Department') || item.notes,
      }));
    }
    if (Array.isArray(payload.dispatches)) {
      this.dispatches = payload.dispatches;
    }
    if (Array.isArray(payload.customCategories) && payload.customCategories.length > 0) {
      this.customCategories = Array.from(new Set(payload.customCategories));
    }

    this.lastItemSeq = Math.max(this.lastItemSeq, this.extractMaxItemSeq(this.items));
    this.lastDispatchSeq = Math.max(
      this.lastDispatchSeq,
      this.extractMaxDispatchSeq(this.dispatches)
    );

    this.bumpRevision();
    await this.saveToDisk();
    return { migrated: true, snapshot: this.getSnapshotInternal() };
  }
}

let singletonWarehouseStore: WarehouseStore | null = null;

export function getWarehouseStore(): WarehouseStore {
  if (!singletonWarehouseStore) {
    singletonWarehouseStore = new WarehouseStore();
  }
  return singletonWarehouseStore;
}
