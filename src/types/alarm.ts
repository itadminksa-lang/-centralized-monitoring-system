/**
 * Central Control Plane — Alarm & Incident Types
 * Phase 4 Part 3: Realtime Telemetry, Alarms & Operations Engine
 */

export type AlarmSeverity = 'critical' | 'warning' | 'info';

export interface AlarmIncident {
  id: string;
  printerId: string;
  printerName: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  city?: string | null;
  agentHostname?: string | null;
  previousStatus: string;
  currentStatus: string;
  severity: AlarmSeverity;
  detectedAt: string;
  acknowledged: boolean;
  acknowledgedAt?: string;
  recovered: boolean;
  recoveredAt?: string;
  message: string;
}

export interface AudioSettings {
  enabled: boolean;
  volume: number; // 0.0 to 1.0
  snoozedUntil: number | null; // epoch ms
}
