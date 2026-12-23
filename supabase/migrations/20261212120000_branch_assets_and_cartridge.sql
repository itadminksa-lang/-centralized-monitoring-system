-- ==============================================================================
-- Migration: 20261212120000_branch_assets_and_cartridge.sql
-- Description: Branch IT Hardware Asset Inventory & Printer Cartridge Model
--              storage for complete CEO fleet reporting across all branches.
-- ==============================================================================

-- 1. Optional Cartridge / Supply Model override column on printers table
ALTER TABLE IF EXISTS printers
  ADD COLUMN IF NOT EXISTS cartridge_model VARCHAR(160);

-- 2. Branch IT Hardware Asset Register (PCs, CPU/RAM, Monitors, Camera Screens,
--    Keyboards, Mice, Mouse Pads, SPAN/Geidea POS, CCTV Cameras, Printer Wires,
--    Mobiles, Telephones, Thermometers, Scanners, Cash Drawers, UPS, Software/Email)
CREATE TABLE IF NOT EXISTS branch_it_assets (
  branch_code VARCHAR(64) PRIMARY KEY,
  branch_name VARCHAR(255) NOT NULL DEFAULT '',
  city VARCHAR(80) NOT NULL DEFAULT '',
  pcs_count INTEGER NOT NULL DEFAULT 0 CHECK (pcs_count >= 0),
  cpu_ram_spec VARCHAR(200) NOT NULL DEFAULT '',
  pc_profiles JSONB NOT NULL DEFAULT '[]'::jsonb,
  monitors_count INTEGER NOT NULL DEFAULT 0 CHECK (monitors_count >= 0),
  keyboards_count INTEGER NOT NULL DEFAULT 0 CHECK (keyboards_count >= 0),
  mice_count INTEGER NOT NULL DEFAULT 0 CHECK (mice_count >= 0),
  mouse_pads_count INTEGER NOT NULL DEFAULT 0 CHECK (mouse_pads_count >= 0),
  geidea_count INTEGER NOT NULL DEFAULT 0 CHECK (geidea_count >= 0),
  cameras_count INTEGER NOT NULL DEFAULT 0 CHECK (cameras_count >= 0),
  large_camera_screens_count INTEGER NOT NULL DEFAULT 0 CHECK (large_camera_screens_count >= 0),
  small_camera_screens_count INTEGER NOT NULL DEFAULT 0 CHECK (small_camera_screens_count >= 0),
  dvr_nvr_spec VARCHAR(160) NOT NULL DEFAULT '',
  printer_wires_count INTEGER NOT NULL DEFAULT 0 CHECK (printer_wires_count >= 0),
  mobiles_count INTEGER NOT NULL DEFAULT 0 CHECK (mobiles_count >= 0),
  telephones_count INTEGER NOT NULL DEFAULT 0 CHECK (telephones_count >= 0),
  thermometers_count INTEGER NOT NULL DEFAULT 0 CHECK (thermometers_count >= 0),
  barcode_scanners_count INTEGER NOT NULL DEFAULT 0 CHECK (barcode_scanners_count >= 0),
  cash_drawers_count INTEGER NOT NULL DEFAULT 0 CHECK (cash_drawers_count >= 0),
  ups_count INTEGER NOT NULL DEFAULT 0 CHECK (ups_count >= 0),
  computer_software VARCHAR(255) NOT NULL DEFAULT '',
  antivirus_program VARCHAR(200) NOT NULL DEFAULT '',
  branch_email VARCHAR(160) NOT NULL DEFAULT '',
  notes VARCHAR(500) NOT NULL DEFAULT '',
  updated_by VARCHAR(100) NOT NULL DEFAULT 'IT Admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS branch_it_assets
  ADD COLUMN IF NOT EXISTS branch_name VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pcs_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cpu_ram_spec VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pc_profiles JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS monitors_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS keyboards_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mice_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mouse_pads_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS geidea_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cameras_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS large_camera_screens_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS small_camera_screens_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dvr_nvr_spec VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS printer_wires_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mobiles_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS telephones_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS thermometers_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS barcode_scanners_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_drawers_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ups_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS computer_software VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS antivirus_program VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS branch_email VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS notes VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_by VARCHAR(100) NOT NULL DEFAULT 'IT Admin',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_branch_it_assets_city
  ON branch_it_assets(city);

DROP TRIGGER IF EXISTS trg_branch_it_assets_updated_at ON branch_it_assets;
CREATE TRIGGER trg_branch_it_assets_updated_at
  BEFORE UPDATE ON branch_it_assets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE branch_it_assets ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  REVOKE ALL ON TABLE branch_it_assets FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE branch_it_assets FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE branch_it_assets FROM authenticated;
  END IF;
END;
$$;
