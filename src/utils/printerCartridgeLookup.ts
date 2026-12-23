/**
 * Deterministic Printer Cartridge / Consumable Supply Lookup + Manual Override
 *
 * USB-connected printers (like HP LaserJet Pro MFP M127-M128 PCLmS) do not expose
 * toner cartridge part numbers over Windows USB / PCLmS drivers.
 * This utility maps manufacturer + model + driver/printer name deterministically to
 * the exact OEM cartridge or thermal roll, while allowing admin manual overrides
 * synced both to the Central Control Plane server and local browser cache.
 */

export type CartridgeResolutionSource = 'manual' | 'auto_model' | 'generic_brand' | 'unknown';

export interface CartridgeLookupInput {
  id?: string;
  printer_id?: string;
  printer_name?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  printer_type?: string | null;
  device_identifier?: string | null;
}

export interface ResolvedCartridgeInfo {
  supplyModel: string;
  source: CartridgeResolutionSource;
  defaultAutoModel: string | null;
  note: string;
}

interface CartridgeRule {
  pattern: RegExp;
  brandHint?: RegExp;
  supplyModel: string;
  note: string;
}

export const CARTRIDGE_OVERRIDES_STORAGE_KEY = 'cpm_printer_cartridge_overrides_v1';
export const CARTRIDGE_OVERRIDES_EVENT = 'cpm-cartridge-overrides-updated';

