import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Cpu,
  Edit3,
  HardDrive,
  Laptop,
  MemoryStick,
  MonitorCog,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import { BranchPcSpecProfile } from '../../types/branchAssets.js';

interface PcSpecTableDropdownProps {
  branchCode: string;
  cpuRamSpec: string;
  profiles: BranchPcSpecProfile[];
  onEditClick: () => void;
}

export const PcSpecTableDropdown: React.FC<PcSpecTableDropdownProps> = ({
  branchCode,
  cpuRamSpec,
  profiles,
  onEditClick,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [rectPos, setRectPos] = useState<{
    top: number;
    left: number;
    openAbove: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const hasProfiles = profiles && profiles.length > 0;
  const hasAnySpec = hasProfiles || Boolean(cpuRamSpec.trim());

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < 340 && rect.top > 340;
    const cardWidth = 440;
    const clampedLeft = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - cardWidth - 12)
    );
    setRectPos({
      top: openAbove ? rect.top - 6 : rect.bottom + 6,
      left: clampedLeft,
      openAbove,
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIdx(0);
    updatePos();
    const sync = () => updatePos();
    window.addEventListener('scroll', sync, true);
    window.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('scroll', sync, true);
      window.removeEventListener('resize', sync);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  if (!hasAnySpec) {
    return (
      <button
        type="button"
        onClick={onEditClick}
        className="text-[11px] text-slate-400 italic hover:text-indigo-600 cursor-pointer"
      >
        + Paste PC specs
      </button>
    );
  }

  const activeProfile = hasProfiles ? profiles[Math.min(selectedIdx, profiles.length - 1)] : null;
  const triggerText = hasProfiles
    ? profiles.length === 1
      ? [
          activeProfile?.model || activeProfile?.computer_name,
          activeProfile?.ram_summary.split('•')[0]?.trim(),
        ]
          .filter(Boolean)
          .join(' • ') || cpuRamSpec
      : `${profiles.length} PCs (${profiles.map((p) => p.model || p.label).slice(0, 2).join(', ')})`
    : cpuRamSpec;

  const popover =
    isOpen && rectPos
      ? createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              left: `${rectPos.left}px`,
              width: `${Math.min(440, window.innerWidth - 24)}px`,
              ...(rectPos.openAbove
                ? { bottom: `${window.innerHeight - rectPos.top}px` }
                : { top: `${rectPos.top}px` }),
            }}
            className="z-9999 rounded-2xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 shadow-2xl ring-1 ring-slate-900/10 dark:ring-white/10 overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-2.5 bg-linear-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Laptop className="w-4 h-4 text-indigo-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold tracking-wide flex items-center gap-1.5">
                    <span>{branchCode}</span>
                    <span className="text-indigo-300">•</span>
                    <span className="truncate">PC Hardware Specifications</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Multi-PC Tabs */}
            {hasProfiles && profiles.length > 1 && (
              <div className="px-3 pt-2.5 pb-1.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 flex-wrap">
                {profiles.map((p, idx) => (
                  <button
                    key={p.id || idx}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      idx === selectedIdx
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    {p.label || `PC-${idx + 1}`}
                    {p.model ? ` • ${p.model}` : ''}
                  </button>
                ))}
              </div>
            )}

            {/* Structured PC Spec Card */}
            {activeProfile ? (
              <div className="p-3.5 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      {[activeProfile.manufacturer, activeProfile.model].filter(Boolean).join(' ') ||
                        activeProfile.label}
                    </div>
                    {activeProfile.computer_name && (
                      <div className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">
                        Host: {activeProfile.computer_name}
                      </div>
                    )}
                  </div>
                  {activeProfile.serial_number && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-mono text-[11px] font-bold shrink-0">
                      <Tag className="w-3 h-3" />
                      S/N: {activeProfile.serial_number}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeProfile.processor && (
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 sm:col-span-2">
                      <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                        <Cpu className="w-3 h-3 text-indigo-500" />
                        <span>Processor</span>
                      </div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {activeProfile.processor}
                      </div>
                    </div>
                  )}

                  {activeProfile.ram_summary && (
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                        <MemoryStick className="w-3 h-3 text-emerald-500" />
                        <span>Memory (RAM)</span>
                      </div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {activeProfile.ram_summary}
                      </div>
                    </div>
                  )}

                  {activeProfile.operating_system && (
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                        <ShieldCheck className="w-3 h-3 text-blue-500" />
                        <span>Operating System</span>
                      </div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                        {activeProfile.operating_system}
                        {activeProfile.os_version ? (
                          <span className="block text-[10px] font-mono text-slate-400">
                            Build {activeProfile.os_version}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  )}

                  {(activeProfile.motherboard || activeProfile.bios_version) && (
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 sm:col-span-2">
                      <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                        <MonitorCog className="w-3 h-3 text-slate-500" />
                        <span>Motherboard &amp; BIOS</span>
                      </div>
                      <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200 mt-0.5">
                        {[
                          activeProfile.motherboard,
                          activeProfile.bios_version ? `BIOS ${activeProfile.bios_version}` : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </div>
                    </div>
                  )}
                </div>

                {(activeProfile.storage_details.length > 0 || activeProfile.storage_summary) && (
                  <div className="p-2.5 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/60">
                    <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300 mb-1">
                      <HardDrive className="w-3 h-3" />
                      <span>Storage Drives</span>
                    </div>
                    {activeProfile.storage_details.length > 0 ? (
                      <ul className="space-y-1">
                        {activeProfile.storage_details.map((drive, dIdx) => (
                          <li
                            key={dIdx}
                            className="text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-start gap-1.5"
                          >
                            <span className="font-mono text-[10px] px-1 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 shrink-0">
                              D{dIdx + 1}
                            </span>
                            <span>{drive}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        {activeProfile.storage_summary}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3.5 text-xs text-slate-700 dark:text-slate-200">
                <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Saved CPU / RAM / SSD Summary
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 font-medium">
                  {cpuRamSpec}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-[10px] text-slate-400">
                {hasProfiles ? `${profiles.length} PC profile(s) stored` : 'Quick summary'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onEditClick();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit / Paste PC Specs</span>
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="inline-flex max-w-[190px]">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full group inline-flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border text-left transition-all cursor-pointer ${
          isOpen
            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 ring-2 ring-indigo-500/20'
            : hasProfiles
            ? 'border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/30 hover:border-indigo-400 text-slate-800 dark:text-slate-100'
            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-indigo-300 text-slate-700 dark:text-slate-200'
        }`}
        title={cpuRamSpec || triggerText}
      >
        <div className="min-w-0 flex-1">
          <span className="block truncate text-[11px] font-medium">{triggerText}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {hasProfiles && (
            <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-indigo-600 text-white">
              {profiles.length}PC
            </span>
          )}
          <ChevronDown
            className={`w-3 h-3 text-slate-400 group-hover:text-indigo-600 transition-transform ${
              isOpen ? 'rotate-180 text-indigo-600' : ''
            }`}
          />
        </div>
      </button>

      {popover}
    </div>
  );
};
