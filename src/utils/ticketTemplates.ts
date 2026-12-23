import {
  BranchNetworkRecord,
  CustomColumnDefinition,
} from '../types/branchNetwork.js';
import { DEFAULT_CUSTOM_COLUMNS } from '../data/branchNetworkSeed.js';

export type SupportTicketIssueType =
  | 'outage'
  | 'sim_inactive'
  | 'slow_speed'
  | 'router_failure'
  | 'general';

export interface TicketIssueDefinition {
  id: SupportTicketIssueType;
  labelAr: string;
  labelEn: string;
  ar: string;
  en: string;
}

export const SUPPORT_TICKET_ISSUES: TicketIssueDefinition[] = [
  {
    id: 'outage',
    labelAr: 'انقطاع الإنترنت',
    labelEn: 'Internet Down',
    ar: 'انقطاع كامل للإنترنت',
    en: 'Complete Internet Outage',
  },
  {
    id: 'sim_inactive',
    labelAr: 'الشريحة مفصولة / بدون إشارة',
    labelEn: 'SIM No Signal / Inactive',
    ar: 'الشريحة لا تستقبل إشارة / مفصولة',
    en: 'SIM No Signal / Deactivated',
  },
  {
    id: 'slow_speed',
    labelAr: 'بطء وتقطع الاتصال',
    labelEn: 'Slow Speed / Latency',
    ar: 'بطء شديد وتقطع في الاتصال',
    en: 'Slow Speed / High Latency',
  },
  {
    id: 'router_failure',
    labelAr: 'عطل الراوتر',
    labelEn: 'Router Failure',
    ar: 'عطل في جهاز الراوتر / إعادة تشغيل متكرر',
    en: 'Router Hardware Failure / Rebooting',
  },
  {
    id: 'general',
    labelAr: 'دعم فني عام',
    labelEn: 'General Line Check',
    ar: 'طلب فحص وصيانة خط الاتصال',
    en: 'Line Check & Technical Support',
  },
];

export interface GeneratedTicketBundle {
  issue: TicketIssueDefinition;
  arabicText: string;
  englishText: string;
  combinedText: string;
}

function formatStatusAr(branch: BranchNetworkRecord): string {
  const base =
    branch.status === 'closed'
      ? 'مغلق (Closed)'
      : branch.status === 'maintenance'
      ? 'صيانة (Maintenance)'
      : 'نشط (Active)';
  return typeof branch.ping_ms === 'number' ? `${base} (${branch.ping_ms}ms)` : base;
}

function formatStatusEn(branch: BranchNetworkRecord): string {
  const base =
    branch.status === 'closed'
      ? 'Closed'
      : branch.status === 'maintenance'
      ? 'Maintenance'
      : 'Active';
  return typeof branch.ping_ms === 'number' ? `${base} (${branch.ping_ms}ms)` : base;
}

function formatColumnLine(
  col: CustomColumnDefinition,
  branch: BranchNetworkRecord,
  lang: 'ar' | 'en'
): string | null {
  switch (col.id) {
    case 'branch_code': {
      const name = branch.name?.trim();
      const val = name ? `${branch.branch_code} (${name})` : branch.branch_code;
      return lang === 'ar' ? `كود الفرع: ${val}` : `Code: ${val}`;
    }
    case 'city': {
      const val = branch.city?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `المدينة: ${val}` : `City: ${val}`;
    }
    case 'district': {
      const val = branch.district?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `المنطقة: ${val}` : `District: ${val}`;
    }
    case 'address': {
      const val = branch.address?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `العنوان: ${val}` : `Address: ${val}`;
    }
    case 'sim_number': {
      const val = branch.sim_number?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `رقم الهاتف/العقد (SIM): ${val}` : `SIM No: ${val}`;
    }
    case 'operator': {
      const val = branch.operator?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `المشغل: ${val}` : `Operator: ${val}`;
    }
    case 'sim_serial': {
      const val = branch.sim_serial?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `الرقم التسلسلي (SIM ICCID): ${val}` : `SIM ICCID: ${val}`;
    }
    case 'service_number': {
      const val = branch.service_number?.trim() || (lang === 'ar' ? 'لا يوجد' : 'N/A');
      return lang === 'ar' ? `رقم الخدمة: ${val}` : `Service No: ${val}`;
    }
    case 'router_model': {
      const val = branch.router_model?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `موديل الراوتر: ${val}` : `Router: ${val}`;
    }
    case 'vendor': {
      const val = branch.vendor?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `المورد: ${val}` : `Vendor: ${val}`;
    }
    case 'status': {
      return lang === 'ar'
        ? `الحالة: ${formatStatusAr(branch)}`
        : `Status: ${formatStatusEn(branch)}`;
    }
    case 'google_maps': {
      const val = branch.google_maps_url?.trim() || (lang === 'ar' ? 'غير متوفر' : 'N/A');
      return lang === 'ar' ? `موقع الفرع (Maps): ${val}` : `Maps: ${val}`;
    }
    case 'actions':
      return null;
    default: {
      if (!col.isCustom) return null;
      const rawVal = branch.custom_fields?.[col.id];
      const strVal =
        rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== ''
          ? String(rawVal).trim()
          : lang === 'ar'
          ? 'غير متوفر'
          : 'N/A';
      return `${col.label}: ${strVal}`;
    }
  }
}

/**
 * Generates compact Arabic & English support tickets structured 1-to-1
 * according to the visible columns in Branch Network, SIM & Routers
 * (including any dynamically added custom columns).
 */
export function buildCompactSupportTicket(
  branch: BranchNetworkRecord,
  issueType: SupportTicketIssueType | string = 'outage',
  customNote?: string,
  columns: CustomColumnDefinition[] = DEFAULT_CUSTOM_COLUMNS
): GeneratedTicketBundle {
  const issue =
    SUPPORT_TICKET_ISSUES.find((item) => item.id === issueType) || SUPPORT_TICKET_ISSUES[0];

  const activeColumns = (columns && columns.length > 0 ? columns : DEFAULT_CUSTOM_COLUMNS).filter(
    (c) => c.visible && c.id !== 'actions'
  );

  const note = customNote?.trim();

  const arabicColumnLines = activeColumns
    .map((col) => formatColumnLine(col, branch, 'ar'))
    .filter((line): line is string => Boolean(line));

  const englishColumnLines = activeColumns
    .map((col) => formatColumnLine(col, branch, 'en'))
    .filter((line): line is string => Boolean(line));

  const arabicLines = [
    `بلاغ دعم فني — ${issue.ar}`,
    ...arabicColumnLines,
    ...(note ? [`ملاحظة: ${note}`] : []),
  ];

  const englishLines = [
    `Support Ticket — ${issue.en}`,
    ...englishColumnLines,
    ...(note ? [`Note: ${note}`] : []),
  ];

  const arabicText = arabicLines.join('\n');
  const englishText = englishLines.join('\n');

  return {
    issue,
    arabicText,
    englishText,
    combinedText: `${arabicText}\n\n${englishText}`,
  };
}
