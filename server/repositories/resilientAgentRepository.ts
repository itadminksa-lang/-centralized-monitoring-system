/**
 * Central Control Plane API — Resilient Agent Repository
 *
 * Provides high-availability failover with:
 * - Circuit breaker & exponential backoff auto-retry (never permanently stuck offline)
 * - Fast bounded timeouts on recovery probes so unreachable databases never hang requests
 * - Disk-persisted fallback repository (MemoryAgentRepository) across restarts
 * - Disk-persisted offline write queue that automatically replays mutations when primary recovers
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import {
  BranchRecord,
  CustomerRecord,
  FailoverStatusSnapshot,
  HeartbeatResult,
  IAgentRepository,
  MonitoringAgentRecord,
  MonitoringOverviewResult,
  PrinterRecord,
  PrinterStatusRecord,
  RegisterAgentParams,
  RegistrationResult,
  UpsertPrinterParams,
} from './types.js';
import { MemoryAgentRepository } from './memoryAgentRepository.js';

export interface ResilientRepoOptions {
  initialRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  probeTimeoutMs?: number;
  operationTimeoutMs?: number;
  failureThreshold?: number;
  persistQueueToDisk?: boolean;
  queueFilePath?: string;
}

type CircuitState = 'online' | 'offline' | 'half_open';

type PendingMutation =
  | { id: string; created_at: string; op: 'registerAgent'; local_agent_id?: string; params: RegisterAgentParams }
  | { id: string; created_at: string; op: 'updateHeartbeat'; params: { agentUuid: string; timestamp: string; hostname?: string; version?: string } }
  | { id: string; created_at: string; op: 'upsertPrinter'; local_id?: string; params: UpsertPrinterParams }
  | { id: string; created_at: string; op: 'upsertPrinterStatus'; params: { printerId: string; status: string; eventTimestamp: string } }
  | { id: string; created_at: string; op: 'createCustomer'; local_id?: string; params: { name: string; code: string; status?: 'active' | 'inactive' | 'suspended' } }
  | { id: string; created_at: string; op: 'updateCustomer'; params: { id: string; updates: { name?: string; code?: string; status?: 'active' | 'inactive' | 'suspended' } } }
  | { id: string; created_at: string; op: 'createBranch'; local_id?: string; params: { customer_id: string; customer_code?: string; branch_code: string; name: string; city?: string | null; country?: string | null; is_active?: boolean } }
  | { id: string; created_at: string; op: 'updateBranch'; params: { id: string; updates: { branch_code?: string; name?: string; city?: string | null; country?: string | null; is_active?: boolean } } }
  | { id: string; created_at: string; op: 'deleteBranch'; params: { id: string } }
  | { id: string; created_at: string; op: 'deleteAllPrinters'; params: { branchId?: string } };

const DEFAULT_QUEUE_FILE = path.resolve(process.cwd(), '.data', 'agent-sync-queue.json');
const MAX_QUEUE_LENGTH = 1000;

function sanitizeFailoverError(err: unknown): string {
  const raw = String((err as any)?.message || err || 'Primary database unreachable');
  const lower = raw.toLowerCase();
  if (lower.includes('probe_timeout') || lower.includes('db_timeout')) {
    return 'Primary database connection timed out';
  }
  if (lower.includes('enotfound') || lower.includes('eai_again')) {
    return 'Primary database DNS lookup failed';
  }
  if (lower.includes('econnrefused')) {
    return 'Primary database refused connection';
  }
  if (lower.includes('etimedout')) {
    return 'Primary database network timed out';
  }
  if (
    lower.includes('526') ||
    lower.includes('525') ||
    lower.includes('invalid ssl') ||
    lower.includes('cloudflare') ||
    lower.includes('<html') ||
    lower.includes('<!doctype')
  ) {
    return 'Primary database upstream gateway/SSL error';
  }
  if (lower.includes('502') || lower.includes('503') || lower.includes('504') || lower.includes('52')) {
    return 'Primary database upstream gateway unavailable';
  }
  if (lower.includes('fetch failed') || lower.includes('network')) {
    return 'Primary database network error';
  }
  return 'Primary database temporarily unavailable';
}

export class ResilientAgentRepository implements IAgentRepository {
  private primary: IAgentRepository | null;
  private fallback: MemoryAgentRepository;
  private circuitState: CircuitState;
  private consecutiveFailures = 0;
  private currentBackoffMs: number;
  private initialRetryDelayMs: number;
  private maxRetryDelayMs: number;
  private probeTimeoutMs: number;
  private operationTimeoutMs: number;
  private failureThreshold: number;
  private nextRetryAt: number | null = null;
  private lastFailureAt: string | null = null;
  private lastRecoveredAt: string | null = null;
  private lastError: string | null = null;

  private recoveryPromise: Promise<boolean> | null = null;
  private flushPromise: Promise<void> | null = null;

  private pendingQueue: PendingMutation[] = [];
  private idMap: Map<string, string> = new Map();
  private persistQueueToDisk: boolean;
  private queueFilePath: string;
  private queueInitialized = false;
  private queueInitPromise: Promise<void> | null = null;
  private queueWriteChain: Promise<void> = Promise.resolve();

  constructor(
    primary: IAgentRepository | null,
    fallback: MemoryAgentRepository,
    supabaseUrlOrOptions?: string | ResilientRepoOptions,
    extraOptions?: ResilientRepoOptions
  ) {
    const opts: ResilientRepoOptions =
      typeof supabaseUrlOrOptions === 'object' && supabaseUrlOrOptions !== null
        ? supabaseUrlOrOptions
        : extraOptions || {};

    this.primary = primary;
    this.fallback = fallback;

    this.initialRetryDelayMs = Math.max(opts.initialRetryDelayMs ?? 15_000, 10);
    this.maxRetryDelayMs = Math.max(opts.maxRetryDelayMs ?? 300_000, this.initialRetryDelayMs);
    this.probeTimeoutMs = Math.max(opts.probeTimeoutMs ?? 3_000, 20);
    this.operationTimeoutMs = Math.max(opts.operationTimeoutMs ?? 8_000, this.probeTimeoutMs);
    this.failureThreshold = Math.max(opts.failureThreshold ?? 1, 1);

    this.currentBackoffMs = this.initialRetryDelayMs;
    this.persistQueueToDisk = opts.persistQueueToDisk ?? false;
    this.queueFilePath = opts.queueFilePath
      ? path.resolve(opts.queueFilePath)
      : DEFAULT_QUEUE_FILE;

    // Never permanently lock offline on startup: start online if primary exists,
    // or local-only if no primary is configured.
    this.circuitState = primary ? 'online' : 'offline';
  }

  private async ensureQueueInitialized(): Promise<void> {
    if (this.queueInitialized) return;
    if (this.queueInitPromise) return this.queueInitPromise;

    this.queueInitPromise = (async () => {
      if (this.persistQueueToDisk) {
        try {
          const raw = await fs.readFile(this.queueFilePath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.pendingQueue = parsed.slice(0, MAX_QUEUE_LENGTH);
          }
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[Database HA] Failed reading sync queue from disk:', err?.message);
          }
        }
      }
      this.queueInitialized = true;
    })();

    return this.queueInitPromise;
  }

  private async saveQueueToDisk(): Promise<void> {
    if (!this.persistQueueToDisk) return;
    const snapshot = [...this.pendingQueue];

    this.queueWriteChain = this.queueWriteChain
      .then(async () => {
        const dir = path.dirname(this.queueFilePath);
        await fs.mkdir(dir, { recursive: true });
        const tmpPath = `${this.queueFilePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
        await fs.rename(tmpPath, this.queueFilePath);
      })
      .catch((err) => {
        console.error('[Database HA] Failed saving sync queue to disk:', err);
      });

    await this.queueWriteChain;
  }

  private async enqueueMutation(mutation: PendingMutation): Promise<void> {
    if (!this.primary) return;
    await this.ensureQueueInitialized();
    if (this.pendingQueue.length >= MAX_QUEUE_LENGTH) {
      this.pendingQueue.shift();
    }
    this.pendingQueue.push(mutation);
    await this.saveQueueToDisk();
  }

  public isNetworkError(err: any): boolean {
    const msg = String(err?.message || err || '').toLowerCase();
    return (
      msg.includes('fetch failed') ||
      msg.includes('enotfound') ||
      msg.includes('econnrefused') ||
      msg.includes('econnreset') ||
      msg.includes('etimedout') ||
      msg.includes('ehostunreach') ||
      msg.includes('enetunreach') ||
      msg.includes('eai_again') ||
      msg.includes('und_err_') ||
      msg.includes('socket hang up') ||
      msg.includes('network') ||
      msg.includes('failed to fetch') ||
      msg.includes('probe_timeout') ||
      msg.includes('db_timeout') ||
      msg.includes('502') ||
      msg.includes('503') ||
      msg.includes('504') ||
      msg.includes('520') ||
      msg.includes('521') ||
      msg.includes('522') ||
      msg.includes('523') ||
      msg.includes('524') ||
      msg.includes('525') ||
      msg.includes('526') ||
      msg.includes('527') ||
      msg.includes('530') ||
      msg.includes('bad gateway') ||
      msg.includes('service unavailable') ||
      msg.includes('cloudflare') ||
      msg.includes('invalid ssl certificate') ||
      msg.includes('hibernation-pool') ||
      msg.includes('<!doctype html') ||
      msg.includes('<html')
    );
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`${label} after ${timeoutMs}ms`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private tripCircuit(err: unknown): void {
    this.consecutiveFailures += 1;
    this.lastFailureAt = new Date().toISOString();
    this.lastError = sanitizeFailoverError(err);

    if (this.circuitState === 'offline' || this.circuitState === 'half_open') {
      this.currentBackoffMs = Math.min(this.currentBackoffMs * 2, this.maxRetryDelayMs);
    } else if (this.consecutiveFailures >= this.failureThreshold) {
      this.currentBackoffMs = this.initialRetryDelayMs;
    }

    if (this.consecutiveFailures >= this.failureThreshold) {
      const wasOnline = this.circuitState === 'online';
      this.circuitState = 'offline';
      this.nextRetryAt = Date.now() + this.currentBackoffMs;
      if (wasOnline) {
        console.info(
          `[Database HA] Primary database unavailable (${this.lastError}). Serving from disk-backed fallback; next retry in ${Math.round(this.currentBackoffMs / 1000)}s.`
        );
      }
    }
  }

  private markHealthy(): void {
    const recovered = this.circuitState !== 'online';
    this.circuitState = 'online';
    this.consecutiveFailures = 0;
    this.currentBackoffMs = this.initialRetryDelayMs;
    this.nextRetryAt = null;
    this.lastError = null;
    if (recovered) {
      this.lastRecoveredAt = new Date().toISOString();
      console.info('[Database HA] Primary database connection restored.');
    }
  }

  private async attemptRecovery(force = false): Promise<boolean> {
    if (!this.primary) return false;
    if (this.recoveryPromise) return this.recoveryPromise;

    if (!force && this.nextRetryAt !== null && Date.now() < this.nextRetryAt) {
      return false;
    }

    this.recoveryPromise = (async () => {
      this.circuitState = 'half_open';
      try {
        await this.withTimeout(
          this.primary!.listCustomers(),
          this.probeTimeoutMs,
          'PROBE_TIMEOUT'
        );
        this.markHealthy();
        await this.flushPendingQueue();
        return true;
      } catch (err: any) {
        if (this.isNetworkError(err)) {
          this.tripCircuit(err);
          return false;
        }
        // Non-network error means primary actually responded cleanly at network layer
        this.markHealthy();
        await this.flushPendingQueue();
        return true;
      } finally {
        this.recoveryPromise = null;
      }
    })();

    return this.recoveryPromise;
  }

  public async flushPendingQueue(): Promise<void> {
    if (!this.primary) return;
    if (this.flushPromise) return this.flushPromise;

    this.flushPromise = (async () => {
      await this.ensureQueueInitialized();
      if (this.pendingQueue.length === 0) return;

      while (this.pendingQueue.length > 0 && this.circuitState === 'online') {
        const item = this.pendingQueue[0];
        try {
          await this.replaySingleMutation(item);
          this.pendingQueue.shift();
          await this.saveQueueToDisk();
        } catch (err: any) {
          if (this.isNetworkError(err)) {
            this.tripCircuit(err);
            break;
          }
          // Domain/conflict errors (already exists / already deleted / missing parent)
          // shouldn't block subsequent mutations forever.
          console.info(`[Database HA] Skipping non-recoverable queued mutation (${item.op}): ${err?.message}`);
          this.pendingQueue.shift();
          await this.saveQueueToDisk();
        }
      }
    })().finally(() => {
      this.flushPromise = null;
    });

    return this.flushPromise;
  }

  private async replaySingleMutation(item: PendingMutation): Promise<void> {
    if (!this.primary) return;
    switch (item.op) {
      case 'createCustomer': {
        const remote = await this.withTimeout(
          this.primary.createCustomer(item.params),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        if (item.local_id) {
          this.idMap.set(item.local_id, remote.id);
        }
        return;
      }
      case 'updateCustomer': {
        const targetId = this.idMap.get(item.params.id) || item.params.id;
        await this.withTimeout(
          this.primary.updateCustomer(targetId, item.params.updates),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        return;
      }
      case 'createBranch': {
        let customerId = this.idMap.get(item.params.customer_id) || item.params.customer_id;
        if (customerId === item.params.customer_id && item.params.customer_code) {
          const remoteCustomer = await this.withTimeout(
            this.primary.findCustomerByCode(item.params.customer_code),
            this.operationTimeoutMs,
            'DB_TIMEOUT'
          );
          if (remoteCustomer) {
            customerId = remoteCustomer.id;
            this.idMap.set(item.params.customer_id, remoteCustomer.id);
          }
        }
        const remote = await this.withTimeout(
          this.primary.createBranch({
            customer_id: customerId,
            branch_code: item.params.branch_code,
            name: item.params.name,
            city: item.params.city,
            country: item.params.country,
            is_active: item.params.is_active,
          }),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        if (item.local_id) {
          this.idMap.set(item.local_id, remote.id);
        }
        return;
      }
      case 'updateBranch': {
        const targetId = this.idMap.get(item.params.id) || item.params.id;
        await this.withTimeout(
          this.primary.updateBranch(targetId, item.params.updates),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        return;
      }
      case 'deleteBranch': {
        const targetId = this.idMap.get(item.params.id) || item.params.id;
        await this.withTimeout(
          this.primary.deleteBranch(targetId),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        return;
      }
      case 'registerAgent': {
        const remote = await this.withTimeout(
          this.primary.registerAgent(item.params),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        if (item.local_agent_id) {
          this.idMap.set(item.local_agent_id, remote.agent_id);
        }
        return;
      }
      case 'updateHeartbeat':
        await this.withTimeout(
          this.primary.updateHeartbeat(
            item.params.agentUuid,
            item.params.timestamp,
            item.params.hostname,
            item.params.version
          ),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        return;
      case 'upsertPrinter': {
        const branchId = this.idMap.get(item.params.branch_id) || item.params.branch_id;
        const agentId = this.idMap.get(item.params.monitoring_agent_id) || item.params.monitoring_agent_id;
        const remote = await this.withTimeout(
          this.primary.upsertPrinter({
            ...item.params,
            branch_id: branchId,
            monitoring_agent_id: agentId,
          }),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        if (item.local_id) {
          this.idMap.set(item.local_id, remote.id);
        }
        return;
      }
      case 'upsertPrinterStatus': {
        const printerId = this.idMap.get(item.params.printerId) || item.params.printerId;
        await this.withTimeout(
          this.primary.upsertPrinterStatus(printerId, item.params.status, item.params.eventTimestamp),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        return;
      }
      case 'deleteAllPrinters': {
        const branchId = item.params.branchId
          ? this.idMap.get(item.params.branchId) || item.params.branchId
          : undefined;
        await this.withTimeout(
          this.primary.deleteAllPrinters(branchId),
          this.operationTimeoutMs,
          'DB_TIMEOUT'
        );
        return;
      }
    }
  }

  public async getFailoverStatus(): Promise<FailoverStatusSnapshot> {
    await this.ensureQueueInitialized();
    const mode: FailoverStatusSnapshot['mode'] = !this.primary
      ? 'local_persistent'
      : this.circuitState === 'online'
      ? 'primary'
      : 'fallback';

    return {
      mode,
      circuit_state: this.circuitState,
      has_primary: Boolean(this.primary),
      consecutive_failures: this.consecutiveFailures,
      pending_sync_count: this.pendingQueue.length,
      next_retry_at: this.nextRetryAt ? new Date(this.nextRetryAt).toISOString() : null,
      last_failure_at: this.lastFailureAt,
      last_recovered_at: this.lastRecoveredAt,
      last_error: this.lastError,
    };
  }

  public async forceRetryPrimary(): Promise<{ recovered: boolean; status: FailoverStatusSnapshot }> {
    const recovered = await this.attemptRecovery(true);
    const status = await this.getFailoverStatus();
    return { recovered, status };
  }

  private async canUsePrimary(): Promise<boolean> {
    if (!this.primary) return false;
    if (this.circuitState === 'online') return true;
    if (this.circuitState === 'half_open') {
      return await this.attemptRecovery(false);
    }
    if (this.nextRetryAt !== null && Date.now() >= this.nextRetryAt) {
      return await this.attemptRecovery(false);
    }
    return false;
  }

  private async executeRead<T>(
    fnPrimary: () => Promise<T>,
    fnFallback: () => Promise<T>
  ): Promise<T> {
    if (await this.canUsePrimary()) {
      try {
        const res = await this.withTimeout(fnPrimary(), this.operationTimeoutMs, 'DB_TIMEOUT');
        this.markHealthy();
        return res;
      } catch (err: any) {
        if (this.isNetworkError(err)) {
          this.tripCircuit(err);
        } else {
          throw err;
        }
      }
    }
    return await fnFallback();
  }

  private async executeWrite<T>(
    fnPrimary: () => Promise<T>,
    fnFallback: () => Promise<T>,
    buildMutation: (result: T) => Promise<PendingMutation> | PendingMutation
  ): Promise<T> {
    if (await this.canUsePrimary()) {
      try {
        const res = await this.withTimeout(fnPrimary(), this.operationTimeoutMs, 'DB_TIMEOUT');
        this.markHealthy();
        return res;
      } catch (err: any) {
        if (this.isNetworkError(err)) {
          this.tripCircuit(err);
        } else {
          throw err;
        }
      }
    }

    const result = await fnFallback();
    if (this.primary) {
      const mutation = await buildMutation(result);
      await this.enqueueMutation(mutation);
    }
    return result;
  }

  // ---------------------------------------------------------------------------
  // IAgentRepository Implementation
  // ---------------------------------------------------------------------------

  public async findCustomerByCode(code: string): Promise<CustomerRecord | null> {
    return this.executeRead(
      () => this.primary!.findCustomerByCode(code),
      () => this.fallback.findCustomerByCode(code)
    );
  }

  public async findCustomerById(customerId: string): Promise<CustomerRecord | null> {
    return this.executeRead(
      () => this.primary!.findCustomerById(customerId),
      () => this.fallback.findCustomerById(customerId)
    );
  }

  public async findBranchByCustomerAndCode(
    customerId: string,
    branchCode: string
  ): Promise<BranchRecord | null> {
    return this.executeRead(
      () => this.primary!.findBranchByCustomerAndCode(customerId, branchCode),
      () => this.fallback.findBranchByCustomerAndCode(customerId, branchCode)
    );
  }

  public async findBranchById(branchId: string): Promise<BranchRecord | null> {
    return this.executeRead(
      () => this.primary!.findBranchById(branchId),
      () => this.fallback.findBranchById(branchId)
    );
  }

  public async findAgentByUuid(agentUuid: string): Promise<MonitoringAgentRecord | null> {
    return this.executeRead(
      () => this.primary!.findAgentByUuid(agentUuid),
      () => this.fallback.findAgentByUuid(agentUuid)
    );
  }

  public async registerAgent(params: RegisterAgentParams): Promise<RegistrationResult> {
    return this.executeWrite(
      () => this.primary!.registerAgent(params),
      () => this.fallback.registerAgent(params),
      (result) => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'registerAgent',
        local_agent_id: result.agent_id,
        params,
      })
    );
  }

  public async listAgents(filters?: { branchId?: string; status?: string }): Promise<MonitoringAgentRecord[]> {
    return this.executeRead(
      () => this.primary!.listAgents(filters),
      () => this.fallback.listAgents(filters)
    );
  }

  public async updateHeartbeat(
    agentUuid: string,
    timestamp: string,
    hostname?: string,
    version?: string
  ): Promise<HeartbeatResult> {
    return this.executeWrite(
      () => this.primary!.updateHeartbeat(agentUuid, timestamp, hostname, version),
      () => this.fallback.updateHeartbeat(agentUuid, timestamp, hostname, version),
      () => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'updateHeartbeat',
        params: { agentUuid, timestamp, hostname, version },
      })
    );
  }

  public async findPrinterByIdentifier(
    branchId: string,
    deviceIdentifier: string
  ): Promise<PrinterRecord | null> {
    return this.executeRead(
      () => this.primary!.findPrinterByIdentifier(branchId, deviceIdentifier),
      () => this.fallback.findPrinterByIdentifier(branchId, deviceIdentifier)
    );
  }

  public async findPrinterByName(
    branchId: string,
    printerName: string
  ): Promise<PrinterRecord | null> {
    return this.executeRead(
      () => this.primary!.findPrinterByName(branchId, printerName),
      () => this.fallback.findPrinterByName(branchId, printerName)
    );
  }

  public async findPrinterById(printerId: string): Promise<PrinterRecord | null> {
    return this.executeRead(
      () => this.primary!.findPrinterById(printerId),
      () => this.fallback.findPrinterById(printerId)
    );
  }

  public async upsertPrinter(params: UpsertPrinterParams): Promise<PrinterRecord> {
    return this.executeWrite(
      () => this.primary!.upsertPrinter(params),
      () => this.fallback.upsertPrinter(params),
      (result) => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'upsertPrinter',
        local_id: result.id,
        params,
      })
    );
  }

  public async getPrinterStatus(printerId: string): Promise<PrinterStatusRecord | null> {
    return this.executeRead(
      () => this.primary!.getPrinterStatus(printerId),
      () => this.fallback.getPrinterStatus(printerId)
    );
  }

  public async upsertPrinterStatus(
    printerId: string,
    status: string,
    eventTimestamp: string
  ): Promise<{ printer_id: string; status: string; updated: boolean }> {
    return this.executeWrite(
      () => this.primary!.upsertPrinterStatus(printerId, status, eventTimestamp),
      () => this.fallback.upsertPrinterStatus(printerId, status, eventTimestamp),
      () => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'upsertPrinterStatus',
        params: { printerId, status, eventTimestamp },
      })
    );
  }

  public async listBranches(customerId?: string): Promise<BranchRecord[]> {
    return this.executeRead(
      () => this.primary!.listBranches(customerId),
      () => this.fallback.listBranches(customerId)
    );
  }

  public async listPrinters(filters?: { branchId?: string }): Promise<PrinterRecord[]> {
    return this.executeRead(
      () => this.primary!.listPrinters(filters),
      () => this.fallback.listPrinters(filters)
    );
  }

  public async getMonitoringOverview(customerId?: string): Promise<MonitoringOverviewResult> {
    return this.executeRead(
      () => this.primary!.getMonitoringOverview(customerId),
      () => this.fallback.getMonitoringOverview(customerId)
    );
  }

  public async listCustomers(search?: string): Promise<CustomerRecord[]> {
    return this.executeRead(
      () => this.primary!.listCustomers(search),
      () => this.fallback.listCustomers(search)
    );
  }

  public async createCustomer(params: {
    name: string;
    code: string;
    status?: 'active' | 'inactive' | 'suspended';
  }): Promise<CustomerRecord> {
    return this.executeWrite(
      () => this.primary!.createCustomer(params),
      () => this.fallback.createCustomer(params),
      (result) => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'createCustomer',
        local_id: result.id,
        params,
      })
    );
  }

  public async updateCustomer(
    id: string,
    params: { name?: string; code?: string; status?: 'active' | 'inactive' | 'suspended' }
  ): Promise<CustomerRecord> {
    return this.executeWrite(
      () => this.primary!.updateCustomer(id, params),
      () => this.fallback.updateCustomer(id, params),
      () => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'updateCustomer',
        params: { id, updates: params },
      })
    );
  }

  public async createBranch(params: {
    customer_id: string;
    branch_code: string;
    name: string;
    city?: string | null;
    country?: string | null;
    is_active?: boolean;
  }): Promise<BranchRecord> {
    return this.executeWrite(
      () => this.primary!.createBranch(params),
      () => this.fallback.createBranch(params),
      async (result) => {
        const cust = await this.fallback.findCustomerById(params.customer_id);
        return {
          id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          op: 'createBranch',
          local_id: result.id,
          params: {
            ...params,
            customer_code: cust?.code,
          },
        };
      }
    );
  }

  public async updateBranch(
    id: string,
    params: {
      branch_code?: string;
      name?: string;
      city?: string | null;
      country?: string | null;
      is_active?: boolean;
    }
  ): Promise<BranchRecord> {
    return this.executeWrite(
      () => this.primary!.updateBranch(id, params),
      () => this.fallback.updateBranch(id, params),
      () => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'updateBranch',
        params: { id, updates: params },
      })
    );
  }

  public async deleteBranch(id: string): Promise<{ deleted: boolean; branch_id: string }> {
    return this.executeWrite(
      () => this.primary!.deleteBranch(id),
      () => this.fallback.deleteBranch(id),
      () => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'deleteBranch',
        params: { id },
      })
    );
  }

  public async deleteAllPrinters(branchId?: string): Promise<{ deleted: number }> {
    return this.executeWrite(
      () => this.primary!.deleteAllPrinters(branchId),
      () => this.fallback.deleteAllPrinters(branchId),
      () => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        op: 'deleteAllPrinters',
        params: { branchId },
      })
    );
  }
}
