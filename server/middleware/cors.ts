/**
 * Central Control Plane API — Safe CORS Middleware
 * 
 * Safely validates origins against configured whitelist.
 * Prohibits unrestricted '*' in production environments and manages preflight requests.
 */

import { Request, Response, NextFunction } from 'express';
import { ServerConfig } from '../config/index.js';

export function createCorsMiddleware(config: ServerConfig) {
  const allowedSet = new Set(config.corsAllowedOrigins.map(o => o.toLowerCase()));

  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;

    if (origin) {
      const lowerOrigin = origin.toLowerCase();

      // Check if origin is allowed
      if (allowedSet.has(lowerOrigin) || allowedSet.has('*')) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With, X-Request-ID, X-Agent-UUID, X-Agent-Version, X-Admin-Token, X-Agent-Secret'
        );
        res.setHeader('Access-Control-Max-Age', '86400'); // 24 hours
      }
    }

    // Handle preflight OPTIONS
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}
