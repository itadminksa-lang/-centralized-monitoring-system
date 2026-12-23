/**
 * Central Control Plane API — Phase 3 Part 2 Integration Test Suite
 * 
 * Verifies Agent Authentication, Registration Ingestion, Validation,
 * Idempotency, and Verification Endpoints.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../../server/app.js';
import { loadServerConfig } from '../../server/config/index.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { AgentService } from '../../server/services/agentService.js';
import { createAgentRouter } from '../../server/routes/agent.js';
import express from 'express';

// Helper to execute HTTP requests against an Express application
async function makeRequest(
  app: express.Application,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string | Record<string, unknown>;
  }
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: any; rawText: string }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as { port: number; address: string };
      const reqHeaders: Record<string, string> = {
        Host: `127.0.0.1:${address.port}`,
        ...(options.headers || {}),
      };

      let postData: string | undefined;
      if (options.body !== undefined) {
        postData = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
        if (!reqHeaders['Content-Type'] && !reqHeaders['content-type']) {
          reqHeaders['Content-Type'] = 'application/json';
        }
        reqHeaders['Content-Length'] = Buffer.byteLength(postData).toString();
      }

      const req = http.request(
        {
          host: address.address,
          port: address.port,
          method: options.method,
          path: options.path,
          headers: reqHeaders,
        },
        res => {
          let chunks: Buffer[] = [];
          res.on('data', chunk => chunks.push(Buffer.from(chunk)));
          res.on('end', () => {
            server.close();
            const rawText = Buffer.concat(chunks).toString('utf-8');
            let parsedBody: any;
            try {
              parsedBody = rawText ? JSON.parse(rawText) : null;
            } catch {
              parsedBody = rawText;
            }
            resolve({
              statusCode: res.statusCode || 0,
              headers: res.headers,
              body: parsedBody,
              rawText,
            });
          });
        }
      );

      req.on('error', err => {
        server.close();
        reject(err);
      });

      if (postData) {
        req.write(postData);
      }
      req.end();
    });
  });
}

describe('Phase 3 Part 2: Agent Authentication & Registration Ingestion', () => {
  let memoryRepo: MemoryAgentRepository;
  let agentService: AgentService;
  let testCustomer: any;
  let testBranch: any;

  const validUuid = '11111111-2222-4333-8444-555555555555';
  const testSecretToken = 'super-secret-agent-token-xyz';

  beforeEach(() => {
    memoryRepo = new MemoryAgentRepository();
    agentService = new AgentService(memoryRepo);

    // Seed test customer & branch
    testCustomer = memoryRepo.seedCustomer({
      code: 'RETAIL_CORP',
      name: 'Retail Corporation',
      status: 'active',
    });

    testBranch = memoryRepo.seedBranch({
      customer_id: testCustomer.id,
      branch_code: 'STORE_01',
      name: 'Riyadh Flagship Store',
    });
  });

  it('1. POST /api/agent/register successfully registers a new agent', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });

    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: validUuid,
      hostname: 'POS-TERMINAL-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      platform: 'win32',
      operating_system: 'Windows-10-10.0.19045',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
      protocol_version: '1.0',
      request_id: 'reg_test_01',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: payload,
    });

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.registered, true);
    assert.equal(res.body.is_new_registration, true);
    assert.equal(res.body.agent_uuid, validUuid);
    assert.equal(res.body.customer_code, 'RETAIL_CORP');
    assert.equal(res.body.branch_code, 'STORE_01');
    assert.ok(res.body.agent_id);
    assert.ok(res.body.registered_at);
  });

  it('2. POST /api/agent/register is idempotent and updates existing agent', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const initialPayload = {
      agent_uuid: validUuid,
      hostname: 'POS-TERMINAL-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
    };

    // First registration
    const res1 = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: initialPayload,
    });
    assert.equal(res1.statusCode, 201);
    assert.equal(res1.body.is_new_registration, true);

    // Second registration with upgraded version and new timestamp
    const updatedPayload = {
      ...initialPayload,
      agent_version: '1.1.0',
      registration_timestamp: '2026-09-22T10:05:00Z',
    };

    const res2 = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: updatedPayload,
    });

    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.registered, true);
    assert.equal(res2.body.is_new_registration, false);
    assert.equal(res2.body.version, '1.1.0');
    assert.equal(res2.body.agent_id, res1.body.agent_id); // Same persistent agent record
  });

  it('3. Rejects invalid agent_uuid with HTTP 400', async () => {
    const config = loadServerConfig({ ...process.env, NODE_ENV: 'test' });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: 'not-a-valid-uuid-string',
      hostname: 'POS-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: payload,
    });

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error.code, 'BAD_REQUEST');
    assert.match(res.body.error.message, /agent_uuid/);
  });

  it('4. Rejects missing customer_code or branch_code with HTTP 400', async () => {
    const config = loadServerConfig({ ...process.env, NODE_ENV: 'test' });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: validUuid,
      hostname: 'POS-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      // missing customer_code and branch_code
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: payload,
    });

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error.code, 'BAD_REQUEST');
  });

  it('5. Returns HTTP 404 when customer code does not exist', async () => {
    const config = loadServerConfig({ ...process.env, NODE_ENV: 'test' });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: validUuid,
      hostname: 'POS-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      customer_code: 'NON_EXISTENT_CORP',
      branch_code: 'STORE_01',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: payload,
    });

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.match(res.body.error.message, /NON_EXISTENT_CORP/);
  });

  it('6. Returns HTTP 404 when branch code does not exist for customer', async () => {
    const config = loadServerConfig({ ...process.env, NODE_ENV: 'test' });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: validUuid,
      hostname: 'POS-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      customer_code: 'RETAIL_CORP',
      branch_code: 'NON_EXISTENT_STORE',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: payload,
    });

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.match(res.body.error.message, /NON_EXISTENT_STORE/);
  });

  it('7. Returns HTTP 403 when customer or branch is inactive', async () => {
    const inactiveCustomer = memoryRepo.seedCustomer({
      code: 'SUSPENDED_CORP',
      name: 'Suspended Company',
      status: 'suspended',
    });

    memoryRepo.seedBranch({
      customer_id: inactiveCustomer.id,
      branch_code: 'STORE_99',
      name: 'Closed Store',
    });

    const config = loadServerConfig({ ...process.env, NODE_ENV: 'test' });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: validUuid,
      hostname: 'POS-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      customer_code: 'SUSPENDED_CORP',
      branch_code: 'STORE_99',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: payload,
    });

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.match(res.body.error.message, /suspended/);
  });

  it('8. Enforces AGENT_AUTH_TOKEN: rejects missing or invalid credentials', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
      AGENT_AUTH_TOKEN: testSecretToken,
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: validUuid,
      hostname: 'POS-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
    };

    // Case A: Missing credentials -> HTTP 401 UNAUTHORIZED
    const resNoAuth = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      body: payload,
    });
    assert.equal(resNoAuth.statusCode, 401);
    assert.equal(resNoAuth.body.error.code, 'UNAUTHORIZED');

    // Case B: Incorrect Bearer token -> HTTP 403 FORBIDDEN
    const resBadBearer = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      headers: {
        Authorization: 'Bearer wrong-token-value',
      },
      body: payload,
    });
    assert.equal(resBadBearer.statusCode, 403);
    assert.equal(resBadBearer.body.error.code, 'FORBIDDEN');

    // Case C: Valid Bearer token -> HTTP 201 Created
    const resGoodBearer = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      headers: {
        Authorization: `Bearer ${testSecretToken}`,
      },
      body: payload,
    });
    assert.equal(resGoodBearer.statusCode, 201);
    assert.equal(resGoodBearer.body.registered, true);

    // Case D: Valid X-Agent-Secret header -> HTTP 200 (idempotent update)
    const resGoodHeader = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/register',
      headers: {
        'X-Agent-Secret': testSecretToken,
      },
      body: payload,
    });
    assert.equal(resGoodHeader.statusCode, 200);
    assert.equal(resGoodHeader.body.registered, true);
  });

  it('9. GET /api/agent/status/:agentUuid returns current registration status', async () => {
    const config = loadServerConfig({ ...process.env, NODE_ENV: 'test' });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    // Initially unregistered
    const resUnregistered = await makeRequest(app, {
      method: 'GET',
      path: `/api/agent/status/${validUuid}`,
    });
    assert.equal(resUnregistered.statusCode, 200);
    assert.equal(resUnregistered.body.registered, false);
    assert.equal(resUnregistered.body.agent, null);

    // Register agent
    await agentService.registerAgent({
      agent_uuid: validUuid,
      hostname: 'POS-TERMINAL-01',
      agent_version: '1.0.0',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
      registration_timestamp: '2026-09-22T10:00:00Z',
    });

    // Query status now
    const resRegistered = await makeRequest(app, {
      method: 'GET',
      path: `/api/agent/status/${validUuid}`,
    });
    assert.equal(resRegistered.statusCode, 200);
    assert.equal(resRegistered.body.registered, true);
    assert.equal(resRegistered.body.agent.agent_uuid, validUuid);
    assert.equal(resRegistered.body.agent.hostname, 'POS-TERMINAL-01');
    assert.equal(resRegistered.body.agent.status, 'online');
  });

  it('10. GET /api/agent/verify/:agentUuid returns verification status', async () => {
    const config = loadServerConfig({ ...process.env, NODE_ENV: 'test' });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const res1 = await makeRequest(app, {
      method: 'GET',
      path: `/api/agent/verify/${validUuid}`,
    });
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.body.verified, false);
    assert.equal(res1.body.registered, false);

    // Register
    await agentService.registerAgent({
      agent_uuid: validUuid,
      hostname: 'POS-01',
      agent_version: '1.0.0',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
      registration_timestamp: '2026-09-22T10:00:00Z',
    });

    const res2 = await makeRequest(app, {
      method: 'GET',
      path: `/api/agent/verify/${validUuid}`,
    });
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.verified, true);
    assert.equal(res2.body.registered, true);
  });
});