const CARTRIDGE_RULES: CartridgeRule[] = [
  // HP LaserJet Monochrome
  {
    pattern: /\b(?:M125|M126|M127|M128|M201|M225)(?![0-9])|M127-M128/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 83A (CF283A)',
    note: 'Standard black toner (1,500 pages). High yield: HP 83X (CF283X).',
  },
  {
    pattern: /\b(?:P1102|P1106|P1108|P1109|M1130|M1132|M1136|M1212|M1214|M1217)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 85A (CE285A)',
    note: 'Standard black toner (1,600 pages).',
  },
  {
    pattern: /\b(?:M102|M104|M130|M132)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 17A (CF217A) + Drum 19A',
    note: 'Toner CF217A (1,600 pages) with separate imaging drum CF219A.',
  },
  {
    pattern: /\b(?:M107|M135|M137)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 106A (W1106A)',
    note: 'Standard black toner (1,000 pages).',
  },
  {
    pattern: /\b(?:M15|M16|M28|M29)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 48A (CF248A)',
    note: 'Compact LaserJet toner (1,000 pages).',
  },
  {
    pattern: /\b(?:M109|M110|M111|M139|M140|M141)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 150A (W1500A)',
    note: 'Standard black toner (975 pages).',
  },
  {
    pattern: /\b(?:M209|M211|M234|M236)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 136A (W1360A)',
    note: 'High yield option: HP 136X (W1360X).',
  },
  {
    pattern: /\b(?:M402|M403|M426|M427)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 26A (CF226A)',
    note: 'Standard black toner (3,100 pages). High yield: HP 26X (CF226X).',
  },
  {
    pattern: /\b(?:M404|M405|M428|M429|M304|M305)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 59A (CF259A)',
    note: 'Standard black toner (3,000 pages). High yield: HP 59X (CF259X).',
  },
  {
    pattern: /\b(?:4003|4004|4103|4104)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 151A (W1510A)',
    note: 'Enterprise LaserJet Pro toner (3,050 pages). High yield: HP 151X.',
  },
  {
    pattern: /\b(?:P2035|P2055)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 05A (CE505A)',
    note: 'Standard black toner (2,300 pages). High yield for P2055: HP 05X.',
  },
  {
    pattern: /\b(?:P1005|P1006|P1007|P1008)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 35A (CB435A)',
    note: 'Standard black toner (1,500 pages).',
  },
  {
    pattern: /\b(?:P1505|M1120|M1522)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 36A (CB436A)',
    note: 'Standard black toner (2,000 pages).',
  },
  {
    pattern: /\b(?:P1566|P1606|M1536)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 78A (CE278A)',
    note: 'Standard black toner (2,100 pages).',
  },
  {
    pattern: /\b(?:1010|1012|1015|1018|1020|1022|3015|3020|3030|3050|3052|3055|M1005|M1319)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 12A (Q2612A)',
    note: 'Classic HP black toner (2,000 pages).',
  },
  {
    pattern: /\b(?:1160|1320|3390|3392)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 49A (Q5949A)',
    note: 'Standard black toner (2,500 pages).',
  },
  {
    pattern: /\b(?:P3015|M521|M525)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 55A (CE255A)',
    note: 'High capacity option: HP 55X (CE255X).',
  },
  {
    pattern: /\b(?:M501|M506|M507|M527|M528)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 87A (CF287A) / 89A',
    note: 'M506/M527 use HP 87A; M507/M528 use HP 89A.',
  },
  {
    pattern: /\b(?:M203|M227)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 30A (CF230A) + Drum 32A',
    note: 'Standard black toner (1,600 pages).',
  },
  // HP Color LaserJet & Smart Tank / OfficeJet
  {
    pattern: /\b(?:M254|M280|M281)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 202A / 203A (CF500A-503A)',
    note: '4-color CMYK toner set.',
  },
  {
    pattern: /\b(?:M454|M479)(?![0-9])/i,
    brandHint: /hp|hewlett|laserjet/i,
    supplyModel: 'HP 415A (W2030A-W2033A)',
    note: '4-color CMYK toner set.',
  },
  {
    pattern: /\b(?:Smart Tank|515|580|585|615|720|750|790)(?![0-9])/i,
    brandHint: /hp|hewlett|smart tank/i,
    supplyModel: 'HP GT53XL (Black) + GT52 (CMY)',
    note: 'Refill ink bottle set.',
  },
  {
    pattern: /\b(?:7740|7720|8710|8720|8210)(?![0-9])/i,
    brandHint: /hp|officejet/i,
    supplyModel: 'HP 955XL / 953XL Ink Cartridges',
    note: 'High-yield OfficeJet Pro CMYK ink.',
  },
  // Zebra Barcode / Label Printers
  {
    pattern: /\b(?:ZT230|ZT231|ZT410|ZT411|ZT420)(?![0-9])/i,
    brandHint: /zebra|zdesigner/i,
    supplyModel: '100×50mm Thermal Label + Wax Ribbon',
    note: 'Industrial thermal transfer label stock + ribbon.',
  },
  {
    pattern: /\b(?:GK420|GC420|GX420|GX430|ZD220|ZD230|ZD420|ZD421|ZD620|TLP2844|LP2844)(?![0-9])|ZDesigner/i,
    supplyModel: '100×50mm Direct Thermal Label Roll',
    note: 'Direct thermal pharmacy carton/barcode sticker roll (no toner/ribbon).',
  },
  // BIXOLON Receipt / Label Printers
  {
    pattern: /\b(?:SRP-?275|SRP275)(?![0-9])/i,
    supplyModel: '76mm Bond Roll + ERC-38 Ribbon',
    note: 'Impact dot-matrix receipt ribbon & paper roll.',
  },
  {
    pattern: /\b(?:SRP-?350|SRP-?E300|SRP-?330|SRP-?Q300|SRP-?F310|BIXOLON)\b/i,
    supplyModel: '80mm Thermal Receipt Roll (80×80mm)',
    note: 'Direct thermal POS receipt roll (no ink/toner needed).',
  },
  // Epson POS & EcoTank
  {
    pattern: /\b(?:TM-?T20|TM-?T82|TM-?T88|TM-?M30)(?![0-9])/i,
    supplyModel: '80mm Thermal Receipt Roll (80×80mm)',
    note: 'Direct thermal POS receipt roll.',
  },
  {
    pattern: /\b(?:L3110|L3150|L3210|L3250|L5190|L5290)(?![0-9])/i,
    brandHint: /epson/i,
    supplyModel: 'Epson 003 Ink Bottle Set',
    note: 'EcoTank refill ink bottles (BK/C/M/Y).',
  },
  // Canon & Brother
  {
    pattern: /\b(?:MF3010|LBP6000|LBP6020|LBP6030)(?![0-9])/i,
    brandHint: /canon/i,
    supplyModel: 'Canon 725 (CRG-725)',
    note: 'Standard black toner (1,600 pages).',
  },
  {
    pattern: /\b(?:MF232|MF237|MF244|MF247|LBP151)(?![0-9])/i,
    brandHint: /canon/i,
    supplyModel: 'Canon 737 (CRG-737)',
    note: 'Standard black toner (2,400 pages).',
  },
  {
    pattern: /\b(?:HL-L23|DCP-L25|MFC-L27)/i,
    brandHint: /brother/i,
    supplyModel: 'Brother TN-2320 / TN-2420',
    note: 'Laser toner (check L23xx=2320 vs L2350/2375=2420).',
  },
];

