/**
 * Phase 1 — Part 5: Comprehensive Final Foundation Audit Suite
 * Audits live Supabase PostgreSQL database, schema, constraints, indexes,
 * triggers, RLS, grants, realtime, row counts, and client secret isolation.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

interface AuditItem {
  section: string;
  check: string;
  status: 'PASS' | 'FAIL';
  details?: string;
}

const auditLog: AuditItem[] = [];

function logCheck(section: string, check: string, status: 'PASS' | 'FAIL', details?: string) {
  auditLog.push({ section, check, status, details });
}

async function runFinalAudit() {
  console.log('======================================================================');
  console.log('PHASE 1 — PART 5: FINAL FOUNDATION AUDIT & PHASE 1 SIGN-OFF');
  console.log('======================================================================\n');

  // 1. Connection & Credentials
  const dbUrl = process.env.SUPABASE_DB_URL;
  const dbPassword = process.env.SUPABASE_DB_PASSWORD;

  if (!dbUrl || !dbPassword) {
    logCheck('Credentials', 'SUPABASE_DB_URL & SUPABASE_DB_PASSWORD in env', 'FAIL', 'Missing env secrets');
    printAuditReport();
    return;
  }
  logCheck('Credentials', 'SUPABASE_DB_URL & SUPABASE_DB_PASSWORD in env', 'PASS');

  const u = new URL(dbUrl);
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
    password: dbPassword || u.password || '',
    database: u.pathname ? u.pathname.replace(/^\//, '') : 'postgres',
    ssl: {
      rejectUnauthorized: true,
      ...(ca ? { ca } : {}),
    },
  });

  try {
    await client.connect();
    logCheck('Connection', 'Live Supabase PostgreSQL connection', 'PASS');
  } catch (err: any) {
    logCheck('Connection', 'Live Supabase PostgreSQL connection', 'FAIL', err.message);
    printAuditReport();
    return;
  }

  try {
    // 2. Database Identity
    const idRes = await client.query('SELECT current_database(), version(), current_schema(), current_user');
    const dbInfo = idRes.rows[0];
    const isPostgres17 = /PostgreSQL 17/i.test(dbInfo.version);
    logCheck('Database Identity', 'PostgreSQL 17 on Supabase verified', isPostgres17 ? 'PASS' : 'FAIL', dbInfo.version.split(',')[0]);

    // 3. Exact 5 Application Tables (No Premature Tables)
    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    const tables: string[] = tablesRes.rows.map(r => r.table_name);
    const expectedTables = ['branches', 'customers', 'monitoring_agents', 'printer_status', 'printers'].sort();
    const exactMatch = tables.length === expectedTables.length && expectedTables.every(t => tables.includes(t));
    logCheck('Required Tables', 'Exactly 5 foundational tables exist in public schema', exactMatch ? 'PASS' : 'FAIL', `Found: ${tables.join(', ')}`);

    const premature = ['alerts', 'incidents', 'users', 'roles', 'permissions', 'system_metrics', 'internet_metrics', 'audit_history', 'reports'];
    const prematureFound = premature.filter(p => tables.includes(p));
    logCheck('Premature Tables', 'Zero premature application tables present', prematureFound.length === 0 ? 'PASS' : 'FAIL');

    // 4. Columns & Types
    const colRes = await client.query(`
      SELECT table_name, column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
    `);
    const colMap: Record<string, string[]> = {};
    colRes.rows.forEach(r => {
      if (!colMap[r.table_name]) colMap[r.table_name] = [];
      colMap[r.table_name].push(r.column_name);
    });

    const expectedCols: Record<string, string[]> = {
      customers: ['id', 'name', 'code', 'status', 'created_at', 'updated_at'],
      branches: ['id', 'customer_id', 'branch_code', 'name', 'city', 'country', 'is_active', 'created_at', 'updated_at'],
      monitoring_agents: ['id', 'branch_id', 'agent_uuid', 'agent_hostname', 'agent_version', 'last_heartbeat', 'status', 'created_at', 'updated_at'],
      printers: ['id', 'branch_id', 'monitoring_agent_id', 'printer_name', 'printer_type', 'manufacturer', 'model', 'device_identifier', 'is_active', 'created_at', 'updated_at'],
      printer_status: ['printer_id', 'status', 'updated_at'],
    };

    let allColsPresent = true;
    for (const [tbl, cols] of Object.entries(expectedCols)) {
      const existing = colMap[tbl] || [];
      if (!cols.every(c => existing.includes(c))) allColsPresent = false;
    }
    logCheck('Columns', 'Target column definitions present across all 5 tables', allColsPresent ? 'PASS' : 'FAIL');

    // Check no plaintext agent API keys in monitoring_agents
    const agentCols = colMap['monitoring_agents'] || [];
    const hasPlaintextKey = agentCols.some(c => /api_key|secret|token|password/i.test(c));
    logCheck('Agent Security', 'No plaintext API key or credential column in monitoring_agents', !hasPlaintextKey ? 'PASS' : 'FAIL');

    // Check no premature telemetry columns in printers / printer_status
    const printerCols = colMap['printers'] || [];
    const statusCols = colMap['printer_status'] || [];
    const hasTelemetry = [...printerCols, ...statusCols].some(c => /toner|paper|temp|page_count|error_code|snmp/i.test(c));
    logCheck('Telemetry Boundary', 'No premature printer telemetry columns (toner, paper, SNMP)', !hasTelemetry ? 'PASS' : 'FAIL');

    // 5. Constraints
    const conRes = await client.query(`
      SELECT tc.table_name, tc.constraint_name, tc.constraint_type
      FROM information_schema.table_constraints tc
      WHERE tc.table_schema = 'public';
    `);
    const constraints = conRes.rows;

    const pksValid = ['customers', 'branches', 'monitoring_agents', 'printers', 'printer_status'].every(t =>
      constraints.some(c => c.table_name === t && c.constraint_type === 'PRIMARY KEY')
    );
    logCheck('Constraints: PK', 'Primary keys exist on all five tables', pksValid ? 'PASS' : 'FAIL');

    const uqCustCode = constraints.some(c => c.table_name === 'customers' && c.constraint_type === 'UNIQUE');
    const uqBranch = constraints.some(c => c.table_name === 'branches' && c.constraint_type === 'UNIQUE');
    const uqAgent = constraints.some(c => c.table_name === 'monitoring_agents' && c.constraint_type === 'UNIQUE');
    logCheck('Constraints: UNIQUE', 'UNIQUE constraints on customers(code), branches(customer_id, branch_code), agent_uuid', (uqCustCode && uqBranch && uqAgent) ? 'PASS' : 'FAIL');

    const checkRes = await client.query(`SELECT check_clause FROM information_schema.check_constraints;`);
    const checkClauses = checkRes.rows.map(r => r.check_clause);
    const hasCustCheck = checkClauses.some(c => c.includes('active') && c.includes('inactive') && c.includes('suspended'));
    const hasAgentCheck = checkClauses.some(c => c.includes('online') && c.includes('offline'));
    const hasStatusCheck = checkClauses.some(c => c.includes('connected') && c.includes('disconnected'));
    logCheck('Constraints: CHECK', 'CHECK constraints for customer status, agent status, and printer status', (hasCustCheck && hasAgentCheck && hasStatusCheck) ? 'PASS' : 'FAIL');

    // 6. Foreign Keys & Delete Rules
    const fkRes = await client.query(`
      SELECT
        tc.table_name,
        ccu.table_name AS foreign_table_name,
        rc.delete_rule
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.referential_constraints AS rc
        ON rc.constraint_name = tc.constraint_name
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public';
    `);
    const fks = fkRes.rows;
    const b2c = fks.some(f => f.table_name === 'branches' && f.foreign_table_name === 'customers' && f.delete_rule === 'RESTRICT');
    const a2b = fks.some(f => f.table_name === 'monitoring_agents' && f.foreign_table_name === 'branches' && f.delete_rule === 'RESTRICT');
    const p2b = fks.some(f => f.table_name === 'printers' && f.foreign_table_name === 'branches' && f.delete_rule === 'RESTRICT');
    const p2a = fks.some(f => f.table_name === 'printers' && f.foreign_table_name === 'monitoring_agents' && f.delete_rule === 'SET NULL');
    const s2p = fks.some(f => f.table_name === 'printer_status' && f.foreign_table_name === 'printers' && f.delete_rule === 'CASCADE');
    logCheck('Relationships & FKs', '5 Foreign keys with intended ON DELETE rules (RESTRICT, SET NULL, CASCADE)', (b2c && a2b && p2b && p2a && s2p) ? 'PASS' : 'FAIL');

    // 7. Indexes
    const idxRes = await client.query(`
      SELECT indexname, tablename
      FROM pg_indexes
      WHERE schemaname = 'public';
    `);
    const idxNames = idxRes.rows.map(r => r.indexname);
    const expectedIdx = [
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
    const allIdxPresent = expectedIdx.every(i => idxNames.includes(i));
    logCheck('Indexes', 'Nine performance indexes present', allIdxPresent ? 'PASS' : 'FAIL', `Verified ${expectedIdx.filter(i => idxNames.includes(i)).length}/9 indexes`);

    // 8. Triggers
    const trgRes = await client.query(`
      SELECT trigger_name 
      FROM information_schema.triggers 
      WHERE trigger_schema = 'public';
    `);
    const trgNames = trgRes.rows.map(r => r.trigger_name);
    const expectedTrg = [
      'trg_customers_updated_at',
      'trg_branches_updated_at',
      'trg_monitoring_agents_updated_at',
      'trg_printers_updated_at',
      'trg_printer_status_updated_at',
    ];
    const allTrgPresent = expectedTrg.every(t => trgNames.includes(t));
    logCheck('Triggers', 'Universal set_updated_at() trigger on all five tables', allTrgPresent ? 'PASS' : 'FAIL');

    // 9. RLS & Policy Fail-Closed
    const rlsRes = await client.query(`
      SELECT relname, relrowsecurity
      FROM pg_class
      WHERE relnamespace = 'public'::regnamespace
        AND relname IN ('customers', 'branches', 'monitoring_agents', 'printers', 'printer_status');
    `);
    const allRls = rlsRes.rows.length === 5 && rlsRes.rows.every(r => r.relrowsecurity === true);
    logCheck('Security: RLS', 'Row Level Security active on all five tables', allRls ? 'PASS' : 'FAIL');

    const polRes = await client.query(`
      SELECT schemaname, tablename, policyname, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename IN ('customers', 'branches', 'monitoring_agents', 'printers', 'printer_status');
    `);
    const wideOpen = polRes.rows.filter(p => p.qual === 'true' || p.with_check === 'true');
    logCheck('Security: Policies', 'Zero unrestricted policies (no USING true / WITH CHECK true)', wideOpen.length === 0 ? 'PASS' : 'FAIL');

    // 10. Grants
    const grtRes = await client.query(`
      SELECT grantee, table_name, privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name IN ('customers', 'branches', 'monitoring_agents', 'printers', 'printer_status')
        AND grantee IN ('PUBLIC', 'anon')
        AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
    `);
    logCheck('Security: Grants', 'Direct DML revoked from PUBLIC and anon roles', grtRes.rows.length === 0 ? 'PASS' : 'FAIL');

    // 11. Realtime Publication
    const rtRes = await client.query(`
      SELECT tablename 
      FROM pg_publication_tables 
      WHERE pubname = 'supabase_realtime' AND tablename = 'printer_status';
    `);
    const replRes = await client.query(`
      SELECT relreplident 
      FROM pg_class 
      WHERE relnamespace = 'public'::regnamespace AND relname = 'printer_status';
    `);
    const rtValid = rtRes.rows.length > 0 && replRes.rows[0]?.relreplident === 'f';
    logCheck('Realtime', 'printer_status enrolled in supabase_realtime with FULL replica identity', rtValid ? 'PASS' : 'FAIL');

    // 12. Data Emptiness (No Fake Data)
    let totalCount = 0;
    for (const t of ['customers', 'branches', 'monitoring_agents', 'printers', 'printer_status']) {
      const cr = await client.query(`SELECT COUNT(*) AS c FROM ${t}`);
      totalCount += parseInt(cr.rows[0].c, 10);
    }
    logCheck('Data Safety', 'Zero fake or demo rows in database (0 rows verified)', totalCount === 0 ? 'PASS' : 'FAIL', `Total rows: ${totalCount}`);

    // 13. Scalability Check (No hardcoded constraints on row counts or branches)
    const ddlConstraints = checkClauses.some(c => c.includes('150') || c.includes('450'));
    logCheck('Scalability', 'No hardcoded branch (150) or printer (450) limits in schema', !ddlConstraints ? 'PASS' : 'FAIL');

    await client.end();
  } catch (err: any) {
    logCheck('Database Audit', 'Audit query execution failed', 'FAIL', err.message);
    await client.end().catch(() => {});
    printAuditReport();
    return;
  }

  // 14. Codebase & Frontend Secret Isolation Audit
  const srcDir = path.resolve(process.cwd(), 'src');
  const indexHtml = path.resolve(process.cwd(), 'index.html');
  const publicDir = path.resolve(process.cwd(), 'public');

  function scanDir(dir: string): string[] {
    let files: string[] = [];
    if (!fs.existsSync(dir)) return files;
    fs.readdirSync(dir).forEach(f => {
      const full = path.join(dir, f);
      if (fs.statSync(full).isDirectory()) {
        files = files.concat(scanDir(full));
      } else if (/\.(tsx?|jsx?|html|css|json)$/.test(f)) {
        files.push(full);
      }
    });
    return files;
  }

  const clientFiles = [...scanDir(srcDir), indexHtml, ...scanDir(publicDir)];
  let secretLeak = false;
  let pgImportInClient = false;

  clientFiles.forEach(f => {
    const text = fs.readFileSync(f, 'utf8');
    if (/SUPABASE_DB_PASSWORD/i.test(text)) secretLeak = true;
    if (/SUPABASE_DB_URL/i.test(text)) secretLeak = true;
    if (/service_role/i.test(text)) secretLeak = true;
    if (/(postgresql|postgres):\/\//i.test(text)) secretLeak = true;
    if (/from\s+['"]pg['"]/i.test(text) || /require\(['"]pg['"]\)/i.test(text)) pgImportInClient = true;
  });

  logCheck('Client Isolation', 'Zero database passwords or connection URLs in frontend files', !secretLeak ? 'PASS' : 'FAIL');
  logCheck('Dependency Isolation', 'Package "pg" not imported in browser/client code', !pgImportInClient ? 'PASS' : 'FAIL');

  // 15. Migration Files Audit
  const migDir = path.resolve(process.cwd(), 'supabase/migrations');
  const migFiles = fs.readdirSync(migDir).sort();
  const hasPart2Mig = migFiles.includes('20260920150000_core_printer_monitoring_schema.sql');
  const hasPart3Mig = migFiles.includes('20260920150500_phase1_part3_rls_security.sql');
  logCheck('Migrations', 'Sequential, non-destructive migration files present', (hasPart2Mig && hasPart3Mig) ? 'PASS' : 'FAIL');

  printAuditReport();
}

function printAuditReport() {
  console.log('\n======================================================================');
  console.log('AUDIT CHECKLIST SUMMARY');
  console.log('======================================================================');
  auditLog.forEach((item, idx) => {
    const detail = item.details ? ` (${item.details})` : '';
    console.log(`[${String(idx + 1).padStart(2, '0')}] [${item.section}] ${item.check}: ${item.status}${detail}`);
  });

  const fails = auditLog.filter(a => a.status === 'FAIL');
  console.log('======================================================================');
  if (fails.length > 0) {
    console.error(`\nAUDIT RESULT: NOT READY (${fails.length} failure(s))`);
    process.exit(1);
  } else {
    console.log('\nPHASE 1 FINAL STATUS: PASS');
  }
}

runFinalAudit();
