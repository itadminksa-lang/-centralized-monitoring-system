import fs from 'fs';
import path from 'path';

const migrationPath = path.resolve(process.cwd(), 'supabase/migrations/20260920150000_core_printer_monitoring_schema.sql');

if (!fs.existsSync(migrationPath)) {
  console.error(`FAIL: Migration file not found at ${migrationPath}`);
  process.exit(1);
}

const sql = fs.readFileSync(migrationPath, 'utf8');

const tests: { name: string; pass: boolean; details?: string }[] = [];

function assertTest(name: string, condition: boolean, details?: string) {
  tests.push({ name, pass: condition, details });
}

// 1. Check all 5 tables exist
const tables = ['customers', 'branches', 'monitoring_agents', 'printers', 'printer_status'];
tables.forEach(t => {
  assertTest(`Table '${t}' defined`, new RegExp(`CREATE TABLE IF NOT EXISTS ${t}\\s*\\(`, 'i').test(sql));
});

// 2. Check Primary Keys
assertTest(`customers PK UUID`, /id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/i.test(sql));
assertTest(`branches PK UUID`, /id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/i.test(sql));
assertTest(`monitoring_agents PK UUID`, /id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/i.test(sql));
assertTest(`printers PK UUID`, /id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/i.test(sql));
assertTest(`printer_status PK printer_id UUID`, /printer_id UUID PRIMARY KEY REFERENCES printers\(id\)/i.test(sql));

// 3. Foreign Keys & Delete rules
assertTest(`branches -> customers (ON DELETE RESTRICT)`, /customer_id UUID NOT NULL REFERENCES customers\(id\) ON DELETE RESTRICT/i.test(sql));
assertTest(`monitoring_agents -> branches (ON DELETE RESTRICT)`, /branch_id UUID NOT NULL REFERENCES branches\(id\) ON DELETE RESTRICT/i.test(sql));
assertTest(`printers -> branches (ON DELETE RESTRICT)`, /branch_id UUID NOT NULL REFERENCES branches\(id\) ON DELETE RESTRICT/i.test(sql));
assertTest(`printers -> monitoring_agents (ON DELETE SET NULL)`, /monitoring_agent_id UUID REFERENCES monitoring_agents\(id\) ON DELETE SET NULL/i.test(sql));
assertTest(`printer_status -> printers (ON DELETE CASCADE)`, /printer_id UUID PRIMARY KEY REFERENCES printers\(id\) ON DELETE CASCADE/i.test(sql));

// 4. Unique constraints
assertTest(`customers(code) UNIQUE`, /code VARCHAR\(64\) UNIQUE NOT NULL/i.test(sql));
assertTest(`branches UNIQUE(customer_id, branch_code)`, /CONSTRAINT uq_branches_customer_branch_code UNIQUE\s*\(customer_id,\s*branch_code\)/i.test(sql));
assertTest(`monitoring_agents(agent_uuid) UNIQUE`, /agent_uuid UUID UNIQUE NOT NULL/i.test(sql));

// 5. Check constraints for status
assertTest(
  `printer_status allows ONLY 'connected' & 'disconnected'`,
  /CHECK\s*\(\s*status IN \('connected',\s*'disconnected'\)\s*\)/i.test(sql)
);
assertTest(
  `monitoring_agents status allows 'online' & 'offline'`,
  /CHECK\s*\(\s*status IN \('online',\s*'offline'\)\s*\)/i.test(sql)
);

// 6. Triggers for updated_at
assertTest(`set_updated_at function exists`, /CREATE OR REPLACE FUNCTION set_updated_at\(\)/i.test(sql));
tables.forEach(t => {
  assertTest(`Trigger for ${t} updated_at`, new RegExp(`CREATE TRIGGER trg_${t}_updated_at`, 'i').test(sql));
});

// 7. Indexes
const expectedIndexes = [
  'idx_customers_code',
  'idx_branches_customer_id',
  'idx_branches_customer_branch_code',
  'idx_monitoring_agents_branch_id',
  'idx_monitoring_agents_agent_uuid',
  'idx_monitoring_agents_last_heartbeat',
  'idx_printers_branch_id',
  'idx_printers_monitoring_agent_id',
  'idx_printer_status_status',
];
expectedIndexes.forEach(idx => {
  assertTest(`Index '${idx}' created`, new RegExp(`CREATE INDEX IF NOT EXISTS ${idx}`, 'i').test(sql));
});

// 8. RLS enabled
tables.forEach(t => {
  assertTest(`RLS enabled on ${t}`, new RegExp(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`, 'i').test(sql));
});

// 9. Realtime Publication
assertTest(`Realtime publication configured for printer_status`, /ALTER PUBLICATION supabase_realtime ADD TABLE printer_status/i.test(sql));
assertTest(`Replica identity FULL on printer_status`, /ALTER TABLE printer_status REPLICA IDENTITY FULL;/i.test(sql));

// 10. No mock data
assertTest(`Zero INSERT statements in migration`, !/INSERT INTO/i.test(sql));

// 11. No future telemetry fields in actual SQL statements (ignoring comments)
const sqlWithoutComments = sql
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/--.*$/gm, '');

const forbiddenFields = ['toner', 'paper_status', 'page_count', 'snmp', 'alerts', 'incidents', 'system_metrics', 'internet_metrics'];
forbiddenFields.forEach(f => {
  assertTest(`No premature field/entity '${f}' in DDL`, !new RegExp(`\\b${f}\\b`, 'i').test(sqlWithoutComments));
});

console.log('--- SCHEMA VERIFICATION RESULTS ---');
let allPassed = true;
tests.forEach(t => {
  if (t.pass) {
    console.log(`[PASS] ${t.name}`);
  } else {
    console.error(`[FAIL] ${t.name} ${t.details ? `(${t.details})` : ''}`);
    allPassed = false;
  }
});

if (!allPassed) {
  process.exit(1);
} else {
  console.log(`\nALL ${tests.length} VERIFICATION CHECKS PASSED SUCCESSFULLY.`);
}
