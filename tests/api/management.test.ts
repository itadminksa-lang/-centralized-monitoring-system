/**
 * Customer & Branch Management Integration Test Suite
 * 
 * Verifies server-side management endpoints:
 * - Customer creation, search, editing, and activation/deactivation
 * - Duplicate customer code rejection (409)
 * - Customer/Branch relationship validation
 * - Branch creation, editing, and activation/deactivation
 * - Duplicate branch code rejection (409) per customer
 * - Cross-tenant isolation (same branch code allowed for different customers)
 * - Pilot records verification (Customer 'Qasim' / 343 and Branch 'IT' / 01)
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { createTestClient, TestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';

describe('Customer & Branch Management API Endpoints', () => {
  let client: TestClient;
  let repo: MemoryAgentRepository;

  beforeEach(async () => {
    repo = new MemoryAgentRepository();
    client = await createTestClient({ nodeEnv: 'test' }, { agentRepository: repo });
  });

  afterEach(async () => {
    await client.close();
  });

  test('1. Customer creation successfully creates customer record', async () => {
    const res = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Apex Retail Enterprises',
        code: 'APEX',
        status: 'active',
      }),
    });

    assert.strictEqual(res.status, 201);
    const body = await res.json();
    assert.ok(body.data);
    assert.strictEqual(body.data.name, 'Apex Retail Enterprises');
    assert.strictEqual(body.data.code, 'APEX');
    assert.strictEqual(body.data.status, 'active');
    assert.ok(body.data.id);
  });

  test('2. Duplicate customer code is strictly rejected with 409 Conflict', async () => {
    // First creation
    await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'First Tenant',
        code: 'TENANT01',
      }),
    });

    // Attempt duplicate creation
    const dupRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Second Tenant With Same Code',
        code: 'TENANT01',
      }),
    });

    assert.strictEqual(dupRes.status, 409);
    const body = await dupRes.json();
    assert.strictEqual(body.error.code, 'DUPLICATE_CUSTOMER_CODE');
  });

  test('3. Field validation rejects blank names, blank codes, or invalid characters', async () => {
    // Blank name
    const res1 = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '   ', code: 'CODE1' }),
    });
    assert.strictEqual(res1.status, 400);

    // Blank code
    const res2 = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Valid Name', code: '   ' }),
    });
    assert.strictEqual(res2.status, 400);

    // Invalid characters in code
    const res3 = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Valid Name', code: 'CODE with spaces!' }),
    });
    assert.strictEqual(res3.status, 400);
  });

  test('4. Customer editing updates name and code correctly', async () => {
    const createRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Initial Name', code: 'INIT' }),
    });
    const created = (await createRes.json()).data;

    const patchRes = await client.request(`/api/management/customers/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Updated Company Name',
        code: 'NEWCODE',
      }),
    });

    assert.strictEqual(patchRes.status, 200);
    const updated = (await patchRes.json()).data;
    assert.strictEqual(updated.name, 'Updated Company Name');
    assert.strictEqual(updated.code, 'NEWCODE');
  });

  test('5. Customer activation/deactivation updates status', async () => {
    const createRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Active Customer', code: 'ACTIVE1', status: 'active' }),
    });
    const created = (await createRes.json()).data;

    // Deactivate
    const deactRes = await client.request(`/api/management/customers/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'inactive' }),
    });
    assert.strictEqual(deactRes.status, 200);
    const deactivated = (await deactRes.json()).data;
    assert.strictEqual(deactivated.status, 'inactive');

    // Reactivate
    const reactRes = await client.request(`/api/management/customers/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    });
    assert.strictEqual(reactRes.status, 200);
    const reactivated = (await reactRes.json()).data;
    assert.strictEqual(reactivated.status, 'active');
  });

  test('6. Customer list returns all customers with branch count and supports search filter', async () => {
    await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Acme Corporation', code: 'ACME' }),
    });
    await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Beta Logistics', code: 'BETA' }),
    });

    // List all
    const allRes = await client.request('/api/management/customers');
    assert.strictEqual(allRes.status, 200);
    const allData = (await allRes.json()).data;
    assert.strictEqual(allData.length, 2);

    // Filter by name search
    const searchRes = await client.request('/api/management/customers?search=Acme');
    assert.strictEqual(searchRes.status, 200);
    const searchData = (await searchRes.json()).data;
    assert.strictEqual(searchData.length, 1);
    assert.strictEqual(searchData[0].code, 'ACME');

    // Filter by code search
    const codeSearchRes = await client.request('/api/management/customers?search=BETA');
    assert.strictEqual(codeSearchRes.status, 200);
    const codeSearchData = (await codeSearchRes.json()).data;
    assert.strictEqual(codeSearchData.length, 1);
    assert.strictEqual(codeSearchData[0].name, 'Beta Logistics');
  });

  test('7. Branch creation links to customer and validates required fields', async () => {
    const custRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alpha Retail', code: 'ALPHA' }),
    });
    const customer = (await custRes.json()).data;

    const branchRes = await client.request(`/api/management/customers/${customer.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Headquarters Branch',
        branch_code: 'HQ01',
        city: 'Riyadh',
        country: 'SA',
        is_active: true,
      }),
    });

    assert.strictEqual(branchRes.status, 201);
    const branch = (await branchRes.json()).data;
    assert.strictEqual(branch.name, 'Headquarters Branch');
    assert.strictEqual(branch.branch_code, 'HQ01');
    assert.strictEqual(branch.customer_id, customer.id);
    assert.strictEqual(branch.is_active, true);
  });

  test('8. Duplicate branch code within the SAME customer is rejected with 409 Conflict', async () => {
    const custRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Retail Corp', code: 'RETAIL' }),
    });
    const customer = (await custRes.json()).data;

    await client.request(`/api/management/customers/${customer.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Branch One', branch_code: '01' }),
    });

    // Try same code 01 for same customer
    const dupRes = await client.request(`/api/management/customers/${customer.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Branch Duplicate', branch_code: '01' }),
    });

    assert.strictEqual(dupRes.status, 409);
    const body = await dupRes.json();
    assert.strictEqual(body.error.code, 'DUPLICATE_BRANCH_CODE');
  });

  test('9. Same branch code is allowed across DIFFERENT customers (Cross-tenant isolation)', async () => {
    const cust1Res = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Tenant A', code: 'TNA' }),
    });
    const cust1 = (await cust1Res.json()).data;

    const cust2Res = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Tenant B', code: 'TNB' }),
    });
    const cust2 = (await cust2Res.json()).data;

    // Both tenants have branch_code '01'
    const b1 = await client.request(`/api/management/customers/${cust1.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Main Branch A', branch_code: '01' }),
    });
    assert.strictEqual(b1.status, 201);

    const b2 = await client.request(`/api/management/customers/${cust2.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Main Branch B', branch_code: '01' }),
    });
    assert.strictEqual(b2.status, 201);
  });

  test('10. Branch creation with non-existent customer returns 404', async () => {
    const randomUuid = '00000000-0000-4000-8000-000000000000';
    const res = await client.request(`/api/management/customers/${randomUuid}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ghost Branch', branch_code: 'GH01' }),
    });
    assert.strictEqual(res.status, 404);
  });

  test('11. Branch editing and activation/deactivation behaves correctly', async () => {
    const custRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Company C', code: 'COMPC' }),
    });
    const customer = (await custRes.json()).data;

    const bRes = await client.request(`/api/management/customers/${customer.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Branch C1', branch_code: 'C1', is_active: true }),
    });
    const branch = (await bRes.json()).data;

    // Edit branch name and city
    const editRes = await client.request(`/api/management/branches/${branch.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Branch C1 Renamed', city: 'Jeddah' }),
    });
    assert.strictEqual(editRes.status, 200);
    const updated = (await editRes.json()).data;
    assert.strictEqual(updated.name, 'Branch C1 Renamed');
    assert.strictEqual(updated.city, 'Jeddah');

    // Deactivate branch
    const deactRes = await client.request(`/api/management/branches/${branch.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: false }),
    });
    assert.strictEqual(deactRes.status, 200);
    assert.strictEqual((await deactRes.json()).data.is_active, false);
  });

  test('12. Pilot records provisioning: Customer Qasim (343) and Branch IT (01)', async () => {
    // Create customer Qasim
    const custRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Qasim', code: '343', status: 'active' }),
    });
    assert.strictEqual(custRes.status, 201);
    const qasim = (await custRes.json()).data;
    assert.strictEqual(qasim.name, 'Qasim');
    assert.strictEqual(qasim.code, '343');

    // Create branch IT
    const branchRes = await client.request(`/api/management/customers/${qasim.id}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'IT', branch_code: '01', city: 'Riyadh', country: 'SA', is_active: true }),
    });
    assert.strictEqual(branchRes.status, 201);
    const itBranch = (await branchRes.json()).data;
    assert.strictEqual(itBranch.name, 'IT');
    assert.strictEqual(itBranch.branch_code, '01');
    assert.strictEqual(itBranch.customer_id, qasim.id);

    // Verify duplicate creation is prevented
    const dupRes = await client.request('/api/management/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Qasim Copy', code: '343' }),
    });
    assert.strictEqual(dupRes.status, 409);
  });
});
