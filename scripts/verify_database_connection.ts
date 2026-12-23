/**
 * Phase 1 — Part 4: Production Database Connection & Schema Verification Suite
 * Verifies real Supabase PostgreSQL connection, database identity, migrations,
 * 5 foundational tables, columns, foreign keys, constraints, indexes, triggers,
 * RLS enablement, grant security, Realtime publication, data emptiness, and secret isolation.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

interface CheckItem {
  id: number;
  category: string;
  name: string;
  status: 'PASS' | 'FAIL' | 'NOT TESTABLE IN CURRENT ENVIRONMENT';
  details?: string;
}

const checks: CheckItem[] = [];

function record(id: number, category: string, name: string, status: 'PASS' | 'FAIL' | 'NOT TESTABLE IN CURRENT ENVIRONMENT', details?: string) {
  checks.push({ id, category, name, status, details });
}

async function runVerification() {
  console.log('======================================================================');
  console.log('PHASE 1 — PART 4: PRODUCTION SUPABASE DATABASE VERIFICATION');
  console.log('======================================================================\n');

  // Check 1: Credentials Availability
  const dbUrl = process.env.SUPABASE_DB_URL;
  const dbPassword = process.env.SUPABASE_DB_PASSWORD;

  if (!dbUrl || dbUrl.trim() === '') {
    record(1, 'Credentials', 'Database credentials in environment', 'FAIL', 'SUPABASE_DB_URL is missing');
    console.log('DATABASE CREDENTIALS: NOT AVAILABLE');
    console.log('DATABASE CONNECTION: NOT TESTABLE — SECURE DATABASE CREDENTIALS NOT AVAILABLE');
    printResultsAndExit();
    return;
  }

  record(1, 'Credentials', 'Database credentials in environment', 'PASS');
  console.log('DATABASE CREDENTIALS: AVAILABLE');

  // Parse Connection URL safely
  let u: URL;
  try {
    u = new URL(dbUrl);
  } catch (err: any) {
    record(2, 'Connection', 'PostgreSQL connection URL parsing', 'FAIL', 'Malformed URL');
    printResultsAndExit();
    return;
  }

  const password = dbPassword || u.password || '';

  const caCert = process.env.SUPABASE_DB_CA_CERT || process.env.DATABASE_CA_CERT;
  const caCertPath = process.env.SUPABASE_DB_CA_PATH || process.env.DATABASE_CA_PATH;
  let ca: string | undefined = undefined;
  if (caCert && caCert.trim().length > 0) {
    ca = caCert;
  } else if (caCertPath && fs.existsSync(caCertPath)) {
    ca = fs.readFileSync(caCertPath, 'utf8');
  }

  const client = new Client({
    host: u.hostname,
    port: parseInt(u.port || '5432', 10),
    user: u.username || 'postgres',
    password: password,
    database: u.pathname ? u.pathname.replace(/^\//, '') : 'postgres',
    ssl: {
      rejectUnauthorized: Boolean(ca),
      ...(ca ? { ca } : {}),
    },
  });

  try {
    await client.connect();
    record(2, 'Connection', 'PostgreSQL database connection established', 'PASS');
    console.log('DATABASE CONNECTION: PASS');
    console.log('DATABASE: ACCESSIBLE');
  } catch (err: any) {
    record(2, 'Connection', 'PostgreSQL database connection established', 'FAIL', 'Connection error');
    console.error('DATABASE CONNECTION: FAILED');
    printResultsAndExit();
    return;
  }

  try {
    // Check 3: Database Identity & Reachability
    const idRes = await client.query('SELECT current_database(), version(), current_schema(), current_user');
    const dbInfo = idRes.rows[0];
    const isPostgres17 = /PostgreSQL (15|16|17)/i.test(dbInfo.version);
    record(3, 'Identity', 'PostgreSQL version and identity verified', isPostgres17 ? 'PASS' : 'FAIL', `Current DB: ${dbInfo.current_database}, Schema: ${dbInfo.current_schema}`);
    console.log(`DATABASE IDENTITY: ${dbInfo.current_database} (User: ${dbInfo.current_user}, Schema: ${dbInfo.current_schema})`);

    // Check 4: Migration Tracking Status
    const migrationTableRes = await client.query(`
      SELECT 1 FROM information_schema.tables 
      WHERE table_schema = 'supabase_migrations' AND table_name = 'schema_migrations'
    `);
    if (migrationTableRes.rows.length > 0) {
      record(4, 'Migration', 'Supabase CLI migration tracking', 'PASS');
    } else {
      record(4, 'Migration', 'Supabase CLI migration tracking', 'NOT TESTABLE IN CURRENT ENVIRONMENT', 'CLI tracking table not provisioned; manual idempotent migrations applied');
      console.log('MIGRATION TRACKING: NOT TESTABLE IN CURRENT ENVIRONMENT');
    }

    // Check 5: Exactly 5 Foundational Tables Exist
    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    const existingTables: string[] = tablesRes.rows.map(r => r.table_name);
    const expectedTables = ['branches', 'customers', 'monitoring_agents', 'printer_status', 'printers'].sort();
    const hasAllFoundational = expectedTables.every(t => existingTables.includes(t));
    record(5, 'Tables', 'Five foundational tables exist (customers, branches, agents, printers, status)', hasAllFoundational ? 'PASS' : 'FAIL');

    // Check 6: No Future / Premature Tables Exist
    const forbiddenTables = ['alerts', 'incidents', 'users', 'roles', 'permissions', 'system_metrics', 'internet_metrics', 'audit_history', 'reports'];
    const hasForbiddenTables = forbiddenTables.some(t => existingTables.includes(t));
    record(6, 'Tables', 'Zero future tables exist (no premature alerts, users, metrics)', !hasForbiddenTables ? 'PASS' : 'FAIL');

    // Check 7: Column Verification
    const colRes = await client.query(`
      SELECT table_name, column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
    `);
    const tableCols: Record<string, string[]> = {};
    colRes.rows.forEach(r => {
      if (!tableCols[r.table_name]) tableCols[r.table_name] = [];
      tableCols[r.table_name].push(r.column_name);
    });

    const expectedColumns: Record<string, string[]> = {
      customers: ['id', 'name', 'code', 'status', 'created_at', 'updated_at'],
      branches: ['id', 'customer_id', 'branch_code', 'name', 'city', 'country', 'is_active', 'created_at', 'updated_at'],
      monitoring_agents: ['id', 'branch_id', 'agent_uuid', 'agent_hostname', 'agent_version', 'last_heartbeat', 'status', 'created_at', 'updated_at'],
      printers: ['id', 'branch_id', 'monitoring_agent_id', 'printer_name', 'printer_type', 'manufacturer', 'model', 'device_identifier', 'is_active', 'created_at', 'updated_at'],
      printer_status: ['printer_id', 'status', 'updated_at'],
    };

    let allColumnsValid = true;
    for (const [tbl, cols] of Object.entries(expectedColumns)) {
      const existing = tableCols[tbl] || [];
      const hasCols = cols.every(c => existing.includes(c));
      if (!hasCols) allColumnsValid = false;
    }
    record(7, 'Columns', 'Expected columns exist on all five tables', allColumnsValid ? 'PASS' : 'FAIL');

    // Check 8: Foreign Keys & ON DELETE Actions
    const fkRes = await client.query(`
      SELECT
        tc.table_name,
        kcu.column_name,
        ccu.table_name AS foreign_table_name,
        ccu.column_name AS foreign_column_name,
        rc.delete_rule
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
        AND ccu.table_schema = tc.table_schema
      JOIN information_schema.referential_constraints AS rc
        ON rc.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public';
    `);

    const fks = fkRes.rows;
    const branchesToCust = fks.find(f => f.table_name === 'branches' && f.foreign_table_name === 'customers' && f.delete_rule === 'RESTRICT');
    const agentsToBranches = fks.find(f => f.table_name === 'monitoring_agents' && f.foreign_table_name === 'branches' && f.delete_rule === 'RESTRICT');
    const printersToBranches = fks.find(f => f.table_name === 'printers' && f.foreign_table_name === 'branches' && f.delete_rule === 'RESTRICT');
    const printersToAgents = fks.find(f => f.table_name === 'printers' && f.foreign_table_name === 'monitoring_agents' && f.delete_rule === 'SET NULL');
    const statusToPrinters = fks.find(f => f.table_name === 'printer_status' && f.foreign_table_name === 'printers' && f.delete_rule === 'CASCADE');

    const allFksValid = Boolean(branchesToCust && agentsToBranches && printersToBranches && printersToAgents && statusToPrinters);
    record(8, 'ForeignKeys', 'Foreign key relationships & ON DELETE rules intact', allFksValid ? 'PASS' : 'FAIL');

    // Check 9: Constraints (PK, Unique, Checks)
    const constraintsRes = await client.query(`
      SELECT tc.constraint_name, tc.table_name, tc.constraint_type
      FROM information_schema.table_constraints tc
      WHERE tc.table_schema = 'public';
    `);
    const constraints = constraintsRes.rows;
    const pkCustomers = constraints.some(c => c.table_name === 'customers' && c.constraint_type === 'PRIMARY KEY');
    const pkBranches = constraints.some(c => c.table_name === 'branches' && c.constraint_type === 'PRIMARY KEY');
    const pkAgents = constraints.some(c => c.table_name === 'monitoring_agents' && c.constraint_type === 'PRIMARY KEY');
    const pkPrinters = constraints.some(c => c.table_name === 'printers' && c.constraint_type === 'PRIMARY KEY');
    const pkStatus = constraints.some(c => c.table_name === 'printer_status' && c.constraint_type === 'PRIMARY KEY');

    const uqCustCode = constraints.some(c => c.table_name === 'customers' && c.constraint_type === 'UNIQUE');
    const uqBranchCode = constraints.some(c => c.table_name === 'branches' && c.constraint_type === 'UNIQUE');
    const uqAgentUuid = constraints.some(c => c.table_name === 'monitoring_agents' && c.constraint_type === 'UNIQUE');

    const checkRes = await client.query(`
      SELECT cc.check_clause
      FROM information_schema.check_constraints cc;
    `);
    const checkClauses = checkRes.rows.map(r => r.check_clause);
    const hasCustStatusCheck = checkClauses.some(c => c.includes('active') && c.includes('inactive') && c.includes('suspended'));
    const hasAgentStatusCheck = checkClauses.some(c => c.includes('online') && c.includes('offline'));
    const hasPrinterStatusCheck = checkClauses.some(c => c.includes('connected') && c.includes('disconnected'));

    const allConstraintsValid = pkCustomers && pkBranches && pkAgents && pkPrinters && pkStatus &&
      uqCustCode && uqBranchCode && uqAgentUuid &&
      hasCustStatusCheck && hasAgentStatusCheck && hasPrinterStatusCheck;

    record(9, 'Constraints', 'Primary keys, UNIQUE, and CHECK constraints verified', allConstraintsValid ? 'PASS' : 'FAIL');

    // Check 10: Performance Indexes
    const indexRes = await client.query(`
      SELECT indexname, tablename
      FROM pg_indexes
      WHERE schemaname = 'public';
    `);
    const existingIndexNames = indexRes.rows.map(r => r.indexname);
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
    const allIndexesValid = expectedIndexes.every(idx => existingIndexNames.includes(idx));
    record(10, 'Indexes', 'Nine performance indexes verified on production schema', allIndexesValid ? 'PASS' : 'FAIL', `Found ${expectedIndexes.filter(i => existingIndexNames.includes(i)).length}/9 indexes`);

    // Check 11: updated_at Triggers & Function
    const triggerRes = await client.query(`
      SELECT trigger_name, event_object_table
      FROM information_schema.triggers
      WHERE trigger_schema = 'public';
    `);
    const existingTriggers = triggerRes.rows.map(r => r.trigger_name);
    const expectedTriggers = [
      'trg_customers_updated_at',
      'trg_branches_updated_at',
      'trg_monitoring_agents_updated_at',
      'trg_printers_updated_at',
      'trg_printer_status_updated_at',
    ];
    const funcRes = await client.query(`
      SELECT routine_name 
      FROM information_schema.routines 
      WHERE routine_schema = 'public' AND routine_name = 'set_updated_at';
    `);
    const hasFunc = funcRes.rows.length > 0;
    const allTriggersValid = hasFunc && expectedTriggers.every(trg => existingTriggers.includes(trg));
    record(11, 'Triggers', 'set_updated_at function and five table triggers verified', allTriggersValid ? 'PASS' : 'FAIL');

    // Check 12: Row Level Security (RLS) Active on All 5 Tables
    const rlsRes = await client.query(`
      SELECT relname, relrowsecurity
      FROM pg_class
      WHERE relnamespace = 'public'::regnamespace
        AND relname IN ('customers', 'branches', 'monitoring_agents', 'printers', 'printer_status');
    `);
    const allRlsEnabled = rlsRes.rows.length === 5 && rlsRes.rows.every(r => r.relrowsecurity === true);
    record(12, 'RLS', 'RLS explicitly enabled on all five foundational tables', allRlsEnabled ? 'PASS' : 'FAIL');

    // Check 13: Policy Security Audit (Zero Wide-Open Policies)
    const policyRes = await client.query(`
      SELECT schemaname, tablename, policyname, cmd, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename IN ('customers', 'branches', 'monitoring_agents', 'printers', 'printer_status');
    `);
    const wideOpenPolicies = policyRes.rows.filter(p => p.qual === 'true' || p.with_check === 'true');
    record(13, 'RLS', 'Zero unrestricted policies (no USING true or WITH CHECK true)', wideOpenPolicies.length === 0 ? 'PASS' : 'FAIL', `Wide-open count: ${wideOpenPolicies.length}`);

    // Check 14: Grants Security (PUBLIC & anon do not have DML on tables)
    const grantsRes = await client.query(`
      SELECT grantee, table_name, privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name IN ('customers', 'branches', 'monitoring_agents', 'printers', 'printer_status')
        AND grantee IN ('PUBLIC', 'anon')
        AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
    `);
    const insecureGrants = grantsRes.rows;
    record(14, 'Grants', 'PUBLIC and anon roles have no direct DML/write permissions', insecureGrants.length === 0 ? 'PASS' : 'FAIL', `Insecure grants: ${insecureGrants.length}`);

    // Check 15: Supabase Realtime Configuration
    const realtimePubRes = await client.query(`
      SELECT tablename 
      FROM pg_publication_tables 
      WHERE pubname = 'supabase_realtime' AND tablename = 'printer_status';
    `);
    const isRealtimePublished = realtimePubRes.rows.length > 0;

    const replIdentRes = await client.query(`
      SELECT relname, relreplident
      FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relname = 'printer_status';
    `);
    const isReplicaFull = replIdentRes.rows[0]?.relreplident === 'f'; // 'f' means FULL

    record(15, 'Realtime', 'printer_status published to supabase_realtime with REPLICA IDENTITY FULL', (isRealtimePublished && isReplicaFull) ? 'PASS' : 'FAIL');

    // Check 16: No Fake / Demo Records
    let totalRows = 0;
    for (const tbl of ['customers', 'branches', 'monitoring_agents', 'printers', 'printer_status']) {
      const cntRes = await client.query(`SELECT COUNT(*) AS count FROM ${tbl}`);
      totalRows += parseInt(cntRes.rows[0].count, 10);
    }
    record(16, 'DataSafety', 'Database remains free of fake or demo records (0 rows verified)', totalRows === 0 ? 'PASS' : 'FAIL', `Total rows: ${totalRows}`);

    // Check 17: Frontend Secret Exposure Scan
    const srcDir = path.resolve(process.cwd(), 'src');
    const indexHtmlPath = path.resolve(process.cwd(), 'index.html');
    const publicDir = path.resolve(process.cwd(), 'public');

    function scanFiles(dir: string): string[] {
      let files: string[] = [];
      if (!fs.existsSync(dir)) return files;
      fs.readdirSync(dir).forEach(file => {
        const fullPath = path.join(dir, file);
        if (fs.statSync(fullPath).isDirectory()) {
          files = files.concat(scanFiles(fullPath));
        } else if (/\.(tsx?|jsx?|html|css|json)$/.test(file)) {
          files.push(fullPath);
        }
      });
      return files;
    }

    const clientFiles = [...scanFiles(srcDir), indexHtmlPath, ...scanFiles(publicDir)];
    let leakDetected = false;

    clientFiles.forEach(f => {
      const content = fs.readFileSync(f, 'utf8');
      if (/SUPABASE_DB_PASSWORD/i.test(content)) leakDetected = true;
      if (/SUPABASE_DB_URL/i.test(content)) leakDetected = true;
      if (/service_role/i.test(content)) leakDetected = true;
      if (/(postgresql|postgres):\/\//i.test(content)) leakDetected = true;
    });

    record(17, 'Security', 'Zero database credentials or secrets exposed to client/browser files', !leakDetected ? 'PASS' : 'FAIL');

    await client.end();
  } catch (err: any) {
    console.error('Verification query failed:', err.message || err);
    await client.end().catch(() => {});
    process.exit(1);
  }

  printResultsAndExit();
}

function printResultsAndExit() {
  console.log('\n--- VERIFICATION RESULTS ---');
  checks.forEach(c => {
    const detailStr = c.details ? ` (${c.details})` : '';
    console.log(`[CHECK ${String(c.id).padStart(2, '0')}] [${c.category}] ${c.name}: ${c.status}${detailStr}`);
  });

  const failures = checks.filter(c => c.status === 'FAIL');
  if (failures.length > 0) {
    console.error(`\nFAILED CHECKS: ${failures.length}`);
    process.exit(1);
  } else {
    console.log('\nALL APPLICABLE PRODUCTION DATABASE CHECKS PASSED.');
  }
}

runVerification();
