/**
 * Central Control Plane API — Two-Way Agent Command Queue Store
 *
 * File-backed + in-memory queue for dispatching remote operations (spooler restart,
 * branch speedtest, diagnostics collection) to branch Windows agents on their next
 * authenticated check-in, and recording real execution output / exit codes.
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { AgentCommandType } from '../../shared/validation.js';
import { supabaseOpsSync } from '../db/supabaseOpsSync.js';

export type AgentCommandStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface AgentCommandRecord {
  id: string;
  agent_uuid?: string | null;
  branch_code: string;
  printer_id?: string | null;
  printer_name?: string | null;
  hostname?: string | null;
  command_type: AgentCommandType;
  payload?: Record<string, unknown>;
  status: AgentCommandStatus;
  requested_by: string;
  requested_at: string;
  claimed_at?: string | null;
  completed_at?: string | null;
  exit_code?: number | null;
  stdout?: string | null;
  error_message?: string | null;
}

export interface AgentCommandStoreOptions {
  persistToDisk?: boolean;
  dataFilePath?: string;
}

const MAX_COMMAND_HISTORY = 500;
const DEFAULT_DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_DATA_FILE = path.join(DEFAULT_DATA_DIR, 'agent-commands.json');

export class AgentCommandStore {
  private commands: AgentCommandRecord[] = [];
  private persistToDisk: boolean;
  private dataFilePath: string;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: AgentCommandStoreOptions = {}) {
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
          if (Array.isArray(parsed?.commands)) {
            this.commands = parsed.commands.slice(0, MAX_COMMAND_HISTORY);
          }
        } catch (err: any) {
          if (err?.code !== 'ENOENT') {
            console.warn('[AgentCommandStore] Failed to load command queue, starting fresh:', err?.message);
          }
        }

        if (this.commands.length === 0) {
          const remoteCmds = await supabaseOpsSync.loadCommands();
          if (remoteCmds && remoteCmds.length > 0) {
            this.commands = remoteCmds.slice(0, MAX_COMMAND_HISTORY);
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
      commands: this.commands.slice(0, MAX_COMMAND_HISTORY),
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
        console.error('[AgentCommandStore] Failed writing queue to disk:', err);
      });

    await this.writeQueue;
  }

  public async enqueueCommand(input: {
    agent_uuid?: string | null;
    branch_code: string;
    printer_id?: string | null;
    printer_name?: string | null;
    hostname?: string | null;
    command_type: AgentCommandType;
    payload?: Record<string, unknown>;
    requested_by?: string;
  }): Promise<AgentCommandRecord> {
    await this.ensureInitialized();

    const record: AgentCommandRecord = {
      id: `cmd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      agent_uuid: input.agent_uuid || null,
      branch_code: input.branch_code.trim().toUpperCase(),
      printer_id: input.printer_id || null,
      printer_name: input.printer_name || null,
      hostname: input.hostname || null,
      command_type: input.command_type,
      payload: input.payload || {},
      status: 'queued',
      requested_by: input.requested_by?.trim() || 'Operations Console',
      requested_at: new Date().toISOString(),
      claimed_at: null,
      completed_at: null,
      exit_code: null,
      stdout: null,
      error_message: null,
    };

    this.commands = [record, ...this.commands].slice(0, MAX_COMMAND_HISTORY);
    await this.saveToDisk();
    if (this.persistToDisk) {
      void supabaseOpsSync.upsertCommand(record);
    }
    return { ...record };
  }

  public async claimPendingCommands(params: {
    agent_uuid?: string;
    branch_code: string;
    limit?: number;
  }): Promise<AgentCommandRecord[]> {
    await this.ensureInitialized();

    const normBranch = params.branch_code.trim().toUpperCase();
    const limit = Math.min(Math.max(params.limit || 5, 1), 20);
    const claimed: AgentCommandRecord[] = [];
    const now = new Date().toISOString();

    for (let i = this.commands.length - 1; i >= 0; i -= 1) {
      if (claimed.length >= limit) break;
      const cmd = this.commands[i];
      if (cmd.status !== 'queued') continue;

      const branchMatches = cmd.branch_code.toUpperCase() === normBranch;
      const agentMatches =
        !cmd.agent_uuid ||
        !params.agent_uuid ||
        cmd.agent_uuid.toLowerCase() === params.agent_uuid.toLowerCase();

      if (branchMatches && agentMatches) {
        const updated: AgentCommandRecord = {
          ...cmd,
          status: 'running',
          claimed_at: now,
          agent_uuid: cmd.agent_uuid || params.agent_uuid || null,
        };
        this.commands[i] = updated;
        claimed.push({ ...updated });
      }
    }

    if (claimed.length > 0) {
      await this.saveToDisk();
      if (this.persistToDisk) {
        for (const cmd of claimed) {
          void supabaseOpsSync.upsertCommand(cmd);
        }
      }
    }

    return claimed;
  }

  public async completeCommand(
    commandId: string,
    result: {
      status: 'completed' | 'failed';
      exit_code?: number;
      stdout?: string;
      error_message?: string;
    }
  ): Promise<AgentCommandRecord | null> {
    await this.ensureInitialized();

    const idx = this.commands.findIndex((c) => c.id === commandId);
    if (idx === -1) return null;

    const current = this.commands[idx];
    const updated: AgentCommandRecord = {
      ...current,
      status: result.status,
      completed_at: new Date().toISOString(),
      exit_code: typeof result.exit_code === 'number' ? result.exit_code : result.status === 'completed' ? 0 : 1,
      stdout: typeof result.stdout === 'string' ? result.stdout.slice(0, 4000) : current.stdout,
      error_message:
        typeof result.error_message === 'string'
          ? result.error_message.slice(0, 1000)
          : current.error_message,
    };

    this.commands[idx] = updated;
    await this.saveToDisk();
    if (this.persistToDisk) {
      void supabaseOpsSync.upsertCommand(updated);
    }
    return { ...updated };
  }

  public async getCommandById(commandId: string): Promise<AgentCommandRecord | null> {
    await this.ensureInitialized();
    const found = this.commands.find((c) => c.id === commandId);
    return found ? { ...found } : null;
  }

  public async listRecentCommands(options?: {
    branch_code?: string;
    limit?: number;
  }): Promise<AgentCommandRecord[]> {
    await this.ensureInitialized();
    const limit = Math.min(Math.max(options?.limit || 30, 1), 100);
    let list = this.commands;
    if (options?.branch_code) {
      const target = options.branch_code.trim().toUpperCase();
      list = list.filter((c) => c.branch_code.toUpperCase() === target);
    }
    return list.slice(0, limit).map((c) => ({ ...c }));
  }
}

let singletonCommandStore: AgentCommandStore | null = null;

export function getAgentCommandStore(): AgentCommandStore {
  if (!singletonCommandStore) {
    singletonCommandStore = new AgentCommandStore();
  }
  return singletonCommandStore;
}
