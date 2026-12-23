/**
 * Branch IT Asset Inventory & CEO Master Register Types
 *
 * Combines live auto-discovered telemetry (HP/Zebra/Bixolon printers + cartridge models,
 * SIM/Router fleet data, Warehouse custody) with editable per-branch IT hardware counts
 * and software/email inventory values (pure quantities & written specs — no checkmarks).
 */

export interface BranchPcSpecProfile {
  id: string;
  label: string;
  computer_name: string;
  manufacturer: string;
  model: string;
  serial_number: string;
  motherboard: string;
  bios_version: string;
  operating_system: string;
  os_version: string;
  processor: string;
  ram_summary: string;
  storage_summary: string;
  storage_details: string[];
  raw_summary: string;
}

export interface BranchAssetRecord {
  branch_code: string;
  branch_name: string;
  city: string;
  pcs_count: number;
  cpu_ram_spec: string;
  pc_profiles?: BranchPcSpecProfile[];
  monitors_count: number;
  keyboards_count: number;
  mice_count: number;
  mouse_pads_count: number;
  geidea_count: number; // SPAN / Mada / Geidea POS Terminals
  cameras_count: number;
  large_camera_screens_count: number; // Bari Camera Screen
  small_camera_screens_count: number; // Choti Camera Screen
  dvr_nvr_spec: string;
  printer_wires_count: number;
  mobiles_count: number;
  telephones_count: number; // Telephone / Central Set
  thermometers_count: number; // Electronic Thermometers
  barcode_scanners_count: number;
  cash_drawers_count: number;
  ups_count: number;
  computer_software: string;
  antivirus_program: string;
  branch_email: string;
  notes: string;
  updated_at: string;
  updated_by: string;
}

export interface BranchAssetsSnapshot {
  revision: number;
  updated_at: string;
  assets: BranchAssetRecord[];
  printerCartridgeOverrides: Record<string, string>;
}

export interface CeoMasterInventoryRow extends BranchAssetRecord {
  pc_profiles: BranchPcSpecProfile[];
  branch_id?: string;
  is_closed: boolean;
  // Auto-computed live printer counts & supplies
  hp_printers_count: number;
  hp_cartridge_models: string;
  zebra_printers_count: number;
  bixolon_printers_count: number;
  other_printers_count: number;
  total_printers_count: number;
  // Auto-computed Network & SIM data
  sim_number: string;
  operator: string;
  router_model: string;
  network_status: string;
  // Auto-computed Warehouse custody items
  warehouse_delivered_count: number;
}

export const EMPTY_BRANCH_ASSET_COUNTS: Omit<
  BranchAssetRecord,
  'branch_code' | 'branch_name' | 'city' | 'updated_at' | 'updated_by'
> = {
  pcs_count: 0,
  cpu_ram_spec: '',
  pc_profiles: [],
  monitors_count: 0,
  keyboards_count: 0,
  mice_count: 0,
  mouse_pads_count: 0,
  geidea_count: 0,
  cameras_count: 0,
  large_camera_screens_count: 0,
  small_camera_screens_count: 0,
  dvr_nvr_spec: '',
  printer_wires_count: 0,
  mobiles_count: 0,
  telephones_count: 0,
  thermometers_count: 0,
  barcode_scanners_count: 0,
  cash_drawers_count: 0,
  ups_count: 0,
  computer_software: '',
  antivirus_program: '',
  branch_email: '',
  notes: '',
};
