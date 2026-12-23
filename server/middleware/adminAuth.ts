/**
 * Central Control Plane API — Admin Authentication & Authorization Middleware
 * 
 * Protects customer and branch management administrative endpoints.
 * Verifies credentials via Bearer tokens or X-Admin-Token headers using constant-time comparisons.
 * Guarantees zero credential leakage in error messages or logs.
 */

import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { ServerConfig } from '../config/index.js';
import { ApiError } from './errorHandler.js';

export interface AuthenticatedAdminContext {
  authenticated: boolean;
  authMethod: 'bearer' | 'header' | 'unauthenticated_dev';
}

declare global {
  namespace Express {
    interface Request {
      admin?: AuthenticatedAdminContext;
    }
  }
}

/**
 * Extracts admin authentication token from Bearer header or X-Admin-Token.
 */
export function extractAdminToken(req: Request): { token?: string; method?: 'bearer' | 'header' } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return { token, method: 'bearer' };
    }
  }

  const secretHeader = req.headers['x-admin-token'] as string | undefined;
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
 * Creates administrative authentication middleware.
 */
export function createAdminAuthMiddleware(config: ServerConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const { token, method } = extractAdminToken(req);

    // If adminAuthToken is configured on the server, enforce strict token check
    if (config.adminAuthToken && config.adminAuthToken.trim().length > 0) {
      if (!token) {
        return next(
          ApiError.unauthorized('Admin authentication credentials required (Bearer token or X-Admin-Token)')
        );
      }

      if (!secureCompare(token, config.adminAuthToken)) {
        return next(
          ApiError.forbidden('Admin authentication failed: invalid credentials')
        );
      }

      req.admin = {
        authenticated: true,
        authMethod: method || 'bearer',
      };
      return next();
    }

    // In development mode where no token is configured: allow with audit flag
    req.admin = {
      authenticated: Boolean(token),
      authMethod: method || 'unauthenticated_dev',
    };
    return next();
  };
}
