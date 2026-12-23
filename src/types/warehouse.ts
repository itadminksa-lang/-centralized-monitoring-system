/**
 * Warehouse & Branch Dispatch Management Types
 * 
 * Supports tracking of Central Warehouse hardware stock (printers, POS, network, cables, CPU, LCD)
 * and branch delivery dispatches with full audit trail (Requester, Dispatcher, Timestamp, Branch Name).
 */

export type EquipmentCategory = 
  | 'printer' 
  | 'pos_hardware' 
  | 'network' 
  | 'computing' 
  | 'cables_accessories'
  | (string & {});

export type EquipmentCondition = 
  | 'working'    // 🟢 Ready for Branch deployment (ممتاز / جاهز للتشغيل)
  | 'faulty'     // 🟡 Under Repair / Maintenance required (خراب / يحتاج صيانة)
  | 'scrap';     // 🔴 Damaged / Scrap / Decommissioned (تالف / خردة)

export type EquipmentStatus = 
  | 'in_warehouse' // موجود بالمستودع
  | 'in_transit'   // جاري التوصيل للفرع
  | 'delivered';   // تم التسليم بالفرع

export interface WarehouseItem {
  id: string;
  item_code: string;
  name: string;
  brand: string;
  category: EquipmentCategory;
  model: string;
  serial_number: string;
  condition: EquipmentCondition;
  status: EquipmentStatus;
  current_branch_id?: string | null;
  current_branch_name?: string | null;
  location_bin: string; // e.g. "Rack A-01", "Shelf B-03"
  added_date: string;
  notes?: string;
}

export type DispatchUrgency = 'routine' | 'urgent' | 'critical_pos_down';

export type DispatchStatus = 'pending' | 'in_transit' | 'delivered' | 'returned';

export interface DispatchVoucher {
  id: string;
  voucher_number: string; // e.g. DSP-2026-001
  destination_branch_id: string;
  destination_branch_name: string;
  destination_branch_city: string;
  
  // Equipment Info
  equipment_id: string;
  equipment_code: string;
  equipment_name: string;
  equipment_category: EquipmentCategory;
  equipment_brand: string;
  equipment_serial: string;
  
  // Audit Trail (Required by CEO)
  requested_by: string;      // Jis ne request ki (e.g. Branch Manager / POS Tech)
  dispatched_by: string;     // Jis ne bheja (Warehouse / IT Admin)
  dispatched_at: string;     // Date & Time sent
  received_by?: string | null; // Jis ne branch par receive kiya
  received_at?: string | null; // Date & Time received
  
  // Logistics & Status
  courier_or_driver: string; // Driver name / Phone / Logistics Waybill
  urgency: DispatchUrgency;
  status: DispatchStatus;
  reason_or_ticket: string;  // e.g. "Replacement for damaged Bixolon printer"
  delivery_token?: string | null; // Cryptographic token for branch mobile QR sign-off
  returned_by?: string | null;
  returned_at?: string | null;
  return_reason?: string | null;
  notes?: string;
}
