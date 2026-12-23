/**
 * Central Control Plane API — Deep Hardening, Live Telemetry & Audit Trail Tests
 *
 * Verifies:
 * 1. Live speedtest telemetry ingestion (`ping_ms` and `latency_ms`), disk persistence,
 *    and automatic synchronization into BranchNetworkStore.
 * 2. Zero fake random ping values in BranchNetworkStore.batchPingAll & single-branch ping,
 *    plus automatic `run_speedtest` agent command queuing for online branches.
 * 3. Safe category URI decoding (`400 VALIDATION_ERROR` instead of 500 URIError on `%ZZ`),
 *    authoritative dispatch item existence (`404 ITEM_NOT_FOUND`), and printer status
 *    `event_timestamp` validation (`400 INVALID_TIMESTAMP`).
 * 4. Operator-attributed audit logging (`X-Operator-Name`, `X-Operator-Role`), filtering,
 *    and ADMIN_AUTH_TOKEN protection on `/api/admin/audit-logs`.
 * 5. Defensive shallow-clone isolation on MemoryAgentRepository reads.
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createTestClient, TestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { WarehouseStore } from '../../server/repositories/warehouseStore.js';
import { BranchNetworkStore } from '../../server/repositories/branchNetworkStore.js';
import { SpeedtestStore } from '../../server/repositories/speedtestStore.js';
import { AuditLogStore } from '../../server/repositories/auditLogStore.js';
import { AgentCommandStore } from '../../server/repositories/commandQueueStore.js';

describe('Deep Hardening, Live Telemetry & Audit Trail', () => {
  let client: TestClient;
  let repo: MemoryAgentRepository;
  let warehouseStore: WarehouseStore;
  let branchNetworkStore: BranchNetworkStore;
  let speedtestStore: SpeedtestStore;
  let auditLogStore: AuditLogStore;
  let commandQueueStore: AgentCommandStore;

  beforeEach(async () => {
    repo = new MemoryAgentRepository();
    warehouseStore = new WarehouseStore({ persistToDisk: false });
    branchNetworkStore = new BranchNetworkStore({ persistToDisk: false });
    speedtestStore = new SpeedtestStore({ persistToDisk: false });
    auditLogStore = new AuditLogStore({ persistToDisk: false });
    commandQueueStore = new AgentCommandStore({ persistToDisk: false });

    client = await createTestClient(
      { nodeEnv: 'test', maxRequestBodySize: '1mb' },
      {
        agentRepository: repo,
        warehouseStore,
        branchNetworkStore,
        speedtestStore,
        auditLogStore,
        commandQueueStore,
      }
    );
  });

  afterEach(async () => {
    await client.close();
  });

  test('1. POST /api/speedtest/telemetry accepts ping_ms & latency_ms, persists to SpeedtestStore, and syncs BranchNetworkStore', async () => {
    await branchNetworkStore.ensureInitialized();
    const seededSnap = await branchNetworkStore.getSnapshot();
    const targetBranch = seededSnap.branches[0];
    assert.ok(targetBranch, 'Expected at least one seeded branch');

    const res = await client.request('/api/speedtest/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_code: targetBranch.branch_code,
        ping_ms: 23.4,
        download_mbps: 148.7,
        upload_mbps: 42.1,
        packet_loss: 0,
        isp: 'STC Fiber',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.recorded, true);
    assert.equal(body.telemetry.latency_ms, 23.4);
    assert.equal(body.telemetry.download_mbps, 148.7);

    // Query persisted telemetry via GET
    const getRes = await client.request(
      `/api/speedtest/telemetry?branch_code=${encodeURIComponent(targetBranch.branch_code)}`
    );
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.count, 1);
    assert.equal(getBody.branches[0].latency_ms, 23.4);
    assert.equal(getBody.branches[0].isp, 'STC Fiber');

    // Verify BranchNetworkStore was updated with live telemetry
    const updatedSnap = await branchNetworkStore.getSnapshot();
    const updatedBranch = updatedSnap.branches.find((b) => b.id === targetBranch.id);
    assert.ok(updatedBranch);
    assert.equal(updatedBranch.ping_ms, 23.4);
    assert.equal(updatedBranch.download_mbps, 148.7);
    assert.equal(updatedBranch.packet_loss, 0);
  });

  test('2. SpeedtestStore atomic disk persistence survives re-instantiation across restarts', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cpm-speedtest-'));
    const filePath = path.join(tmpDir, 'speedtest.json');
    try {
      const storeA = new SpeedtestStore({ persistToDisk: true, dataFilePath: filePath });
      await storeA.recordTelemetry({
        branch_code: 'RYD-09',
        latency_ms: 19.8,
        download_mbps: 95.5,
        upload_mbps: 31.2,
        packet_loss: 0,
        isp: 'Mobily Business',
        received_at: new Date().toISOString(),
      });

      const storeB = new SpeedtestStore({ persistToDisk: true, dataFilePath: filePath });
      const loaded = await storeB.getLatestForBranch('ryd-09');
      assert.ok(loaded);
      assert.equal(loaded.branch_code, 'RYD-09');
      assert.equal(loaded.latency_ms, 19.8);
      assert.equal(loaded.download_mbps, 95.5);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('3. Branch ping endpoints never invent random ping values and queue run_speedtest for online branch agents', async () => {
    await branchNetworkStore.ensureInitialized();
    const seededSnap = await branchNetworkStore.getSnapshot();
    const targetBranch = seededSnap.branches[0];
    const baselinePing = targetBranch.ping_ms;

    // Seed an online customer/branch/agent matching targetBranch.branch_code
    const customer = repo.seedCustomer({ code: 'ALMUJ', name: 'Al Mujtama' });
    const branch = repo.seedBranch({
      customer_id: customer.id,
      branch_code: targetBranch.branch_code,
      name: targetBranch.name,
      city: targetBranch.city,
    });
    repo.seedAgent({
      branch_id: branch.id,
      agent_uuid: 'agent-ping-01',
      status: 'online',
      agent_hostname: 'POS-TERM-01',
    });

    // ping-all without live telemetry preserves baseline ping_ms and queues run_speedtest
    const sweepRes = await client.request('/api/branch-network/ping-all', { method: 'POST' });
    assert.equal(sweepRes.status, 200);
    const sweepBody = await sweepRes.json();
    assert.equal(sweepBody.data.queued_agent_probes, 1);

    const afterSweepBranch = sweepBody.data.snapshot.branches.find(
      (b: any) => b.id === targetBranch.id
    );
    assert.equal(afterSweepBranch.ping_ms, baselinePing);

    // Confirm queued command exists for the online branch
    const recentCmds = await commandQueueStore.listRecentCommands({
      branch_code: targetBranch.branch_code,
    });
    assert.equal(recentCmds.length, 1);
    assert.equal(recentCmds[0].command_type, 'run_speedtest');

    // Single-branch ping with real measured probe values persists exact probe & syncs SpeedtestStore
    const singleRes = await client.request(
      `/api/branch-network/branches/${encodeURIComponent(targetBranch.id)}/ping`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ latency_ms: 17.6, packet_loss: 0 }),
      }
    );
    assert.equal(singleRes.status, 200);
    const singleBody = await singleRes.json();
    assert.equal(singleBody.data.branch.ping_ms, 17.6);
    assert.equal(singleBody.data.source, 'live_http_probe');
    const persistedTelemetry = await speedtestStore.getLatestForBranch(targetBranch.branch_code);
    assert.ok(persistedTelemetry);
    assert.equal(persistedTelemetry.latency_ms, 17.6);
  });

  test('4. Rejects malformed URI category names, nonexistent warehouse dispatch items, and invalid printer timestamps cleanly', async () => {
    // Malformed %ZZ in category rename & delete -> 400 (not 500)
    const badPatch = await client.request('/api/warehouse/categories/%ZZ', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newName: 'ValidName' }),
    });
    assert.equal(badPatch.status, 400);
    const badPatchBody = await badPatch.json();
    assert.equal(badPatchBody.error?.code, 'VALIDATION_ERROR');

    const badDelete = await client.request('/api/warehouse/categories/%E0%A4%A', {
      method: 'DELETE',
    });
    assert.equal(badDelete.status, 400);

    // Dispatch nonexistent equipment_id -> 404 ITEM_NOT_FOUND
    const missingItemDispatch = await client.request('/api/warehouse/dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equipment_id: 'does-not-exist-999',
        destination_branch_id: 'PHA-01',
        destination_branch_name: 'Main Branch',
        requested_by: 'Branch Manager',
        dispatched_by: 'Warehouse Lead',
      }),
    });
    assert.equal(missingItemDispatch.status, 404);
    const missingBody = await missingItemDispatch.json();
    assert.equal(missingBody.error?.code, 'ITEM_NOT_FOUND');

    // Invalid printer status event_timestamp -> 400 INVALID_TIMESTAMP
    const customer = repo.seedCustomer({ code: 'TS01', name: 'Timestamp Test' });
    const branch = repo.seedBranch({
      customer_id: customer.id,
      branch_code: 'TS-01',
      name: 'TS Branch',
      city: 'Jeddah',
    });
    const printer = repo.seedPrinter({
      branch_id: branch.id,
      printer_name: 'TS Printer',
      printer_type: 'thermal',
      device_identifier: 'USB_TS_01',
    });

    const badTsRes = await client.request(`/api/monitoring/printers/${printer.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'ready',
        event_timestamp: 'not-a-valid-date',
      }),
    });
    assert.equal(badTsRes.status, 400);
    const badTsBody = await badTsRes.json();
    assert.equal(badTsBody.error?.code, 'INVALID_TIMESTAMP');
  });

  test('5. Operator audit trail captures actions with operator headers and respects ADMIN_AUTH_TOKEN', async () => {
    const custRes = await client.request('/api/admin/customers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Operator-Name': 'Tariq Al-Harbi',
        'X-Operator-Role': 'admin',
      },
      body: JSON.stringify({ name: 'Audit Co', code: 'AUD01' }),
    });
    assert.equal(custRes.status, 201);

    const whRes = await client.request('/api/warehouse/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Operator-Name': 'Saeed Warehouse',
        'X-Operator-Role': 'warehouse',
      },
      body: JSON.stringify({
        name: 'Zebra GK420d',
        brand: 'Zebra',
        category: 'printer',
      }),
    });
    assert.equal(whRes.status, 201);

    const logsRes = await client.request('/api/admin/audit-logs?limit=10');
    assert.equal(logsRes.status, 200);
    const logsBody = await logsRes.json();
    assert.ok(Array.isArray(logsBody.data) && logsBody.data.length >= 2);
    const whEntry = logsBody.data.find((e: any) => e.action === 'WAREHOUSE_ADD_ITEM');
    assert.ok(whEntry);
    assert.equal(whEntry.actor, 'Saeed Warehouse');
    assert.equal(whEntry.actor_role, 'warehouse');

    // Filtered query
    const filteredRes = await client.request('/api/admin/audit-logs?target_type=customer');
    assert.equal(filteredRes.status, 200);
    const filteredBody = await filteredRes.json();
    assert.ok(filteredBody.data.every((e: any) => e.target_type === 'customer'));

    // Protected test server blocks unauthenticated audit-log reads
    const authClient = await createTestClient(
      {
        nodeEnv: 'test',
        adminAuthToken: 'super-secret-ops-token',
        maxRequestBodySize: '1mb',
      },
      { agentRepository: repo, auditLogStore }
    );
    try {
      const unauth = await authClient.request('/api/admin/audit-logs');
      assert.equal(unauth.status, 401);

      const authed = await authClient.request('/api/admin/audit-logs', {
        headers: { Authorization: 'Bearer super-secret-ops-token' },
      });
      assert.equal(authed.status, 200);
    } finally {
      await authClient.close();
    }
  });

  test('6. MemoryAgentRepository returns defensive clones so mutating returned objects does not corrupt store state', async () => {
    const cust = repo.seedCustomer({ code: 'CLONE1', name: 'Original Name' });
    const fetched = await repo.findCustomerById(cust.id);
    assert.ok(fetched);
    fetched.name = 'Mutated Outside';

    const refetched = await repo.findCustomerById(cust.id);
    assert.equal(refetched?.name, 'Original Name');

    const branch = repo.seedBranch({
      customer_id: cust.id,
      branch_code: 'CL-01',
      name: 'Original Branch',
      city: 'Riyadh',
    });
    const fetchedBranch = await repo.findBranchById(branch.id);
    assert.ok(fetchedBranch);
    fetchedBranch.name = 'Tampered Branch';
    const refetchedBranch = await repo.findBranchById(branch.id);
    assert.equal(refetchedBranch?.name, 'Original Branch');
  });
});
