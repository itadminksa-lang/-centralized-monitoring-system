/**
 * TypeScript definitions for Phase 1 Core Database Schema
 * Matching tables: customers, branches, monitoring_agents, printers, printer_status
 */

export type CustomerStatus = 'active' | 'inactive' | 'suspended';
export type AgentStatus = 'online' | 'offline';
export type AgentRegistrationState = 'unregistered' | 'registration_pending' | 'registered' | 'registration_failed';
export type PrinterConnectivityStatus = 'connected' | 'disconnected';

export interface Customer {
  id: string; // UUID
  name: string;
  code: string;
  status: CustomerStatus;
  created_at: string;
  updated_at: string;
}

export interface Branch {
  id: string; // UUID
  customer_id: string; // UUID
  branch_code: string;
  name: string;
  city: string | null;
  country: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MonitoringAgent {
  id: string; // UUID
  branch_id: string; // UUID
  agent_uuid: string; // UUID
  agent_hostname: string;
  agent_version: string;
  last_heartbeat: string | null;
  status: AgentStatus;
  auth_token_hash?: string | null;
  registration_status: AgentRegistrationState;
  registered_at?: string | null;
  platform?: string | null;
  operating_system?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Printer {
  id: string; // UUID
  branch_id: string; // UUID
  monitoring_agent_id: string | null; // UUID
  printer_name: string;
  printer_type: string; // Extensible: 'BIXOLON' | 'ZEBRA' | 'HP' | etc.
  manufacturer: string | null;
  model: string | null;
  device_identifier: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PrinterStatus {
  printer_id: string; // UUID, 1:1 primary key
  status: PrinterConnectivityStatus;
  updated_at: string;
}
