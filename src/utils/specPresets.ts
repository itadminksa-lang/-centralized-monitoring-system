/**
 * Smart Spec Presets & Clipboard Paste Parser
 *
 * Helps IT admins copy specs from Windows About / dxdiag / Excel / Notepad,
 * paste them directly into branch hardware fields, and keep a persistent
 * styled dropdown list of saved & pasted presets across all branches.
 */

import { BranchPcSpecProfile } from '../types/branchAssets.js';

export type SpecFieldKind = 'cpu' | 'dvr' | 'software' | 'antivirus';

export const DEFAULT_CPU_SPEC_PRESETS = [
  'Core i5 10th / 8GB / 256GB SSD',
  'Core i5 12th / 16GB / 512GB SSD',
  'Core i3 10th / 8GB / 256GB SSD',
  'Core i7 12th / 16GB / 512GB SSD',
  'Core i5 8th / 8GB / 256GB SSD',
  'Celeron / 4GB / 128GB SSD',
];

export const DEFAULT_DVR_PRESETS = [
  'Hikvision 8CH',
  'Hikvision 16CH',
  'Dahua 8CH',
  'Dahua 16CH',
  'Hikvision NVR 8CH',
];

export const DEFAULT_SOFTWARE_PRESETS = [
  'Win 11 Pro + Wasfaty + ERP POS',
  'Win 10 Pro + Wasfaty + ERP POS',
  'Win 11 Pro + ERP POS + Printer Drivers',
  'Win 10 Pro + ERP POS + Printer Drivers',
];

export const DEFAULT_ANTIVIRUS_PRESETS = [
  'Kaspersky Endpoint Security',
  'ESET Endpoint Security',
  'Windows Defender',
  'Bitdefender GravityZone',
];

const STORAGE_PREFIX = 'branch_assets_spec_presets_v1_';

export function loadSavedSpecPresets(kind: SpecFieldKind): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${kind}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0)
      .slice(0, 60);
  } catch {
    return [];
  }
}

