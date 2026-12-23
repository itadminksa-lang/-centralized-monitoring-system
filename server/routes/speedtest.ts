/**
 * Central Control Plane API — Live Speedtest & Ping Engine
 *
 * Provides CORS-friendly, zero-cache network throughput probes and
 * persistent branch speed/latency telemetry backed by SpeedtestStore,
 * automatically synchronizing live metrics into BranchNetworkStore.
 */

import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { ServerConfig } from '../config/index.js';
import { createAgentAuthMiddleware } from '../middleware/agentAuth.js';
import { SpeedtestStore, SpeedTelemetryRecord, getSpeedtestStore } from '../repositories/speedtestStore.js';
import { BranchNetworkStore } from '../repositories/branchNetworkStore.js';

const MAX_UPLOAD_BYTES = 16 * 1024 * 1024; // 16 MB
const BRANCH_CODE_REGEX = /^[A-Za-z0-9_-]{1,32}$/;

function toFiniteNumber(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.min(Math.max(val, min), max);
}

function toSafeShortString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : undefined;
}

export interface SpeedtestRouterOptions {
  speedtestStore?: SpeedtestStore;
  branchNetworkStore?: BranchNetworkStore;
}

export function createSpeedtestRouter(
  config?: ServerConfig,
  options?: SpeedtestRouterOptions
): Router {
  const router = Router();
  const agentAuth = config ? createAgentAuthMiddleware(config) : null;
  const speedtestStore =
    options?.speedtestStore ||
    (config?.nodeEnv === 'test' ? new SpeedtestStore({ persistToDisk: false }) : getSpeedtestStore());
  const branchNetworkStore = options?.branchNetworkStore;

  // 1. High-precision ping endpoint
  router.get('/ping', (_req: Request, res: Response) => {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.status(200).json({
      status: 'ok',
      pong: true,
      timestamp: Date.now(),
    });
  });

  // 2. Real Download Chunk (Uncompressible random bytes)
  router.get('/chunk', (req: Request, res: Response) => {
    const rawBytes = parseInt(req.query.bytes as string, 10);
    // Allow between 256KB and 8MB per chunk
    const bytes = Math.min(Math.max(isNaN(rawBytes) ? 1048576 : rawBytes, 262144), 8388608);

    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': bytes.toString(),
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });

    const buffer = crypto.randomBytes(bytes);
    res.send(buffer);
  });

  // 3. Real Upload Speed Endpoint (capped at 16 MB, raw stream)
  router.post('/upload', (req: Request, res: Response) => {
    const startTime = Date.now();
    const contentLengthHeader = Number(req.headers['content-length']);
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_UPLOAD_BYTES) {
      res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Upload probe exceeds maximum allowed size of 16MB.',
        },
      });
      req.resume();
      return;
    }

    let receivedBytes = 0;
    let finished = false;

    const finalizeSuccess = (bytes: number) => {
      if (finished || res.headersSent) return;
      finished = true;
      const durationSeconds = Math.max((Date.now() - startTime) / 1000, 0.01);
      const mbps = +(((bytes * 8) / (durationSeconds * 1000000))).toFixed(2);

      res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      });
      res.status(200).json({
        status: 'ok',
        receivedBytes: bytes,
        durationSeconds,
        uploadMbps: mbps,
      });
    };

    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > MAX_UPLOAD_BYTES) {
        return res.status(413).json({
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: 'Upload probe exceeds maximum allowed size of 16MB.',
          },
        });
      }
      return finalizeSuccess(req.body.length);
    }

    if (req.readableEnded) {
      return finalizeSuccess(0);
    }

    req.on('data', (chunk: Buffer) => {
      if (finished) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_UPLOAD_BYTES) {
        finished = true;
        if (!res.headersSent) {
          res.status(413).json({
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Upload probe exceeds maximum allowed size of 16MB.',
            },
          });
        }
        req.destroy();
      }
    });

    req.on('end', () => {
      finalizeSuccess(receivedBytes);
    });

    req.on('aborted', () => {
      finished = true;
    });

    req.on('error', () => {
      if (!finished && !res.headersSent) {
        finished = true;
        res.status(400).json({
          error: {
            code: 'UPLOAD_STREAM_ERROR',
            message: 'Upload probe stream interrupted.',
          },
        });
      }
    });

    req.resume();
  });

  const handleTelemetryPost = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const payload = req.body;
      const rawCode = typeof payload?.branch_code === 'string' ? payload.branch_code.trim().toUpperCase() : '';
      if (!rawCode || !BRANCH_CODE_REGEX.test(rawCode)) {
        return res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Valid branch_code (1-32 alphanumeric, hyphen, underscore) is required.',
          },
        });
      }

      const rawLatency = payload?.latency_ms ?? payload?.ping_ms;
      const record: SpeedTelemetryRecord = {
        branch_code: rawCode,
        latency_ms: toFiniteNumber(rawLatency, 0, 60_000),
        download_mbps: toFiniteNumber(payload?.download_mbps, 0, 100_000),
        upload_mbps: toFiniteNumber(payload?.upload_mbps, 0, 100_000),
        jitter_ms: toFiniteNumber(payload?.jitter_ms, 0, 10_000),
        packet_loss: toFiniteNumber(payload?.packet_loss, 0, 100),
        isp: toSafeShortString(payload?.isp, 100),
        status: toSafeShortString(payload?.status, 32),
        hostname: toSafeShortString(payload?.hostname, 128),
        received_at: new Date().toISOString(),
      };

      const saved = await speedtestStore.recordTelemetry(record);
      if (branchNetworkStore) {
        await branchNetworkStore.applyTelemetryUpdate(rawCode, saved);
      }

      return res.status(200).json({
        status: 'ok',
        recorded: true,
        branch_code: rawCode,
        telemetry: saved,
      });
    } catch (err) {
      next(err);
    }
  };

  // 4. Ingest Branch Telemetry (Agent-authenticated when AGENT_AUTH_TOKEN is configured)
  if (agentAuth) {
    router.post('/telemetry', agentAuth, handleTelemetryPost);
  } else {
    router.post('/telemetry', handleTelemetryPost);
  }

  // 5. Query Latest Telemetry for all or specific branch
  router.get('/telemetry', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const branchCode = typeof req.query.branch_code === 'string' ? req.query.branch_code.trim() : undefined;
      const records = await speedtestStore.listAll(branchCode);
      res.status(200).json({
        status: 'ok',
        count: records.length,
        branches: records,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
