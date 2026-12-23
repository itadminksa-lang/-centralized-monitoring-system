/**
 * Central Control Plane API — Branch IT Assets & Printer Cartridge Override Routes
 *
 * Endpoints under /api/branch-assets protected by fail-closed admin auth.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { ServerConfig } from '../config/index.js';
import { createAdminAuthMiddleware } from '../middleware/adminAuth.js';
import { BranchAssetStore, getBranchAssetStore } from '../repositories/branchAssetStore.js';
import { BranchAssetRecord } from '../../src/types/branchAssets.js';

function cleanStr(val: unknown, maxLen = 255): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function createBranchAssetsRouter(
  config: ServerConfig,
  storeOverride?: BranchAssetStore
): Router {
  const router = Router();
  const store = storeOverride || getBranchAssetStore();
  const authMiddleware = createAdminAuthMiddleware(config);

  router.use(authMiddleware);

  /**
   * GET /api/branch-assets
   * Returns complete branch IT asset inventory and printer cartridge overrides.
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
   * PUT /api/branch-assets/branches/:branchCode
   * Creates or updates IT hardware inventory counts & specs for a single branch.
   */
  router.put('/branches/:branchCode', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const branchCode = cleanStr(req.params.branchCode, 64).toUpperCase();
      if (!branchCode) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Valid branchCode parameter is required.' },
        });
        return;
      }

      const body = (req.body || {}) as Partial<BranchAssetRecord>;
      const result = await store.upsertBranchAsset(branchCode, body);
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/branch-assets/import
   * Bulk CSV/Excel import of branch hardware asset rows.
   */
  router.post('/import', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawAssets = Array.isArray(req.body?.assets) ? req.body.assets : null;
      const replace = Boolean(req.body?.replace);
      if (!rawAssets) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Expected "assets" array in request body.' },
        });
        return;
      }

      const result = await store.importBranchAssets(rawAssets.slice(0, 1000), replace);
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PUT /api/branch-assets/printer-cartridges/:printerId
   * Sets or clears a manual toner/cartridge override for a specific printer ID.
   */
  router.put('/printer-cartridges/:printerId', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const printerId = cleanStr(req.params.printerId, 128);
      if (!printerId) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Valid printerId parameter is required.' },
        });
        return;
      }

      const supplyModelRaw = req.body?.supplyModel;
      const supplyModel = typeof supplyModelRaw === 'string' && supplyModelRaw.trim() ? supplyModelRaw.trim() : null;
      const result = await store.setPrinterCartridgeOverride(printerId, supplyModel);
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
