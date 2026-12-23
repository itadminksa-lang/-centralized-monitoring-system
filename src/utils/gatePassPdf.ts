/**
 * Official Equipment Delivery Gate Pass & Custody Voucher PDF Generator
 *
 * Audit [12]: Renders the complete bilingual English + Arabic RTL Gate Pass onto
 * a high-DPI HTML5 Canvas using native OS Arabic font shaping and embeds it into
 * an A4 jsPDF document so Arabic letters never garble or break ligatures.
 */

import { jsPDF } from 'jspdf';
import { DispatchVoucher } from '../types/warehouse.js';
import { buildDeliverySignOffUrl, generateDeliveryQrDataUrl } from './qrDeliveryUrl.js';

const FONT_STACK =
  '"Tahoma", "Segoe UI", "Noto Sans Arabic", "Cairo", "Arial", sans-serif';
const MONO_STACK =
  'ui-monospace, "Cascadia Mono", "Consolas", monospace';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string,
  lineWidth = 1.5
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

export function formatPdfTimestamp(raw?: string | null): string {
  if (!raw) return '—';
  const s = String(raw).trim();
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(s)) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`;
  }
  return s.slice(0, 24);
}

function truncateToFit(
  ctx: CanvasRenderingContext2D,
  value: string,
  maxWidth: number
): string {
  if (ctx.measureText(value).width <= maxWidth) return value;
  let truncated = value;
  while (truncated.length > 1 && ctx.measureText(`${truncated}...`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}...`;
}

function splitTokenToWidth(
  ctx: CanvasRenderingContext2D,
  token: string,
  maxWidth: number
): string[] {
  if (ctx.measureText(token).width <= maxWidth) return [token];
  const chunks: string[] = [];
  let current = '';
  for (const ch of token) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      chunks.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2
): number {
  const rawWords = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return 1;

  // Break any oversized single token (e.g. long serial/URL) so it never overflows horizontally
  const words: string[] = [];
  for (const w of rawWords) {
    words.push(...splitTokenToWidth(ctx, w, maxWidth));
  }

  let line = '';
  let linesDrawn = 0;

  for (let i = 0; i < words.length; i += 1) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      if (linesDrawn >= maxLines - 1) {
        ctx.fillText(truncateToFit(ctx, `${line} ${words.slice(i).join(' ')}`, maxWidth), x, y + linesDrawn * lineHeight);
        return linesDrawn + 1;
      }
      ctx.fillText(line, x, y + linesDrawn * lineHeight);
      linesDrawn += 1;
      line = words[i];
    } else {
      line = testLine;
    }
  }

  if (line) {
    ctx.fillText(truncateToFit(ctx, line, maxWidth), x, y + linesDrawn * lineHeight);
    linesDrawn += 1;
  }
  return Math.max(1, linesDrawn);
}

