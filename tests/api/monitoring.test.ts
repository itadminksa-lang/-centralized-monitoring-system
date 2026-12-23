/**
 * Phase 4 Part 2: Branch & Printer Monitoring Integration Test Suite
 * 
 * Verifies real database-backed monitoring endpoints:
 * - Empty database states
 * - Branch metrics calculation (total, connected, disconnected, problem)
 * - Printer list with real joined fields
 * - Client-side filters (branch, status, search)
 * - Single printer detail retrieval
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { createTestClient, TestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';

describe('Phase 4 Part 2: Branch & Printer Monitoring Endpoints', () => {
  let client: TestClient;
  let repo: MemoryAgentRepository;

  beforeEach(async () => {
    repo = new MemoryAgentRepository();
    client = await createTestClient({ nodeEnv: 'test' }, { agentRepository: repo });
  });

  afterEach(async () => {
    await client.close();
  });

  test('1. Empty database returns clean zero-state overview', async () => {
    const res = await client.request('/api/monitoring/overview');
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.ok(body.data);
    assert.strictEqual(body.data.customer, null);
    assert.deepStrictEqual(body.data.branches, []);
    assert.deepStrictEqual(body.data.printers, []);
    assert.strictEqual(body.data.summary.total_branches, 0);
    assert.strictEqual(body.data.summary.total_printers, 0);
    assert.strictEqual(body.data.summary.connected_printers, 0);
    assert.strictEqual(body.data.summary.disconnected_printers, 0);
    assert.strictEqual(body.data.summary.problem_printers, 0);
  });

  test('2. Populated database computes accurate branch metrics and printer states', async () => {
    // Recreate client with pre-seeded repository
    await client.close();
    repo = new MemoryAgentRepository();

    const customer = repo.seedCustomer({
      code: 'APEX',
      name: 'Apex Retail Enterprises',
    });

    const branch1 = repo.seedBranch({
      customer_id: customer.id,
      branch_code: 'BR-001',
      name: 'Riyadh Flagship Branch',
      city: 'Riyadh',
    });

    const branch2 = repo.seedBranch({
      customer_id: customer.id,
      branch_code: 'BR-002',
      name: 'Jeddah Corniche Branch',
      city: 'Jeddah',
    });

    // Register an agent for Branch 1
    const agent1 = await repo.registerAgent({
      agent_uuid: '11111111-1111-4111-8111-111111111111',
      hostname: 'KSA-RYD-POS01',
      agent_version: 'v1.0.0',
      customer_code: 'APEX',
      branch_code: 'BR-001',
      registration_timestamp: new Date().toISOString(),
    });

    // Seed printers for Branch 1
    const p1 = repo.seedPrinter({
      branch_id: branch1.id,
      monitoring_agent_id: agent1.agent_id,
      printer_name: 'POS Receipt Terminal 1',
      printer_type: 'thermal',
      manufacturer: 'BIXOLON',
      model: 'SRP-350III',
      device_identifier: 'USB\\VID_1504&PID_0006\\POS01',
    });
    repo.seedPrinterStatus({ printer_id: p1.id, status: 'connected' });

    const p2 = repo.seedPrinter({
      branch_id: branch1.id,
      monitoring_agent_id: agent1.agent_id,
      printer_name: 'Kitchen Order Printer',
      printer_type: 'impact',
      manufacturer: 'BIXOLON',
      model: 'SRP-275III',
      device_identifier: 'USB\\VID_1504&PID_0012\\KTC01',
    });
    repo.seedPrinterStatus({ printer_id: p2.id, status: 'PAPER_JAM' });

    // Seed printer for Branch 2 (no agent yet -> disconnected)
    const p3 = repo.seedPrinter({
      branch_id: branch2.id,
      printer_name: 'Dispatch Barcode Printer',
      printer_type: 'thermal',
      manufacturer: 'ZEBRA',
      model: 'ZD421',
      device_identifier: 'USB\\VID_0A5F&PID_0164\\WHS01',
    });
    repo.seedPrinterStatus({ printer_id: p3.id, status: 'disconnected' });

    client = await createTestClient({ nodeEnv: 'test' });
    // Point app to seeded repo
    const { createApp } = await import('../../server/app.js');
    const { loadServerConfig } = await import('../../server/config/index.js');
    const config = loadServerConfig({ nodeEnv: 'test' });
    const app = createApp(config, { agentRepository: repo });

    const http = await import('http');
    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as any;
    const testBaseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const res = await fetch(`${testBaseUrl}/api/monitoring/overview`);
      assert.strictEqual(res.status, 200);
      const json = await res.json();

      assert.strictEqual(json.data.summary.total_branches, 2);
      assert.strictEqual(json.data.summary.total_printers, 3);
      assert.strictEqual(json.data.summary.connected_printers, 1);
      assert.strictEqual(json.data.summary.disconnected_printers, 1);
      assert.strictEqual(json.data.summary.problem_printers, 1);

      // Check Branch 1 metrics
      const b1 = json.data.branches.find((b: any) => b.branch_code === 'BR-001');
      assert.ok(b1);
      assert.strictEqual(b1.agent_status, 'online');
      assert.strictEqual(b1.total_printers, 2);
      assert.strictEqual(b1.connected_printers, 1);
      assert.strictEqual(b1.problem_printers, 1);
      assert.strictEqual(b1.disconnected_printers, 0);

      // Check Branch 2 metrics (unassigned agent)
      const b2 = json.data.branches.find((b: any) => b.branch_code === 'BR-002');
      assert.ok(b2);
      assert.strictEqual(b2.agent_status, 'unassigned');
      assert.strictEqual(b2.total_printers, 1);
      assert.strictEqual(b2.connected_printers, 0);
      assert.strictEqual(b2.disconnected_printers, 1);

      // Check Printer 1 fields
      const prn1 = json.data.printers.find((p: any) => p.id === p1.id);
      assert.ok(prn1);
      assert.strictEqual(prn1.printer_name, 'POS Receipt Terminal 1');
      assert.strictEqual(prn1.branch_name, 'Riyadh Flagship Branch');
      assert.strictEqual(prn1.agent_hostname, 'KSA-RYD-POS01');
      assert.strictEqual(prn1.status, 'connected');
      assert.strictEqual(prn1.manufacturer, 'BIXOLON');
      assert.strictEqual(prn1.model, 'SRP-350III');

      // Test Branch filtering: /api/monitoring/printers?branch_id=...
      const filterRes = await fetch(`${testBaseUrl}/api/monitoring/printers?branch_id=${branch1.id}`);
      assert.strictEqual(filterRes.status, 200);
      const filtered = await filterRes.json();
      assert.strictEqual(filtered.data.length, 2);

      // Test Status filtering: /api/monitoring/printers?status=paper_jam
      const statusRes = await fetch(`${testBaseUrl}/api/monitoring/printers?status=paper_jam`);
      assert.strictEqual(statusRes.status, 200);
      const statusFiltered = await statusRes.json();
      assert.strictEqual(statusFiltered.data.length, 1);
      assert.strictEqual(statusFiltered.data[0].id, p2.id);

      // Test Search filtering: /api/monitoring/printers?search=zebra
      const searchRes = await fetch(`${testBaseUrl}/api/monitoring/printers?search=zebra`);
      assert.strictEqual(searchRes.status, 200);
      const searchFiltered = await searchRes.json();
      assert.strictEqual(searchFiltered.data.length, 1);
      assert.strictEqual(searchFiltered.data[0].id, p3.id);

      // Test Single Printer Detail: /api/monitoring/printers/:printerId
      const detailRes = await fetch(`${testBaseUrl}/api/monitoring/printers/${p1.id}`);
      assert.strictEqual(detailRes.status, 200);
      const detailJson = await detailRes.json();
      assert.strictEqual(detailJson.data.id, p1.id);
      assert.strictEqual(detailJson.data.printer_name, 'POS Receipt Terminal 1');

      // Test Unknown Printer ID: 404
      const notFoundRes = await fetch(`${testBaseUrl}/api/monitoring/printers/00000000-0000-0000-0000-000000000000`);
      assert.strictEqual(notFoundRes.status, 404);

      // Test PATCH /api/monitoring/printers/:printerId/status
      const patchRes = await fetch(`${testBaseUrl}/api/monitoring/printers/${p1.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'DOOR_OPEN' }),
      });
      assert.strictEqual(patchRes.status, 200);
      const patchJson = await patchRes.json();
      assert.strictEqual(patchJson.status, 'ok');
      assert.strictEqual(patchJson.data.status, 'DOOR_OPEN');

      // Verify updated status in overview
      const updatedOverviewRes = await fetch(`${testBaseUrl}/api/monitoring/overview`);
      const updatedOverview = await updatedOverviewRes.json();
      const updatedP1 = updatedOverview.data.printers.find((p: any) => p.id === p1.id);
      assert.strictEqual(updatedP1.status, 'DOOR_OPEN');
      assert.strictEqual(updatedOverview.data.summary.problem_printers, 2);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });

  test('3. GET /api/monitoring/realtime-config returns only client-safe anon config and blocks service_role leaks', async () => {
    // Case A: Only backend service_role key configured, no anon key -> returns nulls
    const serverOnlyClient = await createTestClient(
      {
        nodeEnv: 'test',
        supabaseUrl: 'https://private-backend.supabase.co',
        supabaseAnonKey: undefined,
        supabaseServiceRoleKey: 'secret-service-role-key',
      },
      { agentRepository: repo }
    );
    try {
      const resA = await serverOnlyClient.request('/api/monitoring/realtime-config');
      assert.strictEqual(resA.status, 200);
      const bodyA = await resA.json();
      assert.strictEqual(bodyA.data.supabaseUrl, null);
      assert.strictEqual(bodyA.data.supabaseAnonKey, null);
    } finally {
      await serverOnlyClient.close();
    }

    // Case B: Misconfigured JWT with role=service_role passed as anon key -> blocked
    const fakeServiceJwtPayload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
    const misconfiguredJwt = `eyJhbGciOiJIUzI1NiJ9.${fakeServiceJwtPayload}.sig`;
    const blockedClient = await createTestClient(
      {
        nodeEnv: 'test',
        supabaseUrl: 'https://public-project.supabase.co',
        supabaseAnonKey: misconfiguredJwt,
      },
      { agentRepository: repo }
    );
    try {
      const resB = await blockedClient.request('/api/monitoring/realtime-config');
      assert.strictEqual(resB.status, 200);
      const bodyB = await resB.json();
      assert.strictEqual(bodyB.data.supabaseAnonKey, null);
    } finally {
      await blockedClient.close();
    }

    // Case C: Valid anon JWT -> returns supabaseUrl and supabaseAnonKey cleanly
    const anonPayload = Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url');
    const validAnonJwt = `eyJhbGciOiJIUzI1NiJ9.${anonPayload}.sig`;
    const publicClient = await createTestClient(
      {
        nodeEnv: 'test',
        supabaseUrl: 'https://public-project.supabase.co',
        supabaseAnonKey: validAnonJwt,
        supabaseServiceRoleKey: 'never-returned-service-role',
      },
      { agentRepository: repo }
    );
    try {
      const resC = await publicClient.request('/api/monitoring/realtime-config');
      assert.strictEqual(resC.status, 200);
      const bodyC = await resC.json();
      assert.strictEqual(bodyC.data.supabaseUrl, 'https://public-project.supabase.co');
      assert.strictEqual(bodyC.data.supabaseAnonKey, validAnonJwt);
    } finally {
      await publicClient.close();
    }
  });
});
