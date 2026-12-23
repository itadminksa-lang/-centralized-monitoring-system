/**
 * Central Control Plane API & Application Host
 * 
 * Top-level entry point integrating the Express API foundation with Vite SPA middleware.
 */

import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { createApp, loadServerConfig } from './server/index.js';

// Load environment variables from .env if present
dotenv.config();

export async function startServer() {
  const config = loadServerConfig();
  const app = createApp(config);

  // Vite development middleware vs production static file serving
  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(config.port, config.host, () => {
    console.log(
      `[Control Plane API] Server running at http://${config.host}:${config.port} (env: ${config.nodeEnv})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`[Control Plane API] Received ${signal}, closing server...`);
    server.close(() => {
      console.log('[Control Plane API] Server closed cleanly.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
}

// Start server unless executed in a test runner
if (process.env.NODE_ENV !== 'test') {
  startServer().catch(err => {
    console.error('[Control Plane API] Fatal startup error:', err);
    process.exit(1);
  });
}
