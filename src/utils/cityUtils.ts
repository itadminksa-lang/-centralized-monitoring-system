/**
 * Saudi Arabia City & Regional Management Utilities
 *
 * Provides canonical normalization, Arabic translations, badges,
 * branch-name city inference, and quick-selector helpers for multi-branch Saudi operations.
 */

export interface SaudiCityMeta {
  id: string;
  nameEn: string;
  nameAr: string;
  emoji: string;
  codePrefix: string;
  aliases: string[];
}

export const SAUDI_CITIES: SaudiCityMeta[] = [
  {
    id: 'makkah',
    nameEn: 'Makkah',
    nameAr: 'مكة المكرمة',
    emoji: '🕋',
    codePrefix: 'MAK',
    aliases: ['makkah', 'mecca', 'makkah al mukarramah', 'mak', 'مكة', 'مكة المكرمة'],
  },
  {
    id: 'madinah',
    nameEn: 'Madinah',
    nameAr: 'المدينة المنورة',
    emoji: '🕌',
    codePrefix: 'MED',
    aliases: ['madinah', 'medina', 'madina', 'al madinah', 'med', 'المدينة', 'المدينة المنورة'],
  },
  {
    id: 'jeddah',
    nameEn: 'Jeddah',
    nameAr: 'جدة',
    emoji: '🌊',
    codePrefix: 'JED',
    aliases: ['jeddah', 'jiddah', 'jed', 'جدة'],
  },
  {
    id: 'riyadh',
    nameEn: 'Riyadh',
    nameAr: 'الرياض',
    emoji: '🏙️',
    codePrefix: 'RUH',
    aliases: ['riyadh', 'ar riyadh', 'ruh', '01', 'الرياض'],
  },
  {
    id: 'taif',
    nameEn: 'Taif',
    nameAr: 'الطائف',
    emoji: '🌸',
    codePrefix: 'TAIF',
    aliases: ['taif', 'at taif', 'tayif', 'الطائف'],
  },
  {
    id: 'abha',
    nameEn: 'Abha',
    nameAr: 'أبها',
    emoji: '⛰️',
    codePrefix: 'ABHA',
    aliases: ['abha', 'asir', 'khamis mushait', 'khamis', 'أبها', 'خميس مشيط'],
  },
  {
    id: 'dammam',
    nameEn: 'Dammam',
    nameAr: 'الدمام',
    emoji: '⚓',
    codePrefix: 'DMM',
    aliases: ['dammam', 'khobar', 'al khobar', 'dhahran', 'eastern', 'jubail', 'الدمام', 'الخبر'],
  },
  {
    id: 'tabuk',
    nameEn: 'Tabuk',
    nameAr: 'تبوك',
    emoji: '🏜️',
    codePrefix: 'TBK',
    aliases: ['tabuk', 'tabouk', 'تبوك'],
  },
  {
    id: 'qassim',
    nameEn: 'Qassim',
    nameAr: 'القصيم',
    emoji: '🌴',
    codePrefix: 'QAS',
    aliases: ['qassim', 'al qassim', 'buraidah', 'unaizah', 'القصيم', 'بريدة'],
  },
  {
    id: 'jazan',
    nameEn: 'Jazan',
    nameAr: 'جازان',
    emoji: '🌴',
    codePrefix: 'JZN',
    aliases: ['jazan', 'jizan', 'gizan', 'sabya', 'abu arish', 'جازان', 'جيزان'],
  },
  {
    id: 'yanbu',
    nameEn: 'Yanbu',
    nameAr: 'ينبع',
    emoji: '⚓',
    codePrefix: 'YNB',
    aliases: ['yanbu', 'yanbo', 'ينبع'],
  },
  {
    id: 'najran',
    nameEn: 'Najran',
    nameAr: 'نجران',
    emoji: '🏜️',
    codePrefix: 'NJR',
    aliases: ['najran', 'نجران'],
  },
  {
    id: 'al-ahsa',
    nameEn: 'Al-Ahsa',
    nameAr: 'الأحساء',
    emoji: '🌴',
    codePrefix: 'HOF',
    aliases: ['al-ahsa', 'ahsa', 'hofuf', 'al hofuf', 'الأحساء', 'الهفوف'],
  },
  {
    id: 'hail',
    nameEn: 'Hail',
    nameAr: 'حائل',
    emoji: '⛰️',
    codePrefix: 'HAS',
    aliases: ['hail', 'ha il', 'حائل'],
  },
  {
    id: 'baha',
    nameEn: 'Al-Baha',
    nameAr: 'الباحة',
    emoji: '⛰️',
    codePrefix: 'ABT',
    aliases: ['baha', 'al baha', 'al-baha', 'albaha', 'الباحة'],
  },
  {
    id: 'hafr-al-batin',
    nameEn: 'Hafr Al-Batin',
    nameAr: 'حفر الباطن',
    emoji: '🏜️',
    codePrefix: 'HBT',
    aliases: ['hafr al-batin', 'hafr al batin', 'hafr', 'hafar', 'حفر الباطن'],
  },
  {
    id: 'al-kharj',
    nameEn: 'Al-Kharj',
    nameAr: 'الخرج',
    emoji: '🌴',
    codePrefix: 'KJH',
    aliases: ['al-kharj', 'al kharj', 'kharj', 'alkharj', 'الخرج'],
  },
  {
    id: 'kaec',
    nameEn: 'KAEC',
    nameAr: 'مدينة الملك عبدالله الاقتصادية',
    emoji: '🌊',
    codePrefix: 'KAEC',
    aliases: ['kaec', 'king abdullah economic city', 'مدينة الملك عبدالله الاقتصادية'],
  },
  {
    id: 'sabbar',
    nameEn: 'Sabbar',
    nameAr: 'صعبر',
    emoji: '🏜️',
    codePrefix: 'SBR',
    aliases: ['sabbar', 'sabar', 'saabar', 'صعبر'],
  },
];

