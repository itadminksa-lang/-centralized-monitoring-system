import React, { useState } from 'react';
import { X, Upload, Download, FileSpreadsheet, Check, AlertCircle, FileText } from 'lucide-react';
import { BranchNetworkRecord, CustomColumnDefinition } from '../../types/branchNetwork.js';

interface CsvImportExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: BranchNetworkRecord[];
  customColumns: CustomColumnDefinition[];
  onImportBranches: (imported: BranchNetworkRecord[], replace: boolean) => void;
}

import {
  escapeNetworkCsvCell,
  parseCsvRowFields,
  buildNetworkFleetExcelHtml,
  buildNetworkFleetCsvContent,
  parseNetworkFleetCsv,
} from '../../utils/networkCsvUtils.js';

export {
  escapeNetworkCsvCell,
  parseCsvRowFields,
  buildNetworkFleetExcelHtml,
  buildNetworkFleetCsvContent,
  parseNetworkFleetCsv,
};


export const CsvImportExportModal: React.FC<CsvImportExportModalProps> = ({
  isOpen,
  onClose,
  branches,
  customColumns,
  onImportBranches,
}) => {
  const [activeTab, setActiveTab] = useState<'export' | 'import'>('export');
  const [csvText, setCsvText] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [parseStatus, setParseStatus] = useState<{ count: number; error?: string } | null>(null);

  if (!isOpen) return null;

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Handle Native Styled Excel (.xls) Export with ALL custom columns and values
  const handleExportExcel = () => {
    const excelHtml = buildNetworkFleetExcelHtml(branches, customColumns);
    triggerBlobDownload(
      new Blob([excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' }),
      `KSA_Branch_Network_Fleet_${new Date().toISOString().slice(0, 10)}.xls`
    );
  };

  // Handle Export to CSV with UTF-8 BOM so Excel opens Arabic correctly
  const handleExportCsv = () => {
    const csvContent = buildNetworkFleetCsvContent(branches, customColumns);
    triggerBlobDownload(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
      `KSA_Branch_Network_Fleet_${new Date().toISOString().slice(0, 10)}.csv`
    );
  };

  // Generate & Download Blank Sample CSV Template with all current columns
  const handleDownloadTemplate = () => {
    const visibleCols = customColumns.filter((c) => c.visible && c.id !== 'actions');
    const headers = visibleCols.map((c) => escapeNetworkCsvCell(c.label)).join(',');

    const sampleRow1 = visibleCols
      .map((c) => {
        if (c.id === 'branch_code') return escapeNetworkCsvCell('PHA-107');
        if (c.id === 'city') return escapeNetworkCsvCell('Jeddah');
        if (c.id === 'district') return escapeNetworkCsvCell('Al-Rawdah');
        if (c.id === 'address') return escapeNetworkCsvCell('Prince Sultan St');
        if (c.id === 'sim_number') return escapeNetworkCsvCell('0591234567');
        if (c.id === 'operator') return escapeNetworkCsvCell('STC');
        if (c.id === 'sim_serial') return escapeNetworkCsvCell('899660-117002-999999');
        if (c.id === 'service_number') return escapeNetworkCsvCell('831040590000');
        if (c.id === 'router_model') return escapeNetworkCsvCell('RUTX50');
        if (c.id === 'vendor') return escapeNetworkCsvCell('STC');
        if (c.id === 'status') return escapeNetworkCsvCell('active');
        if (c.id === 'google_maps') return escapeNetworkCsvCell('https://maps.app.goo.gl/sample');
        if (c.isCustom) return escapeNetworkCsvCell(c.defaultValue || 'Sample Value');
        return '""';
      })
      .join(',');

    const csvContent = '\uFEFF' + [headers, sampleRow1].join('\r\n');
    triggerBlobDownload(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
      `Fleet_Import_Sample_Template_${new Date().toISOString().slice(0, 10)}.csv`
    );
  };

  // Smart CSV Parser with Flexible Header Matching & Custom Columns Support
  const handleParseAndImport = () => {
    try {
      const result = parseNetworkFleetCsv(csvText, customColumns);
      if (result.error || result.branches.length === 0) {
        setParseStatus({ count: 0, error: result.error || 'No valid rows found in CSV' });
        return;
      }

      onImportBranches(result.branches, replaceExisting);
      setParseStatus({ count: result.branches.length });
      setTimeout(() => {
        onClose();
      }, 1400);
    } catch (err: any) {
      setParseStatus({ count: 0, error: err.message || 'Error parsing CSV' });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      setCsvText(content);
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Excel / CSV Fleet Management
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Export full branch inventory or import new records
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="px-6 pt-4 flex gap-2 border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`pb-3 px-3 text-xs font-bold border-b-2 flex items-center gap-2 transition-all ${
              activeTab === 'export'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Download className="w-4 h-4" />
            Export to Excel / CSV ({branches.length} Branches)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`pb-3 px-3 text-xs font-bold border-b-2 flex items-center gap-2 transition-all ${
              activeTab === 'import'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Upload className="w-4 h-4" />
            Import / Upload CSV
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {activeTab === 'export' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-800 text-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Total Branches Included:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">{branches.length} records</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Total Export Columns:</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {customColumns.filter((c) => c.visible && c.id !== 'actions').length} columns
                  </span>
                </div>

                {/* Custom columns count & list */}
                {customColumns.filter((c) => c.isCustom).length > 0 && (
                  <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-slate-500 dark:text-slate-400 block mb-1">
                      Included Custom Columns ({customColumns.filter((c) => c.isCustom).length}):
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {customColumns
                        .filter((c) => c.isCustom)
                        .map((c) => (
                          <span
                            key={c.id}
                            className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20"
                          >
                            + {c.label}
                          </span>
                        ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                  <span className="text-slate-500 dark:text-slate-400">Format & Encoding:</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                    UTF-8 Native Excel & CSV (100% Arabic Support)
                  </span>
                </div>
              </div>

              {/* Dual Export Options: Native Styled Excel (.xls) and Universal CSV */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-all active:scale-[0.99]"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Download Excel (.xls)</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99]"
                >
                  <Download className="w-4 h-4" />
                  <span>Download CSV (.csv)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Quick Template Download Banner */}
              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-indigo-900 dark:text-indigo-200 block">
                    Need a Blank CSV Template? / هل تريد نموذج إكسل جاهز؟
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 text-[11px]">
                    Includes all default + your custom columns ({customColumns.filter((c) => c.visible && c.id !== 'actions').length} columns)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-all shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Sample Template</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  1. Select CSV File (.csv) or Paste Text:
                </label>
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleFileUpload}
                  className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 dark:file:bg-indigo-950 file:text-indigo-600 dark:file:text-indigo-400 hover:file:bg-indigo-100 cursor-pointer"
                />
              </div>

              <textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="Branch Code,City,District,Address,SIM,Operator,ICCID,ServiceNo,Router,Vendor,Status&#10;PHA-107,Jeddah,Al-Safa,Al-Ajwad St,0598296787,STC,899660-117002-776600,831040197162,ZTE,STC,active"
                rows={5}
                className="w-full p-3 font-mono text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />

              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800">
                <input
                  type="checkbox"
                  id="replaceFleet"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <label htmlFor="replaceFleet" className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                  Replace all existing branches with this file (uncheck to merge / دمج الفروع الجديدة فقط)
                </label>
              </div>

              {parseStatus?.error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {parseStatus.error}
                </div>
              )}

              {parseStatus?.count ? (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2 font-bold">
                  <Check className="w-4 h-4 shrink-0" />
                  Successfully imported {parseStatus.count} branches into live sheet!
                </div>
              ) : null}

              <button
                type="button"
                onClick={handleParseAndImport}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-all active:scale-[0.99]"
              >
                <Upload className="w-4 h-4" />
                Process & Import Branches (بدء المعالجة والاستيراد)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
