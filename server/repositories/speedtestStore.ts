/**
 * Central Control Plane API — Persistent Live Speedtest & Ping Telemetry Store
 *
 * Persists real agent & probe latency/throughput measurements per branch to disk
 * (`.data/speedtest-telemetry.json`) and optionally syncs with PostgreSQL
 * (`branch_speedtest_telemetry` + `branch_speedtest_logs`) via `supabaseOpsSync`.
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { supabaseOpsSync, SpeedTelemetryRecord } from '../db/supabaseOpsSync.js';

export type { SpeedTelemetryRecord };

export interface SpeedtestStoreOptions {
  persistToDisk?: boolean;
  dataFilePath?: string;
}

const MAX_TELEMETRY_BRANCHES = 500;
const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_DATA_FILE = path.join(DEFAULT_DATA_DIR, 'speedtest-telemetry.json');

export class SpeedtestStore {
  private telemetryMap = new Map<string, SpeedTelemetryRecord>();
  private persistToDisk: boolean;
  private dataFilePath: string;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: SpeedtestStoreOptions = {}) {
    const isTest = process.env.NODE_ENV === 'test';
    this.persistToDisk = options.persistToDisk ?? !isTest;
    this.dataFilePath = options.dataFilePath
      ? path.resolve(options.dataFilePath)
      : DEFAULT_DATA_FILE;
  }

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (this.persistToDisk) {
        try {
          const raw = await fs.readFile(this.dataFilePath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.branches)) {
            for (const rec of parsed.branches as SpeedTelemetryRecord[]) {
              if (rec && typeof rec.branch_code === 'string' && rec.branch_code.trim()) {
                this.telemetryMap.set(rec.branch_code.trim().toUpperCase(), { ...rec });
              }
            }
          }
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[SpeedtestStore] Failed loading telemetry cache:', err?.message);
          }
        }

        const remoteRows = await supabaseOpsSync.loadSpeedTelemetry();
        if (remoteRows && remoteRows.length > 0) {
          for (const rec of remoteRows) {
            if (!rec?.branch_code) continue;
            const code = rec.branch_code.trim().toUpperCase();
            const existing = this.telemetryMap.get(code);
            if (!existing || new Date(rec.received_at).getTime() > new Date(existing.received_at).getTime()) {
              this.telemetryMap.set(code, { ...rec, branch_code: code });
            }
          }
        }
      }
      this.initialized = true;
    })();

    return this.initPromise;
  }

  private async saveToDisk(): Promise<void> {
    if (!this.persistToDisk) return;
    const payload = {
      updated_at: new Date().toISOString(),
      branches: Array.from(this.telemetryMap.values()),
    };

    this.writeQueue = this.writeQueue
      .then(async () => {
        const dir = path.dirname(this.dataFilePath);
        await fs.mkdir(dir, { recursive: true });
        const tmpPath = `${this.dataFilePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
        await fs.rename(tmpPath, this.dataFilePath);
      })
      .catch((err) => {
        console.error('[SpeedtestStore] Failed writing telemetry to disk:', err);
      });

    await this.writeQueue;
  }

  public async recordTelemetry(record: SpeedTelemetryRecord): Promise<SpeedTelemetryRecord> {
    await this.ensureInitialized();
    const code = record.branch_code.trim().toUpperCase();
    const existing = this.telemetryMap.get(code);

    const merged: SpeedTelemetryRecord = {
      branch_code: code,
      latency_ms: record.latency_ms ?? existing?.latency_ms,
      download_mbps: record.download_mbps ?? existing?.download_mbps,
      upload_mbps: record.upload_mbps ?? existing?.upload_mbps,
      jitter_ms: record.jitter_ms ?? existing?.jitter_ms,
      packet_loss: record.packet_loss ?? existing?.packet_loss,
      isp: record.isp ?? existing?.isp,
      status: record.status ?? existing?.status,
      hostname: record.hostname ?? existing?.hostname,
      received_at: record.received_at || new Date().toISOString(),
    };

    if (!this.telemetryMap.has(code) && this.telemetryMap.size >= MAX_TELEMETRY_BRANCHES) {
      const oldestKey = this.telemetryMap.keys().next().value;
      if (oldestKey) this.telemetryMap.delete(oldestKey);
    }

    this.telemetryMap.set(code, merged);
    await this.saveToDisk();
    if (this.persistToDisk) {
      void supabaseOpsSync.saveSpeedTelemetry(merged);
    }
    return { ...merged };
  }

  public async getLatestForBranch(branchCode: string): Promise<SpeedTelemetryRecord | null> {
    await this.ensureInitialized();
    const found = this.telemetryMap.get(branchCode.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  public async listAll(branchCodeFilter?: string): Promise<SpeedTelemetryRecord[]> {
    await this.ensureInitialized();
    let list = Array.from(this.telemetryMap.values());
    if (branchCodeFilter) {
      const target = branchCodeFilter.trim().toUpperCase();
      list = list.filter((r) => r.branch_code === target);
    }
    return list
      .map((r) => ({ ...r }))
      .sort((a, b) => new Date(b.received_at).getTime() - new Date(a.received_at).getTime());
  }

  public async getTelemetryMap(): Promise<Map<string, SpeedTelemetryRecord>> {
    await this.ensureInitialized();
    const out = new Map<string, SpeedTelemetryRecord>();
    for (const [k, v] of this.telemetryMap.entries()) {
      out.set(k, { ...v });
    }
    return out;
  }
}

let singletonSpeedtestStore: SpeedtestStore | null = null;

export function getSpeedtestStore(): SpeedtestStore {
  if (!singletonSpeedtestStore) {
    singletonSpeedtestStore = new SpeedtestStore();
  }
  return singletonSpeedtestStore;
}
