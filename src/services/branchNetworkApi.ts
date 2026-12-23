/**
 * Branch Network & SIM Fleet API Client
 *
 * Syncs KSA Branch Network records and dynamic custom columns
 * with the Central Control Plane /api/branch-network backend.
 */

import { BranchNetworkRecord, CustomColumnDefinition } from '../types/branchNetwork.js';
import { getAdminAuthHeaders } from './adminApi.js';

export interface BranchNetworkSnapshot {
  revision: number;
  updated_at: string;
  branches: BranchNetworkRecord[];
  columns: CustomColumnDefinition[];
}

function getHeaders(): Record<string, string> {
  return getAdminAuthHeaders();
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

export async function fetchBranchNetworkState(signal?: AbortSignal): Promise<BranchNetworkSnapshot> {
  const res = await fetch('/api/branch-network', {
    method: 'GET',
    headers: getHeaders(),
    signal,
  });
  return handleResponse<BranchNetworkSnapshot>(res, 'Failed to load branch network state');
}

export async function apiSaveBranchNetworkRecord(
  branch: BranchNetworkRecord
): Promise<{ branch: BranchNetworkRecord; isNew: boolean; snapshot: BranchNetworkSnapshot }> {
  const res = await fetch('/api/branch-network/branches', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(branch),
  });
  return handleResponse<{ branch: BranchNetworkRecord; isNew: boolean; snapshot: BranchNetworkSnapshot }>(
    res,
    'Failed to save branch network record'
  );
}

export async function apiPatchBranchNetworkRecord(
  branchId: string,
  updates: Partial<BranchNetworkRecord>
): Promise<{ branch: BranchNetworkRecord; snapshot: BranchNetworkSnapshot }> {
  const res = await fetch(`/api/branch-network/branches/${encodeURIComponent(branchId)}`, {
    method: 'PATCH',
    headers: getHeaders(),
    body: JSON.stringify(updates),
  });
  return handleResponse<{ branch: BranchNetworkRecord; snapshot: BranchNetworkSnapshot }>(
    res,
    'Failed to update branch network record'
  );
}

export async function apiImportBranchNetworkRecords(
  branches: BranchNetworkRecord[],
  replace: boolean
): Promise<{ count: number; snapshot: BranchNetworkSnapshot }> {
  const res = await fetch('/api/branch-network/branches/import', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ branches, replace }),
  });
  return handleResponse<{ count: number; snapshot: BranchNetworkSnapshot }>(
    res,
    'Failed to import branch records'
  );
}

export async function apiPingSingleBranchNetwork(
  branchId: string,
  probe?: { latency_ms?: number; download_mbps?: number; packet_loss?: number }
): Promise<{
  branch: BranchNetworkRecord;
  snapshot: BranchNetworkSnapshot;
  queued_agent_command_id: string | null;
  source: string;
}> {
  const res = await fetch(`/api/branch-network/branches/${encodeURIComponent(branchId)}/ping`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(probe || {}),
  });
  return handleResponse<{
    branch: BranchNetworkRecord;
    snapshot: BranchNetworkSnapshot;
    queued_agent_command_id: string | null;
    source: string;
  }>(res, 'Failed to record branch ping probe');
}

export async function apiPingAllBranchNetwork(): Promise<{
  updated: number;
  telemetryMatched?: number;
  queued_agent_probes?: number;
  snapshot: BranchNetworkSnapshot;
}> {
  const res = await fetch('/api/branch-network/ping-all', {
    method: 'POST',
    headers: getHeaders(),
  });
  return handleResponse<{
    updated: number;
    telemetryMatched?: number;
    queued_agent_probes?: number;
    snapshot: BranchNetworkSnapshot;
  }>(res, 'Failed to persist fleet ping sweep');
}

export async function apiAddBranchNetworkColumn(
  column: CustomColumnDefinition
): Promise<{ column: CustomColumnDefinition; snapshot: BranchNetworkSnapshot }> {
  const res = await fetch('/api/branch-network/columns', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(column),
  });
  return handleResponse<{ column: CustomColumnDefinition; snapshot: BranchNetworkSnapshot }>(
    res,
    'Failed to add custom column'
  );
}

export async function apiToggleBranchNetworkColumn(
  colId: string
): Promise<{ column: CustomColumnDefinition; snapshot: BranchNetworkSnapshot }> {
  const res = await fetch(`/api/branch-network/columns/${encodeURIComponent(colId)}/toggle`, {
    method: 'PATCH',
    headers: getHeaders(),
  });
  return handleResponse<{ column: CustomColumnDefinition; snapshot: BranchNetworkSnapshot }>(
    res,
    'Failed to toggle column visibility'
  );
}

export async function apiDeleteBranchNetworkColumn(
  colId: string
): Promise<{ deleted: boolean; snapshot: BranchNetworkSnapshot }> {
  const res = await fetch(`/api/branch-network/columns/${encodeURIComponent(colId)}`, {
    method: 'DELETE',
    headers: getHeaders(),
  });
  return handleResponse<{ deleted: boolean; snapshot: BranchNetworkSnapshot }>(
    res,
    'Failed to delete custom column'
  );
}

export async function apiMigrateBranchNetworkLocalState(payload: {
  branches?: BranchNetworkRecord[];
  columns?: CustomColumnDefinition[];
}): Promise<{ migrated: boolean; snapshot: BranchNetworkSnapshot }> {
  const res = await fetch('/api/branch-network/migrate-local', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  });
  return handleResponse<{ migrated: boolean; snapshot: BranchNetworkSnapshot }>(
    res,
    'Failed to migrate local branch network data'
  );
}