export function saveSpecPresetsToStorage(kind: SpecFieldKind, items: string[]): string[] {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(clean);
    if (deduped.length >= 60) break;
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${kind}`, JSON.stringify(deduped));
    } catch {
      // Ignore quota errors
    }
  }
  return deduped;
}

function cleanWindowsCpuName(raw: string): string {
  let cleaned = raw
    .replace(/\(R\)/gi, '')
    .replace(/\(TM\)/gi, '')
    .replace(/\bCPU\b/gi, '')
    .replace(/\(\s*\d+\s*CPUs?\s*\).*$/i, '')
    // Fix common OCR typo: "Core 15-11500" -> "Core i5-11500", "Core 13-10100" -> "Core i3-10100"
    .replace(/\b(Core\s+)1([3579])(-\d{4,5}[A-Z]*)\b/gi, '$1i$2$3')
    .replace(/([a-z0-9])@/gi, '$1 @ ')
    .replace(/\s+/g, ' ')
    .trim();

  // Deduplicate repeated frequency like "2.90 GHz 2.90 GHz" -> "2.90GHz"
  cleaned = cleaned.replace(
    /(@\s*\d+(?:\.\d+)?\s*GHz)\s+\d+(?:\.\d+)?\s*GHz/i,
    '$1'
  );
  cleaned = cleaned.replace(/(\d+(?:\.\d+)?)\s+GHz/gi, '$1GHz');
  return cleaned.replace(/\s+/g, ' ').trim();
}

function cleanRamSize(raw: string): string {
  const mbMatch = raw.match(/(\d+(?:,\d{3})*)\s*MB/i);
  if (mbMatch) {
    const mb = Number(mbMatch[1].replace(/,/g, ''));
    if (Number.isFinite(mb) && mb > 0) {
      const gb = Math.max(1, Math.round(mb / 1024));
      return `${gb}GB RAM`;
    }
  }
  const gbMatch = raw.match(/(\d+(?:\.\d+)?)\s*GB/i);
  if (gbMatch) {
    const gb = Math.round(Number(gbMatch[1]));
    if (Number.isFinite(gb) && gb > 0) {
      return `${gb}GB RAM`;
    }
  }
  return '';
}

function cleanStorageSize(raw: string): string {
  const tbMatch = raw.match(/(\d+(?:\.\d+)?)\s*TB(?:\s*(SSD|NVMe|HDD))?/i);
  if (tbMatch) {
    const kind = tbMatch[2] ? tbMatch[2].toUpperCase() : 'SSD';
    return `${tbMatch[1]}TB ${kind}`;
  }
  const gbMatch = raw.match(/(\d+(?:\.\d+)?)\s*GB(?:\s*(SSD|NVMe|HDD))?/i);
  if (gbMatch) {
    const kind = gbMatch[2] ? gbMatch[2].toUpperCase() : 'SSD';
    return `${Math.round(Number(gbMatch[1]))}GB ${kind}`;
  }
  return '';
}

export interface ParsedSpecPasteResult {
  selectedValue: string;
  extractedPresets: string[];
  wasWindowsSystemInfo: boolean;
  pcProfile?: BranchPcSpecProfile;
}

/**
 * Parses pasted text cleanly:
 * - Detects Windows "About PC" / "dxdiag" / "systeminfo" blocks (for CPU/RAM/SSD)
 * - Supports multi-line pasted lists (adds every unique line into dropdown presets)
 * - Supports clean single-line paste
 */
export function parsePastedSpecText(
  rawText: string,
  kind: SpecFieldKind = 'cpu'
): ParsedSpecPasteResult {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return { selectedValue: '', extractedPresets: [], wasWindowsSystemInfo: false };
  }

  const lines = normalized
    .split('\n')
    .map((l) => l.replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  if (kind === 'cpu') {
    const fullPcProfile = parseFullPcSpecDump(normalized);
    if (fullPcProfile) {
      return {
        selectedValue: fullPcProfile.raw_summary,
        extractedPresets: [fullPcProfile.raw_summary],
        wasWindowsSystemInfo: true,
        pcProfile: fullPcProfile,
      };
    }

    const cpuLine = lines.find((l) => /^(processor|cpu|processor name)\s*[:\s]/i.test(l));
    const ramLine = lines.find((l) =>
      /^(installed ram|memory|installed physical memory|ram)\s*[:\s]/i.test(l)
    );
    const diskLine = lines.find((l) =>
      /^(storage|disk|drive|ssd|hard disk)\s*[:\s]/i.test(l)
    );

    if (cpuLine || ramLine) {
      const cpu = cpuLine
        ? cleanWindowsCpuName(cpuLine.replace(/^(processor name|processor|cpu)\s*:?\s*/i, ''))
        : '';
      const ram = ramLine
        ? cleanRamSize(ramLine.replace(/^(installed physical memory|installed ram|memory|ram)\s*:?\s*/i, ''))
        : '';
      const disk = diskLine
        ? cleanStorageSize(diskLine.replace(/^(hard disk|storage|disk|drive|ssd)\s*:?\s*/i, ''))
        : '';

      const combined = [cpu, ram, disk].filter(Boolean).join(' / ').slice(0, 200);
      if (combined) {
        return {
          selectedValue: combined,
          extractedPresets: [combined],
          wasWindowsSystemInfo: true,
        };
      }
    }
  }

  // Multi-line pasted list (e.g. copied multiple specs from Excel or Notepad)
  const ignoredHeaders = new Set([
    'cpu / ram / ssd spec',
    'cpu / ram spec',
    'cpu_ram_spec',
    'dvr / nvr model',
    'computer software',
    'antivirus program',
  ]);

  const uniqueLines: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const clean = line.slice(0, 200).trim();
    if (!clean || ignoredHeaders.has(clean.toLowerCase())) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueLines.push(clean);
  }

  if (uniqueLines.length === 0) {
    return { selectedValue: '', extractedPresets: [], wasWindowsSystemInfo: false };
  }

  return {
    selectedValue: uniqueLines[0],
    extractedPresets: uniqueLines,
    wasWindowsSystemInfo: false,
  };
}

const KNOWN_PC_LABELS = new Map<string, string>([
  ['computer name', 'computer_name'],
  ['device name', 'computer_name'],
  ['hostname', 'computer_name'],
  ['manufacturer', 'manufacturer'],
  ['system manufacturer', 'manufacturer'],
  ['model', 'model'],
  ['system model', 'model'],
  ['serial number', 'serial_number'],
  ['service tag', 'serial_number'],
  ['motherboard', 'motherboard'],
  ['baseboard', 'motherboard'],
  ['bios version', 'bios_version'],
  ['bios', 'bios_version'],
  ['operating system', 'operating_system'],
  ['os name', 'operating_system'],
  ['os version', 'os_version'],
  ['processor', 'processor'],
  ['cpu', 'processor'],
  ['cores/threads', 'cores_threads'],
  ['cores / threads', 'cores_threads'],
  ['total ram', 'total_ram'],
  ['installed ram', 'total_ram'],
  ['memory type', 'memory_type'],
  ['ram type', 'memory_type'],
  ['memory speed (bus)', 'memory_speed'],
  ['memory speed', 'memory_speed'],
  ['total ram slots', 'total_slots'],
  ['used ram slots', 'used_slots'],
  ['wied ram slots', 'used_slots'],
  ['free ram slots', 'free_slots'],
]);

const SECTION_HEADINGS = new Set([
  'computer',
  'processor',
  'memory (ram)',
  'memory',
  'storage',
  'graphics',
  'network',
]);

function normalizeRamType(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^DDRA$/, 'DDR4')
    .replace(/^DDRS$/, 'DDR5')
    .replace(/^DDRB$/, 'DDR3');
}

function normalizeLabelKey(line: string): string {
  return line.replace(/[:：]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function buildPcProfileRawSummary(profile: Partial<BranchPcSpecProfile>): string {
  const makeModel = [
    (profile.manufacturer || '').replace(/\s*(Inc\.|Corp\.|Corporation|Ltd\.?)$/i, '').trim(),
    (profile.model || '').trim(),
  ]
    .filter((part, idx, arr) => {
      if (!part) return false;
      if (idx === 1 && arr[0] && part.toLowerCase().startsWith(arr[0].toLowerCase())) {
        return false;
      }
      return true;
    })
    .join(' ')
    .trim();

  const snPart = profile.serial_number ? `${makeModel ? ' ' : ''}(S/N: ${profile.serial_number})` : '';
  const devicePart = `${makeModel}${snPart}`.trim() || profile.computer_name || '';

  // Condense processor for 1-line summary
  const cpuCompact = (profile.processor || '')
    .replace(/\(\d+\s*cores?\/\d+\s*threads?\)/i, '')
    .replace(/\bIntel\s+Core\b/i, 'Core')
    .replace(/\s+/g, ' ')
    .trim();

  const parts = [
    devicePart,
    cpuCompact,
    profile.ram_summary || '',
    profile.storage_summary || '',
  ].filter(Boolean);

  return parts.join(' | ').slice(0, 200);
}

/**
 * Parses multi-line PC inventory / diagnostic tool dumps (label-above-value or Key: Value),
 * fixes common OCR typos (DDRA->DDR4, Core 15->Core i5, Wied->Used), and extracts all drives.
 */
export function parseFullPcSpecDump(
  rawText: string,
  label = 'PC-1',
  id?: string
): BranchPcSpecProfile | null {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return null;

  const lines = normalized
    .split('\n')
    .map((l) => l.replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  if (lines.length < 3) return null;

  const fields: Record<string, string> = {};
  let storageStartIndex = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const cleanLower = normalizeLabelKey(line);

    if (cleanLower === 'storage') {
      storageStartIndex = i + 1;
      break;
    }

    // Check inline "Key: Value" first
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const maybeKey = normalizeLabelKey(line.slice(0, colonIdx));
      const maybeVal = line.slice(colonIdx + 1).trim();
      const mapped = KNOWN_PC_LABELS.get(maybeKey);
      if (mapped && maybeVal) {
        fields[mapped] = maybeVal;
        continue;
      }
    }

    const mapped = KNOWN_PC_LABELS.get(cleanLower);
    if (mapped) {
      // Look ahead for the value on the next non-duplicate label line
      let j = i + 1;
      if (j < lines.length && normalizeLabelKey(lines[j]) === cleanLower) {
        j += 1;
      }
      if (j < lines.length) {
        const nextLine = lines[j];
        const nextLower = normalizeLabelKey(nextLine);
        if (!KNOWN_PC_LABELS.has(nextLower) && !SECTION_HEADINGS.has(nextLower)) {
          if (!fields[mapped]) {
            fields[mapped] = nextLine;
          }
          i = j;
        }
      }
    }
  }

  // Must match at least 2 structured PC fields to classify as full PC hardware dump
  const matchedSignals = [
    fields.computer_name,
    fields.manufacturer,
    fields.model,
    fields.serial_number,
    fields.processor,
    fields.total_ram,
    fields.operating_system,
  ].filter(Boolean).length;

  if (matchedSignals < 2) {
    return null;
  }

  // Parse storage section cleanly
  const storageDetails: string[] = [];
  const compactDisks: string[] = [];

  if (storageStartIndex !== -1 && storageStartIndex < lines.length) {
    const storageLines = lines.slice(storageStartIndex);
    const freeSpaceLines: string[] = [];
    const driveEntries: { model: string; size: string; kind: string }[] = [];

    let pendingModel = '';
    let pendingSize = '';

    for (const sLine of storageLines) {
      const lower = sLine.toLowerCase();

      // Capture "106 GB free of 222 GB"
      if (/\d+(?:\.\d+)?\s*(?:gb|tb)\s+free\s+of\s+\d+(?:\.\d+)?\s*(?:gb|tb)/i.test(sLine)) {
        freeSpaceLines.push(sLine);
        continue;
      }

      // Skip OCR artifacts & section headings like "Disk 1", "Grape C", "DD"
      if (
        /^disk\s*\d+$/i.test(sLine) ||
        /^grape\s+[a-z0-9]$/i.test(sLine) ||
        sLine.length <= 3
      ) {
        continue;
      }

      // Single-line full drive entry e.g. "SKHynix HFS256GDE9X081N 238 GB SSD NVMe"
      const fullDriveMatch = sLine.match(
        /^(.+?)\s+(\d+(?:\.\d+)?\s*(?:GB|TB))\s+((?:SSD|NVMe|HDD|SATA)(?:\s+(?:SSD|NVMe|HDD|SATA))?)$/i
      );
      if (fullDriveMatch) {
        if (pendingModel || pendingSize) {
          driveEntries.push({ model: pendingModel, size: pendingSize, kind: 'SSD' });
          pendingModel = '';
          pendingSize = '';
        }
        driveEntries.push({
          model: fullDriveMatch[1].trim(),
          size: fullDriveMatch[2].replace(/\s+/g, ' ').toUpperCase(),
          kind: fullDriveMatch[3].toUpperCase(),
        });
        continue;
      }

      // Size-only line e.g. "224 GB"
      if (/^\d+(?:\.\d+)?\s*(?:GB|TB)$/i.test(sLine)) {
        pendingSize = sLine.replace(/\s+/g, ' ').toUpperCase();
        continue;
      }

      // Type-only line e.g. "SSD SATA" or "SSD NVMe" or "HDD"
      if (/^(?:SSD|NVMe|HDD|SATA)(?:\s+(?:SSD|NVMe|HDD|SATA))*$/i.test(sLine)) {
        driveEntries.push({
          model: pendingModel || 'Drive',
          size: pendingSize,
          kind: sLine.toUpperCase(),
        });
        pendingModel = '';
        pendingSize = '';
        continue;
      }

      // Likely drive model line e.g. "KINGSTON SA400537240G"
      if (pendingModel && pendingSize) {
        driveEntries.push({ model: pendingModel, size: pendingSize, kind: 'SSD' });
        pendingSize = '';
      }
      pendingModel = sLine;
    }

    if (pendingModel || pendingSize) {
      driveEntries.push({ model: pendingModel || 'Drive', size: pendingSize, kind: 'SSD' });
    }

    driveEntries.forEach((d, idx) => {
      const freeInfo = freeSpaceLines[idx] ? ` (${freeSpaceLines[idx]})` : '';
      const sizeKind = [d.size, d.kind].filter(Boolean).join(' ');
      const detail = [d.model, sizeKind].filter(Boolean).join(' • ') + freeInfo;
      if (detail.trim()) storageDetails.push(detail.trim());

      const brandToken = d.model.split(/\s+/)[0] || '';
      const compact = [sizeKind, brandToken && brandToken !== 'Drive' ? `(${brandToken})` : '']
        .filter(Boolean)
        .join(' ');
      if (compact) compactDisks.push(compact);
    });

    // If freeSpaceLines existed without parsed drive entries
    if (driveEntries.length === 0 && freeSpaceLines.length > 0) {
      storageDetails.push(...freeSpaceLines);
    }
  }

  const cpuClean = fields.processor ? cleanWindowsCpuName(fields.processor) : '';
  const processorFormatted = [
    cpuClean,
    fields.cores_threads ? `(${fields.cores_threads})` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const ramBase = [
    fields.total_ram ? fields.total_ram.replace(/\s+/g, ' ').trim() : '',
    fields.memory_type ? normalizeRamType(fields.memory_type) : '',
  ]
    .filter(Boolean)
    .join(' ');
  const ramSpeed = fields.memory_speed ? `• ${fields.memory_speed}` : '';
  const ramSlots =
    fields.used_slots && fields.total_slots
      ? `(${fields.used_slots}/${fields.total_slots} Slots)`
      : fields.total_slots
      ? `(${fields.total_slots} Slots)`
      : '';
  const ramSummary = [ramBase, ramSpeed, ramSlots].filter(Boolean).join(' ').trim();

  const storageSummary = compactDisks.join(' + ');

  const profileBase: BranchPcSpecProfile = {
    id: id || `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: label.trim() || 'PC-1',
    computer_name: (fields.computer_name || '').slice(0, 100),
    manufacturer: (fields.manufacturer || '').slice(0, 100),
    model: (fields.model || '').slice(0, 100),
    serial_number: (fields.serial_number || '').slice(0, 100),
    motherboard: (fields.motherboard || '').slice(0, 120),
    bios_version: (fields.bios_version || '').slice(0, 60),
    operating_system: (fields.operating_system || '').slice(0, 120),
    os_version: (fields.os_version || '').slice(0, 60),
    processor: processorFormatted.slice(0, 160),
    ram_summary: ramSummary.slice(0, 120),
    storage_summary: storageSummary.slice(0, 160),
    storage_details: storageDetails.slice(0, 8),
    raw_summary: '',
  };

  profileBase.raw_summary = buildPcProfileRawSummary(profileBase);
  return profileBase;
}

