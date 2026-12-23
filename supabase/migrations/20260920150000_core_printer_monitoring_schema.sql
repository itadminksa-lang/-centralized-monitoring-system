-- ==============================================================================
-- Migration: 20260920150000_core_printer_monitoring_schema.sql
-- Description: Core PostgreSQL schema for Centralized Printer Monitoring System
-- Scope: Phase 1 - Part 2 (Foundational Entities Only)
--
-- Target Entities:
--   1. customers          - Multi-tenant customer accounts
--   2. branches           - Dynamic physical sites per customer
--   3. monitoring_agents  - Windows PC agent instances per branch
--   4. printers           - Master printer hardware registry
--   5. printer_status     - Live 1:1 connected/disconnected state
--
-- Excluded: SNMP, telemetry, paper/toner metrics, alerts, users, auth/RBAC.
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. REUSABLE UPDATED_AT TRIGGER FUNCTION
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 3. TABLE: customers
-- Multi-tenant root entity with dynamic scalability.
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  code VARCHAR(64) UNIQUE NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. TABLE: branches
-- Physical branches belonging to customers.
-- No artificial branch limits (supports 1, 150, or 1000+ branches).
CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  branch_code VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  city VARCHAR(128),
  country VARCHAR(64) DEFAULT 'SA',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_branches_customer_branch_code UNIQUE (customer_id, branch_code)
);

-- 5. TABLE: monitoring_agents
-- Windows PC monitoring agents installed at branches.
-- Excludes plaintext credentials; authentication handled in later security phase.
CREATE TABLE IF NOT EXISTS monitoring_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  agent_uuid UUID UNIQUE NOT NULL,
  agent_hostname VARCHAR(255) NOT NULL,
  agent_version VARCHAR(32) NOT NULL,
  last_heartbeat TIMESTAMPTZ,
  status VARCHAR(32) NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6. TABLE: printers
-- Master catalog of physical USB/local printers deployed at branches.
CREATE TABLE IF NOT EXISTS printers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  monitoring_agent_id UUID REFERENCES monitoring_agents(id) ON DELETE SET NULL,
  printer_name VARCHAR(255) NOT NULL,
  printer_type VARCHAR(64) NOT NULL,
  manufacturer VARCHAR(128),
  model VARCHAR(128),
  device_identifier VARCHAR(255),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 7. TABLE: printer_status
-- 1:1 current connectivity status.
-- ONLY 'connected' and 'disconnected' allowed in Phase 1.
-- Primary key is printer_id to ensure exactly ONE current status row per printer (UPSERT-ready).
CREATE TABLE IF NOT EXISTS printer_status (
  printer_id UUID PRIMARY KEY REFERENCES printers(id) ON DELETE CASCADE,
  status VARCHAR(32) NOT NULL CHECK (status IN ('connected', 'disconnected')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 8. TRIGGERS: updated_at automation
DROP TRIGGER IF EXISTS trg_customers_updated_at ON customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON customers
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_branches_updated_at ON branches;
CREATE TRIGGER trg_branches_updated_at
  BEFORE UPDATE ON branches
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_monitoring_agents_updated_at ON monitoring_agents;
CREATE TRIGGER trg_monitoring_agents_updated_at
  BEFORE UPDATE ON monitoring_agents
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_printers_updated_at ON printers;
CREATE TRIGGER trg_printers_updated_at
  BEFORE UPDATE ON printers
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_printer_status_updated_at ON printer_status;
CREATE TRIGGER trg_printer_status_updated_at
  BEFORE UPDATE ON printer_status
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 9. PERFORMANCE INDEXES
CREATE INDEX IF NOT EXISTS idx_customers_code ON customers(code);
CREATE INDEX IF NOT EXISTS idx_branches_customer_id ON branches(customer_id);
CREATE INDEX IF NOT EXISTS idx_branches_customer_branch_code ON branches(customer_id, branch_code);
CREATE INDEX IF NOT EXISTS idx_monitoring_agents_branch_id ON monitoring_agents(branch_id);
CREATE INDEX IF NOT EXISTS idx_monitoring_agents_agent_uuid ON monitoring_agents(agent_uuid);
CREATE INDEX IF NOT EXISTS idx_monitoring_agents_last_heartbeat ON monitoring_agents(last_heartbeat);
CREATE INDEX IF NOT EXISTS idx_printers_branch_id ON printers(branch_id);
CREATE INDEX IF NOT EXISTS idx_printers_monitoring_agent_id ON printers(monitoring_agent_id);
CREATE INDEX IF NOT EXISTS idx_printer_status_status ON printer_status(status);

-- 10. ROW LEVEL SECURITY (RLS)
-- Enabled on all core tables. Strict authorization policies will be defined in dedicated auth phase.
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoring_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE printers ENABLE ROW LEVEL SECURITY;
ALTER TABLE printer_status ENABLE ROW LEVEL SECURITY;

-- 11. SUPABASE REALTIME CONFIGURATION
-- Replica identity set to FULL so updates convey complete context.
ALTER TABLE printer_status REPLICA IDENTITY FULL;

-- Add printer_status to realtime publication idempotently
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables 
      WHERE pubname = 'supabase_realtime' AND tablename = 'printer_status'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE printer_status;
    END IF;
  END IF;
END;
$$;
