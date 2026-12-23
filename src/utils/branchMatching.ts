/**
 * Cross-Module Branch Matching Utilities
 *
 * Bridges branch codes between Printer Monitoring (e.g., PHA-101, BR-02, 01)
 * and Branch Network / SIM Inventory (e.g., S0101, S0002, S0001) using:
 * 1. Explicit manual link overrides (server custom_fields or local link map)
 * 2. Exact & punctuation-normalized code matches
 * 3. Numeric branch index matching (e.g., PHA-101 <-> S0101, prioritizing same city)
 * 4. Normalized branch name matches
 */

import { BranchNetworkRecord } from '../types/branchNetwork.js';
import { normalizeCityName } from './cityUtils.js';

const LINK_MAP_STORAGE_KEY = 'cpm_branch_network_link_map_v1';

export type BranchMatchReason =
  | 'manual'
  | 'exact_code'
  | 'normalized_code'
  | 'numeric_code'
  | 'name';

export interface BranchNetworkMatchResult {
  record: BranchNetworkRecord | null;
  reason: BranchMatchReason | null;
}

export interface MonitoringBranchLike {
  id?: string;
  branch_code: string;
  name: string;
  city?: string | null;
}

export function loadBranchNetworkLinkMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LINK_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveBranchNetworkLink(monitoringBranchCode: string, networkRecordId: string | null): void {
  if (typeof window === 'undefined' || !monitoringBranchCode) return;
  const key = monitoringBranchCode.trim().toUpperCase();
  const current = loadBranchNetworkLinkMap();
  if (networkRecordId) {
    current[key] = networkRecordId;
  } else {
    delete current[key];
  }
  try {
    localStorage.setItem(LINK_MAP_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

function stripCodeFormatting(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Extracts a canonical numeric core from branch codes like:
 * - "PHA-101" -> "101"
 * - "S0101"   -> "101"
 * - "S0047B"  -> "47B"
 * - "BR-02"   -> "2"
 * - "01"      -> "1"
 */
export function extractNumericBranchKey(code: string): string | null {
  const clean = code.trim().toUpperCase();
  const match = clean.match(/^[A-Z]*[-_\s]*0*(\d+)([A-Z]?)$/);
  if (!match) return null;
  const digits = match[1];
  const suffix = match[2] || '';
  if (!digits) return null;
  return `${digits}${suffix}`;
}

function areCitiesCompatible(cityA?: string | null, cityB?: string | null): boolean {
  if (!cityA || !cityB) return false;
  return normalizeCityName(cityA).toLowerCase() === normalizeCityName(cityB).toLowerCase();
}

export function matchBranchNetworkRecord(
  branch: MonitoringBranchLike,
  records: BranchNetworkRecord[],
  manualLinkMap: Record<string, string> = loadBranchNetworkLinkMap()
): BranchNetworkMatchResult {
  if (!branch || !Array.isArray(records) || records.length === 0) {
    return { record: null, reason: null };
  }

  const targetCodeUpper = branch.branch_code.trim().toUpperCase();
  const targetCodeLower = targetCodeUpper.toLowerCase();
  const targetStripped = stripCodeFormatting(targetCodeUpper);
  const targetNameLower = branch.name.trim().toLowerCase();

  // 1. Server-persisted explicit link on custom_fields.linked_branch_code
  const serverLinked = records.find((r) => {
    const linked = r.custom_fields?.linked_branch_code;
    return typeof linked === 'string' && linked.trim().toUpperCase() === targetCodeUpper;
  });
  if (serverLinked) {
    return { record: serverLinked, reason: 'manual' };
  }

  // 1b. Client localStorage manual override
  const manualId = manualLinkMap[targetCodeUpper];
  if (manualId) {
    if (manualId === '__UNLINKED__') {
      return { record: null, reason: null };
    }
    const foundManual = records.find((r) => r.id === manualId);
    if (foundManual) {
      return { record: foundManual, reason: 'manual' };
    }
  }

  // 2. Exact branch_code match
  const exactCode = records.find((r) => r.branch_code.trim().toLowerCase() === targetCodeLower);
  if (exactCode) {
    return { record: exactCode, reason: 'exact_code' };
  }

  // 3. Stripped alphanumeric code match (e.g. PHA101 === PHA-101)
  if (targetStripped) {
    const strippedMatch = records.find((r) => stripCodeFormatting(r.branch_code) === targetStripped);
    if (strippedMatch) {
      return { record: strippedMatch, reason: 'normalized_code' };
    }
  }

  // 4. Numeric branch key match (e.g. PHA-100 <-> S0100, PHA-101 <-> S0101)
  const targetNumericKey = extractNumericBranchKey(targetCodeUpper);
  if (targetNumericKey) {
    const numericCandidates = records.filter(
      (r) => extractNumericBranchKey(r.branch_code) === targetNumericKey
    );
    if (numericCandidates.length > 0) {
      const sameCityCandidate = numericCandidates.find((r) =>
        areCitiesCompatible(branch.city, r.city)
      );
      if (sameCityCandidate) {
        return { record: sameCityCandidate, reason: 'numeric_code' };
      }
      // Only auto-fallback across different cities if the monitoring code looks like a store/pharmacy code (e.g. PHA-101 -> S0101)
      if (/^(PHA|PH|S|SH)/i.test(targetCodeUpper) && numericCandidates.length === 1) {
        return { record: numericCandidates[0], reason: 'numeric_code' };
      }
    }
  }

  // 5. Exact normalized name match
  if (targetNameLower) {
    const nameMatch = records.find((r) => r.name.trim().toLowerCase() === targetNameLower);
    if (nameMatch) {
      return { record: nameMatch, reason: 'name' };
    }
  }

  return { record: null, reason: null };
}
