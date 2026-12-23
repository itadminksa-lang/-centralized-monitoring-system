/**
 * Central Control Plane API — Health Endpoint
 * 
 * GET /api/health
 * 
 * Provides an unauthenticated, safe liveness and operational check.
 * Strictly avoids exposing database passwords, connection strings,
 * environment secrets, or internal filesystem paths.
 */

import { Router, Request, Response } from 'express';
import { ServerConfig } from '../config/index.js';

export function createHealthRouter(config: ServerConfig): Router {
  const router = Router();
  const startTime = Date.now();

  router.get('/health', (_req: Request, res: Response) => {
    const uptimeSeconds = Math.round(((Date.now() - startTime) / 1000) * 10) / 10;

    res.status(200).json({
      status: 'ok',
      version: config.apiVersion,
      environment: config.nodeEnv,
      timestamp: new Date().toISOString(),
      uptime_seconds: uptimeSeconds,
    });
  });

  return router;
}
