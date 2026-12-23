/**
 * Zebra 4" x 2" Thermal Carton & Box Label Engine
 *
 * Provides:
 * - Deterministic ISO/IEC 15417 Code 128 Subset B SVG barcode encoding (zero dependencies)
 * - Exact 4" x 2" (101.6mm x 50.8mm) thermal print HTML (@page rules for Zebra ZD-230 / GK-420 / ZD-420)
 * - 203-DPI Zebra ZPL (^XA ... ^XZ) batch export for direct raw thermal printing
 */

import { escapeHtml } from './gatePassHtml.js';

export interface CartonLabelItem {
  id: string;
  name: string;
  qty: number;
}

export interface CartonLabelData {
  id: string;
  destination: string;
  cartonNumber: number;
  totalCartons: number;
  cartonCode: string;
  contents: CartonLabelItem[];
  approxWeightKg: string;
  noteOrBin: string;
  preparedBy: string;
}

export interface EncodedBarcode {
  bars: Array<{ x: number; width: number }>;
  totalModules: number;
  normalizedText: string;
}

// Official ISO/IEC 15417 Code 128 width patterns (values 0..106)
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', // 0..9
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', // 10..19
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', // 20..29
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', // 30..39
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', // 40..49
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', // 50..59
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', // 60..69
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', // 70..79
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', // 80..89
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', // 90..99
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',                              // 100..106
];

const START_B_CODE = 104;
const STOP_CODE = 106;

export function sanitizeCode128Text(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .split('')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  return cleaned || 'CTN-WH-01';
}

export function encodeCode128B(rawText: string, quietModules = 10): EncodedBarcode {
  const normalizedText = sanitizeCode128Text(rawText);
  const symbolValues: number[] = [START_B_CODE];
  let checksum = START_B_CODE;

  for (let i = 0; i < normalizedText.length; i += 1) {
    const val = normalizedText.charCodeAt(i) - 32;
    symbolValues.push(val);
    checksum += (i + 1) * val;
  }

  symbolValues.push(checksum % 103);
  symbolValues.push(STOP_CODE);

  const bars: Array<{ x: number; width: number }> = [];
  let cursor = quietModules;

  for (const symVal of symbolValues) {
    const pattern = CODE128_PATTERNS[symVal] || '';
    for (let idx = 0; idx < pattern.length; idx += 1) {
      const width = Number(pattern[idx]);
      if (idx % 2 === 0) {
        bars.push({ x: cursor, width });
      }
      cursor += width;
    }
  }

  return {
    bars,
    totalModules: cursor + quietModules,
    normalizedText,
  };
}

export function generateCode128BSvg(
  text: string,
  options?: { height?: number; quietModules?: number; className?: string }
): string {
  const height = options?.height ?? 56;
  const quietModules = options?.quietModules ?? 10;
  const { bars, totalModules } = encodeCode128B(text, quietModules);
  const rects = bars
    .map((bar) => `<rect x="${bar.x}" y="0" width="${bar.width}" height="${height}" fill="#111111" />`)
    .join('');
  const classAttr = options?.className ? ` class="${escapeHtml(options.className)}"` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges"${classAttr} aria-label="${escapeHtml(text)}"><rect width="${totalModules}" height="${height}" fill="#ffffff" />${rects}</svg>`;
}

export function generateCartonCode(seq = 1, date: Date = new Date()): string {
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const nn = String(Math.max(1, Math.floor(seq))).padStart(2, '0');
  return `CTN-WH-${yy}${mm}${dd}-${nn}`;
}

export function formatPieceCount(qty: number): string {
  const safeQty = Math.max(0, Math.round(Number(qty) || 0));
  return safeQty === 1 ? '1 PC' : `${safeQty} PCS`;
}

export function getTotalCartonPieces(contents: CartonLabelItem[]): number {
  return contents.reduce((sum, item) => sum + Math.max(0, Math.round(Number(item.qty) || 0)), 0);
}

