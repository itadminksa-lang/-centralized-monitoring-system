/**
 * Central Control Plane API — Database Failover & Disk Persistence Integration Tests
 *
 * Verifies Audit Item [2]:
 * - Fallback MemoryAgentRepository persists customers, branches, agents, printers,
 *   and statuses atomically to disk across server restarts.
 * - ResilientAgentRepository never locks permanently offline; uses exponential
 *   backoff cooldown + automatic probe recovery.
 * - Bounded probe timeouts prevent hanging requests on dead/slow databases.
 * - Offline writes queue to disk and replay cleanly (with ID remapping) when primary recovers.
 * - Domain/conflict errors do not trip the offline circuit breaker.
 * - /api/monitoring/db-status and admin-protected /api/monitoring/db-retry work safely.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createTestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { ResilientAgentRepository } from '../../server/repositories/resilientAgentRepository.js';
import { IAgentRepository } from '../../server/repositories/types.js';

function createControllablePrimary(backing: MemoryAgentRepository) {
  let networkDown = false;
  let hangForever = false;
  let callCount = 0;

  const guard = async <T>(fn: () => Promise<T>): Promise<T> => {
    callCount += 1;
    if (hangForever) {
      return new Promise<T>((_resolve, reject) => {
        const t = setTimeout(() => reject(new Error('ETIMEDOUT mock slow database')), 2000);
        if (typeof (t as any).unref === 'function') (t as any).unref();
      });
    }
    if (networkDown) {
      throw new Error('fetch failed: ENOTFOUND mock.supabase.co');
    }
    return fn();
  };

  const primary: IAgentRepository = {
    findCustomerByCode: (code) => guard(() => backing.findCustomerByCode(code)),
    findCustomerById: (id) => guard(() => backing.findCustomerById(id)),
    findBranchByCustomerAndCode: (cid, code) => guard(() => backing.findBranchByCustomerAndCode(cid, code)),
    findBranchById: (id) => guard(() => backing.findBranchById(id)),
    findAgentByUuid: (uuid) => guard(() => backing.findAgentByUuid(uuid)),
    registerAgent: (p) => guard(() => backing.registerAgent(p)),
    listAgents: (f) => guard(() => backing.listAgents(f)),
    updateHeartbeat: (u, ts, h, v) => guard(() => backing.updateHeartbeat(u, ts, h, v)),
    findPrinterByIdentifier: (bid, dev) => guard(() => backing.findPrinterByIdentifier(bid, dev)),
    findPrinterByName: (bid, name) => guard(() => backing.findPrinterByName(bid, name)),
    findPrinterById: (pid) => guard(() => backing.findPrinterById(pid)),
    upsertPrinter: (p) => guard(() => backing.upsertPrinter(p)),
    getPrinterStatus: (pid) => guard(() => backing.getPrinterStatus(pid)),
    upsertPrinterStatus: (pid, st, ts) => guard(() => backing.upsertPrinterStatus(pid, st, ts)),
    listBranches: (cid) => guard(() => backing.listBranches(cid)),
    listPrinters: (f) => guard(() => backing.listPrinters(f)),
    getMonitoringOverview: (cid) => guard(() => backing.getMonitoringOverview(cid)),
    listCustomers: (s) => guard(() => backing.listCustomers(s)),
    createCustomer: (p) => guard(() => backing.createCustomer(p)),
    updateCustomer: (id, p) => guard(() => backing.updateCustomer(id, p)),
    createBranch: (p) => guard(() => backing.createBranch(p)),
    updateBranch: (id, p) => guard(() => backing.updateBranch(id, p)),
    deleteBranch: (id) => guard(() => backing.deleteBranch(id)),
    deleteAllPrinters: (bid) => guard(() => backing.deleteAllPrinters(bid)),
  };

  return {
    primary,
    setNetworkDown: (v: boolean) => {
      networkDown = v;
    },
    setHangForever: (v: boolean) => {
      hangForever = v;
    },
    getCallCount: () => callCount,
  };
}

describe('ResilientAgentRepository & Persistent Fallback Recovery', () => {
  test('1. MemoryAgentRepository persists customers, branches, agents, printers, and statuses across restarts', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cpm-agent-persist-'));
    const storeFile = path.join(tmpDir, 'agent-store.json');

    try {
      const repoA = new MemoryAgentRepository({
        seedDefaults: false,
        persistToDisk: true,
        dataFilePath: storeFile,
      });

      const customer = await repoA.createCustomer({ name: 'Al-Noor Retail', code: 'ALNOOR' });
      const branch = await repoA.createBranch({
        customer_id: customer.id,
        branch_code: 'MAK-10',
        name: 'Makkah Haram Branch',
        city: 'Makkah',
      });
      const agent = await repoA.registerAgent({
        agent_uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        hostname: 'MAK-POS-01',
        agent_version: '2.5.0',
        customer_code: 'ALNOOR',
        branch_code: 'MAK-10',
        registration_timestamp: new Date().toISOString(),
      });
      const printer = await repoA.upsertPrinter({
        branch_id: branch.id,
        monitoring_agent_id: agent.agent_id,
        printer_name: 'Bixolon Counter 1',
        printer_type: 'thermal_pos',
        device_identifier: 'USB_MAK_01',
      });
      await repoA.upsertPrinterStatus(printer.id, 'PAPER_JAM', new Date().toISOString());

      // Simulate full server restart by creating a new instance pointing to same file
      const repoB = new MemoryAgentRepository({
        seedDefaults: false,
        persistToDisk: true,
        dataFilePath: storeFile,
      });

      const overview = await repoB.getMonitoringOverview(customer.id);
      assert.strictEqual(overview.customer?.code, 'ALNOOR');
      assert.strictEqual(overview.branches.length, 1);
      assert.strictEqual(overview.branches[0].branch_code, 'MAK-10');
      assert.strictEqual(overview.branches[0].agent_status, 'online');
      assert.strictEqual(overview.printers.length, 1);
      assert.strictEqual(overview.printers[0].printer_name, 'Bixolon Counter 1');
      assert.strictEqual(overview.printers[0].status, 'PAPER_JAM');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('2. Fails over on network outage, auto-retries after cooldown, and replays queued mutations when Supabase recovers', async () => {
    const primaryBacking = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const fallbackRepo = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const controller = createControllablePrimary(primaryBacking);

    const resilient = new ResilientAgentRepository(controller.primary, fallbackRepo, {
      initialRetryDelayMs: 60,
      maxRetryDelayMs: 240,
      probeTimeoutMs: 100,
      operationTimeoutMs: 200,
      persistQueueToDisk: false,
    });

    // Seed initial customer while primary is online
    await resilient.createCustomer({ name: 'Qasim', code: '343' });
    let status = await resilient.getFailoverStatus();
    assert.strictEqual(status.mode, 'primary');
    assert.strictEqual(status.circuit_state, 'online');

    // Simulate Supabase outage
    controller.setNetworkDown(true);

    // Offline write: creates branch on fallback and queues mutation
    const offlineCust = await resilient.createCustomer({ name: 'Offline Tenant', code: 'OFF1' });
    const offlineBranch = await resilient.createBranch({
      customer_id: offlineCust.id,
      branch_code: 'RUH-99',
      name: 'Offline Created Branch',
      city: 'Riyadh',
    });
    assert.strictEqual(offlineBranch.branch_code, 'RUH-99');

    status = await resilient.getFailoverStatus();
    assert.strictEqual(status.mode, 'fallback');
    assert.strictEqual(status.circuit_state, 'offline');
    assert.strictEqual(status.pending_sync_count, 2);
    assert.ok(status.last_error && !status.last_error.includes('mock.supabase.co'));

    // Immediate calls during cooldown should NOT hammer failing primary
    const callsDuringOutage = controller.getCallCount();
    const listDuringCooldown = await resilient.listCustomers();
    assert.strictEqual(listDuringCooldown.some((c) => c.code === 'OFF1'), true);
    assert.strictEqual(controller.getCallCount(), callsDuringOutage);

    // Bring primary back online & wait past cooldown
    controller.setNetworkDown(false);
    await new Promise((r) => setTimeout(r, 80));

    // Next request automatically probes primary, recovers, and replays queued writes!
    const recoveredList = await resilient.listCustomers();
    assert.strictEqual(recoveredList.some((c) => c.code === 'OFF1'), true);

    status = await resilient.getFailoverStatus();
    assert.strictEqual(status.mode, 'primary');
    assert.strictEqual(status.circuit_state, 'online');
    assert.strictEqual(status.pending_sync_count, 0);
    assert.ok(status.last_recovered_at);

    // Verify primary itself actually received both customer & branch with remapped ID
    const remoteCust = await primaryBacking.findCustomerByCode('OFF1');
    assert.ok(remoteCust);
    const remoteBranches = await primaryBacking.listBranches(remoteCust.id);
    assert.strictEqual(remoteBranches.length, 1);
    assert.strictEqual(remoteBranches[0].branch_code, 'RUH-99');
  });

  test('3. Hanging primary triggers fast bounded timeout failover without stalling caller', async () => {
    const primaryBacking = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const fallbackRepo = new MemoryAgentRepository({ seedDefaults: true, persistToDisk: false });
    const controller = createControllablePrimary(primaryBacking);
    controller.setHangForever(true);

    const resilient = new ResilientAgentRepository(controller.primary, fallbackRepo, {
      initialRetryDelayMs: 500,
      probeTimeoutMs: 40,
      operationTimeoutMs: 50,
      persistQueueToDisk: false,
    });

    const start = Date.now();
    const customers = await resilient.listCustomers();
    const elapsed = Date.now() - start;

    assert.ok(elapsed < 400, `Expected fast timeout failover, took ${elapsed}ms`);
    assert.ok(customers.length > 0);

    const status = await resilient.getFailoverStatus();
    assert.strictEqual(status.circuit_state, 'offline');
    assert.ok(status.last_error?.includes('timed out'));
  });

  test('4. Non-network domain errors (e.g. duplicate code) do not trip offline circuit breaker', async () => {
    const primaryBacking = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const fallbackRepo = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const controller = createControllablePrimary(primaryBacking);

    const resilient = new ResilientAgentRepository(controller.primary, fallbackRepo, {
      persistQueueToDisk: false,
    });

    await resilient.createCustomer({ name: 'Alpha', code: 'ALPHA' });

    await assert.rejects(
      () => resilient.createCustomer({ name: 'Alpha 2', code: 'ALPHA' }),
      /already exists/
    );

    const status = await resilient.getFailoverStatus();
    assert.strictEqual(status.circuit_state, 'online');
    assert.strictEqual(status.consecutive_failures, 0);
  });

  test('5. Pending sync queue persists to disk across server restart and replays upon recovery', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cpm-sync-queue-'));
    const agentFile = path.join(tmpDir, 'agent-store.json');
    const queueFile = path.join(tmpDir, 'sync-queue.json');

    try {
      const primaryBacking = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
      const controllerA = createControllablePrimary(primaryBacking);
      controllerA.setNetworkDown(true);

      const fallbackA = new MemoryAgentRepository({
        seedDefaults: false,
        persistToDisk: true,
        dataFilePath: agentFile,
      });
      const resilientA = new ResilientAgentRepository(controllerA.primary, fallbackA, {
        initialRetryDelayMs: 50,
        persistQueueToDisk: true,
        queueFilePath: queueFile,
      });

      await resilientA.createCustomer({ name: 'Queued Corp', code: 'QUEUE1' });
      const statusA = await resilientA.getFailoverStatus();
      assert.strictEqual(statusA.pending_sync_count, 1);

      // Simulate server restart: new fallback + resilient instances pointing to same files, primary now healthy
      const controllerB = createControllablePrimary(primaryBacking);
      controllerB.setNetworkDown(false);

      const fallbackB = new MemoryAgentRepository({
        seedDefaults: false,
        persistToDisk: true,
        dataFilePath: agentFile,
      });
      const resilientB = new ResilientAgentRepository(controllerB.primary, fallbackB, {
        initialRetryDelayMs: 50,
        persistQueueToDisk: true,
        queueFilePath: queueFile,
      });

      const retryRes = await resilientB.forceRetryPrimary();
      assert.strictEqual(retryRes.recovered, true);
      assert.strictEqual(retryRes.status.pending_sync_count, 0);

      const synced = await primaryBacking.findCustomerByCode('QUEUE1');
      assert.ok(synced);
      assert.strictEqual(synced.name, 'Queued Corp');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('6. GET /api/monitoring/db-status and admin-protected POST /api/monitoring/db-retry endpoints', async () => {
    const primaryBacking = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const fallbackRepo = new MemoryAgentRepository({ seedDefaults: true, persistToDisk: false });
    const controller = createControllablePrimary(primaryBacking);
    controller.setNetworkDown(true);

    const resilient = new ResilientAgentRepository(controller.primary, fallbackRepo, {
      initialRetryDelayMs: 60_000,
      persistQueueToDisk: false,
    });

    const client = await createTestClient(
      { nodeEnv: 'test', adminAuthToken: 'retry-secret-key' },
      { agentRepository: resilient }
    );

    try {
      // Trigger fallback via overview
      const ovRes = await client.request('/api/monitoring/overview');
      assert.strictEqual(ovRes.status, 200);

      // Status endpoint reports fallback without leaking secrets/URLs
      const statusRes = await client.request('/api/monitoring/db-status');
      assert.strictEqual(statusRes.status, 200);
      const statusBody = await statusRes.json();
      assert.strictEqual(statusBody.data.mode, 'fallback');
      assert.strictEqual(statusBody.data.circuit_state, 'offline');

      // Retry without auth fails 401
      const unauthRetry = await client.request('/api/monitoring/db-retry', { method: 'POST' });
      assert.strictEqual(unauthRetry.status, 401);

      // Bring primary online & force immediate retry via authenticated endpoint
      controller.setNetworkDown(false);
      const authRetry = await client.request('/api/monitoring/db-retry', {
        method: 'POST',
        headers: { Authorization: 'Bearer retry-secret-key' },
      });
      assert.strictEqual(authRetry.status, 200);
      const retryBody = await authRetry.json();
      assert.strictEqual(retryBody.data.recovered, true);
      assert.strictEqual(retryBody.data.status.mode, 'primary');
      assert.strictEqual(retryBody.data.status.circuit_state, 'online');
    } finally {
      await client.close();
    }
  });

  test('7. Cloudflare 526 / HTML upstream gateway errors fail over cleanly with sanitized diagnostics', async () => {
    const fallbackRepo = new MemoryAgentRepository({ seedDefaults: true, persistToDisk: false });
    const html526Error = new Error(
      '<!DOCTYPE html><html><head><title>supabase.co | 526: Invalid SSL certificate</title></head><body>Error code 526 hibernation-pool-ap-southeast-2.supabase.com</body></html>'
    );

    const backing = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const { primary: basePrimary } = createControllablePrimary(backing);
    const failingPrimary: IAgentRepository = {
      ...basePrimary,
      getMonitoringOverview: async () => {
        throw html526Error;
      },
    };

    const resilient = new ResilientAgentRepository(failingPrimary, fallbackRepo, {
      initialRetryDelayMs: 60_000,
      persistQueueToDisk: false,
    });

    const overview = await resilient.getMonitoringOverview();
    assert.ok(overview.branches.length > 0);

    const status = await resilient.getFailoverStatus();
    assert.strictEqual(status.mode, 'fallback');
    assert.strictEqual(status.circuit_state, 'offline');
    assert.strictEqual(status.last_error, 'Primary database upstream gateway/SSL error');
    assert.ok(!status.last_error?.includes('<html'));
    assert.ok(!status.last_error?.includes('supabase.com'));
  });
});
