/**
 * Two-Way Windows Agent Command Queue, QR Branch Delivery Sign-Off & Shared Validation Tests
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { createTestClient, TestClient } from './testHelper.js';
import { WarehouseStore } from '../../server/repositories/warehouseStore.js';
import { BranchNetworkStore } from '../../server/repositories/branchNetworkStore.js';
import { AgentCommandStore } from '../../server/repositories/commandQueueStore.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { generatePrintableHtml } from '../../src/utils/gatePassHtml.js';
import {
  validateReceiverName,
  validateEquipmentPayload,
  isValidDeliveryToken,
  isValidAgentCommandType,
  isValidBranchCode,
} from '../../shared/validation.js';

describe('Two-Way Agent Command Queue & QR Branch Delivery Sign-Off', () => {
  let client: TestClient;
  let warehouseStore: WarehouseStore;
  let branchNetworkStore: BranchNetworkStore;
  let commandQueueStore: AgentCommandStore;
  let repo: MemoryAgentRepository;

  beforeEach(async () => {
    repo = new MemoryAgentRepository({ seedDefaults: true, persistToDisk: false });
    warehouseStore = new WarehouseStore({ persistToDisk: false });
    branchNetworkStore = new BranchNetworkStore({ persistToDisk: false });
    commandQueueStore = new AgentCommandStore({ persistToDisk: false });
    client = await createTestClient(
      { nodeEnv: 'test', maxRequestBodySize: '1mb' },
      {
        agentRepository: repo,
        warehouseStore,
        branchNetworkStore,
        commandQueueStore,
      }
    );
  });

  afterEach(async () => {
    await client.close();
  });

  test('1. Two-way spooler restart command lifecycle: queue -> agent claim -> result -> printer connected', async () => {
    const agentUuid = '11111111-1111-4111-8111-111111111111';
    const regRes = await client.request('/api/agent/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent_uuid: agentUuid,
        hostname: 'POS-TERM-01',
        agent_version: '2.5.0-win',
        customer_code: '343',
        branch_code: '01',
        registration_timestamp: new Date().toISOString(),
      }),
    });
    assert.ok(regRes.status === 200 || regRes.status === 201);

    const snapRes = await client.request('/api/agent/printers/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent_uuid: agentUuid,
        timestamp: new Date().toISOString(),
        printers: [
          {
            printer_name: 'Bixolon SRP-350III',
            printer_type: 'thermal_receipt',
            status: 'disconnected',
            device_identifier: 'USB-BIX-01',
          },
        ],
      }),
    });
    assert.strictEqual(snapRes.status, 200);

    const overviewRes = await client.request('/api/monitoring/overview');
    const overviewBody = await overviewRes.json();
    const printer = overviewBody.data.printers.find(
      (p: any) => p.printer_name === 'Bixolon SRP-350III'
    );
    assert.ok(printer, 'Seeded printer should exist in monitoring overview');
    assert.strictEqual(printer.status, 'disconnected');

    // Enqueue real agent spooler restart
    const restartRes = await client.request(
      `/api/monitoring/printers/${encodeURIComponent(printer.id)}/restart-spooler`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'agent' }),
      }
    );
    assert.strictEqual(restartRes.status, 200);
    const restartBody = await restartRes.json();
    assert.strictEqual(restartBody.simulated, false);
    assert.strictEqual(restartBody.mode, 'agent_command_queued');
    assert.strictEqual(restartBody.command.status, 'queued');
    const cmdId = restartBody.command.id;

    // Agent polls pending commands and claims atomically
    const pollRes = await client.request(
      `/api/agent/commands/pending?branch_code=01&agent_uuid=${agentUuid}`
    );
    assert.strictEqual(pollRes.status, 200);
    const pollBody = await pollRes.json();
    assert.strictEqual(pollBody.commands.length, 1);
    assert.strictEqual(pollBody.commands[0].id, cmdId);
    assert.strictEqual(pollBody.commands[0].status, 'running');

    // Second immediate poll sees zero pending commands
    const secondPoll = await client.request(
      `/api/agent/commands/pending?branch_code=01&agent_uuid=${agentUuid}`
    );
    const secondBody = await secondPoll.json();
    assert.strictEqual(secondBody.commands.length, 0);

    // Agent submits execution result
    const resultRes = await client.request(
      `/api/agent/commands/${encodeURIComponent(cmdId)}/result`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'completed',
          exit_code: 0,
          stdout: 'Print Spooler restarted successfully on POS-TERM-01',
        }),
      }
    );
    assert.strictEqual(resultRes.status, 200);
    const resultBody = await resultRes.json();
    assert.strictEqual(resultBody.data.status, 'completed');

    // Monitoring status query confirms completed stdout & printer marked connected
    const cmdStatusRes = await client.request(
      `/api/monitoring/commands/${encodeURIComponent(cmdId)}`
    );
    assert.strictEqual(cmdStatusRes.status, 200);
    const cmdStatusBody = await cmdStatusRes.json();
    assert.strictEqual(cmdStatusBody.data.status, 'completed');
    assert.match(cmdStatusBody.data.stdout, /Print Spooler restarted/i);

    const updatedOverviewRes = await client.request('/api/monitoring/overview');
    const updatedOverview = await updatedOverviewRes.json();
    const updatedPrinter = updatedOverview.data.printers.find(
      (p: any) => p.id === printer.id
    );
    assert.strictEqual(updatedPrinter.status, 'connected');
  });

  test('2. Branch command endpoint queues run_speedtest and validates input', async () => {
    const queueRes = await client.request('/api/monitoring/branches/BR-02/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command_type: 'run_speedtest' }),
    });
    assert.strictEqual(queueRes.status, 202);
    const queueBody = await queueRes.json();
    assert.strictEqual(queueBody.queued, true);
    assert.strictEqual(queueBody.data.command_type, 'run_speedtest');
    assert.strictEqual(queueBody.data.branch_code, 'BR-02');

    // Invalid command type -> 400
    const badCmd = await client.request('/api/monitoring/branches/BR-02/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command_type: 'format_c_drive' }),
    });
    assert.strictEqual(badCmd.status, 400);

    // Invalid branch code -> 400
    const badBranch = await client.request('/api/monitoring/branches/invalid$branch/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command_type: 'run_speedtest' }),
    });
    assert.strictEqual(badBranch.status, 400);
  });

  test('3. Windows agent .bat script includes two-way command polling and spooler handler', async () => {
    const res = await client.request(
      '/api/agent/download-windows-agent?branch_code=BR-09&customer_code=343'
    );
    assert.strictEqual(res.status, 200);
    const script = await res.text();
    assert.match(script, /\/api\/agent\/commands\/pending/);
    assert.match(script, /Restart-Service -Name Spooler -Force/);
  });

  test('4. QR Mobile Branch Delivery Sign-Off endpoints work securely without leaking secrets', async () => {
    // Re-create client WITH adminAuthToken enabled to verify public deliver route stays accessible while admin routes stay protected
    await client.close();
    const adminSecret = 'super-secret-admin-key-123';
    client = await createTestClient(
      { nodeEnv: 'test', maxRequestBodySize: '1mb', adminAuthToken: adminSecret },
      {
        agentRepository: repo,
        warehouseStore,
        branchNetworkStore,
        commandQueueStore,
      }
    );

    // Pick an in_warehouse item as admin and dispatch it
    const whRes = await client.request('/api/warehouse', {
      headers: { 'x-admin-token': adminSecret },
    });
    const whBody = await whRes.json();
    const stockItem = whBody.data.items.find((i: any) => i.status === 'in_warehouse');
    assert.ok(stockItem, 'Seed warehouse should have an in_warehouse item');

    const dispatchRes = await client.request('/api/warehouse/dispatches', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminSecret,
      },
      body: JSON.stringify({
        equipment_id: stockItem.id,
        destination_branch_id: 'BR-02',
        destination_branch_name: 'Jeddah Main Branch',
        destination_branch_city: 'Jeddah',
        requested_by: 'Branch Supervisor',
        dispatched_by: 'Central Warehouse Lead',
        courier_or_driver: 'Aramex Courier',
        reason_or_ticket: 'QR Delivery Test Dispatch',
        urgency: 'urgent',
      }),
    });
    assert.strictEqual(dispatchRes.status, 201);
    const dispatchBody = await dispatchRes.json();
    const token = dispatchBody.data.voucher.delivery_token;
    assert.ok(isValidDeliveryToken(token), 'Created voucher must have a valid hex delivery_token');

    // Public GET WITHOUT x-admin-token succeeds and omits delivery_token & unrelated inventory
    const publicGet = await client.request(`/api/warehouse/public/deliver/${token}`);
    assert.strictEqual(publicGet.status, 200);
    const publicBody = await publicGet.json();
    assert.strictEqual(publicBody.data.voucher_number, dispatchBody.data.voucher.voucher_number);
    assert.strictEqual(publicBody.data.status, 'in_transit');
    assert.strictEqual(publicBody.data.delivery_token, undefined);

    // Public POST WITHOUT x-admin-token rejects short name (400)
    const badNamePost = await client.request(`/api/warehouse/public/deliver/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ received_by: 'A' }),
    });
    assert.strictEqual(badNamePost.status, 400);

    // Public POST WITHOUT x-admin-token confirms delivery cleanly
    const confirmPost = await client.request(`/api/warehouse/public/deliver/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        received_by: 'Fahad Al-Zahrani',
        notes: 'Received in good condition at Cashier 1',
      }),
    });
    assert.strictEqual(confirmPost.status, 200);
    const confirmBody = await confirmPost.json();
    assert.strictEqual(confirmBody.data.status, 'delivered');
    assert.strictEqual(confirmBody.data.received_by, 'Fahad Al-Zahrani');

    // Single-use token protection: second POST returns 409 ALREADY_DELIVERED
    const duplicatePost = await client.request(`/api/warehouse/public/deliver/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ received_by: 'Another Person' }),
    });
    assert.strictEqual(duplicatePost.status, 409);
    const dupBody = await duplicatePost.json();
    assert.strictEqual(dupBody.error.code, 'ALREADY_DELIVERED');

    // Malformed & unknown tokens return 400 & 404
    const malformed = await client.request('/api/warehouse/public/deliver/not-a-hex-token');
    assert.strictEqual(malformed.status, 400);

    const unknown = await client.request(
      '/api/warehouse/public/deliver/0123456789abcdef0123456789abcdef'
    );
    assert.strictEqual(unknown.status, 404);
  });

  test('5. Printable HTML embeds safe PNG QR data URLs and blocks unsafe QR URIs', () => {
    const voucher: any = {
      id: 'v-qr-1',
      voucher_number: 'DSP-2026-999',
      equipment_id: 'eq-1',
      equipment_code: 'WH-099',
      equipment_name: 'Bixolon SRP-350III',
      equipment_brand: 'Bixolon',
      equipment_category: 'printer',
      equipment_serial: 'SN-QR-1',
      destination_branch_id: 'BR-01',
      destination_branch_name: 'Riyadh HQ',
      destination_branch_city: 'Riyadh',
      requested_by: 'Ops',
      dispatched_by: 'Warehouse',
      courier_or_driver: 'Driver',
      reason_or_ticket: 'POS down',
      urgency: 'urgent',
      status: 'in_transit',
      dispatched_at: '2026-12-11 10:00',
      delivery_token: 'abcdef0123456789abcdef0123456789',
    };

    const htmlWithValidQr = generatePrintableHtml(voucher, {
      qrDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      signOffUrl: 'https://ops.example/?deliver_token=abcdef',
    });
    assert.match(htmlWithValidQr, /data:image\/png;base64,/);
    assert.match(htmlWithValidQr, /Mobile Branch Delivery Confirmation/);

    const htmlWithMaliciousQr = generatePrintableHtml(voucher, {
      qrDataUrl: 'javascript:alert(1)',
    });
    assert.doesNotMatch(htmlWithMaliciousQr, /javascript:alert/);
  });

  test('6. Shared validators enforce consistent contracts', () => {
    assert.strictEqual(validateReceiverName('  Ahmed Ali ').valid, true);
    assert.strictEqual(validateReceiverName('X').valid, false);
    assert.strictEqual(validateEquipmentPayload({ name: 'Scanner', condition: 'working' }).valid, true);
    assert.strictEqual(validateEquipmentPayload({ name: '   ' }).valid, false);
    assert.strictEqual(validateEquipmentPayload({ name: 'Printer', condition: 'broken' }).valid, false);
    assert.strictEqual(isValidBranchCode('BR-02'), true);
    assert.strictEqual(isValidBranchCode('bad code!'), false);
    assert.strictEqual(isValidAgentCommandType('restart_spooler'), true);
    assert.strictEqual(isValidAgentCommandType('delete_all'), false);
  });
});
