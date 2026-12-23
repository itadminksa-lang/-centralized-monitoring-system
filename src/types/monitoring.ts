/**
 * Frontend Monitoring Types and Status Definitions
 * 
 * Strictly adheres to Phase 1-3 database schema and agent status contracts.
 */

export type SupportedPrinterStatus =
  | 'connected'
  | 'disconnected'
  | 'PAPER_JAM'
  | 'PAPER_OUT'
  | 'DOOR_OPEN'
  | 'TONER_LOW'
  | 'BUSY'
  | 'PRINTING'
  | 'PAUSED'
  | 'paper_jam'
  | 'paper_out'
  | 'door_open'
  | 'toner_low'
  | 'busy'
  | 'printing'
  | 'paused';

export interface BranchMonitoringItem {
  id: string;
  customer_id: string;
  branch_code: string;
  name: string;
  city?: string | null;
  country?: string | null;
  is_active: boolean;
  agent_status: 'online' | 'offline' | 'unassigned';
  agent_hostname?: string | null;
  agent_version?: string | null;
  last_heartbeat?: string | null;
  total_printers: number;
  connected_printers: number;
  disconnected_printers: number;
  problem_printers: number;
}

export type MonitoringBranchItem = BranchMonitoringItem;

export interface PrinterMonitoringItem {
  id: string;
  branch_id: string;
  branch_name: string;
  branch_code: string;
  monitoring_agent_id: string | null;
  agent_hostname: string | null;
  printer_name: string;
  printer_type: string;
  manufacturer: string | null;
  model: string | null;
  device_identifier: string | null;
  is_active: boolean;
  status: string;
  last_update: string | null;
  created_at: string;
  updated_at: string;
}

export interface MonitoringSummary {
  total_branches: number;
  active_branches: number;
  total_printers: number;
  connected_printers: number;
  disconnected_printers: number;
  problem_printers: number;
}

export interface MonitoringOverviewData {
  customer: {
    id: string;
    name: string;
    code: string;
    status: string;
  } | null;
  branches: BranchMonitoringItem[];
  printers: PrinterMonitoringItem[];
  summary: MonitoringSummary;
}

export type StatusCategory = 'healthy' | 'problem' | 'disconnected' | 'busy';

export interface StatusVisualConfig {
  label: string;
  category: StatusCategory;
  badgeClasses: string;
  iconName: string;
  description: string;
}

export function normalizeStatus(rawStatus: string | null | undefined): string {
  if (!rawStatus) return 'disconnected';
  const upper = rawStatus.toUpperCase();
  if (upper === 'CONNECTED') return 'connected';
  if (upper === 'DISCONNECTED') return 'disconnected';
  if (upper === 'PAPER_JAM') return 'PAPER_JAM';
  if (upper === 'PAPER_OUT') return 'PAPER_OUT';
  if (upper === 'DOOR_OPEN') return 'DOOR_OPEN';
  if (upper === 'TONER_LOW') return 'TONER_LOW';
  if (upper === 'BUSY') return 'BUSY';
  if (upper === 'PRINTING') return 'PRINTING';
  if (upper === 'PAUSED') return 'PAUSED';
  return rawStatus;
}

