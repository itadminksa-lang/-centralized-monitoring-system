/**
 * Central Control Plane API — Persistent Branch Network Store
 *
 * File-backed + in-memory repository for KSA Branch Network & SIM Fleet records
 * and user-defined dynamic custom columns.
 * Enables cross-PC / cross-browser state synchronization via /api/branch-network.
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import {
  BranchNetworkRecord,
  CustomColumnDefinition,
} from '../../src/types/branchNetwork.js';
import {
  INITIAL_BRANCH_NETWORK_DATA,
  DEFAULT_CUSTOM_COLUMNS,
  normalizeBranchNetworkSeedRecords,
} from '../../src/data/branchNetworkSeed.js';
import { supabaseOpsSync, SpeedTelemetryRecord } from '../db/supabaseOpsSync.js';

export interface BranchNetworkSnapshot {
  revision: number;
  updated_at: string;
  branches: BranchNetworkRecord[];
  columns: CustomColumnDefinition[];
}

export interface BranchNetworkStoreOptions {
  persistToDisk?: boolean;
  dataFilePath?: string;
  seedDefaults?: boolean;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_DATA_FILE = path.join(DEFAULT_DATA_DIR, 'branch-network-store.json');

export class BranchNetworkStore {
  private branches: BranchNetworkRecord[] = [];
  private columns: CustomColumnDefinition[] = [];
  private revision = 0;
  private updatedAt = new Date().toISOString();
  private persistToDisk: boolean;
  private dataFilePath: string;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: BranchNetworkStoreOptions = {}) {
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

  private seedInitialData(): void {
    this.branches = INITIAL_BRANCH_NETWORK_DATA.map((b) => ({
      ...b,
      custom_fields: { ...(b.custom_fields || {}) },
    }));
    this.columns = DEFAULT_CUSTOM_COLUMNS.map((c) => ({ ...c }));
    this.revision = 0;
    this.updatedAt = new Date().toISOString();
  }

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (this.persistToDisk) {
        try {
          const raw = await fs.readFile(this.dataFilePath, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<BranchNetworkSnapshot>;
          if (Array.isArray(parsed.branches) && Array.isArray(parsed.columns)) {
            this.branches = normalizeBranchNetworkSeedRecords(parsed.branches);
            // Ensure default columns exist if schema evolved
            const existingIds = new Set(parsed.columns.map((c) => c.id));
            const mergedCols = [...parsed.columns];
            DEFAULT_CUSTOM_COLUMNS.forEach((def) => {
              if (!existingIds.has(def.id)) {
                mergedCols.push({ ...def });
              }
            });
            this.columns = mergedCols;
            this.revision = typeof parsed.revision === 'number' ? parsed.revision : 1;
            this.updatedAt = typeof parsed.updated_at === 'string'
              ? parsed.updated_at
              : new Date().toISOString();
          }
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[BranchNetworkStore] Failed to load persisted state, using defaults:', err?.message);
          }
          await this.saveToDisk();
        }

        const remote = await supabaseOpsSync.loadBranchNetworkSnapshot();
        if (remote && this.revision === 0 && remote.branches.length > 0) {
          this.branches = normalizeBranchNetworkSeedRecords(remote.branches);
          if (remote.columns.length > 0) {
            const existingIds = new Set(remote.columns.map((c) => c.id));
            const mergedCols = [...remote.columns];
            DEFAULT_CUSTOM_COLUMNS.forEach((def) => {
              if (!existingIds.has(def.id)) mergedCols.push({ ...def });
            });
            this.columns = mergedCols;
          }
          this.revision = Math.max(this.revision, 1);
        }
      }
      this.initialized = true;
    })();

    return this.initPromise;
  }

  private async saveToDisk(): Promise<void> {
    if (!this.persistToDisk) return;
    const snapshot = this.getSnapshotInternal();

    this.writeQueue = this.writeQueue.then(async () => {
      const dir = path.dirname(this.dataFilePath);
      await fs.mkdir(dir, { recursive: true });
      const tmpPath = `${this.dataFilePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
      await fs.rename(tmpPath, this.dataFilePath);
    }).catch((err) => {
      console.error('[BranchNetworkStore] Failed writing state to disk:', err);
    });

    await this.writeQueue;
    void supabaseOpsSync.saveBranchNetworkSnapshot(snapshot);
  }

  private bumpRevision(): void {
    this.revision += 1;
    this.updatedAt = new Date().toISOString();
  }

  private getSnapshotInternal(): BranchNetworkSnapshot {
    return {
      revision: this.revision,
      updated_at: this.updatedAt,
      branches: this.branches.map((b) => ({
        ...b,
        custom_fields: { ...(b.custom_fields || {}) },
      })),
      columns: this.columns.map((c) => ({ ...c })),
    };
  }

  public async getSnapshot(): Promise<BranchNetworkSnapshot> {
    await this.ensureInitialized();
    return this.getSnapshotInternal();
  }

  public async saveBranch(branch: BranchNetworkRecord): Promise<{ branch: BranchNetworkRecord; isNew: boolean; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    const idx = this.branches.findIndex((b) => b.id === branch.id);
    const cleanBranch: BranchNetworkRecord = {
      ...branch,
      branch_code: branch.branch_code.trim().toUpperCase(),
      custom_fields: { ...(branch.custom_fields || {}) },
    };

    if (idx !== -1) {
      this.branches[idx] = cleanBranch;
      this.bumpRevision();
      await this.saveToDisk();
      return { branch: cleanBranch, isNew: false, snapshot: this.getSnapshotInternal() };
    }

    this.branches = [cleanBranch, ...this.branches];
    this.bumpRevision();
    await this.saveToDisk();
    return { branch: cleanBranch, isNew: true, snapshot: this.getSnapshotInternal() };
  }

  public async patchBranch(
    id: string,
    updates: Partial<BranchNetworkRecord>
  ): Promise<{ branch: BranchNetworkRecord | null; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    const idx = this.branches.findIndex((b) => b.id === id);
    if (idx === -1) {
      return { branch: null, snapshot: this.getSnapshotInternal() };
    }

    const existing = this.branches[idx];
    const mergedCustomFields = updates.custom_fields
      ? { ...(existing.custom_fields || {}), ...updates.custom_fields }
      : existing.custom_fields;

    const updated: BranchNetworkRecord = {
      ...existing,
      ...updates,
      id: existing.id,
      branch_code: updates.branch_code ? updates.branch_code.trim().toUpperCase() : existing.branch_code,
      custom_fields: mergedCustomFields,
    };

    this.branches[idx] = updated;
    this.bumpRevision();
    await this.saveToDisk();
    return { branch: updated, snapshot: this.getSnapshotInternal() };
  }

  private findRecordIndexByMasterOrCode(
    masterBranchId?: string | null,
    ...codes: Array<string | undefined | null>
  ): number {
    if (masterBranchId) {
      const byMaster = this.branches.findIndex(
        (b) => b.custom_fields?.master_branch_id === masterBranchId
      );
      if (byMaster !== -1) return byMaster;
    }

    const normalizedCodes = codes
      .map((c) => (typeof c === 'string' ? c.trim().toUpperCase() : ''))
      .filter(Boolean);

    for (const code of normalizedCodes) {
      const byLinked = this.branches.findIndex(
        (b) =>
          typeof b.custom_fields?.linked_branch_code === 'string' &&
          b.custom_fields.linked_branch_code.trim().toUpperCase() === code
      );
      if (byLinked !== -1) return byLinked;

      const byExact = this.branches.findIndex(
        (b) => b.branch_code.trim().toUpperCase() === code
      );
      if (byExact !== -1) return byExact;

      const stripped = code.replace(/[^A-Z0-9]/g, '');
      if (stripped) {
        const byStripped = this.branches.findIndex(
          (b) => b.branch_code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === stripped
        );
        if (byStripped !== -1) return byStripped;
      }
    }

    return -1;
  }

  public async syncFromMasterBranch(params: {
    masterBranchId: string;
    previousBranchCode?: string | null;
    branch_code: string;
    name: string;
    city?: string | null;
    is_active: boolean;
    router_model?: BranchNetworkRecord['router_model'];
    operator?: BranchNetworkRecord['operator'];
    vendor?: BranchNetworkRecord['vendor'];
    sim_number?: string;
    sim_serial?: string;
    service_number?: string;
    address?: string;
    district?: string;
  }): Promise<{ branch: BranchNetworkRecord; created: boolean }> {
    await this.ensureInitialized();
    const cleanCode = params.branch_code.trim().toUpperCase();
    const cleanCity = (params.city || '').trim() || 'Jeddah';
    const nextStatus: BranchNetworkRecord['status'] = params.is_active ? 'active' : 'closed';

    const idx = this.findRecordIndexByMasterOrCode(
      params.masterBranchId,
      params.previousBranchCode,
      cleanCode
    );

    if (idx !== -1) {
      const existing = this.branches[idx];
      const updated: BranchNetworkRecord = {
        ...existing,
        branch_code: cleanCode,
        name: params.name.trim() || existing.name,
        city: params.city !== undefined ? cleanCity : existing.city,
        status: nextStatus,
        ...(params.router_model ? { router_model: params.router_model } : {}),
        ...(params.operator ? { operator: params.operator } : {}),
        ...(params.vendor ? { vendor: params.vendor } : {}),
        ...(params.sim_number !== undefined && params.sim_number.trim()
          ? { sim_number: params.sim_number.trim() }
          : {}),
        ...(params.sim_serial !== undefined && params.sim_serial.trim()
          ? { sim_serial: params.sim_serial.trim() }
          : {}),
        ...(params.service_number !== undefined && params.service_number.trim()
          ? { service_number: params.service_number.trim() }
          : {}),
        ...(params.address !== undefined && params.address.trim()
          ? { address: params.address.trim() }
          : {}),
        ...(params.district !== undefined && params.district.trim()
          ? { district: params.district.trim() }
          : {}),
        custom_fields: {
          ...(existing.custom_fields || {}),
          master_branch_id: params.masterBranchId,
          linked_branch_code: cleanCode,
        },
      };

      this.branches[idx] = updated;
      this.bumpRevision();
      await this.saveToDisk();
      return { branch: updated, created: false };
    }

    const operator = params.operator || 'Mobily';
    const derivedVendor: BranchNetworkRecord['vendor'] =
      params.vendor ||
      (operator === 'Mobily'
        ? 'Mobily'
        : operator === 'Zain'
        ? 'Zain'
        : operator === 'GLOBAL IT'
        ? 'Global IT'
        : 'STC');

    const baseId = `net_${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '') || crypto.randomBytes(4).toString('hex')}`;
    const idExists = this.branches.some((b) => b.id === baseId);
    const id = idExists ? `${baseId}_${crypto.randomBytes(3).toString('hex')}` : baseId;

    const createdRecord: BranchNetworkRecord = {
      id,
      branch_code: cleanCode,
      name: params.name.trim() || cleanCode,
      city: cleanCity,
      district: (params.district || '').trim() || cleanCity,
      address: (params.address || '').trim() || `${params.name.trim() || cleanCode} - ${cleanCity}`,
      google_maps_url: '',
      sim_number: (params.sim_number || '').trim() || '—',
      sim_serial: (params.sim_serial || '').trim() || '—',
      service_number: (params.service_number || '').trim() || '—',
      router_model: params.router_model || 'RUTX50',
      operator,
      vendor: derivedVendor,
      status: nextStatus,
      ping_ms: undefined,
      custom_fields: {
        master_branch_id: params.masterBranchId,
        linked_branch_code: cleanCode,
      },
    };

    this.branches = [createdRecord, ...this.branches];
    this.bumpRevision();
    await this.saveToDisk();
    return { branch: createdRecord, created: true };
  }

  public async deleteByMasterBranch(
    masterBranchId: string,
    branchCode?: string | null
  ): Promise<{ deleted: boolean }> {
    await this.ensureInitialized();
    const idx = this.findRecordIndexByMasterOrCode(masterBranchId, branchCode);
    if (idx === -1) {
      return { deleted: false };
    }
    const targetId = this.branches[idx].id;
    this.branches = this.branches.filter((b) => b.id !== targetId);
    this.bumpRevision();
    await this.saveToDisk();
    return { deleted: true };
  }

  public async deleteBranch(id: string): Promise<{ deleted: BranchNetworkRecord | null; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    const target = this.branches.find((b) => b.id === id) || null;
    if (!target) {
      return { deleted: null, snapshot: this.getSnapshotInternal() };
    }

    this.branches = this.branches.filter((b) => b.id !== id);
    this.bumpRevision();
    await this.saveToDisk();
    return { deleted: target, snapshot: this.getSnapshotInternal() };
  }

  public async importBranches(
    imported: BranchNetworkRecord[],
    replace: boolean
  ): Promise<{ count: number; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    if (replace) {
      this.branches = imported.map((b) => ({
        ...b,
        branch_code: b.branch_code.trim().toUpperCase(),
        custom_fields: { ...(b.custom_fields || {}) },
      }));
      this.bumpRevision();
      await this.saveToDisk();
      return { count: this.branches.length, snapshot: this.getSnapshotInternal() };
    }

    const existingCodes = new Set(this.branches.map((b) => b.branch_code.toUpperCase()));
    const additions = imported
      .filter((imp) => !existingCodes.has(imp.branch_code.trim().toUpperCase()))
      .map((b) => ({
        ...b,
        branch_code: b.branch_code.trim().toUpperCase(),
        custom_fields: { ...(b.custom_fields || {}) },
      }));

    this.branches = [...this.branches, ...additions];
    this.bumpRevision();
    await this.saveToDisk();
    return { count: additions.length, snapshot: this.getSnapshotInternal() };
  }

  public async addColumn(newCol: CustomColumnDefinition): Promise<{ column: CustomColumnDefinition; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    const actionsIdx = this.columns.findIndex((c) => c.id === 'actions');
    if (actionsIdx !== -1) {
      const next = [...this.columns];
      next.splice(actionsIdx, 0, { ...newCol });
      this.columns = next;
    } else {
      this.columns = [...this.columns, { ...newCol }];
    }

    if (newCol.defaultValue) {
      this.branches = this.branches.map((b) => ({
        ...b,
        custom_fields: {
          ...(b.custom_fields || {}),
          [newCol.id]: newCol.defaultValue || '',
        },
      }));
    }

    this.bumpRevision();
    await this.saveToDisk();
    return { column: newCol, snapshot: this.getSnapshotInternal() };
  }

  public async toggleColumnVisibility(colId: string): Promise<{ column: CustomColumnDefinition | null; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    const idx = this.columns.findIndex((c) => c.id === colId);
    if (idx === -1) {
      return { column: null, snapshot: this.getSnapshotInternal() };
    }
    const updated = { ...this.columns[idx], visible: !this.columns[idx].visible };
    this.columns[idx] = updated;
    this.bumpRevision();
    await this.saveToDisk();
    return { column: updated, snapshot: this.getSnapshotInternal() };
  }

  public async deleteCustomColumn(colId: string): Promise<{ deleted: boolean; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    const target = this.columns.find((c) => c.id === colId && c.isCustom);
    if (!target) {
      return { deleted: false, snapshot: this.getSnapshotInternal() };
    }

    this.columns = this.columns.filter((c) => c.id !== colId);
    this.branches = this.branches.map((b) => {
      if (!b.custom_fields) return b;
      const copy = { ...b.custom_fields };
      delete copy[colId];
      return { ...b, custom_fields: copy };
    });

    this.bumpRevision();
    await this.saveToDisk();
    return { deleted: true, snapshot: this.getSnapshotInternal() };
  }

  public async applyTelemetryUpdate(
    branchCodeRaw: string,
    telemetry: Partial<SpeedTelemetryRecord>
  ): Promise<{ branch: BranchNetworkRecord | null; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    const idx = this.findRecordIndexByMasterOrCode(null, branchCodeRaw);
    if (idx === -1) {
      return { branch: null, snapshot: this.getSnapshotInternal() };
    }

    const existing = this.branches[idx];
    const updated: BranchNetworkRecord = {
      ...existing,
      ping_ms: typeof telemetry.latency_ms === 'number' ? telemetry.latency_ms : existing.ping_ms,
      download_mbps: typeof telemetry.download_mbps === 'number' ? telemetry.download_mbps : existing.download_mbps,
      upload_mbps: typeof telemetry.upload_mbps === 'number' ? telemetry.upload_mbps : existing.upload_mbps,
      packet_loss: typeof telemetry.packet_loss === 'number' ? telemetry.packet_loss : existing.packet_loss,
      last_checked: telemetry.received_at || new Date().toISOString(),
    };

    this.branches[idx] = updated;
    this.bumpRevision();
    await this.saveToDisk();
    return { branch: updated, snapshot: this.getSnapshotInternal() };
  }

  public async batchPingAll(
    telemetryMap?: Map<string, SpeedTelemetryRecord>
  ): Promise<{ updated: number; telemetryMatched: number; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    let count = 0;
    let telemetryMatched = 0;
    const nowIso = new Date().toISOString();

    this.branches = this.branches.map((b) => {
      if (b.status === 'closed') return b;
      count += 1;
      const codeUpper = b.branch_code.trim().toUpperCase();
      const linkedUpper =
        typeof b.custom_fields?.linked_branch_code === 'string'
          ? b.custom_fields.linked_branch_code.trim().toUpperCase()
          : '';
      const telemetry =
        telemetryMap?.get(codeUpper) ||
        (linkedUpper ? telemetryMap?.get(linkedUpper) : undefined);

      if (telemetry) {
        telemetryMatched += 1;
        return {
          ...b,
          ping_ms: typeof telemetry.latency_ms === 'number' ? telemetry.latency_ms : b.ping_ms,
          download_mbps:
            typeof telemetry.download_mbps === 'number' ? telemetry.download_mbps : b.download_mbps,
          upload_mbps:
            typeof telemetry.upload_mbps === 'number' ? telemetry.upload_mbps : b.upload_mbps,
          packet_loss:
            typeof telemetry.packet_loss === 'number' ? telemetry.packet_loss : b.packet_loss,
          last_checked: telemetry.received_at || nowIso,
        };
      }

      return {
        ...b,
        last_checked: nowIso,
      };
    });

    this.bumpRevision();
    await this.saveToDisk();
    return { updated: count, telemetryMatched, snapshot: this.getSnapshotInternal() };
  }

  /**
   * One-time safe migration from legacy browser localStorage ONLY when server is at revision 0.
   */
  public async migrateLegacyState(payload: {
    branches?: BranchNetworkRecord[];
    columns?: CustomColumnDefinition[];
  }): Promise<{ migrated: boolean; snapshot: BranchNetworkSnapshot }> {
    await this.ensureInitialized();
    if (this.revision > 0) {
      return { migrated: false, snapshot: this.getSnapshotInternal() };
    }

    if (Array.isArray(payload.branches) && payload.branches.length > 0) {
      this.branches = payload.branches;
    }
    if (Array.isArray(payload.columns) && payload.columns.length > 0) {
      const existingIds = new Set(payload.columns.map((c) => c.id));
      const merged = [...payload.columns];
      DEFAULT_CUSTOM_COLUMNS.forEach((def) => {
        if (!existingIds.has(def.id)) merged.push({ ...def });
      });
      this.columns = merged;
    }

    this.bumpRevision();
    await this.saveToDisk();
    return { migrated: true, snapshot: this.getSnapshotInternal() };
  }
}

let singletonBranchNetworkStore: BranchNetworkStore | null = null;

export function getBranchNetworkStore(): BranchNetworkStore {
  if (!singletonBranchNetworkStore) {
    singletonBranchNetworkStore = new BranchNetworkStore();
  }
  return singletonBranchNetworkStore;
}
