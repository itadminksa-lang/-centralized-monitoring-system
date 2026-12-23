/**
 * Test Utilities for Control Plane API
 * 
 * Provides an isolated in-memory HTTP harness with ephemeral port assignment.
 */

import http from 'http';
import { AddressInfo } from 'net';
import { Application, Router } from 'express';
import { createApp, AppOptions } from '../../server/app.js';
import { ServerConfig } from '../../server/config/index.js';

export interface TestClient {
  baseUrl: string;
  server: http.Server;
  close: () => Promise<void>;
  request: (
    path: string,
    options?: {
      method?: string;
      headers?: Record<string, string>;
      body?: string | Buffer;
    }
  ) => Promise<{
    status: number;
    headers: Headers;
    json: () => Promise<any>;
    text: () => Promise<string>;
  }>;
}

export async function createTestClient(
  configOrOptions?: Partial<ServerConfig>,
  optionsOrRoutes?: AppOptions | ((router: Router) => void)
): Promise<TestClient> {
  const app = createApp(
    {
      nodeEnv: 'test',
      maxRequestBodySize: '10kb',
      requestTimeoutMs: 2000,
      ...(configOrOptions as Partial<ServerConfig>),
    },
    optionsOrRoutes
  );

  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const close = (): Promise<void> => {
    return new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  };

  const request = async (
    path: string,
    options: {
      method?: string;
      headers?: Record<string, string>;
      body?: string | Uint8Array;
    } = {}
  ) => {
    const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: options.headers,
      body: options.body as any,
    });

    return {
      status: response.status,
      headers: response.headers,
      json: () => response.json(),
      text: () => response.text(),
    };
  };

  return {
    baseUrl,
    server,
    close,
    request,
  };
}
