/**
 * Central Control Plane API — Agent Registration Routes
 * 
 * Handles agent registration, identity verification, and status confirmation.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { ServerConfig } from '../config/index.js';
import { createAgentAuthMiddleware } from '../middleware/agentAuth.js';
import { createAdminAuthMiddleware } from '../middleware/adminAuth.js';
import { getAgentRepository, IAgentRepository } from '../repositories/index.js';
import { AgentCommandStore, getAgentCommandStore } from '../repositories/commandQueueStore.js';
import { BranchAssetStore, getBranchAssetStore } from '../repositories/branchAssetStore.js';
import { AgentService } from '../services/agentService.js';
import { cleanText, isValidBranchCode } from '../../shared/validation.js';
import {
  buildUnifiedBranchBatchScript,
  buildUnifiedBranchPowerShellScript,
  buildUnifiedBranchVbsLauncher,
} from '../utils/unifiedAgentScript.js';

const SAFE_AGENT_CODE_REGEX = /^[A-Za-z0-9_-]{1,32}$/;
const SAFE_HOST_REGEX = /^[A-Za-z0-9.\-:]{1,253}$/;

export function createAgentRouter(
  config: ServerConfig,
  customService?: AgentService,
  customRepo?: IAgentRepository,
  customCommandStore?: AgentCommandStore,
  customBranchAssetStore?: BranchAssetStore
): Router {
  const router = Router();
  const repo = customRepo || (customService ? undefined : getAgentRepository(config));
  const agentService = customService || new AgentService(repo!);
  const commandStore = customCommandStore || getAgentCommandStore();
  const branchAssetStore = customBranchAssetStore || getBranchAssetStore();
  const authMiddleware = createAgentAuthMiddleware(config);
  const adminAuthMiddleware = createAdminAuthMiddleware(config);

  /**
   * POST /api/agent/register
   * Registers a Windows monitoring agent with its physical branch association.
   */
  router.post(
    '/register',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await agentService.registerAgent(req.body);

        res.status(result.is_new_registration ? 201 : 200).json({
          status: 'ok',
          registered: true,
          agent_uuid: result.agent_uuid,
          customer_code: result.customer_code,
          branch_code: result.branch_code,
          agent_id: result.agent_id,
          hostname: result.hostname,
          version: result.version,
          is_new_registration: result.is_new_registration,
          registered_at: result.registered_at,
          message: result.is_new_registration
            ? 'Agent registered successfully.'
            : 'Agent registration updated successfully.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * GET /api/agent/status/:agentUuid
   * Queries registration status and last known state for an agent.
   */
  router.get(
    '/status/:agentUuid',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const status = await agentService.getAgentStatus(req.params.agentUuid);
        res.status(200).json({
          status: 'ok',
          ...status,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * GET /api/agent/verify/:agentUuid
   * Lightweight verification endpoint confirming whether an agent UUID is registered.
   */
  router.get(
    '/verify/:agentUuid',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const status = await agentService.getAgentStatus(req.params.agentUuid);
        res.status(200).json({
          status: 'ok',
          verified: status.registered,
          registered: status.registered,
          agent_uuid: req.params.agentUuid,
          agent: status.agent,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * POST /api/agent/heartbeat
   * Ingests agent liveness heartbeat and updates last_heartbeat timestamp.
   */
  router.post(
    '/heartbeat',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await agentService.handleHeartbeat(req.body, req.agent);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * POST /api/agent/system-specs
   * Ingests live workstation hardware specifications (Model, CPU & Cores, RAM,
   * SSD/HDD Storage, Motherboard, Serial, OS) reported by a branch Windows agent.
   */
  router.post(
    '/system-specs',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const rawSpecs = body.system_specs && typeof body.system_specs === 'object' && !Array.isArray(body.system_specs)
          ? body.system_specs
          : null;

        if (!rawSpecs) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Valid system_specs object is required.',
            },
          });
          return;
        }

        let branchCode = cleanText(body.branch_code, 32).toUpperCase();
        let branchName: string | undefined;
        let city: string | null | undefined;

        const agentUuid = cleanText(body.agent_uuid, 64).toLowerCase();
        if (agentUuid && repo) {
          const agent = await repo.findAgentByUuid(agentUuid);
          if (agent) {
            const branch = await repo.findBranchById(agent.branch_id);
            if (branch) {
              branchCode = branch.branch_code.toUpperCase();
              branchName = branch.name;
              city = branch.city;
            }
          }
        }

        if (!branchCode || !isValidBranchCode(branchCode)) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Valid branch_code or registered agent_uuid is required.',
            },
          });
          return;
        }

        const result = await branchAssetStore.upsertAutoDiscoveredPcSpec({
          branch_code: branchCode,
          branch_name: branchName,
          city,
          spec: {
            computer_name: typeof rawSpecs.computer_name === 'string' ? rawSpecs.computer_name : undefined,
            manufacturer: typeof rawSpecs.manufacturer === 'string' ? rawSpecs.manufacturer : undefined,
            model: typeof rawSpecs.model === 'string' ? rawSpecs.model : undefined,
            serial_number: typeof rawSpecs.serial_number === 'string' ? rawSpecs.serial_number : undefined,
            motherboard: typeof rawSpecs.motherboard === 'string' ? rawSpecs.motherboard : undefined,
            bios_version: typeof rawSpecs.bios_version === 'string' ? rawSpecs.bios_version : undefined,
            operating_system: typeof rawSpecs.operating_system === 'string' ? rawSpecs.operating_system : undefined,
            os_version: typeof rawSpecs.os_version === 'string' ? rawSpecs.os_version : undefined,
            processor: typeof rawSpecs.processor === 'string' ? rawSpecs.processor : undefined,
            ram_summary: typeof rawSpecs.ram_summary === 'string' ? rawSpecs.ram_summary : undefined,
            storage_summary: typeof rawSpecs.storage_summary === 'string' ? rawSpecs.storage_summary : undefined,
            storage_details: Array.isArray(rawSpecs.storage_details) ? rawSpecs.storage_details : undefined,
          },
        });

        res.status(200).json({
          status: 'ok',
          branch_code: result.asset.branch_code,
          pcs_count: result.asset.pcs_count,
          profile: result.profile,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * POST /api/agent/printers/snapshot
   * Ingests full local printer inventory and initial connectivity state.
   */
  router.post(
    '/printers/snapshot',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await agentService.handlePrinterSnapshot(req.body, req.agent);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * POST /api/agent/printers/status
   * Ingests differential printer status transitions with out-of-order protection.
   */
  router.post(
    '/printers/status',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await agentService.handlePrinterStatus(req.body, req.agent);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * GET /api/agent/commands/pending
   * Allows branch Windows agents to pull and claim queued Control-Plane commands.
   */
  router.get(
    '/commands/pending',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const rawBranch = cleanText(req.query.branch_code, 32);
        const rawUuid = cleanText(req.query.agent_uuid, 64);

        if (!rawBranch || !isValidBranchCode(rawBranch)) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Valid branch_code query parameter is required.',
            },
          });
          return;
        }

        const claimed = await commandStore.claimPendingCommands({
          branch_code: rawBranch,
          agent_uuid: rawUuid || undefined,
        });

        res.status(200).json({
          status: 'ok',
          count: claimed.length,
          commands: claimed,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * POST /api/agent/commands/:commandId/result
   * Records real execution result and stdout returned by a branch Windows agent.
   */
  router.post(
    '/commands/:commandId/result',
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { commandId } = req.params;
        const body = req.body || {};
        const status = body.status === 'failed' ? 'failed' : body.status === 'completed' ? 'completed' : null;
        if (!status) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'status must be "completed" or "failed".',
            },
          });
          return;
        }

        const updated = await commandStore.completeCommand(commandId, {
          status,
          exit_code: typeof body.exit_code === 'number' ? body.exit_code : status === 'completed' ? 0 : 1,
          stdout: typeof body.stdout === 'string' ? body.stdout : undefined,
          error_message: typeof body.error_message === 'string' ? body.error_message : undefined,
        });

        if (!updated) {
          res.status(404).json({
            error: {
              code: 'COMMAND_NOT_FOUND',
              message: `Command '${commandId}' not found.`,
            },
          });
          return;
        }

        if (status === 'completed' && updated.command_type === 'restart_spooler' && updated.printer_id && repo) {
          await repo.upsertPrinterStatus(updated.printer_id, 'connected', new Date().toISOString());
        }

        res.status(200).json({
          status: 'ok',
          data: updated,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  /**
   * GET /api/agent/download-windows-agent
   * Generates a 1-click native Windows PowerShell agent (.bat) that reports
   * securely to this Control Plane API (/api/agent/*) without embedding any
   * privileged database credentials or unvalidated query parameters.
   */
  router.get(
    '/download-windows-agent',
    adminAuthMiddleware,
    (req: Request, res: Response): void => {
      const rawBranchCode = typeof req.query.branch_code === 'string' ? req.query.branch_code.trim() : '01';
      const rawCustomerCode = typeof req.query.customer_code === 'string' ? req.query.customer_code.trim() : '343';

      if (!SAFE_AGENT_CODE_REGEX.test(rawBranchCode) || !SAFE_AGENT_CODE_REGEX.test(rawCustomerCode)) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'branch_code and customer_code must be 1-32 alphanumeric, hyphen, or underscore characters.',
          },
        });
        return;
      }

      const branchCode = rawBranchCode;
      const customerCode = rawCustomerCode;
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'bat';
      const format: 'ps1' | 'vbs' | 'bat' =
        rawFormat === 'ps1' ? 'ps1' : rawFormat === 'vbs' ? 'vbs' : 'bat';

      const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim().toLowerCase();
      const safeProto = forwardedProto === 'https' ? 'https' : 'http';
      const rawHost = String(req.get('host') || `localhost:${config.port}`).trim();
      const safeHost = SAFE_HOST_REGEX.test(rawHost) ? rawHost : `localhost:${config.port}`;

      const parseSafeOrigin = (raw: unknown): string | null => {
        if (typeof raw !== 'string') return null;
        const trimmed = raw.trim();
        if (!trimmed || trimmed.length > 255) return null;
        try {
          const parsed = new URL(trimmed);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
          if (!SAFE_HOST_REGEX.test(parsed.host)) return null;
          return `${parsed.protocol}//${parsed.host}`;
        } catch {
          return null;
        }
      };

      const isLoopbackOrigin = (origin: string): boolean => {
        try {
          const host = new URL(origin).hostname.toLowerCase();
          return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
        } catch {
          return true;
        }
      };

      const forwardedHostRaw = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
      const forwardedOrigin = SAFE_HOST_REGEX.test(forwardedHostRaw)
        ? parseSafeOrigin(`${safeProto}://${forwardedHostRaw}`)
        : null;

      const candidateOrigins = [
        parseSafeOrigin(req.query.base_url),
        parseSafeOrigin(req.headers.origin),
        forwardedOrigin,
        config.nodeEnv !== 'test' ? parseSafeOrigin(process.env.APP_URL) : null,
        config.nodeEnv !== 'test' ? parseSafeOrigin(process.env.RENDER_EXTERNAL_URL) : null,
        parseSafeOrigin(`${safeProto}://${safeHost}`),
      ].filter((u): u is string => Boolean(u));

      const controlPlaneUrl =
        candidateOrigins.find((u) => !isLoopbackOrigin(u)) ||
        candidateOrigins[0] ||
        `${safeProto}://${safeHost}`;

      const scriptParams = {
        branchCode,
        customerCode,
        controlPlaneUrl,
        agentAuthToken: config.agentAuthToken,
      };

      if (format === 'ps1') {
        const psScript = buildUnifiedBranchPowerShellScript({
          ...scriptParams,
          silentByDefault: false,
        });
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="almujtama_agent_${branchCode}.ps1"`);
        res.send(psScript);
        return;
      }

      if (format === 'vbs') {
        const vbsScript = buildUnifiedBranchVbsLauncher(scriptParams);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="almujtama_silent_${branchCode}.vbs"`);
        res.send(vbsScript);
        return;
      }

      const batScript = buildUnifiedBranchBatchScript(scriptParams);
      res.setHeader('Content-Type', 'application/x-bat');
      res.setHeader('Content-Disposition', `attachment; filename="run_bixolon_agent_${branchCode}.bat"`);
      res.send(batScript);
    }
  );

  return router;
}
