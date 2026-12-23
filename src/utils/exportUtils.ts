/**
 * Central Control Plane — Fleet & CEO Master Asset Export Utilities
 *
 * Supports Excel CSV (UTF-8 BOM) and Native Styled Excel XML/HTML (.xls)
 * for both Printer & Network Telemetry and Complete Branch IT Asset Inventory
 * (PCs, CPU/RAM, Monitors, Keyboards, Mice, Geidea, HP + Cartridge Model, Zebra, Bixolon,
 * Cameras, Mobiles, SIMs, Warehouse custody).
 */

import { PrinterMonitoringRecord, BranchMonitoringRecord } from '../../server/repositories/types';
import { getCityMetadata, normalizeCityName, SAUDI_CITIES } from './cityUtils.js';
import { loadCustomColumns, loadBranchNetworkData } from '../data/branchNetworkSeed.js';
import {
  loadPrinterCartridgeOverrides,
  resolvePrinterCartridge,
} from './printerCartridgeLookup.js';
import {
  BranchAssetRecord,
  CeoMasterInventoryRow,
  EMPTY_BRANCH_ASSET_COUNTS,
} from '../types/branchAssets.js';
import { BranchNetworkRecord } from '../types/branchNetwork.js';
import { DispatchVoucher, WarehouseItem } from '../types/warehouse.js';
import { matchBranchNetworkRecord } from './branchMatching.js';
import { isBranchClosed } from './branchStatusHelper.js';

export interface ExportNetworkInfo {
  isp: string;
  gateway: string;
  publicIp: string;
  pingLatencyMs: number | null;
  packetLossPercent: number | null;
  status: string;
}

export function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildCityBannerRowHtml(totalCols: number, bannerText: string): string {
  const sideSpan = Math.min(6, Math.floor(totalCols / 3));
  const midSpan = Math.max(0, totalCols - sideSpan * 2);
  const safeText = escapeHtml(bannerText);
  const baseStyle =
    'background-color:#1e3a8a;color:#ffffff;font-weight:bold;font-size:11pt;padding:9px 12px;direction:ltr;';

  return `
      <tr>
        <td colspan="${sideSpan}" align="left" dir="ltr" style="${baseStyle}text-align:left;border:1px solid #1e3a8a;border-right:none;">
          ${safeText}
        </td>
        ${
          midSpan > 0
            ? `<td colspan="${midSpan}" style="${baseStyle}border-top:1px solid #1e3a8a;border-bottom:1px solid #1e3a8a;border-left:none;border-right:none;">&nbsp;</td>`
            : ''
        }
        <td colspan="${sideSpan}" align="right" dir="ltr" style="${baseStyle}text-align:right;border:1px solid #1e3a8a;border-left:none;">
          ${safeText}
        </td>
      </tr>`;
}

export interface CityGroup<T> {
  cityKey: string;
  cityMeta: ReturnType<typeof getCityMetadata>;
  items: T[];
}

export function groupItemsByCity<T>(
  items: T[],
  getCity: (item: T) => string | null | undefined,
  getCode: (item: T) => string
): CityGroup<T>[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const norm = normalizeCityName(getCity(item));
    const list = buckets.get(norm) || [];
    list.push(item);
    buckets.set(norm, list);
  }

  const canonicalOrder = new Map(SAUDI_CITIES.map((c, idx) => [c.nameEn.toLowerCase(), idx]));

  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => {
    const aLower = a.toLowerCase();
    const bLower = b.toLowerCase();
    const aIsUnknown = aLower === 'unknown' || aLower === 'unassigned';
    const bIsUnknown = bLower === 'unknown' || bLower === 'unassigned';
    if (aIsUnknown && !bIsUnknown) return 1;
    if (!aIsUnknown && bIsUnknown) return -1;

    const aRank = canonicalOrder.get(aLower);
    const bRank = canonicalOrder.get(bLower);
    if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
    if (aRank !== undefined) return -1;
    if (bRank !== undefined) return 1;
    return a.localeCompare(b);
  });

  return sortedKeys.map((key) => {
    const groupItems = [...(buckets.get(key) || [])].sort((a, b) =>
      getCode(a).localeCompare(getCode(b), undefined, { numeric: true })
    );
    return {
      cityKey: key,
      cityMeta: getCityMetadata(key),
      items: groupItems,
    };
  });
}

export interface ExportSpeedRecord {
  branch_code: string;
  latency_ms?: number;
  packet_loss?: number;
  isp?: string;
  status?: string;
  hostname?: string;
}

export function resolveBranchExportNetworkInfo(
  branch: BranchMonitoringRecord,
  fleetRecord?: BranchNetworkRecord,
  speedRecord?: ExportSpeedRecord
): ExportNetworkInfo {
  const closed = isBranchClosed(branch.branch_code, branch.is_active);
  const ispParts = [fleetRecord?.operator || speedRecord?.isp, fleetRecord?.vendor].filter(
    (v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx
  );
  const isp = ispParts.length > 0 ? ispParts.join(' / ') : 'Unlinked';

  const gatewayParts = [fleetRecord?.router_model, fleetRecord?.sim_number].filter(Boolean);
  const gateway = gatewayParts.length > 0 ? gatewayParts.join(' • ') : 'Not Linked';

  const publicIp = speedRecord?.hostname || branch.agent_hostname || 'Pending Agent';

  const rawPing =
    typeof speedRecord?.latency_ms === 'number' && Number.isFinite(speedRecord.latency_ms)
      ? +speedRecord.latency_ms.toFixed(1)
      : typeof fleetRecord?.ping_ms === 'number' && Number.isFinite(fleetRecord.ping_ms)
      ? +fleetRecord.ping_ms.toFixed(1)
      : null;

  const rawLoss =
    typeof speedRecord?.packet_loss === 'number' && Number.isFinite(speedRecord.packet_loss)
      ? +speedRecord.packet_loss.toFixed(1)
      : null;

  let status = 'PENDING PROBE';
  if (closed) {
    status = 'CLOSED';
  } else if (branch.agent_status === 'offline') {
    status = 'OFFLINE (Agent Down)';
  } else if (rawLoss !== null && rawLoss >= 50) {
    status = 'OFFLINE (Packet Loss)';
  } else if (rawPing !== null) {
    status = rawPing > 120 ? 'DEGRADED (High Latency)' : 'ONLINE (Verified)';
  } else if (branch.agent_status === 'online') {
    status = 'ONLINE (Agent Active)';
  }

  return {
    isp,
    gateway,
    publicIp,
    pingLatencyMs: rawPing,
    packetLossPercent: rawLoss,
    status,
  };
}

function formatSaudiDateTime(dateStr?: string | null): string {
  if (!dateStr) return 'Never / No Telemetry';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = d.getFullYear();
    const month = pad(d.getMonth() + 1);
    const day = pad(d.getDate());
    const hours = pad(d.getHours());
    const minutes = pad(d.getMinutes());
    const seconds = pad(d.getSeconds());
    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
  } catch {
    return dateStr;
  }
}

/**
 * Exports all branches and printers into a comprehensive Excel CSV file.
 * Includes UTF-8 BOM (\uFEFF) so Microsoft Excel opens Arabic text (مكة, جدة) flawlessly.
 */
export interface FleetExportContext {
  networkRecords?: BranchNetworkRecord[];
  speedRecords?: ExportSpeedRecord[];
}