export function formatTotalsSummary(label: Pick<CartonLabelData, 'contents' | 'approxWeightKg'>): string {
  const totalPcs = getTotalCartonPieces(label.contents);
  const cleanWeight = String(label.approxWeightKg || '').trim().replace(/^~/, '').replace(/\s*kg$/i, '').trim();
  const pcsLabel = `TOTAL ${totalPcs} ${totalPcs === 1 ? 'PC' : 'PCS'}`;
  if (!cleanWeight) return pcsLabel;
  return `${pcsLabel}  |  ~${cleanWeight} KG`;
}

export function normalizeDestinationHeader(destination: string): string {
  const trimmed = String(destination || '').trim();
  if (!trimmed) return 'TO: IT WAREHOUSE';
  return /^TO:\s*/i.test(trimmed) ? trimmed.toUpperCase() : `TO: ${trimmed.toUpperCase()}`;
}

export function createDefaultCartonLabel(
  overrides?: Partial<CartonLabelData>,
  seq = 1
): CartonLabelData {
  const uid = `ctn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: overrides?.id || uid,
    destination: overrides?.destination ?? 'IT WAREHOUSE',
    cartonNumber: overrides?.cartonNumber ?? seq,
    totalCartons: overrides?.totalCartons ?? 1,
    cartonCode: overrides?.cartonCode ?? generateCartonCode(seq),
    contents: overrides?.contents ?? [
      { id: `${uid}_i1`, name: 'Zebra ZD-230 Label Printer', qty: 1 },
    ],
    approxWeightKg: overrides?.approxWeightKg ?? '3.5',
    noteOrBin: overrides?.noteOrBin ?? 'Note: WORKING STOCK - READY FOR ISSUE',
    preparedBy: overrides?.preparedBy ?? 'MUJTAMA IT',
  };
}

export const CARTON_NOTE_PRESETS = [
  'Note: WORKING STOCK - READY FOR ISSUE',
  'Bin: Rack A - Shelf 1',
  'Note: BRANCH DISPATCH - HANDLE WITH CARE',
  'Note: FAULTY / FOR REPAIR WORKSHOP',
] as const;

function sanitizeZplField(value: string): string {
  return String(value || '')
    .replace(/[\^~\\]/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function truncateText(text: string, maxLen: number): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3))}...`;
}

/**
 * Generates raw 203-DPI Zebra Programming Language (^XA ... ^XZ) for 10.00 cm x 5.00 cm (100mm x 50mm = 800 x 400 dots) stock.
 * Compatible with Zebra ZD-230, GK-420d/t, ZD-420, GC-420.
 */
