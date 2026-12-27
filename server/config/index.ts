/**
 * Central Control Plane API — Server Configuration
 * 
 * Manages environment variables with strict defaults, type validation,
 * and secret sanitization to prevent sensitive data exposure.
 */

export interface ServerConfig {
  /** Port the server listens on (default: 3000) */
  port: number;
  /** Host to bind the server to (default: 0.0.0.0) */
  host: string;
  /** Node environment (development, production, test) */
  nodeEnv: string;
  /** Base API route prefix (default: /api) */
  apiPrefix: string;
  /** API version identifier */
  apiVersion: string;
  /** Allowed origins for CORS */
  corsAllowedOrigins: string[];
  /** Maximum JSON request body size (default: 1mb) */
  maxRequestBodySize: string;
  /** Request timeout in milliseconds (default: 15000ms) */
  requestTimeoutMs: number;
  /** Optional Supabase URL for backend use (server-only) */
  supabaseUrl?: string;
  /** Optional RLS-scoped Supabase public anon key for client realtime */
  supabaseAnonKey?: string;
  /** Optional Supabase service role key (server-only, never sent to client) */
  supabaseServiceRoleKey?: string;
  /** Optional agent authentication token for Bearer / X-Agent-Secret validation */
  agentAuthToken?: string;
  /** Optional admin authentication token for Bearer / X-Admin-Token validation */
  adminAuthToken?: string;
}

/**
 * Parses and validates server configuration from environment variables.
 */
export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const nodeEnv = env.NODE_ENV || 'development';
  const rawPort = env.PORT || '3000';
  const port = parseInt(rawPort, 10);
  if (isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT environment variable: ${rawPort}`);
  }

  const host = env.HOST || '0.0.0.0';
  const apiPrefix = '/api';
  const apiVersion = '1.0.0';

  // Parse CORS origins: comma-separated string or default local origins
  let corsAllowedOrigins: string[] = [];
  if (env.CORS_ALLOWED_ORIGINS) {
    corsAllowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
      .map(origin => origin.trim())
      .filter(origin => origin.length > 0);
  } else {
    // Sensible local development defaults + live deployed platform origin (Render / APP_URL)
    const defaultOrigins = new Set<string>([
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]);
    for (const candidate of [env.APP_URL, env.RENDER_EXTERNAL_URL]) {
      if (!candidate) continue;
      try {
        const parsed = new URL(candidate.trim());
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          defaultOrigins.add(`${parsed.protocol}//${parsed.host}`);
        }
      } catch {
        // Ignore invalid URL env values
      }
    }
    corsAllowedOrigins = Array.from(defaultOrigins);
  }

  // Production / default JSON request body limit is consistently 1 MB (1048576 bytes or '1mb')
  const DEFAULT_MAX_REQUEST_BODY_SIZE = '1048576'; // 1 MB (1048576 bytes)
  const rawBodySize = env.MAX_REQUEST_BODY_SIZE?.trim();
  const maxRequestBodySize = rawBodySize && rawBodySize.length > 0 ? rawBodySize : DEFAULT_MAX_REQUEST_BODY_SIZE;
  const rawTimeout = env.REQUEST_TIMEOUT_MS || '15000';
  const requestTimeoutMs = parseInt(rawTimeout, 10);

  return {
    port,
    host,
    nodeEnv,
    apiPrefix,
    apiVersion,
    corsAllowedOrigins,
    maxRequestBodySize,
    requestTimeoutMs: isNaN(requestTimeoutMs) ? 15000 : requestTimeoutMs,
    supabaseUrl: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
    supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    agentAuthToken: env.AGENT_AUTH_TOKEN,
    adminAuthToken: env.ADMIN_AUTH_TOKEN,
  };
}

/**
 * Returns a sanitized view of configuration suitable for logging or diagnostics.
 * Redacts any database passwords, service role keys, or sensitive credentials.
 */
export function getSanitizedConfig(config: ServerConfig): Record<string, unknown> {
  return {
    port: config.port,
    host: config.host,
    nodeEnv: config.nodeEnv,
    apiPrefix: config.apiPrefix,
    apiVersion: config.apiVersion,
    corsAllowedOrigins: config.corsAllowedOrigins,
    maxRequestBodySize: config.maxRequestBodySize,
    requestTimeoutMs: config.requestTimeoutMs,
    hasSupabaseUrl: Boolean(config.supabaseUrl),
    hasSupabaseAnonKey: Boolean(config.supabaseAnonKey),
    hasSupabaseServiceRoleKey: Boolean(config.supabaseServiceRoleKey),
    hasAgentAuthToken: Boolean(config.agentAuthToken),
    hasAdminAuthToken: Boolean(config.adminAuthToken),
  };
}