export function resolvePrinterCartridge(
  printer: CartridgeLookupInput,
  manualOverrides?: Record<string, string>
): ResolvedCartridgeInfo {
  const printerId = printer.id || printer.printer_id || '';
  const overrideRaw = printerId && manualOverrides ? manualOverrides[printerId] : undefined;
  const override = typeof overrideRaw === 'string' ? overrideRaw.trim() : '';

  const searchable = [
    printer.manufacturer || '',
    printer.model || '',
    printer.printer_name || '',
    printer.device_identifier || '',
  ]
    .join(' ')
    .trim();

  let defaultAutoModel: string | null = null;
  let defaultNote = 'No exact model match in OEM supply catalog — click Edit to enter cartridge manually.';

  for (const rule of CARTRIDGE_RULES) {
    if (rule.pattern.test(searchable)) {
      if (!rule.brandHint || rule.brandHint.test(searchable)) {
        defaultAutoModel = rule.supplyModel;
        defaultNote = rule.note;
        break;
      }
    }
  }

  // Fallback by brand / type if specific model number wasn't matched
  let genericSupply: string | null = null;
  let genericNote = '';
  if (!defaultAutoModel) {
    const typeLower = (printer.printer_type || '').toLowerCase();
    const mfgLower = (printer.manufacturer || '').toLowerCase();
    const nameLower = (printer.printer_name || '').toLowerCase();

    if (typeLower.includes('barcode') || mfgLower.includes('zebra') || nameLower.includes('zdesigner')) {
      genericSupply = '100×50mm Thermal Label Roll';
      genericNote = 'Auto-inferred from Barcode Label printer class.';
    } else if (typeLower.includes('receipt') || mfgLower.includes('bixolon') || nameLower.includes('bixolon')) {
      genericSupply = '80mm Thermal Receipt Roll';
      genericNote = 'Auto-inferred from Thermal Receipt printer class.';
    }
  }

  if (override) {
    return {
      supplyModel: override,
      source: 'manual',
      defaultAutoModel: defaultAutoModel || genericSupply,
      note: 'Manually verified / overridden by IT Admin.',
    };
  }

  if (defaultAutoModel) {
    return {
      supplyModel: defaultAutoModel,
      source: 'auto_model',
      defaultAutoModel,
      note: defaultNote,
    };
  }

  if (genericSupply) {
    return {
      supplyModel: genericSupply,
      source: 'generic_brand',
      defaultAutoModel: genericSupply,
      note: genericNote,
    };
  }

  return {
    supplyModel: 'Not Specified (Verify Manually)',
    source: 'unknown',
    defaultAutoModel: null,
    note: defaultNote,
  };
}

export function loadPrinterCartridgeOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CARTRIDGE_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
        clean[k] = v.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function savePrinterCartridgeOverrideLocal(printerId: string, supplyModel: string | null): Record<string, string> {
  const current = loadPrinterCartridgeOverrides();
  const next = { ...current };
  const trimmed = typeof supplyModel === 'string' ? supplyModel.trim() : '';
  if (trimmed) {
    next[printerId] = trimmed;
  } else {
    delete next[printerId];
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CARTRIDGE_OVERRIDES_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(CARTRIDGE_OVERRIDES_EVENT, { detail: next }));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function replacePrinterCartridgeOverridesLocal(overrides: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CARTRIDGE_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides || {}));
    window.dispatchEvent(new CustomEvent(CARTRIDGE_OVERRIDES_EVENT, { detail: overrides || {} }));
  } catch {
    // Ignore storage quota errors
  }
}
