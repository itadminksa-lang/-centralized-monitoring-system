-- ==============================================================================
-- Migration: 20260922180000_phase4_part3_realtime_rls.sql
-- Description: Phase 4 Part 3 - Supabase Realtime Live Monitoring RLS & Publication Configuration
-- 
-- Scope:
--   1. Idempotently ensure printer_status has REPLICA IDENTITY FULL for complete event payloads.
--   2. Idempotently ensure printer_status is included in supabase_realtime publication.
--   3. Grant SELECT privilege and define read-only RLS policy for printer_status to allow
--      anon/authenticated roles to receive Supabase Realtime postgres_changes.
--   4. Preserve strict fail-closed security: zero write permissions (INSERT/UPDATE/DELETE/TRUNCATE
--      remain strictly revoked) and parent tables (customers, branches, monitoring_agents, printers)
--      remain completely isolated.
-- ==============================================================================

-- 1. REPLICA IDENTITY FULL
ALTER TABLE IF EXISTS printer_status REPLICA IDENTITY FULL;

-- 2. PUBLICATION MEMBERSHIP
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

-- 3. GRANT READ PRIVILEGES ON printer_status FOR REALTIME BROADCASTS
GRANT SELECT ON printer_status TO anon, authenticated;

-- 4. RLS READ POLICY FOR printer_status
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE schemaname = 'public' 
      AND tablename = 'printer_status' 
      AND policyname = 'allow_read_printer_status'
  ) THEN
    CREATE POLICY allow_read_printer_status ON printer_status
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;
END;
$$;
