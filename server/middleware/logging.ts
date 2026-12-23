/**
 * Central Control Plane API — Structured Logging Middleware
 * 
 * Captures timestamp, HTTP method, route, status code, duration, and correlation ID.
 * Strictly redacts authorization tokens, secrets, credentials, and sensitive headers.
 */

import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';

// Headers that must NEVER be logged in plaintext
const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-agent-secret',
  'x-api-key',
  'x-service-role-key',
]);

export interface RequestLogContext {
  requestId: string;
  timestamp: string;
  method: string;
  url: string;
  status?: number;
  durationMs?: number;
  clientIp?: string;
  agentUuid?: string; // Prepares for future agent request correlation
}

/**
 * Redacts sensitive values from objects (headers, params, query, body).
 */
export function sanitizeLogData(data: unknown): unknown {
  if (!data || typeof data !== 'object') {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(item => sanitizeLogData(item));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    const lowerKey = key.toLowerCase();
    if (
      SENSITIVE_HEADERS.has(lowerKey) ||
      lowerKey.includes('password') ||
      lowerKey.includes('secret') ||
      lowerKey.includes('token') ||
      lowerKey.includes('key') ||
      lowerKey.includes('community')
    ) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeLogData(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/**
 * Creates structured request logger middleware.
 * Attaches X-Request-ID header and emits structured JSON-friendly logs.
 */
export function createRequestLogger(logger: (entry: RequestLogContext) => void = defaultLogger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startTime = process.hrtime.bigint();
    const requestId = (req.headers['x-request-id'] as string) || crypto.randomUUID();

    // Propagate request ID on response header
    res.setHeader('X-Request-ID', requestId);

    // Prepare context
    const logContext: RequestLogContext = {
      requestId,
      timestamp: new Date().toISOString(),
      method: req.method,
      url: req.originalUrl || req.url,
      clientIp: req.ip || req.socket.remoteAddress,
      agentUuid: (req.headers['x-agent-uuid'] as string) || undefined,
    };

    // Attach to request object for downstream use
    (req as any).logContext = logContext;

    res.on('finish', () => {
      const endTime = process.hrtime.bigint();
      const durationMs = Number(endTime - startTime) / 1_000_000;

      logContext.status = res.statusCode;
      logContext.durationMs = Math.round(durationMs * 100) / 100;

      logger(logContext);
    });

    next();
  };
}

function defaultLogger(entry: RequestLogContext): void {
  // Silent in test mode unless DEBUG is set
  if (process.env.NODE_ENV === 'test' && !process.env.DEBUG) {
    return;
  }

  const statusColor =
    (entry.status || 0) >= 500
      ? '\x1b[31m' // red
      : (entry.status || 0) >= 400
      ? '\x1b[33m' // yellow
      : '\x1b[32m'; // green
  const resetColor = '\x1b[0m';

  const correlation = entry.agentUuid ? ` [agent:${entry.agentUuid}]` : '';
  const message = `[${entry.timestamp}] [API] ${entry.method} ${entry.url} ${statusColor}${entry.status}${resetColor} (${entry.durationMs}ms) [req:${entry.requestId}]${correlation}`;

  if ((entry.status || 0) >= 500) {
    console.error(message);
  } else if ((entry.status || 0) >= 400) {
    console.warn(message);
  } else {
    console.log(message);
  }
}
