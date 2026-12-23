/**
 * Central Control Plane API — Administration Integration Test Suite
 * 
 * Verifies Customer & Branch Management:
 * - Customer listing, creation, and search
 * - Duplicate customer code rejection (HTTP 409)
 * - Customer update and activate/deactivate
 * - Branch creation under customer
 * - Duplicate branch code under customer rejection (HTTP 409)
 * - Cross-customer branch code isolation
 * - Branch update and activate/deactivate
 * - Foreign key enforcement (nonexistent customer rejection)
 * - Administrative authentication enforcement (401/403)
 * - Pilot data integrity
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { createTestClient, TestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';

describe('Customer & Branch Management Administration', () => {
  let client: TestClient;
  let repo: MemoryAgentRepository;

  beforeEach(async () => {
    repo = new MemoryAgentRepository();
    client = await createTestClient({ nodeEnv: 'test' }, { agentRepository: repo });
  });

  afterEach(async () => {
    await client.close();
  });

  test('1. GET /api/admin/auth/status reports auth configuration', async () => {
    const res = await client.request('/api/admin/auth/status');
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.status, 'ok');
    assert.strictEqual(body.requires_auth, false);
  });

  test('2. POST /api/admin/customers creates a new customer', async () => {
    const res = await client.request('/api/admin/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Acme Retail Group',
        code: 'ACME-01',
        status: 'active',
      }),
    });

    assert.strictEqual(res.status, 201);
    const body = await res.json();
    assert.strictEqual(body.status, 'ok');
    assert.ok(body.data.id);
    assert.strictEqual(body.data.name, 'Acme Retail Group');
    assert.strictEqual(body.data.code, 'ACME-01');
    assert.strictEqual(body.data.status, 'active');
  });

  test('3. POST /api/admin/customers rejects duplicate customer code with HTTP 409', async () => {
    repo.seedCustomer({
      name: 'Existing Customer',
      code: 'EX-99',
      status: 'active',
    });

    const res = await client.request('/api/admin/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Another Customer',
        code: 'ex-99', // case-insensitive match
        status: 'active',
      }),
    });

    assert.strictEqual(res.status, 409);
    const body = await res.json();
    assert.strictEqual(body.error.code, 'DUPLICATE_CUSTOMER_CODE');
  });

  test('4. POST /api/admin/customers validates required fields and code format', async () => {
    // Missing name
    const res1 = await client.request('/api/admin/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'VALID-01' }),
    });
    assert.strictEqual(res1.status, 400);

    // Invalid code characters
    const res2 = await client.request('/api/admin/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test Corp', code: 'INVALID CODE with spaces!' }),
    });
    assert.strictEqual(res2.status, 400);

    // Invalid status
    const res3 = await client.request('/api/admin/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test Corp', code: 'VALID-02', status: 'banned' }),
    });
    assert.strictEqual(res3.status, 400);
  });

  test('5. GET /api/admin/customers lists customers and supports search', async () => {
    repo.seedCustomer({ name: 'Alpha Corp', code: 'ALPHA' });
    repo.seedCustomer({ name: 'Beta Systems', code: 'BETA' });
    repo.seedCustomer({ name: 'Gamma Global', code: 'GAMMA' });

    // List all
    const resAll = await client.request('/api/admin/customers');
    assert.strictEqual(resAll.status, 200);
    const bodyAll = await resAll.json();
    assert.strictEqual(bodyAll.data.length, 3);

    // Search by name
    const resSearch = await client.request('/api/admin/customers?search=beta');
    assert.strictEqual(resSearch.status, 200);
    const bodySearch = await resSearch.json();
    assert.strictEqual(bodySearch.data.length, 1);
    assert.strictEqual(bodySearch.data[0].code, 'BETA');
  });

  test('6. PATCH /api/admin/customers/:id updates customer name and status (activate/deactivate)', async () => {
    const cust = repo.seedCustomer({ name: 'Initial Name', code: 'INIT', status: 'active' });

    // Deactivate customer
    const resDeact = await client.request(`/api/admin/customers/${cust.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'inactive' }),
    });
    assert.strictEqual(resDeact.status, 200);
    const bodyDeact = await resDeact.json();
    assert.strictEqual(bodyDeact.data.status, 'inactive');

    // Reactivate customer
    const resAct = await client.request(`/api/admin/customers/${cust.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active', name: 'Updated Name' }),
    });
    assert.strictEqual(resAct.status, 200);
    const bodyAct = await resAct.json();
    assert.strictEqual(bodyAct.data.status, 'active');
    assert.strictEqual(bodyAct.data.name, 'Updated Name');
  });

  test('7. POST /api/admin/customers/:customerId/branches creates branch under customer', async () => {
    const cust = repo.seedCustomer({ name: 'Apex Corp', code: 'APEX' });

    const res = await client.request(`/api/admin/customers/${cust.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_code: 'BR-01',
        name: 'Riyadh Main Office',
        city: 'Riyadh',
        country: 'SA',
        is_active: true,
      }),
    });

    assert.strictEqual(res.status, 201);
    const body = await res.json();
    assert.strictEqual(body.status, 'ok');
    assert.ok(body.data.id);
    assert.strictEqual(body.data.customer_id, cust.id);
    assert.strictEqual(body.data.branch_code, 'BR-01');
    assert.strictEqual(body.data.name, 'Riyadh Main Office');
    assert.strictEqual(body.data.is_active, true);
  });

  test('8. POST /api/admin/customers/:customerId/branches rejects duplicate branch code with HTTP 409', async () => {
    const cust = repo.seedCustomer({ name: 'Apex Corp', code: 'APEX' });
    repo.seedBranch({ customer_id: cust.id, branch_code: 'BR-01', name: 'Branch 1' });

    const res = await client.request(`/api/admin/customers/${cust.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_code: 'br-01', // case-insensitive match under same customer
        name: 'Duplicate Branch',
      }),
    });

    assert.strictEqual(res.status, 409);
    const body = await res.json();
    assert.strictEqual(body.error.code, 'DUPLICATE_BRANCH_CODE');
  });

  test('9. Same branch code allowed across different customers', async () => {
    const cust1 = repo.seedCustomer({ name: 'Customer One', code: 'C1' });
    const cust2 = repo.seedCustomer({ name: 'Customer Two', code: 'C2' });

    // Branch 01 under Cust 1
    const res1 = await client.request(`/api/admin/customers/${cust1.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch_code: '01', name: 'Branch 01 for C1' }),
    });
    assert.strictEqual(res1.status, 201);

    // Branch 01 under Cust 2 should succeed!
    const res2 = await client.request(`/api/admin/customers/${cust2.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch_code: '01', name: 'Branch 01 for C2' }),
    });
    assert.strictEqual(res2.status, 201);
  });

  test('10. POST /api/admin/customers/:customerId/branches returns 404 for nonexistent customer', async () => {
    const res = await client.request('/api/admin/customers/00000000-0000-0000-0000-000000000000/branches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch_code: 'BR-99', name: 'Ghost Branch' }),
    });
    assert.strictEqual(res.status, 404);
    const body = await res.json();
    assert.strictEqual(body.error.code, 'CUSTOMER_NOT_FOUND');
  });

  test('11. PATCH /api/admin/branches/:id updates branch and toggles is_active', async () => {
    const cust = repo.seedCustomer({ name: 'Apex Corp', code: 'APEX' });
    const branch = repo.seedBranch({ customer_id: cust.id, branch_code: 'BR-01', name: 'Initial Branch', is_active: true });

    // Deactivate branch
    const resDeact = await client.request(`/api/admin/branches/${branch.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: false }),
    });
    assert.strictEqual(resDeact.status, 200);
    const bodyDeact = await resDeact.json();
    assert.strictEqual(bodyDeact.data.is_active, false);

    // Reactivate and rename
    const resAct = await client.request(`/api/admin/branches/${branch.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: true, name: 'Main Branch Updated' }),
    });
    assert.strictEqual(resAct.status, 200);
    const bodyAct = await resAct.json();
    assert.strictEqual(bodyAct.data.is_active, true);
    assert.strictEqual(bodyAct.data.name, 'Main Branch Updated');
  });

  test('12. Enforces ADMIN_AUTH_TOKEN: rejects missing or invalid credentials', async () => {
    // Create client configured with strict adminAuthToken
    const authRepo = new MemoryAgentRepository();
    const authedClient = await createTestClient(
      { nodeEnv: 'test', adminAuthToken: 'super-secret-admin-key' },
      { agentRepository: authRepo }
    );

    try {
      // 1. Missing credentials -> 401
      const resUnauth = await authedClient.request('/api/admin/customers');
      assert.strictEqual(resUnauth.status, 401);

      // 2. Wrong token -> 403
      const resForbidden = await authedClient.request('/api/admin/customers', {
        headers: { Authorization: 'Bearer wrong-key' },
      });
      assert.strictEqual(resForbidden.status, 403);

      // 3. Valid Bearer token -> 200
      const resSuccessBearer = await authedClient.request('/api/admin/customers', {
        headers: { Authorization: 'Bearer super-secret-admin-key' },
      });
      assert.strictEqual(resSuccessBearer.status, 200);

      // 4. Valid X-Admin-Token header -> 200
      const resSuccessHeader = await authedClient.request('/api/admin/customers', {
        headers: { 'X-Admin-Token': 'super-secret-admin-key' },
      });
      assert.strictEqual(resSuccessHeader.status, 200);
    } finally {
      await authedClient.close();
    }
  });

  test('13. Verifies pilot data structure: Customer Qasim / 343 and Branch IT / 01', async () => {
    // Seed exact pilot data to verify schema mapping
    const qasim = repo.seedCustomer({
      name: 'Qasim',
      code: '343',
      status: 'active',
    });
    const itBranch = repo.seedBranch({
      customer_id: qasim.id,
      branch_code: '01',
      name: 'IT',
      city: 'Riyadh',
      country: 'SA',
      is_active: true,
    });

    // Query customer details with branches
    const res = await client.request(`/api/admin/customers/${qasim.id}`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();

    assert.strictEqual(body.data.name, 'Qasim');
    assert.strictEqual(body.data.code, '343');
    assert.strictEqual(body.data.status, 'active');
    assert.strictEqual(body.data.branches.length, 1);
    assert.strictEqual(body.data.branches[0].branch_code, '01');
    assert.strictEqual(body.data.branches[0].name, 'IT');
    assert.strictEqual(body.data.branches[0].is_active, true);
    assert.strictEqual(body.data.branches[0].customer_id, qasim.id);
  });
});