export function renderGatePassCanvas(
  voucher: DispatchVoucher,
  qrImage?: HTMLImageElement | null
): HTMLCanvasElement {
  // A4 at ~150 DPI equivalent -> 1240 x 1754 px (clean crisp text & sharp borders)
  const W = 1240;
  const H = 1754;
  const margin = 76;
  const contentW = W - margin * 2; // 1088px

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable for PDF generation');
  }

  // White page background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'top';

  // 1. Top Navy Banner
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, W, 170);
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(0, 170, W, 8);

  // "IT" Badge
  drawRoundedRect(ctx, margin, 36, 86, 94, 14, '#4f46e5');
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 38px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText('IT', margin + 43, 62);

  // Company Titles (English + Native RTL Arabic Subtitle)
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 30px ${FONT_STACK}`;
  ctx.fillText('AL-MUJTAMA IT OPERATIONS HUB 360', margin + 110, 38);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `600 20px ${FONT_STACK}`;
  ctx.fillText('OFFICIAL EQUIPMENT DELIVERY GATE PASS & CUSTODY RECORD', margin + 110, 82);

  ctx.fillStyle = '#93c5fd';
  ctx.font = `600 20px ${FONT_STACK}`;
  ctx.fillText('إدارة تقنية المعلومات والمستودع المركزي — سند تسليم عهدة أجهزة', margin + 110, 118);

  // Voucher Number Badge (Top Right)
  const badgeW = 260;
  const badgeX = W - margin - badgeW;
  drawRoundedRect(ctx, badgeX, 34, badgeW, 100, 14, '#eef2ff', '#c7d2fe', 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#3730a3';
  ctx.font = `800 26px ${MONO_STACK}`;
  ctx.fillText(truncateToFit(ctx, voucher.voucher_number, badgeW - 24), badgeX + badgeW / 2, 50);
  ctx.fillStyle = '#64748b';
  ctx.font = `600 15px ${MONO_STACK}`;
  ctx.fillText(`ISSUED: ${formatPdfTimestamp(voucher.dispatched_at)}`, badgeX + badgeW / 2, 96);

  // 2. Transfer Metadata Grid (2 rows x 2 columns)
  let y = 216;
  const colW = (contentW - 28) / 2;
  const rightX = margin + colW + 28;

  // Box 1: Destination Branch
  drawRoundedRect(ctx, margin, y, colW, 134, 12, '#f8fafc', '#cbd5e1', 1.5);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.fillText('DESTINATION BRANCH  •  الفرع المستلم', margin + 22, y + 18);
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 23px ${FONT_STACK}`;
  drawWrappedText(ctx, voucher.destination_branch_name, margin + 22, y + 48, colW - 44, 28, 2);
  ctx.fillStyle = '#475569';
  ctx.font = `600 18px ${FONT_STACK}`;
  ctx.fillText(`City / المدينة: ${voucher.destination_branch_city || 'Saudi Arabia'}`, margin + 22, y + 100);

  // Box 2: Status & Urgency
  drawRoundedRect(ctx, rightX, y, colW, 134, 12, '#f8fafc', '#cbd5e1', 1.5);
  ctx.fillStyle = '#64748b';
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.fillText('STATUS & URGENCY  •  الحالة والأولوية', rightX + 22, y + 18);

  if (voucher.status === 'delivered') {
    drawRoundedRect(ctx, rightX + 22, y + 50, 230, 40, 8, '#dcfce7', '#86efac', 1.5);
    ctx.fillStyle = '#166534';
    ctx.font = `800 18px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('DELIVERED • تم الاستلام', rightX + 137, y + 60);
  } else if (voucher.status === 'returned') {
    drawRoundedRect(ctx, rightX + 22, y + 50, 230, 40, 8, '#f3e8ff', '#d8b4fe', 1.5);
    ctx.fillStyle = '#6b21a8';
    ctx.font = `800 18px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('RETURNED • مرتجع للمستودع', rightX + 137, y + 60);
  } else {
    drawRoundedRect(ctx, rightX + 22, y + 50, 230, 40, 8, '#fef3c7', '#fcd34d', 1.5);
    ctx.fillStyle = '#92400e';
    ctx.font = `800 18px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('IN TRANSIT • جاري التوصيل', rightX + 137, y + 60);
  }

  ctx.textAlign = 'left';
  ctx.font = `800 18px ${FONT_STACK}`;
  if (voucher.urgency === 'critical_pos_down') {
    ctx.fillStyle = '#e11d48';
    ctx.fillText('CRITICAL POS DOWN', rightX + 272, y + 60);
  } else if (voucher.urgency === 'urgent') {
    ctx.fillStyle = '#d97706';
    ctx.fillText('URGENT DISPATCH', rightX + 272, y + 60);
  } else {
    ctx.fillStyle = '#4f46e5';
    ctx.fillText('ROUTINE TRANSFER', rightX + 272, y + 60);
  }
  ctx.fillStyle = '#64748b';
  ctx.font = `500 16px ${FONT_STACK}`;
  ctx.fillText('Central IT Asset Movement Compliance', rightX + 22, y + 102);

  // Row 2
  y += 156;
  // Box 3: Courier / Driver
  drawRoundedRect(ctx, margin, y, colW, 122, 12, '#f8fafc', '#cbd5e1', 1.5);
  ctx.fillStyle = '#64748b';
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.fillText('COURIER / DRIVER  •  طريقة النقل والناقل', margin + 22, y + 18);
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 20px ${FONT_STACK}`;
  drawWrappedText(ctx, voucher.courier_or_driver, margin + 22, y + 48, colW - 44, 26, 2);

  // Box 4: Dispatch Date & Time
  drawRoundedRect(ctx, rightX, y, colW, 122, 12, '#f8fafc', '#cbd5e1', 1.5);
  ctx.fillStyle = '#64748b';
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.fillText('DISPATCH DATE & TIME  •  تاريخ ووقت الصرف', rightX + 22, y + 18);
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 20px ${MONO_STACK}`;
  ctx.fillText(formatPdfTimestamp(voucher.dispatched_at), rightX + 22, y + 50);
  ctx.fillStyle = '#64748b';
  ctx.font = `500 16px ${FONT_STACK}`;
  ctx.fillText('Central Warehouse Dispatch Terminal', rightX + 22, y + 86);

  // 3. Equipment Details Table
  y += 152;
  drawRoundedRect(ctx, margin, y, contentW, 54, 10, '#e2e8f0', '#cbd5e1', 1.5);
  ctx.fillStyle = '#1e293b';
  ctx.font = `800 19px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('EQUIPMENT DETAILS  •  تفاصيل الجهاز المصروف', margin + 22, y + 15);
  ctx.textAlign = 'right';
  ctx.font = `800 18px ${MONO_STACK}`;
  ctx.fillStyle = '#3730a3';
  ctx.fillText(truncateToFit(ctx, `ASSET CODE: ${voucher.equipment_code}`, 460), W - margin - 22, y + 16);

  y += 54;
  const specRows: { label: string; value: string; isSerial?: boolean }[] = [
    { label: 'Equipment Name / اسم الجهاز:', value: voucher.equipment_name },
    {
      label: 'Brand & Category / الماركة والفئة:',
      value: `${voucher.equipment_brand} (${String(voucher.equipment_category).toUpperCase()})`,
    },
    {
      label: 'Serial Number / الرقم التسلسلي:',
      value: voucher.equipment_serial,
      isSerial: true,
    },
    {
      label: 'Reason / سبب الصرف:',
      value: voucher.reason_or_ticket || 'Branch hardware replenishment / replacement',
    },
  ];

  specRows.forEach((row, idx) => {
    const rowH = 70;
    ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(margin, y, contentW, rowH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(margin, y, contentW, rowH);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = `600 18px ${FONT_STACK}`;
    ctx.fillText(row.label, margin + 22, y + 23);

    ctx.fillStyle = row.isSerial ? '#4f46e5' : '#0f172a';
    ctx.font = row.isSerial ? `800 20px ${MONO_STACK}` : `700 19px ${FONT_STACK}`;
    drawWrappedText(ctx, row.value, margin + 390, y + 16, contentW - 415, 24, 2);

    y += rowH;
  });

  // 4. Optional Return Banner OR Custody Notice
  y += 28;
  if (voucher.status === 'returned') {
    drawRoundedRect(ctx, margin, y, contentW, 92, 10, '#faf5ff', '#d8b4fe', 1.5);
    ctx.fillStyle = '#6b21a8';
    ctx.font = `800 18px ${FONT_STACK}`;
    ctx.fillText('WAREHOUSE RETURN CHECK-IN  •  سجل إرجاع للمستودع', margin + 22, y + 16);
    ctx.fillStyle = '#581c87';
    ctx.font = `600 17px ${FONT_STACK}`;
    ctx.fillText(
      `Returned By: ${voucher.returned_by || 'Branch Staff'}   |   Time: ${voucher.returned_at || 'Recorded'}`,
      margin + 22,
      y + 44
    );
    ctx.fillText(
      `Note: ${voucher.return_reason || 'Returned to Central Warehouse'}`,
      margin + 22,
      y + 68
    );
  } else {
    drawRoundedRect(ctx, margin, y, contentW, 92, 10, '#fefce8', '#fde047', 1.5);
    ctx.fillStyle = '#a16207';
    ctx.font = `800 18px ${FONT_STACK}`;
    ctx.fillText('OFFICIAL CUSTODY ACKNOWLEDGEMENT  •  إقرار استلام عهدة رسمي', margin + 22, y + 16);
    ctx.fillStyle = '#713f12';
    ctx.font = `500 17px ${FONT_STACK}`;
    ctx.fillText(
      'This hardware asset remains company property transferred under custody to the destination branch.',
      margin + 22,
      y + 44
    );
    ctx.fillText(
      'تبقى هذه الأجهزة عهدة رسمية للشركة ويلزم توقيع جميع الأطراف أدناه للتدقيق والمطابقة.',
      margin + 22,
      y + 67
    );
  }

  // 5. 3-Party Audit Signatures
  y += 126;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 20px ${FONT_STACK}`;
  ctx.fillText('OFFICIAL AUDIT SIGNATURES  •  المسؤوليات والتوقيعات الرسمية', margin, y);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(margin, y + 32);
  ctx.lineTo(W - margin, y + 32);
  ctx.stroke();

  y += 50;
  const sigGap = 24;
  const sigW = (contentW - sigGap * 2) / 3; // ~346px
  const sigH = 290;

  const sigBoxes = [
    {
      title: '1. REQUESTED BY (طالب العهدة)',
      person: voucher.requested_by,
      meta: `Time: ${formatPdfTimestamp(voucher.dispatched_at)}`,
      caption: 'Authorized Requester Signature / توقيع الطالب',
    },
    {
      title: '2. DISPATCHED BY (مسؤول الصرف)',
      person: voucher.dispatched_by,
      meta: `Out: ${formatPdfTimestamp(voucher.dispatched_at)}`,
      caption: 'Warehouse Custodian / أمين المستودع',
    },
    {
      title: '3. RECEIVED BY (المستلم بالفرع)',
      person: voucher.received_by || 'Pending Branch Receipt (بانتظار الاستلام)',
      meta: `Received: ${voucher.received_at ? formatPdfTimestamp(voucher.received_at) : 'Awaiting delivery'}`,
      caption: 'Branch Receiver Signature / توقيع المستلم',
    },
  ];

  sigBoxes.forEach((box, idx) => {
    const bx = margin + idx * (sigW + sigGap);
    drawRoundedRect(ctx, bx, y, sigW, sigH, 12, '#f8fafc', '#cbd5e1', 1.5);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `800 16px ${FONT_STACK}`;
    ctx.fillText(box.title, bx + 20, y + 20);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 20px ${FONT_STACK}`;
    drawWrappedText(ctx, box.person, bx + 20, y + 60, sigW - 40, 26, 3);

    ctx.fillStyle = '#64748b';
    ctx.font = `600 15px ${MONO_STACK}`;
    ctx.fillText(box.meta, bx + 20, y + 160);

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(bx + 20, y + 234);
    ctx.lineTo(bx + sigW - 20, y + 234);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748b';
    ctx.font = `500 15px ${FONT_STACK}`;
    ctx.fillText(box.caption, bx + 20, y + 248);
  });

  // 6. Security Seal & QR Mobile Sign-Off Box
  y += sigH + 28;
  const sealH = qrImage ? 132 : 108;
  drawRoundedRect(ctx, margin, y, contentW, sealH, 12, '#f1f5f9', '#cbd5e1', 1.5);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText('SYSTEM VERIFICATION & MOBILE BRANCH SIGN-OFF', margin + 22, y + 18);

  ctx.fillStyle = '#475569';
  ctx.font = `600 16px ${MONO_STACK}`;
  ctx.fillText(`SYSTEM REF: #${voucher.id.toUpperCase()}  |  AUTHORIZED CONTROL PLANE`, margin + 22, y + 48);

  ctx.fillStyle = '#64748b';
  ctx.font = `500 16px ${FONT_STACK}`;
  ctx.fillText(
    qrImage
      ? 'Scan QR code at branch to record receiver name & live delivery receipt.'
      : 'Official Hardware Gate Pass issued pursuant to Executive CEO Relocation Order.',
    margin + 22,
    y + 76
  );

  if (qrImage) {
    const qrBoxSize = 112;
    const qrBoxX = W - margin - qrBoxSize - 18;
    const qrBoxY = y + 10;
    drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 8, '#ffffff', '#cbd5e1', 1.5);
    ctx.drawImage(qrImage, qrBoxX + 6, qrBoxY + 6, qrBoxSize - 12, qrBoxSize - 12);

    drawRoundedRect(ctx, qrBoxX - 186, y + 26, 168, 76, 10, '#4f46e5');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 15px ${FONT_STACK}`;
    ctx.fillText('SCAN TO SIGN', qrBoxX - 102, y + 42);
    ctx.font = `600 13px ${FONT_STACK}`;
    ctx.fillText('BRANCH RECEIPT QR', qrBoxX - 102, y + 66);
  } else {
    drawRoundedRect(ctx, W - margin - 235, y + 18, 212, 72, 10, '#4f46e5');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 17px ${FONT_STACK}`;
    ctx.fillText('OFFICIAL GATE PASS', W - margin - 129, y + 32);
    ctx.font = `600 14px ${FONT_STACK}`;
    ctx.fillText('VERIFIED & AUDITED', W - margin - 129, y + 58);
  }

  // 7. Footer
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 15px ${FONT_STACK}`;
  ctx.fillText('CONFIDENTIAL & PROPRIETARY — INTERNAL COMPANY ASSET LOGISTICS USE ONLY', margin, H - 56);
  ctx.textAlign = 'right';
  ctx.fillText('Page 1 of 1', W - margin, H - 56);

  return canvas;
}

function loadQrImageElement(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function downloadGatePassPdf(
  voucher: DispatchVoucher,
  preloadedQrDataUrl?: string | null
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  if (typeof document !== 'undefined') {
    let qrImage: HTMLImageElement | null = null;
    try {
      const qrDataUrl =
        preloadedQrDataUrl ||
        (await generateDeliveryQrDataUrl(buildDeliverySignOffUrl(voucher.delivery_token)));
      if (qrDataUrl) {
        qrImage = await loadQrImageElement(qrDataUrl);
      }
    } catch {
      qrImage = null;
    }

    const canvas = renderGatePassCanvas(voucher, qrImage);
    const imgData = canvas.toDataURL('image/png');
    doc.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  } else {
    // Non-DOM fallback (e.g. unit testing environment)
    doc.setFontSize(14);
    doc.text(`IT Gate Pass: ${voucher.voucher_number}`, 15, 20);
    doc.setFontSize(10);
    doc.text(`Branch: ${voucher.destination_branch_name}`, 15, 32);
    doc.text(`Equipment: ${voucher.equipment_name} (${voucher.equipment_serial})`, 15, 42);
  }

  const safeVoucherNo = voucher.voucher_number.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanCity = (voucher.destination_branch_city || 'KSA').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`GatePass_${safeVoucherNo}_${cleanCity}.pdf`);
}
