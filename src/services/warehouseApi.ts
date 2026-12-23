/**
 * Warehouse & Branch Dispatch API Client
 *
 * Syncs IT Warehouse stock, dispatch vouchers, returns, and custom categories
 * with the Central Control Plane /api/warehouse backend.
 */

import { WarehouseItem, DispatchVoucher, EquipmentCondition } from '../types/warehouse.js';
import { getSessionAdminToken } from './adminApi.js';

export interface WarehouseStateSnapshot {
  revision: number;
  updated_at: string;
  items: WarehouseItem[];
  dispatches: DispatchVoucher[];
  customCategories: string[];
  lastItemSeq?: number;
  lastDispatchSeq?: number;
}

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

export async function fetchWarehouseState(signal?: AbortSignal): Promise<WarehouseStateSnapshot> {
  const res = await fetch('/api/warehouse', {
    method: 'GET',
    headers: getHeaders(),
    signal,
  });
  return handleResponse<WarehouseStateSnapshot>(res, 'Failed to load warehouse state');
}

export async function apiAddWarehouseItem(
  payload: Omit<WarehouseItem, 'id' | 'item_code' | 'added_date' | 'status'>
): Promise<{ item: WarehouseItem; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch('/api/warehouse/items', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<{ item: WarehouseItem; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to add equipment to server stock'
  );
}

export async function apiUpdateWarehouseItem(
  itemId: string,
  updates: Partial<Pick<WarehouseItem, 'name' | 'brand' | 'category' | 'model' | 'serial_number' | 'condition' | 'location_bin' | 'notes'>>
): Promise<{ item: WarehouseItem; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch(`/api/warehouse/items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    headers: getHeaders(),
    body: JSON.stringify(updates),
  });
  return handleResponse<{ item: WarehouseItem; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to update warehouse item'
  );
}

export async function apiToggleWarehouseCondition(
  itemId: string
): Promise<{ item: WarehouseItem; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch(`/api/warehouse/items/${encodeURIComponent(itemId)}/toggle-condition`, {
    method: 'PATCH',
    headers: getHeaders(),
  });
  return handleResponse<{ item: WarehouseItem; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to update equipment condition'
  );
}

export async function apiReturnWarehouseItem(
  itemId: string,
  payload: {
    condition: EquipmentCondition;
    location_bin: string;
    returned_by?: string;
    notes?: string;
  }
): Promise<{ item: WarehouseItem; voucher: DispatchVoucher | null; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch(`/api/warehouse/items/${encodeURIComponent(itemId)}/return`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<{ item: WarehouseItem; voucher: DispatchVoucher | null; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to check equipment back into warehouse'
  );
}

export async function apiDeleteWarehouseItem(
  itemId: string
): Promise<{ deleted: WarehouseItem; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch(`/api/warehouse/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    headers: getHeaders(),
  });
  return handleResponse<{ deleted: WarehouseItem; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to delete warehouse item'
  );
}

export async function apiCreateDispatch(
  payload: Omit<DispatchVoucher, 'id' | 'voucher_number'>
): Promise<{ voucher: DispatchVoucher; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch('/api/warehouse/dispatches', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<{ voucher: DispatchVoucher; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to create dispatch voucher'
  );
}

export async function apiMarkDispatchDelivered(
  voucherId: string,
  receivedBy?: string,
  receivedAt?: string
): Promise<{ voucher: DispatchVoucher; snapshot: WarehouseStateSnapshot }> {
  const body: Record<string, string> = {};
  if (receivedBy && receivedBy.trim()) body.received_by = receivedBy.trim();
  if (receivedAt && receivedAt.trim()) body.received_at = receivedAt.trim();

  const res = await fetch(`/api/warehouse/dispatches/${encodeURIComponent(voucherId)}/deliver`, {
    method: 'PATCH',
    headers: getHeaders(),
    body: JSON.stringify(body),
  });
  return handleResponse<{ voucher: DispatchVoucher; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to mark dispatch as delivered'
  );
}

export async function apiDeleteDispatch(
  voucherId: string
): Promise<{ deleted: DispatchVoucher; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch(`/api/warehouse/dispatches/${encodeURIComponent(voucherId)}`, {
    method: 'DELETE',
    headers: getHeaders(),
  });
  return handleResponse<{ deleted: DispatchVoucher; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to delete dispatch voucher'
  );
}

export async function apiAddCustomCategory(
  name: string
): Promise<{ added: boolean; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch('/api/warehouse/categories', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ name }),
  });
  return handleResponse<{ added: boolean; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to save custom category'
  );
}

export async function apiRenameCustomCategory(
  oldName: string,
  newName: string
): Promise<{ renamed: boolean; oldName: string; newName: string; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch(`/api/warehouse/categories/${encodeURIComponent(oldName)}`, {
    method: 'PATCH',
    headers: getHeaders(),
    body: JSON.stringify({ name: newName }),
  });
  return handleResponse<{ renamed: boolean; oldName: string; newName: string; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to rename custom category'
  );
}

export async function apiDeleteCustomCategory(
  name: string
): Promise<{ deleted: boolean; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch(`/api/warehouse/categories/${encodeURIComponent(name)}`, {
    method: 'DELETE',
    headers: getHeaders(),
  });
  return handleResponse<{ deleted: boolean; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to delete custom category'
  );
}

export async function apiMigrateWarehouseLocalState(payload: {
  items?: WarehouseItem[];
  dispatches?: DispatchVoucher[];
  customCategories?: string[];
}): Promise<{ migrated: boolean; snapshot: WarehouseStateSnapshot }> {
  const res = await fetch('/api/warehouse/migrate-local', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<{ migrated: boolean; snapshot: WarehouseStateSnapshot }>(
    res,
    'Failed to migrate local warehouse data'
  );
}
