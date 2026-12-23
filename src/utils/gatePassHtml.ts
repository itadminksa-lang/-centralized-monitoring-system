/**
 * Official Equipment Delivery Gate Pass Printable HTML Generator
 *
 * Audit [12]: Escapes all interpolated fields to eliminate HTML injection / XSS
 * when opening, printing, or downloading standalone HTML delivery slips.
 */

import { DispatchVoucher } from '../types/warehouse.js';

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPrintableTimestamp(raw?: string | null): string {
  if (!raw) return '—';
  const s = String(raw).trim();
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(s)) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`;
  }
  return s;
}

export function getGatePassStatusBadgeMeta(voucher: DispatchVoucher): {
  cssClass: string;
  label: string;
} {
  if (voucher.status === 'delivered') {
    return {
      cssClass: 'status-delivered',
      label: '✓ Delivered (تم الاستلام)',
    };
  }
  if (voucher.status === 'returned') {
    return {
      cssClass: 'status-returned',
      label: '↩ Returned to Warehouse (مرتجع للمستودع)',
    };
  }
  return {
    cssClass: 'status-transit',
    label: '● In Transit (جاري التوصيل)',
  };
}

export interface PrintableHtmlOptions {
  qrDataUrl?: string | null;
  signOffUrl?: string | null;
}

function isSafeQrPngDataUrl(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(url.trim())
  );
}

export function generatePrintableHtml(
  voucher: DispatchVoucher,
  options?: PrintableHtmlOptions
): string {
  const statusMeta = getGatePassStatusBadgeMeta(voucher);
  const urgencyColor =
    voucher.urgency === 'critical_pos_down'
      ? '#e11d48'
      : voucher.urgency === 'urgent'
      ? '#d97706'
      : '#4f46e5';

  const safeQrDataUrl = isSafeQrPngDataUrl(options?.qrDataUrl)
    ? options.qrDataUrl.trim()
    : null;
  const signOffReference = options?.signOffUrl
    ? escapeHtml(options.signOffUrl)
    : voucher.delivery_token
    ? `Token: ${escapeHtml(voucher.delivery_token.slice(0, 12))}...`
    : '';

  const returnSectionHtml =
    voucher.status === 'returned'
      ? `<div class="return-banner">
          <strong>Warehouse Return Check-In (إرجاع للمستودع):</strong>
          Returned by ${escapeHtml(voucher.returned_by || 'Branch Staff')}
          on ${escapeHtml(voucher.returned_at || 'Recorded')}
          — ${escapeHtml(voucher.return_reason || 'Returned to Central Warehouse')}
        </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Gate Pass ${escapeHtml(voucher.voucher_number)} - ${escapeHtml(voucher.destination_branch_name)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 15mm;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 20px;
      line-height: 1.4;
      font-size: 13px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 15px;
      margin-bottom: 20px;
    }
    .logo-title {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .logo-badge {
      background: #4f46e5;
      color: #ffffff;
      font-weight: bold;
      font-size: 20px;
      padding: 8px 14px;
      border-radius: 8px;
    }
    .company-title {
      font-size: 18px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: -0.5px;
      margin: 0;
    }
    .company-subtitle {
      font-size: 11px;
      color: #64748b;
      margin-top: 4px;
    }
    .voucher-meta {
      text-align: right;
    }
    .voucher-badge {
      display: inline-block;
      background: #e0e7ff;
      color: #3730a3;
      font-family: monospace;
      font-weight: bold;
      font-size: 14px;
      padding: 6px 12px;
      border-radius: 6px;
      border: 1px solid #c7d2fe;
    }
    .issued-date {
      font-size: 11px;
      color: #64748b;
      margin-top: 5px;
      font-family: monospace;
    }
    .grid-strip {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 12px;
      margin-bottom: 20px;
    }
    .strip-label {
      font-size: 10px;
      font-weight: bold;
      text-transform: uppercase;
      color: #64748b;
      display: block;
      margin-bottom: 3px;
    }
    .strip-value {
      font-weight: bold;
      font-size: 12px;
      color: #0f172a;
      overflow-wrap: anywhere;
    }
    .status-badge {
      display: inline-block;
      padding: 3px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: bold;
    }
    .status-delivered { background: #dcfce7; color: #166534; }
    .status-transit { background: #fef3c7; color: #92400e; }
    .status-returned { background: #f3e8ff; color: #6b21a8; }
    .return-banner {
      background: #faf5ff;
      border: 1px solid #d8b4fe;
      color: #581c87;
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 16px;
      font-size: 12px;
    }
    .table-container {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      overflow: hidden;
      margin-bottom: 20px;
    }
    .table-header {
      background: #f1f5f9;
      padding: 10px 14px;
      font-weight: bold;
      border-bottom: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }
    td {
      padding: 10px 14px;
      border-bottom: 1px solid #f1f5f9;
      font-size: 12px;
    }
    td.label-col {
      width: 32%;
      color: #64748b;
      font-weight: 600;
      background: #fafafa;
    }
    td.value-col {
      font-weight: 700;
      color: #0f172a;
      overflow-wrap: anywhere;
    }
    .serial-tag {
      font-family: monospace;
      color: #4f46e5;
      font-size: 13px;
    }
    .audit-section {
      margin-top: 25px;
    }
    .audit-title {
      font-size: 11px;
      font-weight: bold;
      text-transform: uppercase;
      color: #64748b;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 4px;
      margin-bottom: 12px;
    }
    .signature-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 15px;
    }
    .sig-box {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      border-radius: 8px;
      padding: 12px;
      min-height: 120px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .sig-header {
      font-size: 11px;
      font-weight: bold;
      color: #334155;
    }
    .sig-person {
      font-size: 12px;
      font-weight: 700;
      color: #0f172a;
      margin: 6px 0;
      overflow-wrap: anywhere;
    }
    .sig-line {
      border-top: 1px dashed #94a3b8;
      padding-top: 8px;
      font-size: 10px;
      color: #64748b;
      font-family: monospace;
    }
    .qr-section {
      margin-top: 22px;
      padding: 12px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .qr-text {
      font-size: 11px;
      color: #334155;
    }
    .qr-text strong {
      display: block;
      font-size: 12px;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .qr-code-box {
      background: #ffffff;
      padding: 6px;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      flex-shrink: 0;
    }
    .footer-note {
      margin-top: 30px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #94a3b8;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo-title">
      <div class="logo-badge">IT</div>
      <div>
        <h1 class="company-title">Al-Mujtama IT Operations Hub 360</h1>
        <div class="company-subtitle" dir="rtl">إدارة تقنية المعلومات والمستودع المركزي — سند تسليم عهدة أجهزة</div>
      </div>
    </div>
    <div class="voucher-meta">
      <div class="voucher-badge">${escapeHtml(voucher.voucher_number)}</div>
      <div class="issued-date">Date: ${escapeHtml(formatPrintableTimestamp(voucher.dispatched_at))}</div>
    </div>
  </div>

  <div class="grid-strip">
    <div>
      <span class="strip-label">Destination Branch (الفرع المستلم)</span>
      <span class="strip-value">${escapeHtml(voucher.destination_branch_name)}</span>
      <div style="font-size:11px;color:#64748b;">City: ${escapeHtml(voucher.destination_branch_city)}</div>
    </div>
    <div>
      <span class="strip-label">Dispatch Status (الحالة)</span>
      <span class="status-badge ${statusMeta.cssClass}">
        ${escapeHtml(statusMeta.label)}
      </span>
    </div>
    <div>
      <span class="strip-label">Logistics / Driver (الناقل)</span>
      <span class="strip-value">${escapeHtml(voucher.courier_or_driver)}</span>
    </div>
    <div>
      <span class="strip-label">Urgency (الأولوية)</span>
      <span class="strip-value" style="color: ${urgencyColor};">
        ${escapeHtml((voucher.urgency || 'normal').replace(/_/g, ' ').toUpperCase())}
      </span>
    </div>
  </div>

  ${returnSectionHtml}

  <div class="table-container">
    <div class="table-header">
      <span>Equipment Details (تفاصيل الجهاز المصروف)</span>
      <span style="font-family:monospace;font-size:11px;">Asset Code: ${escapeHtml(voucher.equipment_code)}</span>
    </div>
    <table>
      <tr>
        <td class="label-col">Equipment Name & Model:</td>
        <td class="value-col">${escapeHtml(voucher.equipment_name)}</td>
      </tr>
      <tr>
        <td class="label-col">Brand & Category:</td>
        <td class="value-col">${escapeHtml(voucher.equipment_brand)} (${escapeHtml(String(voucher.equipment_category || 'hardware').toUpperCase())})</td>
      </tr>
      <tr>
        <td class="label-col">Serial Number (الرقم التسلسلي):</td>
        <td class="value-col serial-tag">${escapeHtml(voucher.equipment_serial)}</td>
      </tr>
      <tr>
        <td class="label-col">Reason for Dispatch (سبب الصرف):</td>
        <td class="value-col" style="font-weight:normal;">${escapeHtml(voucher.reason_or_ticket)}</td>
      </tr>
    </table>
  </div>

  <div class="audit-section">
    <div class="audit-title">Audit Trail & Official Signatures (المسؤوليات والاعتمادات الرسمية)</div>
    <div class="signature-grid">
      <div class="sig-box">
        <div class="sig-header">1. Requested By (طالب العهدة)</div>
        <div class="sig-person">${escapeHtml(voucher.requested_by)}</div>
        <div class="sig-line">
          Time: ${escapeHtml(formatPrintableTimestamp(voucher.dispatched_at))}<br>
          Signature: ______________________
        </div>
      </div>

      <div class="sig-box">
        <div class="sig-header">2. Dispatched By (مسؤول الصرف بالمستودع)</div>
        <div class="sig-person">${escapeHtml(voucher.dispatched_by)}</div>
        <div class="sig-line">
          Warehouse Out: ${escapeHtml(formatPrintableTimestamp(voucher.dispatched_at))}<br>
          Signature: ______________________
        </div>
      </div>

      <div class="sig-box">
        <div class="sig-header">3. Received By (المستلم بالفرع)</div>
        <div class="sig-person">${escapeHtml(voucher.received_by || 'Pending Branch Signature')}</div>
        <div class="sig-line">
          Delivery Date: ${escapeHtml(voucher.received_at ? formatPrintableTimestamp(voucher.received_at) : 'Pending receipt')}<br>
          Signature: ______________________
        </div>
      </div>
    </div>
  </div>

  ${
    safeQrDataUrl || signOffReference
      ? `<div class="qr-section">
    <div class="qr-text">
      <strong>Mobile Branch Delivery Confirmation (تأكيد الاستلام بالجوال)</strong>
      <div>Branch receiver: Scan this QR code on arrival to enter your name and confirm handover immediately.</div>
      ${signOffReference ? `<div style="margin-top:4px;font-family:monospace;font-size:10px;color:#4f46e5;word-break:break-all;">${signOffReference}</div>` : ''}
    </div>
    ${safeQrDataUrl ? `<div class="qr-code-box"><img src="${safeQrDataUrl}" alt="Branch QR Sign-Off" width="88" height="88" style="display:block;" /></div>` : ''}
  </div>`
      : ''
  }

  <div class="footer-note">
    <span>Official IT custody transfer per CEO directive. Retain signed paper slip for financial audit.</span>
    <span>Reference: #${escapeHtml(voucher.id.toUpperCase())}</span>
  </div>
</body>
</html>`;
}
