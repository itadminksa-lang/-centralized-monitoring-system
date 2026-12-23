/**
 * Monitoring API Client
 * 
 * Safely communicates with Central Control Plane API /api/monitoring endpoints.
 * Operates without exposing server credentials, preserving RLS fail-closed posture.
 */

import { MonitoringOverviewData, PrinterMonitoringItem } from '../types/monitoring.js';

export async function fetchMonitoringOverview(signal?: AbortSignal): Promise<MonitoringOverviewData> {
  const response = await fetch('/api/monitoring/overview', {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
    },
    signal,
  });

  if (!response.ok) {
    let errorMsg = `Server error HTTP ${response.status}`;
    try {
      const body = await response.json();
      if (body?.error?.message) {
        errorMsg = body.error.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(errorMsg);
  }

  const json = await response.json();
  return json.data;
}

export async function fetchPrinterDetail(printerId: string, signal?: AbortSignal): Promise<PrinterMonitoringItem> {
  const response = await fetch(`/api/monitoring/printers/${encodeURIComponent(printerId)}`, {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
    },
    signal,
  });

  if (!response.ok) {
    let errorMsg = `Failed to fetch printer ${printerId}`;
    try {
      const body = await response.json();
      if (body?.error?.message) {
        errorMsg = body.error.message;
      }
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }

  const json = await response.json();
  return json.data;
}

export interface ClientSafeRealtimeConfig {
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
}

export async function fetchRealtimeConfig(signal?: AbortSignal): Promise<ClientSafeRealtimeConfig> {
  const response = await fetch('/api/monitoring/realtime-config', {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
    },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch realtime config: HTTP ${response.status}`);
  }

  const json = await response.json();
  return json.data;
}
