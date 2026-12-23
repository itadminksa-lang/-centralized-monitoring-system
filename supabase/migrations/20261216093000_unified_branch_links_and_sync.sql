-- ==============================================================================
-- Migration: 20261216093000_unified_branch_links_and_sync.sql
-- Description: Links branch_it_assets, warehouse_dispatches, and agent_commands
--              directly to master branches(id) via foreign keys and exposes
--              a unified SQL view (v_unified_branch_overview) as the Single Source
--              of Truth across Monitoring, Network/SIM, IT Assets, and Printers.
-- ==============================================================================

-- 1. Link branch_it_assets to master branches(id)
ALTER TABLE IF EXISTS branch_it_assets
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_branch_it_assets_branch_id
  ON branch_it_assets(branch_id);

-- 2. Link warehouse_dispatches & warehouse_items to master branches(id)
ALTER TABLE IF EXISTS warehouse_dispatches
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_warehouse_dispatches_master_branch_id
  ON warehouse_dispatches(branch_id);

ALTER TABLE IF EXISTS warehouse_items
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_warehouse_items_master_branch_id
  ON warehouse_items(branch_id);

-- 3. Link agent_commands to master branches(id)
ALTER TABLE IF EXISTS agent_commands
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_agent_commands_master_branch_id
  ON agent_commands(branch_id);

-- 4. Backfill foreign-key links by normalized branch_code where missing
UPDATE branch_network_records bnr
SET branch_id = b.id
FROM branches b
WHERE bnr.branch_id IS NULL
  AND UPPER(TRIM(bnr.branch_code)) = UPPER(TRIM(b.branch_code));

UPDATE branch_it_assets bia
SET branch_id = b.id
FROM branches b
WHERE bia.branch_id IS NULL
  AND UPPER(TRIM(bia.branch_code)) = UPPER(TRIM(b.branch_code));

UPDATE agent_commands ac
SET branch_id = b.id
FROM branches b
WHERE ac.branch_id IS NULL
  AND UPPER(TRIM(ac.branch_code)) = UPPER(TRIM(b.branch_code));

-- 5. Unified Single-Source-of-Truth Branch View for Reporting & Audits
CREATE OR REPLACE VIEW v_unified_branch_overview AS
SELECT
  b.id AS branch_id,
  b.customer_id,
  b.branch_code,
  b.name AS branch_name,
  COALESCE(NULLIF(TRIM(b.city), ''), NULLIF(TRIM(bnr.city), ''), NULLIF(TRIM(bia.city), ''), 'Unknown') AS city,
  b.country,
  b.is_active,
  bnr.sim_number,
  bnr.operator,
  bnr.vendor,
  bnr.router_model,
  bnr.status AS network_status,
  COALESCE(bia.pcs_count, 0) AS pcs_count,
  COALESCE(bia.monitors_count, 0) AS monitors_count,
  COALESCE(bia.geidea_count, 0) AS geidea_count,
  COALESCE(bia.cameras_count, 0) AS cameras_count,
  COALESCE(bia.thermometers_count, 0) AS thermometers_count,
  COALESCE(bia.branch_email, '') AS branch_email,
  COUNT(DISTINCT p.id) AS discovered_printers_count
FROM branches b
LEFT JOIN branch_network_records bnr
  ON bnr.branch_id = b.id OR UPPER(TRIM(bnr.branch_code)) = UPPER(TRIM(b.branch_code))
LEFT JOIN branch_it_assets bia
  ON bia.branch_id = b.id OR UPPER(TRIM(bia.branch_code)) = UPPER(TRIM(b.branch_code))
LEFT JOIN printers p
  ON p.branch_id = b.id
GROUP BY
  b.id, b.customer_id, b.branch_code, b.name, b.city, b.country, b.is_active,
  bnr.city, bnr.sim_number, bnr.operator, bnr.vendor, bnr.router_model, bnr.status,
  bia.city, bia.pcs_count, bia.monitors_count, bia.geidea_count, bia.cameras_count,
  bia.thermometers_count, bia.branch_email;