export function buildCombinedBranchCpuSummary(profiles: BranchPcSpecProfile[]): string {
  if (!profiles || profiles.length === 0) return '';
  if (profiles.length === 1) {
    return (profiles[0].raw_summary || buildPcProfileRawSummary(profiles[0])).slice(0, 200);
  }
  return profiles
    .map((p, idx) => {
      const tag = p.label || `PC-${idx + 1}`;
      const shortModel = p.model || p.computer_name || 'PC';
      const shortSpec = [shortModel, p.ram_summary.split('•')[0]?.trim()].filter(Boolean).join(' ');
      return `${tag}: ${shortSpec}`;
    })
    .join(' | ')
    .slice(0, 200);
}

export function mergeOsIntoComputerSoftware(currentSoftware: string, operatingSystem: string): string {
  const osClean = operatingSystem.trim();
  if (!osClean) return currentSoftware.trim();
  const cur = currentSoftware.trim();
  if (!cur) return osClean.slice(0, 200);

  const curLower = cur.toLowerCase();
  const osLower = osClean.toLowerCase();
  if (curLower.includes(osLower)) return cur;

  // Detect abbreviated Windows mention like "Win 11 Pro" matching "Microsoft Windows 11 Pro 64-bit"
  const winVer = osClean.match(/Windows\s+(\d+(?:\s+Pro|\s+Home|\s+Enterprise)?)/i)?.[1];
  if (winVer && curLower.includes(`win ${winVer.toLowerCase()}`)) {
    return cur;
  }

  return `${osClean} + ${cur}`.slice(0, 200);
}
