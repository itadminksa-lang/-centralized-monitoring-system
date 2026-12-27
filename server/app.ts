/**
 * Central Control Plane API — Application Factory
 * 
 * Configures the Express application pipeline independently of the network listener
 * or Vite frontend, allowing unit and integration testing in pure memory.
 */

import express, { Application, Router } from 'express';
import { loadServerConfig, ServerConfig } from './config/index.js';
import { createCorsMiddleware } from './middleware/cors.js';
import { createRequestLogger } from './middleware/logging.js';
import { createTimeoutMiddleware } from './middleware/requestLimits.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createApiRouter, ApiRouterOptions } from './routes/index.js';
import { IAgentRepository } from './repositories/types.js';
import { AgentService } from './services/agentService.js';

export interface AppOptions extends ApiRouterOptions {
  additionalRoutes?: (router: Router) => void;
}

export function createApp(
  configOverride?: Partial<ServerConfig>,
  optionsOrRoutes?: AppOptions | ((router: Router) => void)
): Application {
  const baseConfig = loadServerConfig();
  const config: ServerConfig = { ...baseConfig, ...configOverride };

  const options: AppOptions =
    typeof optionsOrRoutes === 'function'
      ? { additionalRoutes: optionsOrRoutes }
      : optionsOrRoutes || {};

  const app = express();

  // 1. Reverse proxy & security hardening: trust first proxy hop and hide Express fingerprint
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // 2. Structured request logging
  app.use(createRequestLogger());

  // 3. Safe CORS handling
  app.use(createCorsMiddleware(config));

  // 4. Request timeout enforcement
  app.use(createTimeoutMiddleware(config));

  // 5. Body parsers with strict size limits (skip raw streaming upload probe route)
  const uploadProbePath = `${config.apiPrefix}/speedtest/upload`;
  const jsonParser = express.json({ limit: config.maxRequestBodySize });
  const urlencodedParser = express.urlencoded({ extended: false, limit: config.maxRequestBodySize });

  app.use((req, res, next) => {
    if (req.path === uploadProbePath) return next();
    return jsonParser(req, res, next);
  });
  app.use((req, res, next) => {
    if (req.path === uploadProbePath) return next();
    return urlencodedParser(req, res, next);
  });

  // 6. Mount API routes
  const apiRouter = createApiRouter(config, {
    agentRepository: options.agentRepository,
    agentService: options.agentService,
    warehouseStore: options.warehouseStore,
    branchNetworkStore: options.branchNetworkStore,
    branchAssetStore: options.branchAssetStore,
    commandQueueStore: options.commandQueueStore,
    speedtestStore: options.speedtestStore,
    auditLogStore: options.auditLogStore,
  });
  if (options.additionalRoutes) {
    options.additionalRoutes(apiRouter);
  }
  app.use(config.apiPrefix, apiRouter);

  // 7. 404 handler for unmatched API routes
  app.use(`${config.apiPrefix}/*`, notFoundHandler);

  // 8. Centralized error handling
  app.use(createErrorHandler(config));

  return app;
}
