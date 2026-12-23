/**
 * Central Control Plane API — Phase 3 Part 3 Integration Test Suite
 * 
 * Verifies Agent Telemetry Ingestion:
 * - Heartbeat ingestion, timestamp ordering, and schema validation
 * - Full printer snapshot inventory ingestion and idempotency
 * - Differential printer status transition ingestion and out-of-order handling
 * - Strict tenant isolation (rejects cross-customer / cross-branch telemetry)
 * - Authentication enforcement and error sanitization
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../../server/app.js';
import { loadServerConfig } from '../../server/config/index.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { AgentService } from '../../server/services/agentService.js';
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

describe('Phase 3 Part 3: Agent Telemetry Ingestion', () => {
  let memoryRepo: MemoryAgentRepository;
  let agentService: AgentService;
  let testCustomer: any;
  let testBranch: any;

  const validUuid = '11111111-2222-4333-8444-555555555555';
  const otherUuid = '99999999-8888-4777-8666-555555555555';
  const testSecretToken = 'super-secret-agent-token-xyz';

  beforeEach(async () => {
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

    // Register active test agent
    await memoryRepo.registerAgent({
      agent_uuid: validUuid,
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
      hostname: 'POS-TERM-01',
      agent_version: '1.0.0',
      registration_timestamp: '2026-09-22T10:00:00Z',
    });
  });

  // =========================================================================
  // HEARTBEAT TESTS
  // =========================================================================

  it('1. POST /api/agent/heartbeat successfully ingests valid heartbeat', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const payload = {
      agent_uuid: validUuid,
      hostname: 'POS-TERM-01',
      agent_version: '1.0.0',
      timestamp: '2026-09-22T12:00:00Z',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
      protocol_version: '1.0',
      request_id: 'hb_12345678',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: payload,
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.agent_uuid, validUuid);
    assert.equal(res.body.last_heartbeat, '2026-09-22T12:00:00Z');
    assert.equal(res.body.updated, true);

    const agentInDb = await memoryRepo.findAgentByUuid(validUuid);
    assert.equal(agentInDb?.last_heartbeat, '2026-09-22T12:00:00Z');
  });

  it('2. POST /api/agent/heartbeat does not regress last_heartbeat on out-of-order timestamp', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    // Send newer heartbeat
    await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: {
        agent_uuid: validUuid,
        hostname: 'POS-TERM-01',
        agent_version: '1.0.0',
        timestamp: '2026-09-22T15:00:00Z',
      },
    });

    // Send older/stale heartbeat
    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: {
        agent_uuid: validUuid,
        hostname: 'POS-TERM-01',
        agent_version: '1.0.0',
        timestamp: '2026-09-22T14:00:00Z',
      },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.updated, false);
    assert.equal(res.body.last_heartbeat, '2026-09-22T15:00:00Z');

    const agentInDb = await memoryRepo.findAgentByUuid(validUuid);
    assert.equal(agentInDb?.last_heartbeat, '2026-09-22T15:00:00Z');
  });

  it('3. POST /api/agent/heartbeat rejects invalid agent_uuid and invalid timestamp', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    // Invalid UUID
    const resBadUuid = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: {
        agent_uuid: 'not-a-valid-uuid',
        hostname: 'POS-TERM-01',
        agent_version: '1.0.0',
        timestamp: '2026-09-22T12:00:00Z',
      },
    });
    assert.equal(resBadUuid.statusCode, 400);

    // Invalid timestamp
    const resBadTime = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: {
        agent_uuid: validUuid,
        hostname: 'POS-TERM-01',
        agent_version: '1.0.0',
        timestamp: 'invalid-date-string',
      },
    });
    assert.equal(resBadTime.statusCode, 400);
  });

  it('4. POST /api/agent/heartbeat returns 404 for unregistered agent UUID', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: {
        agent_uuid: otherUuid,
        hostname: 'UNKNOWN-HOST',
        agent_version: '1.0.0',
        timestamp: '2026-09-22T12:00:00Z',
      },
    });

    assert.equal(res.statusCode, 404);
  });

  it('5. POST /api/agent/heartbeat rejects cross-customer and cross-branch spoofing with 403', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    // Cross-customer mismatch
    const resWrongCustomer = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: {
        agent_uuid: validUuid,
        hostname: 'POS-TERM-01',
        agent_version: '1.0.0',
        timestamp: '2026-09-22T12:00:00Z',
        customer_code: 'COMPETING_CORP',
        branch_code: 'STORE_01',
      },
    });
    assert.equal(resWrongCustomer.statusCode, 403);
    assert.match(resWrongCustomer.body.error.message, /Cross-customer telemetry ingestion rejected/i);

    // Cross-branch mismatch
    const resWrongBranch = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: {
        agent_uuid: validUuid,
        hostname: 'POS-TERM-01',
        agent_version: '1.0.0',
        timestamp: '2026-09-22T12:00:00Z',
        customer_code: 'RETAIL_CORP',
        branch_code: 'OTHER_STORE_99',
      },
    });
    assert.equal(resWrongBranch.statusCode, 403);
    assert.match(resWrongBranch.body.error.message, /Cross-branch telemetry ingestion rejected/i);
  });

  // =========================================================================
  // PRINTER SNAPSHOT TESTS
  // =========================================================================

  it('6. POST /api/agent/printers/snapshot successfully ingests printer inventory and state', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const snapshotPayload = {
      agent_uuid: validUuid,
      timestamp: '2026-09-22T12:30:00Z',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
      printers: [
        {
          device_identifier: 'USBPRINT\\EPSON_TM-T88VI\\12345',
          printer_name: 'POS Receipt Printer',
          printer_type: 'thermal',
          status: 'connected',
          manufacturer: 'Epson',
          model: 'TM-T88VI',
          is_active: true,
        },
        {
          device_identifier: 'WSDPRINT\\HP_LASERJET_PRO\\67890',
          printer_name: 'Backoffice Report Printer',
          printer_type: 'laser',
          status: 'disconnected',
          manufacturer: 'HP',
          model: 'LaserJet Pro M404n',
          is_active: true,
        },
      ],
      request_id: 'snap_test_01',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/snapshot',
      body: snapshotPayload,
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.printers_count, 2);
    assert.equal(res.body.branch_code, 'STORE_01');
    assert.equal(res.body.customer_code, 'RETAIL_CORP');

    // Verify stored printer records in branch
    const printer1 = await memoryRepo.findPrinterByIdentifier(testBranch.id, 'USBPRINT\\EPSON_TM-T88VI\\12345');
    assert.ok(printer1);
    assert.equal(printer1.printer_name, 'POS Receipt Printer');
    assert.equal(printer1.branch_id, testBranch.id);

    const status1 = await memoryRepo.getPrinterStatus(printer1.id);
    assert.ok(status1);
    assert.equal(status1.status, 'connected');

    const printer2 = await memoryRepo.findPrinterByIdentifier(testBranch.id, 'WSDPRINT\\HP_LASERJET_PRO\\67890');
    assert.ok(printer2);
    const status2 = await memoryRepo.getPrinterStatus(printer2.id);
    assert.ok(status2);
    assert.equal(status2.status, 'disconnected');
  });

  it('7. POST /api/agent/printers/snapshot is idempotent and updates existing printers', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const initialPayload = {
      agent_uuid: validUuid,
      timestamp: '2026-09-22T12:00:00Z',
      printers: [
        {
          device_identifier: 'DEV_001',
          printer_name: 'Kitchen Printer',
          printer_type: 'thermal',
          status: 'disconnected',
        },
      ],
    };

    await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/snapshot',
      body: initialPayload,
    });

    // Send updated snapshot with changed status
    const updatePayload = {
      agent_uuid: validUuid,
      timestamp: '2026-09-22T13:00:00Z',
      printers: [
        {
          device_identifier: 'DEV_001',
          printer_name: 'Kitchen Printer Main',
          printer_type: 'thermal',
          status: 'connected',
        },
      ],
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/snapshot',
      body: updatePayload,
    });

    assert.equal(res.statusCode, 200);

    const printer = await memoryRepo.findPrinterByIdentifier(testBranch.id, 'DEV_001');
    assert.ok(printer);
    assert.equal(printer.printer_name, 'Kitchen Printer Main');

    const status = await memoryRepo.getPrinterStatus(printer.id);
    assert.ok(status);
    assert.equal(status.status, 'connected');
  });

  it('8. POST /api/agent/printers/snapshot rejects invalid statuses or schema errors', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    // Invalid status string
    const resBadStatus = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/snapshot',
      body: {
        agent_uuid: validUuid,
        timestamp: '2026-09-22T12:00:00Z',
        printers: [
          {
            device_identifier: 'DEV_001',
            printer_name: 'Kitchen Printer',
            printer_type: 'thermal',
            status: 'EXPLODED',
          },
        ],
      },
    });
    assert.equal(resBadStatus.statusCode, 400);
    assert.match(resBadStatus.body.error.message, /Invalid status 'EXPLODED'/i);

    // Non-array printers
    const resNonArray = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/snapshot',
      body: {
        agent_uuid: validUuid,
        timestamp: '2026-09-22T12:00:00Z',
        printers: 'not-an-array',
      },
    });
    assert.equal(resNonArray.statusCode, 400);
  });

  // =========================================================================
  // PRINTER STATUS DIFFERENTIAL CHANGES TESTS
  // =========================================================================

  it('9. POST /api/agent/printers/status successfully ingests status transitions', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    // Setup initial printer via snapshot
    await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/snapshot',
      body: {
        agent_uuid: validUuid,
        timestamp: '2026-09-22T12:00:00Z',
        printers: [
          {
            device_identifier: 'PRN_LABEL_01',
            printer_name: 'Shipping Label Printer',
            printer_type: 'label',
            status: 'connected',
          },
        ],
      },
    });

    // Send status transition to disconnected
    const changePayload = {
      agent_uuid: validUuid,
      timestamp: '2026-09-22T12:05:00Z',
      customer_code: 'RETAIL_CORP',
      branch_code: 'STORE_01',
      changes: [
        {
          device_identifier: 'PRN_LABEL_01',
          printer_name: 'Shipping Label Printer',
          printer_type: 'label',
          previous_status: 'connected',
          new_status: 'disconnected',
          changed_at: '2026-09-22T12:05:00Z',
        },
      ],
      request_id: 'chg_test_01',
    };

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/status',
      body: changePayload,
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.changes_count, 1);

    const printer = await memoryRepo.findPrinterByIdentifier(testBranch.id, 'PRN_LABEL_01');
    assert.ok(printer);
    const status = await memoryRepo.getPrinterStatus(printer.id);
    assert.equal(status?.status, 'disconnected');
  });

  it('10. POST /api/agent/printers/status drops out-of-order stale status transitions', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    // Initial printer snapshot at 12:00
    await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/snapshot',
      body: {
        agent_uuid: validUuid,
        timestamp: '2026-09-22T12:00:00Z',
        printers: [
          {
            device_identifier: 'DEV_OOO',
            printer_name: 'Test OOO Printer',
            printer_type: 'laser',
            status: 'connected',
          },
        ],
      },
    });

    // Newer transition at 12:10 -> PAPER_JAM
    await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/status',
      body: {
        agent_uuid: validUuid,
        timestamp: '2026-09-22T12:10:00Z',
        changes: [
          {
            device_identifier: 'DEV_OOO',
            printer_name: 'Test OOO Printer',
            printer_type: 'laser',
            previous_status: 'connected',
            new_status: 'paper_jam',
            changed_at: '2026-09-22T12:10:00Z',
          },
        ],
      },
    });

    // Older transition at 12:05 (delayed in network) -> disconnected
    const resStale = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/status',
      body: {
        agent_uuid: validUuid,
        timestamp: '2026-09-22T12:05:00Z',
        changes: [
          {
            device_identifier: 'DEV_OOO',
            printer_name: 'Test OOO Printer',
            printer_type: 'laser',
            previous_status: 'connected',
            new_status: 'disconnected',
            changed_at: '2026-09-22T12:05:00Z',
          },
        ],
      },
    });

    assert.equal(resStale.statusCode, 200);

    // Current state should still be PAPER_JAM from 12:10
    const printer = await memoryRepo.findPrinterByIdentifier(testBranch.id, 'DEV_OOO');
    assert.ok(printer);
    const status = await memoryRepo.getPrinterStatus(printer.id);
    assert.equal(status?.status, 'PAPER_JAM');
  });

  it('11. POST /api/agent/printers/status rejects empty changes array with 400', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const res = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/printers/status',
      body: {
        agent_uuid: validUuid,
        timestamp: '2026-09-22T12:00:00Z',
        changes: [],
      },
    });

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error.message, /cannot be empty/i);
  });

  // =========================================================================
  // AUTHENTICATION & SECURITY ENFORCEMENT
  // =========================================================================

  it('12. Telemetry endpoints strictly enforce AGENT_AUTH_TOKEN when configured', async () => {
    const config = loadServerConfig({
      ...process.env,
      NODE_ENV: 'test',
      AGENT_AUTH_TOKEN: testSecretToken,
    });
    const app = createApp(config, { agentService, agentRepository: memoryRepo });

    const heartbeatBody = {
      agent_uuid: validUuid,
      hostname: 'POS-TERM-01',
      agent_version: '1.0.0',
      timestamp: '2026-09-22T12:00:00Z',
    };

    // 1. Missing credentials -> 401 Unauthorized
    const resNoAuth = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      body: heartbeatBody,
    });
    assert.equal(resNoAuth.statusCode, 401);

    // 2. Wrong token -> 403 Forbidden
    const resWrongAuth = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      headers: {
        Authorization: 'Bearer invalid-token',
      },
      body: heartbeatBody,
    });
    assert.equal(resWrongAuth.statusCode, 403);

    // 3. Valid Bearer token -> 200 OK
    const resBearer = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      headers: {
        Authorization: `Bearer ${testSecretToken}`,
      },
      body: heartbeatBody,
    });
    assert.equal(resBearer.statusCode, 200);

    // 4. Valid X-Agent-Secret header -> 200 OK
    const resHeader = await makeRequest(app, {
      method: 'POST',
      path: '/api/agent/heartbeat',
      headers: {
        'x-agent-secret': testSecretToken,
      },
      body: heartbeatBody,
    });
    assert.equal(resHeader.statusCode, 200);
  });
});
