/**
 * Central Control Plane API — Route Aggregator
 *
 * Mounts all sub-routers under the /api prefix with unified stores for
 * persistent telemetry, two-way commands, warehouse custody, branch network,
 * and operator audit trails.
 */

import { Router } from 'express';
import { ServerConfig } from '../config/index.js';
import { createHealthRouter } from './health.js';
import { createAgentRouter } from './agent.js';
import { createMonitoringRouter } from './monitoring.js';
import { createAdminRouter } from './admin.js';
import { createSpeedtestRouter } from './speedtest.js';
import { createWarehouseRouter } from './warehouse.js';
import { createBranchNetworkRouter } from './branchNetwork.js';
import { createBranchAssetsRouter } from './branchAssets.js';
import { IAgentRepository } from '../repositories/types.js';
import { AgentService } from '../services/agentService.js';
import { getAgentRepository } from '../repositories/index.js';
import { WarehouseStore, getWarehouseStore } from '../repositories/warehouseStore.js';
import { BranchNetworkStore, getBranchNetworkStore } from '../repositories/branchNetworkStore.js';
import { BranchAssetStore, getBranchAssetStore } from '../repositories/branchAssetStore.js';
import { AgentCommandStore, getAgentCommandStore } from '../repositories/commandQueueStore.js';
import { SpeedtestStore, getSpeedtestStore } from '../repositories/speedtestStore.js';
import { AuditLogStore, getAuditLogStore } from '../repositories/auditLogStore.js';
import { UnifiedBranchSyncService } from '../services/unifiedBranchSync.js';

export interface ApiRouterOptions {
  agentRepository?: IAgentRepository;
  agentService?: AgentService;
  warehouseStore?: WarehouseStore;
  branchNetworkStore?: BranchNetworkStore;
  branchAssetStore?: BranchAssetStore;
  commandQueueStore?: AgentCommandStore;
  speedtestStore?: SpeedtestStore;
  auditLogStore?: AuditLogStore;
}

export function createApiRouter(config: ServerConfig, options?: ApiRouterOptions): Router {
  const router = Router();
  const repo = options?.agentRepository || getAgentRepository(config);
  const commandStore = options?.commandQueueStore || (
    config.nodeEnv === 'test' ? new AgentCommandStore({ persistToDisk: false }) : getAgentCommandStore()
  );
  const warehouseStore = options?.warehouseStore || (
    config.nodeEnv === 'test' ? new WarehouseStore({ persistToDisk: false }) : getWarehouseStore()
  );
  const branchNetworkStore = options?.branchNetworkStore || (
    config.nodeEnv === 'test' ? new BranchNetworkStore({ persistToDisk: false }) : getBranchNetworkStore()
  );
  const branchAssetStore = options?.branchAssetStore || (
    config.nodeEnv === 'test' ? new BranchAssetStore({ persistToDisk: false }) : getBranchAssetStore()
  );
  const speedtestStore = options?.speedtestStore || (
    config.nodeEnv === 'test' ? new SpeedtestStore({ persistToDisk: false }) : getSpeedtestStore()
  );
  const auditLogStore = options?.auditLogStore || (
    config.nodeEnv === 'test' ? new AuditLogStore({ persistToDisk: false }) : getAuditLogStore()
  );
  const unifiedSync = new UnifiedBranchSyncService(repo, branchNetworkStore, branchAssetStore);

  // Foundation health check (unauthenticated)
  router.use(createHealthRouter(config));

  // Agent registration & lifecycle endpoints
  router.use('/agent', createAgentRouter(config, options?.agentService, repo, commandStore, branchAssetStore));

  // Real database monitoring endpoints
  router.use('/monitoring', createMonitoringRouter(config, repo, commandStore, auditLogStore));

  // Customer & Branch Management Administration
  const adminRouter = createAdminRouter(config, repo, unifiedSync, auditLogStore);
  router.use('/admin', adminRouter);
  router.use('/management', adminRouter);

  // Centralized IT Warehouse & Branch Dispatch API
  router.use('/warehouse', createWarehouseRouter(config, warehouseStore, auditLogStore));

  // Centralized KSA Branch Network & SIM Fleet API (with Unified Sync & Live Telemetry)
  router.use(
    '/branch-network',
    createBranchNetworkRouter(config, branchNetworkStore, unifiedSync, {
      speedtestStore,
      commandStore,
      repo,
      auditStore: auditLogStore,
    })
  );

  // Centralized Branch IT Asset Inventory & Printer Cartridge Overrides API
  router.use('/branch-assets', createBranchAssetsRouter(config, branchAssetStore));

  // High-precision live speedtest & persistent ping telemetry probes
  router.use(
    '/speedtest',
    createSpeedtestRouter(config, {
      speedtestStore,
      branchNetworkStore,
    })
  );

  if (config.nodeEnv !== 'test') {
    void unifiedSync
      .reconcileBranchMetadata()
      .then((summary) => {
        if (summary.updatedBranches > 0 || summary.networkRecordsUpdated > 0) {
          console.info(
            `[BranchSync] Auto-reconciled ${summary.updatedBranches} branch(es) and ${summary.networkRecordsUpdated} network record(s).`
          );
        }
      })
      .catch((err) => {
        console.warn('[BranchSync] Startup metadata reconciliation skipped:', err?.message || err);
      });
  }

  return router;
}
