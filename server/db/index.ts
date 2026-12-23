/**
 * Central Control Plane API — Database Access Layer
 * 
 * Provides lazy-initialized PostgreSQL connection pooling using 'pg'.
 * Ensures zero credential leakage, strict parameterization, and safe error handling.
 */

import fs from 'fs';
import pg from 'pg';
const { Pool } = pg;

let poolInstance: pg.Pool | null = null;

export interface QueryResult<T = any> {
  rows: T[];
  rowCount: number | null;
}

/**
 * Returns true if database connection configuration is available.
 */
export function isDatabaseConfigured(): boolean {
  const dbUrl = process.env.SUPABASE_DB_URL;
  return Boolean(dbUrl && dbUrl.trim().length > 0);
}

/**
 * Lazily gets or creates the PostgreSQL connection pool.
 */
export function getDbPool(): pg.Pool {
  if (poolInstance) {
    return poolInstance;
  }

  const connectionString = process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    throw new Error('Database connection URL (SUPABASE_DB_URL) is not configured.');
  }

  try {
    const u = new URL(connectionString);
    const password = process.env.SUPABASE_DB_PASSWORD || u.password || '';

    // Production TLS certificate verification. Supports custom CA certificates
    // via SUPABASE_DB_CA_CERT, DATABASE_CA_CERT, or file path references.
    const caCert = process.env.SUPABASE_DB_CA_CERT || process.env.DATABASE_CA_CERT;
    const caCertPath = process.env.SUPABASE_DB_CA_PATH || process.env.DATABASE_CA_PATH;
    let ca: string | undefined = undefined;
    if (caCert && caCert.trim().length > 0) {
      ca = caCert;
    } else if (caCertPath && fs.existsSync(caCertPath)) {
      ca = fs.readFileSync(caCertPath, 'utf8');
    }

    poolInstance = new Pool({
      host: u.hostname,
      port: parseInt(u.port || '5432', 10),
      user: u.username || 'postgres',
      password: password,
      database: u.pathname ? u.pathname.replace(/^\//, '') : 'postgres',
      ssl: {
        rejectUnauthorized: true,
        ...(ca ? { ca } : {}),
      },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });

    poolInstance.on('error', (err) => {
      // Log sanitized error without passwords or connection string
      console.error('[DB POOL ERROR] Unexpected client error:', err.message);
    });

    return poolInstance;
  } catch (err: any) {
    throw new Error(`Failed to initialize database pool: ${err.message || 'invalid configuration'}`);
  }
}

/**
 * Sets a custom pool instance (useful for testing and dependency injection).
 */
export function setDbPool(pool: pg.Pool | null): void {
  poolInstance = pool;
}

/**
 * Executes a parameterized SQL query safely using the connection pool.
 */
export async function executeQuery<T = any>(
  text: string,
  params: any[] = []
): Promise<QueryResult<T>> {
  const pool = getDbPool();
  try {
    const res = await pool.query(text, params);
    return {
      rows: res.rows,
      rowCount: res.rowCount,
    };
  } catch (err: any) {
    // Sanitize any database errors to prevent leaking connection strings or credentials
    const safeError = new Error(`Database operation failed: ${err.code || 'UNKNOWN_ERROR'}`);
    (safeError as any).dbCode = err.code;
    (safeError as any).originalMessage = err.message;
    throw safeError;
  }
}

/**
 * Gracefully closes the connection pool.
 */
export async function closeDbPool(): Promise<void> {
  if (poolInstance) {
    const p = poolInstance;
    poolInstance = null;
    await p.end();
  }
}
