/**
 * Central Control Plane API — Agent Authentication Middleware
 * 
 * Verifies inbound agent communication credentials via Bearer tokens
 * or X-Agent-Secret headers using constant-time comparisons.
 * Guarantees zero credential leakage in error messages or logs.
 */

import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { ServerConfig } from '../config/index.js';
import { ApiError } from './errorHandler.js';

export interface AuthenticatedAgentContext {
  authenticated: boolean;
  agentUuid?: string;
  authMethod: 'bearer' | 'header' | 'unauthenticated_dev';
}

declare global {
  namespace Express {
    interface Request {
      agent?: AuthenticatedAgentContext;
    }
  }
}

/**
 * Extracts authentication token from Bearer header or X-Agent-Secret.
 */
export function extractAgentToken(req: Request): { token?: string; method?: 'bearer' | 'header' } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return { token, method: 'bearer' };
    }
  }

  const secretHeader = req.headers['x-agent-secret'] as string | undefined;
  if (secretHeader && secretHeader.trim()) {
    return { token: secretHeader.trim(), method: 'header' };
  }

  return {};
}

/**
 * Constant-time string comparison to prevent timing attacks.
 */
function secureCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');

  if (bufA.length !== bufB.length) {
    // Perform dummy comparison to keep constant timing
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }

  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Securely hashes an authentication token using SHA-256 for persistent comparison.
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf-8').digest('hex');
}

/**
 * Creates authentication middleware for agent endpoints.
 */
export function createAgentAuthMiddleware(config: ServerConfig) {
  const expectedToken = config.agentAuthToken?.trim();

  return (req: Request, _res: Response, next: NextFunction): void => {
    const { token, method } = extractAgentToken(req);
    const agentUuidHeader = req.headers['x-agent-uuid'] as string | undefined;

    // If an agentAuthToken is configured on the control plane, enforcement is mandatory
    if (expectedToken) {
      if (!token) {
        return next(
          ApiError.unauthorized('Agent authentication credentials required (Bearer token or X-Agent-Secret)')
        );
      }

      if (!secureCompare(token, expectedToken)) {
        return next(
          ApiError.forbidden('Agent authentication failed: invalid credentials')
        );
      }

      req.agent = {
        authenticated: true,
        agentUuid: agentUuidHeader,
        authMethod: method || 'bearer',
      };
      return next();
    }

    // If no agentAuthToken is configured in development/test environment
    req.agent = {
      authenticated: Boolean(token),
      agentUuid: agentUuidHeader,
      authMethod: method || 'unauthenticated_dev',
    };
    next();
  };
}
