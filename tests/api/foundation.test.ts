/**
 * Phase 3 Part 1 — Central Control Plane API Foundation Tests
 * 
 * Validates the core API infrastructure:
 * 1. GET /api/health -> 200 OK
 * 2. Health response schema & safety (no leaked secrets)
 * 3. Unknown route -> 404 NOT_FOUND
 * 4. Malformed JSON -> 400 MALFORMED_JSON
 * 5. Oversized JSON -> 413 PAYLOAD_TOO_LARGE
 * 6. Unexpected error -> 500 without stack trace / SQL leak
 * 7. Secrets / Authorization token sanitization & redaction
 * 8. CORS preflight and origin verification
 * 9. Security headers (X-Powered-By disabled, X-Request-ID present)
 */

import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createTestClient } from './testHelper.js';
import { sanitizeLogData } from '../../server/middleware/logging.js';
import { getSanitizedConfig, loadServerConfig } from '../../server/config/index.js';
import { ApiError } from '../../server/middleware/errorHandler.js';
import { Application, Request, Response, NextFunction } from 'express';
import http from 'http';
import { AddressInfo } from 'net';

describe('Central Control Plane API Foundation', () => {
  test('1. GET /api/health returns HTTP 200 with valid JSON schema', async () => {
    const client = await createTestClient();
    try {
      const res = await client.request('/api/health');
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers.get('content-type')?.includes('application/json'), true);

      const body = await res.json();
      assert.strictEqual(body.status, 'ok');
      assert.strictEqual(body.version, '1.0.0');
      assert.strictEqual(body.environment, 'test');
      assert.ok(typeof body.timestamp === 'string');
      assert.ok(typeof body.uptime_seconds === 'number');

      // Verify no sensitive keys exist in health payload
      const serialized = JSON.stringify(body);
      assert.strictEqual(serialized.includes('password'), false);
      assert.strictEqual(serialized.includes('secret'), false);
      assert.strictEqual(serialized.includes('token'), false);
      assert.strictEqual(serialized.includes('postgres'), false);
    } finally {
      await client.close();
    }
  });

  test('2. Unauthenticated request to /api/health succeeds (no auth required yet)', async () => {
    const client = await createTestClient();
    try {
      const res = await client.request('/api/health');
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.status, 'ok');
    } finally {
      await client.close();
    }
  });

  test('3. Unknown route returns HTTP 404 with structured error', async () => {
    const client = await createTestClient();
    try {
      const res = await client.request('/api/non_existent_endpoint');
      assert.strictEqual(res.status, 404);
      const body = await res.json();

      assert.ok(body.error);
      assert.strictEqual(body.error.code, 'NOT_FOUND');
      assert.ok(body.error.message.includes('Cannot GET /api/non_existent_endpoint'));
    } finally {
      await client.close();
    }
  });

  test('4. Malformed JSON payload returns HTTP 400 MALFORMED_JSON', async () => {
    const client = await createTestClient();
    try {
      const res = await client.request('/api/health', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: '{"invalid": json missing quote}',
      });

      assert.strictEqual(res.status, 400);
      const body = await res.json();
      assert.ok(body.error);
      assert.strictEqual(body.error.code, 'MALFORMED_JSON');
      assert.ok(body.error.message.includes('Malformed JSON syntax'));
    } finally {
      await client.close();
    }
  });

  test('5. Oversized JSON body returns HTTP 413 PAYLOAD_TOO_LARGE', async () => {
    // Configured with 10kb limit in testHelper
    const client = await createTestClient({ maxRequestBodySize: '1kb' });
    try {
      const largeObject = { data: 'x'.repeat(2048) }; // > 1kb
      const res = await client.request('/api/health', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(largeObject),
      });

      assert.strictEqual(res.status, 413);
      const body = await res.json();
      assert.ok(body.error);
      assert.strictEqual(body.error.code, 'PAYLOAD_TOO_LARGE');
    } finally {
      await client.close();
    }
  });

  test('6. Unexpected server error returns safe 500 error without leaking stack or secrets', async () => {
    const client = await createTestClient(
      { nodeEnv: 'production' },
      (router) => {
        router.get('/test-fault', (_req: Request, _res: Response, next: NextFunction) => {
          next(new Error('FATAL: Database connection to postgresql://admin:super_secret_pw@db.internal failed'));
        });
      }
    );

    try {
      const res = await client.request('/api/test-fault');
      assert.strictEqual(res.status, 500);

      const body = await res.json();
      assert.ok(body.error);
      assert.strictEqual(body.error.code, 'INTERNAL_SERVER_ERROR');
      // In production mode, generic safe message is returned
      assert.strictEqual(body.error.message, 'An unexpected internal server error occurred');

      const serialized = JSON.stringify(body);
      assert.strictEqual(serialized.includes('super_secret_pw'), false);
      assert.strictEqual(serialized.includes('postgresql://'), false);
      assert.strictEqual(serialized.includes('stack'), false);
    } finally {
      await client.close();
    }
  });

  test('7. Structured logger sanitizes sensitive tokens, passwords, and secrets', () => {
    const rawData = {
      authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.token',
      cookie: 'session_id=secret123',
      normalField: 'safe_value',
      dbPassword: 'super_secret_db_password',
      apiKey: 'api-key-value',
      nested: {
        agentSecret: 'agent_secret_token_value',
        branchCode: 'BR-001',
      },
    };

    const sanitized = sanitizeLogData(rawData) as any;
    assert.strictEqual(sanitized.authorization, '[REDACTED]');
    assert.strictEqual(sanitized.cookie, '[REDACTED]');
    assert.strictEqual(sanitized.dbPassword, '[REDACTED]');
    assert.strictEqual(sanitized.apiKey, '[REDACTED]');
    assert.strictEqual(sanitized.nested.agentSecret, '[REDACTED]');
    assert.strictEqual(sanitized.normalField, 'safe_value');
    assert.strictEqual(sanitized.nested.branchCode, 'BR-001');
  });

  test('8. Configuration sanitization masks service role keys and secrets', () => {
    const config = loadServerConfig({
      PORT: '3000',
      NODE_ENV: 'production',
      SUPABASE_SERVICE_ROLE_KEY: 'secret_service_role_key_here',
      SUPABASE_URL: 'https://xyz.supabase.co',
    });

    const sanitized = getSanitizedConfig(config);
    assert.strictEqual(sanitized.port, 3000);
    assert.strictEqual(sanitized.hasSupabaseServiceRoleKey, true);
    assert.strictEqual('supabaseServiceRoleKey' in sanitized, false);
  });

  test('9. Safe CORS: Whitelisted origin receives CORS headers and OPTIONS preflight succeeds', async () => {
    const client = await createTestClient({
      corsAllowedOrigins: ['http://trusted-client.com'],
    });

    try {
      // Preflight OPTIONS
      const optionsRes = await client.request('/api/health', {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://trusted-client.com',
          'Access-Control-Request-Method': 'GET',
        },
      });
      assert.strictEqual(optionsRes.status, 204);
      assert.strictEqual(optionsRes.headers.get('access-control-allow-origin'), 'http://trusted-client.com');

      // Regular GET from allowed origin
      const getRes = await client.request('/api/health', {
        headers: {
          Origin: 'http://trusted-client.com',
        },
      });
      assert.strictEqual(getRes.status, 200);
      assert.strictEqual(getRes.headers.get('access-control-allow-origin'), 'http://trusted-client.com');

      // GET from untrusted origin does not receive Access-Control-Allow-Origin
      const untrustedRes = await client.request('/api/health', {
        headers: {
          Origin: 'http://malicious-site.com',
        },
      });
      assert.strictEqual(untrustedRes.status, 200);
      assert.strictEqual(untrustedRes.headers.get('access-control-allow-origin'), null);
    } finally {
      await client.close();
    }
  });

  test('10. Security headers: X-Powered-By is disabled and X-Request-ID is propagated', async () => {
    const client = await createTestClient();
    try {
      const res = await client.request('/api/health');
      assert.strictEqual(res.headers.get('x-powered-by'), null);
      assert.ok(res.headers.get('x-request-id'));

      // Custom incoming request ID is preserved
      const customRes = await client.request('/api/health', {
        headers: {
          'X-Request-ID': 'custom-tracking-id-12345',
        },
      });
      assert.strictEqual(customRes.headers.get('x-request-id'), 'custom-tracking-id-12345');
    } finally {
      await client.close();
    }
  });
});
