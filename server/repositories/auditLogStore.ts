/**
 * Central Control Plane API — Security & Operations Audit Log Store
 *
 * Records operator-attributed administrative, warehouse, fleet, and remote
 * diagnostic actions in a bounded atomic file log (`.data/audit-logs.json`).
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  actor_role: string;
  action: string;
  target_type: 'customer' | 'branch' | 'printer' | 'warehouse' | 'network' | 'system';
  target_id: string;
  summary: string;
}

export interface AuditLogStoreOptions {
  persistToDisk?: boolean;
  dataFilePath?: string;
}

const MAX_AUDIT_ENTRIES = 500;
const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_DATA_FILE = path.join(DEFAULT_DATA_DIR, 'audit-logs.json');

function cleanShort(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.replace(/[\r\n\t]/g, ' ').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function extractOperatorFromHeaders(headers: Record<string, unknown>): {
  actor: string;
  actor_role: string;
} {
  const rawActor = headers['x-operator-name'];
  const rawRole = headers['x-operator-role'];
  const actor = cleanShort(rawActor, 80, 'Operations Console');
  const roleCandidate = cleanShort(rawRole, 32, 'admin').toLowerCase();
  const actor_role = ['admin', 'noc', 'warehouse', 'agent'].includes(roleCandidate)
    ? roleCandidate
    : 'admin';
  return { actor, actor_role };
}

export class AuditLogStore {
  private entries: AuditLogEntry[] = [];
  private persistToDisk: boolean;
  private dataFilePath: string;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: AuditLogStoreOptions = {}) {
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
          if (Array.isArray(parsed?.entries)) {
            this.entries = parsed.entries.slice(0, MAX_AUDIT_ENTRIES);
          }
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[AuditLogStore] Failed loading audit log file:', err?.message);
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
      entries: this.entries.slice(0, MAX_AUDIT_ENTRIES),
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
        console.error('[AuditLogStore] Failed writing audit log to disk:', err);
      });

    await this.writeQueue;
  }

  public async record(input: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<AuditLogEntry> {
    await this.ensureInitialized();
    const entry: AuditLogEntry = {
      id: `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      actor: cleanShort(input.actor, 80, 'Operations Console'),
      actor_role: cleanShort(input.actor_role, 32, 'admin'),
      action: cleanShort(input.action, 80, 'ACTION'),
      target_type: input.target_type,
      target_id: cleanShort(input.target_id, 120, 'system'),
      summary: cleanShort(input.summary, 400, ''),
    };

    this.entries = [entry, ...this.entries].slice(0, MAX_AUDIT_ENTRIES);
    await this.saveToDisk();
    return { ...entry };
  }

  public async listRecent(options?: {
    limit?: number;
    target_type?: string;
  }): Promise<AuditLogEntry[]> {
    await this.ensureInitialized();
    const limit = Math.min(Math.max(options?.limit || 50, 1), 200);
    let list = this.entries;
    if (options?.target_type) {
      list = list.filter((e) => e.target_type === options.target_type);
    }
    return list.slice(0, limit).map((e) => ({ ...e }));
  }
}

let singletonAuditLogStore: AuditLogStore | null = null;

export function getAuditLogStore(): AuditLogStore {
  if (!singletonAuditLogStore) {
    singletonAuditLogStore = new AuditLogStore();
  }
  return singletonAuditLogStore;
}
