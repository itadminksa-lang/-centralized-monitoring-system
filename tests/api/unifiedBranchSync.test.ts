import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestClient } from './testHelper.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { BranchNetworkStore } from '../../server/repositories/branchNetworkStore.js';
import { BranchAssetStore } from '../../server/repositories/branchAssetStore.js';

test('Unified branch route syncs create, rename/update, close, delete, and reverse Network sync across all modules', async () => {
  const repo = new MemoryAgentRepository({ seedDefaults: true });
  const networkStore = new BranchNetworkStore({ persistToDisk: false });
  const assetStore = new BranchAssetStore({ persistToDisk: false });

  const client = await createTestClient(
    {
      nodeEnv: 'test',
      maxRequestBodySize: '1mb',
      adminAuthToken: 'unified-secret-token',
    },
    {
      agentRepository: repo,
      branchNetworkStore: networkStore,
      branchAssetStore: assetStore,
    }
  );

  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer unified-secret-token',
  };

  try {
    // Find seeded customer
    const custRes = await client.request('/api/admin/customers', { headers });
    assert.equal(custRes.status, 200);
    const customers = (await custRes.json()).data;
    assert.ok(customers.length > 0);
    const customerId = customers[0].id;

    // 1. Create branch via unified Admin route with Network options
    const createRes = await client.request(`/api/admin/customers/${customerId}/branches`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        branch_code: 'PHA-901',
        name: 'Jeddah Unified Pilot',
        city: 'Jeddah',
        country: 'SA',
        is_active: true,
        router_model: 'RUTX50',
        operator: 'STC',
        sim_number: '0559990901',
        address: 'King Abdulaziz Rd, Jeddah',
      }),
    });
    assert.equal(createRes.status, 201);
    const createJson = await createRes.json();
    const createdBranch = createJson.data;
    assert.equal(createdBranch.branch_code, 'PHA-901');
    assert.equal(createJson.synced.networkCreated, true);
    assert.equal(createJson.synced.assetsCreated, true);

    // Verify Network store & Asset store both received it automatically
    const netSnap1 = await networkStore.getSnapshot();
    const netRec1 = netSnap1.branches.find((b) => b.branch_code === 'PHA-901');
    assert.ok(netRec1);
    assert.equal(netRec1.sim_number, '0559990901');
    assert.equal(netRec1.router_model, 'RUTX50');
    assert.equal(netRec1.operator, 'STC');
    assert.equal(netRec1.custom_fields?.master_branch_id, createdBranch.id);

    const assetSnap1 = await assetStore.getSnapshot();
    const assetRec1 = assetSnap1.assets.find((a) => a.branch_code === 'PHA-901');
    assert.ok(assetRec1);
    assert.equal(assetRec1.branch_name, 'Jeddah Unified Pilot');
    assert.equal(assetRec1.city, 'Jeddah');

    // Save some IT asset counts on PHA-901 before renaming it
    const saveAssetsRes = await client.request('/api/branch-assets/branches/PHA-901', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        pcs_count: 5,
        thermometers_count: 2,
        branch_email: 'ph901@custom.sa',
      }),
    });
    assert.equal(saveAssetsRes.status, 200);

    // 2. Rename, change city, and close via unified PATCH /api/admin/branches/:id
    const patchRes = await client.request(`/api/admin/branches/${createdBranch.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        branch_code: 'PHA-902',
        name: 'Riyadh Unified Renamed',
        city: 'Riyadh',
        is_active: false,
      }),
    });
    assert.equal(patchRes.status, 200);

    const netSnap2 = await networkStore.getSnapshot();
    assert.equal(netSnap2.branches.some((b) => b.branch_code === 'PHA-901'), false);
    const netRec2 = netSnap2.branches.find((b) => b.branch_code === 'PHA-902');
    assert.ok(netRec2);
    assert.equal(netRec2.name, 'Riyadh Unified Renamed');
    assert.equal(netRec2.city, 'Riyadh');
    assert.equal(netRec2.status, 'closed');
    assert.equal(netRec2.sim_number, '0559990901'); // Preserved!

    const assetSnap2 = await assetStore.getSnapshot();
    assert.equal(assetSnap2.assets.some((a) => a.branch_code === 'PHA-901'), false);
    const assetRec2 = assetSnap2.assets.find((a) => a.branch_code === 'PHA-902');
    assert.ok(assetRec2);
    assert.equal(assetRec2.branch_name, 'Riyadh Unified Renamed');
    assert.equal(assetRec2.city, 'Riyadh');
    assert.equal(assetRec2.pcs_count, 5); // Preserved across code rename!
    assert.equal(assetRec2.thermometers_count, 2);
    assert.equal(assetRec2.branch_email, 'ph901@custom.sa');

    // 3. Delete branch via unified DELETE /api/admin/branches/:id -> cleans all 3 modules
    const delRes = await client.request(`/api/admin/branches/${createdBranch.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delRes.status, 200);

    const netSnap3 = await networkStore.getSnapshot();
    assert.equal(netSnap3.branches.some((b) => b.branch_code === 'PHA-902'), false);
    const assetSnap3 = await assetStore.getSnapshot();
    assert.equal(assetSnap3.assets.some((a) => a.branch_code === 'PHA-902'), false);

    // 4. Reverse sync: create branch in Network & SIM view -> auto-creates master Monitoring + Asset entry
    const netCreateRes = await client.request('/api/branch-network/branches', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        branch_code: 'PHA-950',
        name: 'Makkah Network First',
        city: 'Makkah',
        router_model: 'ZTE',
        operator: 'Mobily',
        sim_number: '0560000950',
        status: 'active',
      }),
    });
    assert.equal(netCreateRes.status, 201);
    const netCreated = (await netCreateRes.json()).data.branch;

    const masterFound = await repo.findBranchByCustomerAndCode(customerId, 'PHA-950');
    assert.ok(masterFound);
    assert.equal(masterFound.name, 'Makkah Network First');
    assert.equal(masterFound.city, 'Makkah');

    const assetSnap4 = await assetStore.getSnapshot();
    assert.ok(assetSnap4.assets.some((a) => a.branch_code === 'PHA-950'));

    // Patch from Network -> updates master Monitoring & Asset
    const netPatchRes = await client.request(`/api/branch-network/branches/${netCreated.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        name: 'Makkah Updated From Network',
        status: 'closed',
      }),
    });
    assert.equal(netPatchRes.status, 200);

    const masterAfterPatch = await repo.findBranchById(masterFound.id);
    assert.ok(masterAfterPatch);
    assert.equal(masterAfterPatch.name, 'Makkah Updated From Network');
    assert.equal(masterAfterPatch.is_active, false);

    // 5. Bulk import in Network & SIM -> auto-syncs to Master Monitoring + Branch IT Assets
    const importRes = await client.request('/api/branch-network/branches/import', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        replace: false,
        branches: [
          {
            branch_code: 'PHA-960',
            name: 'Dammam Bulk Import Branch',
            city: 'Dammam',
            router_model: 'FIBER',
            operator: 'STC',
            status: 'active',
          },
        ],
      }),
    });
    assert.equal(importRes.status, 200);
    const masterImported = await repo.findBranchByCustomerAndCode(customerId, 'PHA-960');
    assert.ok(masterImported);
    assert.equal(masterImported.city, 'Dammam');
    const assetSnap5 = await assetStore.getSnapshot();
    assert.ok(assetSnap5.assets.some((a) => a.branch_code === 'PHA-960'));

    // 6. Reconcile all existing master branches via POST /api/admin/sync-branches
    const syncAllRes = await client.request('/api/admin/sync-branches', {
      method: 'POST',
      headers,
    });
    assert.equal(syncAllRes.status, 200);
    const syncJson = await syncAllRes.json();
    assert.ok(syncJson.data.totalBranches >= 1);
  } finally {
    await client.close();
  }
});
