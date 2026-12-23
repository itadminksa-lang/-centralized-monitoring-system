/**
 * Pilot Data Provisioning Script
 * 
 * Safely and idempotently provisions the mandatory pre-pilot records:
 * - Customer: Name: "Qasim", Code: "343"
 * - Branch: Name: "IT", Code: "01" (associated with Customer Qasim)
 * 
 * Guarantees:
 * - Idempotency: Does not create duplicates if records already exist.
 * - Zero artificial telemetry: Never creates printers, agents, telemetry, or alarm records.
 */

import dotenv from 'dotenv';
import { loadServerConfig } from '../server/config/index.js';
import { getAgentRepository } from '../server/repositories/index.js';

dotenv.config();

export async function provisionPilotRecords(): Promise<{
  customer: { id: string; name: string; code: string; isNew: boolean };
  branch: { id: string; name: string; branch_code: string; isNew: boolean };
}> {
  const config = loadServerConfig();
  const repo = getAgentRepository(config);

  // 1. Check or create Customer Qasim (Code: 343)
  let customer = await repo.findCustomerByCode('343');
  let customerIsNew = false;

  if (!customer) {
    customer = await repo.createCustomer({
      name: 'Qasim',
      code: '343',
      status: 'active',
    });
    customerIsNew = true;
    console.log(`[PILOT PROVISIONING] Created Customer: '${customer.name}' (${customer.code}), ID: ${customer.id}`);
  } else {
    console.log(`[PILOT PROVISIONING] Customer already exists: '${customer.name}' (${customer.code}), ID: ${customer.id}`);
  }

  // 2. Check or create Branch IT (Code: 01)
  let branch = await repo.findBranchByCustomerAndCode(customer.id, '01');
  let branchIsNew = false;

  if (!branch) {
    branch = await repo.createBranch({
      customer_id: customer.id,
      name: 'IT',
      branch_code: '01',
      city: 'Riyadh',
      country: 'SA',
      is_active: true,
    });
    branchIsNew = true;
    console.log(`[PILOT PROVISIONING] Created Branch: '${branch.name}' (${branch.branch_code}) for Customer '${customer.name}', ID: ${branch.id}`);
  } else {
    console.log(`[PILOT PROVISIONING] Branch already exists: '${branch.name}' (${branch.branch_code}) for Customer '${customer.name}', ID: ${branch.id}`);
  }

  return {
    customer: { id: customer.id, name: customer.name, code: customer.code, isNew: customerIsNew },
    branch: { id: branch.id, name: branch.name, branch_code: branch.branch_code, isNew: branchIsNew },
  };
}

// Allow direct CLI execution: npx tsx scripts/provision_pilot_records.ts
if (process.argv[1]?.endsWith('provision_pilot_records.ts') || process.argv[1]?.endsWith('provision_pilot_records.js')) {
  provisionPilotRecords()
    .then((res) => {
      console.log('[PILOT PROVISIONING] Complete successfully.');
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('[PILOT PROVISIONING] Failed:', err);
      process.exit(1);
    });
}