export function buildFleetCsvContent(
  printers: PrinterMonitoringRecord[],
  branches: BranchMonitoringRecord[],
  customerName?: string,
  context?: FleetExportContext
): string {
  const exportTimeStr = formatSaudiDateTime(new Date().toISOString());

  const customCols = typeof window !== 'undefined' ? loadCustomColumns().filter((c) => c.isCustom) : [];
  const branchFleet =
    context?.networkRecords ?? (typeof window !== 'undefined' ? loadBranchNetworkData() : []);
  const branchFleetMap = new Map(branchFleet.map((bf) => [bf.branch_code.trim().toUpperCase(), bf]));
  const speedMap = new Map(
    (context?.speedRecords || []).map((sr) => [sr.branch_code.trim().toUpperCase(), sr])
  );
  const cartridgeOverrides = typeof window !== 'undefined' ? loadPrinterCartridgeOverrides() : {};

  const headers = [
    'Customer Code',
    'Customer Name',
    'Branch Code',
    'Branch Name',
    'City (English)',
    'City (Arabic)',
    'Internet WAN Status',
    'ISP Provider',
    'Router / SIM',
    'WAN Ping (ms)',
    'Packet Loss (%)',
    'Agent Hostname',
    'Agent Status',
    'Agent Last Heartbeat',
    'Printer Name',
    'Printer Connection Status',
    'Manufacturer',
    'Model',
    'Cartridge / Supply Model',
    'Printer Type',
    'Device Identifier / IP / Serial',
    'Printer Hardware Active',
    'Last Telemetry Date & Time',
    'Report Export Date & Time',
    ...customCols.map((c) => `[Custom] ${c.label}`),
  ];

  const rows: string[][] = [];
  const emptyColsPadding = new Array(Math.max(0, headers.length - 6)).fill('');

  const printersByBranch = new Map<string, PrinterMonitoringRecord[]>();
  printers.forEach((p) => {
    const list = printersByBranch.get(p.branch_id) || [];
    list.push(p);
    printersByBranch.set(p.branch_id, list);
  });

  const cityGroups = groupItemsByCity(
    branches,
    (b) => b.city,
    (b) => b.branch_code
  );

  cityGroups.forEach((group) => {
    const { cityMeta, items: cityBranches } = group;
    const cityPrinterCount = cityBranches.reduce(
      (sum, b) => sum + (printersByBranch.get(b.id) || []).length,
      0
    );

    rows.push([
      escapeCsv(`[CITY SECTION] ${cityMeta.nameEn.toUpperCase()}`),
      escapeCsv(`${cityMeta.nameEn} (${cityMeta.nameAr})`),
      escapeCsv(`${cityBranches.length} Branches`),
      escapeCsv(`${cityPrinterCount} Printers`),
      escapeCsv(cityMeta.nameEn),
      escapeCsv(cityMeta.nameAr),
      ...emptyColsPadding,
    ]);

    cityBranches.forEach((b) => {
      const codeKey = b.branch_code.trim().toUpperCase();
      const branchPrinters = printersByBranch.get(b.id) || [];
      const fleetRecord = branchFleetMap.get(codeKey);
      const speedRecord = speedMap.get(codeKey);
      const net = resolveBranchExportNetworkInfo(b, fleetRecord, speedRecord);
      const customValues = customCols.map((c) =>
        escapeCsv(String(fleetRecord?.custom_fields?.[c.id] || (fleetRecord as any)?.[c.id] || '—'))
      );

      if (branchPrinters.length === 0) {
        rows.push([
          escapeCsv('343'),
          escapeCsv(customerName || 'Qasim'),
          escapeCsv(b.branch_code),
          escapeCsv(b.name),
          escapeCsv(cityMeta.nameEn),
          escapeCsv(cityMeta.nameAr),
          escapeCsv(net.status),
          escapeCsv(net.isp),
          escapeCsv(net.gateway),
          escapeCsv(net.pingLatencyMs !== null ? `${net.pingLatencyMs}` : 'Pending'),
          escapeCsv(net.packetLossPercent !== null ? `${net.packetLossPercent}%` : 'Pending'),
          escapeCsv(b.agent_hostname || 'Unassigned'),
          escapeCsv(b.agent_status.toUpperCase()),
          escapeCsv(formatSaudiDateTime(b.last_heartbeat)),
          escapeCsv('[No Printers Registered]'),
          escapeCsv('N/A'),
          escapeCsv('—'),
          escapeCsv('—'),
          escapeCsv('—'),
          escapeCsv('—'),
          escapeCsv('—'),
          escapeCsv('No'),
          escapeCsv(formatSaudiDateTime(b.last_heartbeat)),
          escapeCsv(exportTimeStr),
          ...customValues,
        ]);
      } else {
        branchPrinters.forEach((p) => {
          const supply = resolvePrinterCartridge(p, cartridgeOverrides);
          rows.push([
            escapeCsv('343'),
            escapeCsv(customerName || 'Qasim'),
            escapeCsv(b.branch_code),
            escapeCsv(b.name),
            escapeCsv(cityMeta.nameEn),
            escapeCsv(cityMeta.nameAr),
            escapeCsv(net.status),
            escapeCsv(net.isp),
            escapeCsv(net.gateway),
            escapeCsv(net.pingLatencyMs !== null ? `${net.pingLatencyMs}` : 'Pending'),
            escapeCsv(net.packetLossPercent !== null ? `${net.packetLossPercent}%` : 'Pending'),
            escapeCsv(p.agent_hostname || b.agent_hostname || 'Unassigned'),
            escapeCsv(b.agent_status.toUpperCase()),
            escapeCsv(formatSaudiDateTime(b.last_heartbeat)),
            escapeCsv(p.printer_name),
            escapeCsv(p.status.toUpperCase()),
            escapeCsv(p.manufacturer || '—'),
            escapeCsv(p.model || '—'),
            escapeCsv(supply.supplyModel),
            escapeCsv(p.printer_type || 'Standard'),
            escapeCsv(p.device_identifier || '—'),
            escapeCsv(p.is_active ? 'Yes' : 'No'),
            escapeCsv(formatSaudiDateTime(p.last_update)),
            escapeCsv(exportTimeStr),
            ...customValues,
          ]);
        });
      }
    });
  });

  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function exportFleetCsv(
  printers: PrinterMonitoringRecord[],
  branches: BranchMonitoringRecord[],
  customerName?: string,
  context?: FleetExportContext
): void {
  const csvContent = buildFleetCsvContent(printers, branches, customerName, context);

  downloadBlob(
    new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
    `saudi-branches-printers-internet-${new Date().toISOString().slice(0, 10)}.csv`
  );
}

/**
 * Builds an XML/HTML formatted Excel (.xls) string grouped cleanly by City with
 * a top City-Wise Summary table, bold City section headings, and City subtotals.
 */
export function buildFleetExcelHtml(
  printers: PrinterMonitoringRecord[],
  branches: BranchMonitoringRecord[],
  customerName?: string,
  context?: FleetExportContext
): string {
  const exportTimeStr = formatSaudiDateTime(new Date().toISOString());

  const customCols = typeof window !== 'undefined' ? loadCustomColumns().filter((c) => c.isCustom) : [];
  const branchFleet =
    context?.networkRecords ?? (typeof window !== 'undefined' ? loadBranchNetworkData() : []);
  const branchFleetMap = new Map(branchFleet.map((bf) => [bf.branch_code.trim().toUpperCase(), bf]));
  const speedMap = new Map(
    (context?.speedRecords || []).map((sr) => [sr.branch_code.trim().toUpperCase(), sr])
  );
  const cartridgeOverrides = typeof window !== 'undefined' ? loadPrinterCartridgeOverrides() : {};

  const printersByBranch = new Map<string, PrinterMonitoringRecord[]>();
  printers.forEach((p) => {
    const list = printersByBranch.get(p.branch_id) || [];
    list.push(p);
    printersByBranch.set(p.branch_id, list);
  });

  const totalCols = 21 + customCols.length;
  const cityGroups = groupItemsByCity(
    branches,
    (b) => b.city,
    (b) => b.branch_code
  );

  let citySummaryRows = '';
  let tableRows = '';

  cityGroups.forEach((group, groupIdx) => {
    const { cityMeta, items: cityBranches } = group;
    let cityTotalPrinters = 0;
    let cityConnectedPrinters = 0;
    let cityAgentsOnline = 0;

    cityBranches.forEach((b) => {
      if (b.agent_status === 'online') cityAgentsOnline += 1;
      const bp = printersByBranch.get(b.id) || [];
      cityTotalPrinters += bp.length;
      cityConnectedPrinters += bp.filter((p) => p.status.toLowerCase() === 'connected').length;
    });

    const cityProblemPrinters = cityTotalPrinters - cityConnectedPrinters;

    citySummaryRows += `
      <tr>
        <td><b>${escapeHtml(cityMeta.emoji)} ${escapeHtml(cityMeta.nameEn)}</b></td>
        <td>${escapeHtml(cityMeta.nameAr)}</td>
        <td style="text-align:center;font-weight:bold;">${cityBranches.length}</td>
        <td style="text-align:center;">${cityAgentsOnline}</td>
        <td style="text-align:center;font-weight:bold;">${cityTotalPrinters}</td>
        <td style="text-align:center;color:#059669;font-weight:bold;">${cityConnectedPrinters}</td>
        <td style="text-align:center;color:${cityProblemPrinters > 0 ? '#dc2626' : '#64748b'};font-weight:bold;">${cityProblemPrinters}</td>
      </tr>`;

    if (groupIdx > 0) {
      tableRows += `<tr><td colspan="${totalCols}" style="height:12px;border:none;background-color:#ffffff;"></td></tr>`;
    }

    tableRows += buildCityBannerRowHtml(
      totalCols,
      `${cityMeta.emoji} ${cityMeta.nameEn.toUpperCase()} (${cityMeta.nameAr})\u200E — ${cityBranches.length} Branches • ${cityTotalPrinters} Printers (${cityConnectedPrinters} Connected)`
    );

    cityBranches.forEach((b) => {
      const codeKey = b.branch_code.trim().toUpperCase();
      const branchPrinters = printersByBranch.get(b.id) || [];
      const fleetRecord = branchFleetMap.get(codeKey);
      const speedRecord = speedMap.get(codeKey);
      const net = resolveBranchExportNetworkInfo(b, fleetRecord, speedRecord);
      const netStatusColor = net.status.startsWith('ONLINE')
        ? '#059669'
        : net.status.startsWith('OFFLINE')
        ? '#dc2626'
        : '#d97706';
      const pingDisplay = net.pingLatencyMs !== null ? `${net.pingLatencyMs} ms` : 'Pending';
      const lossDisplay = net.packetLossPercent !== null ? `${net.packetLossPercent}%` : 'Pending';
      const customTds = customCols
        .map(
          (c) =>
            `<td style="background-color:#f5f3ff;">${escapeHtml(
              fleetRecord?.custom_fields?.[c.id] || (fleetRecord as any)?.[c.id] || '—'
            )}</td>`
        )
        .join('');

      if (branchPrinters.length === 0) {
        tableRows += `
          <tr>
            <td>343</td>
            <td>${escapeHtml(customerName || 'Qasim')}</td>
            <td><b>${escapeHtml(b.branch_code)}</b></td>
            <td>${escapeHtml(b.name)}</td>
            <td>${escapeHtml(cityMeta.emoji)} ${escapeHtml(cityMeta.nameEn)}</td>
            <td>${escapeHtml(cityMeta.nameAr)}</td>
            <td style="color:${netStatusColor};font-weight:bold;">${escapeHtml(net.status)}</td>
            <td>${escapeHtml(net.isp)}</td>
            <td>${escapeHtml(net.gateway)}</td>
            <td>${escapeHtml(pingDisplay)}</td>
            <td>${escapeHtml(lossDisplay)}</td>
            <td>${escapeHtml(b.agent_hostname || 'Unassigned')}</td>
            <td>${escapeHtml(b.agent_status.toUpperCase())}</td>
            <td style="color:#6b7280;font-style:italic;">[No Printer Registered]</td>
            <td style="color:#6b7280;">N/A</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td>${escapeHtml(formatSaudiDateTime(b.last_heartbeat))}</td>
            <td>${escapeHtml(exportTimeStr)}</td>
            ${customTds}
          </tr>`;
      } else {
        branchPrinters.forEach((p) => {
          const isHealthy = p.status.toLowerCase() === 'connected';
          const statusColor = isHealthy ? '#059669' : '#dc2626';
          const supply = resolvePrinterCartridge(p, cartridgeOverrides);

          tableRows += `
            <tr>
              <td>343</td>
              <td>${escapeHtml(customerName || 'Qasim')}</td>
              <td><b>${escapeHtml(b.branch_code)}</b></td>
              <td>${escapeHtml(b.name)}</td>
              <td>${escapeHtml(cityMeta.emoji)} ${escapeHtml(cityMeta.nameEn)}</td>
              <td>${escapeHtml(cityMeta.nameAr)}</td>
              <td style="color:${netStatusColor};font-weight:bold;">${escapeHtml(net.status)}</td>
              <td>${escapeHtml(net.isp)}</td>
              <td>${escapeHtml(net.gateway)}</td>
              <td>${escapeHtml(pingDisplay)}</td>
              <td>${escapeHtml(lossDisplay)}</td>
              <td>${escapeHtml(p.agent_hostname || b.agent_hostname || 'Unassigned')}</td>
              <td>${escapeHtml(b.agent_status.toUpperCase())}</td>
              <td><b>${escapeHtml(p.printer_name)}</b></td>
              <td style="color:${statusColor};font-weight:bold;">${escapeHtml(p.status.toUpperCase())}</td>
              <td>${escapeHtml(p.manufacturer || '—')}</td>
              <td>${escapeHtml(p.model || '—')}</td>
              <td style="font-weight:bold;color:#312e81;">${escapeHtml(supply.supplyModel)}</td>
              <td>${escapeHtml(p.device_identifier || '—')}</td>
              <td>${escapeHtml(formatSaudiDateTime(p.last_update))}</td>
              <td>${escapeHtml(exportTimeStr)}</td>
              ${customTds}
            </tr>`;
        });
      }
    });

    tableRows += `
      <tr style="background-color:#dbeafe;font-weight:bold;color:#1e3a8a;">
        <td colspan="2">SUBTOTAL — ${escapeHtml(cityMeta.nameEn.toUpperCase())}</td>
        <td>${cityBranches.length} Branches</td>
        <td>${cityAgentsOnline} Online</td>
        <td>${escapeHtml(cityMeta.nameEn)}</td>
        <td>${escapeHtml(cityMeta.nameAr)}</td>
        <td colspan="7"></td>
        <td>${cityTotalPrinters} Printers</td>
        <td style="color:#059669;">${cityConnectedPrinters} Connected</td>
        <td colspan="${6 + customCols.length}">${cityProblemPrinters > 0 ? `${cityProblemPrinters} Problem / Disconnected` : 'All Healthy'}</td>
      </tr>`;
  });

  const customThs = customCols
    .map(
      (c) =>
        `<th style="background-color:#312e81;color:#ffffff;border:1px solid #cbd5e1;padding:8px 12px;font-weight:bold;">[Custom] ${escapeHtml(c.label)}</th>`
    )
    .join('');

  return `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8" />
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>Saudi Branches Telemetry</x:Name>
              <x:WorksheetOptions>
                <x:DisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; }
        table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }
        th { background-color: #1e293b; color: #ffffff; border: 1px solid #cbd5e1; padding: 8px 12px; font-weight: bold; text-align: left; }
        td { border: 1px solid #e2e8f0; padding: 6px 10px; font-size: 10pt; }
        .title-block { font-size: 16pt; font-weight: bold; color: #0f172a; margin-bottom: 4px; }
        .meta-block { font-size: 10pt; color: #64748b; margin-bottom: 12px; }
        .section-label { font-size: 11pt; font-weight: bold; color: #1e3a8a; margin: 10px 0 6px 0; }
      </style>
    </head>
    <body>
      <div class="title-block">Al-Mujtama IT Operations Hub 360 — City-Wise Master Audit</div>
      <div class="meta-block">Generated on: ${escapeHtml(exportTimeStr)} • Customer: ${escapeHtml(customerName || 'Qasim')} (Code: 343) • Cities: ${cityGroups.length} • Total Branches: ${branches.length} • Total Printers: ${printers.length}</div>

      <div class="section-label">1. City-Wise Summary Overview</div>
      <table style="width:auto;min-width:650px;">
        <thead>
          <tr>
            <th>City (English)</th>
            <th>City (Arabic)</th>
            <th>Branches</th>
            <th>Agents Online</th>
            <th>Total Printers</th>
            <th>Connected</th>
            <th>Problem / Offline</th>
          </tr>
        </thead>
        <tbody>
          ${citySummaryRows}
        </tbody>
      </table>

      <div class="section-label">2. Detailed Branches &amp; Printers by City</div>
      <table>
        <thead>
          <tr>
            <th>Customer Code</th>
            <th>Customer Name</th>
            <th>Branch Code</th>
            <th>Branch Name</th>
            <th>City (EN)</th>
            <th>City (AR)</th>
            <th>Internet Status</th>
            <th>ISP / Fiber Provider</th>
            <th>Gateway</th>
            <th>Ping Latency</th>
            <th>Loss (%)</th>
            <th>Agent Host</th>
            <th>Agent State</th>
            <th>Printer Name</th>
            <th>Printer Status</th>
            <th>Make</th>
            <th>Model</th>
            <th>Cartridge / Supply Model</th>
            <th>Hardware Identifier</th>
            <th>Last Telemetry Date &amp; Time</th>
            <th>Export Date &amp; Time</th>
            ${customThs}
          </tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
      </table>
    </body>
    </html>
  `;
}

export function exportFleetExcelXml(
  printers: PrinterMonitoringRecord[],
  branches: BranchMonitoringRecord[],
  customerName?: string,
  context?: FleetExportContext
): void {
  const excelHtml = buildFleetExcelHtml(printers, branches, customerName, context);

  downloadBlob(
    new Blob([excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' }),
    `saudi-branches-printers-internet-${new Date().toISOString().slice(0, 10)}.xls`
  );
}

export function buildFleetJsonPayload(
  printers: PrinterMonitoringRecord[],
  branches: BranchMonitoringRecord[],
  customerName?: string,
  context?: FleetExportContext
) {
  const exportTime = new Date().toISOString();
  const cartridgeOverrides = typeof window !== 'undefined' ? loadPrinterCartridgeOverrides() : {};
  const branchFleet =
    context?.networkRecords ?? (typeof window !== 'undefined' ? loadBranchNetworkData() : []);
  const branchFleetMap = new Map(branchFleet.map((bf) => [bf.branch_code.trim().toUpperCase(), bf]));
  const speedMap = new Map(
    (context?.speedRecords || []).map((sr) => [sr.branch_code.trim().toUpperCase(), sr])
  );

  const enrichedBranches = branches.map((b) => {
    const cityMeta = getCityMetadata(b.city);
    const codeKey = b.branch_code.trim().toUpperCase();
    const net = resolveBranchExportNetworkInfo(b, branchFleetMap.get(codeKey), speedMap.get(codeKey));
    const bPrinters = printers.filter((p) => p.branch_id === b.id);

    return {
      id: b.id,
      code: b.branch_code,
      name: b.name,
      city: cityMeta.nameEn,
      city_arabic: cityMeta.nameAr,
      agent: {
        status: b.agent_status,
        hostname: b.agent_hostname,
        last_heartbeat: b.last_heartbeat,
      },
      network: net,
      printers: bPrinters.map((p) => {
        const supply = resolvePrinterCartridge(p, cartridgeOverrides);
        return {
          id: p.id,
          name: p.printer_name,
          status: p.status,
          type: p.printer_type,
          manufacturer: p.manufacturer,
          model: p.model,
          cartridge_model: supply.supplyModel,
          cartridge_source: supply.source,
          identifier: p.device_identifier,
          last_update: p.last_update,
        };
      }),
    };
  });

  return {
    report_title: 'Al-Mujtama IT Operations Hub 360 — Fleet & Network Report',
    export_timestamp: exportTime,
    export_timestamp_ksa: formatSaudiDateTime(exportTime),
    customer: customerName || 'Qasim',
    customer_code: '343',
    total_branches: branches.length,
    total_printers: printers.length,
    branches: enrichedBranches,
  };
}

export function exportFleetJson(
  printers: PrinterMonitoringRecord[],
  branches: BranchMonitoringRecord[],
  customerName?: string,
  context?: FleetExportContext
): void {
  const payload = buildFleetJsonPayload(printers, branches, customerName, context);

  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    `saudi-branches-telemetry-${new Date().toISOString().slice(0, 10)}.json`
  );
}

// ---------------------------------------------------------------------------
// CEO Master Branch IT Asset Inventory Aggregation & Exports
// ---------------------------------------------------------------------------

export interface CeoInventoryBuildInput {
  branches: BranchMonitoringRecord[];
  printers: PrinterMonitoringRecord[];
  branchAssets: BranchAssetRecord[];
  networkRecords: BranchNetworkRecord[];
  warehouseItems?: WarehouseItem[];
  warehouseDispatches?: DispatchVoucher[];
  cartridgeOverrides?: Record<string, string>;
}

function classifyPrinterBrand(p: PrinterMonitoringRecord): 'hp' | 'zebra' | 'bixolon' | 'other' {
  const combined = `${p.manufacturer || ''} ${p.model || ''} ${p.printer_name || ''} ${p.printer_type || ''}`.toLowerCase();
  if (combined.includes('zebra') || combined.includes('zdesigner') || p.printer_type === 'barcode_label') {
    return 'zebra';
  }
  if (combined.includes('bixolon') || combined.includes('srp-')) {
    return 'bixolon';
  }
  if (combined.includes('hp') || combined.includes('hewlett') || combined.includes('laserjet') || p.printer_type === 'hp') {
    return 'hp';
  }
  return 'other';
}

export function buildCeoMasterInventoryRows(input: CeoInventoryBuildInput): CeoMasterInventoryRow[] {
  const assetByCode = new Map<string, BranchAssetRecord>();
  input.branchAssets.forEach((a) => {
    assetByCode.set(a.branch_code.trim().toUpperCase(), a);
  });

  const printersByBranchId = new Map<string, PrinterMonitoringRecord[]>();
  const printersByBranchCode = new Map<string, PrinterMonitoringRecord[]>();
  input.printers.forEach((p) => {
    const idList = printersByBranchId.get(p.branch_id) || [];
    idList.push(p);
    printersByBranchId.set(p.branch_id, idList);

    const code = (p.branch_code || '').trim().toUpperCase();
    if (code) {
      const codeList = printersByBranchCode.get(code) || [];
      codeList.push(p);
      printersByBranchCode.set(code, codeList);
    }
  });

  const overrides = input.cartridgeOverrides || {};

  // Build union of Monitoring branches + saved BranchAssets + BranchNetwork codes if absent
  const branchEntries = new Map<
    string,
    { branch?: BranchMonitoringRecord; branch_code: string; branch_name: string; city: string }
  >();

  input.branches.forEach((b) => {
    const code = b.branch_code.trim().toUpperCase();
    branchEntries.set(code, {
      branch: b,
      branch_code: code,
      branch_name: b.name,
      city: b.city || '',
    });
  });

  input.branchAssets.forEach((a) => {
    const code = a.branch_code.trim().toUpperCase();
    if (!branchEntries.has(code)) {
      branchEntries.set(code, {
        branch_code: code,
        branch_name: a.branch_name || code,
        city: a.city || '',
      });
    }
  });

  const rows: CeoMasterInventoryRow[] = [];

  branchEntries.forEach(({ branch, branch_code, branch_name, city }) => {
    const saved = assetByCode.get(branch_code);
    const branchPrinters = branch
      ? printersByBranchId.get(branch.id) || printersByBranchCode.get(branch_code) || []
      : printersByBranchCode.get(branch_code) || [];

    let hpCount = 0;
    let zebraCount = 0;
    let bixolonCount = 0;
    let otherCount = 0;
    const hpCartridges = new Set<string>();

    branchPrinters.forEach((p) => {
      const kind = classifyPrinterBrand(p);
      if (kind === 'hp') {
        hpCount += 1;
        const supply = resolvePrinterCartridge(p, overrides);
        if (supply.supplyModel && supply.source !== 'unknown') {
          hpCartridges.add(supply.supplyModel);
        }
      } else if (kind === 'zebra') {
        zebraCount += 1;
      } else if (kind === 'bixolon') {
        bixolonCount += 1;
      } else {
        otherCount += 1;
      }
    });

    const netMatch = branch
      ? matchBranchNetworkRecord(branch, input.networkRecords)
      : matchBranchNetworkRecord(
          {
            id: branch_code,
            branch_code,
            name: branch_name,
            city,
          },
          input.networkRecords
        );

    const netRec = netMatch.record;
    const branchCodeLower = branch_code.toLowerCase();
    const branchNameLower = branch_name.trim().toLowerCase();

    const warehouseItemCount = (input.warehouseItems || []).filter(
      (i) =>
        i.status === 'delivered' &&
        ((branch?.id && i.current_branch_id === branch.id) ||
          (i.current_branch_id && i.current_branch_id.trim().toLowerCase() === branchCodeLower) ||
          (i.current_branch_name && i.current_branch_name.trim().toLowerCase() === branchNameLower))
    ).length;

    const deliveredDispatchesCount = (input.warehouseDispatches || []).filter(
      (d) =>
        d.status === 'delivered' &&
        ((branch?.id && d.destination_branch_id === branch.id) ||
          d.destination_branch_id.trim().toLowerCase() === branchCodeLower ||
          d.destination_branch_name.trim().toLowerCase() === branchNameLower)
    ).length;

    rows.push({
      branch_id: branch?.id,
      branch_code,
      branch_name: saved?.branch_name || branch_name,
      city: saved?.city || city,
      is_closed: isBranchClosed(branch_code, branch?.is_active ?? true),
      pcs_count: saved?.pcs_count ?? EMPTY_BRANCH_ASSET_COUNTS.pcs_count,
      cpu_ram_spec: saved?.cpu_ram_spec ?? EMPTY_BRANCH_ASSET_COUNTS.cpu_ram_spec,
      pc_profiles: Array.isArray(saved?.pc_profiles) ? saved.pc_profiles : [],
      monitors_count: saved?.monitors_count ?? EMPTY_BRANCH_ASSET_COUNTS.monitors_count,
      keyboards_count: saved?.keyboards_count ?? EMPTY_BRANCH_ASSET_COUNTS.keyboards_count,
      mice_count: saved?.mice_count ?? EMPTY_BRANCH_ASSET_COUNTS.mice_count,
      mouse_pads_count: saved?.mouse_pads_count ?? EMPTY_BRANCH_ASSET_COUNTS.mouse_pads_count,
      geidea_count: saved?.geidea_count ?? EMPTY_BRANCH_ASSET_COUNTS.geidea_count,
      cameras_count: saved?.cameras_count ?? EMPTY_BRANCH_ASSET_COUNTS.cameras_count,
      large_camera_screens_count:
        saved?.large_camera_screens_count ?? EMPTY_BRANCH_ASSET_COUNTS.large_camera_screens_count,
      small_camera_screens_count:
        saved?.small_camera_screens_count ?? EMPTY_BRANCH_ASSET_COUNTS.small_camera_screens_count,
      dvr_nvr_spec: saved?.dvr_nvr_spec ?? EMPTY_BRANCH_ASSET_COUNTS.dvr_nvr_spec,
      printer_wires_count:
        saved?.printer_wires_count ?? EMPTY_BRANCH_ASSET_COUNTS.printer_wires_count,
      mobiles_count: saved?.mobiles_count ?? EMPTY_BRANCH_ASSET_COUNTS.mobiles_count,
      telephones_count: saved?.telephones_count ?? EMPTY_BRANCH_ASSET_COUNTS.telephones_count,
      thermometers_count:
        saved?.thermometers_count ?? EMPTY_BRANCH_ASSET_COUNTS.thermometers_count,
      barcode_scanners_count:
        saved?.barcode_scanners_count ?? EMPTY_BRANCH_ASSET_COUNTS.barcode_scanners_count,
      cash_drawers_count: saved?.cash_drawers_count ?? EMPTY_BRANCH_ASSET_COUNTS.cash_drawers_count,
      ups_count: saved?.ups_count ?? EMPTY_BRANCH_ASSET_COUNTS.ups_count,
      computer_software:
        saved?.computer_software ?? EMPTY_BRANCH_ASSET_COUNTS.computer_software,
      antivirus_program:
        saved?.antivirus_program ?? EMPTY_BRANCH_ASSET_COUNTS.antivirus_program,
      branch_email: saved?.branch_email ?? EMPTY_BRANCH_ASSET_COUNTS.branch_email,
      notes: saved?.notes ?? EMPTY_BRANCH_ASSET_COUNTS.notes,
      updated_at: saved?.updated_at ?? '',
      updated_by: saved?.updated_by ?? '',
      hp_printers_count: hpCount,
      hp_cartridge_models: Array.from(hpCartridges).join(', ') || (hpCount > 0 ? 'Verify Manually' : '—'),
      zebra_printers_count: zebraCount,
      bixolon_printers_count: bixolonCount,
      other_printers_count: otherCount,
      total_printers_count: branchPrinters.length,
      sim_number: netRec?.sim_number || '—',
      operator: netRec?.operator || '—',
      router_model: netRec?.router_model || '—',
      network_status: netRec?.status ? netRec.status.toUpperCase() : 'UNLINKED',
      warehouse_delivered_count: Math.max(warehouseItemCount, deliveredDispatchesCount),
    });
  });

  rows.sort((a, b) => a.branch_code.localeCompare(b.branch_code, undefined, { numeric: true }));
  return rows;
}

export interface CeoInventoryTotals {
  branchesCount: number;
  activeBranchesCount: number;
  pcs: number;
  monitors: number;
  keyboards: number;
  mice: number;
  mousePads: number;
  geidea: number;
  cameras: number;
  largeCameraScreens: number;
  smallCameraScreens: number;
  printerWires: number;
  mobiles: number;
  telephones: number;
  thermometers: number;
  scanners: number;
  cashDrawers: number;
  ups: number;
  hpPrinters: number;
  zebraPrinters: number;
  bixolonPrinters: number;
  totalPrinters: number;
  linkedSims: number;
  warehouseDelivered: number;
}

export function computeCeoInventoryTotals(rows: CeoMasterInventoryRow[]): CeoInventoryTotals {
  return rows.reduce<CeoInventoryTotals>(
    (acc, r) => {
      acc.branchesCount += 1;
      if (!r.is_closed) acc.activeBranchesCount += 1;
      acc.pcs += r.pcs_count;
      acc.monitors += r.monitors_count;
      acc.keyboards += r.keyboards_count;
      acc.mice += r.mice_count;
      acc.mousePads += r.mouse_pads_count;
      acc.geidea += r.geidea_count;
      acc.cameras += r.cameras_count;
      acc.largeCameraScreens += r.large_camera_screens_count;
      acc.smallCameraScreens += r.small_camera_screens_count;
      acc.printerWires += r.printer_wires_count;
      acc.mobiles += r.mobiles_count;
      acc.telephones += r.telephones_count;
      acc.thermometers += r.thermometers_count;
      acc.scanners += r.barcode_scanners_count;
      acc.cashDrawers += r.cash_drawers_count;
      acc.ups += r.ups_count;
      acc.hpPrinters += r.hp_printers_count;
      acc.zebraPrinters += r.zebra_printers_count;
      acc.bixolonPrinters += r.bixolon_printers_count;
      acc.totalPrinters += r.total_printers_count;
      if (r.sim_number && r.sim_number !== '—') acc.linkedSims += 1;
      acc.warehouseDelivered += r.warehouse_delivered_count;
      return acc;
    },
    {
      branchesCount: 0,
      activeBranchesCount: 0,
      pcs: 0,
      monitors: 0,
      keyboards: 0,
      mice: 0,
      mousePads: 0,
      geidea: 0,
      cameras: 0,
      largeCameraScreens: 0,
      smallCameraScreens: 0,
      printerWires: 0,
      mobiles: 0,
      telephones: 0,
      thermometers: 0,
      scanners: 0,
      cashDrawers: 0,
      ups: 0,
      hpPrinters: 0,
      zebraPrinters: 0,
      bixolonPrinters: 0,
      totalPrinters: 0,
      linkedSims: 0,
      warehouseDelivered: 0,
    }
  );
}

function formatCeoPcModelsSn(r: CeoMasterInventoryRow): string {
  if (!r.pc_profiles || r.pc_profiles.length === 0) return '—';
  return r.pc_profiles
    .map((p, idx) => {
      const tag = p.label || `PC-${idx + 1}`;
      const modelPart = [p.manufacturer.replace(/\s*(Inc\.|Corp\.)$/i, ''), p.model]
        .filter(Boolean)
        .join(' ')
        .trim();
      const snPart = p.serial_number ? `S/N: ${p.serial_number}` : '';
      const hostPart = p.computer_name || '';
      return `${tag}: ${[modelPart, hostPart, snPart].filter(Boolean).join(' • ')}`;
    })
    .join(' | ');
}

export function buildCeoMasterInventoryCsvContent(
  rows: CeoMasterInventoryRow[],
  customerName?: string
): string {
  const totals = computeCeoInventoryTotals(rows);
  const exportTimeStr = formatSaudiDateTime(new Date().toISOString());

  const headers = [
    'Branch Code',
    'Branch Name',
    'City',
    'Site Status',
    'PCs Count',
    'CPU / RAM / Storage Spec',
    'PC Models & Serial Numbers',
    'Monitors (LCD)',
    'Keyboards',
    'Mice',
    'Mouse Pads',
    'SPAN / Geidea Machines',
    'HP Printers',
    'HP Cartridge / Toner Model',
    'Zebra Label Printers',
    'Bixolon Invoice Printers',
    'Total Printers',
    'Printer Wires',
    'CCTV Cameras',
    'Bari Camera Screen',
    'Choti Camera Screen',
    'DVR / NVR Spec',
    'Pharmacy Mobiles',
    'Telephone / Central Set',
    'Electronic Thermometers',
    'Barcode Scanners',
    'Cash Drawers',
    'UPS Units',
    'SIM Number',
    'ISP Operator',
    'Internet Router Model',
    'Computer Software',
    'Antivirus Program',
    'Branch Email',
    'Warehouse Dispatches Delivered',
    'Audit Notes',
    'Last Audited',
    'Export Timestamp',
  ];

  const cityGroups = groupItemsByCity(
    rows,
    (r) => r.city,
    (r) => r.branch_code
  );

  const buildTotalsCsvRow = (
    labelCode: string,
    labelName: string,
    cityLabel: string,
    t: CeoInventoryTotals
  ): string[] => [
    escapeCsv(labelCode),
    escapeCsv(labelName),
    escapeCsv(cityLabel),
    escapeCsv(`${t.activeBranchesCount} Active`),
    String(t.pcs),
    escapeCsv('—'),
    escapeCsv('—'),
    String(t.monitors),
    String(t.keyboards),
    String(t.mice),
    String(t.mousePads),
    String(t.geidea),
    String(t.hpPrinters),
    escapeCsv('—'),
    String(t.zebraPrinters),
    String(t.bixolonPrinters),
    String(t.totalPrinters),
    String(t.printerWires),
    String(t.cameras),
    String(t.largeCameraScreens),
    String(t.smallCameraScreens),
    escapeCsv('—'),
    String(t.mobiles),
    String(t.telephones),
    String(t.thermometers),
    String(t.scanners),
    String(t.cashDrawers),
    String(t.ups),
    escapeCsv(`${t.linkedSims} SIMs`),
    escapeCsv('—'),
    escapeCsv('—'),
    escapeCsv('—'),
    escapeCsv('—'),
    escapeCsv('—'),
    String(t.warehouseDelivered),
    escapeCsv(''),
    escapeCsv(''),
    escapeCsv(exportTimeStr),
  ];

  const csvRows: string[][] = [];
  const sectionPad = new Array(headers.length - 4).fill('');

  cityGroups.forEach((group) => {
    const { cityMeta, items: cityRows } = group;
    const cityTotals = computeCeoInventoryTotals(cityRows);

    csvRows.push([
      escapeCsv(`[CITY SECTION] ${cityMeta.nameEn.toUpperCase()}`),
      escapeCsv(`${cityMeta.nameEn} (${cityMeta.nameAr}) — ${cityRows.length} Branches`),
      escapeCsv(cityMeta.nameEn),
      escapeCsv(`${cityTotals.activeBranchesCount} Active`),
      ...sectionPad,
    ]);

    cityRows.forEach((r) => {
      csvRows.push([
        escapeCsv(r.branch_code),
        escapeCsv(r.branch_name),
        escapeCsv(cityMeta.nameEn),
        escapeCsv(r.is_closed ? 'CLOSED' : 'ACTIVE'),
        String(r.pcs_count),
        escapeCsv(r.cpu_ram_spec || '—'),
        escapeCsv(formatCeoPcModelsSn(r)),
        String(r.monitors_count),
        String(r.keyboards_count),
        String(r.mice_count),
        String(r.mouse_pads_count),
        String(r.geidea_count),
        String(r.hp_printers_count),
        escapeCsv(r.hp_cartridge_models),
        String(r.zebra_printers_count),
        String(r.bixolon_printers_count),
        String(r.total_printers_count),
        String(r.printer_wires_count),
        String(r.cameras_count),
        String(r.large_camera_screens_count),
        String(r.small_camera_screens_count),
        escapeCsv(r.dvr_nvr_spec || '—'),
        String(r.mobiles_count),
        String(r.telephones_count),
        String(r.thermometers_count),
        String(r.barcode_scanners_count),
        String(r.cash_drawers_count),
        String(r.ups_count),
        escapeCsv(r.sim_number),
        escapeCsv(r.operator),
        escapeCsv(r.router_model),
        escapeCsv(r.computer_software || '—'),
        escapeCsv(r.antivirus_program || '—'),
        escapeCsv(r.branch_email || '—'),
        String(r.warehouse_delivered_count),
        escapeCsv(r.notes || ''),
        escapeCsv(r.updated_at ? formatSaudiDateTime(r.updated_at) : 'Pending Audit'),
        escapeCsv(exportTimeStr),
      ]);
    });

    csvRows.push(
      buildTotalsCsvRow(
        `SUBTOTAL — ${cityMeta.nameEn.toUpperCase()}`,
        `${cityMeta.nameEn} (${cityRows.length} Branches)`,
        cityMeta.nameEn,
        cityTotals
      )
    );
  });

  // Company Grand Totals row
  csvRows.push(
    buildTotalsCsvRow(
      'GRAND TOTAL',
      `${customerName || 'Company'} (${totals.branchesCount} Branches)`,
      'All Cities',
      totals
    )
  );

  return '\uFEFF' + [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\r\n');
}

export function exportCeoMasterInventoryCsv(
  rows: CeoMasterInventoryRow[],
  customerName?: string
): void {
  const csvContent = buildCeoMasterInventoryCsvContent(rows, customerName);

  downloadBlob(
    new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
    `ceo-master-branch-it-inventory-${new Date().toISOString().slice(0, 10)}.csv`
  );
}

export function buildCeoMasterInventoryExcelHtml(
  rows: CeoMasterInventoryRow[],
  customerName?: string
): string {
  const totals = computeCeoInventoryTotals(rows);
  const exportTimeStr = formatSaudiDateTime(new Date().toISOString());
  const cityGroups = groupItemsByCity(
    rows,
    (r) => r.city,
    (r) => r.branch_code
  );
  const totalCols = 37;

  const buildTotalsCells = (t: CeoInventoryTotals) => `
      <td style="text-align:center;">${t.pcs}</td>
      <td>—</td>
      <td>—</td>
      <td style="text-align:center;">${t.monitors}</td>
      <td style="text-align:center;">${t.keyboards}</td>
      <td style="text-align:center;">${t.mice}</td>
      <td style="text-align:center;">${t.mousePads}</td>
      <td style="text-align:center;">${t.geidea}</td>
      <td style="text-align:center;">${t.hpPrinters}</td>
      <td>—</td>
      <td style="text-align:center;">${t.zebraPrinters}</td>
      <td style="text-align:center;">${t.bixolonPrinters}</td>
      <td style="text-align:center;">${t.totalPrinters}</td>
      <td style="text-align:center;">${t.printerWires}</td>
      <td style="text-align:center;">${t.cameras}</td>
      <td style="text-align:center;">${t.largeCameraScreens}</td>
      <td style="text-align:center;">${t.smallCameraScreens}</td>
      <td>—</td>
      <td style="text-align:center;">${t.mobiles}</td>
      <td style="text-align:center;">${t.telephones}</td>
      <td style="text-align:center;">${t.thermometers}</td>
      <td style="text-align:center;">${t.scanners}</td>
      <td style="text-align:center;">${t.cashDrawers}</td>
      <td style="text-align:center;">${t.ups}</td>
      <td>${t.linkedSims} SIMs</td>
      <td>—</td>
      <td>—</td>
      <td>—</td>
      <td>—</td>
      <td>—</td>
      <td style="text-align:center;">${t.warehouseDelivered}</td>
      <td></td>
      <td>${escapeHtml(exportTimeStr)}</td>
  `;

  let citySummaryRows = '';
  let bodyRows = '';

  cityGroups.forEach((group, groupIdx) => {
    const { cityMeta, items: cityRows } = group;
    const ct = computeCeoInventoryTotals(cityRows);

    citySummaryRows += `
      <tr>
        <td><b>${escapeHtml(cityMeta.emoji)} ${escapeHtml(cityMeta.nameEn)}</b></td>
        <td>${escapeHtml(cityMeta.nameAr)}</td>
        <td style="text-align:center;font-weight:bold;">${ct.branchesCount}</td>
        <td style="text-align:center;color:#059669;font-weight:bold;">${ct.activeBranchesCount}</td>
        <td style="text-align:center;font-weight:bold;">${ct.pcs}</td>
        <td style="text-align:center;">${ct.monitors}</td>
        <td style="text-align:center;font-weight:bold;color:#1d4ed8;">${ct.geidea}</td>
        <td style="text-align:center;">${ct.hpPrinters}</td>
        <td style="text-align:center;">${ct.zebraPrinters}</td>
        <td style="text-align:center;">${ct.bixolonPrinters}</td>
        <td style="text-align:center;font-weight:bold;">${ct.totalPrinters}</td>
        <td style="text-align:center;">${ct.cameras}</td>
        <td style="text-align:center;">${ct.mobiles}</td>
        <td style="text-align:center;">${ct.telephones}</td>
        <td style="text-align:center;">${ct.thermometers}</td>
        <td style="text-align:center;">${ct.scanners}</td>
        <td style="text-align:center;">${ct.linkedSims}</td>
      </tr>`;

    if (groupIdx > 0) {
      bodyRows += `<tr><td colspan="${totalCols}" style="height:14px;border:none;background-color:#ffffff;"></td></tr>`;
    }

    bodyRows += buildCityBannerRowHtml(
      totalCols,
      `${cityMeta.emoji} ${cityMeta.nameEn.toUpperCase()} (${cityMeta.nameAr})\u200E — ${ct.branchesCount} Branches (${ct.activeBranchesCount} Active)`
    );

    bodyRows += cityRows
      .map(
        (r) => `
      <tr>
        <td><b>${escapeHtml(r.branch_code)}</b></td>
        <td>${escapeHtml(r.branch_name)}</td>
        <td>${escapeHtml(cityMeta.nameEn)}</td>
        <td style="color:${r.is_closed ? '#b45309' : '#059669'};font-weight:bold;">${r.is_closed ? 'CLOSED' : 'ACTIVE'}</td>
        <td style="text-align:center;font-weight:bold;">${r.pcs_count}</td>
        <td>${escapeHtml(r.cpu_ram_spec || '—')}</td>
        <td>${escapeHtml(formatCeoPcModelsSn(r))}</td>
        <td style="text-align:center;">${r.monitors_count}</td>
        <td style="text-align:center;">${r.keyboards_count}</td>
        <td style="text-align:center;">${r.mice_count}</td>
        <td style="text-align:center;">${r.mouse_pads_count}</td>
        <td style="text-align:center;font-weight:bold;color:#1d4ed8;">${r.geidea_count}</td>
        <td style="text-align:center;font-weight:bold;">${r.hp_printers_count}</td>
        <td style="font-weight:bold;color:#312e81;">${escapeHtml(r.hp_cartridge_models)}</td>
        <td style="text-align:center;">${r.zebra_printers_count}</td>
        <td style="text-align:center;">${r.bixolon_printers_count}</td>
        <td style="text-align:center;font-weight:bold;">${r.total_printers_count}</td>
        <td style="text-align:center;">${r.printer_wires_count}</td>
        <td style="text-align:center;">${r.cameras_count}</td>
        <td style="text-align:center;">${r.large_camera_screens_count}</td>
        <td style="text-align:center;">${r.small_camera_screens_count}</td>
        <td>${escapeHtml(r.dvr_nvr_spec || '—')}</td>
        <td style="text-align:center;">${r.mobiles_count}</td>
        <td style="text-align:center;">${r.telephones_count}</td>
        <td style="text-align:center;">${r.thermometers_count}</td>
        <td style="text-align:center;">${r.barcode_scanners_count}</td>
        <td style="text-align:center;">${r.cash_drawers_count}</td>
        <td style="text-align:center;">${r.ups_count}</td>
        <td>${escapeHtml(r.sim_number)}</td>
        <td>${escapeHtml(r.operator)}</td>
        <td>${escapeHtml(r.router_model)}</td>
        <td>${escapeHtml(r.computer_software || '—')}</td>
        <td>${escapeHtml(r.antivirus_program || '—')}</td>
        <td>${escapeHtml(r.branch_email || '—')}</td>
        <td style="text-align:center;">${r.warehouse_delivered_count}</td>
        <td>${escapeHtml(r.notes || '')}</td>
        <td>${escapeHtml(r.updated_at ? formatSaudiDateTime(r.updated_at) : 'Pending Audit')}</td>
      </tr>`
      )
      .join('');

    bodyRows += `
      <tr style="background-color:#dbeafe;font-weight:bold;color:#1e3a8a;">
        <td>SUBTOTAL</td>
        <td>${escapeHtml(cityMeta.nameEn.toUpperCase())} (${ct.branchesCount} Sites)</td>
        <td>${escapeHtml(cityMeta.nameEn)}</td>
        <td>${ct.activeBranchesCount} Active</td>
        ${buildTotalsCells(ct)}
      </tr>`;
  });

  const grandTotalRow = `
    <tr><td colspan="${totalCols}" style="height:10px;border:none;background-color:#ffffff;"></td></tr>
    <tr style="background-color:#1e1b4b;font-weight:bold;color:#ffffff;">
      <td>GRAND TOTAL</td>
      <td>${escapeHtml(customerName || 'All Branches')} (${totals.branchesCount} Sites)</td>
      <td>All Cities</td>
      <td>${totals.activeBranchesCount} Active</td>
      ${buildTotalsCells(totals)}
    </tr>`;

  return `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8" />
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>CEO Master IT Inventory</x:Name>
              <x:WorksheetOptions>
                <x:DisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; }
        table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }
        th { background-color: #0f172a; color: #ffffff; border: 1px solid #cbd5e1; padding: 8px 10px; font-weight: bold; text-align: left; }
        td { border: 1px solid #e2e8f0; padding: 6px 8px; font-size: 10pt; }
        .title-block { font-size: 16pt; font-weight: bold; color: #0f172a; margin-bottom: 4px; }
        .meta-block { font-size: 10pt; color: #475569; margin-bottom: 12px; }
        .section-label { font-size: 11pt; font-weight: bold; color: #1e3a8a; margin: 10px 0 6px 0; }
      </style>
    </head>
    <body>
      <div class="title-block">Al-Mujtama IT Operations Hub 360 — Executive CEO City-Wise IT Register</div>
      <div class="meta-block">Generated: ${escapeHtml(exportTimeStr)} • Customer: ${escapeHtml(customerName || 'Qasim')} • Cities: ${cityGroups.length} • Branches: ${totals.branchesCount} • PCs: ${totals.pcs} • SPAN/Geidea: ${totals.geidea} • Printers: ${totals.totalPrinters} (HP ${totals.hpPrinters} / Zebra ${totals.zebraPrinters} / Bixolon ${totals.bixolonPrinters}) • CCTV Cameras: ${totals.cameras} • Thermometers: ${totals.thermometers}</div>

      <div class="section-label">1. City-Wise Summary Overview</div>
      <table style="width:auto;min-width:850px;">
        <thead>
          <tr>
            <th>City (English)</th>
            <th>City (Arabic)</th>
            <th>Branches</th>
            <th>Active</th>
            <th>PCs</th>
            <th>Monitors</th>
            <th>SPAN / Geidea</th>
            <th>HP</th>
            <th>Zebra</th>
            <th>Bixolon</th>
            <th>Total Printers</th>
            <th>Cameras</th>
            <th>Mobiles</th>
            <th>Central Phone</th>
            <th>Thermometers</th>
            <th>Scanners</th>
            <th>SIMs</th>
          </tr>
        </thead>
        <tbody>
          ${citySummaryRows}
          <tr style="background-color:#e0e7ff;font-weight:bold;color:#1e1b4b;">
            <td>ALL CITIES TOTAL</td>
            <td>الكل</td>
            <td style="text-align:center;">${totals.branchesCount}</td>
            <td style="text-align:center;">${totals.activeBranchesCount}</td>
            <td style="text-align:center;">${totals.pcs}</td>
            <td style="text-align:center;">${totals.monitors}</td>
            <td style="text-align:center;">${totals.geidea}</td>
            <td style="text-align:center;">${totals.hpPrinters}</td>
            <td style="text-align:center;">${totals.zebraPrinters}</td>
            <td style="text-align:center;">${totals.bixolonPrinters}</td>
            <td style="text-align:center;">${totals.totalPrinters}</td>
            <td style="text-align:center;">${totals.cameras}</td>
            <td style="text-align:center;">${totals.mobiles}</td>
            <td style="text-align:center;">${totals.telephones}</td>
            <td style="text-align:center;">${totals.thermometers}</td>
            <td style="text-align:center;">${totals.scanners}</td>
            <td style="text-align:center;">${totals.linkedSims}</td>
          </tr>
        </tbody>
      </table>

      <div class="section-label">2. Detailed Branches Inventory (Grouped by City)</div>
      <table>
        <thead>
          <tr>
            <th>Branch Code</th>
            <th>Branch Name</th>
            <th>City</th>
            <th>Site Status</th>
            <th>PCs</th>
            <th>CPU / RAM / Storage Spec</th>
            <th>PC Models &amp; Serial Numbers</th>
            <th>Monitors</th>
            <th>Keyboards</th>
            <th>Mice</th>
            <th>Mouse Pads</th>
            <th>SPAN / Geidea</th>
            <th>HP Printers</th>
            <th>HP Cartridge Model</th>
            <th>Zebra Printers</th>
            <th>Bixolon Printers</th>
            <th>Total Printers</th>
            <th>Printer Wires</th>
            <th>CCTV Cameras</th>
            <th>Bari Screen</th>
            <th>Choti Screen</th>
            <th>DVR / NVR</th>
            <th>Mobiles</th>
            <th>Central Phone</th>
            <th>Thermometers</th>
            <th>Scanners</th>
            <th>Cash Drawers</th>
            <th>UPS</th>
            <th>SIM Number</th>
            <th>ISP Operator</th>
            <th>Router</th>
            <th>Computer Software</th>
            <th>Antivirus</th>
            <th>Branch Email</th>
            <th>Warehouse Delivered</th>
            <th>Audit Notes</th>
            <th>Last Audited</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
          ${grandTotalRow}
        </tbody>
      </table>
    </body>
    </html>
  `;
}

export function exportCeoMasterInventoryExcelXml(
  rows: CeoMasterInventoryRow[],
  customerName?: string
): void {
  const excelHtml = buildCeoMasterInventoryExcelHtml(rows, customerName);

  downloadBlob(
    new Blob([excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' }),
    `ceo-master-branch-it-inventory-${new Date().toISOString().slice(0, 10)}.xls`
  );
}

export function downloadBranchAssetCsvTemplate(rows: CeoMasterInventoryRow[]): void {
  const headers = [
    'branch_code',
    'branch_name',
    'city',
    'pcs_count',
    'cpu_ram_spec',
    'monitors_count',
    'keyboards_count',
    'mice_count',
    'mouse_pads_count',
    'geidea_count',
    'printer_wires_count',
    'cameras_count',
    'large_camera_screens_count',
    'small_camera_screens_count',
    'dvr_nvr_spec',
    'mobiles_count',
    'telephones_count',
    'thermometers_count',
    'barcode_scanners_count',
    'cash_drawers_count',
    'ups_count',
    'computer_software',
    'antivirus_program',
    'branch_email',
    'notes',
  ];

  const dataRows = rows.map((r) => [
    escapeCsv(r.branch_code),
    escapeCsv(r.branch_name),
    escapeCsv(r.city),
    String(r.pcs_count),
    escapeCsv(r.cpu_ram_spec),
    String(r.monitors_count),
    String(r.keyboards_count),
    String(r.mice_count),
    String(r.mouse_pads_count),
    String(r.geidea_count),
    String(r.printer_wires_count),
    String(r.cameras_count),
    String(r.large_camera_screens_count),
    String(r.small_camera_screens_count),
    escapeCsv(r.dvr_nvr_spec),
    String(r.mobiles_count),
    String(r.telephones_count),
    String(r.thermometers_count),
    String(r.barcode_scanners_count),
    String(r.cash_drawers_count),
    String(r.ups_count),
    escapeCsv(r.computer_software),
    escapeCsv(r.antivirus_program),
    escapeCsv(r.branch_email),
    escapeCsv(r.notes),
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...dataRows.map((r) => r.join(','))].join('\r\n');
  downloadBlob(
    new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
    `branch-it-assets-template-${new Date().toISOString().slice(0, 10)}.csv`
  );
}

export function escapeCsv(value: string): string {
  const str = String(value ?? '');
  // Mitigate spreadsheet CSV formula injection when cell starts with =, +, -, @
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function downloadBlob(blob: Blob, filename: string): void {
  if (typeof window === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
