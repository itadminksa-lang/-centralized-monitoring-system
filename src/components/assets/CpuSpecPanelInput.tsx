import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Laptop,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { BranchPcSpecProfile } from '../../types/branchAssets.js';
import {
  buildCombinedBranchCpuSummary,
  buildPcProfileRawSummary,
  parseFullPcSpecDump,
} from '../../utils/specPresets.js';

interface CpuSpecPanelInputProps {
  summaryValue: string;
  profiles: BranchPcSpecProfile[];
  onUpdate: (next: {
    summary: string;
    profiles: BranchPcSpecProfile[];
    detectedOs?: string;
  }) => void;
}

function createEmptyProfile(index: number): BranchPcSpecProfile {
  return {
    id: `pc_${Date.now()}_${index + 1}`,
    label: `PC-${index + 1}`,
    computer_name: '',
    manufacturer: '',
    model: '',
    serial_number: '',
    motherboard: '',
    bios_version: '',
    operating_system: '',
    os_version: '',
    processor: '',
    ram_summary: '',
    storage_summary: '',
    storage_details: [],
    raw_summary: '',
  };
}

export const CpuSpecPanelInput: React.FC<CpuSpecPanelInputProps> = ({
  summaryValue,
  profiles,
  onUpdate,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [pasteAreaValue, setPasteAreaValue] = useState('');
  const [rectPos, setRectPos] = useState<{
    top: number;
    left: number;
    width: number;
    openAbove: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelWidth = Math.min(520, window.innerWidth - 20);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < 420 && rect.top > 420;
    const clampedLeft = Math.min(
      Math.max(10, rect.left),
      Math.max(10, window.innerWidth - panelWidth - 10)
    );
    setRectPos({
      top: openAbove ? rect.top - 6 : rect.bottom + 6,
      left: clampedLeft,
      width: panelWidth,
      openAbove,
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePos();
    const sync = () => updatePos();
    window.addEventListener('scroll', sync, true);
    window.addEventListener('resize', sync);
    const focusTimer = window.setTimeout(() => {
      pasteInputRef.current?.focus();
    }, 20);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('scroll', sync, true);
      window.removeEventListener('resize', sync);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  const safeIdx = profiles.length > 0 ? Math.min(activeIdx, profiles.length - 1) : 0;
  const activeProfile: BranchPcSpecProfile =
    profiles[safeIdx] || createEmptyProfile(0);

  const commitProfiles = (
    nextProfiles: BranchPcSpecProfile[],
    detectedOs?: string,
    explicitSummary?: string
  ) => {
    const cleaned = nextProfiles.filter(
      (p) =>
        p.computer_name ||
        p.manufacturer ||
        p.model ||
        p.serial_number ||
        p.motherboard ||
        p.bios_version ||
        p.operating_system ||
        p.processor ||
        p.ram_summary ||
        p.storage_summary ||
        p.storage_details.length > 0 ||
        p.raw_summary
    );
    const nextSummary =
      explicitSummary !== undefined
        ? explicitSummary
        : cleaned.length > 0
        ? buildCombinedBranchCpuSummary(cleaned)
        : summaryValue;

    onUpdate({
      summary: nextSummary,
      profiles: nextProfiles,
      detectedOs,
    });
  };

  const handleFieldChange = (patch: Partial<BranchPcSpecProfile>) => {
    const baseList = profiles.length > 0 ? [...profiles] : [createEmptyProfile(0)];
    const updated: BranchPcSpecProfile = {
      ...baseList[safeIdx],
      ...patch,
    };
    updated.raw_summary = buildPcProfileRawSummary(updated);
    baseList[safeIdx] = updated;
    commitProfiles(baseList, patch.operating_system);
  };

  const applyPastedDump = (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;

    const baseList = profiles.length > 0 ? [...profiles] : [createEmptyProfile(0)];
    const current = baseList[safeIdx] || createEmptyProfile(safeIdx);
    const parsed = parseFullPcSpecDump(text, current.label || `PC-${safeIdx + 1}`, current.id);

    if (parsed) {
      baseList[safeIdx] = parsed;
      setPasteAreaValue('');
      commitProfiles(baseList, parsed.operating_system || undefined);
    } else {
      // Plain custom text pasted (not a structured dump) — store cleanly as custom summary/spec
      const oneLine = text.replace(/\s+/g, ' ').trim().slice(0, 200);
      baseList[safeIdx] = {
        ...current,
        processor: oneLine,
        raw_summary: oneLine,
      };
      setPasteAreaValue('');
      commitProfiles(baseList, undefined, oneLine);
    }
  };

  const handleClipboardClick = async () => {
    try {
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          applyPastedDump(text);
          return;
        }
      }
    } catch {
      // Clipboard read permission denied inside iframe
    }
    pasteInputRef.current?.focus();
  };

  const handleAddPc = () => {
    const baseList = profiles.length > 0 ? [...profiles] : [createEmptyProfile(0)];
    const nextList = [...baseList, createEmptyProfile(baseList.length)];
    setActiveIdx(nextList.length - 1);
    setPasteAreaValue('');
    onUpdate({
      summary: summaryValue,
      profiles: nextList,
    });
  };

  const handleRemovePc = (idx: number) => {
    const nextList = profiles
      .filter((_, i) => i !== idx)
      .map((p, i) => ({
        ...p,
        label: /^PC-\d+$/i.test(p.label) ? `PC-${i + 1}` : p.label,
      }));
    setActiveIdx(Math.max(0, idx - 1));
    commitProfiles(
      nextList,
      undefined,
      nextList.length > 0 ? buildCombinedBranchCpuSummary(nextList) : ''
    );
  };

  const handleClearAll = () => {
    setPasteAreaValue('');
    setActiveIdx(0);
    onUpdate({
      summary: '',
      profiles: [],
    });
  };

  const panelPortal =
    isOpen && rectPos
      ? createPortal(
          <div
            ref={panelRef}
            style={{
              position: 'fixed',
              left: `${rectPos.left}px`,
              width: `${rectPos.width}px`,
              ...(rectPos.openAbove
                ? { bottom: `${window.innerHeight - rectPos.top}px` }
                : { top: `${rectPos.top}px` }),
            }}
            className="z-9999 rounded-2xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 shadow-2xl ring-1 ring-slate-900/10 dark:ring-white/10 overflow-hidden"
          >
            {/* Header */}
            <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Laptop className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-bold text-slate-800 dark:text-white">
                  PC Hardware Details
                </span>

                <div className="flex items-center gap-1 ml-1 flex-wrap">
                  {(profiles.length > 0 ? profiles : [activeProfile]).map((p, idx) => (
                    <div key={p.id || idx} className="inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => setActiveIdx(idx)}
                        className={`px-2 py-0.5 text-[11px] font-bold border cursor-pointer ${
                          profiles.length > 1 ? 'rounded-l-md' : 'rounded-md'
                        } ${
                          idx === safeIdx
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {p.label || `PC-${idx + 1}`}
                      </button>
                      {profiles.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemovePc(idx)}
                          className="px-1 py-0.5 rounded-r-md border-y border-r border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove PC"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleAddPc}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add PC</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span>Done</span>
                </button>
              </div>
            </div>

            {/* Empty Paste / Input Area + Blank Structured Fields */}
            <div className="p-3.5 space-y-3 max-h-[70vh] overflow-y-auto">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    Paste PC Info Here
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleClipboardClick()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    <span>Paste</span>
                  </button>
                </div>
                <textarea
                  ref={pasteInputRef}
                  rows={2}
                  value={pasteAreaValue}
                  onChange={(e) => setPasteAreaValue(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData?.getData('text');
                    if (pasted) {
                      e.preventDefault();
                      applyPastedDump(pasted);
                    }
                  }}
                  placeholder="Paste text here (Ctrl+V)..."
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {pasteAreaValue.trim().length > 0 && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => applyPastedDump(pasteAreaValue)}
                      className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                    >
                      Apply Text
                    </button>
                  </div>
                )}
              </div>

              {/* Clean Empty Fields for Manual Entry / Review */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Computer Name</span>
                  <input
                    type="text"
                    value={activeProfile.computer_name}
                    onChange={(e) => handleFieldChange({ computer_name: e.target.value })}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Serial Number</span>
                  <input
                    type="text"
                    value={activeProfile.serial_number}
                    onChange={(e) => handleFieldChange({ serial_number: e.target.value })}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Manufacturer</span>
                  <input
                    type="text"
                    value={activeProfile.manufacturer}
                    onChange={(e) => handleFieldChange({ manufacturer: e.target.value })}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Model</span>
                  <input
                    type="text"
                    value={activeProfile.model}
                    onChange={(e) => handleFieldChange({ model: e.target.value })}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Processor</span>
                  <input
                    type="text"
                    value={activeProfile.processor}
                    onChange={(e) => handleFieldChange({ processor: e.target.value })}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">RAM</span>
                  <input
                    type="text"
                    value={activeProfile.ram_summary}
                    onChange={(e) => handleFieldChange({ ram_summary: e.target.value })}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Operating System</span>
                  <input
                    type="text"
                    value={activeProfile.operating_system}
                    onChange={(e) => handleFieldChange({ operating_system: e.target.value })}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Motherboard / BIOS</span>
                  <input
                    type="text"
                    value={[
                      activeProfile.motherboard,
                      activeProfile.bios_version ? `BIOS ${activeProfile.bios_version}` : '',
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                    onChange={(e) =>
                      handleFieldChange({ motherboard: e.target.value, bios_version: '' })
                    }
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Storage</span>
                  <input
                    type="text"
                    value={
                      activeProfile.storage_details.length > 0
                        ? activeProfile.storage_details.join(' | ')
                        : activeProfile.storage_summary
                    }
                    onChange={(e) =>
                      handleFieldChange({
                        storage_summary: e.target.value,
                        storage_details: e.target.value
                          .split('|')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </label>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={triggerRef} className="relative">
      <div
        onClick={() => setIsOpen(true)}
        className={`mt-0.5 flex items-center rounded border bg-white dark:bg-slate-900 transition-all cursor-pointer ${
          isOpen
            ? 'border-indigo-500 ring-2 ring-indigo-500/20'
            : 'border-indigo-300 dark:border-indigo-700 hover:border-indigo-400'
        }`}
      >
        <input
          type="text"
          value={summaryValue}
          onFocus={() => setIsOpen(true)}
          onChange={(e) =>
            onUpdate({
              summary: e.target.value,
              profiles,
            })
          }
          onPaste={(e) => {
            const pasted = e.clipboardData?.getData('text');
            if (pasted) {
              e.preventDefault();
              applyPastedDump(pasted);
              setIsOpen(true);
            }
          }}
          placeholder="Click to open empty panel or paste PC specs..."
          className="w-full px-2 py-1 text-xs bg-transparent text-slate-900 dark:text-white focus:outline-none placeholder:text-slate-400"
        />

        <div className="flex items-center gap-0.5 pr-1 shrink-0">
          {summaryValue.trim().length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleClearAll();
              }}
              className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              title="Clear"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsOpen((prev) => !prev);
            }}
            className="p-1 rounded text-slate-500 hover:text-indigo-600 cursor-pointer"
            title="Open PC Spec Panel"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                isOpen ? 'rotate-180 text-indigo-600' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {panelPortal}
    </div>
  );
};