export function generateZebraCartonZpl(labels: CartonLabelData[]): string {
  if (!labels.length) return '';

  return labels
    .map((label) => {
      const destHeader = sanitizeZplField(normalizeDestinationHeader(label.destination));
      const safeTotalCartons = Math.max(1, Math.round(Number(label.totalCartons) || 1));
      const safeCartonNum = Math.min(safeTotalCartons, Math.max(1, Math.round(Number(label.cartonNumber) || 1)));
      const cartonCounter = `CARTON ${safeCartonNum} / ${safeTotalCartons}`;
      const cartonCode = sanitizeZplField(sanitizeCode128Text(label.cartonCode));
      const cleanWeight = sanitizeZplField(label.approxWeightKg || '')
        .replace(/\s*kg$/i, '')
        .trim();
      const totalPcs = getTotalCartonPieces(label.contents);
      const totalsPcsPart = `TOTAL ${totalPcs} ${totalPcs === 1 ? 'PC' : 'PCS'}`;
      const totalsZpl = cleanWeight
        ? `${totalsPcsPart}  |  \\7E${cleanWeight} KG`
        : totalsPcsPart;
      const noteText = sanitizeZplField(label.noteOrBin || '');
      const preparedBy = sanitizeZplField(
        label.preparedBy ? `PREPARED BY: ${label.preparedBy.toUpperCase()}` : 'PREPARED BY: MUJTAMA IT'
      );

      const visibleItems = label.contents.slice(0, 5);
      const itemYStart = 102;
      const lineStep = visibleItems.length <= 2 ? 30 : visibleItems.length <= 4 ? 24 : 20;
      const itemFontSize = visibleItems.length <= 2 ? 21 : visibleItems.length <= 4 ? 18 : 16;

      const itemLinesZpl = visibleItems
        .map((item, idx) => {
          const y = itemYStart + idx * lineStep;
          const name = sanitizeZplField(truncateText(item.name, 29));
          const qtyStr = formatPieceCount(item.qty);
          return [
            `^FO24,${y}^A0N,${itemFontSize},${itemFontSize}^FD${name}^FS`,
            `^FO364,${y}^A0N,${itemFontSize},${itemFontSize}^FB94,1,0,R^FD${qtyStr}^FS`,
          ].join('\n');
        })
        .join('\n');

      const footerBaseY = Math.max(242, itemYStart + visibleItems.length * lineStep + 12);
      const codeY = Math.min(282, footerBaseY + 26);
      const noteY = Math.min(310, codeY + 26);
      const prepY = Math.min(354, noteY + 34);

      return [
        '^XA',
        '^CI28',
        '^PW800',
        '^LL400',
        '^LH0,0',
        '^FO0,0^GB800,62,62^FS',
        `^FO24,17^FR^A0N,29,29^FD${destHeader}^FS`,
        `^FO532,20^FR^A0N,23,23^FB244,1,0,R^FD${cartonCounter}^FS`,
        '^FO24,76^A0N,17,17^FDBOX CONTENTS^FS',
        itemLinesZpl,
        `^FO24,${footerBaseY}^A0N,19,19^FH\\^FD${totalsZpl}^FS`,
        `^FO24,${codeY}^A0N,19,19^FD${cartonCode}^FS`,
        noteText ? `^FO24,${noteY}^A0N,16,16^FD${truncateText(noteText, 44)}^FS` : '',
        `^FO24,${prepY}^A0N,17,17^FD${preparedBy}^FS`,
        '^BY1,2.5,94',
        `^FO518,106^BCN,94,N,N,N,A^FD${cartonCode}^FS`,
        `^FO472,212^A0N,19,19^FB306,1,0,C^FD${cartonCode}^FS`,
        '^FO468,238^A0N,15,15^FB314,1,0,C^FDSCAN TO RECEIVE AT DESTINATION^FS',
        '^PQ1,0,1,Y',
        '^XZ',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
}

/**
 * Generates pixel-faithful 10.00 cm x 5.00 cm (100mm x 50mm) printable HTML
 * matching the Zebra thermal carton strip layout and ZDesigner 10.00 x 5.00 cm stock.
 */
export function generateZebraCartonPrintHtml(labels: CartonLabelData[]): string {
  const labelsHtml = labels
    .map((label, idx) => {
      const destHeader = escapeHtml(normalizeDestinationHeader(label.destination));
      const safeTotalCartons = Math.max(1, Math.round(Number(label.totalCartons) || 1));
      const safeCartonNum = Math.min(safeTotalCartons, Math.max(1, Math.round(Number(label.cartonNumber) || 1)));
      const cartonCounter = escapeHtml(`CARTON ${safeCartonNum} / ${safeTotalCartons}`);
      const cleanCode = sanitizeCode128Text(label.cartonCode);
      const totals = escapeHtml(formatTotalsSummary(label));
      const noteText = escapeHtml(label.noteOrBin || '');
      const preparedBy = escapeHtml(
        label.preparedBy ? `PREPARED BY: ${label.preparedBy.toUpperCase()}` : 'PREPARED BY: MUJTAMA IT'
      );
      const barcodeSvg = generateCode128BSvg(cleanCode, { height: 52, quietModules: 10 });

      const visibleContents = label.contents.slice(0, 5);
      const isCompact = visibleContents.length >= 3;
      const isSingle = visibleContents.length <= 1;

      const itemsHtml = visibleContents
        .map(
          (item) => `<div class="item-row ${isSingle ? 'item-row-lg' : isCompact ? 'item-row-sm' : ''}">
            <span class="item-name">${escapeHtml(item.name)}</span>
            <span class="item-qty">${escapeHtml(formatPieceCount(item.qty))}</span>
          </div>`
        )
        .join('');

      const overflowHtml =
        label.contents.length > 5
          ? `<div class="item-overflow">+ ${label.contents.length - 5} more item line(s)</div>`
          : '';

      return `<section class="zebra-label${idx < labels.length - 1 ? ' page-break' : ''}">
        <header class="label-header">
          <span class="header-dest">${destHeader}</span>
          <span class="header-carton">${cartonCounter}</span>
        </header>
        <div class="label-body">
          <div class="left-col">
            <div>
              <div class="box-kicker">BOX CONTENTS</div>
              <div class="items-list">
                ${itemsHtml || '<div class="item-row"><span class="item-name">No items listed</span><span class="item-qty">0 PCS</span></div>'}
                ${overflowHtml}
              </div>
            </div>
            <div class="meta-footer">
              <div class="totals-line">${totals}</div>
              <div class="code-line">${escapeHtml(cleanCode)}</div>
              ${noteText ? `<div class="note-line">${noteText}</div>` : ''}
              <div class="prep-line">${preparedBy}</div>
            </div>
          </div>
          <div class="right-col">
            <div class="barcode-wrap">${barcodeSvg}</div>
            <div class="barcode-code">${escapeHtml(cleanCode)}</div>
            <div class="barcode-caption">SCAN TO RECEIVE AT DESTINATION</div>
          </div>
        </div>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Zebra Carton Labels 10x5cm (${labels.length})</title>
  <style>
    @page {
      size: 100mm 50mm;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
      color: #111111;
    }
    .zebra-label {
      width: 100mm;
      height: 50mm;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .page-break {
      page-break-after: always;
      break-after: page;
    }
    .label-header {
      background: #27272a;
      color: #ffffff;
      height: 8.5mm;
      padding: 0 3.5mm;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 2.5mm;
      flex-shrink: 0;
    }
    .header-dest {
      font-size: 12.5pt;
      font-weight: 800;
      letter-spacing: 0.01em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .header-carton {
      font-size: 9pt;
      font-weight: 700;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .label-body {
      flex: 1;
      display: flex;
      padding: 2mm 3.5mm;
      gap: 2.5mm;
      min-height: 0;
    }
    .left-col {
      width: 58%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .box-kicker {
      font-size: 6.5pt;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: #27272a;
      margin-bottom: 0.8mm;
    }
    .items-list {
      display: flex;
      flex-direction: column;
      gap: 0.5mm;
    }
    .item-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 2mm;
      font-size: 8pt;
      font-weight: 700;
      line-height: 1.2;
    }
    .item-row-lg {
      font-size: 10.2pt;
      margin-top: 2mm;
      margin-bottom: 1.5mm;
    }
    .item-row-sm {
      font-size: 7.2pt;
      line-height: 1.15;
    }
    .item-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .item-qty {
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .item-overflow {
      font-size: 6.5pt;
      color: #52525b;
      font-weight: 600;
    }
    .meta-footer {
      display: flex;
      flex-direction: column;
      gap: 0.4mm;
    }
    .totals-line {
      font-size: 7.4pt;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    .code-line {
      font-size: 7.6pt;
      font-weight: 800;
      letter-spacing: 0.01em;
    }
    .note-line {
      font-size: 6.3pt;
      font-weight: 600;
      color: #27272a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .prep-line {
      font-size: 6.7pt;
      font-weight: 800;
      letter-spacing: 0.02em;
      margin-top: 0.5mm;
    }
    .right-col {
      width: 42%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding-top: 1mm;
    }
    .barcode-wrap {
      width: 100%;
      height: 14mm;
    }
    .barcode-wrap svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .barcode-code {
      margin-top: 0.8mm;
      font-size: 7.6pt;
      font-weight: 800;
      letter-spacing: 0.02em;
    }
    .barcode-caption {
      margin-top: 0.5mm;
      font-size: 5.8pt;
      font-weight: 700;
      letter-spacing: 0.02em;
      color: #18181b;
    }
    @media screen {
      body {
        background: #e4e4e7;
        padding: 16px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
      }
      .zebra-label {
        border-radius: 6px;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.14);
      }
    }
  </style>
</head>
<body>
  ${labelsHtml}
</body>
</html>`;
}
