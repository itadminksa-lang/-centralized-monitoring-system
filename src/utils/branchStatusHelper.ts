/**
 * Centralized Branch Operational State Manager
 * 
 * Synchronizes 'closed' and 'active' status across:
 * - BranchMonitoringView (Regional City Cards)
 * - BranchNetworkView (SIM & Hardware Table)
 * - PrinterTableView (Hardware Fleet View)
 * - Map & Telemetry Exports
 */

const LOCAL_STORAGE_CLOSED_KEY = 'cpm_closed_branch_codes';
const LOCAL_STORAGE_BRANCH_NETWORK_KEY = 'cpm_branch_network_data';

export function getClosedBranchCodes(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_CLOSED_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        return new Set(arr.map((c: string) => String(c).toUpperCase().trim()));
      }
    }

    // Fallback: Also inspect cpm_branch_network_data
    const netRaw = localStorage.getItem(LOCAL_STORAGE_BRANCH_NETWORK_KEY);
    if (netRaw) {
      const netArr = JSON.parse(netRaw);
      if (Array.isArray(netArr)) {
        const closed = new Set<string>();
        netArr.forEach((b: any) => {
          if (b.status === 'closed' || b.is_active === false) {
            closed.add(String(b.branch_code).toUpperCase().trim());
          }
        });
        return closed;
      }
    }
  } catch (e) {
    console.error('Failed to read closed branches from storage:', e);
  }
  return new Set();
}

export function isBranchClosed(branchCodeOrId?: string | null, isExplicitlyActive?: boolean): boolean {
  if (isExplicitlyActive === false) return true;
  if (isExplicitlyActive === true) return false;
  if (!branchCodeOrId) return false;
  const clean = String(branchCodeOrId).toUpperCase().trim();
  return getClosedBranchCodes().has(clean);
}

export function setBranchClosedState(branchCode: string, shouldClose: boolean): void {
  if (typeof window === 'undefined' || !branchCode) return;
  const cleanCode = String(branchCode).toUpperCase().trim();
  const currentSet = getClosedBranchCodes();

  if (shouldClose) {
    currentSet.add(cleanCode);
  } else {
    currentSet.delete(cleanCode);
  }

  try {
    localStorage.setItem(LOCAL_STORAGE_CLOSED_KEY, JSON.stringify(Array.from(currentSet)));

    // Also sync cpm_branch_network_data so BranchNetworkView table matches 100%
    const netRaw = localStorage.getItem(LOCAL_STORAGE_BRANCH_NETWORK_KEY);
    if (netRaw) {
      const netArr = JSON.parse(netRaw);
      if (Array.isArray(netArr)) {
        const updated = netArr.map((b: any) => {
          if (String(b.branch_code).toUpperCase().trim() === cleanCode) {
            return {
              ...b,
              status: shouldClose ? 'closed' : 'active',
              last_checked: new Date().toISOString(),
            };
          }
          return b;
        });
        localStorage.setItem(LOCAL_STORAGE_BRANCH_NETWORK_KEY, JSON.stringify(updated));
      }
    }

    // Dispatch global event for instant UI reactivity across all tabs
    window.dispatchEvent(new CustomEvent('cpm_branch_status_changed', {
      detail: { branchCode: cleanCode, isClosed: shouldClose }
    }));
  } catch (e) {
    console.error('Failed to save closed branch state:', e);
  }
}
