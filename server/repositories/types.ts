/**
 * Central Control Plane API — Repository Types & Interfaces
 */

export interface CustomerRecord {
  id: string;
  name: string;
  code: string;
  status: 'active' | 'inactive' | 'suspended';
  created_at: string;
  updated_at: string;
}

export interface BranchRecord {
  id: string;
  customer_id: string;
  branch_code: string;
  name: string;
  city?: string | null;
  country?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MonitoringAgentRecord {
  id: string;
  branch_id: string;
  agent_uuid: string;
  agent_hostname: string;
  agent_version: string;
  last_heartbeat?: string | null;
  status: 'online' | 'offline';
  created_at: string;
  updated_at: string;
}

export interface RegisterAgentParams {
  agent_uuid: string;
  hostname: string;
  agent_version: string;
  customer_code: string;
  branch_code: string;
  registration_timestamp: string;
  platform?: string;
  operating_system?: string;
}

export interface RegistrationResult {
  agent_id: string;
  agent_uuid: string;
  customer_id: string;
  customer_code: string;
  branch_id: string;
  branch_code: string;
  hostname: string;
  version: string;
  status: 'online' | 'offline';
  is_new_registration: boolean;
  registered_at: string;
}

export interface PrinterRecord {
  id: string;
  branch_id: string;
  monitoring_agent_id: string | null;
  printer_name: string;
  printer_type: string;
  manufacturer?: string | null;
  model?: string | null;
  device_identifier?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PrinterStatusRecord {
  printer_id: string;
  status: string;
  last_event_at?: string | null;
  updated_at: string;
}

export interface UpsertPrinterParams {
  branch_id: string;
  monitoring_agent_id: string;
  printer_name: string;
  printer_type: string;
  manufacturer?: string | null;
  model?: string | null;
  device_identifier: string;
  is_active?: boolean;
}

export interface HeartbeatResult {
  agent_uuid: string;
  status: 'online' | 'offline';
  last_heartbeat: string;
  updated: boolean;
}

export interface BranchMonitoringRecord {
  id: string;
  customer_id: string;
  branch_code: string;
  name: string;
  city?: string | null;
  country?: string | null;
  is_active: boolean;
  agent_status: 'online' | 'offline' | 'unassigned';
  agent_hostname?: string | null;
  agent_version?: string | null;
  last_heartbeat?: string | null;
  total_printers: number;
  connected_printers: number;
  disconnected_printers: number;
  problem_printers: number;
}

export interface PrinterMonitoringRecord {
  id: string;
  branch_id: string;
  branch_name: string;
  branch_code: string;
  monitoring_agent_id: string | null;
  agent_hostname: string | null;
  printer_name: string;
  printer_type: string;
  manufacturer: string | null;
  model: string | null;
  device_identifier: string | null;
  is_active: boolean;
  status: string;
  last_update: string | null;
  created_at: string;
  updated_at: string;
}

export interface MonitoringOverviewResult {
  customer: CustomerRecord | null;
  branches: BranchMonitoringRecord[];
  printers: PrinterMonitoringRecord[];
  summary: {
    total_branches: number;
    active_branches: number;
    total_printers: number;
    connected_printers: number;
    disconnected_printers: number;
    problem_printers: number;
  };
}

export interface FailoverStatusSnapshot {
  mode: 'primary' | 'fallback' | 'local_persistent';
  circuit_state: 'online' | 'offline' | 'half_open';
  has_primary: boolean;
  consecutive_failures: number;
  pending_sync_count: number;
  next_retry_at: string | null;
  last_failure_at: string | null;
  last_recovered_at: string | null;
  last_error: string | null;
}

export interface IAgentRepository {
  findCustomerByCode(code: string): Promise<CustomerRecord | null>;
  findCustomerById(customerId: string): Promise<CustomerRecord | null>;
  findBranchByCustomerAndCode(customerId: string, branchCode: string): Promise<BranchRecord | null>;
  findBranchById(branchId: string): Promise<BranchRecord | null>;
  findAgentByUuid(agentUuid: string): Promise<MonitoringAgentRecord | null>;
  registerAgent(params: RegisterAgentParams): Promise<RegistrationResult>;
  listAgents(filters?: { branchId?: string; status?: string }): Promise<MonitoringAgentRecord[]>;
  updateHeartbeat(agentUuid: string, timestamp: string, hostname?: string, version?: string): Promise<HeartbeatResult>;
  findPrinterByIdentifier(branchId: string, deviceIdentifier: string): Promise<PrinterRecord | null>;
  findPrinterByName(branchId: string, printerName: string): Promise<PrinterRecord | null>;
  findPrinterById(printerId: string): Promise<PrinterRecord | null>;
  upsertPrinter(params: UpsertPrinterParams): Promise<PrinterRecord>;
  getPrinterStatus(printerId: string): Promise<PrinterStatusRecord | null>;
  upsertPrinterStatus(printerId: string, status: string, eventTimestamp: string): Promise<{ printer_id: string; status: string; updated: boolean }>;
  listBranches(customerId?: string): Promise<BranchRecord[]>;
  listPrinters(filters?: { branchId?: string }): Promise<PrinterRecord[]>;
  getMonitoringOverview(customerId?: string): Promise<MonitoringOverviewResult>;

  // Customer Management (Administration)
  listCustomers(search?: string): Promise<CustomerRecord[]>;
  createCustomer(params: { name: string; code: string; status?: 'active' | 'inactive' | 'suspended' }): Promise<CustomerRecord>;
  updateCustomer(id: string, params: { name?: string; code?: string; status?: 'active' | 'inactive' | 'suspended' }): Promise<CustomerRecord>;

  // Branch Management (Administration)
  createBranch(params: { customer_id: string; branch_code: string; name: string; city?: string | null; country?: string | null; is_active?: boolean }): Promise<BranchRecord>;
  updateBranch(id: string, params: { branch_code?: string; name?: string; city?: string | null; country?: string | null; is_active?: boolean }): Promise<BranchRecord>;
  deleteBranch(id: string): Promise<{ deleted: boolean; branch_id: string }>;
  deleteAllPrinters(branchId?: string): Promise<{ deleted: number }>;

  // Optional High-Availability Failover Diagnostics
  getFailoverStatus?(): Promise<FailoverStatusSnapshot>;
  forceRetryPrimary?(): Promise<{ recovered: boolean; status: FailoverStatusSnapshot }>;
}
