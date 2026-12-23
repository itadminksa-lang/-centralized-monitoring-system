/**
 * Central Control Plane API — In-Memory Agent Repository
 * 
 * Provides an isolated, deterministic repository implementation for unit testing
 * and offline/local development without requiring external database connectivity.
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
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

export interface MemoryAgentRepositoryOptions {
  seedDefaults?: boolean;
  persistToDisk?: boolean;
  dataFilePath?: string;
}

interface AgentStoreSnapshot {
  version: number;
  updated_at: string;
  customers: CustomerRecord[];
  branches: BranchRecord[];
  agents: MonitoringAgentRecord[];
  printers: PrinterRecord[];
  printerStatuses: PrinterStatusRecord[];
}

const DEFAULT_AGENT_DATA_FILE = path.resolve(process.cwd(), '.data', 'agent-store.json');

export class MemoryAgentRepository implements IAgentRepository {
  private customers: Map<string, CustomerRecord> = new Map();
  private branches: Map<string, BranchRecord> = new Map();
  private agents: Map<string, MonitoringAgentRecord> = new Map(); // keyed by agent_uuid
  private printers: Map<string, PrinterRecord> = new Map(); // keyed by id
  private printerStatuses: Map<string, PrinterStatusRecord> = new Map(); // keyed by printer_id
  private persistToDisk: boolean;
  private dataFilePath: string;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(seedDefaultsOrOptions: boolean | MemoryAgentRepositoryOptions = false) {
    const opts: MemoryAgentRepositoryOptions =
      typeof seedDefaultsOrOptions === 'boolean'
        ? { seedDefaults: seedDefaultsOrOptions }
        : seedDefaultsOrOptions;

    const seedDefaults = opts.seedDefaults ?? false;
    this.persistToDisk = opts.persistToDisk ?? false;
    this.dataFilePath = opts.dataFilePath
      ? path.resolve(opts.dataFilePath)
      : DEFAULT_AGENT_DATA_FILE;

    this.reset();
    if (seedDefaults) {
      this.seedDefaultFleet();
    }
  }

  /**
   * Resets all internal stores to an empty state.
   */
  public reset(): void {
    this.customers.clear();
    this.branches.clear();
    this.agents.clear();
    this.printers.clear();
    this.printerStatuses.clear();
  }

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (this.persistToDisk) {
        try {
          const raw = await fs.readFile(this.dataFilePath, 'utf-8');
          const parsed = JSON.parse(raw) as Partial<AgentStoreSnapshot>;
          if (
            Array.isArray(parsed.customers) &&
            Array.isArray(parsed.branches) &&
            Array.isArray(parsed.agents) &&
            Array.isArray(parsed.printers) &&
            Array.isArray(parsed.printerStatuses)
          ) {
            this.reset();
            for (const c of parsed.customers) {
              this.customers.set(c.code.trim().toUpperCase(), { ...c });
            }
            for (const b of parsed.branches) {
              const key = `${b.customer_id}:${b.branch_code.trim().toUpperCase()}`;
              this.branches.set(key, { ...b });
            }
            for (const a of parsed.agents) {
              this.agents.set(a.agent_uuid.trim().toLowerCase(), { ...a });
            }
            for (const p of parsed.printers) {
              this.printers.set(p.id, { ...p });
            }
            for (const s of parsed.printerStatuses) {
              this.printerStatuses.set(s.printer_id, { ...s });
            }
          }
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[MemoryAgentRepository] Failed to load persisted agent store, using defaults:', err?.message);
          }
          await this.saveToDisk();
        }
      }
      this.initialized = true;
    })();

    return this.initPromise;
  }

  private buildSnapshot(): AgentStoreSnapshot {
    return {
      version: 1,
      updated_at: new Date().toISOString(),
      customers: Array.from(this.customers.values()).map((c) => ({ ...c })),
      branches: Array.from(this.branches.values()).map((b) => ({ ...b })),
      agents: Array.from(this.agents.values()).map((a) => ({ ...a })),
      printers: Array.from(this.printers.values()).map((p) => ({ ...p })),
      printerStatuses: Array.from(this.printerStatuses.values()).map((s) => ({ ...s })),
    };
  }

  public async saveToDisk(): Promise<void> {
    if (!this.persistToDisk) return;
    const snapshot = this.buildSnapshot();

    this.writeQueue = this.writeQueue
      .then(async () => {
        const dir = path.dirname(this.dataFilePath);
        await fs.mkdir(dir, { recursive: true });
        const tmpPath = `${this.dataFilePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
        await fs.rename(tmpPath, this.dataFilePath);
      })
      .catch((err) => {
        console.error('[MemoryAgentRepository] Failed writing agent store to disk:', err);
      });

    await this.writeQueue;
  }

  /**
   * Seeds an agent record.
   */
  public seedAgent(agent: Partial<MonitoringAgentRecord> & { branch_id: string; agent_uuid: string }): MonitoringAgentRecord {
    const id = agent.id || crypto.randomUUID();
    const normalizedUuid = agent.agent_uuid.trim().toLowerCase();
    const record: MonitoringAgentRecord = {
      id,
      branch_id: agent.branch_id,
      agent_uuid: normalizedUuid,
      agent_hostname: agent.agent_hostname || 'it-node-01',
      agent_version: agent.agent_version || '2.4.1',
      last_heartbeat: agent.last_heartbeat || new Date().toISOString(),
      status: agent.status || 'online',
      created_at: agent.created_at || new Date().toISOString(),
      updated_at: agent.updated_at || new Date().toISOString(),
    };
    this.agents.set(normalizedUuid, record);
    return record;
  }

  /**
   * Seeds default fleet (Qasim Customer, Riyadh IT, Jeddah, Makkah, Dammam, and POS printers).
   */
  public seedDefaultFleet(): void {
    // 1. Customer Qasim (343)
    const customer = this.seedCustomer({
      id: '5af013cb-cd90-49db-be3d-17af7d85cc51',
      name: 'Qasim',
      code: '343',
      status: 'active'
    });

    // 2. Branches
    const rydBranch = this.seedBranch({
      id: '688cc7a6-a5fa-410b-8467-081e224f1db8',
      customer_id: customer.id,
      branch_code: '01',
      name: 'IT',
      city: 'Riyadh',
      country: 'SA',
      is_active: true
    });

    const jedBranch = this.seedBranch({
      id: 'branch-jeddah-02',
      customer_id: customer.id,
      branch_code: 'BR-02',
      name: 'Jeddah Retail Branch',
      city: 'Jeddah',
      country: 'SA',
      is_active: true
    });

    const makBranch = this.seedBranch({
      id: 'branch-makkah-03',
      customer_id: customer.id,
      branch_code: 'BR-03',
      name: 'Makkah Express',
      city: 'Makkah',
      country: 'SA',
      is_active: true
    });

    const dmmBranch = this.seedBranch({
      id: 'branch-dammam-04',
      customer_id: customer.id,
      branch_code: 'BR-04',
      name: 'Dammam Logistics Hub',
      city: 'Dammam',
      country: 'SA',
      is_active: true
    });

    // 3. Agents
    const rydAgent = this.seedAgent({
      id: 'agent-ryd-01',
      branch_id: rydBranch.id,
      agent_uuid: '8a931e2b-7419-4b2a-bf32-9c128471b011',
      agent_hostname: 'it-monitoring-node-01',
      agent_version: '2.4.1',
      status: 'online'
    });

    const jedAgent = this.seedAgent({
      id: 'agent-jed-02',
      branch_id: jedBranch.id,
      agent_uuid: '4f29a1b0-1823-41a2-9901-ab2819284102',
      agent_hostname: 'jeddah-edge-node-02',
      agent_version: '2.4.1',
      status: 'online'
    });

    // 4. Riyadh IT Branch Printers
    const p1 = this.seedPrinter({
      id: 'prn-ryd-01',
      branch_id: rydBranch.id,
      monitoring_agent_id: rydAgent.id,
      printer_name: 'Bixolon SRP-350III POS Cashier 1',
      printer_type: 'thermal_pos',
      manufacturer: 'Bixolon',
      model: 'SRP-350III',
      device_identifier: 'USBPRINT\\BIXOLON_SRP-350III\\1001',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: p1.id,
      status: 'connected'
    });

    const p2 = this.seedPrinter({
      id: 'prn-ryd-02',
      branch_id: rydBranch.id,
      monitoring_agent_id: rydAgent.id,
      printer_name: 'Bixolon SRP-350III POS Cashier 2',
      printer_type: 'thermal_pos',
      manufacturer: 'Bixolon',
      model: 'SRP-350III',
      device_identifier: 'USBPRINT\\BIXOLON_SRP-350III\\1002',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: p2.id,
      status: 'busy'
    });

    const p3 = this.seedPrinter({
      id: 'prn-ryd-03',
      branch_id: rydBranch.id,
      monitoring_agent_id: rydAgent.id,
      printer_name: 'HP LaserJet Pro M404dn Finance Desk',
      printer_type: 'laser_office',
      manufacturer: 'HP',
      model: 'M404dn',
      device_identifier: 'IP_192.168.1.105',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: p3.id,
      status: 'connected'
    });

    const p4 = this.seedPrinter({
      id: 'prn-ryd-04',
      branch_id: rydBranch.id,
      monitoring_agent_id: rydAgent.id,
      printer_name: 'Zebra ZD220 Shipping Barcode Printer',
      printer_type: 'label_barcode',
      manufacturer: 'Zebra',
      model: 'ZD220',
      device_identifier: 'USBPRINT\\ZEBRA_ZD220\\2004',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: p4.id,
      status: 'connected'
    });

    const p5 = this.seedPrinter({
      id: 'prn-ryd-05',
      branch_id: rydBranch.id,
      monitoring_agent_id: rydAgent.id,
      printer_name: 'Bixolon SRP-330II Kitchen / Backoffice',
      printer_type: 'thermal_pos',
      manufacturer: 'Bixolon',
      model: 'SRP-330II',
      device_identifier: 'USBPRINT\\BIXOLON_SRP-330II\\3005',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: p5.id,
      status: 'connected'
    });

    const p6 = this.seedPrinter({
      id: 'prn-ryd-06',
      branch_id: rydBranch.id,
      monitoring_agent_id: rydAgent.id,
      printer_name: 'HP Color LaserJet Pro Backup',
      printer_type: 'color_laser',
      manufacturer: 'HP',
      model: 'M454dn',
      device_identifier: 'IP_192.168.1.120',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: p6.id,
      status: 'connected'
    });

    // Jeddah Branch Printers
    const pj1 = this.seedPrinter({
      id: 'prn-jed-01',
      branch_id: jedBranch.id,
      monitoring_agent_id: jedAgent.id,
      printer_name: 'Bixolon SRP-350III Jeddah Counter 1',
      printer_type: 'thermal_pos',
      manufacturer: 'Bixolon',
      model: 'SRP-350III',
      device_identifier: 'USBPRINT\\BIXOLON_SRP-350III\\JED01',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: pj1.id,
      status: 'connected'
    });

    const pj2 = this.seedPrinter({
      id: 'prn-jed-02',
      branch_id: jedBranch.id,
      monitoring_agent_id: jedAgent.id,
      printer_name: 'Zebra ZD420 Jeddah Shipping Desk',
      printer_type: 'label_barcode',
      manufacturer: 'Zebra',
      model: 'ZD420',
      device_identifier: 'IP_192.168.2.110',
      is_active: true
    });
    this.seedPrinterStatus({
      printer_id: pj2.id,
      status: 'connected'
    });
  }

  /**
   * Seeds a test customer.
   */
  public seedCustomer(customer: Partial<CustomerRecord> & { code: string; name: string }): CustomerRecord {
    const id = customer.id || crypto.randomUUID();
    const record: CustomerRecord = {
      id,
      name: customer.name,
      code: customer.code.trim().toUpperCase(),
      status: customer.status || 'active',
      created_at: customer.created_at || new Date().toISOString(),
      updated_at: customer.updated_at || new Date().toISOString(),
    };
    this.customers.set(record.code, record);
    return record;
  }

  /**
   * Seeds a test branch for an existing customer.
   */
  public seedBranch(branch: Partial<BranchRecord> & { customer_id: string; branch_code: string; name: string }): BranchRecord {
    const id = branch.id || crypto.randomUUID();
    const branchCode = branch.branch_code.trim().toUpperCase();
    const record: BranchRecord = {
      id,
      customer_id: branch.customer_id,
      branch_code: branchCode,
      name: branch.name,
      city: branch.city || 'Riyadh',
      country: branch.country || 'SA',
      is_active: branch.is_active ?? true,
      created_at: branch.created_at || new Date().toISOString(),
      updated_at: branch.updated_at || new Date().toISOString(),
    };
    const key = `${branch.customer_id}:${branchCode}`;
    this.branches.set(key, record);
    return record;
  }

  public async findCustomerByCode(code: string): Promise<CustomerRecord | null> {
    await this.ensureInitialized();
    const normalized = code.trim().toUpperCase();
    const found = this.customers.get(normalized);
    return found ? { ...found } : null;
  }

  public async findBranchByCustomerAndCode(customerId: string, branchCode: string): Promise<BranchRecord | null> {
    await this.ensureInitialized();
    const normalizedBranch = branchCode.trim().toUpperCase();
    const key = `${customerId}:${normalizedBranch}`;
    const found = this.branches.get(key);
    return found ? { ...found } : null;
  }

  public async findAgentByUuid(agentUuid: string): Promise<MonitoringAgentRecord | null> {
    await this.ensureInitialized();
    const normalized = agentUuid.trim().toLowerCase();
    const found = this.agents.get(normalized);
    return found ? { ...found } : null;
  }

  public async registerAgent(params: RegisterAgentParams): Promise<RegistrationResult> {
    await this.ensureInitialized();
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
    const existing = this.agents.get(normalizedUuid);
    const isNew = !existing;
    const nowIso = new Date().toISOString();

    const record: MonitoringAgentRecord = {
      id: existing ? existing.id : crypto.randomUUID(),
      branch_id: branch.id,
      agent_uuid: normalizedUuid,
      agent_hostname: params.hostname.trim(),
      agent_version: params.agent_version.trim(),
      last_heartbeat: params.registration_timestamp || nowIso,
      status: 'online',
      created_at: existing ? existing.created_at : nowIso,
      updated_at: nowIso,
    };

    this.agents.set(normalizedUuid, record);
    await this.saveToDisk();

    return {
      agent_id: record.id,
      agent_uuid: record.agent_uuid,
      customer_id: customer.id,
      customer_code: customer.code,
      branch_id: branch.id,
      branch_code: branch.branch_code,
      hostname: record.agent_hostname,
      version: record.agent_version,
      status: record.status,
      is_new_registration: isNew,
      registered_at: record.updated_at,
    };
  }

  public async listAgents(filters?: { branchId?: string; status?: string }): Promise<MonitoringAgentRecord[]> {
    await this.ensureInitialized();
    let list = Array.from(this.agents.values());
    if (filters?.branchId) {
      list = list.filter(a => a.branch_id === filters.branchId);
    }
    if (filters?.status) {
      list = list.filter(a => a.status === filters.status);
    }
    return list.map(a => ({ ...a }));
  }

  public async findCustomerById(customerId: string): Promise<CustomerRecord | null> {
    await this.ensureInitialized();
    for (const customer of this.customers.values()) {
      if (customer.id === customerId) {
        return { ...customer };
      }
    }
    return null;
  }

  public async findBranchById(branchId: string): Promise<BranchRecord | null> {
    await this.ensureInitialized();
    for (const branch of this.branches.values()) {
      if (branch.id === branchId) {
        return { ...branch };
      }
    }
    return null;
  }

  public async updateHeartbeat(
    agentUuid: string,
    timestamp: string,
    hostname?: string,
    version?: string
  ): Promise<HeartbeatResult> {
    await this.ensureInitialized();
    const normalizedUuid = agentUuid.trim().toLowerCase();
    const agent = this.agents.get(normalizedUuid);
    if (!agent) {
      throw new Error(`Agent '${agentUuid}' not found.`);
    }

    let shouldUpdateTimestamp = true;
    if (agent.last_heartbeat) {
      const existingTime = new Date(agent.last_heartbeat).getTime();
      const newTime = new Date(timestamp).getTime();
      if (!isNaN(existingTime) && !isNaN(newTime) && newTime < existingTime) {
        shouldUpdateTimestamp = false;
      }
    }

    if (shouldUpdateTimestamp) {
      agent.last_heartbeat = timestamp;
    }
    agent.status = 'online';
    if (hostname) agent.agent_hostname = hostname.trim();
    if (version) agent.agent_version = version.trim();
    agent.updated_at = new Date().toISOString();
    await this.saveToDisk();

    return {
      agent_uuid: agent.agent_uuid,
      status: agent.status,
      last_heartbeat: agent.last_heartbeat || timestamp,
      updated: shouldUpdateTimestamp,
    };
  }

  public async findPrinterByIdentifier(branchId: string, deviceIdentifier: string): Promise<PrinterRecord | null> {
    await this.ensureInitialized();
    const normalizedIdentifier = deviceIdentifier.trim();
    for (const printer of this.printers.values()) {
      if (printer.branch_id === branchId && printer.device_identifier === normalizedIdentifier) {
        return { ...printer };
      }
    }
    return null;
  }

  public async findPrinterByName(branchId: string, printerName: string): Promise<PrinterRecord | null> {
    await this.ensureInitialized();
    const normalizedName = printerName.trim();
    for (const printer of this.printers.values()) {
      if (printer.branch_id === branchId && printer.printer_name.toLowerCase() === normalizedName.toLowerCase()) {
        return { ...printer };
      }
    }
    return null;
  }

  public async findPrinterById(printerId: string): Promise<PrinterRecord | null> {
    await this.ensureInitialized();
    const found = this.printers.get(printerId);
    return found ? { ...found } : null;
  }

  public async upsertPrinter(params: UpsertPrinterParams): Promise<PrinterRecord> {
    await this.ensureInitialized();
    let existing = await this.findPrinterByIdentifier(params.branch_id, params.device_identifier);
    if (!existing && params.printer_name) {
      existing = await this.findPrinterByName(params.branch_id, params.printer_name);
    }

    const nowIso = new Date().toISOString();
    if (existing) {
      existing.printer_name = params.printer_name.trim();
      existing.printer_type = params.printer_type.trim();
      if (params.manufacturer !== undefined) existing.manufacturer = params.manufacturer;
      if (params.model !== undefined) existing.model = params.model;
      existing.device_identifier = params.device_identifier.trim();
      if (params.is_active !== undefined) existing.is_active = params.is_active;
      existing.monitoring_agent_id = params.monitoring_agent_id;
      existing.updated_at = nowIso;
      this.printers.set(existing.id, existing);
      await this.saveToDisk();
      return { ...existing };
    } else {
      const newPrinter: PrinterRecord = {
        id: crypto.randomUUID(),
        branch_id: params.branch_id,
        monitoring_agent_id: params.monitoring_agent_id,
        printer_name: params.printer_name.trim(),
        printer_type: params.printer_type.trim(),
        manufacturer: params.manufacturer ?? null,
        model: params.model ?? null,
        device_identifier: params.device_identifier.trim(),
        is_active: params.is_active ?? true,
        created_at: nowIso,
        updated_at: nowIso,
      };
      this.printers.set(newPrinter.id, newPrinter);
      await this.saveToDisk();
      return { ...newPrinter };
    }
  }

  public async getPrinterStatus(printerId: string): Promise<PrinterStatusRecord | null> {
    await this.ensureInitialized();
    const found = this.printerStatuses.get(printerId);
    return found ? { ...found } : null;
  }

  public async upsertPrinterStatus(
    printerId: string,
    status: string,
    eventTimestamp: string
  ): Promise<{ printer_id: string; status: string; updated: boolean }> {
    await this.ensureInitialized();
    const existing = this.printerStatuses.get(printerId);
    const nowIso = new Date().toISOString();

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

      existing.status = status;
      existing.last_event_at = eventTimestamp;
      existing.updated_at = nowIso;
      await this.saveToDisk();
      return {
        printer_id: printerId,
        status: existing.status,
        updated: true,
      };
    } else {
      const record: PrinterStatusRecord = {
        printer_id: printerId,
        status,
        last_event_at: eventTimestamp,
        updated_at: nowIso,
      };
      this.printerStatuses.set(printerId, record);
      await this.saveToDisk();
      return {
        printer_id: printerId,
        status: record.status,
        updated: true,
      };
    }
  }

  /**
   * Seeds a test printer for testing purposes.
   */
  public seedPrinter(printer: Partial<PrinterRecord> & { branch_id: string; printer_name: string; printer_type: string }): PrinterRecord {
    const id = printer.id || crypto.randomUUID();
    const record: PrinterRecord = {
      id,
      branch_id: printer.branch_id,
      monitoring_agent_id: printer.monitoring_agent_id ?? null,
      printer_name: printer.printer_name,
      printer_type: printer.printer_type,
      manufacturer: printer.manufacturer ?? null,
      model: printer.model ?? null,
      device_identifier: printer.device_identifier ?? null,
      is_active: printer.is_active ?? true,
      created_at: printer.created_at || new Date().toISOString(),
      updated_at: printer.updated_at || new Date().toISOString(),
    };
    this.printers.set(record.id, record);
    return record;
  }

  /**
   * Seeds a test printer status.
   */
  public seedPrinterStatus(status: { printer_id: string; status: string; last_event_at?: string; updated_at?: string }): PrinterStatusRecord {
    const record: PrinterStatusRecord = {
      printer_id: status.printer_id,
      status: status.status,
      last_event_at: status.last_event_at || new Date().toISOString(),
      updated_at: status.updated_at || new Date().toISOString(),
    };
    this.printerStatuses.set(status.printer_id, record);
    return record;
  }

  public async listBranches(customerId?: string): Promise<BranchRecord[]> {
    await this.ensureInitialized();
    const branches = Array.from(this.branches.values()).map(b => ({ ...b }));
    if (customerId) {
      return branches
        .filter(b => b.customer_id === customerId)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    }
    return branches.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }

  public async listPrinters(filters?: { branchId?: string }): Promise<PrinterRecord[]> {
    await this.ensureInitialized();
    let printers = Array.from(this.printers.values()).map(p => ({ ...p }));
    if (filters?.branchId) {
      printers = printers.filter(p => p.branch_id === filters.branchId);
    }
    return printers.sort((a, b) => a.printer_name.localeCompare(b.printer_name, undefined, { numeric: true, sensitivity: 'base' }));
  }

  public async getMonitoringOverview(customerId?: string): Promise<MonitoringOverviewResult> {
    await this.ensureInitialized();
    const customers = Array.from(this.customers.values());
    const customer = customerId
      ? customers.find(c => c.id === customerId) || null
      : customers[0] || null;

    const branches = Array.from(this.branches.values()).filter(b => !customerId || b.customer_id === customerId);
    const agents = Array.from(this.agents.values());
    const printers = Array.from(this.printers.values());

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
        const st = this.printerStatuses.get(p.id)?.status || 'disconnected';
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
      const statusRec = this.printerStatuses.get(p.id);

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
    await this.ensureInitialized();
    let list = Array.from(this.customers.values()).map(c => ({ ...c }));
    if (search && search.trim().length > 0) {
      const q = search.trim().toLowerCase();
      list = list.filter(c => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q));
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }

  public async createCustomer(params: { name: string; code: string; status?: 'active' | 'inactive' | 'suspended' }): Promise<CustomerRecord> {
    await this.ensureInitialized();
    const code = params.code.trim().toUpperCase();
    if (this.customers.has(code)) {
      throw new Error(`Customer with code '${params.code}' already exists.`);
    }

    const record: CustomerRecord = {
      id: crypto.randomUUID(),
      name: params.name.trim(),
      code,
      status: params.status || 'active',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.customers.set(code, record);
    await this.saveToDisk();
    return { ...record };
  }

  public async updateCustomer(id: string, params: { name?: string; code?: string; status?: 'active' | 'inactive' | 'suspended' }): Promise<CustomerRecord> {
    await this.ensureInitialized();
    const existing = await this.findCustomerById(id);
    if (!existing) {
      throw new Error(`Customer with ID '${id}' not found.`);
    }

    const prevCode = existing.code;
    if (params.code !== undefined) {
      const newCode = params.code.trim().toUpperCase();
      if (newCode !== prevCode && this.customers.has(newCode)) {
        throw new Error(`Customer with code '${params.code}' already exists.`);
      }
      this.customers.delete(prevCode);
      existing.code = newCode;
    }

    if (params.name !== undefined) existing.name = params.name.trim();
    if (params.status !== undefined) existing.status = params.status;
    existing.updated_at = new Date().toISOString();
    this.customers.set(existing.code, existing);

    await this.saveToDisk();
    return { ...existing };
  }

  public async createBranch(params: { customer_id: string; branch_code: string; name: string; city?: string | null; country?: string | null; is_active?: boolean }): Promise<BranchRecord> {
    await this.ensureInitialized();
    const customer = await this.findCustomerById(params.customer_id);
    if (!customer) {
      throw new Error(`Customer with ID '${params.customer_id}' does not exist.`);
    }

    const branchCode = params.branch_code.trim().toUpperCase();
    const key = `${params.customer_id}:${branchCode}`;
    if (this.branches.has(key)) {
      throw new Error(`Branch with code '${params.branch_code}' already exists for this customer.`);
    }

    const record: BranchRecord = {
      id: crypto.randomUUID(),
      customer_id: params.customer_id,
      branch_code: branchCode,
      name: params.name.trim(),
      city: params.city !== undefined ? params.city?.trim() || null : null,
      country: params.country !== undefined ? params.country?.trim() || 'SA' : 'SA',
      is_active: params.is_active ?? true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.branches.set(key, record);
    await this.saveToDisk();
    return { ...record };
  }

  public async updateBranch(id: string, params: { branch_code?: string; name?: string; city?: string | null; country?: string | null; is_active?: boolean }): Promise<BranchRecord> {
    await this.ensureInitialized();
    const existing = await this.findBranchById(id);
    if (!existing) {
      throw new Error(`Branch with ID '${id}' not found.`);
    }

    const oldKey = `${existing.customer_id}:${existing.branch_code}`;
    if (params.branch_code !== undefined) {
      const newCode = params.branch_code.trim().toUpperCase();
      const newKey = `${existing.customer_id}:${newCode}`;

      if (newCode !== existing.branch_code && this.branches.has(newKey)) {
        throw new Error(`Branch with code '${params.branch_code}' already exists for this customer.`);
      }

      this.branches.delete(oldKey);
      existing.branch_code = newCode;
    }

    if (params.name !== undefined) existing.name = params.name.trim();
    if (params.city !== undefined) existing.city = params.city?.trim() || null;
    if (params.country !== undefined) existing.country = params.country?.trim() || 'SA';
    if (params.is_active !== undefined) existing.is_active = params.is_active;
    existing.updated_at = new Date().toISOString();
    this.branches.set(`${existing.customer_id}:${existing.branch_code}`, existing);

    await this.saveToDisk();
    return { ...existing };
  }

  public async deleteBranch(id: string): Promise<{ deleted: boolean; branch_id: string }> {
    await this.ensureInitialized();
    const existing = await this.findBranchById(id);
    if (!existing) {
      throw new Error(`Branch with ID '${id}' not found.`);
    }

    // 1. Delete all associated printers and their status records
    await this.deleteAllPrintersInternal(id);

    // 2. Remove any monitoring agents registered under this branch
    for (const [agentId, agent] of this.agents.entries()) {
      if (agent.branch_id === id) {
        this.agents.delete(agentId);
      }
    }

    // 3. Remove branch
    const key = `${existing.customer_id}:${existing.branch_code}`;
    this.branches.delete(key);

    await this.saveToDisk();
    return { deleted: true, branch_id: id };
  }

  private deleteAllPrintersInternal(branchId?: string): number {
    let count = 0;
    if (branchId) {
      for (const [id, p] of this.printers.entries()) {
        if (p.branch_id === branchId) {
          this.printers.delete(id);
          this.printerStatuses.delete(id);
          count++;
        }
      }
    } else {
      count = this.printers.size;
      this.printers.clear();
      this.printerStatuses.clear();
    }
    return count;
  }

  public async deleteAllPrinters(branchId?: string): Promise<{ deleted: number }> {
    await this.ensureInitialized();
    const count = this.deleteAllPrintersInternal(branchId);
    await this.saveToDisk();
    return { deleted: count };
  }
}