const EMPTY_CITY_TOKENS = new Set(['unknown', 'n/a', 'na', '-', '—', 'none', 'null', 'undefined', 'city not set']);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalizes any freeform city string into its standard canonical name.
 * e.g. "jeddah" -> "Jeddah", "makkah" -> "Makkah", "madina" -> "Madinah"
 */
export function normalizeCityName(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return 'Unknown';
  const clean = raw.trim().toLowerCase();
  if (!clean || EMPTY_CITY_TOKENS.has(clean)) return 'Unknown';

  for (const city of SAUDI_CITIES) {
    if (
      city.id === clean ||
      city.nameEn.toLowerCase() === clean ||
      city.aliases.includes(clean)
    ) {
      return city.nameEn;
    }
  }

  // Word-boundary fallback for multi-word strings like "Jeddah Region" or "Makkah Al-Mukarramah"
  for (const city of SAUDI_CITIES) {
    const matched = city.aliases.some((alias) => {
      if (alias.length < 3 || alias === '01') return false;
      return new RegExp(`(^|\\s|-)${escapeRegex(alias)}($|\\s|-)`, 'i').test(clean);
    });
    if (matched) return city.nameEn;
  }

  return raw
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Extracts an explicit city from a branch name when present
 * (e.g. "Al Mujtama Jeddah Pharmacy 6" -> "Jeddah").
 */
export function detectCityFromBranchName(branchName: string | null | undefined): string | null {
  if (!branchName || typeof branchName !== 'string') return null;
  const text = branchName.trim();
  if (!text) return null;

  for (const city of SAUDI_CITIES) {
    const candidates = [city.nameEn, ...city.aliases.filter((a) => a.length >= 4)];
    for (const token of candidates) {
      if (new RegExp(`(^|\\s|-)${escapeRegex(token)}($|\\s|-|\\d)`, 'i').test(text)) {
        return city.nameEn;
      }
    }
  }
  return null;
}

/**
 * Resolves the effective city for display/filtering, falling back to branch name
 * if the stored city is missing or Unknown.
 */
export function resolveEffectiveBranchCity(
  city: string | null | undefined,
  branchName?: string | null
): string {
  const normalized = normalizeCityName(city);
  if (normalized !== 'Unknown') return normalized;
  return detectCityFromBranchName(branchName) || 'Unknown';
}

export interface BranchMetadataIssue {
  suggestedCity?: string;
  suggestedName?: string;
  reasons: string[];
}

/**
 * Checks whether a branch has missing city, city-vs-name mismatch, or truncated Leading name.
 */
export function detectBranchMetadataIssue(branch: {
  name: string;
  city?: string | null;
}): BranchMetadataIssue | null {
  const normCity = normalizeCityName(branch.city);
  const cityInName = detectCityFromBranchName(branch.name);
  const reasons: string[] = [];
  let suggestedCity: string | undefined;
  let suggestedName: string | undefined;

  if (cityInName && normCity !== cityInName) {
    suggestedCity = cityInName;
    reasons.push(
      normCity === 'Unknown'
        ? `Missing city (name indicates ${cityInName})`
        : `City '${normCity}' conflicts with '${cityInName}' in branch name`
    );
  } else if (normCity === 'Unknown') {
    reasons.push('City is missing');
  }

  const leadingMatch = branch.name.trim().match(/^Al\s+Mujtama\s+Leading\s+(\d+[A-Z]?)$/i);
  if (leadingMatch) {
    suggestedName = `Al Mujtama Leading Pharmacy ${leadingMatch[1].toUpperCase()}`;
    reasons.push('Missing "Pharmacy" in branch name');
  }

  if (reasons.length === 0) return null;
  return { suggestedCity, suggestedName, reasons };
}

/**
 * Retrieves metadata for a city (English name, Arabic translation, emoji icon).
 */
export function getCityMetadata(cityName: string | null | undefined): {
  nameEn: string;
  nameAr: string;
  emoji: string;
  codePrefix: string;
} {
  const norm = normalizeCityName(cityName);
  if (norm === 'Unknown') {
    return {
      nameEn: 'City Not Set',
      nameAr: 'غير محدد',
      emoji: '📍',
      codePrefix: 'UNK',
    };
  }

  const found = SAUDI_CITIES.find((c) => c.nameEn.toLowerCase() === norm.toLowerCase());

  if (found) {
    return {
      nameEn: found.nameEn,
      nameAr: found.nameAr,
      emoji: found.emoji,
      codePrefix: found.codePrefix,
    };
  }

  return {
    nameEn: norm,
    nameAr: '',
    emoji: '📍',
    codePrefix: norm.substring(0, 3).toUpperCase(),
  };
}
