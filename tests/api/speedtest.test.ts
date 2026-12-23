import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createTestClient, TestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';

describe('Speedtest Upload Probe & Spooler Mode Contracts', () => {
  let client: TestClient;
  let repo: MemoryAgentRepository;

  beforeEach(async () => {
    repo = new MemoryAgentRepository();
    client = await createTestClient(
      { nodeEnv: 'test', maxRequestBodySize: '1mb' },
      { agentRepository: repo }
    );
  });

  afterEach(async () => {
    await client.close();
  });

  test('1. POST /api/speedtest/upload completes without hanging even when Content-Type is application/json', async () => {
    const payload = JSON.stringify({ probe: 'upload-test', pad: 'x'.repeat(4096) });
    const res = await client.request('/api/speedtest/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.receivedBytes, Buffer.byteLength(payload));
    assert.ok(typeof body.uploadMbps === 'number');
  });

  test('2. POST /api/speedtest/upload accepts binary stream larger than global 1mb JSON limit', async () => {
    const sizeBytes = 1_500_000; // 1.5 MB (> 1mb global limit, < 16MB upload cap)
    const buf = Buffer.alloc(sizeBytes, 0x61);
    const res = await client.request('/api/speedtest/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.receivedBytes, sizeBytes);
  });

  test('3. POST /api/speedtest/upload rejects payloads larger than 16MB with 413', async () => {
    const oversizeBuf = Buffer.alloc(16 * 1024 * 1024 + 1024, 0x62); // 16MB + 1KB
    const res = await client.request('/api/speedtest/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: oversizeBuf,
    });

    assert.equal(res.status, 413);
    const body = await res.json();
    assert.equal(body.error?.code, 'PAYLOAD_TOO_LARGE');
  });

  test('4. POST /api/monitoring/printers/:id/restart-spooler returns explicit simulated reset metadata', async () => {
    const customer = repo.seedCustomer({ code: 'CUST1', name: 'Test Customer' });
    const branch = repo.seedBranch({
      customer_id: customer.id,
      branch_code: '01',
      name: 'Main Branch',
      city: 'Riyadh',
    });
    const printer = repo.seedPrinter({
      branch_id: branch.id,
      printer_name: 'Counter Printer 1',
      printer_type: 'thermal',
      device_identifier: 'USB_PRN_01',
    });
    repo.seedPrinterStatus({ printer_id: printer.id, status: 'PAPER_JAM' });

    const res = await client.request(`/api/monitoring/printers/${printer.id}/restart-spooler`, {
      method: 'POST',
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.simulated, true);
    assert.equal(body.mode, 'simulated_control_plane_reset');
    assert.equal(body.data?.simulated, true);
    assert.equal(body.data?.status, 'connected');

    const updatedStatus = await repo.getPrinterStatus(printer.id);
    assert.equal(updatedStatus?.status, 'connected');
  });
});
