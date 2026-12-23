-- ==============================================================================
-- Migration: 20261212100000_complete_operations_tables.sql
-- Description: Complete Operations Schema for IT Warehouse, Dispatches, Branch
--              Network/SIMs, Two-Way Agent Command Queue, Speedtest Telemetry,
--              and Printer Status Audit History.
--
-- Safe & Idempotent: Includes `ADD COLUMN IF NOT EXISTS` guards for every table
-- so pre-existing partial tables upgrade cleanly without column/index errors.
-- ==============================================================================

-- 1. EXTENSIONS & UPDATED_AT TRIGGER HELPER
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ==============================================================================
-- 2. CORE TABLE ALIGNMENT & PRINTER STATUS AUDIT HISTORY
-- ==============================================================================

ALTER TABLE IF EXISTS monitoring_agents
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE IF EXISTS branches
  ADD COLUMN IF NOT EXISTS closed_reason VARCHAR(255),
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS printer_status_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  printer_id UUID NOT NULL REFERENCES printers(id) ON DELETE CASCADE,
  previous_status VARCHAR(32),
  status VARCHAR(32) NOT NULL CHECK (status IN (
    'connected', 'disconnected',
    'paper_jam', 'paper_out', 'door_open', 'toner_low', 'busy', 'printing', 'paused',
    'PAPER_JAM', 'PAPER_OUT', 'DOOR_OPEN', 'TONER_LOW', 'BUSY', 'PRINTING', 'PAUSED'
  )),
  event_timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS printer_status_events
  ADD COLUMN IF NOT EXISTS previous_status VARCHAR(32),
  ADD COLUMN IF NOT EXISTS event_timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE OR REPLACE FUNCTION log_printer_status_transition()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO printer_status_events (printer_id, previous_status, status, event_timestamp)
    VALUES (NEW.printer_id, NULL, NEW.status, COALESCE(NEW.last_event_at, NEW.updated_at, CURRENT_TIMESTAMP));
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO printer_status_events (printer_id, previous_status, status, event_timestamp)
    VALUES (NEW.printer_id, OLD.status, NEW.status, COALESCE(NEW.last_event_at, NEW.updated_at, CURRENT_TIMESTAMP));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_printer_status_audit_log ON printer_status;
CREATE TRIGGER trg_printer_status_audit_log
  AFTER INSERT OR UPDATE ON printer_status
  FOR EACH ROW
  EXECUTE FUNCTION log_printer_status_transition();

-- ==============================================================================
-- 3. BRANCH NETWORK, SIM & ROUTERS MODULE
-- ==============================================================================

