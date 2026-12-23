/**
 * Branch IT Assets & Printer Cartridge Override API Client
 *
 * Syncs branch hardware register (PCs, CPU/RAM, monitors, keyboards, mice,
 * Geidea terminals, CCTV cameras, mobiles, cash drawers, UPS) and manual printer
 * cartridge model overrides with /api/branch-assets, with localStorage cache fallback.
 */

import { BranchAssetRecord, BranchAssetsSnapshot } from '../types/branchAssets.js';
import { getSessionAdminToken } from './adminApi.js';
import {
  replacePrinterCartridgeOverridesLocal,
  savePrinterCartridgeOverrideLocal,
} from '../utils/printerCartridgeLookup.js';

export const BRANCH_ASSETS_STORAGE_KEY = 'cpm_branch_assets_v1';

function getHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const token = getSessionAdminToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function handleResponse<T>(res: Response, fallbackError: string): Promise<T> {
  if (!res.ok) {
    let errorMsg = fallbackError;
    try {
      const body = await res.json();
      if (body?.error?.message) {
        errorMsg = body.error.message;
      }
    } catch {
      // ignore json parse errors
    }
    throw new Error(errorMsg);
  }
  const json = await res.json();
  return json.data;
}

export function loadBranchAssetsLocal(): BranchAssetRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(BRANCH_ASSETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBranchAssetsLocal(assets: BranchAssetRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BRANCH_ASSETS_STORAGE_KEY, JSON.stringify(assets));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchBranchAssetsState(signal?: AbortSignal): Promise<BranchAssetsSnapshot> {
  const res = await fetch('/api/branch-assets', {
    method: 'GET',
    headers: getHeaders(),
    signal,
  });
  const snapshot = await handleResponse<BranchAssetsSnapshot>(res, 'Failed to load branch IT assets');
  saveBranchAssetsLocal(snapshot.assets);
  replacePrinterCartridgeOverridesLocal(snapshot.printerCartridgeOverrides);
  return snapshot;
}

export async function apiUpsertBranchAsset(
  branchCode: string,
  updates: Partial<BranchAssetRecord>
): Promise<{ asset: BranchAssetRecord; snapshot: BranchAssetsSnapshot }> {
  const res = await fetch(`/api/branch-assets/branches/${encodeURIComponent(branchCode)}`, {
    method: 'PUT',
    headers: getHeaders(),
    body: JSON.stringify(updates),
  });
  const result = await handleResponse<{ asset: BranchAssetRecord; snapshot: BranchAssetsSnapshot }>(
    res,
    'Failed to save branch IT asset inventory'
  );
  saveBranchAssetsLocal(result.snapshot.assets);
  return result;
}

export async function apiImportBranchAssets(
  assets: Partial<BranchAssetRecord>[],
  replace = false
): Promise<{ imported: number; snapshot: BranchAssetsSnapshot }> {
  const res = await fetch('/api/branch-assets/import', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ assets, replace }),
  });
  const result = await handleResponse<{ imported: number; snapshot: BranchAssetsSnapshot }>(
    res,
    'Failed to import branch IT assets'
  );
  saveBranchAssetsLocal(result.snapshot.assets);
  return result;
}

export async function apiSavePrinterCartridgeOverride(
  printerId: string,
  supplyModel: string | null
): Promise<{ printerId: string; supplyModel: string | null; snapshot?: BranchAssetsSnapshot }> {
  // Always update local cache immediately for instant UI + exports
  savePrinterCartridgeOverrideLocal(printerId, supplyModel);

  try {
    const res = await fetch(`/api/branch-assets/printer-cartridges/${encodeURIComponent(printerId)}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ supplyModel }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error?.message || 'Saved locally (admin unlock needed for server sync)');
    }
    const json = await res.json();
    if (json?.data?.snapshot?.printerCartridgeOverrides) {
      replacePrinterCartridgeOverridesLocal(json.data.snapshot.printerCartridgeOverrides);
    }
    return json.data;
  } catch (err: any) {
    // Re-throw so UI can show clear status while local override still works
    throw err;
  }
}
