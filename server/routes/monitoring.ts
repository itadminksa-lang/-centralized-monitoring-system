/**
 * Central Control Plane API — Monitoring Routes
 * 
 * Provides read-only real monitoring endpoints for branches, printers, and operational overview.
 */

import { Router, Request, Response } from 'express';
import { ServerConfig } from '../config/index.js';
import { IAgentRepository } from '../repositories/types.js';
import { AgentCommandStore, getAgentCommandStore } from '../repositories/commandQueueStore.js';
import { createAdminAuthMiddleware } from '../middleware/adminAuth.js';
import { isValidAgentCommandType, isValidBranchCode } from '../../shared/validation.js';
import {
  AuditLogStore,
  extractOperatorFromHeaders,
  getAuditLogStore,
} from '../repositories/auditLogStore.js';

function isSafeClientAnonKey(token?: string | null): boolean {
  if (!token) return false;
  const trimmed = token.trim();
  if (!trimmed) return false;
  // Guard against misconfiguration: never emit a service_role JWT to the browser
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
      if (payload?.role === 'service_role') {
        return false;
      }
    } catch {
      // non-JWT or opaque anon key (e.g. sb_publishable_...)
    }
  }
  return !trimmed.toLowerCase().includes('service_role');
}

export function createMonitoringRouter(
  config: ServerConfig,
  repo: IAgentRepository,
  commandStoreOverride?: AgentCommandStore,
  auditStoreOverride?: AuditLogStore
): Router {
  const router = Router();
  const adminAuth = createAdminAuthMiddleware(config);
  const commandStore = commandStoreOverride || getAgentCommandStore();
  const auditStore =
    auditStoreOverride ||
    (config.nodeEnv === 'test' ? new AuditLogStore({ persistToDisk: false }) : getAuditLogStore());

  /**
   * GET /api/monitoring/realtime-config
   * Returns client-safe public Supabase Realtime config (URL + RLS-scoped anon key only).
   * Strictly omits service_role keys, database passwords, and admin secrets.
   */
  router.get('/realtime-config', (_req: Request, res: Response) => {
    const rawAnonKey = config.supabaseAnonKey?.trim() || null;
    const rawPublicUrl = (process.env.VITE_SUPABASE_URL || config.supabaseUrl)?.trim() || null;
    const safeEnabled = Boolean(rawPublicUrl && isSafeClientAnonKey(rawAnonKey));

    return res.status(200).json({
      status: 'ok',
      data: {
        supabaseUrl: safeEnabled ? rawPublicUrl : null,
        supabaseAnonKey: safeEnabled ? rawAnonKey : null,
      },
    });
  });

  /**
   * GET /api/monitoring/db-status
   * Returns sanitized database failover & sync queue state (no secrets or URLs).
   */
  router.get('/db-status', async (_req: Request, res: Response) => {
    try {
      if (repo.getFailoverStatus) {
        const status = await repo.getFailoverStatus();
        return res.status(200).json({ status: 'ok', data: status });
      }
      return res.status(200).json({
        status: 'ok',
        data: {
          mode: 'primary',
          circuit_state: 'online',
          has_primary: true,
          consecutive_failures: 0,
          pending_sync_count: 0,
          next_retry_at: null,
          last_failure_at: null,
          last_recovered_at: null,
          last_error: null,
        },
      });
    } catch {
      return res.status(500).json({
        error: {
          code: 'DATABASE_STATUS_ERROR',
          message: 'Failed to retrieve database failover status',
        },
      });
    }
  });

  /**
   * POST /api/monitoring/db-retry
   * Triggers an immediate probe to restore primary database connectivity and flush pending writes.
   */
  router.post('/db-retry', adminAuth, async (_req: Request, res: Response) => {
    try {
      if (repo.forceRetryPrimary) {
        const result = await repo.forceRetryPrimary();
        return res.status(200).json({ status: 'ok', data: result });
      }
      return res.status(200).json({
        status: 'ok',
        data: {
          recovered: true,
          status: {
            mode: 'primary',
            circuit_state: 'online',
            has_primary: true,
            consecutive_failures: 0,
            pending_sync_count: 0,
            next_retry_at: null,
            last_failure_at: null,
            last_recovered_at: null,
            last_error: null,
          },
        },
      });
    } catch {
      return res.status(500).json({
        error: {
          code: 'DATABASE_RETRY_ERROR',
          message: 'Failed to probe primary database',
        },
      });
    }
  });

  /**
   * GET /api/monitoring/overview
   * Returns unified real monitoring overview: branches, printers, and KPI summary.
   */
  router.get('/overview', async (req: Request, res: Response) => {
    try {
      const customerId = typeof req.query.customer_id === 'string' ? req.query.customer_id.trim() : undefined;
      const overview = await repo.getMonitoringOverview(customerId);
      return res.status(200).json({ data: overview });
    } catch (err: any) {
      return res.status(500).json({
        error: {
          code: 'DATABASE_QUERY_ERROR',
          message: config.nodeEnv === 'production' ? 'Failed to fetch monitoring overview' : (err.message || 'Unknown database error'),
        },
      });
    }
  });

  /**
   * GET /api/monitoring/branches
   * Returns branch records with computed agent status and printer counts.
   */
  router.get('/branches', async (req: Request, res: Response) => {
    try {
      const customerId = typeof req.query.customer_id === 'string' ? req.query.customer_id.trim() : undefined;
      const overview = await repo.getMonitoringOverview(customerId);
      return res.status(200).json({ data: overview.branches });
    } catch (err: any) {
      return res.status(500).json({
        error: {
          code: 'DATABASE_QUERY_ERROR',
          message: config.nodeEnv === 'production' ? 'Failed to fetch branches' : (err.message || 'Unknown database error'),
        },
      });
    }
  });

  /**
   * GET /api/monitoring/printers
   * Returns printers with joined branch, agent, and status information.
   * Optional query filters: branch_id, status, search.
   */
  router.get('/printers', async (req: Request, res: Response) => {
    try {
      const customerId = typeof req.query.customer_id === 'string' ? req.query.customer_id.trim() : undefined;
      const branchId = typeof req.query.branch_id === 'string' ? req.query.branch_id.trim() : undefined;
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : undefined;

      const overview = await repo.getMonitoringOverview(customerId);
      let printers = overview.printers;

      if (branchId) {
        printers = printers.filter(p => p.branch_id === branchId);
      }
      if (statusFilter && statusFilter !== 'all') {
        printers = printers.filter(p => p.status.toLowerCase() === statusFilter);
      }
      if (search) {
        printers = printers.filter(p =>
          p.printer_name.toLowerCase().includes(search) ||
          (p.model && p.model.toLowerCase().includes(search)) ||
          (p.manufacturer && p.manufacturer.toLowerCase().includes(search)) ||
          (p.device_identifier && p.device_identifier.toLowerCase().includes(search)) ||
          p.branch_name.toLowerCase().includes(search) ||
          p.branch_code.toLowerCase().includes(search)
        );
      }

      return res.status(200).json({ data: printers });
    } catch (err: any) {
      return res.status(500).json({
        error: {
          code: 'DATABASE_QUERY_ERROR',
          message: config.nodeEnv === 'production' ? 'Failed to fetch printers' : (err.message || 'Unknown database error'),
        },
      });
    }
  });

  /**
   * GET /api/monitoring/printers/:printerId
   * Returns detailed real data for a single printer.
   */
  router.get('/printers/:printerId', async (req: Request, res: Response) => {
    try {
      const { printerId } = req.params;
      const overview = await repo.getMonitoringOverview();
      const printer = overview.printers.find(p => p.id === printerId);

      if (!printer) {
        return res.status(404).json({
          error: {
            code: 'PRINTER_NOT_FOUND',
            message: `Printer with ID '${printerId}' not found.`,
          },
        });
      }

      return res.status(200).json({ data: printer });
    } catch (err: any) {
      return res.status(500).json({
        error: {
          code: 'DATABASE_QUERY_ERROR',
          message: config.nodeEnv === 'production' ? 'Failed to fetch printer details' : (err.message || 'Unknown database error'),
        },
      });
    }
  });

  /**
   * PATCH /api/monitoring/printers/:printerId/status
   * Updates a printer's live status in the database with out-of-order protection.
   */
  router.patch('/printers/:printerId/status', adminAuth, async (req: Request, res: Response) => {
    try {
      const { printerId } = req.params;
      const { status, event_timestamp } = req.body || {};

      if (!status || typeof status !== 'string') {
        return res.status(400).json({
          error: {
            code: 'INVALID_STATUS',
            message: 'Property "status" is required and must be a valid status string.',
          },
        });
      }

      const trimmedStatus = status.trim();
      if (trimmedStatus.length === 0 || trimmedStatus.length > 40 || !/^[A-Za-z0-9_-]+$/.test(trimmedStatus)) {
        return res.status(400).json({
          error: {
            code: 'INVALID_STATUS',
            message: 'Property "status" must be a valid alphanumeric/underscore status identifier (max 40 chars).',
          },
        });
      }

      // Verify printer exists
      const printer = await repo.findPrinterById(printerId);
      if (!printer) {
        return res.status(404).json({
          error: {
            code: 'PRINTER_NOT_FOUND',
            message: `Printer with ID '${printerId}' does not exist in registry.`,
          },
        });
      }

      if (event_timestamp !== undefined) {
        if (typeof event_timestamp !== 'string' || Number.isNaN(Date.parse(event_timestamp))) {
          return res.status(400).json({
            error: {
              code: 'INVALID_TIMESTAMP',
              message: 'Property "event_timestamp" must be a valid ISO-8601 date string.',
            },
          });
        }
      }

      const timestamp = event_timestamp || new Date().toISOString();
      const updateResult = await repo.upsertPrinterStatus(printerId, trimmedStatus, timestamp);

      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: 'PRINTER_STATUS_OVERRIDE',
        target_type: 'printer',
        target_id: printerId,
        summary: `Updated printer '${printer.printer_name}' status to ${updateResult.status}`,
      });

      return res.status(200).json({
        status: 'ok',
        data: {
          printer_id: printerId,
          status: updateResult.status,
          updated: updateResult.updated,
          last_event_at: timestamp,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        error: {
          code: 'DATABASE_UPDATE_ERROR',
          message: config.nodeEnv === 'production' ? 'Failed to update printer status' : (err.message || 'Unknown database error'),
        },
      });
    }
  });

  /**
   * GET /api/monitoring/commands
   * Lists recent two-way branch agent commands.
   */
  router.get('/commands', adminAuth, async (req: Request, res: Response) => {
    try {
      const branchCode = typeof req.query.branch_code === 'string' ? req.query.branch_code.trim() : undefined;
      const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 30;
      const commands = await commandStore.listRecentCommands({
        branch_code: branchCode || undefined,
        limit: Number.isFinite(limit) ? limit : 30,
      });
      return res.status(200).json({ status: 'ok', data: commands });
    } catch {
      return res.status(500).json({
        error: { code: 'COMMAND_LIST_ERROR', message: 'Failed to retrieve agent commands.' },
      });
    }
  });

  /**
   * GET /api/monitoring/commands/:commandId
   * Polls live execution status for a single queued agent command.
   */
  router.get('/commands/:commandId', adminAuth, async (req: Request, res: Response) => {
    try {
      const cmd = await commandStore.getCommandById(req.params.commandId);
      if (!cmd) {
        return res.status(404).json({
          error: { code: 'COMMAND_NOT_FOUND', message: `Command '${req.params.commandId}' not found.` },
        });
      }
      return res.status(200).json({ status: 'ok', data: cmd });
    } catch {
      return res.status(500).json({
        error: { code: 'COMMAND_QUERY_ERROR', message: 'Failed to retrieve agent command.' },
      });
    }
  });

  /**
   * POST /api/monitoring/branches/:branchCode/commands
   * Queues a two-way operational command (e.g. run_speedtest, collect_diagnostics) for a branch agent.
   */
  router.post('/branches/:branchCode/commands', adminAuth, async (req: Request, res: Response) => {
    try {
      const branchCode = req.params.branchCode?.trim();
      if (!isValidBranchCode(branchCode)) {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid branch_code parameter.' },
        });
      }

      const commandType = req.body?.command_type;
      if (!isValidAgentCommandType(commandType)) {
        return res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'command_type must be restart_spooler, run_speedtest, or collect_diagnostics.',
          },
        });
      }

      const op = extractOperatorFromHeaders(req.headers);
      const cmd = await commandStore.enqueueCommand({
        branch_code: branchCode,
        command_type: commandType,
        hostname: typeof req.body?.hostname === 'string' ? req.body.hostname.trim().slice(0, 128) : null,
        requested_by: op.actor,
      });

      await auditStore.record({
        ...op,
        action: 'AGENT_COMMAND_QUEUED',
        target_type: 'branch',
        target_id: branchCode,
        summary: `Queued ${commandType} command (${cmd.id}) for branch ${branchCode}`,
      });

      return res.status(202).json({
        status: 'ok',
        queued: true,
        data: cmd,
      });
    } catch {
      return res.status(500).json({
        error: { code: 'COMMAND_QUEUE_ERROR', message: 'Failed to queue agent command.' },
      });
    }
  });

  /**
   * POST /api/monitoring/printers/:printerId/restart-spooler
   * Supports two modes:
   * - If an online agent is connected (or mode === 'agent' / queue_for_agent === true),
   *   enqueues a real `restart_spooler` directive for the Windows agent to run.
   * - Otherwise falls back to transparent Simulated Demo / Control-Plane Status Reset.
   */
  router.post('/printers/:printerId/restart-spooler', adminAuth, async (req: Request, res: Response) => {
    try {
      const { printerId } = req.params;
      const printer = await repo.findPrinterById(printerId);
      if (!printer) {
        return res.status(404).json({
          error: {
            code: 'PRINTER_NOT_FOUND',
            message: `Printer '${printerId}' not found.`,
          },
        });
      }

      const now = new Date().toISOString();
      const hostname = (printer as any).agent_hostname || 'localhost';
      const requestedMode = req.body?.mode === 'agent' ? 'agent' : req.body?.mode === 'simulated' ? 'simulated' : 'auto';
      const queueForAgent = Boolean(req.body?.queue_for_agent) || requestedMode === 'agent';

      const overview = await repo.getMonitoringOverview();
      const enrichedPrinter = overview.printers.find((p) => p.id === printerId);
      const branch = enrichedPrinter
        ? overview.branches.find((b) => b.id === enrichedPrinter.branch_id)
        : undefined;
      const agentIsOnline = Boolean(branch && branch.agent_status === 'online');

      const op = extractOperatorFromHeaders(req.headers);
      if (requestedMode !== 'simulated' && (agentIsOnline || queueForAgent)) {
        const branchCode = enrichedPrinter?.branch_code || branch?.branch_code || '01';
        const command = await commandStore.enqueueCommand({
          branch_code: branchCode,
          printer_id: printerId,
          printer_name: printer.printer_name,
          hostname: enrichedPrinter?.agent_hostname || hostname,
          command_type: 'restart_spooler',
          requested_by: op.actor,
        });

        await auditStore.record({
          ...op,
          action: 'SPOOLER_RESTART_QUEUED',
          target_type: 'printer',
          target_id: printerId,
          summary: `Queued spooler restart (${command.id}) for ${printer.printer_name} at branch ${branchCode}`,
        });

        return res.status(200).json({
          success: true,
          simulated: false,
          mode: 'agent_command_queued',
          message: `Queued real Print Spooler restart command (${command.id}) for branch ${branchCode}.`,
          command,
          data: {
            simulated: false,
            mode: 'agent_command_queued',
            command_id: command.id,
            service_name: 'spoolsv.exe',
            display_name: 'Print Spooler (Queued for Branch Agent)',
            hostname: enrichedPrinter?.agent_hostname || hostname,
            printer_id: printerId,
            printer_name: printer.printer_name,
            status: 'queued',
            restarted_at: now,
          },
        });
      }

      // Fallback when no live two-way agent is connected: Simulated Demo / Control-Plane Status Reset
      await repo.upsertPrinterStatus(printerId, 'connected', now);
      await auditStore.record({
        ...op,
        action: 'SPOOLER_STATUS_RESET',
        target_type: 'printer',
        target_id: printerId,
        summary: `Reset control-plane spooler status to connected for ${printer.printer_name}`,
      });

      return res.status(200).json({
        success: true,
        simulated: true,
        mode: 'simulated_control_plane_reset',
        message: `Simulated spooler reset recorded for ${hostname}: Control Plane printer status reset to connected.`,
        data: {
          simulated: true,
          mode: 'simulated_control_plane_reset',
          service_name: 'spoolsv.exe',
          display_name: 'Print Spooler (Simulated Reset)',
          hostname: hostname,
          printer_id: printerId,
          printer_name: printer.printer_name,
          status: 'connected',
          restarted_at: now,
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        error: {
          code: 'SPOOLER_RESTART_ERROR',
          message: config.nodeEnv === 'production' ? 'Failed to restart print spooler service.' : (err.message || 'Failed to restart print spooler service.'),
        },
      });
    }
  });

  return router;
}
