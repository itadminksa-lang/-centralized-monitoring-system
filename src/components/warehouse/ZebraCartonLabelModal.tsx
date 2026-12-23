/**
 * ZebraCartonLabelModal Component
 *
 * Interactive 10.00 cm x 5.00 cm (100mm x 50mm) Thermal Carton & Box Label Printing Studio
 * matching Central IT Warehouse Zebra ZD-230 / GK-420 / ZD-420 thermal strip format.
 * Supports multi-carton batches, live Code 128B barcodes, direct 10x5cm printing,
 * standalone HTML sheet export, and raw 203-DPI ZPL (^XA...^XZ) download/copy.
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Printer,
  Plus,
  Copy,
  Check,
  Trash2,
  Download,
  Code2,
  PackagePlus,
  Layers,
  RefreshCw,
  Tag,
} from 'lucide-react';
import { WarehouseItem } from '../../types/warehouse.js';
import {
  CartonLabelData,
  CartonLabelItem,
  CARTON_NOTE_PRESETS,
  createDefaultCartonLabel,
  encodeCode128B,
  formatPieceCount,
  formatTotalsSummary,
  generateCartonCode,
  generateZebraCartonPrintHtml,
  generateZebraCartonZpl,
  normalizeDestinationHeader,
} from '../../utils/zebraCartonLabel.js';

interface BranchOption {
  id: string;
  name: string;
  branch_code: string;
  city?: string | null;
}

interface ZebraCartonLabelModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialLabels?: CartonLabelData[] | null;
  warehouseItems: WarehouseItem[];
  branches: BranchOption[];
}

const DRAFT_STORAGE_KEY = 'cpm_zebra_carton_labels_draft_v1';

function renumberCartons(list: CartonLabelData[]): CartonLabelData[] {
  const total = Math.max(1, list.length);
  return list.map((ctn, idx) => ({
    ...ctn,
    cartonNumber: idx + 1,
    totalCartons: total,
  }));
}

const Code128BarcodeSvg: React.FC<{ value: string }> = ({ value }) => {
  const encoded = useMemo(() => encodeCode128B(value, 10), [value]);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${encoded.totalModules} 52`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="w-full h-full block bg-white"
      aria-label={`Barcode ${encoded.normalizedText}`}
    >
      <rect width={encoded.totalModules} height={52} fill="#ffffff" />
      {encoded.bars.map((bar, idx) => (
        <rect
          key={`${bar.x}-${idx}`}
          x={bar.x}
          y={0}
          width={bar.width}
          height={52}
          fill="#111111"
        />
      ))}
    </svg>
  );
};

export const ZebraCartonLabelModal: React.FC<ZebraCartonLabelModalProps> = ({
  isOpen,
  onClose,
  initialLabels,
  warehouseItems,
  branches,
}) => {
  const [labels, setLabels] = useState<CartonLabelData[]>(() => [
    createDefaultCartonLabel(),
  ]);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [selectedStockItemId, setSelectedStockItemId] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [zplCopied, setZplCopied] = useState<boolean>(false);

  // Sync labels whenever modal opens or initialLabels changes
  useEffect(() => {
    if (!isOpen) return;

    if (initialLabels && initialLabels.length > 0) {
      setLabels(renumberCartons(initialLabels));
      setActiveIndex(0);
      setStatusBanner(null);
      return;
    }

    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setLabels(renumberCartons(parsed));
          setActiveIndex(0);
          setStatusBanner(null);
          return;
        }
      }
    } catch {}

    setLabels(renumberCartons([createDefaultCartonLabel()]));
    setActiveIndex(0);
    setStatusBanner(null);
  }, [isOpen, initialLabels]);

  // Persist user draft changes when editing custom labels
  useEffect(() => {
    if (!isOpen) return;
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(labels));
    } catch {}
  }, [isOpen, labels]);

  if (!isOpen) return null;

  const safeIndex = Math.min(activeIndex, Math.max(0, labels.length - 1));
  const activeLabel = labels[safeIndex] || createDefaultCartonLabel();

  const flashBanner = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => {
      setStatusBanner((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const updateActiveLabel = (patch: Partial<CartonLabelData>) => {
    setLabels((prev) =>
      renumberCartons(
        prev.map((item, idx) => (idx === safeIndex ? { ...item, ...patch } : item))
      )
    );
  };

  const handleAddCarton = () => {
    const nextSeq = labels.length + 1;
    const newCarton = createDefaultCartonLabel(
      {
        destination: activeLabel.destination,
        preparedBy: activeLabel.preparedBy,
        noteOrBin: activeLabel.noteOrBin,
        contents: [
          {
            id: `item_${Date.now().toString(36)}`,
            name: 'IT Hardware Unit',
            qty: 1,
          },
        ],
        approxWeightKg: '4.0',
      },
      nextSeq
    );
    const updated = renumberCartons([...labels, newCarton]);
    setLabels(updated);
    setActiveIndex(updated.length - 1);
  };

  const handleDuplicateCarton = () => {
    const nextSeq = labels.length + 1;
    const clone: CartonLabelData = {
      ...activeLabel,
      id: `ctn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      cartonCode: generateCartonCode(nextSeq),
      contents: activeLabel.contents.map((c, idx) => ({
        ...c,
        id: `${c.id}_copy_${idx}_${Date.now().toString(36)}`,
      })),
    };
    const updated = renumberCartons([...labels, clone]);
    setLabels(updated);
    setActiveIndex(updated.length - 1);
  };

  const handleRemoveCarton = (idxToRemove: number) => {
    if (labels.length <= 1) return;
    const filtered = labels.filter((_, idx) => idx !== idxToRemove);
    setLabels(renumberCartons(filtered));
    setActiveIndex((prev) => Math.min(prev, Math.max(0, filtered.length - 1)));
  };

  const handleAutoSequenceCodes = () => {
    const today = new Date();
    setLabels((prev) =>
      renumberCartons(
        prev.map((ctn, idx) => ({
          ...ctn,
          cartonCode: generateCartonCode(idx + 1, today),
        }))
      )
    );
    flashBanner('✓ Sequenced all carton codes as CTN-WH-YYMMDD-NN.');
  };

  const handleAddCustomLine = () => {
    const nextItem: CartonLabelItem = {
      id: `line_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: '',
      qty: 1,
    };
    updateActiveLabel({ contents: [...activeLabel.contents, nextItem] });
  };

  const handleAddStockItem = (stockId: string) => {
    if (!stockId) return;
    const found = warehouseItems.find((w) => w.id === stockId);
    if (!found) return;

    const existingIdx = activeLabel.contents.findIndex(
      (c) => c.name.trim().toLowerCase() === found.name.trim().toLowerCase()
    );

    if (existingIdx >= 0) {
      const nextContents = activeLabel.contents.map((c, idx) =>
        idx === existingIdx ? { ...c, qty: c.qty + 1 } : c
      );
      updateActiveLabel({ contents: nextContents });
    } else {
      const nextContents: CartonLabelItem[] = [
        ...activeLabel.contents,
        {
          id: `stk_${Date.now().toString(36)}`,
          name: found.name,
          qty: 1,
        },
      ];
      updateActiveLabel({
        contents: nextContents,
        noteOrBin: found.location_bin ? `Bin: ${found.location_bin}` : activeLabel.noteOrBin,
      });
    }
    setSelectedStockItemId('');
  };

  const handleUpdateLine = (lineId: string, patch: Partial<CartonLabelItem>) => {
    updateActiveLabel({
      contents: activeLabel.contents.map((c) => (c.id === lineId ? { ...c, ...patch } : c)),
    });
  };

  const handleRemoveLine = (lineId: string) => {
    updateActiveLabel({
      contents: activeLabel.contents.filter((c) => c.id !== lineId),
    });
  };

  const handlePrintThermalLabels = () => {
    try {
      const existingFrame = document.getElementById('print-zebra-labels-iframe');
      if (existingFrame) existingFrame.remove();

      const printFrame = document.createElement('iframe');
      printFrame.id = 'print-zebra-labels-iframe';
      printFrame.style.position = 'fixed';
      printFrame.style.right = '0';
      printFrame.style.bottom = '0';
      printFrame.style.width = '0';
      printFrame.style.height = '0';
      printFrame.style.border = '0';
      document.body.appendChild(printFrame);

      const doc = printFrame.contentWindow?.document;
      if (!doc) {
        handleDownloadHtmlSheet();
        return;
      }

      doc.open();
      doc.write(generateZebraCartonPrintHtml(labels));
      doc.close();

      setTimeout(() => {
        try {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
          flashBanner(`✓ Sent ${labels.length} carton label(s) (10.00 × 5.00 cm) to Zebra print queue.`);
        } catch (err) {
          console.warn('Iframe print suppressed, falling back to HTML download:', err);
          handleDownloadHtmlSheet();
        }
      }, 250);
    } catch {
      handleDownloadHtmlSheet();
    }
  };

  const handleDownloadHtmlSheet = () => {
    const html = generateZebraCartonPrintHtml(labels);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Zebra_Carton_Labels_10x5cm_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashBanner(`✓ Downloaded 10.00 × 5.00 cm printable HTML label sheet (${labels.length} carton(s)).`);
  };

  const handleDownloadZpl = () => {
    const zpl = generateZebraCartonZpl(labels);
    const blob = new Blob([zpl], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Zebra_Carton_Batch_10x5cm_${new Date().toISOString().slice(0, 10)}.zpl`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashBanner(`✓ Downloaded raw Zebra ZPL file (${labels.length} label(s), 203 DPI 100×50 mm).`);
  };

  const handleCopyZpl = async () => {
    const zpl = generateZebraCartonZpl(labels);
    await navigator.clipboard.writeText(zpl);
    setZplCopied(true);
    flashBanner('✓ Raw Zebra ZPL (^XA ... ^XZ) copied to clipboard.');
    setTimeout(() => setZplCopied(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-6xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-4 flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center shadow-xs">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white tracking-tight">
                Zebra 10×5 cm Carton Label Studio (طباعة ملصقات الكراتين زيبرا)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Code 128 thermal labels for Zebra ZD-230 / GK-420 / ZD-420 • Width 10.00 cm × Height 5.00 cm (100×50 mm)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handlePrintThermalLabels}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white shadow-xs transition-all cursor-pointer"
              title="Print 10.00 × 5.00 cm thermal strip directly to Zebra printer driver"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Zebra 10×5 cm ({labels.length})</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadZpl}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-700 dark:hover:bg-zinc-600 text-white shadow-2xs transition-colors cursor-pointer"
              title="Download raw 203 DPI ZPL commands (800×400 dots) for Zebra Setup Utilities"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .ZPL</span>
            </button>

            <button
              type="button"
              onClick={handleCopyZpl}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-700 hover:bg-slate-50 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition-colors cursor-pointer"
              title="Copy raw ZPL code"
            >
              {zplCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Code2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300" />
              )}
              <span>{zplCopied ? 'ZPL Copied' : 'Copy ZPL'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadHtmlSheet}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-700 hover:bg-slate-50 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition-colors cursor-pointer"
              title="Download printable 100×50 mm HTML sheet"
            >
              <Download className="w-3.5 h-3.5 text-indigo-500" />
              <span>HTML Sheet</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              aria-label="Close Zebra Label Studio"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status Feedback Bar */}
        {statusBanner && (
          <div className="px-5 py-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 shrink-0">
            {statusBanner}
          </div>
        )}

        {/* Two-Column Body: Editor (Left) + Live Thermal Roll Preview (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
          {/* LEFT: Carton Builder Controls */}
          <div className="lg:col-span-6 p-5 space-y-4 overflow-y-auto border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
            {/* Batch Selector Bar */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Layers className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Carton Roll Batch ({labels.length} Label{labels.length > 1 ? 's' : ''})</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleAutoSequenceCodes}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                    title="Reset carton codes sequentially (CTN-WH-YYMMDD-01..NN)"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Auto-Code</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDuplicateCarton}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddCarton}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Carton</span>
                  </button>
                </div>
              </div>

              {/* Carton Pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {labels.map((ctn, idx) => {
                  const isActive = idx === safeIndex;
                  return (
                    <div
                      key={ctn.id}
                      className={`inline-flex items-center rounded-lg border text-xs font-bold transition-colors ${
                        isActive
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-indigo-600 dark:border-indigo-500'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveIndex(idx)}
                        className="px-2.5 py-1 cursor-pointer tabular-nums"
                      >
                        Carton {idx + 1}/{labels.length}
                      </button>
                      {labels.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCarton(idx)}
                          className={`pr-2 pl-0.5 py-1 cursor-pointer ${
                            isActive ? 'text-zinc-300 hover:text-rose-300' : 'text-slate-400 hover:text-rose-500'
                          }`}
                          title="Remove carton from batch"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Destination & Carton Code */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  Header Destination (TO:)
                </label>
                <input
                  type="text"
                  value={activeLabel.destination}
                  onChange={(e) => updateActiveLabel({ destination: e.target.value })}
                  placeholder="IT WAREHOUSE"
                  className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => updateActiveLabel({ destination: 'IT WAREHOUSE' })}
                    className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer"
                  >
                    IT WAREHOUSE
                  </button>
                  {branches.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        const branch = branches.find((b) => b.id === e.target.value);
                        if (branch) {
                          updateActiveLabel({
                            destination: `${branch.branch_code} ${branch.city || branch.name}`.toUpperCase(),
                          });
                        }
                      }}
                      className="px-2 py-0.5 text-[10px] font-semibold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 max-w-[175px]"
                    >
                      <option value="">Set Branch Destination...</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.branch_code} — {b.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  Carton Barcode ID (Code 128)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={activeLabel.cartonCode}
                    onChange={(e) => updateActiveLabel({ cartonCode: e.target.value })}
                    placeholder="CTN-WH-261212-01"
                    className="flex-1 px-3 py-2 text-xs font-mono font-bold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveLabel({ cartonCode: generateCartonCode(safeIndex + 1) })
                    }
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                    title="Generate new CTN-WH carton code"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[10px] text-slate-400">
                  Encoded directly into the scannable Code 128 barcode
                </p>
              </div>
            </div>

            {/* Box Contents Editor */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                  Box Contents ({activeLabel.contents.length} line{activeLabel.contents.length !== 1 ? 's' : ''})
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {warehouseItems.length > 0 && (
                    <select
                      value={selectedStockItemId}
                      onChange={(e) => handleAddStockItem(e.target.value)}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 max-w-[210px] cursor-pointer"
                    >
                      <option value="">+ Pick from Warehouse Stock...</option>
                      {warehouseItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.item_code})
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={handleAddCustomLine}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                  >
                    <PackagePlus className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Add Line</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {activeLabel.contents.map((line, idx) => (
                  <div key={line.id} className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-slate-400 w-4 text-right">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={line.name}
                      onChange={(e) => handleUpdateLine(line.id, { name: e.target.value })}
                      placeholder="e.g. Bixolon SRP-350V Receipt Printer"
                      className="flex-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={9999}
                        value={line.qty}
                        onChange={(e) =>
                          handleUpdateLine(line.id, {
                            qty: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                          })
                        }
                        className="w-16 px-2 py-1.5 text-xs font-mono font-bold text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                      <span className="text-[10px] font-bold text-slate-400 w-7">
                        {line.qty === 1 ? 'PC' : 'PCS'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveLine(line.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      title="Remove item line"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                {activeLabel.contents.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-3">
                    No items in this carton. Click "Add Line" or pick from Warehouse Stock.
                  </p>
                )}
              </div>
            </div>

            {/* Weight, Note / Bin, Prepared By */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Approx Weight (KG)
                </label>
                <input
                  type="text"
                  value={activeLabel.approxWeightKg}
                  onChange={(e) => updateActiveLabel({ approxWeightKg: e.target.value })}
                  placeholder="e.g. 12.8"
                  className="w-full px-3 py-2 text-xs font-mono font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Prepared By
                </label>
                <input
                  type="text"
                  value={activeLabel.preparedBy}
                  onChange={(e) => updateActiveLabel({ preparedBy: e.target.value })}
                  placeholder="MUJTAMA IT"
                  className="w-full px-3 py-2 text-xs font-bold uppercase rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Note / Rack Bin Location
              </label>
              <input
                type="text"
                value={activeLabel.noteOrBin}
                onChange={(e) => updateActiveLabel({ noteOrBin: e.target.value })}
                placeholder="Note: WORKING STOCK - READY FOR ISSUE"
                className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                {CARTON_NOTE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateActiveLabel({ noteOrBin: preset })}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Tag className="w-2.5 h-2.5 text-slate-400" />
                    <span>{preset}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT: Live Thermal Strip Preview (10.00 cm x 5.00 cm Roll Carrier) */}
          <div className="lg:col-span-6 p-5 bg-zinc-200 dark:bg-zinc-950 overflow-y-auto flex flex-col items-center">
            <div className="w-full max-w-[460px] flex items-center justify-between mb-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                Live Thermal Strip Preview (10.00 × 5.00 cm)
              </span>
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                Click any label to edit
              </span>
            </div>

            {/* Simulated Liner Backing Carrier */}
            <div className="w-full max-w-[460px] rounded-xl bg-[#dcd8c0] dark:bg-zinc-900 p-3.5 shadow-inner border border-zinc-300 dark:border-zinc-800 space-y-2.5">
              {labels.map((label, idx) => {
                const isSelected = idx === safeIndex;
                const visibleItems = label.contents.slice(0, 5);
                const isSingle = visibleItems.length <= 1;
                const isDense = visibleItems.length >= 3;

                return (
                  <button
                    key={label.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`w-full text-left block bg-white text-zinc-950 rounded-md overflow-hidden transition-all cursor-pointer aspect-[2/1] shadow-sm ${
                      isSelected
                        ? 'ring-3 ring-indigo-500 ring-offset-2 ring-offset-[#dcd8c0] dark:ring-offset-zinc-900'
                        : 'hover:ring-2 hover:ring-zinc-400 opacity-95 hover:opacity-100'
                    }`}
                  >
                    <div className="w-full h-full flex flex-col">
                      {/* Dark Header Band */}
                      <div className="bg-[#3f3f46] text-white px-3.5 h-[17%] flex items-center justify-between gap-2 shrink-0">
                        <span className="font-extrabold text-[15px] sm:text-[17px] tracking-tight truncate uppercase">
                          {normalizeDestinationHeader(label.destination)}
                        </span>
                        <span className="font-bold text-[11px] sm:text-[12px] whitespace-nowrap tabular-nums">
                          CARTON {label.cartonNumber} / {label.totalCartons}
                        </span>
                      </div>

                      {/* Two-Column Label Body */}
                      <div className="flex-1 flex px-3.5 py-2 gap-2.5 min-h-0">
                        {/* Left Column: Box Contents + Totals + Carton Code + Note + Prepared By */}
                        <div className="w-[58%] flex flex-col justify-between min-w-0">
                          <div>
                            <div className="text-[8px] sm:text-[9px] font-extrabold tracking-wider text-zinc-800 uppercase mb-0.5">
                              BOX CONTENTS
                            </div>
                            <div className="space-y-0.5">
                              {visibleItems.map((item) => (
                                <div
                                  key={item.id}
                                  className={`flex items-baseline justify-between gap-2 font-bold leading-tight text-zinc-900 ${
                                    isSingle
                                      ? 'text-[13px] sm:text-[14px] py-1.5'
                                      : isDense
                                      ? 'text-[9.5px] sm:text-[10px]'
                                      : 'text-[11px] sm:text-[12px]'
                                  }`}
                                >
                                  <span className="truncate">
                                    {item.name || 'Unnamed Equipment'}
                                  </span>
                                  <span className="shrink-0 tabular-nums whitespace-nowrap">
                                    {formatPieceCount(item.qty)}
                                  </span>
                                </div>
                              ))}
                              {label.contents.length > 5 && (
                                <div className="text-[8.5px] font-semibold text-zinc-500">
                                  + {label.contents.length - 5} more item line(s)
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="leading-tight space-y-0.5">
                            <div className="text-[9.5px] sm:text-[10.5px] font-extrabold text-zinc-900 tabular-nums">
                              {formatTotalsSummary(label)}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-extrabold text-zinc-900 tracking-wide">
                              {label.cartonCode || 'CTN-WH-01'}
                            </div>
                            {label.noteOrBin && (
                              <div className="text-[8px] sm:text-[8.5px] font-semibold text-zinc-700 truncate">
                                {label.noteOrBin}
                              </div>
                            )}
                            <div className="text-[8.5px] sm:text-[9px] font-extrabold text-zinc-900 tracking-wide pt-0.5 uppercase">
                              PREPARED BY: {label.preparedBy || 'MUJTAMA IT'}
                            </div>
                          </div>
                        </div>

                        {/* Right Column: Code 128 Barcode + Human Readable + Caption */}
                        <div className="w-[42%] flex flex-col items-center justify-center text-center pt-1">
                          <div className="w-full h-[54px] sm:h-[62px]">
                            <Code128BarcodeSvg value={label.cartonCode} />
                          </div>
                          <div className="mt-1 text-[9.5px] sm:text-[10.5px] font-extrabold text-zinc-900 tracking-wide">
                            {label.cartonCode || 'CTN-WH-01'}
                          </div>
                          <div className="text-[7px] sm:text-[7.5px] font-bold text-zinc-800 tracking-tight uppercase">
                            SCAN TO RECEIVE AT DESTINATION
                          </div>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