CREATE TABLE IF NOT EXISTS branch_network_records (
  id VARCHAR(120) PRIMARY KEY,
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  branch_code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  city VARCHAR(80) NOT NULL DEFAULT 'Jeddah',
  district VARCHAR(120) NOT NULL DEFAULT '',
  address VARCHAR(400) NOT NULL DEFAULT '',
  google_maps_url VARCHAR(500) NOT NULL DEFAULT '',
  sim_number VARCHAR(64) NOT NULL DEFAULT '',
  sim_serial VARCHAR(100) NOT NULL DEFAULT '',
  service_number VARCHAR(100) NOT NULL DEFAULT '',
  router_model VARCHAR(32) NOT NULL DEFAULT 'ZTE'
    CHECK (router_model IN ('RUTX50', 'ZTE', 'HUAWEI', 'FIBER', 'STC', 'Mobily', 'Other')),
  operator VARCHAR(32) NOT NULL DEFAULT 'Mobily'
    CHECK (operator IN ('Mobily', 'STC', 'Zain', 'GLOBAL IT', 'FIBER')),
  vendor VARCHAR(32) NOT NULL DEFAULT 'STC'
    CHECK (vendor IN ('STC', 'Mobily', 'Global IT', 'Zain')),
  status VARCHAR(32) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'closed', 'maintenance')),
  ping_ms DOUBLE PRECISION,
  download_mbps DOUBLE PRECISION,
  upload_mbps DOUBLE PRECISION,
  packet_loss DOUBLE PRECISION,
  last_checked TIMESTAMPTZ,
  notes VARCHAR(500),
  custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS branch_network_records
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS branch_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS name VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city VARCHAR(80) NOT NULL DEFAULT 'Jeddah',
  ADD COLUMN IF NOT EXISTS district VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS address VARCHAR(400) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS google_maps_url VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sim_number VARCHAR(64) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sim_serial VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS service_number VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS router_model VARCHAR(32) NOT NULL DEFAULT 'ZTE',
  ADD COLUMN IF NOT EXISTS operator VARCHAR(32) NOT NULL DEFAULT 'Mobily',
  ADD COLUMN IF NOT EXISTS vendor VARCHAR(32) NOT NULL DEFAULT 'STC',
  ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS ping_ms DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS download_mbps DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS upload_mbps DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS packet_loss DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_checked TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS notes VARCHAR(500),
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS branch_network_columns (
  id VARCHAR(100) PRIMARY KEY,
  label VARCHAR(120) NOT NULL,
  type VARCHAR(24) NOT NULL DEFAULT 'text'
    CHECK (type IN ('text', 'number', 'date', 'badge')),
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  is_custom BOOLEAN NOT NULL DEFAULT TRUE,
  width VARCHAR(32),
  default_value VARCHAR(200),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS branch_network_columns
  ADD COLUMN IF NOT EXISTS label VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS type VARCHAR(24) NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS visible BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS width VARCHAR(32),
  ADD COLUMN IF NOT EXISTS default_value VARCHAR(200),
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- ==============================================================================
-- 4. IT WAREHOUSE & DISPATCH GATE PASS MODULE
-- ==============================================================================

CREATE TABLE IF NOT EXISTS warehouse_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS warehouse_categories
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS warehouse_items (
  id VARCHAR(100) PRIMARY KEY,
  item_code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  brand VARCHAR(100) NOT NULL DEFAULT 'Generic',
  category VARCHAR(80) NOT NULL DEFAULT 'printer',
  model VARCHAR(120) NOT NULL,
  serial_number VARCHAR(120) NOT NULL,
  condition VARCHAR(24) NOT NULL DEFAULT 'working'
    CHECK (condition IN ('working', 'faulty', 'scrap')),
  status VARCHAR(24) NOT NULL DEFAULT 'in_warehouse'
    CHECK (status IN ('in_warehouse', 'in_transit', 'delivered')),
  current_branch_id VARCHAR(100),
  current_branch_name VARCHAR(200),
  location_bin VARCHAR(120) NOT NULL DEFAULT 'Central Bin',
  added_date VARCHAR(80) NOT NULL,
  notes VARCHAR(600),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS warehouse_items
  ADD COLUMN IF NOT EXISTS item_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS name VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS brand VARCHAR(100) NOT NULL DEFAULT 'Generic',
  ADD COLUMN IF NOT EXISTS category VARCHAR(80) NOT NULL DEFAULT 'printer',
  ADD COLUMN IF NOT EXISTS model VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS serial_number VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS condition VARCHAR(24) NOT NULL DEFAULT 'working',
  ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'in_warehouse',
  ADD COLUMN IF NOT EXISTS current_branch_id VARCHAR(100),
  ADD COLUMN IF NOT EXISTS current_branch_name VARCHAR(200),
  ADD COLUMN IF NOT EXISTS location_bin VARCHAR(120) NOT NULL DEFAULT 'Central Bin',
  ADD COLUMN IF NOT EXISTS added_date VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS notes VARCHAR(600),
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS warehouse_dispatches (
  id VARCHAR(100) PRIMARY KEY,
  voucher_number VARCHAR(64) NOT NULL UNIQUE,
  destination_branch_id VARCHAR(100) NOT NULL,
  destination_branch_name VARCHAR(200) NOT NULL,
  destination_branch_city VARCHAR(100) NOT NULL DEFAULT 'Saudi Arabia',
  equipment_id VARCHAR(100) NOT NULL,
  equipment_code VARCHAR(60) NOT NULL,
  equipment_name VARCHAR(200) NOT NULL,
  equipment_category VARCHAR(80) NOT NULL,
  equipment_brand VARCHAR(100) NOT NULL,
  equipment_serial VARCHAR(120) NOT NULL,
  requested_by VARCHAR(150) NOT NULL,
  dispatched_by VARCHAR(150) NOT NULL,
  dispatched_at VARCHAR(80) NOT NULL,
  received_by VARCHAR(150),
  received_at VARCHAR(80),
  courier_or_driver VARCHAR(200) NOT NULL DEFAULT 'Internal Delivery',
  urgency VARCHAR(32) NOT NULL DEFAULT 'routine'
    CHECK (urgency IN ('routine', 'urgent', 'critical_pos_down')),
  status VARCHAR(24) NOT NULL DEFAULT 'in_transit'
    CHECK (status IN ('pending', 'in_transit', 'delivered', 'returned')),
  reason_or_ticket VARCHAR(300) NOT NULL DEFAULT 'Branch hardware replenishment',
  delivery_token VARCHAR(64),
  returned_by VARCHAR(150),
  returned_at VARCHAR(80),
  return_reason VARCHAR(300),
  notes VARCHAR(600),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS warehouse_dispatches
  ADD COLUMN IF NOT EXISTS voucher_number VARCHAR(64),
  ADD COLUMN IF NOT EXISTS destination_branch_id VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS destination_branch_name VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS destination_branch_city VARCHAR(100) NOT NULL DEFAULT 'Saudi Arabia',
  ADD COLUMN IF NOT EXISTS equipment_id VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS equipment_code VARCHAR(60) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS equipment_name VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS equipment_category VARCHAR(80) NOT NULL DEFAULT 'printer',
  ADD COLUMN IF NOT EXISTS equipment_brand VARCHAR(100) NOT NULL DEFAULT 'Generic',
  ADD COLUMN IF NOT EXISTS equipment_serial VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS requested_by VARCHAR(150) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dispatched_by VARCHAR(150) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dispatched_at VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS received_by VARCHAR(150),
  ADD COLUMN IF NOT EXISTS received_at VARCHAR(80),
  ADD COLUMN IF NOT EXISTS courier_or_driver VARCHAR(200) NOT NULL DEFAULT 'Internal Delivery',
  ADD COLUMN IF NOT EXISTS urgency VARCHAR(32) NOT NULL DEFAULT 'routine',
  ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'in_transit',
  ADD COLUMN IF NOT EXISTS reason_or_ticket VARCHAR(300) NOT NULL DEFAULT 'Branch hardware replenishment',
  ADD COLUMN IF NOT EXISTS delivery_token VARCHAR(64),
  ADD COLUMN IF NOT EXISTS returned_by VARCHAR(150),
  ADD COLUMN IF NOT EXISTS returned_at VARCHAR(80),
  ADD COLUMN IF NOT EXISTS return_reason VARCHAR(300),
  ADD COLUMN IF NOT EXISTS notes VARCHAR(600),
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS warehouse_state_meta (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0,
  last_item_seq INTEGER NOT NULL DEFAULT 0,
  last_dispatch_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS warehouse_state_meta
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_item_seq INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_dispatch_seq INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

INSERT INTO warehouse_state_meta (id, revision, last_item_seq, last_dispatch_seq)
SELECT 1, 0, 0, 0
WHERE NOT EXISTS (SELECT 1 FROM warehouse_state_meta WHERE id = 1);

INSERT INTO warehouse_categories (name, is_default)
SELECT v.name, TRUE
FROM (VALUES
  ('Barcode Scanners'),
  ('Biometric / Attendance'),
  ('CCTV & Security'),
  ('UPS & Power Backup')
) AS v(name)
WHERE NOT EXISTS (
  SELECT 1 FROM warehouse_categories wc WHERE LOWER(wc.name) = LOWER(v.name)
);

-- ==============================================================================
-- 5. TWO-WAY REMOTE AGENT COMMAND QUEUE
-- ==============================================================================

CREATE TABLE IF NOT EXISTS agent_commands (
  id VARCHAR(100) PRIMARY KEY,
  agent_uuid UUID,
  branch_code VARCHAR(32) NOT NULL,
  printer_id UUID REFERENCES printers(id) ON DELETE SET NULL,
  printer_name VARCHAR(255),
  hostname VARCHAR(128),
  command_type VARCHAR(40) NOT NULL
    CHECK (command_type IN ('restart_spooler', 'run_speedtest', 'collect_diagnostics')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  requested_by VARCHAR(150) NOT NULL DEFAULT 'Operations Console',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  exit_code INTEGER,
  stdout VARCHAR(4000),
  error_message VARCHAR(1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS agent_commands
  ADD COLUMN IF NOT EXISTS agent_uuid UUID,
  ADD COLUMN IF NOT EXISTS branch_code VARCHAR(32) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS printer_id UUID REFERENCES printers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS printer_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS hostname VARCHAR(128),
  ADD COLUMN IF NOT EXISTS command_type VARCHAR(40) NOT NULL DEFAULT 'collect_diagnostics',
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'queued',
  ADD COLUMN IF NOT EXISTS requested_by VARCHAR(150) NOT NULL DEFAULT 'Operations Console',
  ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exit_code INTEGER,
  ADD COLUMN IF NOT EXISTS stdout VARCHAR(4000),
  ADD COLUMN IF NOT EXISTS error_message VARCHAR(1000),
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- ==============================================================================
-- 6. WAN SPEEDTEST & PING TELEMETRY
-- ==============================================================================

CREATE TABLE IF NOT EXISTS branch_speedtest_telemetry (
  branch_code VARCHAR(32) PRIMARY KEY,
  latency_ms DOUBLE PRECISION,
  download_mbps DOUBLE PRECISION,
  upload_mbps DOUBLE PRECISION,
  jitter_ms DOUBLE PRECISION,
  packet_loss DOUBLE PRECISION,
  isp VARCHAR(100),
  status VARCHAR(32),
  hostname VARCHAR(128),
  received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS branch_speedtest_telemetry
  ADD COLUMN IF NOT EXISTS latency_ms DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS download_mbps DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS upload_mbps DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS jitter_ms DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS packet_loss DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS isp VARCHAR(100),
  ADD COLUMN IF NOT EXISTS status VARCHAR(32),
  ADD COLUMN IF NOT EXISTS hostname VARCHAR(128),
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS branch_speedtest_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_code VARCHAR(32) NOT NULL,
  latency_ms DOUBLE PRECISION,
  download_mbps DOUBLE PRECISION,
  upload_mbps DOUBLE PRECISION,
  jitter_ms DOUBLE PRECISION,
  packet_loss DOUBLE PRECISION,
  isp VARCHAR(100),
  status VARCHAR(32),
  hostname VARCHAR(128),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS branch_speedtest_logs
  ADD COLUMN IF NOT EXISTS latency_ms DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS download_mbps DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS upload_mbps DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS jitter_ms DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS packet_loss DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS isp VARCHAR(100),
  ADD COLUMN IF NOT EXISTS status VARCHAR(32),
  ADD COLUMN IF NOT EXISTS hostname VARCHAR(128),
  ADD COLUMN IF NOT EXISTS recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- ==============================================================================
-- 7. UPDATED_AT TRIGGERS
-- ==============================================================================

DROP TRIGGER IF EXISTS trg_branch_network_records_updated_at ON branch_network_records;
CREATE TRIGGER trg_branch_network_records_updated_at
  BEFORE UPDATE ON branch_network_records
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_branch_network_columns_updated_at ON branch_network_columns;
CREATE TRIGGER trg_branch_network_columns_updated_at
  BEFORE UPDATE ON branch_network_columns
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_warehouse_categories_updated_at ON warehouse_categories;
CREATE TRIGGER trg_warehouse_categories_updated_at
  BEFORE UPDATE ON warehouse_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_warehouse_items_updated_at ON warehouse_items;
CREATE TRIGGER trg_warehouse_items_updated_at
  BEFORE UPDATE ON warehouse_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_warehouse_dispatches_updated_at ON warehouse_dispatches;
CREATE TRIGGER trg_warehouse_dispatches_updated_at
  BEFORE UPDATE ON warehouse_dispatches
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_warehouse_state_meta_updated_at ON warehouse_state_meta;
CREATE TRIGGER trg_warehouse_state_meta_updated_at
  BEFORE UPDATE ON warehouse_state_meta
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_agent_commands_updated_at ON agent_commands;
CREATE TRIGGER trg_agent_commands_updated_at
  BEFORE UPDATE ON agent_commands
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_branch_speedtest_telemetry_updated_at ON branch_speedtest_telemetry;
CREATE TRIGGER trg_branch_speedtest_telemetry_updated_at
  BEFORE UPDATE ON branch_speedtest_telemetry
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ==============================================================================
-- 8. PERFORMANCE INDEXES
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_printer_status_events_printer_ts
  ON printer_status_events(printer_id, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_printer_status_events_created_at
  ON printer_status_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_branch_network_records_branch_id
  ON branch_network_records(branch_id);
CREATE INDEX IF NOT EXISTS idx_branch_network_records_city
  ON branch_network_records(city);
CREATE INDEX IF NOT EXISTS idx_branch_network_records_status
  ON branch_network_records(status);
CREATE INDEX IF NOT EXISTS idx_branch_network_records_operator
  ON branch_network_records(operator);
CREATE INDEX IF NOT EXISTS idx_branch_network_records_vendor
  ON branch_network_records(vendor);

CREATE INDEX IF NOT EXISTS idx_warehouse_items_status
  ON warehouse_items(status);
CREATE INDEX IF NOT EXISTS idx_warehouse_items_condition
  ON warehouse_items(condition);
CREATE INDEX IF NOT EXISTS idx_warehouse_items_category
  ON warehouse_items(category);
CREATE INDEX IF NOT EXISTS idx_warehouse_items_branch_id
  ON warehouse_items(current_branch_id);

CREATE INDEX IF NOT EXISTS idx_warehouse_dispatches_status
  ON warehouse_dispatches(status);
CREATE INDEX IF NOT EXISTS idx_warehouse_dispatches_equipment_id
  ON warehouse_dispatches(equipment_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_dispatches_branch_id
  ON warehouse_dispatches(destination_branch_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_warehouse_dispatches_delivery_token
  ON warehouse_dispatches(delivery_token)
  WHERE delivery_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agent_commands_branch_status
  ON agent_commands(branch_code, status);
CREATE INDEX IF NOT EXISTS idx_agent_commands_agent_status
  ON agent_commands(agent_uuid, status);
CREATE INDEX IF NOT EXISTS idx_agent_commands_requested_at
  ON agent_commands(requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_branch_speedtest_logs_branch_recorded
  ON branch_speedtest_logs(branch_code, recorded_at DESC);

-- ==============================================================================
-- 9. ROW LEVEL SECURITY (FAIL-CLOSED POSTURE)
-- ==============================================================================

ALTER TABLE printer_status_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_network_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_network_columns ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_state_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_speedtest_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_speedtest_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  REVOKE ALL ON TABLE
    printer_status_events,
    branch_network_records,
    branch_network_columns,
    warehouse_categories,
    warehouse_items,
    warehouse_dispatches,
    warehouse_state_meta,
    agent_commands,
    branch_speedtest_telemetry,
    branch_speedtest_logs
  FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE
      printer_status_events,
      branch_network_records,
      branch_network_columns,
      warehouse_categories,
      warehouse_items,
      warehouse_dispatches,
      warehouse_state_meta,
      agent_commands,
      branch_speedtest_telemetry,
      branch_speedtest_logs
    FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE
      printer_status_events,
      branch_network_records,
      branch_network_columns,
      warehouse_categories,
      warehouse_items,
      warehouse_dispatches,
      warehouse_state_meta,
      agent_commands,
      branch_speedtest_telemetry,
      branch_speedtest_logs
    FROM authenticated;
  END IF;
END;
$$;
