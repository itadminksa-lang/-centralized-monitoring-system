/**
 * Central Control Plane API — Agent Registration Service
 * 
 * Implements strict payload schema validation, tenant/branch resolution,
 * and registration ingestion lifecycle logic.
 */

import { ApiError } from '../middleware/errorHandler.js';
import { AuthenticatedAgentContext } from '../middleware/agentAuth.js';
import {
  BranchRecord,
  CustomerRecord,
  IAgentRepository,
  MonitoringAgentRecord,
  RegisterAgentParams,
  RegistrationResult,
} from '../repositories/types.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IDENTIFIER_LENGTH = 64;
const MAX_PAYLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_STATUS_MAP: Record<string, string> = {
  connected: 'connected',
  disconnected: 'disconnected',
  paper_jam: 'PAPER_JAM',
  paper_out: 'PAPER_OUT',
  door_open: 'DOOR_OPEN',
  toner_low: 'TONER_LOW',
  busy: 'BUSY',
  printing: 'PRINTING',
  paused: 'PAUSED',
};

export interface InboundRegistrationPayload {
  agent_uuid: string;
  hostname: string;
  agent_version: string;
  registration_timestamp: string;
  platform?: string;
  operating_system?: string;
  customer_code?: string;
  branch_code?: string;
  protocol_version?: string;
  request_id?: string;
}

export interface HeartbeatPayload {
  agent_uuid: string;
  agent_version: string;
  hostname: string;
  timestamp: string;
  customer_code?: string;
  branch_code?: string;
  protocol_version?: string;
  request_id?: string;
}

export interface PrinterSnapshotItem {
  device_identifier: string;
  printer_name: string;
  printer_type: string;
  status: string;
  manufacturer?: string;
  model?: string;
  is_active?: boolean;
}

export interface PrinterSnapshotPayload {
  agent_uuid: string;
  timestamp: string;
  printers: PrinterSnapshotItem[];
  customer_code?: string;
  branch_code?: string;
  protocol_version?: string;
  request_id?: string;
}

export interface PrinterStatusChangeItem {
  device_identifier: string;
  printer_name: string;
  printer_type: string;
  previous_status?: string;
  new_status: string;
  changed_at: string;
}

export interface PrinterStatusChangePayload {
  agent_uuid: string;
  timestamp: string;
  changes: PrinterStatusChangeItem[];
  customer_code?: string;
  branch_code?: string;
  protocol_version?: string;
  request_id?: string;
}

export class AgentService {
  constructor(private readonly repository: IAgentRepository) {}

