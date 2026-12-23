/**
 * Central Control Plane API — Branch Network & SIM Fleet Routes
 *
 * Exposes persistent endpoints for Branch Network inventory records and
 * dynamic custom columns under /api/branch-network.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { ServerConfig } from '../config/index.js';
import { createAdminAuthMiddleware } from '../middleware/adminAuth.js';
import { BranchNetworkStore, getBranchNetworkStore } from '../repositories/branchNetworkStore.js';
import { UnifiedBranchSyncService } from '../services/unifiedBranchSync.js';
import { SpeedtestStore, getSpeedtestStore } from '../repositories/speedtestStore.js';
import { AgentCommandStore, getAgentCommandStore } from '../repositories/commandQueueStore.js';
import { IAgentRepository } from '../repositories/types.js';
import {
  AuditLogStore,
  extractOperatorFromHeaders,
  getAuditLogStore,
} from '../repositories/auditLogStore.js';
import {
  BranchNetworkRecord,
  CustomColumnDefinition,
} from '../../src/types/branchNetwork.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_ROUTERS = new Set(['RUTX50', 'ZTE', 'HUAWEI', 'FIBER', 'STC', 'Mobily', 'Other']);
const VALID_OPERATORS = new Set(['Mobily', 'STC', 'Zain', 'GLOBAL IT', 'FIBER']);
const VALID_VENDORS = new Set(['STC', 'Mobily', 'Global IT', 'Zain']);
const VALID_STATUSES = new Set(['active', 'closed', 'maintenance']);
const VALID_COL_TYPES = new Set(['text', 'number', 'date', 'badge']);

function cleanStr(val: unknown, maxLen = 255): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizeSafeUrl(val: unknown): string {
  const urlStr = cleanStr(val, 500);
  if (!urlStr) return '';
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return urlStr;
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizeCustomFields(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key) || key.length > 100) continue;
    if (typeof value === 'string') {
      result[key] = value.slice(0, 500);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      result[key] = value;
    } else if (typeof value === 'boolean') {
      result[key] = value;
    }
  }
  return result;
}

function sanitizeBranchPayload(body: any): BranchNetworkRecord | null {
  const branch_code = cleanStr(body?.branch_code, 64).toUpperCase();
  if (!branch_code) return null;

  const city = cleanStr(body?.city, 80) || 'Jeddah';
  const id = cleanStr(body?.id, 120) || `branch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    branch_code,
    name: cleanStr(body?.name, 255) || `${city} ${branch_code}`,
    city,
    district: cleanStr(body?.district, 120),
    address: cleanStr(body?.address, 400),
    google_maps_url: sanitizeSafeUrl(body?.google_maps_url),
    sim_number: cleanStr(body?.sim_number, 64),
    sim_serial: cleanStr(body?.sim_serial, 100),
    service_number: cleanStr(body?.service_number, 100),
    router_model: (VALID_ROUTERS.has(body?.router_model) ? body.router_model : 'ZTE') as BranchNetworkRecord['router_model'],
    operator: (VALID_OPERATORS.has(body?.operator) ? body.operator : 'Mobily') as BranchNetworkRecord['operator'],
    vendor: (VALID_VENDORS.has(body?.vendor) ? body.vendor : 'STC') as BranchNetworkRecord['vendor'],
    status: (VALID_STATUSES.has(body?.status) ? body.status : 'active') as BranchNetworkRecord['status'],
    ping_ms: typeof body?.ping_ms === 'number' && Number.isFinite(body.ping_ms) ? body.ping_ms : undefined,
    download_mbps: typeof body?.download_mbps === 'number' && Number.isFinite(body.download_mbps) ? body.download_mbps : undefined,
    upload_mbps: typeof body?.upload_mbps === 'number' && Number.isFinite(body.upload_mbps) ? body.upload_mbps : undefined,
    packet_loss: typeof body?.packet_loss === 'number' && Number.isFinite(body.packet_loss) ? body.packet_loss : undefined,
    last_checked: cleanStr(body?.last_checked, 64) || undefined,
    notes: cleanStr(body?.notes, 500) || undefined,
    custom_fields: sanitizeCustomFields(body?.custom_fields),
  };
}

export interface BranchNetworkRouterExtraOptions {
  speedtestStore?: SpeedtestStore;
  commandStore?: AgentCommandStore;
  repo?: IAgentRepository;
  auditStore?: AuditLogStore;
}

export function createBranchNetworkRouter(
  config: ServerConfig,
  storeOverride?: BranchNetworkStore,
  syncService?: UnifiedBranchSyncService,
  extraOptions?: BranchNetworkRouterExtraOptions
): Router {
  const router = Router();
  const store = storeOverride || getBranchNetworkStore();
  const speedtestStore =
    extraOptions?.speedtestStore ||
    (config.nodeEnv === 'test' ? new SpeedtestStore({ persistToDisk: false }) : getSpeedtestStore());
  const commandStore = extraOptions?.commandStore || getAgentCommandStore();
  const auditStore =
    extraOptions?.auditStore ||
    (config.nodeEnv === 'test' ? new AuditLogStore({ persistToDisk: false }) : getAuditLogStore());
  const repo = extraOptions?.repo;
  const authMiddleware = createAdminAuthMiddleware(config);

  router.use(authMiddleware);

  /**
   * GET /api/branch-network
   * Returns complete synchronized branch network fleet and custom columns.
   */
  router.get('/', async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const snapshot = await store.getSnapshot();
      res.status(200).json({ status: 'ok', data: snapshot });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/branch-network/branches
   * Creates or replaces a branch network record.
   */
  router.post('/branches', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const branch = sanitizeBranchPayload(req.body);
      if (!branch) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Valid branch_code is required.' },
        });
        return;
      }

      const result = await store.saveBranch(branch);
      if (syncService) {
        await syncService.syncFromNetworkRecord(result.branch);
      }
      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: result.isNew ? 'NETWORK_BRANCH_CREATE' : 'NETWORK_BRANCH_SAVE',
        target_type: 'network',
        target_id: result.branch.branch_code,
        summary: `${result.isNew ? 'Created' : 'Saved'} branch network record ${result.branch.branch_code} (${result.branch.name})`,
      });
      const refreshedSnapshot = syncService ? await store.getSnapshot() : result.snapshot;
      res.status(result.isNew ? 201 : 200).json({
        status: 'ok',
        data: { ...result, snapshot: refreshedSnapshot },
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/branch-network/branches/:id
   * Updates individual fields, status, ping metrics, or custom fields on a branch.
   */
  router.patch('/branches/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const body = req.body || {};
      const updates: Partial<BranchNetworkRecord> = {};

      if (body.branch_code !== undefined) {
        const cleanCode = cleanStr(body.branch_code, 64).toUpperCase();
        if (!cleanCode) {
          res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'branch_code cannot be empty.' } });
          return;
        }
        updates.branch_code = cleanCode;
      }
      if (body.name !== undefined) updates.name = cleanStr(body.name, 255);
      if (body.city !== undefined) updates.city = cleanStr(body.city, 80);
      if (body.district !== undefined) updates.district = cleanStr(body.district, 120);
      if (body.address !== undefined) updates.address = cleanStr(body.address, 400);
      if (body.google_maps_url !== undefined) updates.google_maps_url = sanitizeSafeUrl(body.google_maps_url);
      if (body.sim_number !== undefined) updates.sim_number = cleanStr(body.sim_number, 64);
      if (body.sim_serial !== undefined) updates.sim_serial = cleanStr(body.sim_serial, 100);
      if (body.service_number !== undefined) updates.service_number = cleanStr(body.service_number, 100);
      if (body.router_model !== undefined && VALID_ROUTERS.has(body.router_model)) {
        updates.router_model = body.router_model;
      }
      if (body.operator !== undefined && VALID_OPERATORS.has(body.operator)) {
        updates.operator = body.operator;
      }
      if (body.vendor !== undefined && VALID_VENDORS.has(body.vendor)) {
        updates.vendor = body.vendor;
      }
      if (body.status !== undefined && VALID_STATUSES.has(body.status)) {
        updates.status = body.status;
      }
      if (typeof body.ping_ms === 'number' && Number.isFinite(body.ping_ms)) {
        updates.ping_ms = body.ping_ms;
      }
      if (typeof body.download_mbps === 'number' && Number.isFinite(body.download_mbps)) {
        updates.download_mbps = body.download_mbps;
      }
      if (typeof body.upload_mbps === 'number' && Number.isFinite(body.upload_mbps)) {
        updates.upload_mbps = body.upload_mbps;
      }
      if (typeof body.packet_loss === 'number' && Number.isFinite(body.packet_loss)) {
        updates.packet_loss = body.packet_loss;
      }
      if (body.last_checked !== undefined) {
        updates.last_checked = cleanStr(body.last_checked, 64);
      }
      if (body.notes !== undefined) {
        updates.notes = cleanStr(body.notes, 500);
      }
      if (body.custom_fields !== undefined) {
        updates.custom_fields = sanitizeCustomFields(body.custom_fields);
      }

      const beforeSnapshot = syncService ? await store.getSnapshot() : null;
      const previousCode = beforeSnapshot?.branches.find((b) => b.id === id)?.branch_code || null;

      const result = await store.patchBranch(id, updates);
      if (!result.branch) {
        res.status(404).json({
          error: { code: 'BRANCH_NOT_FOUND', message: `Branch network record '${id}' not found.` },
        });
        return;
      }

      if (
        syncService &&
        (updates.branch_code !== undefined ||
          updates.name !== undefined ||
          updates.city !== undefined ||
          updates.status !== undefined)
      ) {
        await syncService.syncFromNetworkRecord(result.branch, previousCode);
      }

      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/branch-network/branches/:id
   */
  router.delete('/branches/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const result = await store.deleteBranch(id);
      if (!result.deleted) {
        res.status(404).json({
          error: { code: 'BRANCH_NOT_FOUND', message: `Branch network record '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/branch-network/branches/import
   * Bulk CSV/Excel import (merge or replace).
   */
  router.post('/branches/import', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawBranches = Array.isArray(req.body?.branches) ? req.body.branches : null;
      const replace = Boolean(req.body?.replace);
      if (!rawBranches) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Expected "branches" array in request body.' },
        });
        return;
      }

      const sanitized = rawBranches
        .slice(0, 1000)
        .map(sanitizeBranchPayload)
        .filter((b: BranchNetworkRecord | null): b is BranchNetworkRecord => b !== null);

      const result = await store.importBranches(sanitized, replace);
      if (syncService) {
        for (const importedBranch of sanitized) {
          await syncService.syncFromNetworkRecord(importedBranch);
        }
        const refreshedSnapshot = await store.getSnapshot();
        res.status(200).json({ status: 'ok', data: { ...result, snapshot: refreshedSnapshot } });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/branch-network/branches/:id/ping
   * Records a real measured RTT/speed probe for a branch (and queues a remote
   * `run_speedtest` directive when a branch agent is online), never inventing fake pings.
   */
  router.post('/branches/:id/ping', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const snapshot = await store.getSnapshot();
      const target = snapshot.branches.find((b) => b.id === id);
      if (!target) {
        res.status(404).json({
          error: { code: 'BRANCH_NOT_FOUND', message: `Branch network record '${id}' not found.` },
        });
        return;
      }

      const body = req.body || {};
      const measuredLatency =
        typeof body.latency_ms === 'number' && Number.isFinite(body.latency_ms) && body.latency_ms >= 0
          ? +Math.min(body.latency_ms, 60_000).toFixed(1)
          : undefined;
      const measuredDown =
        typeof body.download_mbps === 'number' && Number.isFinite(body.download_mbps) && body.download_mbps >= 0
          ? +Math.min(body.download_mbps, 100_000).toFixed(1)
          : undefined;
      const measuredLoss =
        typeof body.packet_loss === 'number' && Number.isFinite(body.packet_loss) && body.packet_loss >= 0
          ? +Math.min(body.packet_loss, 100).toFixed(1)
          : undefined;

      const latestStored = await speedtestStore.getLatestForBranch(target.branch_code);
      const effectiveLatency = measuredLatency ?? latestStored?.latency_ms ?? target.ping_ms;
      const effectiveDown = measuredDown ?? latestStored?.download_mbps ?? target.download_mbps;
      const effectiveLoss = measuredLoss ?? latestStored?.packet_loss ?? target.packet_loss;
      const nowIso = new Date().toISOString();

      if (measuredLatency !== undefined || measuredDown !== undefined) {
        await speedtestStore.recordTelemetry({
          branch_code: target.branch_code,
          latency_ms: effectiveLatency,
          download_mbps: effectiveDown,
          packet_loss: effectiveLoss ?? 0,
          status: target.status === 'closed' ? 'closed' : 'online',
          received_at: nowIso,
        });
      }

      let queuedAgentCommandId: string | null = null;
      if (repo) {
        const overview = await repo.getMonitoringOverview();
        const onlineBranch = overview.branches.find(
          (b) =>
            b.agent_status === 'online' &&
            b.branch_code.trim().toUpperCase() === target.branch_code.trim().toUpperCase()
        );
        if (onlineBranch) {
          const op = extractOperatorFromHeaders(req.headers);
          const cmd = await commandStore.enqueueCommand({
            branch_code: onlineBranch.branch_code,
            hostname: onlineBranch.agent_hostname,
            command_type: 'run_speedtest',
            requested_by: op.actor,
          });
          queuedAgentCommandId = cmd.id;
        }
      }

      const result = await store.patchBranch(id, {
        ...(effectiveLatency !== undefined ? { ping_ms: effectiveLatency } : {}),
        ...(effectiveDown !== undefined ? { download_mbps: effectiveDown } : {}),
        ...(effectiveLoss !== undefined ? { packet_loss: effectiveLoss } : {}),
        last_checked: nowIso,
      });

      res.status(200).json({
        status: 'ok',
        data: {
          ...result,
          queued_agent_command_id: queuedAgentCommandId,
          source: measuredLatency !== undefined ? 'live_http_probe' : latestStored ? 'agent_telemetry' : 'timestamp_check',
        },
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/branch-network/ping-all
   * Syncs live agent telemetry across active branches and queues live speedtests
   * for online branch agents instead of generating fake random latency.
   */
  router.post('/ping-all', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const telemetryMap = await speedtestStore.getTelemetryMap();
      let queuedCommands = 0;

      if (repo) {
        const overview = await repo.getMonitoringOverview();
        const op = extractOperatorFromHeaders(req.headers);
        const onlineBranches = overview.branches.filter((b) => b.agent_status === 'online');
        for (const onlineBranch of onlineBranches) {
          await commandStore.enqueueCommand({
            branch_code: onlineBranch.branch_code,
            hostname: onlineBranch.agent_hostname,
            command_type: 'run_speedtest',
            requested_by: op.actor,
          });
          queuedCommands += 1;
        }
      }

      const result = await store.batchPingAll(telemetryMap);
      res.status(200).json({
        status: 'ok',
        data: {
          ...result,
          queued_agent_probes: queuedCommands,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/branch-network/columns
   * Adds a new custom column definition across all branches.
   */
  router.post('/columns', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body || {};
      const id = cleanStr(body.id, 100);
      const label = cleanStr(body.label, 120);
      if (!id || !label || FORBIDDEN_KEYS.has(id)) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Valid column id and label are required.' },
        });
        return;
      }

      const col: CustomColumnDefinition = {
        id,
        label,
        type: (VALID_COL_TYPES.has(body.type) ? body.type : 'text') as CustomColumnDefinition['type'],
        visible: body.visible !== false,
        isCustom: true,
        defaultValue: cleanStr(body.defaultValue, 200) || undefined,
      };

      const result = await store.addColumn(col);
      res.status(201).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/branch-network/columns/:id/toggle
   * Toggles visibility of a column.
   */
  router.patch('/columns/:id/toggle', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const result = await store.toggleColumnVisibility(id);
      if (!result.column) {
        res.status(404).json({
          error: { code: 'COLUMN_NOT_FOUND', message: `Column '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/branch-network/columns/:id
   * Removes a custom column definition and clears its values from branches.
   */
  router.delete('/columns/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const result = await store.deleteCustomColumn(id);
      if (!result.deleted) {
        res.status(404).json({
          error: { code: 'COLUMN_NOT_FOUND', message: `Custom column '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/branch-network/migrate-local
   * One-time migration from legacy browser localStorage when server revision is 0.
   */
  router.post('/migrate-local', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body || {};
      const branches = Array.isArray(body.branches)
        ? body.branches.slice(0, 1000).map(sanitizeBranchPayload).filter((b: BranchNetworkRecord | null): b is BranchNetworkRecord => b !== null)
        : undefined;
      const columns = Array.isArray(body.columns) ? body.columns.slice(0, 100) : undefined;

      const result = await store.migrateLegacyState({ branches, columns });
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
