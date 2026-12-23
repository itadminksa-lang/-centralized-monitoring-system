/**
 * Central Control Plane API — Security Hardening Regression Tests (Audit Item [3])
 *
 * Verifies:
 * - /api/agent/download-windows-agent never leaks Supabase service_role keys or URLs
 * - /api/agent/download-windows-agent validates branch_code/customer_code against script injection
 * - /api/agent/download-windows-agent enforces ADMIN_AUTH_TOKEN when configured
 * - /api/monitoring/printers/:id/status and /restart-spooler enforce ADMIN_AUTH_TOKEN and validate status
 * - /api/speedtest/telemetry enforces AGENT_AUTH_TOKEN, strips unexpected fields, and drops wildcard CORS
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createTestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';

describe('Security Hardening & Secret Leak Protection', () => {
  test('1. download-windows-agent never leaks Supabase service role key or URL and routes via Control Plane API', async () => {
    const repo = new MemoryAgentRepository({ seedDefaults: true, persistToDisk: false });
    const fakeServiceKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.SUPER_SECRET_SERVICE_ROLE_KEY_DO_NOT_LEAK';
    const fakeSupabaseUrl = 'https://secret-project-ref.supabase.co';

    const client = await createTestClient(
      {
        nodeEnv: 'test',
        supabaseUrl: fakeSupabaseUrl,
        supabaseServiceRoleKey: fakeServiceKey,
        adminAuthToken: 'top-secret-admin',
      },
      { agentRepository: repo }
    );

    try {
      // Unauthenticated request rejected when ADMIN_AUTH_TOKEN is configured
      const unauth = await client.request('/api/agent/download-windows-agent?branch_code=01&customer_code=343');
      assert.strictEqual(unauth.status, 401);

      // Invalid token rejected with 403
      const badAuth = await client.request('/api/agent/download-windows-agent?branch_code=01&customer_code=343', {
        headers: { Authorization: 'Bearer wrong-token' },
      });
      assert.strictEqual(badAuth.status, 403);

      // Valid admin auth succeeds and never exposes service role key or direct Supabase REST URL
      const res = await client.request('/api/agent/download-windows-agent?branch_code=01&customer_code=343', {
        headers: { Authorization: 'Bearer top-secret-admin' },
      });
      assert.strictEqual(res.status, 200);
      const script = await res.text();
      assert.ok(!script.includes(fakeServiceKey), 'Service role key must NEVER appear in downloaded script');
      assert.ok(!script.includes('secret-project-ref.supabase.co'), 'Supabase URL must not be embedded');
      assert.ok(script.includes('/api/agent/register'), 'Script should report through Control Plane API');
      assert.ok(script.includes('/api/agent/heartbeat'), 'Script should send heartbeats via Control Plane API');
    } finally {
      await client.close();
    }
  });

  test('2. download-windows-agent blocks Batch/PowerShell injection via query parameters', async () => {
    const repo = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const client = await createTestClient({ nodeEnv: 'test' }, { agentRepository: repo });

    try {
      const payloads = [
        '/api/agent/download-windows-agent?branch_code=01%22%20%26%20calc.exe&customer_code=343',
        '/api/agent/download-windows-agent?branch_code=01&customer_code=$(whoami)',
        '/api/agent/download-windows-agent?branch_code=../etc/passwd&customer_code=343',
      ];

      for (const url of payloads) {
        const res = await client.request(url);
        assert.strictEqual(res.status, 400, `Expected 400 for malicious input: ${url}`);
      }
    } finally {
      await client.close();
    }
  });

  test('3. Monitoring write & spooler restart endpoints enforce ADMIN_AUTH_TOKEN and validate status', async () => {
    const repo = new MemoryAgentRepository({ seedDefaults: true, persistToDisk: false });
    const overview = await repo.getMonitoringOverview();
    const printerId = overview.printers[0]?.id;
    assert.ok(printerId, 'Expected seeded printer for test');

    const client = await createTestClient(
      { nodeEnv: 'test', adminAuthToken: 'ops-admin-secret' },
      { agentRepository: repo }
    );

    try {
      // Unauthenticated PATCH status blocked
      const unauthPatch = await client.request(`/api/monitoring/printers/${printerId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'PAPER_JAM' }),
      });
      assert.strictEqual(unauthPatch.status, 401);

      // Unauthenticated restart-spooler blocked
      const unauthSpooler = await client.request(`/api/monitoring/printers/${printerId}/restart-spooler`, {
        method: 'POST',
      });
      assert.strictEqual(unauthSpooler.status, 401);

      // Authenticated invalid status blocked with 400
      const invalidStatus = await client.request(`/api/monitoring/printers/${printerId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ops-admin-secret',
        },
        body: JSON.stringify({ status: '<script>alert(1)</script>' }),
      });
      assert.strictEqual(invalidStatus.status, 400);

      // Authenticated valid calls succeed
      const okPatch = await client.request(`/api/monitoring/printers/${printerId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ops-admin-secret',
        },
        body: JSON.stringify({ status: 'PAPER_JAM' }),
      });
      assert.strictEqual(okPatch.status, 200);

      const okSpooler = await client.request(`/api/monitoring/printers/${printerId}/restart-spooler`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ops-admin-secret' },
      });
      assert.strictEqual(okSpooler.status, 200);
    } finally {
      await client.close();
    }
  });

  test('4. Speedtest telemetry enforces AGENT_AUTH_TOKEN, allowlists fields, and avoids wildcard CORS', async () => {
    const repo = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
    const client = await createTestClient(
      { nodeEnv: 'test', agentAuthToken: 'agent-secret-999' },
      { agentRepository: repo }
    );

    try {
      // Wildcard CORS header removed on /chunk
      const chunkRes = await client.request('/api/speedtest/chunk?bytes=262144');
      assert.strictEqual(chunkRes.status, 200);
      assert.strictEqual(chunkRes.headers.get('access-control-allow-origin'), null);

      // Unauthenticated telemetry POST blocked
      const unauthTel = await client.request('/api/speedtest/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_code: 'RUH-01', latency_ms: 12 }),
      });
      assert.strictEqual(unauthTel.status, 401);

      // Authenticated POST stores only allowlisted fields
      const authTel = await client.request('/api/speedtest/telemetry', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer agent-secret-999',
        },
        body: JSON.stringify({
          branch_code: 'ruh-01',
          latency_ms: 15,
          download_mbps: 120.5,
          evil_extra: 'should_be_stripped',
        }),
      });
      assert.strictEqual(authTel.status, 200);

      const getTel = await client.request('/api/speedtest/telemetry');
      assert.strictEqual(getTel.status, 200);
      const body = await getTel.json();
      assert.strictEqual(body.count, 1);
      assert.strictEqual(body.branches[0].branch_code, 'RUH-01');
      assert.strictEqual(body.branches[0].latency_ms, 15);
      assert.strictEqual(body.branches[0].evil_extra, undefined);
    } finally {
      await client.close();
    }
  });
});
