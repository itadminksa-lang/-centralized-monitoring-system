/**
 * Central Control Plane API — Request Limits & Timeout Middleware
 * 
 * Enforces body size restrictions and timeout boundaries to protect the API process.
 */

import { Request, Response, NextFunction } from 'express';
import { ServerConfig } from '../config/index.js';

/**
 * Attaches a request timeout handler. If the server does not finish processing
 * the request within the configured duration, aborts with a 504 Gateway Timeout.
 */
export function createTimeoutMiddleware(config: ServerConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // Set socket timeout
    req.setTimeout(config.requestTimeoutMs, () => {
      if (!res.headersSent) {
        res.status(504).json({
          error: {
            code: 'REQUEST_TIMEOUT',
            message: `Request exceeded maximum timeout of ${config.requestTimeoutMs}ms`,
          },
        });
      }
    });

    next();
  };
}
