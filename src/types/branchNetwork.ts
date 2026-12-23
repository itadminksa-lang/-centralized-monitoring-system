export interface CustomColumnDefinition {
  id: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'badge';
  visible: boolean;
  isCustom: boolean;
  width?: string;
  defaultValue?: string;
}

export interface BranchNetworkRecord {
  id: string;
  branch_code: string;
  name: string;
  city: string;
  district: string;
  address: string;
  google_maps_url: string;
  sim_number: string;
  sim_serial: string;
  service_number: string;
  router_model: 'RUTX50' | 'ZTE' | 'HUAWEI' | 'FIBER' | 'STC' | 'Mobily' | 'Other';
  operator: 'Mobily' | 'STC' | 'Zain' | 'GLOBAL IT' | 'FIBER';
  vendor: 'STC' | 'Mobily' | 'Global IT' | 'Zain';
  status: 'active' | 'closed' | 'maintenance';
  ping_ms?: number;
  download_mbps?: number;
  upload_mbps?: number;
  packet_loss?: number;
  last_checked?: string;
  notes?: string;
  custom_fields?: Record<string, string | number | boolean>;
}

export interface SupportTicketTemplate {
  vendor: string;
  subject: string;
  arabicMessage: string;
  englishMessage: string;
}
