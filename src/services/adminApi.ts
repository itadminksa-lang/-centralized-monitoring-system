/**
 * Customer & Branch Management Admin API Client
 *
 * Securely communicates with Central Control Plane /api/admin endpoints.
 * Keeps custom admin Bearer tokens strictly in JS memory (never localStorage/sessionStorage).
 */

import {
  AdminCustomer,
  AdminBranch,
  CreateCustomerPayload,
  UpdateCustomerPayload,
  CreateBranchPayload,
  UpdateBranchPayload,
  AdminAuthStatus,
} from '../types/admin.js';

export interface OperatorAuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  actor_role: string;
  action: string;
  target_type: 'customer' | 'branch' | 'printer' | 'warehouse' | 'network' | 'system';
  target_id: string;
  summary: string;
}

// Held strictly in JS module memory — never persisted to localStorage or sessionStorage
let sessionAdminToken: string | null = null;
let operatorName = 'Operations Console';
let operatorRole: 'admin' | 'noc' | 'warehouse' = 'admin';

export function setSessionAdminToken(token: string | null): void {
  const trimmed = token ? token.trim() : '';
  sessionAdminToken = trimmed.length > 0 ? trimmed : null;
}

export function getSessionAdminToken(): string | null {
  return sessionAdminToken;
}

export function setOperatorIdentity(identity: {
  name?: string;
  role?: 'admin' | 'noc' | 'warehouse';
}): void {
  if (typeof identity.name === 'string') {
    const clean = identity.name.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80);
    operatorName = clean || 'Operations Console';
  }
  if (identity.role && ['admin', 'noc', 'warehouse'].includes(identity.role)) {
    operatorRole = identity.role;
  }
}

export function getOperatorIdentity(): { name: string; role: 'admin' | 'noc' | 'warehouse' } {
  return { name: operatorName, role: operatorRole };
}

export function getAdminAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'X-Operator-Name': operatorName,
    'X-Operator-Role': operatorRole,
  };
  const token = getSessionAdminToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

function getAuthHeaders(): Record<string, string> {
  return getAdminAuthHeaders();
}

async function handleResponse<T>(res: Response, fallbackError: string): Promise<T> {
  if (!res.ok) {
    let errorMsg = fallbackError;
    let errorCode: string | undefined;
    try {
      const body = await res.json();
      if (body?.error?.message) {
        errorMsg = body.error.message;
      }
      if (body?.error?.code) {
        errorCode = body.error.code;
      }
    } catch {
      // ignore parse errors
    }
    const err = new Error(errorMsg) as Error & { code?: string; status?: number };
    err.code = errorCode;
    err.status = res.status;
    throw err;
  }
  const json = await res.json();
  return json.data;
}

export async function checkAdminAuthStatus(): Promise<AdminAuthStatus> {
  const res = await fetch('/api/admin/auth/status', {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
  });
  if (!res.ok) {
    return { requires_auth: false };
  }
  const json = await res.json();
  return { requires_auth: Boolean(json.requires_auth) };
}

export async function fetchAuditLogs(limit = 50, targetType?: string): Promise<OperatorAuditLogEntry[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (targetType && targetType !== 'all') {
    params.set('target_type', targetType);
  }
  const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  return handleResponse<OperatorAuditLogEntry[]>(res, 'Failed to fetch operations audit log');
}

export async function fetchCustomers(search?: string): Promise<AdminCustomer[]> {
  const url = search && search.trim()
    ? `/api/admin/customers?search=${encodeURIComponent(search.trim())}`
    : '/api/admin/customers';

  const res = await fetch(url, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  return handleResponse<AdminCustomer[]>(res, 'Failed to fetch customers');
}

export async function fetchCustomer(id: string): Promise<AdminCustomer & { branches: AdminBranch[] }> {
  const res = await fetch(`/api/admin/customers/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  return handleResponse<AdminCustomer & { branches: AdminBranch[] }>(res, `Failed to fetch customer '${id}'`);
}

export async function createCustomer(payload: CreateCustomerPayload): Promise<AdminCustomer> {
  const res = await fetch('/api/admin/customers', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<AdminCustomer>(res, 'Failed to create customer');
}

export async function updateCustomer(id: string, payload: UpdateCustomerPayload): Promise<AdminCustomer> {
  const res = await fetch(`/api/admin/customers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<AdminCustomer>(res, 'Failed to update customer');
}

export async function fetchBranchesForCustomer(customerId: string): Promise<AdminBranch[]> {
  const res = await fetch(`/api/admin/customers/${encodeURIComponent(customerId)}/branches`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  return handleResponse<AdminBranch[]>(res, 'Failed to fetch customer branches');
}

export async function createBranch(customerId: string, payload: CreateBranchPayload): Promise<AdminBranch> {
  const res = await fetch(`/api/admin/customers/${encodeURIComponent(customerId)}/branches`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<AdminBranch>(res, 'Failed to create branch');
}

export async function updateBranch(branchId: string, payload: UpdateBranchPayload): Promise<AdminBranch> {
  const res = await fetch(`/api/admin/branches/${encodeURIComponent(branchId)}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<AdminBranch>(res, 'Failed to update branch');
}

export async function deleteBranch(
  branchId: string,
  confirmName?: string
): Promise<{ deleted: boolean; branch_id: string }> {
  const query = confirmName ? `?confirm_name=${encodeURIComponent(confirmName)}` : '';
  const res = await fetch(`/api/admin/branches/${encodeURIComponent(branchId)}${query}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  return handleResponse<{ deleted: boolean; branch_id: string }>(res, 'Failed to delete branch');
}

export async function syncAllBranches(): Promise<{
  totalBranches: number;
  networkCreated: number;
  assetsCreated: number;
}> {
  const res = await fetch('/api/admin/sync-branches', {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  return handleResponse<{ totalBranches: number; networkCreated: number; assetsCreated: number }>(
    res,
    'Failed to sync branches across modules'
  );
}