  /**
   * Validates code identifier strings (customer_code, branch_code).
   */
  private validateCodeIdentifier(val: unknown, fieldName: string): string {
    if (val === undefined || val === null) {
      throw ApiError.badRequest(`Missing required field '${fieldName}'.`);
    }
    if (typeof val !== 'string') {
      throw ApiError.badRequest(`Field '${fieldName}' must be a string.`);
    }
    const clean = val.trim();
    if (!clean) {
      throw ApiError.badRequest(`Field '${fieldName}' cannot be empty or whitespace only.`);
    }
    if (clean.length > MAX_IDENTIFIER_LENGTH) {
      throw ApiError.badRequest(
        `Field '${fieldName}' exceeds maximum length of ${MAX_IDENTIFIER_LENGTH} characters.`
      );
    }
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i);
      if (code < 32 || code === 127) {
        throw ApiError.badRequest(`Field '${fieldName}' contains invalid control characters.`);
      }
    }
    return clean;
  }

  /**
   * Validates ISO 8601 UTC timestamp format.
   */
  private validateTimestamp(val: unknown, fieldName: string): string {
    if (typeof val !== 'string' || !val.trim()) {
      throw ApiError.badRequest(`Missing required field '${fieldName}'.`);
    }
    const clean = val.trim();
    const date = new Date(clean);
    if (isNaN(date.getTime())) {
      throw ApiError.badRequest(`Field '${fieldName}' must be a valid ISO 8601 UTC timestamp.`);
    }
    return clean;
  }

  /**
   * Validates inbound registration payload schema.
   */
  public validateRegistrationPayload(body: unknown): RegisterAgentParams {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw ApiError.badRequest('Request body must be a valid JSON object.');
    }

    const payload = body as Record<string, unknown>;

    // 1. Validate agent_uuid
    const rawUuid = payload.agent_uuid;
    if (typeof rawUuid !== 'string' || !UUID_REGEX.test(rawUuid.trim())) {
      throw ApiError.badRequest(
        "Field 'agent_uuid' must be a valid RFC 4122 UUIDv4 string."
      );
    }
    const agent_uuid = rawUuid.trim().toLowerCase();

    // 2. Validate hostname
    const rawHostname = payload.hostname;
    if (typeof rawHostname !== 'string' || !rawHostname.trim()) {
      throw ApiError.badRequest("Field 'hostname' cannot be empty.");
    }
    if (rawHostname.trim().length > 255) {
      throw ApiError.badRequest("Field 'hostname' cannot exceed 255 characters.");
    }
    const hostname = rawHostname.trim();

    // 3. Validate agent_version
    const rawVersion = payload.agent_version;
    if (typeof rawVersion !== 'string' || !rawVersion.trim()) {
      throw ApiError.badRequest("Field 'agent_version' cannot be empty.");
    }
    if (rawVersion.trim().length > 32) {
      throw ApiError.badRequest("Field 'agent_version' cannot exceed 32 characters.");
    }
    const agent_version = rawVersion.trim();

    // 4. Validate registration_timestamp
    const registration_timestamp = this.validateTimestamp(
      payload.registration_timestamp,
      'registration_timestamp'
    );

    // 5. Validate customer_code & branch_code
    const customer_code = this.validateCodeIdentifier(payload.customer_code, 'customer_code');
    const branch_code = this.validateCodeIdentifier(payload.branch_code, 'branch_code');

    // 6. Optional platform metadata
    const platform = typeof payload.platform === 'string' ? payload.platform.slice(0, 64) : undefined;
    const operating_system = typeof payload.operating_system === 'string' ? payload.operating_system.slice(0, 255) : undefined;

    return {
      agent_uuid,
      hostname,
      agent_version,
      customer_code,
      branch_code,
      registration_timestamp,
      platform,
      operating_system,
    };
  }

  /**
   * Registers an agent with the central control plane.
   */
  public async registerAgent(payload: InboundRegistrationPayload): Promise<RegistrationResult> {
    const params = this.validateRegistrationPayload(payload);

    try {
      const result = await this.repository.registerAgent(params);
      return result;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Customer with code') || msg.includes('customer_code')) {
        throw ApiError.notFound(msg);
      }
      if (msg.includes('Branch with code') || msg.includes('branch_code')) {
        throw ApiError.notFound(msg);
      }
      if (msg.includes('inactive') || msg.includes('suspended')) {
        throw ApiError.forbidden(msg);
      }
      throw ApiError.internal(`Agent registration failed: ${msg}`);
    }
  }

  /**
   * Verifies agent registration status by UUID.
   */
  public async getAgentStatus(agentUuid: string): Promise<{ registered: boolean; agent: unknown }> {
    if (!agentUuid || !UUID_REGEX.test(agentUuid.trim())) {
      throw ApiError.badRequest("Parameter 'agentUuid' must be a valid RFC 4122 UUID string.");
    }

    const agent = await this.repository.findAgentByUuid(agentUuid.trim().toLowerCase());
    if (!agent) {
      return {
        registered: false,
        agent: null,
      };
    }

    return {
      registered: true,
      agent: {
        agent_uuid: agent.agent_uuid,
        hostname: agent.agent_hostname,
        version: agent.agent_version,
        status: agent.status,
        last_heartbeat: agent.last_heartbeat,
        created_at: agent.created_at,
        updated_at: agent.updated_at,
      },
    };
  }

  /**
   * Enforces 5MB maximum payload limit.
   */
  private checkPayloadSize(body: unknown): void {
    const jsonStr = JSON.stringify(body);
    if (jsonStr && jsonStr.length > MAX_PAYLOAD_BYTES) {
      throw ApiError.payloadTooLarge('Payload exceeds maximum allowable limit of 5MB.');
    }
  }

  /**
   * Normalizes and validates printer status values.
   */
  private validatePrinterStatus(rawStatus: unknown, fieldName: string): string {
    if (typeof rawStatus !== 'string' || !rawStatus.trim()) {
      throw ApiError.badRequest(`Missing or empty required field '${fieldName}'.`);
    }
    const clean = rawStatus.trim().toLowerCase();
    const normalized = ALLOWED_STATUS_MAP[clean];
    if (!normalized) {
      throw ApiError.badRequest(
        `Invalid status '${rawStatus}' for field '${fieldName}'. Allowed values: ${Object.keys(ALLOWED_STATUS_MAP).join(', ')}.`
      );
    }
    return normalized;
  }

  /**
   * Validates inbound heartbeat payload.
   */
  public validateHeartbeatPayload(body: unknown): HeartbeatPayload {
    this.checkPayloadSize(body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw ApiError.badRequest('Request body must be a valid JSON object.');
    }

    const payload = body as Record<string, unknown>;

    const rawUuid = payload.agent_uuid;
    if (typeof rawUuid !== 'string' || !UUID_REGEX.test(rawUuid.trim())) {
      throw ApiError.badRequest("Field 'agent_uuid' must be a valid RFC 4122 UUIDv4 string.");
    }
    const agent_uuid = rawUuid.trim().toLowerCase();

    const rawHostname = payload.hostname;
    if (typeof rawHostname !== 'string' || !rawHostname.trim()) {
      throw ApiError.badRequest("Field 'hostname' cannot be empty.");
    }
    if (rawHostname.trim().length > 255) {
      throw ApiError.badRequest("Field 'hostname' cannot exceed 255 characters.");
    }
    const hostname = rawHostname.trim();

    const rawVersion = payload.agent_version;
    if (typeof rawVersion !== 'string' || !rawVersion.trim()) {
      throw ApiError.badRequest("Field 'agent_version' cannot be empty.");
    }
    if (rawVersion.trim().length > 32) {
      throw ApiError.badRequest("Field 'agent_version' cannot exceed 32 characters.");
    }
    const agent_version = rawVersion.trim();

    const timestamp = this.validateTimestamp(payload.timestamp, 'timestamp');

    const customer_code = typeof payload.customer_code === 'string' ? payload.customer_code.trim() : undefined;
    const branch_code = typeof payload.branch_code === 'string' ? payload.branch_code.trim() : undefined;
    const protocol_version = typeof payload.protocol_version === 'string' ? payload.protocol_version.trim() : undefined;
    const request_id = typeof payload.request_id === 'string' ? payload.request_id.trim() : undefined;

    return {
      agent_uuid,
      hostname,
      agent_version,
      timestamp,
      customer_code,
      branch_code,
      protocol_version,
      request_id,
    };
  }

  /**
   * Validates inbound printer snapshot payload.
   */
  public validatePrinterSnapshotPayload(body: unknown): PrinterSnapshotPayload {
    this.checkPayloadSize(body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw ApiError.badRequest('Request body must be a valid JSON object.');
    }

    const payload = body as Record<string, unknown>;

    const rawUuid = payload.agent_uuid;
    if (typeof rawUuid !== 'string' || !UUID_REGEX.test(rawUuid.trim())) {
      throw ApiError.badRequest("Field 'agent_uuid' must be a valid RFC 4122 UUIDv4 string.");
    }
    const agent_uuid = rawUuid.trim().toLowerCase();

    const timestamp = this.validateTimestamp(payload.timestamp, 'timestamp');

    if (!Array.isArray(payload.printers)) {
      throw ApiError.badRequest("Field 'printers' must be an array.");
    }

    const printers: PrinterSnapshotItem[] = payload.printers.map((p, index) => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        throw ApiError.badRequest(`Printer at index ${index} must be a valid object.`);
      }
      const rawPrinter = p as Record<string, unknown>;

      const rawDevId = rawPrinter.device_identifier;
      if (typeof rawDevId !== 'string' || !rawDevId.trim()) {
        throw ApiError.badRequest(`Printer at index ${index} missing 'device_identifier'.`);
      }
      if (rawDevId.trim().length > 255) {
        throw ApiError.badRequest(`Printer at index ${index} 'device_identifier' exceeds 255 characters.`);
      }

      const rawName = rawPrinter.printer_name;
      if (typeof rawName !== 'string' || !rawName.trim()) {
        throw ApiError.badRequest(`Printer at index ${index} missing 'printer_name'.`);
      }
      if (rawName.trim().length > 255) {
        throw ApiError.badRequest(`Printer at index ${index} 'printer_name' exceeds 255 characters.`);
      }

      const rawType = rawPrinter.printer_type;
      if (typeof rawType !== 'string' || !rawType.trim()) {
        throw ApiError.badRequest(`Printer at index ${index} missing 'printer_type'.`);
      }

      const status = this.validatePrinterStatus(rawPrinter.status, `printers[${index}].status`);

      const manufacturer = typeof rawPrinter.manufacturer === 'string' ? rawPrinter.manufacturer.trim().slice(0, 128) : undefined;
      const model = typeof rawPrinter.model === 'string' ? rawPrinter.model.trim().slice(0, 128) : undefined;
      const is_active = typeof rawPrinter.is_active === 'boolean' ? rawPrinter.is_active : true;

      return {
        device_identifier: rawDevId.trim(),
        printer_name: rawName.trim(),
        printer_type: rawType.trim(),
        status,
        manufacturer,
        model,
        is_active,
      };
    });

    const customer_code = typeof payload.customer_code === 'string' ? payload.customer_code.trim() : undefined;
    const branch_code = typeof payload.branch_code === 'string' ? payload.branch_code.trim() : undefined;
    const protocol_version = typeof payload.protocol_version === 'string' ? payload.protocol_version.trim() : undefined;
    const request_id = typeof payload.request_id === 'string' ? payload.request_id.trim() : undefined;

    return {
      agent_uuid,
      timestamp,
      printers,
      customer_code,
      branch_code,
      protocol_version,
      request_id,
    };
  }

  /**
   * Validates inbound printer status change differential payload.
   */
  public validatePrinterStatusChangePayload(body: unknown): PrinterStatusChangePayload {
    this.checkPayloadSize(body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw ApiError.badRequest('Request body must be a valid JSON object.');
    }

    const payload = body as Record<string, unknown>;

    const rawUuid = payload.agent_uuid;
    if (typeof rawUuid !== 'string' || !UUID_REGEX.test(rawUuid.trim())) {
      throw ApiError.badRequest("Field 'agent_uuid' must be a valid RFC 4122 UUIDv4 string.");
    }
    const agent_uuid = rawUuid.trim().toLowerCase();

    const timestamp = this.validateTimestamp(payload.timestamp, 'timestamp');

    if (!Array.isArray(payload.changes)) {
      throw ApiError.badRequest("Field 'changes' must be an array.");
    }
    if (payload.changes.length === 0) {
      throw ApiError.badRequest("Field 'changes' cannot be empty. Must include at least one status transition.");
    }

    const changes: PrinterStatusChangeItem[] = payload.changes.map((c, index) => {
      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        throw ApiError.badRequest(`Change at index ${index} must be a valid object.`);
      }
      const rawChange = c as Record<string, unknown>;

      const rawDevId = rawChange.device_identifier;
      if (typeof rawDevId !== 'string' || !rawDevId.trim()) {
        throw ApiError.badRequest(`Change at index ${index} missing 'device_identifier'.`);
      }

      const rawName = rawChange.printer_name;
      if (typeof rawName !== 'string' || !rawName.trim()) {
        throw ApiError.badRequest(`Change at index ${index} missing 'printer_name'.`);
      }

      const rawType = rawChange.printer_type;
      if (typeof rawType !== 'string' || !rawType.trim()) {
        throw ApiError.badRequest(`Change at index ${index} missing 'printer_type'.`);
      }

      const new_status = this.validatePrinterStatus(rawChange.new_status, `changes[${index}].new_status`);
      const previous_status = rawChange.previous_status
        ? this.validatePrinterStatus(rawChange.previous_status, `changes[${index}].previous_status`)
        : undefined;

      const changed_at = this.validateTimestamp(rawChange.changed_at, `changes[${index}].changed_at`);

      return {
        device_identifier: rawDevId.trim(),
        printer_name: rawName.trim(),
        printer_type: rawType.trim(),
        previous_status,
        new_status,
        changed_at,
      };
    });

    const customer_code = typeof payload.customer_code === 'string' ? payload.customer_code.trim() : undefined;
    const branch_code = typeof payload.branch_code === 'string' ? payload.branch_code.trim() : undefined;
    const protocol_version = typeof payload.protocol_version === 'string' ? payload.protocol_version.trim() : undefined;
    const request_id = typeof payload.request_id === 'string' ? payload.request_id.trim() : undefined;

    return {
      agent_uuid,
      timestamp,
      changes,
      customer_code,
      branch_code,
      protocol_version,
      request_id,
    };
  }

  /**
   * Resolves agent record, branch, and customer, validating ownership and tenant isolation.
   */
  private async resolveAndAuthorizeAgentContext(
    agentUuid: string,
    customerCode?: string,
    branchCode?: string,
    authContext?: AuthenticatedAgentContext
  ): Promise<{ agent: MonitoringAgentRecord; branch: BranchRecord; customer: CustomerRecord }> {
    // 1. If auth header specified an agent UUID, ensure it matches payload
    if (authContext?.agentUuid) {
      if (authContext.agentUuid.trim().toLowerCase() !== agentUuid.toLowerCase()) {
        throw ApiError.forbidden('Authenticated agent identity does not match payload agent_uuid.');
      }
    }

    // 2. Fetch agent from database
    const agent = await this.repository.findAgentByUuid(agentUuid.toLowerCase());
    if (!agent) {
      throw ApiError.notFound(`Monitoring agent '${agentUuid}' is not registered with this control plane.`);
    }

    // 3. Fetch branch
    const branch = await this.repository.findBranchById(agent.branch_id);
    if (!branch) {
      throw ApiError.notFound(`Branch for agent '${agentUuid}' not found.`);
    }
    if (!branch.is_active) {
      throw ApiError.forbidden(`Branch '${branch.branch_code}' is inactive.`);
    }

    // 4. Fetch customer
    const customer = await this.repository.findCustomerById(branch.customer_id);
    if (!customer) {
      throw ApiError.notFound(`Customer for agent '${agentUuid}' not found.`);
    }
    if (customer.status !== 'active') {
      throw ApiError.forbidden(`Customer '${customer.code}' is ${customer.status}.`);
    }

    // 5. Tenant isolation check: never trust payload customer/branch over authenticated state
    if (customerCode) {
      if (customerCode.trim().toUpperCase() !== customer.code.toUpperCase()) {
        throw ApiError.forbidden(
          `Cross-customer telemetry ingestion rejected: customer '${customerCode}' does not match agent customer '${customer.code}'.`
        );
      }
    }

    if (branchCode) {
      if (branchCode.trim().toUpperCase() !== branch.branch_code.toUpperCase()) {
        throw ApiError.forbidden(
          `Cross-branch telemetry ingestion rejected: branch '${branchCode}' does not match agent branch '${branch.branch_code}'.`
        );
      }
    }

    return { agent, branch, customer };
  }

  /**
   * Ingests agent heartbeat.
   */
  public async handleHeartbeat(
    body: unknown,
    authContext?: AuthenticatedAgentContext
  ): Promise<{
    status: string;
    agent_uuid: string;
    last_heartbeat: string;
    agent_status: string;
    updated: boolean;
    message: string;
  }> {
    const payload = this.validateHeartbeatPayload(body);
    const { agent } = await this.resolveAndAuthorizeAgentContext(
      payload.agent_uuid,
      payload.customer_code,
      payload.branch_code,
      authContext
    );

    const result = await this.repository.updateHeartbeat(
      agent.agent_uuid,
      payload.timestamp,
      payload.hostname,
      payload.agent_version
    );

    return {
      status: 'ok',
      agent_uuid: agent.agent_uuid,
      last_heartbeat: result.last_heartbeat,
      agent_status: result.status,
      updated: result.updated,
      message: 'Heartbeat processed successfully.',
    };
  }

  /**
   * Ingests complete printer inventory snapshot.
   */
  public async handlePrinterSnapshot(
    body: unknown,
    authContext?: AuthenticatedAgentContext
  ): Promise<{
    status: string;
    agent_uuid: string;
    branch_code: string;
    customer_code: string;
    printers_count: number;
    message: string;
  }> {
    const payload = this.validatePrinterSnapshotPayload(body);
    const { agent, branch, customer } = await this.resolveAndAuthorizeAgentContext(
      payload.agent_uuid,
      payload.customer_code,
      payload.branch_code,
      authContext
    );

    // Update agent heartbeat timestamp as well
    await this.repository.updateHeartbeat(agent.agent_uuid, payload.timestamp);

    for (const item of payload.printers) {
      const printer = await this.repository.upsertPrinter({
        branch_id: branch.id,
        monitoring_agent_id: agent.id,
        printer_name: item.printer_name,
        printer_type: item.printer_type,
        manufacturer: item.manufacturer,
        model: item.model,
        device_identifier: item.device_identifier,
        is_active: item.is_active,
      });

      await this.repository.upsertPrinterStatus(printer.id, item.status, payload.timestamp);
    }

    return {
      status: 'ok',
      agent_uuid: agent.agent_uuid,
      branch_code: branch.branch_code,
      customer_code: customer.code,
      printers_count: payload.printers.length,
      message: 'Printer snapshot processed successfully.',
    };
  }

  /**
   * Ingests differential printer status changes.
   */
  public async handlePrinterStatus(
    body: unknown,
    authContext?: AuthenticatedAgentContext
  ): Promise<{
    status: string;
    agent_uuid: string;
    branch_code: string;
    customer_code: string;
    changes_count: number;
    message: string;
  }> {
    const payload = this.validatePrinterStatusChangePayload(body);
    const { agent, branch, customer } = await this.resolveAndAuthorizeAgentContext(
      payload.agent_uuid,
      payload.customer_code,
      payload.branch_code,
      authContext
    );

    // Update agent heartbeat timestamp
    await this.repository.updateHeartbeat(agent.agent_uuid, payload.timestamp);

    for (const change of payload.changes) {
      // Look up printer scoped strictly to agent's branch
      let printer = await this.repository.findPrinterByIdentifier(branch.id, change.device_identifier);
      if (!printer && change.printer_name) {
        printer = await this.repository.findPrinterByName(branch.id, change.printer_name);
      }

      if (!printer) {
        // Auto-provision printer if not yet recorded in inventory
        printer = await this.repository.upsertPrinter({
          branch_id: branch.id,
          monitoring_agent_id: agent.id,
          printer_name: change.printer_name,
          printer_type: change.printer_type,
          device_identifier: change.device_identifier,
        });
      }

      await this.repository.upsertPrinterStatus(printer.id, change.new_status, change.changed_at);
    }

    return {
      status: 'ok',
      agent_uuid: agent.agent_uuid,
      branch_code: branch.branch_code,
      customer_code: customer.code,
      changes_count: payload.changes.length,
      message: 'Printer status changes processed successfully.',
    };
  }
}
