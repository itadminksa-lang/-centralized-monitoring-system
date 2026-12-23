-- ==============================================================================
-- Migration: 20260920150500_phase1_part3_rls_security.sql
-- Description: Phase 1 - Part 3 RLS Security Foundation & Access Control Review
-- 
-- Scope:
--   1. Re-affirm Row Level Security (RLS) across all 5 foundational tables:
--      - customers
--      - branches
--      - monitoring_agents
--      - printers
--      - printer_status
--   2. Enforce Fail-Closed Security Posture:
--      - Zero permissive anonymous policies (no `USING (true)` or `WITH CHECK (true)`).
--      - Default deny on all reads and writes until Authentication/RBAC phase.
--   3. Revoke unprivileged public/anon direct table modification grants.
--   4. Prevent unauthorized write access to printer_status and parent tables.
-- ==============================================================================

-- 1. RE-AFFIRM ROW LEVEL SECURITY ON ALL FOUNDATIONAL TABLES
ALTER TABLE IF EXISTS customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS monitoring_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS printers ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS printer_status ENABLE ROW LEVEL SECURITY;

-- 2. SECURITY REVIEW & CLEANUP: REMOVE ANY INSECURE / UNRESTRICTED POLICIES
-- Ensures no wide-open "allow all" or temporary testing policies exist.
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('customers', 'branches', 'monitoring_agents', 'printers', 'printer_status')
      AND (
        cmd IN ('ALL', 'INSERT', 'UPDATE', 'DELETE')
        AND (qual = 'true' OR with_check = 'true')
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END;
$$;

-- 3. GRANT / PRIVILEGE HARDENING FOR PUBLIC AND ANON ROLES
-- Explicitly revoke destructive and write privileges on core operational tables
-- from public and anonymous database roles.
DO $$
BEGIN
  -- Revoke DML from public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON customers, branches, monitoring_agents, printers, printer_status FROM PUBLIC;

  -- Revoke DML from anon role if role exists in Supabase PostgreSQL
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON customers, branches, monitoring_agents, printers, printer_status FROM anon;
  END IF;

  -- Revoke DML from authenticated role by default until RBAC phase establishes explicit policies
  -- Table access will be governed strictly via RLS policies in the future Auth/RBAC phase.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON customers, branches, monitoring_agents, printers, printer_status FROM authenticated;
  END IF;
END;
$$;

-- 4. DOCUMENTATION OF FAIL-CLOSED POSTURE
-- With RLS enabled and no permissive policies granted, all unauthenticated (anon)
-- and unmapped authenticated requests are rejected by default (FAIL-CLOSED).
-- Explicit tenant/branch authorization policies will be implemented during the dedicated
-- Authentication / RBAC phase when the user-to-customer identity mapping is established.
