/**
 * DeliveryVoucherModal Component
 *
 * Generates an official, printable Equipment Gate Pass & Custody Delivery Voucher
 * (سند تسليم واستلام عهدة أجهزة IT) with full signature blocks and audit trail.
 * Supports direct iframe printing, sanitized HTML/PDF download, and clipboard copy.
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  Printer,
  Building2,
  User,
  ShieldCheck,
  Truck,
  CheckCircle2,
  FileText,
  Download,
  Copy,
  Check,
  FileCheck,
  QrCode,
  ExternalLink,
} from 'lucide-react';
import { DispatchVoucher } from '../../types/warehouse.js';
import { downloadGatePassPdf } from '../../utils/gatePassPdf.js';
import {
  escapeHtml,
  getGatePassStatusBadgeMeta,
  generatePrintableHtml,
} from '../../utils/gatePassHtml.js';
import {
  buildDeliverySignOffUrl,
  generateDeliveryQrDataUrl,
} from '../../utils/qrDeliveryUrl.js';

export { escapeHtml, generatePrintableHtml };

interface DeliveryVoucherModalProps {
  voucher: DispatchVoucher | null;
  onClose: () => void;
  onMarkDelivered?: (voucherId: string) => void;
}

export const DeliveryVoucherModal: React.FC<DeliveryVoucherModalProps> = ({
  voucher,
  onClose,
  onMarkDelivered,
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedQrLink, setCopiedQrLink] = useState<boolean>(false);
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const signOffUrl = buildDeliverySignOffUrl(voucher?.delivery_token);

  useEffect(() => {
    let active = true;
    setQrDataUrl(null);
    if (!signOffUrl) return;
    void generateDeliveryQrDataUrl(signOffUrl).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [voucher?.id, signOffUrl]);

  if (!voucher) return null;

  const statusMeta = getGatePassStatusBadgeMeta(voucher);

  const handlePrintOrDownload = async () => {
    try {
      await downloadGatePassPdf(voucher, qrDataUrl);
      setDownloadSuccess(`Official Gate Pass PDF (${voucher.voucher_number}) downloaded successfully!`);
      setTimeout(() => setDownloadSuccess(null), 6000);

      const existingFrame = document.getElementById('print-voucher-iframe');
      if (existingFrame) existingFrame.remove();

      const printFrame = document.createElement('iframe');
      printFrame.id = 'print-voucher-iframe';
      printFrame.style.position = 'fixed';
      printFrame.style.right = '0';
      printFrame.style.bottom = '0';
      printFrame.style.width = '0';
      printFrame.style.height = '0';
      printFrame.style.border = '0';
      document.body.appendChild(printFrame);

      const doc = printFrame.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(generatePrintableHtml(voucher, { qrDataUrl, signOffUrl }));
        doc.close();

        setTimeout(() => {
          try {
            printFrame.contentWindow?.focus();
            printFrame.contentWindow?.print();
          } catch (e) {
            console.warn('Native iframe print suppressed by host environment, PDF was generated:', e);
          }
        }, 300);
      }
    } catch (err: any) {
      console.warn('Print error fallback:', err);
      handleDownloadHtml();
    }
  };

  const handleDownloadHtml = () => {
    const html = generatePrintableHtml(voucher, { qrDataUrl, signOffUrl });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeVoucherNo = voucher.voucher_number.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeCity = (voucher.destination_branch_city || 'KSA').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `GatePass_${safeVoucherNo}_${safeCity}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDownloadSuccess(`HTML Print Slip (${voucher.voucher_number}) downloaded!`);
    setTimeout(() => setDownloadSuccess(null), 4000);
  };

  const handleCopySummary = () => {
    const text =
      `*IT EQUIPMENT DELIVERY GATE PASS*\n` +
      `Voucher: ${voucher.voucher_number}\n` +
      `Destination: ${voucher.destination_branch_name} (${voucher.destination_branch_city})\n` +
      `Equipment: ${voucher.equipment_name}\n` +
      `Serial: ${voucher.equipment_serial}\n` +
      `Requested By: ${voucher.requested_by}\n` +
      `Dispatched By: ${voucher.dispatched_by}\n` +
      `Date & Time: ${voucher.dispatched_at}\n` +
      `Driver: ${voucher.courier_or_driver}\n` +
      `Received By: ${voucher.received_by || 'Pending'}\n` +
      `Status: ${voucher.status.toUpperCase()}`;

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-6">

        {/* Top Action Bar */}
        <div className="px-5 py-3.5 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5 print:hidden">
          <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-bold text-xs sm:text-sm">
            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Official Equipment Delivery Voucher / سند تسليم عهدة</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {voucher.status === 'in_transit' && onMarkDelivered && (
              <button
                type="button"
                onClick={() => onMarkDelivered(voucher.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-2xs transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Mark Delivered (تأكيد الاستلام)</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrintOrDownload}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white shadow-sm transition-all cursor-pointer ring-2 ring-indigo-400/30"
              title="Generate and download official bilingual PDF gate pass"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Download PDF (طباعة وحفظ PDF)</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadHtml}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-700 hover:bg-slate-50 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 shadow-2xs transition-colors cursor-pointer"
              title="Download standalone HTML slip"
            >
              <Download className="w-3.5 h-3.5 text-indigo-500" />
              <span>HTML Slip</span>
            </button>

            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              title="Copy details for WhatsApp"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Toast */}
        {downloadSuccess && (
          <div className="bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 px-5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between animate-in fade-in">
            <div className="flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-semibold">{downloadSuccess}</span>
            </div>
            <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
              Open downloaded PDF file to view or send to printer.
            </span>
          </div>
        )}

        {/* Printable Voucher Paper Document */}
        <div className="p-6 sm:p-8 space-y-6 text-slate-900 dark:text-slate-100 print:text-black print:bg-white print:p-4" id="printable-voucher">

          {/* Header */}
          <div className="flex items-start justify-between border-b-2 border-slate-900 dark:border-slate-300 pb-4">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-base shadow-xs">
                  IT
                </div>
                <div>
                  <h1 className="text-base sm:text-lg font-black tracking-tight uppercase">
                    Central IT Hardware & Logistics Control
                  </h1>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 print:text-slate-600">
                    إدارة تقنية المعلومات والمستودع المركزي — سند تسليم عهدة أجهزة
                  </p>
                </div>
              </div>
            </div>

            <div className="text-right">
              <div className="inline-block px-3 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-mono font-black text-xs sm:text-sm">
                {voucher.voucher_number}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                Issued: {voucher.dispatched_at}
              </p>
            </div>
          </div>

          {/* Delivery & Status Banner */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Destination Branch (الفرع المستلم)
              </span>
              <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1 mt-0.5">
                <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                {voucher.destination_branch_name}
              </span>
              <span className="text-[11px] text-slate-500 block">
                City: {voucher.destination_branch_city}
              </span>
            </div>

            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Dispatch Status (الحالة)
              </span>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold text-[11px] mt-0.5 ${
                voucher.status === 'delivered'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : voucher.status === 'returned'
                  ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}>
                {statusMeta.label}
              </span>
            </div>

            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Courier / Waybill (طريقة النقل)
              </span>
              <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 mt-0.5">
                <Truck className="w-3.5 h-3.5 text-slate-400" />
                {voucher.courier_or_driver}
              </span>
            </div>

            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Urgency (الأولوية)
              </span>
              <span className={`font-bold text-[11px] uppercase mt-0.5 block ${
                voucher.urgency === 'critical_pos_down'
                  ? 'text-rose-600'
                  : voucher.urgency === 'urgent'
                  ? 'text-amber-600'
                  : 'text-slate-600 dark:text-slate-300'
              }`}>
                {voucher.urgency.replace(/_/g, ' ')}
              </span>
            </div>
          </div>

          {voucher.status === 'returned' && (
            <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 text-xs text-purple-900 dark:text-purple-200">
              <strong>Returned to Central Warehouse:</strong>{' '}
              Checked in by {voucher.returned_by || 'Branch Staff'} on {voucher.returned_at || 'N/A'} —{' '}
              {voucher.return_reason || 'Returned to stock'}
            </div>
          )}

          {/* Equipment Specifications Table */}
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
            <div className="bg-slate-100 dark:bg-slate-800 px-4 py-2 border-b border-slate-200 dark:border-slate-700 font-bold text-xs flex items-center justify-between">
              <span>Equipment Details (تفاصيل الجهاز المصروف)</span>
              <span className="font-mono text-[11px] text-slate-500">Asset Tag: {voucher.equipment_code}</span>
            </div>

            <table className="w-full text-xs text-left">
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                <tr className="bg-white dark:bg-slate-900">
                  <td className="py-2.5 px-4 font-semibold text-slate-500 dark:text-slate-400 w-1/3">
                    Equipment Name & Model:
                  </td>
                  <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">
                    {voucher.equipment_name}
                  </td>
                </tr>
                <tr className="bg-slate-50/50 dark:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-semibold text-slate-500 dark:text-slate-400">
                    Manufacturer / Brand:
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                    {voucher.equipment_brand} ({voucher.equipment_category.toUpperCase()})
                  </td>
                </tr>
                <tr className="bg-white dark:bg-slate-900">
                  <td className="py-2.5 px-4 font-semibold text-slate-500 dark:text-slate-400">
                    Serial Number (الرقم التسلسلي):
                  </td>
                  <td className="py-2.5 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {voucher.equipment_serial}
                  </td>
                </tr>
                <tr className="bg-slate-50/50 dark:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-semibold text-slate-500 dark:text-slate-400">
                    Reason for Dispatch (سبب الصرف):
                  </td>
                  <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                    {voucher.reason_or_ticket}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 3-Party Audit Trail & Signatures */}
          <div className="pt-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3 border-b pb-1">
              Audit Trail & Official Signatures (المسؤوليات والاعتمادات)
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <User className="w-3.5 h-3.5 text-indigo-500" />
                  <span>1. Requested By (طالب العهدة)</span>
                </div>
                <p className="font-semibold text-xs text-slate-900 dark:text-white min-h-[32px]">
                  {voucher.requested_by}
                </p>
                <div className="pt-3 border-t border-dashed border-slate-300 dark:border-slate-700 text-[10px] text-slate-400">
                  <p>Request Timestamp: {voucher.dispatched_at}</p>
                  <p className="mt-1 font-mono">Signature: __________________</p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  <span>2. Dispatched By (مسؤول الصرف)</span>
                </div>
                <p className="font-semibold text-xs text-slate-900 dark:text-white min-h-[32px]">
                  {voucher.dispatched_by}
                </p>
                <div className="pt-3 border-t border-dashed border-slate-300 dark:border-slate-700 text-[10px] text-slate-400">
                  <p>Warehouse Out: {voucher.dispatched_at}</p>
                  <p className="mt-1 font-mono">Signature: __________________</p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-500" />
                  <span>3. Received By (المستلم بالفرع)</span>
                </div>
                <p className="font-semibold text-xs text-slate-900 dark:text-white min-h-[32px]">
                  {voucher.received_by || 'Pending Delivery Confirmation'}
                </p>
                <div className="pt-3 border-t border-dashed border-slate-300 dark:border-slate-700 text-[10px] text-slate-400">
                  <p>Delivery Date: {voucher.received_at || 'Pending receipt'}</p>
                  <p className="mt-1 font-mono">Signature: __________________</p>
                </div>
              </div>
            </div>
          </div>

          {/* Branch QR Mobile Sign-Off Card */}
          {signOffUrl && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <QrCode className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>QR Branch Delivery Sign-Off (تأكيد الاستلام بالجوال)</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Branch staff can scan this QR code on arrival to sign and confirm receipt directly without logging into the full operations console.
                </p>
                <div className="flex items-center gap-2 flex-wrap pt-1 print:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(signOffUrl);
                      setCopiedQrLink(true);
                      setTimeout(() => setCopiedQrLink(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {copiedQrLink ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedQrLink ? 'QR Link Copied' : 'Copy QR Link'}</span>
                  </button>
                  <a
                    href={signOffUrl}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open Mobile Sign-Off Page</span>
                  </a>
                </div>
              </div>

              {qrDataUrl && (
                <div className="p-2 bg-white rounded-xl border border-slate-200 shrink-0">
                  <img
                    src={qrDataUrl}
                    alt={`Delivery QR for ${voucher.voucher_number}`}
                    className="w-24 h-24 block"
                  />
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
            <span>
              This document is an official IT custody transfer per CEO directive. Retain signed copy for audit.
            </span>
            <span className="font-mono">
              System Ref: #{voucher.id.toUpperCase()}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