export function getStatusConfig(rawStatus: string | null | undefined): StatusVisualConfig {
  const normalized = normalizeStatus(rawStatus);

  switch (normalized) {
    case 'connected':
      return {
        label: 'Connected',
        category: 'healthy',
        badgeClasses: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
        iconName: 'CheckCircle2',
        description: 'Printer is online and communicating normally with branch agent.',
      };
    case 'PRINTING':
      return {
        label: 'Printing',
        category: 'healthy',
        badgeClasses: 'bg-teal-50 text-teal-800 border-teal-300 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800',
        iconName: 'Activity',
        description: 'Printer is actively executing a print job.',
      };
    case 'BUSY':
      return {
        label: 'Busy',
        category: 'busy',
        badgeClasses: 'bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800',
        iconName: 'Clock',
        description: 'Printer spooler is busy processing incoming buffer.',
      };
    case 'PAUSED':
      return {
        label: 'Paused',
        category: 'problem',
        badgeClasses: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
        iconName: 'PauseCircle',
        description: 'Print queue has been manually or automatically paused.',
      };
    case 'PAPER_JAM':
      return {
        label: 'Paper Jam',
        category: 'problem',
        badgeClasses: 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800',
        iconName: 'AlertTriangle',
        description: 'Mechanical paper jam reported by hardware sensors.',
      };
    case 'PAPER_OUT':
      return {
        label: 'Paper Out',
        category: 'problem',
        badgeClasses: 'bg-orange-50 text-orange-800 border-orange-300 dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-800',
        iconName: 'FileX',
        description: 'Paper tray or receipt roll is empty.',
      };
    case 'DOOR_OPEN':
      return {
        label: 'Door Open',
        category: 'problem',
        badgeClasses: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
        iconName: 'DoorOpen',
        description: 'Printer access cover or maintenance door is ajar.',
      };
    case 'TONER_LOW':
      return {
        label: 'Toner Low',
        category: 'problem',
        badgeClasses: 'bg-yellow-50 text-yellow-800 border-yellow-300 dark:bg-yellow-950/60 dark:text-yellow-200 dark:border-yellow-800',
        iconName: 'Droplet',
        description: 'Toner cartridge level has reached low threshold.',
      };
    case 'disconnected':
    default:
      return {
        label: 'Disconnected',
        category: 'disconnected',
        badgeClasses: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        iconName: 'AlertCircle',
        description: 'Printer is unreachable or offline at branch workstation.',
      };
  }
}

export type PrinterHealthGroup = 'online' | 'offline' | 'warning';

export function getPrinterHealthGroup(
  rawStatus: string | null | undefined
): PrinterHealthGroup {
  const { category } = getStatusConfig(rawStatus);
  if (category === 'healthy' || category === 'busy') return 'online';
  if (category === 'problem') return 'warning';
  return 'offline';
}

export function matchesPrinterStatusFilter(
  rawStatus: string | null | undefined,
  filterValue: string
): boolean {
  if (!filterValue || filterValue === 'all') return true;
  const lower = filterValue.toLowerCase();
  if (lower === 'online' || lower === 'offline' || lower === 'warning') {
    return getPrinterHealthGroup(rawStatus) === lower;
  }
  return (
    normalizeStatus(rawStatus).toLowerCase() ===
    normalizeStatus(filterValue).toLowerCase()
  );
}

export interface BranchPrinterGroup {
  branchId: string;
  branchCode: string;
  branchName: string;
  branch?: BranchMonitoringItem;
  printers: PrinterMonitoringItem[];
  onlineCount: number;
  warningCount: number;
  offlineCount: number;
}

export function groupPrintersByBranch(
  printers: PrinterMonitoringItem[],
  branches: BranchMonitoringItem[] = []
): BranchPrinterGroup[] {
  const branchLookup = new Map<string, BranchMonitoringItem>();
  branches.forEach((b) => branchLookup.set(b.id, b));

  const groups = new Map<string, BranchPrinterGroup>();

  for (const printer of printers) {
    const key = printer.branch_id || printer.branch_code || 'unassigned';
    const branch = branchLookup.get(printer.branch_id);
    let group = groups.get(key);

    if (!group) {
      group = {
        branchId: printer.branch_id,
        branchCode: branch?.branch_code || printer.branch_code || 'N/A',
        branchName: branch?.name || printer.branch_name || 'Unassigned Branch',
        branch,
        printers: [],
        onlineCount: 0,
        warningCount: 0,
        offlineCount: 0,
      };
      groups.set(key, group);
    }

    group.printers.push(printer);
    const health = getPrinterHealthGroup(printer.status);
    if (health === 'online') group.onlineCount += 1;
    else if (health === 'warning') group.warningCount += 1;
    else group.offlineCount += 1;
  }

  const result = Array.from(groups.values());
  for (const g of result) {
    g.printers.sort((a, b) =>
      a.printer_name.localeCompare(b.printer_name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  result.sort((a, b) =>
    a.branchCode.localeCompare(b.branchCode, undefined, { numeric: true, sensitivity: 'base' })
  );

  return result;
}

export function formatRelativeTime(dateString: string | null | undefined): string {
  if (!dateString) return '—';
  const timestamp = new Date(dateString).getTime();
  if (isNaN(timestamp)) return '—';

  const diffMs = Date.now() - timestamp;
  if (diffMs < 0) return 'Just now';

  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 30) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return new Date(dateString).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}
