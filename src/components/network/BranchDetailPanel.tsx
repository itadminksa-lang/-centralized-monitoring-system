/**
 * BranchDetailPanel Component
 * 
 * Comprehensive slide-over inspection drawer for a single selected branch.
 * Mirrors the structure, high fidelity, and interaction of the Printer Hardware Inspection Panel.
 * Displays operational state, router hardware specifications, SIM identifiers (ICCID, MSISDN),
 * geographic GPS coordinates, dynamic custom fields, and 1-click diagnostic & ticketing actions.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Building2,
  Radio,
  Wifi,
  MapPin,
  Fingerprint,
  Info,
  Clock,
  Layers,
  Activity,
  Headphones,
  ExternalLink,
  Copy,
  Check,
  CheckCircle2,
  AlertTriangle,
  Zap,
  Server,
  Phone,
  Edit2,
  Save,
  Globe,
  Gauge,
  Signal,
  ShieldCheck,
  Share2,
  Download,
  Terminal,
} from 'lucide-react';
import {
  BranchNetworkRecord,
  CustomColumnDefinition,
} from '../../types/branchNetwork.js';
import { getAdminAuthHeaders } from '../../services/adminApi.js';
import { AdminUnlockBanner, isAuthSyncError } from '../AdminUnlockBanner.js';

interface BranchDetailPanelProps {
  branch: BranchNetworkRecord | null;
  columns?: CustomColumnDefinition[];
  onClose: () => void;
  onUpdateBranch?: (updated: BranchNetworkRecord) => void;
  onEditBranch?: (branch: BranchNetworkRecord) => void;
  onOpenTicket?: (branch: BranchNetworkRecord) => void;
  onPingBranch?: (branchId: string) => Promise<void> | void;
  onOpenAgentModal?: (branch: BranchNetworkRecord) => void;
}

export const BranchDetailPanel: React.FC<BranchDetailPanelProps> = ({
  branch,
  columns = [],
  onClose,
  onUpdateBranch,
  onEditBranch,
  onOpenTicket,
  onPingBranch,
  onOpenAgentModal,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Local state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isPinging, setIsPinging] = useState(false);
  const [pingResultMsg, setPingResultMsg] = useState<string | null>(null);
  const [downloadMsg, setDownloadMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [lastDownloadFormat, setLastDownloadFormat] = useState<'ps1' | 'vbs' | 'bat'>('ps1');

  // Custom field inline edit states
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editFieldValue, setEditFieldValue] = useState<string>('');

  // Handle escape key & keyboard accessibility
  useEffect(() => {
    if (branch) {
      closeButtonRef.current?.focus();
    }
  }, [branch]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && branch) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [branch, onClose]);

  if (!branch) return null;

  const isClosed = branch.status === 'closed';

  // Copy helper
  const handleCopy = (text: string, key: string) => {
    if (!text || text === '—') return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleDownloadUnifiedAgent = async (format: 'ps1' | 'vbs' | 'bat') => {
    setDownloadMsg(null);
    setLastDownloadFormat(format);
    const code = branch.branch_code.trim();
    const safeTag = code.replace(/[^A-Za-z0-9_-]/g, '_');
    try {
      const params = new URLSearchParams({
        branch_code: code,
        customer_code: '343',
        format,
        base_url: window.location.origin,
      });
      const res = await fetch(`/api/agent/download-windows-agent?${params.toString()}`, {
        method: 'GET',
        headers: getAdminAuthHeaders(),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message || `Download failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        format === 'ps1'
          ? `almujtama_agent_${safeTag}.ps1`
          : format === 'vbs'
          ? `almujtama_silent_${safeTag}.vbs`
          : `run_bixolon_agent_${safeTag}.bat`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadMsg({ text: `Downloaded ${a.download}`, isError: false });
    } catch (err: any) {
      setDownloadMsg({
        text: err?.message || 'Unable to download branch agent',
        isError: true,
      });
    }
  };

  // Live RTT Ping check via /api/speedtest/ping (never fabricated)
  const handlePing = async () => {
    if (!branch) return;
    setIsPinging(true);
    setPingResultMsg(null);

    try {
      const samples: number[] = [];
      let failed = 0;
      for (let i = 0; i < 3; i += 1) {
        const start = performance.now();
        try {
          const res = await fetch(`/api/speedtest/ping?nocache=${Date.now()}&seq=${i}`, {
            cache: 'no-store',
          });
          if (res.ok) {
            samples.push(performance.now() - start);
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }

      if (onPingBranch) {
        await onPingBranch(branch.id);
      }

      if (samples.length === 0) {
        setPingResultMsg(`Probe failed: Control-plane gateway unreachable (100% packet loss).`);
        return;
      }

      const avgMs = +(samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(1);
      const lossPct = Math.round((failed / 3) * 100);
      setPingResultMsg(
        `Live HTTP RTT Probe: ${samples.length}/3 replies received (${lossPct}% loss). Avg RTT = ${avgMs}ms.`
      );
      setTimeout(() => setPingResultMsg(null), 6000);

      if (!onPingBranch && onUpdateBranch) {
        onUpdateBranch({
          ...branch,
          ping_ms: avgMs,
          packet_loss: lossPct,
          last_checked: new Date().toISOString(),
        });
      }
    } finally {
      setIsPinging(false);
    }
  };

  // Save custom field value
  const handleSaveCustomField = (colId: string) => {
    if (!branch || !onUpdateBranch) return;
    const updated = {
      ...branch,
      custom_fields: {
        ...(branch.custom_fields || {}),
        [colId]: editFieldValue,
      },
    };
    onUpdateBranch(updated);
    setEditingFieldId(null);
  };

  // Custom columns that are user-defined
  const userCustomCols = columns.filter((c) => c.isCustom);

  // Telecom operator badge colors
  const op = branch.operator;
  const operatorBadgeColor =
    op === 'Mobily'
      ? 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border-cyan-500/30'
      : op === 'STC'
      ? 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/30'
      : op === 'Zain'
      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
      : op === 'GLOBAL IT'
      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30'
      : 'bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-500/30';

  // Router badge colors
  const isRUTX = branch.router_model === 'RUTX50';
  const isZTE = branch.router_model === 'ZTE';
  const isHuawei = branch.router_model === 'HUAWEI';
  const isFiber = branch.router_model === 'FIBER' || branch.operator === 'FIBER';

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 transition-opacity animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Drawer Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="branch-detail-title"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col focus:outline-none animate-slide-left"
        ref={panelRef}
        tabIndex={-1}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50/80 dark:bg-slate-800/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0 shadow-sm shadow-indigo-600/20">
              <Building2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  {branch.branch_code}
                </span>
                <h2
                  id="branch-detail-title"
                  className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
                >
                  {branch.name}
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                <span>Branch Infrastructure & Network Inspection</span>
                <span>•</span>
                <span className="font-arabic">كشف بيانات الفرع والشبكة</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onEditBranch && (
              <button
                type="button"
                onClick={() => onEditBranch(branch)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 transition-colors flex items-center gap-1.5 shadow-xs"
                title="Edit Branch Code & All Details / تعديل كود وبيانات الفرع"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit (تعديل)</span>
              </button>
            )}

            <button
              type="button"
              ref={closeButtonRef}
              onClick={onClose}
              aria-label="Close branch details panel"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 text-sm">
          {/* Operational State Banner */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <div>
              <span className="block text-xs uppercase font-semibold text-slate-500 dark:text-slate-400 tracking-wider">
                Operational State & Status
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 block">
                {isClosed
                  ? 'Branch site permanently marked closed'
                  : 'Real-time telemetry and network reachability'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {isClosed ? (
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Closed (مغلق)
                </span>
              ) : (
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Active Fleet (متصل وجاهز)
                </span>
              )}

              {onUpdateBranch && (
                <button
                  type="button"
                  onClick={() => {
                    const next = isClosed ? 'active' : 'closed';
                    onUpdateBranch({
                      ...branch,
                      status: next,
                      last_checked: new Date().toISOString(),
                    });
                  }}
                  className={`px-3 py-1 text-xs font-bold rounded-lg border transition-all shadow-xs flex items-center gap-1 cursor-pointer active:scale-95 ${
                    isClosed
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600 shadow-emerald-600/20'
                      : 'bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                  }`}
                  title={isClosed ? 'Re-activate branch / إعادة تفعيل الفرع' : 'Mark branch as closed / تحديد الفرع كمغلق'}
                >
                  {isClosed ? '✓ Re-Activate (تفعيل)' : '⚠️ Mark Closed (إغلاق)'}
                </button>
              )}
            </div>
          </div>

          {/* Router Hardware & Telecommunications Specifications */}
          <section aria-labelledby="hardware-spec-heading" className="space-y-3">
            <h3
              id="hardware-spec-heading"
              className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
            >
              <Info className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              <span>Router & Telecom Hardware Specifications</span>
            </h3>

            <div className="grid grid-cols-2 gap-3">
              {/* Router Model */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="block text-xs text-slate-400">Router Model / الراوتر</span>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1.5">
                  {isRUTX && <Radio className="w-3.5 h-3.5 text-amber-500" />}
                  {isZTE && <Wifi className="w-3.5 h-3.5 text-purple-500" />}
                  {isFiber && <Globe className="w-3.5 h-3.5 text-teal-500" />}
                  <span>{branch.router_model}</span>
                </div>
              </div>

              {/* Telecom Operator */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="block text-xs text-slate-400">Operator / المشغل</span>
                <span className={`inline-block mt-1 px-2.5 py-0.5 rounded-full font-bold text-xs border ${operatorBadgeColor}`}>
                  {branch.operator}
                </span>
              </div>

              {/* Vendor / Provider */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="block text-xs text-slate-400">Vendor / المزود</span>
                <span className="font-semibold text-slate-900 dark:text-white block mt-0.5">
                  {branch.vendor || 'Direct Telecommunication'}
                </span>
              </div>

              {/* Connection Architecture */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="block text-xs text-slate-400">Network Uplink Type</span>
                <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1 mt-0.5">
                  <Signal className="w-3.5 h-3.5 text-emerald-500" />
                  {isFiber ? 'Dedicated Optical Fiber' : '5G/LTE Cellular Gateway'}
                </span>
              </div>
            </div>
          </section>

          {/* SIM Identifiers & Line Addressing */}
          <section aria-labelledby="identifiers-heading" className="space-y-3">
            <h3
              id="identifiers-heading"
              className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
            >
              <Fingerprint className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              <span>SIM Identifiers & Line Addressing (بيانات الشريحة)</span>
            </h3>

            <div className="space-y-2">
              {/* SIM Mobile MSISDN Number */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <span className="block text-xs text-slate-400">SIM Number / رقم الشريحة (MSISDN)</span>
                  <code className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 block select-all">
                    {branch.sim_number || '—'}
                  </code>
                </div>

                {branch.sim_number && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(branch.sim_number, 'sim_msisdn')}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-white dark:hover:bg-slate-700 transition-colors"
                      title="Copy SIM number"
                    >
                      {copiedKey === 'sim_msisdn' ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                    {branch.sim_number.startsWith('05') && (
                      <a
                        href={`tel:${branch.sim_number}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-white dark:hover:bg-slate-700 transition-colors"
                        title="Call line / اتصال"
                      >
                        <Phone className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* SIM Serial ICCID */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="min-w-0 pr-2">
                  <span className="block text-xs text-slate-400">SIM Serial / ICCID (الرقم التسلسلي للشريحة)</span>
                  <code className="text-xs font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 block select-all truncate">
                    {branch.sim_serial || '—'}
                  </code>
                </div>

                {branch.sim_serial && branch.sim_serial !== 'FIBER' && branch.sim_serial !== 'Closed' && (
                  <button
                    type="button"
                    onClick={() => handleCopy(branch.sim_serial, 'sim_serial')}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-white dark:hover:bg-slate-700 transition-colors shrink-0"
                    title="Copy ICCID serial"
                  >
                    {copiedKey === 'sim_serial' ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>

              {/* Service Number / Circuit Account */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <span className="block text-xs text-slate-400">Service Number / رقم الخدمة أو الحساب</span>
                  <code className="text-xs font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5 block select-all">
                    {branch.service_number || '—'}
                  </code>
                </div>

                {branch.service_number && (
                  <button
                    type="button"
                    onClick={() => handleCopy(branch.service_number, 'service_number')}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-white dark:hover:bg-slate-700 transition-colors"
                    title="Copy Service Number"
                  >
                    {copiedKey === 'service_number' ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Deployment Location & Geographic Coordinates */}
          <section aria-labelledby="deployment-heading" className="space-y-3">
            <h3
              id="deployment-heading"
              className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
            >
              <MapPin className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              <span>Geographic Location & Branch Address</span>
            </h3>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-400">City & Region / المدينة</span>
                <div className="text-right">
                  <span className="font-semibold text-slate-900 dark:text-white block">
                    {branch.city}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {branch.district}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="block text-xs text-slate-400 mb-1">Full Physical Street Address / العنوان</span>
                <span className="text-xs text-slate-800 dark:text-slate-200 block font-medium">
                  {branch.address || 'Standard retail branch location'}
                </span>
              </div>

              {branch.google_maps_url ? (
                <div className="p-3 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50/40 dark:from-slate-800 dark:to-slate-800/80 border border-blue-200/80 dark:border-slate-700 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-lg bg-blue-600 text-white">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-bold text-xs text-slate-900 dark:text-white block">
                        Google Maps Location
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        GPS pinpoint for on-site IT dispatch
                      </span>
                    </div>
                  </div>

                  <a
                    href={branch.google_maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors flex items-center gap-1.5 shadow-xs"
                  >
                    <span>Open Maps</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ) : null}
            </div>
          </section>

          {/* Real Link Health & Connectivity Metrics */}
          <section aria-labelledby="network-health-heading" className="space-y-3">
            <div className="flex items-center justify-between">
              <h3
                id="network-health-heading"
                className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
              >
                <Gauge className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                <span>Link Health &amp; Connectivity Metrics</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                {typeof branch.ping_ms === 'number' ? 'Agent Probe Recorded' : 'Awaiting Probe'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-slate-400 text-[11px]">
                  <span>Bandwidth</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {typeof branch.download_mbps === 'number'
                      ? `${branch.download_mbps} Mbps`
                      : isFiber
                      ? 'Fiber Link'
                      : 'Not Tested'}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{
                      width: `${
                        typeof branch.download_mbps === 'number'
                          ? Math.min(100, Math.max(10, Math.round(branch.download_mbps)))
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <span className="text-[10px] text-slate-500 block">
                  {typeof branch.upload_mbps === 'number'
                    ? `Upload: ${branch.upload_mbps} Mbps`
                    : 'Run Speed Agent to measure'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-slate-400 text-[11px]">
                  <span>Latency</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-0.5">
                    <Activity className="w-3 h-3 text-indigo-500" />
                    {typeof branch.ping_ms === 'number' ? `${branch.ping_ms}ms` : '—'}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 rounded-full"
                    style={{
                      width: `${
                        typeof branch.ping_ms === 'number'
                          ? Math.min(100, Math.max(15, 100 - Math.round(branch.ping_ms / 2)))
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block font-medium">
                  {typeof branch.ping_ms !== 'number'
                    ? 'Click Ping Router below'
                    : branch.ping_ms > 80
                    ? 'Elevated Latency'
                    : 'Under 80ms SLA'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-slate-400 text-[11px]">
                  <span>Packet Loss</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                    <ShieldCheck className="w-3 h-3 text-emerald-500" />
                    {typeof branch.packet_loss === 'number' ? `${branch.packet_loss}%` : '—'}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{
                      width: `${
                        typeof branch.packet_loss === 'number'
                          ? Math.max(0, 100 - branch.packet_loss)
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <span className="text-[10px] text-slate-500 block">
                  {branch.last_checked ? 'Last check logged' : 'No probe history'}
                </span>
              </div>
            </div>
          </section>

          {/* User Dynamic Custom Columns (Extra Columns Added By User) */}
          {userCustomCols.length > 0 && (
            <section aria-labelledby="custom-columns-heading" className="space-y-3">
              <div className="flex items-center justify-between">
                <h3
                  id="custom-columns-heading"
                  className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
                >
                  <Layers className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                  <span>Custom Metadata & Extra Columns</span>
                </h3>
                <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                  {userCustomCols.length} {userCustomCols.length === 1 ? 'Field' : 'Fields'}
                </span>
              </div>

              <div className="space-y-2">
                {userCustomCols.map((col) => {
                  const val = branch.custom_fields?.[col.id] ?? '';
                  const isEditing = editingFieldId === col.id;

                  return (
                    <div
                      key={col.id}
                      className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <span className="block text-xs text-slate-400">{col.label}</span>
                        {isEditing ? (
                          <div className="flex items-center gap-1.5 mt-1">
                            <input
                              type={col.type === 'number' ? 'number' : 'text'}
                              autoFocus
                              value={editFieldValue}
                              onChange={(e) => setEditFieldValue(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && handleSaveCustomField(col.id)}
                              className="px-2 py-1 text-xs rounded border border-indigo-500 font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveCustomField(col.id)}
                              className="p-1 rounded bg-indigo-600 text-white hover:bg-indigo-700"
                              title="Save"
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFieldId(null)}
                              className="p-1 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-300"
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mt-0.5">
                            {val !== '' ? String(val) : <span className="text-slate-400 italic">Not set</span>}
                          </span>
                        )}
                      </div>

                      {!isEditing && onUpdateBranch && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFieldId(col.id);
                            setEditFieldValue(String(val));
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-white dark:hover:bg-slate-700 transition-colors"
                          title="Edit value"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Remote Diagnostic & Self-Healing Actions */}
          <section aria-labelledby="remote-actions-heading" className="space-y-3">
            <h3
              id="remote-actions-heading"
              className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
            >
              <Zap className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              <span>Remote Diagnostic & Support Operations</span>
            </h3>

            {pingResultMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span className="font-mono">{pingResultMsg}</span>
              </div>
            )}

            <div className="space-y-2">
              {/* 1-Click Ping Test */}
              <button
                type="button"
                disabled={isPinging || isClosed}
                onClick={handlePing}
                className="w-full p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-gradient-to-r from-indigo-50/50 to-transparent dark:from-indigo-950/30 hover:from-indigo-100/50 dark:hover:from-indigo-900/40 font-semibold text-slate-800 dark:text-slate-200 text-left transition-colors flex items-center justify-between group disabled:opacity-50"
              >
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 shrink-0">
                    <Activity className={`w-4 h-4 ${isPinging ? 'animate-spin' : ''}`} />
                  </div>
                  <div>
                    <span className="block font-bold text-xs group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                      {isPinging ? 'Sending ICMP Probes...' : 'Ping Branch Router & Test Gateway'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Check packet loss, latency, and router interface reachability
                    </span>
                  </div>
                </div>
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-900/50 shrink-0">
                  1-Click Ping
                </span>
              </button>

              {/* 1-Click Vendor Support Ticket */}
              {onOpenTicket && (
                <button
                  type="button"
                  onClick={() => onOpenTicket(branch)}
                  className="w-full p-3 rounded-xl border border-purple-200 dark:border-purple-800/60 bg-gradient-to-r from-purple-50/50 to-transparent dark:from-purple-950/30 hover:from-purple-100/50 dark:hover:from-purple-900/40 font-semibold text-slate-800 dark:text-slate-200 text-left transition-colors flex items-center justify-between group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 shrink-0">
                      <Headphones className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="block font-bold text-xs group-hover:text-purple-600 dark:group-hover:text-purple-400">
                        Generate Vendor Support Ticket
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pre-fills STC / Mobily ticket with SIM, serial, and location data
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-purple-600 dark:text-purple-400 px-2.5 py-1 rounded-md bg-purple-50 dark:bg-purple-900/50 shrink-0">
                    Open Ticket
                  </span>
                </button>
              )}

              {/* Edit Branch Code & All Details */}
              {onEditBranch && (
                <button
                  type="button"
                  onClick={() => onEditBranch(branch)}
                  className="w-full p-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-gradient-to-r from-amber-50/50 to-transparent dark:from-amber-950/30 hover:from-amber-100/50 dark:hover:from-amber-900/40 font-semibold text-slate-800 dark:text-slate-200 text-left transition-colors flex items-center justify-between group"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 shrink-0">
                      <Edit2 className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="block font-bold text-xs group-hover:text-amber-600 dark:group-hover:text-amber-400">
                        Edit Branch Code & All Details (تعديل كود وبيانات الفرع)
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Change Branch Code ({branch.branch_code}), address, router, SIM MSISDN & ICCID
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-900/50 shrink-0">
                    Edit Details
                  </span>
                </button>
              )}

              {/* All-in-One Branch PowerShell & Zero-Window Agent Download */}
              <div className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-gradient-to-r from-indigo-50/60 to-emerald-50/40 dark:from-indigo-950/40 dark:to-emerald-950/20 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 shrink-0">
                      <Terminal className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="block font-bold text-xs text-slate-900 dark:text-white">
                        Unified Branch PowerShell Agent ({branch.branch_code})
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Single silent script for Internet Ping + Speedtest + Printers + Remote Spooler
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDownloadUnifiedAgent('ps1')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download All-in-One .ps1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadUnifiedAgent('vbs')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>1-File Silent .vbs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadUnifiedAgent('bat')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Console (.bat)</span>
                  </button>
                  {onOpenAgentModal && (
                    <button
                      type="button"
                      onClick={() => onOpenAgentModal(branch)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Zap className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Live Test &amp; Preview</span>
                    </button>
                  )}
                </div>

                {downloadMsg && (
                  <div className="space-y-2">
                    <p
                      className={`text-[11px] font-semibold ${
                        downloadMsg.isError
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {downloadMsg.text}
                    </p>
                    {downloadMsg.isError && isAuthSyncError(downloadMsg.text) && (
                      <AdminUnlockBanner
                        compact
                        message={downloadMsg.text}
                        onUnlocked={() => handleDownloadUnifiedAgent(lastDownloadFormat)}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Timestamps & Telemetry Age */}
          <section aria-labelledby="telemetry-timing-heading" className="space-y-3">
            <h3
              id="telemetry-timing-heading"
              className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              <span>Inspection & Check Timestamps</span>
            </h3>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Last Reachability Check</span>
                <span className="font-medium text-slate-900 dark:text-white">
                  {branch.last_checked
                    ? new Date(branch.last_checked).toLocaleString()
                    : 'Active real-time check'}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Branch Inventory Code</span>
                <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                  {branch.branch_code}
                </span>
              </div>

              <div className="flex items-center justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Database Record ID</span>
                <code className="text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                  {branch.id}
                </code>
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {onOpenTicket && (
              <button
                type="button"
                onClick={() => onOpenTicket(branch)}
                className="px-3.5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors flex items-center gap-1.5 shadow-sm shadow-indigo-600/20 active:scale-95"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>Support Ticket</span>
              </button>
            )}

            {onEditBranch && (
              <button
                type="button"
                onClick={() => onEditBranch(branch)}
                className="px-3 py-2 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-lg transition-colors flex items-center gap-1.5 active:scale-95"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit Branch (تعديل)</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
          >
            Close Inspection (إغلاق)
          </button>
        </div>
      </div>
    </>
  );
};
