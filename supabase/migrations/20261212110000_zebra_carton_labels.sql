-- ==============================================================================
-- Migration: 20261212110000_zebra_carton_labels.sql
-- Description: Optional Carton Label Print & Scan-to-Receive Audit Table
--              for Zebra 4"x2" Thermal Carton Labels (CTN-WH-YYMMDD-NN).
-- ==============================================================================

CREATE TABLE IF NOT EXISTS warehouse_carton_labels (
  id VARCHAR(100) PRIMARY KEY,
  carton_code VARCHAR(64) NOT NULL UNIQUE,
  destination VARCHAR(200) NOT NULL DEFAULT 'IT WAREHOUSE',
  carton_number INTEGER NOT NULL DEFAULT 1,
  total_cartons INTEGER NOT NULL DEFAULT 1,
  contents_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_pieces INTEGER NOT NULL DEFAULT 0,
  approx_weight_kg VARCHAR(32),
  note_or_bin VARCHAR(300),
  prepared_by VARCHAR(150) NOT NULL DEFAULT 'MUJTAMA IT',
  dispatch_voucher_id VARCHAR(100) REFERENCES warehouse_dispatches(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'packed'
    CHECK (status IN ('packed', 'printed', 'in_transit', 'received')),
  printed_at TIMESTAMPTZ,
  received_by VARCHAR(150),
  received_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE IF EXISTS warehouse_carton_labels
  ADD COLUMN IF NOT EXISTS carton_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS destination VARCHAR(200) NOT NULL DEFAULT 'IT WAREHOUSE',
  ADD COLUMN IF NOT EXISTS carton_number INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS total_cartons INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS contents_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS total_pieces INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS approx_weight_kg VARCHAR(32),
  ADD COLUMN IF NOT EXISTS note_or_bin VARCHAR(300),
  ADD COLUMN IF NOT EXISTS prepared_by VARCHAR(150) NOT NULL DEFAULT 'MUJTAMA IT',
  ADD COLUMN IF NOT EXISTS dispatch_voucher_id VARCHAR(100),
  ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'packed',
  ADD COLUMN IF NOT EXISTS printed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS received_by VARCHAR(150),
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_warehouse_carton_labels_status
  ON warehouse_carton_labels(status);

CREATE INDEX IF NOT EXISTS idx_warehouse_carton_labels_dispatch
  ON warehouse_carton_labels(dispatch_voucher_id);

DROP TRIGGER IF EXISTS trg_warehouse_carton_labels_updated_at ON warehouse_carton_labels;
CREATE TRIGGER trg_warehouse_carton_labels_updated_at
  BEFORE UPDATE ON warehouse_carton_labels
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE warehouse_carton_labels ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  REVOKE ALL ON TABLE warehouse_carton_labels FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE warehouse_carton_labels FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE warehouse_carton_labels FROM authenticated;
  END IF;
END;
$$;
