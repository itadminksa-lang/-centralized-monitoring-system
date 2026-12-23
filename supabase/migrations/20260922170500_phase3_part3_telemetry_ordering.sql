-- ==============================================================================
-- Migration: 20260922170500_phase3_part3_telemetry_ordering.sql
-- Description: Phase 3 Part 3 - Telemetry Ingestion Event Ordering and Transient Status Support
-- Scope:
--   1. Add last_event_at TIMESTAMPTZ column to printer_status for out-of-order event prevention.
--   2. Update CHECK constraint on printer_status to support transient statuses defined in agent contract.
-- ==============================================================================

-- 1. Add last_event_at column to printer_status
ALTER TABLE IF EXISTS printer_status
  ADD COLUMN IF NOT EXISTS last_event_at TIMESTAMPTZ;

-- 2. Update CHECK constraint to support transient states while preserving 'connected' and 'disconnected'
ALTER TABLE IF EXISTS printer_status
  DROP CONSTRAINT IF EXISTS printer_status_status_check;

ALTER TABLE IF EXISTS printer_status
  ADD CONSTRAINT printer_status_status_check
  CHECK (status IN (
    'connected', 'disconnected',
    'paper_jam', 'paper_out', 'door_open', 'toner_low', 'busy', 'printing', 'paused',
    'PAPER_JAM', 'PAPER_OUT', 'DOOR_OPEN', 'TONER_LOW', 'BUSY', 'PRINTING', 'PAUSED'
  ));
