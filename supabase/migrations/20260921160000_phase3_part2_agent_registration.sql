-- ==============================================================================
-- Migration: 20260921160000_phase3_part2_agent_registration.sql
-- Description: Phase 3 - Part 2 Monitoring Agent Registration & Token Security Extensions
--
-- Scope:
--   1. Add auth_token_hash to monitoring_agents for secure one-way hash storage of agent credentials.
--   2. Add registration_status to monitoring_agents to track explicit 4-state lifecycle:
--      ('unregistered', 'registration_pending', 'registered', 'registration_failed').
--   3. Add registered_at timestamp for central registration confirmation tracking.
--   4. Add platform and operating_system metadata columns for host identification.
--   5. Maintain fail-closed RLS and set_updated_at triggers without weakening security.
--   6. Fully idempotent and non-destructive to existing schema and data.
-- ==============================================================================

-- 1. ADD EXTENSION COLUMNS TO monitoring_agents
ALTER TABLE monitoring_agents
  ADD COLUMN IF NOT EXISTS auth_token_hash VARCHAR(128),
  ADD COLUMN IF NOT EXISTS registration_status VARCHAR(32) NOT NULL DEFAULT 'registered'
    CHECK (registration_status IN ('unregistered', 'registration_pending', 'registered', 'registration_failed')),
  ADD COLUMN IF NOT EXISTS registered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS platform VARCHAR(64),
  ADD COLUMN IF NOT EXISTS operating_system VARCHAR(255);

-- 2. PERFORMANCE & LOOKUP INDEXES
CREATE INDEX IF NOT EXISTS idx_monitoring_agents_auth_token_hash 
  ON monitoring_agents(auth_token_hash);

CREATE INDEX IF NOT EXISTS idx_monitoring_agents_registration_status 
  ON monitoring_agents(registration_status);
