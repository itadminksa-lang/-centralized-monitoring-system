/**
 * Central Control Plane API — Persistent Branch IT Assets & Printer Cartridge Override Store
 *
 * File-backed + in-memory repository storing per-branch hardware counts/specs
 * (PCs, CPU/RAM, monitors, keyboards, mice, mouse pads, SPAN/Geidea, CCTV cameras,
 * large/small camera screens, printer wires, mobiles, telephones, electronic thermometers,
 * scanners, cash drawers, UPS, software, antivirus, branch email)
 * and manual printer cartridge model overrides.
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import {
  BranchAssetRecord,
  BranchAssetsSnapshot,
  BranchPcSpecProfile,
  EMPTY_BRANCH_ASSET_COUNTS,
} from '../../src/types/branchAssets.js';
import { supabaseOpsSync } from '../db/supabaseOpsSync.js';

export interface BranchAssetStoreOptions {
  persistToDisk?: boolean;
  dataFilePath?: string;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_DATA_FILE = path.join(DEFAULT_DATA_DIR, 'branch-assets-store.json');

function cleanCount(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(9999, Math.round(num));
}

function cleanStr(val: unknown, maxLen = 255): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizePcProfiles(raw: unknown): BranchPcSpecProfile[] {
  if (!Array.isArray(raw)) return [];
  const out: BranchPcSpecProfile[] = [];
  for (let i = 0; i < raw.length && out.length < 20; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<BranchPcSpecProfile>;
    const storageDetails = Array.isArray(rec.storage_details)
      ? rec.storage_details
          .map((d) => cleanStr(d, 160))
          .filter(Boolean)
          .slice(0, 8)
      : [];
    out.push({
      id: cleanStr(rec.id, 64) || `pc_${i + 1}`,
      label: cleanStr(rec.label, 40) || `PC-${i + 1}`,
      computer_name: cleanStr(rec.computer_name, 100),
      manufacturer: cleanStr(rec.manufacturer, 100),
      model: cleanStr(rec.model, 100),
      serial_number: cleanStr(rec.serial_number, 100),
      motherboard: cleanStr(rec.motherboard, 120),
      bios_version: cleanStr(rec.bios_version, 60),
      operating_system: cleanStr(rec.operating_system, 120),
      os_version: cleanStr(rec.os_version, 60),
      processor: cleanStr(rec.processor, 160),
      ram_summary: cleanStr(rec.ram_summary, 120),
      storage_summary: cleanStr(rec.storage_summary, 160),
      storage_details: storageDetails,
      raw_summary: cleanStr(rec.raw_summary, 220),
    });
  }
  return out;
}

export function sanitizeBranchAssetRecord(raw: Partial<BranchAssetRecord>): BranchAssetRecord | null {
  const branch_code = cleanStr(raw.branch_code, 64).toUpperCase();
  if (!branch_code) return null;

  return {
    branch_code,
    branch_name: cleanStr(raw.branch_name, 255) || branch_code,
    city: cleanStr(raw.city, 80) || '',
    pcs_count: cleanCount(raw.pcs_count),
    cpu_ram_spec: cleanStr(raw.cpu_ram_spec, 200),
    pc_profiles: sanitizePcProfiles(raw.pc_profiles),
    monitors_count: cleanCount(raw.monitors_count),
    keyboards_count: cleanCount(raw.keyboards_count),
    mice_count: cleanCount(raw.mice_count),
    mouse_pads_count: cleanCount(raw.mouse_pads_count),
    geidea_count: cleanCount(raw.geidea_count),
    cameras_count: cleanCount(raw.cameras_count),
    large_camera_screens_count: cleanCount(raw.large_camera_screens_count),
    small_camera_screens_count: cleanCount(raw.small_camera_screens_count),
    dvr_nvr_spec: cleanStr(raw.dvr_nvr_spec, 160),
    printer_wires_count: cleanCount(raw.printer_wires_count),
    mobiles_count: cleanCount(raw.mobiles_count),
    telephones_count: cleanCount(raw.telephones_count),
    thermometers_count: cleanCount(raw.thermometers_count),
    barcode_scanners_count: cleanCount(raw.barcode_scanners_count),
    cash_drawers_count: cleanCount(raw.cash_drawers_count),
    ups_count: cleanCount(raw.ups_count),
    computer_software: cleanStr(raw.computer_software, 200),
    antivirus_program: cleanStr(raw.antivirus_program, 160),
    branch_email: cleanStr(raw.branch_email, 160),
    notes: cleanStr(raw.notes, 500),
    updated_at: cleanStr(raw.updated_at, 64) || new Date().toISOString(),
    updated_by: cleanStr(raw.updated_by, 100) || 'IT Admin',
  };
}

export class BranchAssetStore {
  private assets = new Map<string, BranchAssetRecord>();
  private printerCartridgeOverrides: Record<string, string> = {};
  private revision = 0;
  private updatedAt = new Date().toISOString();
  private persistToDisk: boolean;
  private dataFilePath: string;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: BranchAssetStoreOptions = {}) {
    const isTest = process.env.NODE_ENV === 'test';
    this.persistToDisk = options.persistToDisk ?? !isTest;
    this.dataFilePath = options.dataFilePath
      ? path.resolve(options.dataFilePath)
      : DEFAULT_DATA_FILE;
  }

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (this.persistToDisk) {
        try {
          const raw = await fs.readFile(this.dataFilePath, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<BranchAssetsSnapshot>;
          if (Array.isArray(parsed.assets)) {
            for (const entry of parsed.assets) {
              const clean = sanitizeBranchAssetRecord(entry);
              if (clean) {
                this.assets.set(clean.branch_code, clean);
              }
            }
          }
          if (
            parsed.printerCartridgeOverrides &&
            typeof parsed.printerCartridgeOverrides === 'object' &&
            !Array.isArray(parsed.printerCartridgeOverrides)
          ) {
            const cleanOverrides: Record<string, string> = {};
            for (const [k, v] of Object.entries(parsed.printerCartridgeOverrides)) {
              if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
                cleanOverrides[k.trim().slice(0, 128)] = v.trim().slice(0, 160);
              }
            }
            this.printerCartridgeOverrides = cleanOverrides;
          }
          this.revision = typeof parsed.revision === 'number' ? parsed.revision : 0;
          this.updatedAt =
            typeof parsed.updated_at === 'string' ? parsed.updated_at : new Date().toISOString();
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[BranchAssetStore] Failed to load persisted state, starting empty:', err?.message);
          }
          await this.saveToDisk();
        }

        if (this.assets.size === 0) {
          const remoteAssets = await supabaseOpsSync.loadBranchAssets();
          if (remoteAssets && remoteAssets.length > 0) {
            for (const entry of remoteAssets) {
              const clean = sanitizeBranchAssetRecord(entry);
              if (clean) this.assets.set(clean.branch_code, clean);
            }
          }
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
        console.error('[BranchAssetStore] Failed writing state to disk:', err);
      });

    await this.writeQueue;
  }

  private bumpRevision(): void {
    this.revision += 1;
    this.updatedAt = new Date().toISOString();
  }

  private getSnapshotInternal(): BranchAssetsSnapshot {
    const assets = Array.from(this.assets.values()).sort((a, b) =>
      a.branch_code.localeCompare(b.branch_code, undefined, { numeric: true })
    );
    return {
      revision: this.revision,
      updated_at: this.updatedAt,
      assets,
      printerCartridgeOverrides: { ...this.printerCartridgeOverrides },
    };
  }

  public async getSnapshot(): Promise<BranchAssetsSnapshot> {
    await this.ensureInitialized();
    return this.getSnapshotInternal();
  }

  public async upsertBranchAsset(
    branchCodeRaw: string,
    updates: Partial<BranchAssetRecord>
  ): Promise<{ asset: BranchAssetRecord; snapshot: BranchAssetsSnapshot }> {
    await this.ensureInitialized();
    const branch_code = branchCodeRaw.trim().toUpperCase();
    const existing = this.assets.get(branch_code) || {
      branch_code,
      branch_name: cleanStr(updates.branch_name, 255) || branch_code,
      city: cleanStr(updates.city, 80) || '',
      ...EMPTY_BRANCH_ASSET_COUNTS,
      updated_at: new Date().toISOString(),
      updated_by: 'IT Admin',
    };

    const merged: BranchAssetRecord = {
      ...existing,
      branch_code,
      branch_name:
        updates.branch_name !== undefined
          ? cleanStr(updates.branch_name, 255) || existing.branch_name
          : existing.branch_name,
      city: updates.city !== undefined ? cleanStr(updates.city, 80) : existing.city,
      pcs_count: updates.pcs_count !== undefined ? cleanCount(updates.pcs_count) : existing.pcs_count,
      cpu_ram_spec:
        updates.cpu_ram_spec !== undefined ? cleanStr(updates.cpu_ram_spec, 200) : existing.cpu_ram_spec,
      pc_profiles:
        updates.pc_profiles !== undefined
          ? sanitizePcProfiles(updates.pc_profiles)
          : existing.pc_profiles ?? [],
      monitors_count:
        updates.monitors_count !== undefined ? cleanCount(updates.monitors_count) : existing.monitors_count,
      keyboards_count:
        updates.keyboards_count !== undefined ? cleanCount(updates.keyboards_count) : existing.keyboards_count,
      mice_count: updates.mice_count !== undefined ? cleanCount(updates.mice_count) : existing.mice_count,
      mouse_pads_count:
        updates.mouse_pads_count !== undefined ? cleanCount(updates.mouse_pads_count) : existing.mouse_pads_count,
      geidea_count:
        updates.geidea_count !== undefined ? cleanCount(updates.geidea_count) : existing.geidea_count,
      cameras_count:
        updates.cameras_count !== undefined ? cleanCount(updates.cameras_count) : existing.cameras_count,
      large_camera_screens_count:
        updates.large_camera_screens_count !== undefined
          ? cleanCount(updates.large_camera_screens_count)
          : existing.large_camera_screens_count,
      small_camera_screens_count:
        updates.small_camera_screens_count !== undefined
          ? cleanCount(updates.small_camera_screens_count)
          : existing.small_camera_screens_count,
      dvr_nvr_spec:
        updates.dvr_nvr_spec !== undefined ? cleanStr(updates.dvr_nvr_spec, 160) : existing.dvr_nvr_spec,
      printer_wires_count:
        updates.printer_wires_count !== undefined
          ? cleanCount(updates.printer_wires_count)
          : existing.printer_wires_count,
      mobiles_count:
        updates.mobiles_count !== undefined ? cleanCount(updates.mobiles_count) : existing.mobiles_count,
      telephones_count:
        updates.telephones_count !== undefined ? cleanCount(updates.telephones_count) : existing.telephones_count,
      thermometers_count:
        updates.thermometers_count !== undefined
          ? cleanCount(updates.thermometers_count)
          : existing.thermometers_count,
      barcode_scanners_count:
        updates.barcode_scanners_count !== undefined
          ? cleanCount(updates.barcode_scanners_count)
          : existing.barcode_scanners_count,
      cash_drawers_count:
        updates.cash_drawers_count !== undefined
          ? cleanCount(updates.cash_drawers_count)
          : existing.cash_drawers_count,
      ups_count: updates.ups_count !== undefined ? cleanCount(updates.ups_count) : existing.ups_count,
      computer_software:
        updates.computer_software !== undefined
          ? cleanStr(updates.computer_software, 200)
          : existing.computer_software,
      antivirus_program:
        updates.antivirus_program !== undefined
          ? cleanStr(updates.antivirus_program, 160)
          : existing.antivirus_program,
      branch_email:
        updates.branch_email !== undefined
          ? cleanStr(updates.branch_email, 160)
          : existing.branch_email,
      notes: updates.notes !== undefined ? cleanStr(updates.notes, 500) : existing.notes,
      updated_by:
        updates.updated_by !== undefined
          ? cleanStr(updates.updated_by, 100) || existing.updated_by
          : existing.updated_by,
      updated_at: new Date().toISOString(),
    };

    this.assets.set(branch_code, merged);
    this.bumpRevision();
    await this.saveToDisk();
    if (this.persistToDisk) {
      void supabaseOpsSync.upsertBranchAsset(merged);
    }
    return { asset: merged, snapshot: this.getSnapshotInternal() };
  }

  public async importBranchAssets(
    records: Partial<BranchAssetRecord>[],
    replace = false
  ): Promise<{ imported: number; snapshot: BranchAssetsSnapshot }> {
    await this.ensureInitialized();
    if (replace) {
      this.assets.clear();
    }
    let imported = 0;
    const now = new Date().toISOString();

    for (const raw of records) {
      const sanitized = sanitizeBranchAssetRecord({ ...raw, updated_at: now });
      if (!sanitized) continue;
      const existing = this.assets.get(sanitized.branch_code);
      this.assets.set(
        sanitized.branch_code,
        existing
          ? {
              ...existing,
              ...sanitized,
              branch_name: sanitized.branch_name || existing.branch_name,
              city: sanitized.city || existing.city,
              updated_at: now,
            }
          : sanitized
      );
      imported += 1;
    }

    this.bumpRevision();
    await this.saveToDisk();
    return { imported, snapshot: this.getSnapshotInternal() };
  }

  public async ensureBranchAsset(
    branchCodeRaw: string,
    branchName: string,
    city?: string | null
  ): Promise<{ asset: BranchAssetRecord; created: boolean }> {
    await this.ensureInitialized();
    const branch_code = branchCodeRaw.trim().toUpperCase();
    const cleanName = cleanStr(branchName, 255) || branch_code;
    const cleanCity = cleanStr(city ?? '', 80);
    const existing = this.assets.get(branch_code);

    if (existing) {
      let changed = false;
      const updated = { ...existing };
      if (cleanName && existing.branch_name !== cleanName) {
        updated.branch_name = cleanName;
        changed = true;
      }
      if (cleanCity && existing.city !== cleanCity) {
        updated.city = cleanCity;
        changed = true;
      }
      if (changed) {
        updated.updated_at = new Date().toISOString();
        this.assets.set(branch_code, updated);
        this.bumpRevision();
        await this.saveToDisk();
      }
      return { asset: updated, created: false };
    }

    const created: BranchAssetRecord = {
      branch_code,
      branch_name: cleanName,
      city: cleanCity,
      ...EMPTY_BRANCH_ASSET_COUNTS,
      updated_at: new Date().toISOString(),
      updated_by: 'Master Branch Sync',
    };
    this.assets.set(branch_code, created);
    this.bumpRevision();
    await this.saveToDisk();
    return { asset: created, created: true };
  }

  public async syncBranchAssetMetadata(params: {
    previousBranchCode?: string | null;
    branch_code: string;
    branch_name: string;
    city?: string | null;
  }): Promise<{ asset: BranchAssetRecord; created: boolean }> {
    await this.ensureInitialized();
    const prevCode = (params.previousBranchCode || '').trim().toUpperCase();
    const nextCode = params.branch_code.trim().toUpperCase();
    const cleanName = cleanStr(params.branch_name, 255) || nextCode;
    const cleanCity = cleanStr(params.city ?? '', 80);

    if (prevCode && prevCode !== nextCode && this.assets.has(prevCode) && !this.assets.has(nextCode)) {
      const existing = this.assets.get(prevCode)!;
      const migrated: BranchAssetRecord = {
        ...existing,
        branch_code: nextCode,
        branch_name: cleanName,
        city: cleanCity || existing.city,
        updated_at: new Date().toISOString(),
      };
      this.assets.delete(prevCode);
      this.assets.set(nextCode, migrated);
      this.bumpRevision();
      await this.saveToDisk();
      return { asset: migrated, created: false };
    }

    return this.ensureBranchAsset(nextCode, cleanName, cleanCity);
  }

  public async deleteBranchAsset(branchCodeRaw: string): Promise<{ deleted: boolean }> {
    await this.ensureInitialized();
    const branch_code = branchCodeRaw.trim().toUpperCase();
    if (!branch_code || !this.assets.has(branch_code)) {
      return { deleted: false };
    }
    this.assets.delete(branch_code);
    this.bumpRevision();
    await this.saveToDisk();
    return { deleted: true };
  }

  public async setPrinterCartridgeOverride(
    printerId: string,
    supplyModel: string | null
  ): Promise<{ printerId: string; supplyModel: string | null; snapshot: BranchAssetsSnapshot }> {
    await this.ensureInitialized();
    const id = cleanStr(printerId, 128);
    const cleaned = supplyModel ? cleanStr(supplyModel, 160) : '';

    if (cleaned) {
      this.printerCartridgeOverrides[id] = cleaned;
    } else {
      delete this.printerCartridgeOverrides[id];
    }

    this.bumpRevision();
    await this.saveToDisk();
    return {
      printerId: id,
      supplyModel: cleaned || null,
      snapshot: this.getSnapshotInternal(),
    };
  }

  public async upsertAutoDiscoveredPcSpec(params: {
    branch_code: string;
    branch_name?: string;
    city?: string | null;
    spec: Partial<BranchPcSpecProfile>;
  }): Promise<{ asset: BranchAssetRecord; profile: BranchPcSpecProfile }> {
    await this.ensureInitialized();
    const branch_code = cleanStr(params.branch_code, 64).toUpperCase();
    if (!branch_code) {
      throw new Error('branch_code is required for auto-discovered PC specs.');
    }

    const ensured = await this.ensureBranchAsset(
      branch_code,
      cleanStr(params.branch_name, 255) || branch_code,
      params.city
    );
    const existing = ensured.asset;
    const rawSpec = params.spec || {};
    const computerName = cleanStr(rawSpec.computer_name, 100);
    const serialNumber = cleanStr(rawSpec.serial_number, 100);
    const normalizedSerial = serialNumber.toLowerCase();
    const isRealSerial =
      Boolean(serialNumber) &&
      !['default string', 'to be filled by o.e.m.', 'system serial number', 'none', '0', 'n/a'].includes(
        normalizedSerial
      );

    const existingProfiles = Array.isArray(existing.pc_profiles) ? [...existing.pc_profiles] : [];
    let matchIndex = -1;
    if (isRealSerial) {
      matchIndex = existingProfiles.findIndex(
        (p) => p.serial_number && p.serial_number.trim().toLowerCase() === normalizedSerial
      );
    }
    if (matchIndex === -1 && computerName) {
      matchIndex = existingProfiles.findIndex(
        (p) => p.computer_name && p.computer_name.trim().toLowerCase() === computerName.toLowerCase()
      );
    }

    const existingProfile = matchIndex >= 0 ? existingProfiles[matchIndex] : undefined;
    const storageDetails = Array.isArray(rawSpec.storage_details)
      ? rawSpec.storage_details.map((d) => cleanStr(d, 160)).filter(Boolean).slice(0, 8)
      : existingProfile?.storage_details || [];

    const manufacturer = cleanStr(rawSpec.manufacturer, 100) || existingProfile?.manufacturer || '';
    const model = cleanStr(rawSpec.model, 100) || existingProfile?.model || '';
    const processor = cleanStr(rawSpec.processor, 160) || existingProfile?.processor || '';
    const ramSummary = cleanStr(rawSpec.ram_summary, 120) || existingProfile?.ram_summary || '';
    const storageSummary = cleanStr(rawSpec.storage_summary, 160) || existingProfile?.storage_summary || '';
    const operatingSystem =
      cleanStr(rawSpec.operating_system, 120) || existingProfile?.operating_system || '';

    const makeModel = [
      manufacturer.replace(/\s*(Inc\.|Corp\.|Corporation|Ltd\.?)$/i, '').trim(),
      model,
    ]
      .filter((part, idx, arr) => {
        if (!part) return false;
        if (idx === 1 && arr[0] && part.toLowerCase().startsWith(arr[0].toLowerCase())) return false;
        return true;
      })
      .join(' ')
      .trim();

    const snPart = isRealSerial ? `${makeModel ? ' ' : ''}(S/N: ${serialNumber})` : '';
    const devicePart = `${makeModel}${snPart}`.trim() || computerName;
    const cpuCompact = processor
      .replace(/\(\d+\s*cores?\s*\/\s*\d+\s*threads?\)/i, '')
      .replace(/\bIntel\s+Core\b/i, 'Core')
      .replace(/\s+/g, ' ')
      .trim();
    const computedRawSummary =
      cleanStr(rawSpec.raw_summary, 220) ||
      [devicePart, cpuCompact, ramSummary, storageSummary].filter(Boolean).join(' | ').slice(0, 200);

    const nextProfile: BranchPcSpecProfile = {
      id: existingProfile?.id || `pc_agent_${(computerName || 'node').toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`,
      label: existingProfile?.label || cleanStr(rawSpec.label, 40) || `PC-${existingProfiles.length + 1}`,
      computer_name: computerName || existingProfile?.computer_name || '',
      manufacturer,
      model,
      serial_number: serialNumber || existingProfile?.serial_number || '',
      motherboard: cleanStr(rawSpec.motherboard, 120) || existingProfile?.motherboard || '',
      bios_version: cleanStr(rawSpec.bios_version, 60) || existingProfile?.bios_version || '',
      operating_system: operatingSystem,
      os_version: cleanStr(rawSpec.os_version, 60) || existingProfile?.os_version || '',
      processor,
      ram_summary: ramSummary,
      storage_summary: storageSummary,
      storage_details: storageDetails,
      raw_summary: computedRawSummary,
    };

    if (matchIndex >= 0) {
      existingProfiles[matchIndex] = nextProfile;
    } else if (existingProfiles.length < 20) {
      existingProfiles.push(nextProfile);
    }

    const combinedCpuRamSpec =
      existingProfiles.length === 1
        ? (existingProfiles[0].raw_summary || '').slice(0, 200)
        : existingProfiles
            .map((p, idx) => {
              const tag = p.label || `PC-${idx + 1}`;
              const shortModel = p.model || p.computer_name || 'PC';
              const shortRam = p.ram_summary.split('•')[0]?.trim() || '';
              return `${tag}: ${[shortModel, shortRam].filter(Boolean).join(' ')}`;
            })
            .join(' | ')
            .slice(0, 200);

    let nextSoftware = existing.computer_software || '';
    if (operatingSystem && !nextSoftware.toLowerCase().includes(operatingSystem.toLowerCase())) {
      nextSoftware = nextSoftware
        ? `${operatingSystem} + ${nextSoftware}`.slice(0, 200)
        : operatingSystem.slice(0, 200);
    }

    const upserted = await this.upsertBranchAsset(branch_code, {
      pcs_count: Math.max(existing.pcs_count || 0, existingProfiles.length),
      pc_profiles: existingProfiles,
      cpu_ram_spec: combinedCpuRamSpec || existing.cpu_ram_spec,
      computer_software: nextSoftware,
      updated_by: `Live Agent (${computerName || branch_code})`,
    });

    return { asset: upserted.asset, profile: nextProfile };
  }
}

let singletonBranchAssetStore: BranchAssetStore | null = null;

export function getBranchAssetStore(): BranchAssetStore {
  if (!singletonBranchAssetStore) {
    singletonBranchAssetStore = new BranchAssetStore();
  }
  return singletonBranchAssetStore;
}
