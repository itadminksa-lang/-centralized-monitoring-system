/**
 * Central Control Plane API — Supabase PostgreSQL Agent Repository
 * 
 * Production database client integrating with Supabase PostgreSQL 17.6
 * using the server-side service role key to bypass client RLS for administrative agent ingestion.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  BranchMonitoringRecord,
  BranchRecord,
  CustomerRecord,
  HeartbeatResult,
  IAgentRepository,
  MonitoringAgentRecord,
  MonitoringOverviewResult,
  PrinterMonitoringRecord,
  PrinterRecord,
  PrinterStatusRecord,
  RegisterAgentParams,
  RegistrationResult,
  UpsertPrinterParams,
} from './types.js';

export class SupabaseAgentRepository implements IAgentRepository {
  private client: SupabaseClient;

  constructor(supabaseUrl: string, supabaseServiceRoleKey: string) {
    if (!supabaseUrl || !supabaseServiceRoleKey) {
      throw new Error('SupabaseAgentRepository requires both supabaseUrl and supabaseServiceRoleKey.');
    }
    this.client = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  public async findCustomerByCode(code: string): Promise<CustomerRecord | null> {
    const { data, error } = await this.client
      .from('customers')
      .select('id, name, code, status, created_at, updated_at')
      .ilike('code', code.trim())
      .maybeSingle();

    if (error) {
      throw new Error(`Database error querying customer by code '${code}': ${error.message}`);
    }

    return data as CustomerRecord | null;
  }

  public async findBranchByCustomerAndCode(customerId: string, branchCode: string): Promise<BranchRecord | null> {
    const { data, error } = await this.client
      .from('branches')
      .select('id, customer_id, branch_code, name, city, country, is_active, created_at, updated_at')
      .eq('customer_id', customerId)
      .ilike('branch_code', branchCode.trim())
      .maybeSingle();

    if (error) {
      throw new Error(`Database error querying branch '${branchCode}': ${error.message}`);
    }

    return data as BranchRecord | null;
  }

  public async findAgentByUuid(agentUuid: string): Promise<MonitoringAgentRecord | null> {
    const normalized = agentUuid.trim().toLowerCase();
    const { data, error } = await this.client
      .from('monitoring_agents')
      .select('id, branch_id, agent_uuid, agent_hostname, agent_version, last_heartbeat, status, created_at, updated_at')
      .eq('agent_uuid', normalized)
      .maybeSingle();

    if (error) {
      throw new Error(`Database error querying monitoring agent '${agentUuid}': ${error.message}`);
    }

    return data as MonitoringAgentRecord | null;
  }

  public async registerAgent(params: RegisterAgentParams): Promise<RegistrationResult> {
    const customer = await this.findCustomerByCode(params.customer_code);
    if (!customer) {
      throw new Error(`Customer with code '${params.customer_code}' not found.`);
    }

    if (customer.status !== 'active') {
      throw new Error(`Customer '${params.customer_code}' is ${customer.status} and cannot register new agents.`);
    }

    const branch = await this.findBranchByCustomerAndCode(customer.id, params.branch_code);
    if (!branch) {
      throw new Error(`Branch with code '${params.branch_code}' not found for customer '${params.customer_code}'.`);
    }

    if (!branch.is_active) {
      throw new Error(`Branch '${params.branch_code}' is inactive and cannot register new agents.`);
    }

    const normalizedUuid = params.agent_uuid.trim().toLowerCase();
    const existing = await this.findAgentByUuid(normalizedUuid);
    const isNew = !existing;
    const nowIso = new Date().toISOString();

    const upsertPayload = {
      branch_id: branch.id,
      agent_uuid: normalizedUuid,
      agent_hostname: params.hostname.trim(),
      agent_version: params.agent_version.trim(),
      last_heartbeat: params.registration_timestamp || nowIso,
      status: 'online',
    };

    const { data, error } = await this.client
      .from('monitoring_agents')
      .upsert(upsertPayload, { onConflict: 'agent_uuid' })
      .select('id, branch_id, agent_uuid, agent_hostname, agent_version, last_heartbeat, status, created_at, updated_at')
      .single();

    if (error || !data) {
      throw new Error(`Database error upserting agent '${normalizedUuid}': ${error?.message || 'Unknown error'}`);
    }

    const saved = data as MonitoringAgentRecord;

    return {
      agent_id: saved.id,
      agent_uuid: saved.agent_uuid,
      customer_id: customer.id,
      customer_code: customer.code,
      branch_id: branch.id,
      branch_code: branch.branch_code,
      hostname: saved.agent_hostname,
      version: saved.agent_version,
      status: saved.status,
      is_new_registration: isNew,
      registered_at: saved.updated_at,
    };
  }

  public async listAgents(filters?: { branchId?: string; status?: string }): Promise<MonitoringAgentRecord[]> {
    let query = this.client
      .from('monitoring_agents')
      .select('id, branch_id, agent_uuid, agent_hostname, agent_version, last_heartbeat, status, created_at, updated_at');

    if (filters?.branchId) {
      query = query.eq('branch_id', filters.branchId);
    }
    if (filters?.status) {
      query = query.eq('status', filters.status);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Database error listing monitoring agents: ${error.message}`);
    }

    return (data || []) as MonitoringAgentRecord[];
  }

  public async findCustomerById(customerId: string): Promise<CustomerRecord | null> {
    const { data, error } = await this.client
      .from('customers')
      .select('id, name, code, status, created_at, updated_at')
      .eq('id', customerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Database error querying customer by ID '${customerId}': ${error.message}`);
    }

    return data as CustomerRecord | null;
  }

  public async findBranchById(branchId: string): Promise<BranchRecord | null> {
    const { data, error } = await this.client
      .from('branches')
      .select('id, customer_id, branch_code, name, city, country, is_active, created_at, updated_at')
      .eq('id', branchId)
      .maybeSingle();

    if (error) {
      throw new Error(`Database error querying branch by ID '${branchId}': ${error.message}`);
    }

    return data as BranchRecord | null;
  }

  public async updateHeartbeat(
    agentUuid: string,
    timestamp: string,
    hostname?: string,
    version?: string
  ): Promise<HeartbeatResult> {
    const normalized = agentUuid.trim().toLowerCase();
    const existing = await this.findAgentByUuid(normalized);
    if (!existing) {
      throw new Error(`Agent '${agentUuid}' not found.`);
    }

    let shouldUpdateTimestamp = true;
    if (existing.last_heartbeat) {
      const existingTime = new Date(existing.last_heartbeat).getTime();
      const newTime = new Date(timestamp).getTime();
      if (!isNaN(existingTime) && !isNaN(newTime) && newTime < existingTime) {
        shouldUpdateTimestamp = false;
      }
    }

    const updates: Record<string, unknown> = {
      status: 'online',
      updated_at: new Date().toISOString(),
    };
    if (shouldUpdateTimestamp) {
      updates.last_heartbeat = timestamp;
    }
    if (hostname) {
      updates.agent_hostname = hostname.trim();
    }
    if (version) {
      updates.agent_version = version.trim();
    }

    const { data, error } = await this.client
      .from('monitoring_agents')
      .update(updates)
      .eq('agent_uuid', normalized)
      .select('agent_uuid, status, last_heartbeat')
      .single();

    if (error || !data) {
      throw new Error(`Database error updating heartbeat for agent '${agentUuid}': ${error?.message || 'Unknown error'}`);
    }

    return {
      agent_uuid: data.agent_uuid,
      status: data.status,
      last_heartbeat: data.last_heartbeat,
      updated: shouldUpdateTimestamp,
    };
  }

  public async findPrinterByIdentifier(branchId: string, deviceIdentifier: string): Promise<PrinterRecord | null> {
    const { data, error } = await this.client
      .from('printers')
      .select('*')
      .eq('branch_id', branchId)
      .eq('device_identifier', deviceIdentifier.trim())
      .maybeSingle();

    if (error) {
      throw new Error(`Database error finding printer by identifier: ${error.message}`);
    }

    return data as PrinterRecord | null;
  }

  public async findPrinterByName(branchId: string, printerName: string): Promise<PrinterRecord | null> {
    const { data, error } = await this.client
      .from('printers')
      .select('*')
      .eq('branch_id', branchId)
      .ilike('printer_name', printerName.trim())
      .maybeSingle();

    if (error) {
      throw new Error(`Database error finding printer by name: ${error.message}`);
    }

    return data as PrinterRecord | null;
  }

  public async findPrinterById(printerId: string): Promise<PrinterRecord | null> {
    const { data, error } = await this.client
      .from('printers')
      .select('*')
      .eq('id', printerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Database error finding printer by ID: ${error.message}`);
    }

    return data as PrinterRecord | null;
  }

  public async upsertPrinter(params: UpsertPrinterParams): Promise<PrinterRecord> {
    let existing = await this.findPrinterByIdentifier(params.branch_id, params.device_identifier);
    if (!existing && params.printer_name) {
      existing = await this.findPrinterByName(params.branch_id, params.printer_name);
    }

    if (existing) {
      const updatePayload: Record<string, unknown> = {
        printer_name: params.printer_name.trim(),
        printer_type: params.printer_type.trim(),
        device_identifier: params.device_identifier.trim(),
        monitoring_agent_id: params.monitoring_agent_id,
        updated_at: new Date().toISOString(),
      };
      if (params.manufacturer !== undefined) updatePayload.manufacturer = params.manufacturer;
      if (params.model !== undefined) updatePayload.model = params.model;
      if (params.is_active !== undefined) updatePayload.is_active = params.is_active;

      const { data, error } = await this.client
        .from('printers')
        .update(updatePayload)
        .eq('id', existing.id)
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(`Database error updating printer '${existing.id}': ${error?.message || 'Unknown error'}`);
      }
      return data as PrinterRecord;
    } else {
      const insertPayload = {
        branch_id: params.branch_id,
        monitoring_agent_id: params.monitoring_agent_id,
        printer_name: params.printer_name.trim(),
        printer_type: params.printer_type.trim(),
        manufacturer: params.manufacturer ?? null,
        model: params.model ?? null,
        device_identifier: params.device_identifier.trim(),
        is_active: params.is_active ?? true,
      };

      const { data, error } = await this.client
        .from('printers')
        .insert(insertPayload)
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(`Database error inserting printer: ${error?.message || 'Unknown error'}`);
      }
      return data as PrinterRecord;
    }
  }

  public async getPrinterStatus(printerId: string): Promise<PrinterStatusRecord | null> {
    const { data, error } = await this.client
      .from('printer_status')
      .select('printer_id, status, last_event_at, updated_at')
      .eq('printer_id', printerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Database error getting printer status: ${error.message}`);
    }

    return data as PrinterStatusRecord | null;
  }

  public async upsertPrinterStatus(
    printerId: string,
    status: string,
    eventTimestamp: string
  ): Promise<{ printer_id: string; status: string; updated: boolean }> {
    const existing = await this.getPrinterStatus(printerId);
    if (existing) {
      if (existing.last_event_at) {
        const existingTime = new Date(existing.last_event_at).getTime();
        const newTime = new Date(eventTimestamp).getTime();
        if (!isNaN(existingTime) && !isNaN(newTime) && newTime < existingTime) {
          // Out of order: older event must not overwrite newer state
          return {
            printer_id: printerId,
            status: existing.status,
            updated: false,
          };
        }
      }

      const { data, error } = await this.client
        .from('printer_status')
        .update({
          status,
          last_event_at: eventTimestamp,
          updated_at: new Date().toISOString(),
        })
        .eq('printer_id', printerId)
        .select('printer_id, status')
        .single();

      if (error || !data) {
        throw new Error(`Database error updating printer status: ${error?.message || 'Unknown error'}`);
      }
      return {
        printer_id: data.printer_id,
        status: data.status,
        updated: true,
      };
    } else {
      const { data, error } = await this.client
        .from('printer_status')
        .insert({
          printer_id: printerId,
          status,
          last_event_at: eventTimestamp,
          updated_at: new Date().toISOString(),
        })
        .select('printer_id, status')
        .single();

      if (error || !data) {
        throw new Error(`Database error inserting printer status: ${error?.message || 'Unknown error'}`);
      }
      return {
        printer_id: data.printer_id,
        status: data.status,
        updated: true,
      };
    }
  }

  public async listBranches(customerId?: string): Promise<BranchRecord[]> {
    let query = this.client
      .from('branches')
      .select('id, customer_id, branch_code, name, city, country, is_active, created_at, updated_at')
      .order('name', { ascending: true });

    if (customerId) {
      query = query.eq('customer_id', customerId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Database error listing branches: ${error.message}`);
    }
    return ((data || []) as BranchRecord[]).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  public async listPrinters(filters?: { branchId?: string }): Promise<PrinterRecord[]> {
    let query = this.client
      .from('printers')
      .select('*')
      .order('printer_name', { ascending: true });

    if (filters?.branchId) {
      query = query.eq('branch_id', filters.branchId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Database error listing printers: ${error.message}`);
    }
    return ((data || []) as PrinterRecord[]).sort((a, b) =>
      a.printer_name.localeCompare(b.printer_name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  public async getMonitoringOverview(customerId?: string): Promise<MonitoringOverviewResult> {
    let customerQuery = this.client.from('customers').select('*');
    if (customerId) {
      customerQuery = customerQuery.eq('id', customerId);
    } else {
      customerQuery = customerQuery.limit(1);
    }
    const customerPromise = customerQuery.maybeSingle();

    let branchQuery = this.client.from('branches').select('*').order('name', { ascending: true });
    if (customerId) {
      branchQuery = branchQuery.eq('customer_id', customerId);
    }
    const branchesPromise = branchQuery;

    const agentsPromise = this.client.from('monitoring_agents').select('*');
    const printersPromise = this.client.from('printers').select('*').order('printer_name', { ascending: true });
    const statusesPromise = this.client.from('printer_status').select('*');

    const [customerRes, branchesRes, agentsRes, printersRes, statusesRes] = await Promise.all([
      customerPromise,
      branchesPromise,
      agentsPromise,
      printersPromise,
      statusesPromise,
    ]);

    if (branchesRes.error) throw new Error(`Database error fetching branches: ${branchesRes.error.message}`);
    if (agentsRes.error) throw new Error(`Database error fetching agents: ${agentsRes.error.message}`);
    if (printersRes.error) throw new Error(`Database error fetching printers: ${printersRes.error.message}`);
    if (statusesRes.error) throw new Error(`Database error fetching printer statuses: ${statusesRes.error.message}`);

    const customer = (customerRes.data as CustomerRecord) || null;
    const branches = (branchesRes.data || []) as BranchRecord[];
    const agents = (agentsRes.data || []) as MonitoringAgentRecord[];
    const printers = (printersRes.data || []) as PrinterRecord[];
    const statuses = (statusesRes.data || []) as PrinterStatusRecord[];

    const branchMap = new Map<string, BranchRecord>();
    for (const b of branches) {
      branchMap.set(b.id, b);
    }

    const agentMap = new Map<string, MonitoringAgentRecord>();
    const branchAgentMap = new Map<string, MonitoringAgentRecord>();
    for (const a of agents) {
      agentMap.set(a.id, a);
      if (a.branch_id && (!branchAgentMap.has(a.branch_id) || a.status === 'online')) {
        branchAgentMap.set(a.branch_id, a);
      }
    }

    const statusMap = new Map<string, PrinterStatusRecord>();
    for (const s of statuses) {
      statusMap.set(s.printer_id, s);
    }

    const problemStatuses = new Set([
      'paper_jam', 'paper_out', 'door_open', 'toner_low', 'paused',
      'PAPER_JAM', 'PAPER_OUT', 'DOOR_OPEN', 'TONER_LOW', 'PAUSED'
    ]);
    const connectedStatuses = new Set([
      'connected', 'printing', 'busy',
      'PRINTING', 'BUSY'
    ]);

    const branchMonitoringRecords: BranchMonitoringRecord[] = branches.map(b => {
      const agent = branchAgentMap.get(b.id);
      const branchPrinters = printers.filter(p => p.branch_id === b.id);
      let connected = 0;
      let disconnected = 0;
      let problem = 0;

      for (const p of branchPrinters) {
        const st = statusMap.get(p.id)?.status || 'disconnected';
        if (connectedStatuses.has(st)) {
          connected++;
        } else if (problemStatuses.has(st)) {
          problem++;
        } else {
          disconnected++;
        }
      }

      let agentStatus: 'online' | 'offline' | 'unassigned' = 'unassigned';
      if (agent) {
        agentStatus = agent.status === 'online' ? 'online' : 'offline';
      }

      return {
        id: b.id,
        customer_id: b.customer_id,
        branch_code: b.branch_code,
        name: b.name,
        city: b.city,
        country: b.country,
        is_active: b.is_active,
        agent_status: agentStatus,
        agent_hostname: agent?.agent_hostname || null,
        agent_version: agent?.agent_version || null,
        last_heartbeat: agent?.last_heartbeat || null,
        total_printers: branchPrinters.length,
        connected_printers: connected,
        disconnected_printers: disconnected,
        problem_printers: problem,
      };
    });

    const relevantBranchIds = new Set(branches.map(b => b.id));
    const relevantPrinters = printers.filter(p => relevantBranchIds.has(p.branch_id));

    const printerMonitoringRecords: PrinterMonitoringRecord[] = relevantPrinters.map(p => {
      const b = branchMap.get(p.branch_id);
      const a = p.monitoring_agent_id ? agentMap.get(p.monitoring_agent_id) : null;
      const statusRec = statusMap.get(p.id);

      return {
        id: p.id,
        branch_id: p.branch_id,
        branch_name: b?.name || 'Unknown Branch',
        branch_code: b?.branch_code || '—',
        monitoring_agent_id: p.monitoring_agent_id,
        agent_hostname: a?.agent_hostname || null,
        printer_name: p.printer_name,
        printer_type: p.printer_type,
        manufacturer: p.manufacturer || null,
        model: p.model || null,
        device_identifier: p.device_identifier || null,
        is_active: p.is_active,
        status: statusRec?.status || 'disconnected',
        last_update: statusRec?.last_event_at || statusRec?.updated_at || p.updated_at,
        created_at: p.created_at,
        updated_at: p.updated_at,
      };
    });

    let totalConnected = 0;
    let totalDisconnected = 0;
    let totalProblem = 0;

    for (const p of printerMonitoringRecords) {
      if (connectedStatuses.has(p.status)) {
        totalConnected++;
      } else if (problemStatuses.has(p.status)) {
        totalProblem++;
      } else {
        totalDisconnected++;
      }
    }

    return {
      customer,
      branches: branchMonitoringRecords.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      ),
      printers: printerMonitoringRecords.sort((a, b) =>
        a.printer_name.localeCompare(b.printer_name, undefined, { numeric: true, sensitivity: 'base' })
      ),
      summary: {
        total_branches: branches.length,
        active_branches: branches.filter(b => b.is_active).length,
        total_printers: printerMonitoringRecords.length,
        connected_printers: totalConnected,
        disconnected_printers: totalDisconnected,
        problem_printers: totalProblem,
      },
    };
  }

  public async listCustomers(search?: string): Promise<CustomerRecord[]> {
    let query = this.client
      .from('customers')
      .select('id, name, code, status, created_at, updated_at')
      .order('name', { ascending: true });

    if (search && search.trim().length > 0) {
      const term = `%${search.trim()}%`;
      query = query.or(`name.ilike.${term},code.ilike.${term}`);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Database error querying customers: ${error.message}`);
    }
    return (data || []) as CustomerRecord[];
  }

  public async createCustomer(params: { name: string; code: string; status?: 'active' | 'inactive' | 'suspended' }): Promise<CustomerRecord> {
    const payload = {
      name: params.name.trim(),
      code: params.code.trim().toUpperCase(),
      status: params.status || 'active',
    };

    const { data, error } = await this.client
      .from('customers')
      .insert(payload)
      .select('id, name, code, status, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        throw new Error(`Customer with code '${params.code}' already exists.`);
      }
      throw new Error(`Database error creating customer: ${error?.message || 'Unknown error'}`);
    }

    return data as CustomerRecord;
  }

  public async updateCustomer(id: string, params: { name?: string; code?: string; status?: 'active' | 'inactive' | 'suspended' }): Promise<CustomerRecord> {
    const payload: Record<string, any> = {};
    if (params.name !== undefined) payload.name = params.name.trim();
    if (params.code !== undefined) payload.code = params.code.trim().toUpperCase();
    if (params.status !== undefined) payload.status = params.status;

    const { data, error } = await this.client
      .from('customers')
      .update(payload)
      .eq('id', id)
      .select('id, name, code, status, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        throw new Error(`Customer with code '${params.code}' already exists.`);
      }
      throw new Error(`Database error updating customer '${id}': ${error?.message || 'Unknown error'}`);
    }

    return data as CustomerRecord;
  }

  public async createBranch(params: { customer_id: string; branch_code: string; name: string; city?: string | null; country?: string | null; is_active?: boolean }): Promise<BranchRecord> {
    const payload = {
      customer_id: params.customer_id,
      branch_code: params.branch_code.trim().toUpperCase(),
      name: params.name.trim(),
      city: params.city !== undefined ? params.city?.trim() || null : null,
      country: params.country !== undefined ? params.country?.trim() || 'SA' : 'SA',
      is_active: params.is_active ?? true,
    };

    const { data, error } = await this.client
      .from('branches')
      .insert(payload)
      .select('id, customer_id, branch_code, name, city, country, is_active, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        throw new Error(`Branch with code '${params.branch_code}' already exists for this customer.`);
      }
      if (error?.code === '23503') {
        throw new Error(`Customer with ID '${params.customer_id}' does not exist.`);
      }
      throw new Error(`Database error creating branch: ${error?.message || 'Unknown error'}`);
    }

    return data as BranchRecord;
  }

  public async updateBranch(id: string, params: { branch_code?: string; name?: string; city?: string | null; country?: string | null; is_active?: boolean }): Promise<BranchRecord> {
    const payload: Record<string, any> = {};
    if (params.branch_code !== undefined) payload.branch_code = params.branch_code.trim().toUpperCase();
    if (params.name !== undefined) payload.name = params.name.trim();
    if (params.city !== undefined) payload.city = params.city?.trim() || null;
    if (params.country !== undefined) payload.country = params.country?.trim() || 'SA';
    if (params.is_active !== undefined) payload.is_active = params.is_active;

    const { data, error } = await this.client
      .from('branches')
      .update(payload)
      .eq('id', id)
      .select('id, customer_id, branch_code, name, city, country, is_active, created_at, updated_at')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        throw new Error(`Branch with code '${params.branch_code}' already exists for this customer.`);
      }
      throw new Error(`Database error updating branch '${id}': ${error?.message || 'Unknown error'}`);
    }

    return data as BranchRecord;
  }

  public async deleteBranch(id: string): Promise<{ deleted: boolean; branch_id: string }> {
    const existing = await this.findBranchById(id);
    if (!existing) {
      throw new Error(`Branch with ID '${id}' not found.`);
    }

    // 1. Delete associated printers and their status records
    await this.deleteAllPrinters(id);

    // 2. Remove monitoring agents registered under this branch
    await this.client.from('monitoring_agents').delete().eq('branch_id', id);

    // 3. Delete branch from branches table
    const { error } = await this.client.from('branches').delete().eq('id', id);
    if (error) {
      throw new Error(`Database error deleting branch: ${error.message}`);
    }

    return { deleted: true, branch_id: id };
  }

  public async deleteAllPrinters(branchId?: string): Promise<{ deleted: number }> {
    // 1. Delete associated printer statuses first
    if (branchId) {
      const { data: branchPrinters } = await this.client
        .from('printers')
        .select('id')
        .eq('branch_id', branchId);
      if (branchPrinters && branchPrinters.length > 0) {
        const ids = branchPrinters.map(p => p.id);
        await this.client.from('printer_status').delete().in('printer_id', ids);
      }
    } else {
      await this.client.from('printer_status').delete().neq('printer_id', '00000000-0000-0000-0000-000000000000');
    }

    // 2. Delete printers
    let query = this.client.from('printers').delete();
    if (branchId) {
      query = query.eq('branch_id', branchId);
    } else {
      query = query.neq('id', '00000000-0000-0000-0000-000000000000');
    }

    const { data, error } = await query.select('id');
    if (error) {
      throw new Error(`Database error deleting printers: ${error.message}`);
    }
    return { deleted: (data || []).length };
  }
}
