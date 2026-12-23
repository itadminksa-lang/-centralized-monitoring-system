/**
 * Central Control Plane API — Warehouse & Dispatch Routes
 *
 * Exposes persistent endpoints for IT Warehouse stock, branch dispatch vouchers,
 * equipment returns, and custom equipment categories under /api/warehouse.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { ServerConfig } from '../config/index.js';
import { createAdminAuthMiddleware } from '../middleware/adminAuth.js';
import {
  WarehouseStore,
  WarehouseConflictError,
  getWarehouseStore,
} from '../repositories/warehouseStore.js';
import {
  EquipmentCondition,
  DispatchUrgency,
} from '../../src/types/warehouse.js';
import {
  isValidDeliveryToken,
  validateReceiverName,
  cleanText,
} from '../../shared/validation.js';
import {
  AuditLogStore,
  extractOperatorFromHeaders,
  getAuditLogStore,
} from '../repositories/auditLogStore.js';

function safeDecodeParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return '';
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
}

const VALID_CONDITIONS: EquipmentCondition[] = ['working', 'faulty', 'scrap'];
const VALID_URGENCIES: DispatchUrgency[] = ['routine', 'urgent', 'critical_pos_down'];

function cleanString(val: unknown, maxLen = 255): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function toPublicVoucherView(v: any) {
  return {
    voucher_number: v.voucher_number,
    destination_branch_name: v.destination_branch_name,
    destination_branch_city: v.destination_branch_city,
    equipment_code: v.equipment_code,
    equipment_name: v.equipment_name,
    equipment_brand: v.equipment_brand,
    equipment_category: v.equipment_category,
    equipment_serial: v.equipment_serial,
    courier_or_driver: v.courier_or_driver,
    urgency: v.urgency,
    dispatched_by: v.dispatched_by,
    dispatched_at: v.dispatched_at,
    status: v.status,
    received_by: v.received_by || null,
    received_at: v.received_at || null,
  };
}

export function createWarehouseRouter(
  config: ServerConfig,
  storeOverride?: WarehouseStore,
  auditStoreOverride?: AuditLogStore
): Router {
  const router = Router();
  const store = storeOverride || getWarehouseStore();
  const auditStore =
    auditStoreOverride ||
    (config.nodeEnv === 'test' ? new AuditLogStore({ persistToDisk: false }) : getAuditLogStore());
  const authMiddleware = createAdminAuthMiddleware(config);

  /**
   * GET /api/warehouse/public/deliver/:token
   * Public token-scoped lookup for Branch Mobile QR Delivery Sign-Off.
   * Returns only single-voucher non-sensitive custody details.
   */
  router.get('/public/deliver/:token', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = req.params.token?.trim() || '';
      if (!isValidDeliveryToken(token)) {
        res.status(400).json({
          error: { code: 'INVALID_TOKEN', message: 'Invalid delivery sign-off QR token format.' },
        });
        return;
      }

      const voucher = await store.findVoucherByDeliveryToken(token);
      if (!voucher) {
        res.status(404).json({
          error: { code: 'VOUCHER_NOT_FOUND', message: 'Delivery voucher not found or expired.' },
        });
        return;
      }

      res.status(200).json({ status: 'ok', data: toPublicVoucherView(voucher) });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/warehouse/public/deliver/:token
   * Public token-scoped branch receipt confirmation from mobile phone QR scan.
   */
  router.post('/public/deliver/:token', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = req.params.token?.trim() || '';
      if (!isValidDeliveryToken(token)) {
        res.status(400).json({
          error: { code: 'INVALID_TOKEN', message: 'Invalid delivery sign-off QR token format.' },
        });
        return;
      }

      const receiver = validateReceiverName(req.body?.received_by);
      if (!receiver.valid) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: receiver.error || 'Receiver full name is required.' },
        });
        return;
      }

      const notes = cleanText(req.body?.notes, 300) || undefined;
      const result = await store.deliverByToken(token, receiver.value, undefined, notes);

      if (!result.voucher) {
        res.status(404).json({
          error: { code: 'VOUCHER_NOT_FOUND', message: 'Delivery voucher not found.' },
        });
        return;
      }

      res.status(200).json({ status: 'ok', data: toPublicVoucherView(result.voucher) });
    } catch (err) {
      if (err instanceof WarehouseConflictError) {
        res.status(409).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      next(err);
    }
  });

  router.use(authMiddleware);

  /**
   * GET /api/warehouse
   * Returns complete synchronized warehouse stock, dispatches, and custom categories.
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
   * POST /api/warehouse/items
   * Registers a new hardware asset into Central Warehouse stock.
   */
  router.post('/items', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body || {};
      const name = cleanString(body.name, 200);
      const brand = cleanString(body.brand, 100) || 'Generic';
      const category = cleanString(body.category, 80) || 'printer';
      const model = cleanString(body.model, 120) || name;
      const serial_number = cleanString(body.serial_number, 120) || `SN-${Date.now().toString().slice(-6)}`;
      const location_bin = cleanString(body.location_bin, 120) || 'Central Bin';
      const notes = cleanString(body.notes, 500);
      const condition: EquipmentCondition = VALID_CONDITIONS.includes(body.condition)
        ? body.condition
        : 'working';

      if (!name) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Equipment name is required and must be 1-200 characters.',
          },
        });
        return;
      }

      const result = await store.addEquipment({
        name,
        brand,
        category,
        model,
        serial_number,
        condition,
        location_bin,
        notes,
      });

      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: 'WAREHOUSE_ADD_ITEM',
        target_type: 'warehouse',
        target_id: result.item.id,
        summary: `Registered warehouse asset ${result.item.item_code} (${result.item.name})`,
      });

      res.status(201).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/warehouse/items/:id/toggle-condition
   * Toggles item condition between 'working' and 'faulty'.
   */
  router.patch('/items/:id/toggle-condition', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const result = await store.toggleCondition(id);
      if (!result.item) {
        res.status(404).json({
          error: { code: 'ITEM_NOT_FOUND', message: `Warehouse item '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/warehouse/items/:id/return
   * Audit [10]: Checks equipment back into Central Warehouse from a branch.
   */
  router.post('/items/:id/return', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const body = req.body || {};

      let condition: EquipmentCondition | undefined;
      if (body.condition !== undefined) {
        if (!VALID_CONDITIONS.includes(body.condition)) {
          res.status(400).json({
            error: { code: 'VALIDATION_ERROR', message: 'Invalid equipment condition.' },
          });
          return;
        }
        condition = body.condition;
      }

      const location_bin = cleanString(body.location_bin, 120) || undefined;
      const returned_by = cleanString(body.returned_by, 150) || undefined;
      const notes = cleanString(body.notes, 400) || undefined;

      const result = await store.returnToWarehouse(id, {
        condition,
        location_bin,
        returned_by,
        notes,
      });

      if (!result.item) {
        res.status(404).json({
          error: { code: 'ITEM_NOT_FOUND', message: `Warehouse item '${id}' not found.` },
        });
        return;
      }

      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      if (err instanceof WarehouseConflictError) {
        res.status(409).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * PATCH /api/warehouse/items/:id
   * Updates warehouse equipment fields.
   */
  router.patch('/items/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const body = req.body || {};
      const updates: Record<string, any> = {};

      if (body.name !== undefined) {
        const name = cleanString(body.name, 200);
        if (!name) {
          res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Equipment name cannot be empty.' } });
          return;
        }
        updates.name = name;
      }
      if (body.brand !== undefined) updates.brand = cleanString(body.brand, 100) || 'Generic';
      if (body.category !== undefined) {
        const category = cleanString(body.category, 80);
        if (!category) {
          res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Category cannot be empty.' } });
          return;
        }
        updates.category = category;
      }
      if (body.model !== undefined) updates.model = cleanString(body.model, 120);
      if (body.serial_number !== undefined) {
        const serial = cleanString(body.serial_number, 120);
        if (!serial) {
          res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Serial number cannot be empty.' } });
          return;
        }
        updates.serial_number = serial;
      }
      if (body.location_bin !== undefined) updates.location_bin = cleanString(body.location_bin, 120) || 'Central Bin';
      if (body.notes !== undefined) updates.notes = cleanString(body.notes, 500);
      if (body.condition !== undefined) {
        if (!VALID_CONDITIONS.includes(body.condition)) {
          res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid equipment condition.' } });
          return;
        }
        updates.condition = body.condition;
      }

      const result = await store.updateEquipment(id, updates);
      if (!result.item) {
        res.status(404).json({
          error: { code: 'ITEM_NOT_FOUND', message: `Warehouse item '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/warehouse/items/:id
   * Permanently removes equipment from warehouse stock (blocked while In Transit).
   */
  router.delete('/items/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const result = await store.deleteEquipment(id);
      if (!result.deleted) {
        res.status(404).json({
          error: { code: 'ITEM_NOT_FOUND', message: `Warehouse item '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      if (err instanceof WarehouseConflictError) {
        res.status(409).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * POST /api/warehouse/dispatches
   * Creates a new dispatch voucher and updates target item status to in_transit.
   */
  router.post('/dispatches', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body || {};
      const equipment_id = cleanString(body.equipment_id, 100);
      const destination_branch_id = cleanString(body.destination_branch_id, 100);
      const destination_branch_name = cleanString(body.destination_branch_name, 200);
      const destination_branch_city = cleanString(body.destination_branch_city, 100) || 'Saudi Arabia';
      const requested_by = cleanString(body.requested_by, 150);
      const dispatched_by = cleanString(body.dispatched_by, 150);
      const dispatched_at = cleanString(body.dispatched_at, 80) || new Date().toISOString();
      const courier_or_driver = cleanString(body.courier_or_driver, 200) || 'Internal Delivery';
      const reason_or_ticket = cleanString(body.reason_or_ticket, 300) || 'Branch hardware replenishment';
      const urgency: DispatchUrgency = VALID_URGENCIES.includes(body.urgency)
        ? body.urgency
        : 'routine';

      if (!equipment_id || !destination_branch_id || !destination_branch_name || !requested_by || !dispatched_by) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'equipment_id, destination_branch_id, destination_branch_name, requested_by, and dispatched_by are required.',
          },
        });
        return;
      }

      const snapshot = await store.getSnapshot();
      const targetItem = snapshot.items.find((i) => i.id === equipment_id);
      if (!targetItem) {
        res.status(404).json({
          error: {
            code: 'ITEM_NOT_FOUND',
            message: `Warehouse equipment '${equipment_id}' does not exist.`,
          },
        });
        return;
      }

      const result = await store.createDispatch({
        destination_branch_id,
        destination_branch_name,
        destination_branch_city,
        equipment_id,
        equipment_code: targetItem.item_code,
        equipment_name: targetItem.name,
        equipment_category: targetItem.category || 'printer',
        equipment_brand: targetItem.brand,
        equipment_serial: targetItem.serial_number,
        requested_by,
        dispatched_by,
        dispatched_at,
        received_by: null,
        received_at: null,
        courier_or_driver,
        urgency,
        status: 'in_transit',
        reason_or_ticket,
        notes: cleanString(body.notes, 500) || undefined,
      });

      const op = extractOperatorFromHeaders(req.headers);
      await auditStore.record({
        ...op,
        action: 'WAREHOUSE_DISPATCH',
        target_type: 'warehouse',
        target_id: result.voucher.id,
        summary: `Dispatched ${targetItem.item_code} to ${destination_branch_name} (${result.voucher.voucher_number})`,
      });

      res.status(201).json({ status: 'ok', data: result });
    } catch (err) {
      if (err instanceof WarehouseConflictError) {
        res.status(409).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * PATCH /api/warehouse/dispatches/:id/deliver
   * Marks a dispatch voucher and its equipment as delivered with actual receiver & timestamp.
   */
  router.patch('/dispatches/:id/deliver', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const body = req.body || {};

      if (body.received_by !== undefined && !cleanString(body.received_by, 150)) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Receiver name cannot be empty.' },
        });
        return;
      }

      const receivedBy = cleanString(body.received_by, 150) || undefined;
      const receivedAt = cleanString(body.received_at, 80) || undefined;

      const result = await store.markDelivered(id, receivedBy, receivedAt);
      if (!result.voucher) {
        res.status(404).json({
          error: { code: 'VOUCHER_NOT_FOUND', message: `Dispatch voucher '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/warehouse/dispatches/:id
   * Deletes a dispatch voucher from history and restores in-transit equipment to stock.
   */
  router.delete('/dispatches/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      const result = await store.deleteDispatch(id);
      if (!result.deleted) {
        res.status(404).json({
          error: { code: 'VOUCHER_NOT_FOUND', message: `Dispatch voucher '${id}' not found.` },
        });
        return;
      }
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/warehouse/categories
   * Adds a custom equipment category.
   */
  router.post('/categories', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const name = cleanString(req.body?.name, 80);
      if (!name) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Category name is required (1-80 characters).' },
        });
        return;
      }
      const result = await store.addCustomCategory(name);
      res.status(201).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * PATCH /api/warehouse/categories/:name
   * Audit [11]: Renames a custom equipment category across store, items, and dispatches.
   */
  router.patch('/categories/:name', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const oldName = safeDecodeParam(req.params.name);
      if (oldName === null) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid URL-encoded category name.' },
        });
        return;
      }
      const newName = cleanString(req.body?.name, 80);

      if (!oldName || !newName) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Both existing category and new category name (1-80 characters) are required.' },
        });
        return;
      }

      const result = await store.renameCustomCategory(oldName, newName);
      if (!result.renamed) {
        res.status(404).json({
          error: { code: 'CATEGORY_NOT_FOUND', message: `Custom category '${oldName}' not found.` },
        });
        return;
      }

      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      if (err instanceof WarehouseConflictError) {
        res.status(409).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      next(err);
    }
  });

  /**
   * DELETE /api/warehouse/categories/:name
   * Removes a custom equipment category.
   */
  router.delete('/categories/:name', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const name = safeDecodeParam(req.params.name);
      if (name === null || !name) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid category name parameter.' },
        });
        return;
      }
      const result = await store.deleteCustomCategory(name);
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /api/warehouse/migrate-local
   * One-time migration from legacy browser localStorage when server revision is 0.
   */
  router.post('/migrate-local', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body || {};
      const items = Array.isArray(body.items) ? body.items.slice(0, 1000) : undefined;
      const dispatches = Array.isArray(body.dispatches) ? body.dispatches.slice(0, 1000) : undefined;
      const customCategories = Array.isArray(body.customCategories)
        ? body.customCategories.filter((c: unknown): c is string => typeof c === 'string').slice(0, 100)
        : undefined;

      const result = await store.migrateLegacyState({ items, dispatches, customCategories });
      res.status(200).json({ status: 'ok', data: result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
