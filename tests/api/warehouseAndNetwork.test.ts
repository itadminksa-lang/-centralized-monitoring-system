/**
 * Central Control Plane API — Warehouse & Branch Network Sync Integration Tests
 *
 * Verifies Audit Item [1] server-side persistence & API routes:
 * - Warehouse equipment CRUD, condition toggling, custom categories, and dispatch lifecycle
 * - Dispatch voucher deletion restores in-transit equipment to in_warehouse
 * - Branch Network record CRUD, bulk import, batch ping, and dynamic custom columns
 * - Safe URL validation & prototype-pollution key filtering on custom_fields/columns
 * - One-time legacy localStorage migration (allowed only at revision === 0)
 * - Administrative token authentication enforcement (401/403)
 * - File-backed atomic disk persistence across store restarts
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createTestClient, TestClient } from './testHelper.js';
import { WarehouseStore } from '../../server/repositories/warehouseStore.js';
import { BranchNetworkStore } from '../../server/repositories/branchNetworkStore.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { generatePrintableHtml } from '../../src/utils/gatePassHtml.js';

describe('Warehouse & Branch Network Server Sync API', () => {
  let client: TestClient;
  let warehouseStore: WarehouseStore;
  let branchNetworkStore: BranchNetworkStore;

  beforeEach(async () => {
    warehouseStore = new WarehouseStore({ persistToDisk: false });
    branchNetworkStore = new BranchNetworkStore({ persistToDisk: false });
    client = await createTestClient(
      { nodeEnv: 'test', maxRequestBodySize: '1mb' },
      {
        agentRepository: new MemoryAgentRepository(),
        warehouseStore,
        branchNetworkStore,
      }
    );
  });

  afterEach(async () => {
    await client.close();
  });

  // ---------------------------------------------------------------------------
  // WAREHOUSE API TESTS
  // ---------------------------------------------------------------------------

  test('1. GET /api/warehouse returns initial seeded stock, dispatches, and custom categories', async () => {
    const res = await client.request('/api/warehouse');
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.status, 'ok');
    assert.strictEqual(body.data.revision, 0);
    assert.ok(Array.isArray(body.data.items) && body.data.items.length > 0);
    assert.ok(Array.isArray(body.data.dispatches));
    assert.ok(Array.isArray(body.data.customCategories) && body.data.customCategories.length > 0);
  });

  test('2. Warehouse item lifecycle: create, validate, toggle condition, update, and delete', async () => {
    // Validation error for missing name
    const badRes = await client.request('/api/warehouse/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brand: 'Epson' }),
    });
    assert.strictEqual(badRes.status, 400);

    // Create item
    const createRes = await client.request('/api/warehouse/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Thermal Printer TM-T88VI',
        brand: 'Epson',
        category: 'printer',
        model: 'TM-T88VI',
        serial_number: 'SN-TEST-9001',
        condition: 'working',
        location_bin: 'Shelf A-12',
        notes: 'New backup unit',
      }),
    });
    assert.strictEqual(createRes.status, 201);
    const createdBody = await createRes.json();
    const createdItem = createdBody.data.item;
    assert.ok(createdItem.id);
    assert.strictEqual(createdItem.status, 'in_warehouse');
    assert.strictEqual(createdItem.condition, 'working');
    assert.strictEqual(createdBody.data.snapshot.revision, 1);

    // Toggle condition -> faulty
    const toggleRes = await client.request(`/api/warehouse/items/${createdItem.id}/toggle-condition`, {
      method: 'PATCH',
    });
    assert.strictEqual(toggleRes.status, 200);
    const toggleBody = await toggleRes.json();
    assert.strictEqual(toggleBody.data.item.condition, 'faulty');

    // Update location_bin
    const patchRes = await client.request(`/api/warehouse/items/${createdItem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location_bin: 'Repair Bay 2' }),
    });
    assert.strictEqual(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.strictEqual(patchBody.data.item.location_bin, 'Repair Bay 2');

    // Delete item
    const delRes = await client.request(`/api/warehouse/items/${createdItem.id}`, {
      method: 'DELETE',
    });
    assert.strictEqual(delRes.status, 200);
    const delBody = await delRes.json();
    assert.strictEqual(delBody.data.deleted.id, createdItem.id);
    assert.strictEqual(
      delBody.data.snapshot.items.some((i: any) => i.id === createdItem.id),
      false
    );
  });

  test('3. Dispatch lifecycle: dispatch marks item in_transit, deliver updates it, deleting in_transit voucher restores stock', async () => {
    // Add fresh stock item
    const addRes = await client.request('/api/warehouse/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'POS Terminal Z9',
        brand: 'Sunmi',
        category: 'pos_terminal',
        serial_number: 'SN-POS-777',
      }),
    });
    const itemId = (await addRes.json()).data.item.id;

    // Dispatch item to branch
    const dspRes = await client.request('/api/warehouse/dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equipment_id: itemId,
        destination_branch_id: 'br-001',
        destination_branch_name: 'Jeddah Branch 01',
        destination_branch_city: 'Jeddah',
        requested_by: 'Branch Manager',
        dispatched_by: 'Tariq IT',
        urgency: 'urgent',
      }),
    });
    assert.strictEqual(dspRes.status, 201);
    const dspBody = await dspRes.json();
    const voucherId = dspBody.data.voucher.id;
    assert.strictEqual(dspBody.data.voucher.status, 'in_transit');

    const inTransitItem = dspBody.data.snapshot.items.find((i: any) => i.id === itemId);
    assert.strictEqual(inTransitItem.status, 'in_transit');
    assert.strictEqual(inTransitItem.current_branch_name, 'Jeddah Branch 01');

    // Deleting an in_transit voucher restores equipment back to in_warehouse
    const delRes = await client.request(`/api/warehouse/dispatches/${voucherId}`, {
      method: 'DELETE',
    });
    assert.strictEqual(delRes.status, 200);
    const delBody = await delRes.json();
    const restoredItem = delBody.data.snapshot.items.find((i: any) => i.id === itemId);
    assert.strictEqual(restoredItem.status, 'in_warehouse');
    assert.strictEqual(restoredItem.current_branch_id, null);

    // Re-dispatch and mark delivered
    const dspRes2 = await client.request('/api/warehouse/dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equipment_id: itemId,
        destination_branch_id: 'br-002',
        destination_branch_name: 'Riyadh Main Branch',
        requested_by: 'Supervisor',
        dispatched_by: 'Tariq IT',
      }),
    });
    const voucherId2 = (await dspRes2.json()).data.voucher.id;

    const deliverRes = await client.request(`/api/warehouse/dispatches/${voucherId2}/deliver`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ received_by: 'Ahmed Branch Lead' }),
    });
    assert.strictEqual(deliverRes.status, 200);
    const deliverBody = await deliverRes.json();
    assert.strictEqual(deliverBody.data.voucher.status, 'delivered');
    assert.strictEqual(deliverBody.data.voucher.received_by, 'Ahmed Branch Lead');
    const deliveredItem = deliverBody.data.snapshot.items.find((i: any) => i.id === itemId);
    assert.strictEqual(deliveredItem.status, 'delivered');
  });

  test('4. Custom categories add/delete and one-time migrate-local guard', async () => {
    // Migration succeeds at revision === 0
    const migRes1 = await client.request('/api/warehouse/migrate-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customCategories: ['Barcode Scanners', 'POS Cash Drawers'],
      }),
    });
    assert.strictEqual(migRes1.status, 200);
    const migBody1 = await migRes1.json();
    assert.strictEqual(migBody1.data.migrated, true);
    assert.strictEqual(migBody1.data.snapshot.revision, 1);
    assert.ok(migBody1.data.snapshot.customCategories.includes('POS Cash Drawers'));

    // Second migration when revision > 0 must NOT overwrite server state
    const migRes2 = await client.request('/api/warehouse/migrate-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customCategories: ['Should Be Ignored'],
      }),
    });
    assert.strictEqual(migRes2.status, 200);
    const migBody2 = await migRes2.json();
    assert.strictEqual(migBody2.data.migrated, false);
    assert.strictEqual(
      migBody2.data.snapshot.customCategories.includes('Should Be Ignored'),
      false
    );

    // Add & delete custom category via endpoints
    const addCatRes = await client.request('/api/warehouse/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Label Printers' }),
    });
    assert.strictEqual(addCatRes.status, 201);
    assert.ok((await addCatRes.json()).data.snapshot.customCategories.includes('Label Printers'));

    const delCatRes = await client.request('/api/warehouse/categories/Label%20Printers', {
      method: 'DELETE',
    });
    assert.strictEqual(delCatRes.status, 200);
    assert.strictEqual(
      (await delCatRes.json()).data.snapshot.customCategories.includes('Label Printers'),
      false
    );
  });

  // ---------------------------------------------------------------------------
  // BRANCH NETWORK API TESTS
  // ---------------------------------------------------------------------------

  test('5. GET /api/branch-network returns initial fleet and columns', async () => {
    const res = await client.request('/api/branch-network');
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.status, 'ok');
    assert.strictEqual(body.data.revision, 0);
    assert.ok(Array.isArray(body.data.branches) && body.data.branches.length > 0);
    assert.ok(Array.isArray(body.data.columns) && body.data.columns.length > 0);
  });

  test('6. Branch Network CRUD, URL sanitization, prototype filtering, bulk import, and ping-all', async () => {
    // Create branch with unsafe javascript: URL and __proto__ custom field
    const createRes = await client.request('/api/branch-network/branches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_code: 'jed-99',
        name: 'Jeddah Test Branch',
        city: 'Jeddah',
        google_maps_url: 'javascript:alert(1)',
        router_model: 'RUTX50',
        operator: 'STC',
        vendor: 'STC',
        status: 'active',
        custom_fields: {
          safe_note: 'Fiber ready',
          __proto__: 'malicious',
          constructor: 'bad',
        },
      }),
    });
    assert.strictEqual(createRes.status, 201);
    const created = (await createRes.json()).data.branch;
    assert.strictEqual(created.branch_code, 'JED-99');
    assert.strictEqual(created.google_maps_url, '', 'javascript: URL must be stripped');
    assert.strictEqual(created.custom_fields.safe_note, 'Fiber ready');
    assert.strictEqual(Object.prototype.hasOwnProperty.call(created.custom_fields, 'constructor'), false);

    // Patch valid HTTPS maps URL & status
    const patchRes = await client.request(`/api/branch-network/branches/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        google_maps_url: 'https://maps.google.com/?q=21.4858,39.1925',
        status: 'maintenance',
      }),
    });
    assert.strictEqual(patchRes.status, 200);
    const patched = (await patchRes.json()).data.branch;
    assert.strictEqual(patched.google_maps_url, 'https://maps.google.com/?q=21.4858,39.1925');
    assert.strictEqual(patched.status, 'maintenance');

    // Bulk import (merge mode skips existing branch_code)
    const importRes = await client.request('/api/branch-network/branches/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        replace: false,
        branches: [
          { branch_code: 'JED-99', name: 'Duplicate Code Ignored', city: 'Jeddah' },
          { branch_code: 'RUH-88', name: 'Riyadh Import Branch', city: 'Riyadh' },
        ],
      }),
    });
    assert.strictEqual(importRes.status, 200);
    const importBody = await importRes.json();
    assert.strictEqual(importBody.data.count, 1);
    assert.ok(importBody.data.snapshot.branches.some((b: any) => b.branch_code === 'RUH-88'));

    // Ping all active branches
    const pingRes = await client.request('/api/branch-network/ping-all', {
      method: 'POST',
    });
    assert.strictEqual(pingRes.status, 200);
    const pingBody = await pingRes.json();
    assert.ok(pingBody.data.updated > 0);
  });

  test('7. Branch Network dynamic custom columns: add, toggle visibility, and delete', async () => {
    // Reject forbidden column ID
    const badCol = await client.request('/api/branch-network/columns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: '__proto__', label: 'Evil' }),
    });
    assert.strictEqual(badCol.status, 400);

    // Add valid custom column
    const addColRes = await client.request('/api/branch-network/columns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'col_circuit_id',
        label: 'Circuit ID',
        type: 'text',
        defaultValue: 'PENDING-CIRCUIT',
      }),
    });
    assert.strictEqual(addColRes.status, 201);
    const addColBody = await addColRes.json();
    assert.strictEqual(addColBody.data.column.id, 'col_circuit_id');
    assert.strictEqual(
      addColBody.data.snapshot.branches[0].custom_fields.col_circuit_id,
      'PENDING-CIRCUIT'
    );

    // Toggle visibility
    const toggleRes = await client.request('/api/branch-network/columns/col_circuit_id/toggle', {
      method: 'PATCH',
    });
    assert.strictEqual(toggleRes.status, 200);
    assert.strictEqual((await toggleRes.json()).data.column.visible, false);

    // Delete custom column also cleans branch custom_fields
    const delRes = await client.request('/api/branch-network/columns/col_circuit_id', {
      method: 'DELETE',
    });
    assert.strictEqual(delRes.status, 200);
    const delBody = await delRes.json();
    assert.strictEqual(delBody.data.deleted, true);
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(
        delBody.data.snapshot.branches[0].custom_fields,
        'col_circuit_id'
      ),
      false
    );
  });

  // ---------------------------------------------------------------------------
  // AUTH & DISK PERSISTENCE TESTS
  // ---------------------------------------------------------------------------

  test('8. Enforces ADMIN_AUTH_TOKEN on both /api/warehouse and /api/branch-network', async () => {
    const authedClient = await createTestClient(
      { nodeEnv: 'test', adminAuthToken: 'secret-sync-token' },
      {
        agentRepository: new MemoryAgentRepository(),
        warehouseStore: new WarehouseStore({ persistToDisk: false }),
        branchNetworkStore: new BranchNetworkStore({ persistToDisk: false }),
      }
    );

    try {
      assert.strictEqual((await authedClient.request('/api/warehouse')).status, 401);
      assert.strictEqual((await authedClient.request('/api/branch-network')).status, 401);

      assert.strictEqual(
        (
          await authedClient.request('/api/warehouse', {
            headers: { Authorization: 'Bearer wrong-token' },
          })
        ).status,
        403
      );

      assert.strictEqual(
        (
          await authedClient.request('/api/warehouse', {
            headers: { Authorization: 'Bearer secret-sync-token' },
          })
        ).status,
        200
      );

      assert.strictEqual(
        (
          await authedClient.request('/api/branch-network', {
            headers: { Authorization: 'Bearer secret-sync-token' },
          })
        ).status,
        200
      );
    } finally {
      await authedClient.close();
    }
  });

  test('9. Atomic disk persistence survives store re-instantiation across restarts', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cpm-sync-test-'));
    const whFile = path.join(tmpDir, 'warehouse.json');
    const bnFile = path.join(tmpDir, 'branch-network.json');

    try {
      const storeA = new WarehouseStore({ persistToDisk: true, dataFilePath: whFile });
      const added = await storeA.addEquipment({
        name: 'Persisted Switch 24P',
        brand: 'Cisco',
        category: 'switch',
        model: 'CBS350',
        serial_number: 'SN-PERSIST-01',
        condition: 'working',
        location_bin: 'Rack 1',
      });

      const netA = new BranchNetworkStore({ persistToDisk: true, dataFilePath: bnFile });
      await netA.saveBranch({
        id: 'branch-persist-1',
        branch_code: 'DMM-77',
        name: 'Dammam Persisted Branch',
        city: 'Dammam',
        district: 'Corniche',
        address: 'King Abdullah St',
        google_maps_url: 'https://maps.google.com/?q=26.4207,50.0888',
        sim_number: '0500000077',
        sim_serial: '899660000077',
        service_number: 'SRV-77',
        router_model: 'RUTX50',
        operator: 'Mobily',
        vendor: 'Mobily',
        status: 'active',
        custom_fields: {},
      });

      // Re-instantiate fresh stores reading the same disk files
      const storeB = new WarehouseStore({ persistToDisk: true, dataFilePath: whFile });
      const snapB = await storeB.getSnapshot();
      assert.strictEqual(snapB.revision, 1);
      assert.ok(snapB.items.some((i) => i.id === added.item.id && i.name === 'Persisted Switch 24P'));

      const netB = new BranchNetworkStore({ persistToDisk: true, dataFilePath: bnFile });
      const netSnapB = await netB.getSnapshot();
      assert.strictEqual(netSnapB.revision, 1);
      assert.ok(netSnapB.branches.some((b) => b.branch_code === 'DMM-77'));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  // ---------------------------------------------------------------------------
  // WAREHOUSE AUDIT FIXES [6] - [12]
  // ---------------------------------------------------------------------------

  test('10. [6] Monotonic item_code and voucher_number sequences never reuse deleted codes across restarts', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cpm-seq-test-'));
    const whFile = path.join(tmpDir, 'warehouse-seq.json');

    try {
      const storeA = new WarehouseStore({ persistToDisk: true, dataFilePath: whFile });
      const firstAdded = await storeA.addEquipment({
        name: 'Sequence Printer 1',
        brand: 'Epson',
        category: 'printer',
        model: 'TM-T88',
        serial_number: 'SN-SEQ-1',
        condition: 'working',
        location_bin: 'Rack A1',
      });
      const firstCodeNum = parseInt(firstAdded.item.item_code.split('-').pop()!, 10);

      // Delete firstAdded item
      await storeA.deleteEquipment(firstAdded.item.id);

      // Create dispatch then delete it
      const item2 = await storeA.addEquipment({
        name: 'Sequence Printer 2',
        brand: 'Epson',
        category: 'printer',
        model: 'TM-T88',
        serial_number: 'SN-SEQ-2',
        condition: 'working',
        location_bin: 'Rack A2',
      });
      const secondCodeNum = parseInt(item2.item.item_code.split('-').pop()!, 10);
      assert.strictEqual(secondCodeNum, firstCodeNum + 1);

      const dsp1 = await storeA.createDispatch({
        destination_branch_id: 'br-seq-1',
        destination_branch_name: 'Seq Branch 1',
        destination_branch_city: 'Riyadh',
        equipment_id: item2.item.id,
        equipment_code: item2.item.item_code,
        equipment_name: item2.item.name,
        equipment_category: item2.item.category,
        equipment_brand: item2.item.brand,
        equipment_serial: item2.item.serial_number,
        requested_by: 'Tester',
        dispatched_by: 'Admin',
        dispatched_at: '2026-12-10 10:00 AM',
        received_by: null,
        received_at: null,
        courier_or_driver: 'Van 1',
        urgency: 'routine',
        status: 'in_transit',
        reason_or_ticket: 'Test seq',
      });
      const firstDspNum = parseInt(dsp1.voucher.voucher_number.split('-').pop()!, 10);

      // Delete the dispatch voucher
      await storeA.deleteDispatch(dsp1.voucher.id);

      // Re-instantiate store from disk and ensure deleted sequences are NEVER reused
      const storeB = new WarehouseStore({ persistToDisk: true, dataFilePath: whFile });
      const item3 = await storeB.addEquipment({
        name: 'Sequence Printer 3',
        brand: 'Epson',
        category: 'printer',
        model: 'TM-T88',
        serial_number: 'SN-SEQ-3',
        condition: 'working',
        location_bin: 'Rack A3',
      });
      const thirdCodeNum = parseInt(item3.item.item_code.split('-').pop()!, 10);
      assert.strictEqual(thirdCodeNum, secondCodeNum + 1);

      const dsp2 = await storeB.createDispatch({
        destination_branch_id: 'br-seq-2',
        destination_branch_name: 'Seq Branch 2',
        destination_branch_city: 'Jeddah',
        equipment_id: item3.item.id,
        equipment_code: item3.item.item_code,
        equipment_name: item3.item.name,
        equipment_category: item3.item.category,
        equipment_brand: item3.item.brand,
        equipment_serial: item3.item.serial_number,
        requested_by: 'Tester 2',
        dispatched_by: 'Admin',
        dispatched_at: '2026-12-10 10:05 AM',
        received_by: null,
        received_at: null,
        courier_or_driver: 'Van 2',
        urgency: 'routine',
        status: 'in_transit',
        reason_or_ticket: 'Test seq 2',
      });
      const secondDspNum = parseInt(dsp2.voucher.voucher_number.split('-').pop()!, 10);
      assert.strictEqual(secondDspNum, firstDspNum + 1);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('11. [8][9][10] In-transit delete protection, empty receiver rejection, custom timestamp, and Return to Warehouse check-in', async () => {
    const addRes = await client.request('/api/warehouse/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bixolon Backup Receipt Printer',
        brand: 'Bixolon',
        category: 'printer',
        serial_number: 'SN-RET-100',
        location_bin: 'Shelf B-1',
      }),
    });
    const itemId = (await addRes.json()).data.item.id;

    // Return while already in_warehouse must fail with 409
    const earlyReturn = await client.request(`/api/warehouse/items/${itemId}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ condition: 'working', location_bin: 'Shelf B-1' }),
    });
    assert.strictEqual(earlyReturn.status, 409);

    // Dispatch to branch
    const dspRes = await client.request('/api/warehouse/dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equipment_id: itemId,
        destination_branch_id: 'br-dmm',
        destination_branch_name: 'Dammam Branch 03',
        destination_branch_city: 'Dammam',
        requested_by: 'Saeed Store Mgr',
        dispatched_by: 'Khalid IT',
      }),
    });
    assert.strictEqual(dspRes.status, 201);
    const voucherId = (await dspRes.json()).data.voucher.id;

    // [9] Deleting an in_transit equipment item must be blocked with 409 ITEM_IN_TRANSIT
    const blockedDelete = await client.request(`/api/warehouse/items/${itemId}`, {
      method: 'DELETE',
    });
    assert.strictEqual(blockedDelete.status, 409);
    const blockedBody = await blockedDelete.json();
    assert.strictEqual(blockedBody.error.code, 'ITEM_IN_TRANSIT');

    // [9] Editing item while in_transit updates stock & syncs active in_transit voucher
    const editRes = await client.request(`/api/warehouse/items/${itemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serial_number: 'SN-RET-FIXED-100', location_bin: 'Shelf B-9' }),
    });
    assert.strictEqual(editRes.status, 200);
    const editBody = await editRes.json();
    assert.strictEqual(editBody.data.item.serial_number, 'SN-RET-FIXED-100');
    const syncedVoucher = editBody.data.snapshot.dispatches.find((d: any) => d.id === voucherId);
    assert.strictEqual(syncedVoucher.equipment_serial, 'SN-RET-FIXED-100');

    // [8] Reject empty received_by when provided
    const badDeliver = await client.request(`/api/warehouse/dispatches/${voucherId}/deliver`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ received_by: '   ' }),
    });
    assert.strictEqual(badDeliver.status, 400);

    // [8] Deliver with actual receiver & custom delivery date/time
    const goodDeliver = await client.request(`/api/warehouse/dispatches/${voucherId}/deliver`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        received_by: 'Mohammed Al-Qahtani',
        received_at: '2026-12-10 02:15 PM',
      }),
    });
    assert.strictEqual(goodDeliver.status, 200);
    const deliverBody = await goodDeliver.json();
    assert.strictEqual(deliverBody.data.voucher.received_by, 'Mohammed Al-Qahtani');
    assert.strictEqual(deliverBody.data.voucher.received_at, '2026-12-10 02:15 PM');

    // [10] Return delivered equipment from branch back into Central Warehouse
    const returnRes = await client.request(`/api/warehouse/items/${itemId}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        condition: 'faulty',
        location_bin: 'Rack D - Repair Bay 2',
        returned_by: 'Driver Hassan',
        notes: 'Print head faded at counter 1',
      }),
    });
    assert.strictEqual(returnRes.status, 200);
    const returnBody = await returnRes.json();
    assert.strictEqual(returnBody.data.item.status, 'in_warehouse');
    assert.strictEqual(returnBody.data.item.condition, 'faulty');
    assert.strictEqual(returnBody.data.item.location_bin, 'Rack D - Repair Bay 2');
    assert.strictEqual(returnBody.data.item.current_branch_id, null);
    assert.strictEqual(returnBody.data.item.current_branch_name, null);
    assert.ok(returnBody.data.item.notes.includes('Driver Hassan'));
    assert.strictEqual(returnBody.data.voucher.status, 'returned');
    assert.strictEqual(returnBody.data.voucher.returned_by, 'Driver Hassan');
  });

  test('12. [11] Renaming a custom category updates customCategories, items, and dispatches atomically', async () => {
    await client.request('/api/warehouse/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Thermal Labels' }),
    });

    const itemRes = await client.request('/api/warehouse/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Zebra Handheld',
        brand: 'Zebra',
        category: 'Thermal Labels',
        serial_number: 'ZEB-CAT-01',
      }),
    });
    const itemId = (await itemRes.json()).data.item.id;

    const renameRes = await client.request('/api/warehouse/categories/Thermal%20Labels', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Barcode Scanners Pro' }),
    });
    assert.strictEqual(renameRes.status, 200);
    const renameBody = await renameRes.json();
    assert.strictEqual(renameBody.data.renamed, true);
    assert.ok(renameBody.data.snapshot.customCategories.includes('Barcode Scanners Pro'));
    assert.strictEqual(renameBody.data.snapshot.customCategories.includes('Thermal Labels'), false);

    const updatedItem = renameBody.data.snapshot.items.find((i: any) => i.id === itemId);
    assert.strictEqual(updatedItem.category, 'Barcode Scanners Pro');

    // Duplicate rename must conflict with 409
    const dupRename = await client.request('/api/warehouse/categories/Barcode%20Scanners%20Pro', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'CCTV & Security' }),
    });
    assert.strictEqual(dupRename.status, 409);
  });

  test('13. [12] Printable Gate Pass HTML escapes untrusted payloads while preserving Arabic text', () => {
    const html = generatePrintableHtml({
      id: 'dsp-xss-1',
      voucher_number: 'DSP-2026-999<script>alert(1)</script>',
      destination_branch_id: 'br-1',
      destination_branch_name: 'فرع الرياض <img src=x onerror=alert(2)>',
      destination_branch_city: 'الرياض',
      equipment_id: 'wh-1',
      equipment_code: 'WH-PRN-999',
      equipment_name: 'طابعة حرارية "Bixolon" & <svg onload=alert(3)>',
      equipment_category: 'printer',
      equipment_brand: 'Bixolon',
      equipment_serial: 'SN-123<script>',
      requested_by: 'فهد <b onmouseover=alert(4)>',
      dispatched_by: 'خالد',
      dispatched_at: '2026-12-10 09:00 AM',
      received_by: 'أحمد العتيبي "المدير"',
      received_at: '2026-12-10 01:00 PM',
      courier_or_driver: 'السائق <iframe src=x>',
      urgency: 'urgent',
      status: 'delivered',
      reason_or_ticket: 'استبدال فوري <script>evil()</script>',
    });

    assert.strictEqual(html.includes('<script>alert(1)</script>'), false);
    assert.strictEqual(html.includes('<img src=x onerror=alert(2)>'), false);
    assert.strictEqual(html.includes('<svg onload=alert(3)>'), false);
    assert.strictEqual(html.includes('<iframe src=x>'), false);
    assert.strictEqual(html.includes('<script>evil()</script>'), false);
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('فرع الرياض'));
    assert.ok(html.includes('أحمد العتيبي &quot;المدير&quot;'));
  });
});
