import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { BranchPcSpecProfile } from '../../types/branchAssets.js';
import {
  SpecFieldKind,
  loadSavedSpecPresets,
  parsePastedSpecText,
  saveSpecPresetsToStorage,
} from '../../utils/specPresets.js';

export interface BranchSpecCount {
  value: string;
  branchCount: number;
}

interface SmartSpecComboboxProps {
  kind: SpecFieldKind;
  value: string;
  onChange: (next: string) => void;
  onPcProfileParsed?: (profile: BranchPcSpecProfile) => void;
  placeholder?: string;
  branchSpecs?: BranchSpecCount[];
  defaultTemplates?: string[];
  className?: string;
}

interface DropdownOptionItem {
  value: string;
  source: 'pasted' | 'branch' | 'template';
  branchCount?: number;
}

export const SmartSpecCombobox: React.FC<SmartSpecComboboxProps> = ({
  kind,
  value,
  onChange,
  onPcProfileParsed,
  placeholder,
  branchSpecs = [],
  defaultTemplates = [],
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [savedPresets, setSavedPresets] = useState<string[]>(() => loadSavedSpecPresets(kind));
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [dropdownRect, setDropdownRect] = useState<{
    top: number;
    left: number;
    width: number;
    openAbove: boolean;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Refresh saved presets from localStorage when opened
  useEffect(() => {
    if (isOpen) {
      setSavedPresets(loadSavedSpecPresets(kind));
    }
  }, [isOpen, kind]);

  // Clear temporary feedback badge after 3s
  useEffect(() => {
    if (!pasteFeedback) return;
    const timer = window.setTimeout(() => setPasteFeedback(null), 3000);
    return () => window.clearTimeout(timer);
  }, [pasteFeedback]);

  // Compute floating portal position and keep aligned on scroll/resize
  const updatePosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < 260 && rect.top > 260;
    setDropdownRect({
      top: openAbove ? rect.top - 6 : rect.bottom + 6,
      left: rect.left,
      width: Math.max(rect.width, 300),
      openAbove,
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);

  // Close when clicking outside container & portal menu
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        containerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  const branchCountMap = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const item of branchSpecs) {
      const clean = item.value.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += item.branchCount;
      } else {
        map.set(key, { label: clean, count: item.branchCount });
      }
    }
    return map;
  }, [branchSpecs]);

  const allOptions = useMemo<DropdownOptionItem[]>(() => {
    const items: DropdownOptionItem[] = [];
    const seen = new Set<string>();

    // 1. Pasted / user-saved presets first (newest on top)
    for (const preset of savedPresets) {
      const key = preset.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const branchHit = branchCountMap.get(key);
      items.push({
        value: preset,
        source: 'pasted',
        branchCount: branchHit?.count,
      });
    }

    // 2. Specs already saved on other branches (sorted by frequency)
    const sortedBranches = Array.from(branchCountMap.entries()).sort(
      (a, b) => b[1].count - a[1].count
    );
    for (const [key, info] of sortedBranches) {
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        value: info.label,
        source: 'branch',
        branchCount: info.count,
      });
    }

    // 3. Built-in standard templates
    for (const tpl of defaultTemplates) {
      const clean = tpl.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        value: clean,
        source: 'template',
      });
    }

    return items;
  }, [savedPresets, branchCountMap, defaultTemplates]);

  const filteredOptions = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return allOptions;
    // Show matching options first, or if exact match with selected value, show all so user can easily switch
    const exactSelected = allOptions.some((o) => o.value.toLowerCase() === q);
    if (exactSelected) return allOptions;
    const matches = allOptions.filter((o) => o.value.toLowerCase().includes(q));
    return matches.length > 0 ? matches : allOptions;
  }, [allOptions, value]);

  const addPresetsToList = (newSpecs: string[]) => {
    if (newSpecs.length === 0) return;
    const updated = saveSpecPresetsToStorage(kind, [...newSpecs, ...savedPresets]);
    setSavedPresets(updated);
  };

  const removeCustomPreset = (specToRemove: string, ev: React.MouseEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    const updated = saveSpecPresetsToStorage(
      kind,
      savedPresets.filter((item) => item.toLowerCase() !== specToRemove.toLowerCase())
    );
    setSavedPresets(updated);
  };

  const applyPastedText = (rawText: string) => {
    const parsed = parsePastedSpecText(rawText, kind);
    if (parsed.extractedPresets.length === 0) return false;

    addPresetsToList(parsed.extractedPresets);

    if (parsed.pcProfile && onPcProfileParsed) {
      onPcProfileParsed(parsed.pcProfile);
    }

    if (parsed.extractedPresets.length > 1) {
      if (!value.trim()) {
        onChange(parsed.selectedValue);
      }
      setIsOpen(true);
      setPasteFeedback(`${parsed.extractedPresets.length} specs added to dropdown`);
    } else {
      onChange(parsed.selectedValue);
      setIsOpen(true);
      setPasteFeedback(
        parsed.pcProfile
          ? `Extracted ${parsed.pcProfile.model || parsed.pcProfile.computer_name || 'PC Specs'}`
          : parsed.wasWindowsSystemInfo
          ? 'Windows spec extracted & added'
          : 'Pasted & saved to dropdown'
      );
    }
    return true;
  };

  const handlePasteEvent = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text');
    if (!pasted) return;
    const parsed = parsePastedSpecText(pasted, kind);
    if (parsed.extractedPresets.length === 0) return;

    // Intercept smart Windows info or multi-line paste, and also capture single-line paste cleanly
    e.preventDefault();
    applyPastedText(pasted);
  };

  const handleClipboardButton = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text && applyPastedText(text)) {
          inputRef.current?.focus();
          return;
        }
      }
    } catch {
      // Browser clipboard permission denied inside iframe — focus input & guide Ctrl+V
    }
    inputRef.current?.focus();
    setIsOpen(true);
    setPasteFeedback('Press Ctrl+V inside the box to paste & save');
  };

  const handleSelectOption = (optionValue: string) => {
    onChange(optionValue);
    addPresetsToList([optionValue]);
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setIsOpen(true);
      setHighlightedIndex(0);
      return;
    }
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0 ? -1 : (prev + 1) % filteredOptions.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0
          ? -1
          : (prev - 1 + filteredOptions.length) % filteredOptions.length
      );
    } else if (e.key === 'Enter') {
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        e.preventDefault();
        handleSelectOption(filteredOptions[highlightedIndex].value);
      } else {
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  const trimmedValue = value.trim();
  const canSaveCurrent =
    trimmedValue.length > 0 &&
    !savedPresets.some((p) => p.toLowerCase() === trimmedValue.toLowerCase());

  const menuContent =
    isOpen && dropdownRect
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              left: `${Math.min(dropdownRect.left, Math.max(8, window.innerWidth - dropdownRect.width - 12))}px`,
              width: `${Math.min(dropdownRect.width, window.innerWidth - 20)}px`,
              ...(dropdownRect.openAbove
                ? { bottom: `${window.innerHeight - dropdownRect.top}px` }
                : { top: `${dropdownRect.top}px` }),
            }}
            className="z-9999 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 shadow-2xl ring-1 ring-slate-900/10 dark:ring-white/10 overflow-hidden"
          >
            {/* Styled Dropdown Header */}
            <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                {pasteFeedback || (filteredOptions.length > 0 ? 'Your Saved Items' : 'Empty List — Type or Paste')}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                {canSaveCurrent && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addPresetsToList([trimmedValue]);
                      setPasteFeedback('Saved to list');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Save</span>
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={(e) => void handleClipboardButton(e)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  title="Paste copied text into list"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>Paste</span>
                </button>
              </div>
            </div>

            {/* Option List */}
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70 py-1">
              {filteredOptions.map((opt, index) => {
                const isSelected =
                  trimmedValue.toLowerCase() === opt.value.toLowerCase();
                const isHighlighted = index === highlightedIndex;

                return (
                  <div
                    key={`${opt.source}-${opt.value}`}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectOption(opt.value);
                    }}
                    className={`group px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-100'
                        : isHighlighted
                        ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-900 dark:text-white'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                      <span className="text-xs font-medium leading-snug break-words">
                        {opt.value}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {opt.branchCount ? (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          {opt.branchCount} br
                        </span>
                      ) : null}

                      {opt.source === 'pasted' && (
                        <button
                          type="button"
                          onMouseDown={(e) => removeCustomPreset(opt.value, e)}
                          className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 opacity-70 group-hover:opacity-100 cursor-pointer"
                          title="Remove from list"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredOptions.length === 0 && (
                <div className="px-3 py-4 text-center text-xs text-slate-400">
                  Empty — type or paste your own data above.
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div
        className={`mt-0.5 flex items-center rounded border bg-white dark:bg-slate-900 transition-all ${
          isOpen
            ? 'border-indigo-500 ring-2 ring-indigo-500/20'
            : 'border-indigo-300 dark:border-indigo-700 hover:border-indigo-400'
        }`}
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          placeholder={placeholder}
          onFocus={() => setIsOpen(true)}
          onClick={() => setIsOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!isOpen) setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onPaste={handlePasteEvent}
          onKeyDown={handleKeyDown}
          className="w-full px-2 py-1 text-xs bg-transparent text-slate-900 dark:text-white focus:outline-none placeholder:text-slate-400"
        />

        <div className="flex items-center gap-0.5 pr-1 shrink-0">
          {trimmedValue.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange('');
                inputRef.current?.focus();
                setIsOpen(true);
              }}
              className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Clear"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => void handleClipboardButton(e)}
            className="p-1 rounded text-indigo-500 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
            title="Paste copied text into dropdown"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              setIsOpen((prev) => !prev);
              if (!isOpen) inputRef.current?.focus();
            }}
            className="p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
            title="Show dropdown list"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                isOpen ? 'rotate-180 text-indigo-600' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {menuContent}
    </div>
  );
};
