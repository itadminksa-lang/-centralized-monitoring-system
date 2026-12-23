import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

async function executeMigrations() {
  const connectionString = process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    console.error('SUPABASE_DB_URL is missing.');
    process.exit(1);
  }

  const u = new URL(connectionString);
  const password = process.env.SUPABASE_DB_PASSWORD || u.password || '';

  // Production TLS certificate verification. Supports custom CA certs if configured.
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
    console.log('Connected to PostgreSQL database for migration execution.');

    // Migration 1: Core Printer Monitoring Schema
    const mig1Path = path.resolve(process.cwd(), 'supabase/migrations/20260920150000_core_printer_monitoring_schema.sql');
    const sql1 = fs.readFileSync(mig1Path, 'utf8');
    console.log('Applying Migration 1: 20260920150000_core_printer_monitoring_schema.sql ...');
    await client.query(sql1);
    console.log('Migration 1 applied successfully.');

    // Migration 2: Phase 1 Part 3 RLS Security Foundation
    const mig2Path = path.resolve(process.cwd(), 'supabase/migrations/20260920150500_phase1_part3_rls_security.sql');
    const sql2 = fs.readFileSync(mig2Path, 'utf8');
    console.log('Applying Migration 2: 20260920150500_phase1_part3_rls_security.sql ...');
    await client.query(sql2);
    console.log('Migration 2 applied successfully.');

    // Migration 3: Phase 3 Part 2 Monitoring Agent Registration & Token Security Extensions
    const mig3Path = path.resolve(process.cwd(), 'supabase/migrations/20260921160000_phase3_part2_agent_registration.sql');
    if (fs.existsSync(mig3Path)) {
      const sql3 = fs.readFileSync(mig3Path, 'utf8');
      console.log('Applying Migration 3: 20260921160000_phase3_part2_agent_registration.sql ...');
      await client.query(sql3);
      console.log('Migration 3 applied successfully.');
    }

    // Migration 4: Phase 3 Part 3 Telemetry Ordering & Transient Status
    const mig4Path = path.resolve(process.cwd(), 'supabase/migrations/20260922170500_phase3_part3_telemetry_ordering.sql');
    if (fs.existsSync(mig4Path)) {
      const sql4 = fs.readFileSync(mig4Path, 'utf8');
      console.log('Applying Migration 4: 20260922170500_phase3_part3_telemetry_ordering.sql ...');
      await client.query(sql4);
      console.log('Migration 4 applied successfully.');
    }

    // Migration 5: Phase 4 Part 3 Realtime RLS & Publication
    const mig5Path = path.resolve(process.cwd(), 'supabase/migrations/20260922180000_phase4_part3_realtime_rls.sql');
    if (fs.existsSync(mig5Path)) {
      const sql5 = fs.readFileSync(mig5Path, 'utf8');
      console.log('Applying Migration 5: 20260922180000_phase4_part3_realtime_rls.sql ...');
      await client.query(sql5);
      console.log('Migration 5 applied successfully.');
    }

    await client.end();
    console.log('All migrations executed successfully.');
  } catch (err: any) {
    console.error('Migration execution failed:', err.message || err);
    await client.end().catch(() => {});
    process.exit(1);
  }
}

executeMigrations();
