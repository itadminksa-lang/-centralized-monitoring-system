/**
 * Central Control Plane API — Administration Routes
 * 
 * Secure management endpoints for Customers and Branches.
 * Strictly enforces server-side validation, unique constraints, and authentication.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { ServerConfig } from '../config/index.js';
import { IAgentRepository } from '../repositories/types.js';
import { createAdminAuthMiddleware } from '../middleware/adminAuth.js';
import { UnifiedBranchSyncService, UnifiedNetworkDefaults } from '../services/unifiedBranchSync.js';
import { BranchNetworkRecord } from '../../src/types/branchNetwork.js';
import {
  AuditLogStore,
  extractOperatorFromHeaders,
  getAuditLogStore,
} from '../repositories/auditLogStore.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_REGEX = /^[A-Za-z0-9_\-\.]+$/;
const VALID_ROUTERS = new Set(['RUTX50', 'ZTE', 'HUAWEI', 'FIBER', 'STC', 'Mobily', 'Other']);
const VALID_OPERATORS = new Set(['Mobily', 'STC', 'Zain', 'GLOBAL IT', 'FIBER']);
const VALID_VENDORS = new Set(['STC', 'Mobily', 'Global IT', 'Zain']);

export function createAdminRouter(
  config: ServerConfig,
  repo: IAgentRepository,
  syncService?: UnifiedBranchSyncService,
  auditStoreOverride?: AuditLogStore
): Router {
  const router = Router();
  const authMiddleware = createAdminAuthMiddleware(config);
  const auditStore =
    auditStoreOverride ||
    (config.nodeEnv === 'test' ? new AuditLogStore({ persistToDisk: false }) : getAuditLogStore());

  /**
   * GET /api/admin/auth/status
   * Public check for whether admin authorization credentials are required by the server.
   */
  router.get('/auth/status', (_req: Request, res: Response) => {
    const requiresAuth = Boolean(config.adminAuthToken && config.adminAuthToken.trim().length > 0);
    return res.status(200).json({
      status: 'ok',
      requires_auth: requiresAuth,
    });
  });

  // Apply authentication middleware to all administrative data endpoints
  router.use(authMiddleware);

  /**
   * GET /api/admin/audit-logs
   * Returns recent operator-attributed administrative and operational audit events.
   */
  router.get('/audit-logs', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const limitRaw = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 50;
      const targetType = typeof req.query.target_type === 'string' ? req.query.target_type.trim() : undefined;
      const logs = await auditStore.listRecent({
        limit: Number.isFinite(limitRaw) ? limitRaw : 50,
        target_type: targetType || undefined,
      });
      res.status(200).json({ status: 'ok', data: logs });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/admin/customers
   * Lists all customers with optional search filtering.
   */
  router.get('/customers', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const customers = await repo.listCustomers(search);
      res.status(200).json({ status: 'ok', data: customers });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/admin/customers
   * Creates a new customer account.
   */
  router.post('/customers', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, code, status } = req.body || {};

      if (!name || typeof name !== 'string' || name.trim().length === 0) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Customer name is required and must be between 1 and 255 characters.',
          },
        });
        return;
      }
      if (name.trim().length > 255) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Customer name must not exceed 255 characters.',
          },
        });
        return;
      }

      if (!code || typeof code !== 'string' || code.trim().length === 0) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Customer code is required and must be between 1 and 64 characters.',
          },
        });
        return;
      }
      const trimmedCode = code.trim().toUpperCase();
      if (trimmedCode.length > 64 || !CODE_REGEX.test(trimmedCode)) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Customer code must be alphanumeric (letters, numbers, hyphens, underscores) up to 64 characters.',
          },
        });
        return;
      }

      let customerStatus: 'active' | 'inactive' | 'suspended' = 'active';
      if (status !== undefined) {
        if (!['active', 'inactive', 'suspended'].includes(status)) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: "Customer status must be one of: 'active', 'inactive', 'suspended'.",
            },
          });
          return;
        }
        customerStatus = status;
      }

      // Check duplicate code
      const existing = await repo.findCustomerByCode(trimmedCode);
      if (existing) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_CUSTOMER_CODE',
            message: `Customer with code '${trimmedCode}' already exists.`,
          },
        });
        return;
      }

      const created = await repo.createCustomer({
        name: name.trim(),
        code: trimmedCode,
        status: customerStatus,
      });

      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: 'CUSTOMER_CREATE',
        target_type: 'customer',
        target_id: created.id,
        summary: `Created customer tenant '${created.name}' (${created.code})`,
      });

      res.status(201).json({ status: 'ok', data: created });
    } catch (err: any) {
      if (err?.message?.includes('already exists')) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_CUSTOMER_CODE',
            message: err.message,
          },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * GET /api/admin/customers/:id
   * Retrieves single customer details along with associated branches.
   */
  router.get('/customers/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const customer = await repo.findCustomerById(id);
      if (!customer) {
        res.status(404).json({
          error: {
            code: 'CUSTOMER_NOT_FOUND',
            message: `Customer with ID '${id}' not found.`,
          },
        });
        return;
      }

      const branches = await repo.listBranches(customer.id);
      res.status(200).json({
        status: 'ok',
        data: {
          ...customer,
          branches,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/admin/customers/:id
   * Updates an existing customer's name, code, or status.
   */
  router.patch('/customers/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const existing = await repo.findCustomerById(id);
      if (!existing) {
        res.status(404).json({
          error: {
            code: 'CUSTOMER_NOT_FOUND',
            message: `Customer with ID '${id}' not found.`,
          },
        });
        return;
      }

      const { name, code, status } = req.body || {};
      const updates: { name?: string; code?: string; status?: 'active' | 'inactive' | 'suspended' } = {};

      if (name !== undefined) {
        if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 255) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Customer name must be a string between 1 and 255 characters.',
            },
          });
          return;
        }
        updates.name = name.trim();
      }

      if (code !== undefined) {
        if (typeof code !== 'string' || code.trim().length === 0 || code.trim().length > 64 || !CODE_REGEX.test(code.trim())) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Customer code must be alphanumeric (letters, numbers, hyphens, underscores) up to 64 characters.',
            },
          });
          return;
        }
        const trimmedCode = code.trim().toUpperCase();
        if (trimmedCode !== existing.code) {
          const duplicate = await repo.findCustomerByCode(trimmedCode);
          if (duplicate && duplicate.id !== id) {
            res.status(409).json({
              error: {
                code: 'DUPLICATE_CUSTOMER_CODE',
                message: `Customer with code '${trimmedCode}' already exists.`,
              },
            });
            return;
          }
        }
        updates.code = trimmedCode;
      }

      if (status !== undefined) {
        if (!['active', 'inactive', 'suspended'].includes(status)) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: "Customer status must be one of: 'active', 'inactive', 'suspended'.",
            },
          });
          return;
        }
        updates.status = status;
      }

      const updated = await repo.updateCustomer(id, updates);
      res.status(200).json({ status: 'ok', data: updated });
    } catch (err: any) {
      if (err?.message?.includes('already exists')) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_CUSTOMER_CODE',
            message: err.message,
          },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * GET /api/admin/customers/:customerId/branches
   * Lists all branches for a given customer.
   */
  router.get('/customers/:customerId/branches', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { customerId } = req.params;
      const customer = await repo.findCustomerById(customerId);
      if (!customer) {
        res.status(404).json({
          error: {
            code: 'CUSTOMER_NOT_FOUND',
            message: `Customer with ID '${customerId}' not found.`,
          },
        });
        return;
      }

      const branches = await repo.listBranches(customerId);
      res.status(200).json({ status: 'ok', data: branches });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/admin/customers/:customerId/branches
   * Creates a new branch under the specified customer.
   */
  router.post('/customers/:customerId/branches', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { customerId } = req.params;
      const customer = await repo.findCustomerById(customerId);
      if (!customer) {
        res.status(404).json({
          error: {
            code: 'CUSTOMER_NOT_FOUND',
            message: `Customer with ID '${customerId}' does not exist.`,
          },
        });
        return;
      }

      const {
        branch_code,
        name,
        city,
        country,
        is_active,
        router_model,
        operator,
        vendor,
        sim_number,
        sim_serial,
        service_number,
        address,
        district,
      } = req.body || {};

      if (!branch_code || typeof branch_code !== 'string' || branch_code.trim().length === 0) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Branch code is required and must be between 1 and 64 characters.',
          },
        });
        return;
      }
      const trimmedBranchCode = branch_code.trim().toUpperCase();
      if (trimmedBranchCode.length > 64 || !CODE_REGEX.test(trimmedBranchCode)) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Branch code must be alphanumeric (letters, numbers, hyphens, underscores) up to 64 characters.',
          },
        });
        return;
      }

      if (!name || typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 255) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Branch name is required and must be between 1 and 255 characters.',
          },
        });
        return;
      }

      // Check duplicate branch_code for this customer
      const existing = await repo.findBranchByCustomerAndCode(customerId, trimmedBranchCode);
      if (existing) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_BRANCH_CODE',
            message: `Branch with code '${trimmedBranchCode}' already exists for customer '${customer.name}'.`,
          },
        });
        return;
      }

      const branch = await repo.createBranch({
        customer_id: customerId,
        branch_code: trimmedBranchCode,
        name: name.trim(),
        city: typeof city === 'string' ? city.trim() : null,
        country: typeof country === 'string' && country.trim().length > 0 ? country.trim() : 'SA',
        is_active: typeof is_active === 'boolean' ? is_active : true,
      });

      const networkDefaults: UnifiedNetworkDefaults = {
        ...(VALID_ROUTERS.has(router_model)
          ? { router_model: router_model as BranchNetworkRecord['router_model'] }
          : {}),
        ...(VALID_OPERATORS.has(operator)
          ? { operator: operator as BranchNetworkRecord['operator'] }
          : {}),
        ...(VALID_VENDORS.has(vendor)
          ? { vendor: vendor as BranchNetworkRecord['vendor'] }
          : {}),
        ...(typeof sim_number === 'string' ? { sim_number: sim_number.trim().slice(0, 64) } : {}),
        ...(typeof sim_serial === 'string' ? { sim_serial: sim_serial.trim().slice(0, 100) } : {}),
        ...(typeof service_number === 'string'
          ? { service_number: service_number.trim().slice(0, 100) }
          : {}),
        ...(typeof address === 'string' ? { address: address.trim().slice(0, 400) } : {}),
        ...(typeof district === 'string' ? { district: district.trim().slice(0, 120) } : {}),
      };

      const synced = syncService
        ? await syncService.syncOnBranchCreated(branch, networkDefaults)
        : undefined;

      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: 'BRANCH_CREATE',
        target_type: 'branch',
        target_id: branch.id,
        summary: `Created branch '${branch.name}' (${branch.branch_code}) in ${branch.city || 'SA'}`,
      });

      res.status(201).json({ status: 'ok', data: branch, synced });
    } catch (err: any) {
      if (err?.message?.includes('already exists')) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_BRANCH_CODE',
            message: err.message,
          },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * PATCH /api/admin/branches/:id
   * Updates an existing branch's code, name, location, or active status.
   */
  router.patch('/branches/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const existing = await repo.findBranchById(id);
      if (!existing) {
        res.status(404).json({
          error: {
            code: 'BRANCH_NOT_FOUND',
            message: `Branch with ID '${id}' not found.`,
          },
        });
        return;
      }

      const { branch_code, name, city, country, is_active } = req.body || {};
      const updates: { branch_code?: string; name?: string; city?: string | null; country?: string | null; is_active?: boolean } = {};

      if (branch_code !== undefined) {
        if (typeof branch_code !== 'string' || branch_code.trim().length === 0 || branch_code.trim().length > 64 || !CODE_REGEX.test(branch_code.trim())) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Branch code must be alphanumeric (letters, numbers, hyphens, underscores) up to 64 characters.',
            },
          });
          return;
        }
        const trimmedBranchCode = branch_code.trim().toUpperCase();
        if (trimmedBranchCode !== existing.branch_code) {
          const duplicate = await repo.findBranchByCustomerAndCode(existing.customer_id, trimmedBranchCode);
          if (duplicate && duplicate.id !== id) {
            res.status(409).json({
              error: {
                code: 'DUPLICATE_BRANCH_CODE',
                message: `Branch with code '${trimmedBranchCode}' already exists for this customer.`,
              },
            });
            return;
          }
        }
        updates.branch_code = trimmedBranchCode;
      }

      if (name !== undefined) {
        if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 255) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Branch name must be a string between 1 and 255 characters.',
            },
          });
          return;
        }
        updates.name = name.trim();
      }

      if (city !== undefined) {
        updates.city = typeof city === 'string' ? city.trim() : null;
      }

      if (country !== undefined) {
        updates.country = typeof country === 'string' && country.trim().length > 0 ? country.trim() : 'SA';
      }

      if (is_active !== undefined) {
        if (typeof is_active !== 'boolean') {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Property "is_active" must be a boolean.',
            },
          });
          return;
        }
        updates.is_active = is_active;
      }

      const previousBranch = { ...existing };
      const updated = await repo.updateBranch(id, updates);
      if (syncService) {
        await syncService.syncOnBranchUpdated(previousBranch, updated);
      }
      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: 'BRANCH_UPDATE',
        target_type: 'branch',
        target_id: updated.id,
        summary: `Updated branch '${updated.name}' (${updated.branch_code}) — active=${updated.is_active}`,
      });
      res.status(200).json({ status: 'ok', data: updated });
    } catch (err: any) {
      if (err?.message?.includes('already exists')) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_BRANCH_CODE',
            message: err.message,
          },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * DELETE /api/admin/branches/:id
   * Permanently deletes a branch and all its associated printers.
   * Requires confirmation name check if provided.
   */
  router.delete('/branches/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const branch = await repo.findBranchById(id);
      if (!branch) {
        res.status(404).json({
          error: {
            code: 'BRANCH_NOT_FOUND',
            message: `Branch with ID '${id}' not found.`,
          },
        });
        return;
      }

      // Validate confirmation name match if provided
      const confirmName = (req.query.confirm_name as string) || req.body?.confirm_name;
      if (confirmName && typeof confirmName === 'string') {
        if (confirmName.trim().toLowerCase() !== branch.name.trim().toLowerCase()) {
          res.status(400).json({
            error: {
              code: 'CONFIRMATION_NAME_MISMATCH',
              message: `Confirmation name does not match branch name '${branch.name}'.`,
            },
          });
          return;
        }
      }

      const result = await repo.deleteBranch(id);
      if (syncService) {
        await syncService.syncOnBranchDeleted(branch);
      }
      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: 'BRANCH_DELETE',
        target_type: 'branch',
        target_id: branch.id,
        summary: `Deleted branch '${branch.name}' (${branch.branch_code})`,
      });
      res.status(200).json({
        status: 'ok',
        message: `Branch '${branch.name}' (${branch.branch_code}) deleted successfully.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/admin/branches/reconcile
   * Automatically repairs mismatched cities, missing cities, and incomplete branch names.
   */
  router.post('/branches/reconcile', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const summary = syncService
        ? await syncService.reconcileBranchMetadata()
        : { scanned: 0, updatedBranches: 0, networkRecordsUpdated: 0, fixes: [] };

      if (summary.updatedBranches > 0 || summary.networkRecordsUpdated > 0) {
        const op = extractOperatorFromHeaders(req.headers);
        await auditStore.record({
          ...op,
          action: 'BRANCH_METADATA_RECONCILE',
          target_type: 'branch',
          target_id: 'bulk',
          summary: `Auto-reconciled ${summary.updatedBranches} branch(es) and ${summary.networkRecordsUpdated} network record(s)`,
        });
      }

      res.status(200).json({ status: 'ok', data: summary });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/admin/sync-branches
   * Reconciles all master branches across Network/SIM and Branch IT Assets modules.
   */
  router.post('/sync-branches', async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const summary = syncService
        ? await syncService.syncAllMasterBranches()
        : { totalBranches: 0, networkCreated: 0, assetsCreated: 0 };
      res.status(200).json({ status: 'ok', data: summary });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/admin/printers
   * Purges all printers or all printers for a specific branch.
   */
  router.delete('/printers', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const branchId = typeof req.query.branch_id === 'string' ? req.query.branch_id.trim() : undefined;
      const result = await repo.deleteAllPrinters(branchId);
      res.status(200).json({
        status: 'ok',
        message: `Successfully deleted ${result.deleted} printer(s).`,
        deleted_count: result.deleted,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
