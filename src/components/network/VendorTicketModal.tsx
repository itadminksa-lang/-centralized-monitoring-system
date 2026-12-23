import React, { useEffect, useState } from 'react';
import { X, Copy, Check, Headphones, MessageSquare } from 'lucide-react';
import { BranchNetworkRecord, CustomColumnDefinition } from '../../types/branchNetwork.js';
import { loadCustomColumns } from '../../data/branchNetworkSeed.js';
import {
  SUPPORT_TICKET_ISSUES,
  SupportTicketIssueType,
  buildCompactSupportTicket,
} from '../../utils/ticketTemplates.js';

interface VendorTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  branch: BranchNetworkRecord | null;
  columns?: CustomColumnDefinition[];
}

export const VendorTicketModal: React.FC<VendorTicketModalProps> = ({
  isOpen,
  onClose,
  branch,
  columns,
}) => {
  const [copiedLang, setCopiedLang] = useState<'ar' | 'en' | 'both' | null>(null);
  const [issueType, setIssueType] = useState<SupportTicketIssueType>('outage');
  const [customNote, setCustomNote] = useState<string>('');

  useEffect(() => {
    setCopiedLang(null);
    setCustomNote('');
    setIssueType('outage');
  }, [branch?.id, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || !branch) return null;

  const activeColumns = columns && columns.length > 0 ? columns : loadCustomColumns();
  const { arabicText, englishText, combinedText } = buildCompactSupportTicket(
    branch,
    issueType,
    customNote,
    activeColumns
  );

  const handleCopy = (text: string, lang: 'ar' | 'en' | 'both') => {
    navigator.clipboard.writeText(text);
    setCopiedLang(lang);
    setTimeout(() => setCopiedLang(null), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  1-Click Telecom Support Ticket
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  {branch.branch_code}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {branch.name} • {branch.city}
                {branch.district ? ` (${branch.district})` : ''} • {branch.operator}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support ticket modal"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Quick Hardware Snapshot */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-800 text-xs">
            <div>
              <span className="text-slate-400 text-[10px] block uppercase font-mono">SIM Number</span>
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                {branch.sim_number || '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block uppercase font-mono">SIM ICCID Serial</span>
              <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 truncate block">
                {branch.sim_serial || '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block uppercase font-mono">Service No</span>
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                {branch.service_number || '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block uppercase font-mono">Router Model</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {branch.router_model}
              </span>
            </div>
          </div>

          {/* Issue Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              Select Issue / اختر نوع المشكلة
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SUPPORT_TICKET_ISSUES.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => setIssueType(item.id)}
                  className={`p-2.5 rounded-xl border text-left text-xs transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    issueType === item.id
                      ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{item.labelEn}</span>
                  <span className="text-[11px] opacity-85" dir="rtl">
                    {item.labelAr}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Optional custom note */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Note / ملاحظة إضافية (اختياري)
            </label>
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="e.g. Router power cycled, red LOS LED blinking..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>

          {/* Ready-to-Send Compact Templates */}
          <div className="space-y-3.5">
            {/* Arabic Template */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-2 bg-slate-100 dark:bg-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />
                  Arabic (عربي مختصر)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(arabicText, 'ar')}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  {copiedLang === 'ar' ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy Arabic
                    </>
                  )}
                </button>
              </div>
              <pre
                className="p-3.5 text-xs font-mono text-slate-800 dark:text-slate-200 bg-slate-50/50 dark:bg-slate-900/60 whitespace-pre-wrap leading-relaxed"
                dir="rtl"
              >
                {arabicText}
              </pre>
            </div>

            {/* English Template */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-2 bg-slate-100 dark:bg-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-indigo-500" />
                  English (Short & Complete)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(englishText, 'en')}
                  className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  {copiedLang === 'en' ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy English
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3.5 text-xs font-mono text-slate-800 dark:text-slate-200 bg-slate-50/50 dark:bg-slate-900/60 whitespace-pre-wrap leading-relaxed">
                {englishText}
              </pre>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-400">
            Support: STC (909) • Mobily (901) • Zain (959)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy(combinedText, 'both')}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 flex items-center gap-1.5 transition-opacity cursor-pointer"
            >
              {copiedLang === 'both' ? (
                <>
                  <Check className="w-3.5 h-3.5" /> Copied AR + EN!
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> Copy Both (AR + EN)
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
