/**
 * Central Control Plane API — Optional Supabase Operations Persistence Bridge
 *
 * Bridges operational stores (Warehouse, Branch Network, Branch IT Assets,
 * Two-Way Command Queue, and Live Speedtest Telemetry) to the PostgreSQL tables
 * defined in `supabase/migrations/20261212100000_complete_operations_tables.sql`
 * and `20261212120000_branch_assets_and_cartridge.sql` whenever `SUPABASE_URL`
 * and `SUPABASE_SERVICE_ROLE_KEY` are configured.
 *
 * Operates strictly fail-safe: if Supabase credentials are unset, or if remote
 * tables are unavailable/unreachable, stores gracefully remain on local atomic
 * `.data/*.json` persistence without crashing or blocking API requests.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { WarehouseItem, DispatchVoucher } from '../../src/types/warehouse.js';
import type { BranchNetworkRecord, CustomColumnDefinition } from '../../src/types/branchNetwork.js';
import type { BranchAssetRecord } from '../../src/types/branchAssets.js';
import type { AgentCommandRecord } from '../repositories/commandQueueStore.js';

export interface SpeedTelemetryRecord {
  branch_code: string;
  latency_ms?: number;
  download_mbps?: number;
  upload_mbps?: number;
  jitter_ms?: number;
  packet_loss?: number;
  isp?: string;
  status?: string;
  hostname?: string;
  received_at: string;
}

class SupabaseOperationsSyncBridge {
  private client: SupabaseClient | null = null;
  private checkedEnv = false;
  private remoteDisabledUntil = 0;

  private getClient(): SupabaseClient | null {
    if (process.env.NODE_ENV === 'test') return null;
    if (Date.now() < this.remoteDisabledUntil) return null;

    if (!this.checkedEnv) {
      this.checkedEnv = true;
      const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
      const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
      if (url && key) {
        try {
          this.client = createClient(url, key, {
            auth: { autoRefreshToken: false, persistSession: false },
          });
        } catch (err: any) {
          console.warn('[SupabaseOpsSync] Disabled due to client init error:', err?.message);
          this.client = null;
        }
      }
    }
    return this.client;
  }

  public isEnabled(): boolean {
    return this.getClient() !== null;
  }

  private tripCooldown(err: unknown): void {
    // Pause remote calls for 30s on connection/DNS failure to avoid request stalls
    const msg = err instanceof Error ? err.message : String(err);
    if (msg) {
      console.warn(`[SupabaseOpsSync] Remote sync paused briefly (${msg})`);
    }
    this.remoteDisabledUntil = Date.now() + 30_000;
  }

  // ---------------------------------------------------------------------------
  // WAREHOUSE SNAPSHOT SYNC
  // ---------------------------------------------------------------------------
  public async loadWarehouseSnapshot(): Promise<{
    revision: number;
    lastItemSeq: number;
    lastDispatchSeq: number;
    updated_at: string;
    items: WarehouseItem[];
    dispatches: DispatchVoucher[];
    customCategories: string[];
  } | null> {
    const db = this.getClient();
    if (!db) return null;
    try {
      const [metaRes, itemsRes, dispatchesRes, catsRes] = await Promise.all([
        db.from('warehouse_state_meta').select('*').eq('id', 1).maybeSingle(),
        db.from('warehouse_items').select('*'),
        db.from('warehouse_dispatches').select('*'),
        db.from('warehouse_categories').select('name').eq('is_default', false),
      ]);

      if (metaRes.error || itemsRes.error || dispatchesRes.error || catsRes.error) {
        return null;
      }

      const items = (itemsRes.data || []) as WarehouseItem[];
      const dispatches = (dispatchesRes.data || []) as DispatchVoucher[];
      const customCategories = (catsRes.data || []).map((c: any) => String(c.name)).filter(Boolean);
      const revision = typeof metaRes.data?.revision === 'number' ? metaRes.data.revision : 0;

      if (revision === 0 && items.length === 0 && dispatches.length === 0) {
        return null;
      }

      return {
        revision,
        lastItemSeq: typeof metaRes.data?.last_item_seq === 'number' ? metaRes.data.last_item_seq : 0,
        lastDispatchSeq: typeof metaRes.data?.last_dispatch_seq === 'number' ? metaRes.data.last_dispatch_seq : 0,
        updated_at: metaRes.data?.updated_at || new Date().toISOString(),
        items,
        dispatches,
        customCategories,
      };
    } catch (err) {
      this.tripCooldown(err);
      return null;
    }
  }

  public async saveWarehouseSnapshot(snapshot: {
    revision: number;
    lastItemSeq?: number;
    lastDispatchSeq?: number;
    updated_at: string;
    items: WarehouseItem[];
    dispatches: DispatchVoucher[];
    customCategories: string[];
  }): Promise<void> {
    const db = this.getClient();
    if (!db) return;
    try {
      if (snapshot.items.length > 0) {
        await db.from('warehouse_items').upsert(snapshot.items, { onConflict: 'id' });
      }
      if (snapshot.dispatches.length > 0) {
        await db.from('warehouse_dispatches').upsert(snapshot.dispatches, { onConflict: 'id' });
      }
      await db.from('warehouse_state_meta').upsert(
        {
          id: 1,
          revision: snapshot.revision,
          last_item_seq: snapshot.lastItemSeq ?? 0,
          last_dispatch_seq: snapshot.lastDispatchSeq ?? 0,
          updated_at: snapshot.updated_at,
        },
        { onConflict: 'id' }
      );
      if (snapshot.customCategories.length > 0) {
        await db.from('warehouse_categories').upsert(
          snapshot.customCategories.map((name) => ({ name, is_default: false })),
          { onConflict: 'name' }
        );
      }
    } catch (err) {
      this.tripCooldown(err);
    }
  }

  // ---------------------------------------------------------------------------
  // BRANCH NETWORK & COLUMNS SYNC
  // ---------------------------------------------------------------------------
  public async loadBranchNetworkSnapshot(): Promise<{
    branches: BranchNetworkRecord[];
    columns: CustomColumnDefinition[];
  } | null> {
    const db = this.getClient();
    if (!db) return null;
    try {
      const [brRes, colRes] = await Promise.all([
        db.from('branch_network_records').select('*'),
        db.from('branch_network_columns').select('*').order('sort_order', { ascending: true }),
      ]);
      if (brRes.error || colRes.error) return null;
      const branches = (brRes.data || []) as BranchNetworkRecord[];
      const columns = (colRes.data || []).map((c: any) => ({
        id: c.id,
        label: c.label,
        type: c.type,
        visible: Boolean(c.visible),
        isCustom: Boolean(c.is_custom),
        width: c.width || undefined,
        defaultValue: c.default_value || undefined,
      })) as CustomColumnDefinition[];

      if (branches.length === 0 && columns.length === 0) return null;
      return { branches, columns };
    } catch (err) {
      this.tripCooldown(err);
      return null;
    }
  }

  public async saveBranchNetworkSnapshot(snapshot: {
    branches: BranchNetworkRecord[];
    columns: CustomColumnDefinition[];
  }): Promise<void> {
    const db = this.getClient();
    if (!db) return;
    try {
      if (snapshot.branches.length > 0) {
        const rows = snapshot.branches.map((b) => ({
          id: b.id,
          branch_code: b.branch_code,
          name: b.name,
          city: b.city,
          district: b.district || '',
          address: b.address || '',
          google_maps_url: b.google_maps_url || '',
          sim_number: b.sim_number || '',
          sim_serial: b.sim_serial || '',
          service_number: b.service_number || '',
          router_model: b.router_model,
          operator: b.operator,
          vendor: b.vendor,
          status: b.status,
          ping_ms: b.ping_ms ?? null,
          download_mbps: b.download_mbps ?? null,
          upload_mbps: b.upload_mbps ?? null,
          packet_loss: b.packet_loss ?? null,
          last_checked: b.last_checked ?? null,
          notes: b.notes ?? null,
          custom_fields: b.custom_fields || {},
        }));
        await db.from('branch_network_records').upsert(rows, { onConflict: 'id' });
      }
      if (snapshot.columns.length > 0) {
        const colRows = snapshot.columns.map((c, idx) => ({
          id: c.id,
          label: c.label,
          type: c.type,
          visible: c.visible,
          is_custom: Boolean(c.isCustom),
          width: c.width ?? null,
          default_value: c.defaultValue ?? null,
          sort_order: idx,
        }));
        await db.from('branch_network_columns').upsert(colRows, { onConflict: 'id' });
      }
    } catch (err) {
      this.tripCooldown(err);
    }
  }

  // ---------------------------------------------------------------------------
  // BRANCH IT ASSETS SYNC
  // ---------------------------------------------------------------------------
  public async loadBranchAssets(): Promise<BranchAssetRecord[] | null> {
    const db = this.getClient();
    if (!db) return null;
    try {
      const { data, error } = await db.from('branch_it_assets').select('*');
      if (error || !Array.isArray(data) || data.length === 0) return null;
      return data as BranchAssetRecord[];
    } catch (err) {
      this.tripCooldown(err);
      return null;
    }
  }

  public async upsertBranchAsset(record: BranchAssetRecord): Promise<void> {
    const db = this.getClient();
    if (!db) return;
    try {
      await db.from('branch_it_assets').upsert(record, { onConflict: 'branch_code' });
    } catch (err) {
      this.tripCooldown(err);
    }
  }

  // ---------------------------------------------------------------------------
  // AGENT COMMAND QUEUE SYNC
  // ---------------------------------------------------------------------------
  public async loadCommands(): Promise<AgentCommandRecord[] | null> {
    const db = this.getClient();
    if (!db) return null;
    try {
      const { data, error } = await db
        .from('agent_commands')
        .select('*')
        .order('requested_at', { ascending: false })
        .limit(200);
      if (error || !Array.isArray(data) || data.length === 0) return null;
      return data as AgentCommandRecord[];
    } catch (err) {
      this.tripCooldown(err);
      return null;
    }
  }

  public async upsertCommand(cmd: AgentCommandRecord): Promise<void> {
    const db = this.getClient();
    if (!db) return;
    try {
      await db.from('agent_commands').upsert(cmd, { onConflict: 'id' });
    } catch (err) {
      this.tripCooldown(err);
    }
  }

  // ---------------------------------------------------------------------------
  // LIVE SPEEDTEST TELEMETRY SYNC
  // ---------------------------------------------------------------------------
  public async loadSpeedTelemetry(): Promise<SpeedTelemetryRecord[] | null> {
    const db = this.getClient();
    if (!db) return null;
    try {
      const { data, error } = await db.from('branch_speedtest_telemetry').select('*');
      if (error || !Array.isArray(data) || data.length === 0) return null;
      return data as SpeedTelemetryRecord[];
    } catch (err) {
      this.tripCooldown(err);
      return null;
    }
  }

  public async saveSpeedTelemetry(record: SpeedTelemetryRecord): Promise<void> {
    const db = this.getClient();
    if (!db) return;
    try {
      await db.from('branch_speedtest_telemetry').upsert(record, { onConflict: 'branch_code' });
      await db.from('branch_speedtest_logs').insert({
        branch_code: record.branch_code,
        latency_ms: record.latency_ms ?? null,
        download_mbps: record.download_mbps ?? null,
        upload_mbps: record.upload_mbps ?? null,
        jitter_ms: record.jitter_ms ?? null,
        packet_loss: record.packet_loss ?? null,
        isp: record.isp ?? null,
        status: record.status ?? null,
        hostname: record.hostname ?? null,
        recorded_at: record.received_at,
      });
    } catch (err) {
      this.tripCooldown(err);
    }
  }
}

export const supabaseOpsSync = new SupabaseOperationsSyncBridge();
