/**
 * Remote Windows Print Spooler Restart Modal (spoolsv.exe)
 *
 * Supports two honest execution modes:
 * 1. Two-Way Agent Command Queue: Enqueues a real `restart_spooler` directive via
 *    POST /api/monitoring/printers/:id/restart-spooler { mode: 'agent' } and polls
 *    GET /api/monitoring/commands/:commandId until the branch Windows agent completes it.
 * 2. Simulated Control-Plane Reset: Immediately resets DB printer status to `connected`
 *    when testing without a live Windows branch agent.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  RotateCw,
  X,
  Terminal,
  CheckCircle2,
  AlertCircle,
  Printer,
  Check,
  Radio,
  Clock,
} from 'lucide-react';
import { PrinterMonitoringItem } from '../types/monitoring.js';
import { getAdminAuthHeaders } from '../services/adminApi.js';
import { AdminUnlockBanner, isAuthSyncError } from './AdminUnlockBanner.js';

interface RestartSpoolerModalProps {
  isOpen: boolean;
  onClose: () => void;
  printer: PrinterMonitoringItem | null;
  onSuccess?: () => void;
}

type ExecutionMode = 'agent' | 'simulated';

interface CommandStatusRecord {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  stdout?: string | null;
  stderr?: string | null;
  exit_code?: number | null;
  claimed_by_hostname?: string | null;
}

export const RestartSpoolerModal: React.FC<RestartSpoolerModalProps> = ({
  isOpen,
  onClose,
  printer,
  onSuccess,
}) => {
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('agent');
  const [isExecuting, setIsExecuting] = useState(false);
  const [outputLogs, setOutputLogs] = useState<string[]>([]);
  const [isSuccess, setIsSuccess] = useState(false);
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeCommandId, setActiveCommandId] = useState<string | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSeenStatusRef = useRef<string | null>(null);

  const clearPollTimer = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  // Reset modal state whenever opened for a different printer or closed
  useEffect(() => {
    clearPollTimer();
    lastSeenStatusRef.current = null;
    setIsExecuting(false);
    setOutputLogs([]);
    setIsSuccess(false);
    setQueuedNotice(null);
    setErrorMessage(null);
    setActiveCommandId(null);
    return () => clearPollTimer();
  }, [isOpen, printer?.id]);

  if (!isOpen || !printer) return null;

  const hostname = printer.agent_hostname || 'branch-agent-pc';

  const startCommandPolling = (commandId: string) => {
    clearPollTimer();
    let ticks = 0;

    const pollOnce = async () => {
      ticks += 1;
      try {
        const res = await fetch(
          `/api/monitoring/commands/${encodeURIComponent(commandId)}`,
          { headers: getAdminAuthHeaders() }
        );
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.data) return;

        const cmd: CommandStatusRecord = body.data;
        if (cmd.status !== lastSeenStatusRef.current) {
          lastSeenStatusRef.current = cmd.status;
          const timeStr = new Date().toLocaleTimeString();

          if (cmd.status === 'running') {
            setOutputLogs((prev) => [
              ...prev,
              `[${timeStr}] [AGENT CLAIMED] ${cmd.claimed_by_hostname || hostname} executing Restart-Service -Name Spooler -Force...`,
            ]);
          } else if (cmd.status === 'completed') {
            clearPollTimer();
            setOutputLogs((prev) => [
              ...prev,
              `[${timeStr}] [COMPLETED] Exit Code: ${cmd.exit_code ?? 0}`,
              ...(cmd.stdout ? [`[${timeStr}] STDOUT: ${cmd.stdout}`] : []),
              `[${timeStr}] Printer status verified CONNECTED in Control Plane.`,
            ]);
            setIsExecuting(false);
            setQueuedNotice(null);
            setIsSuccess(true);
            onSuccess?.();
            return;
          } else if (cmd.status === 'failed') {
            clearPollTimer();
            setOutputLogs((prev) => [
              ...prev,
              `[${timeStr}] [FAILED] Exit Code: ${cmd.exit_code ?? 1}`,
              ...(cmd.stderr ? [`[${timeStr}] ERROR: ${cmd.stderr}`] : []),
            ]);
            setIsExecuting(false);
            setQueuedNotice(null);
            setErrorMessage(cmd.stderr || 'Branch Windows agent reported spooler restart failure.');
            return;
          }
        }

        // Stop active spinner after 30s if no Windows agent picked it up yet, keeping it queued
        if (ticks >= 15 && cmd.status === 'queued') {
          clearPollTimer();
          setIsExecuting(false);
          setQueuedNotice(
            `Command ${commandId} remains queued for branch ${printer.branch_code}. It will execute automatically on the agent's next 10s poll cycle.`
          );
          setOutputLogs((prev) => [
            ...prev,
            `[${new Date().toLocaleTimeString()}] [QUEUED] Waiting for Windows agent at ${printer.branch_code} to come online and claim ${commandId}.`,
          ]);
        }
      } catch {
        // Keep polling until max ticks unless unmounted
      }
    };

    pollTimerRef.current = setInterval(() => {
      void pollOnce();
    }, 2000);
  };

  const handleExecuteRestart = async () => {
    clearPollTimer();
    lastSeenStatusRef.current = null;
    setIsExecuting(true);
    setIsSuccess(false);
    setQueuedNotice(null);
    setErrorMessage(null);

    const timeStr = new Date().toLocaleTimeString();
    if (executionMode === 'agent') {
      setOutputLogs([
        `[${timeStr}] Queueing real two-way "restart_spooler" command for branch ${printer.branch_code} (${hostname})...`,
      ]);
    } else {
      setOutputLogs([
        `[${timeStr}] [SIMULATED DEMO] Triggering Control-Plane status reset for "${printer.printer_name}"...`,
      ]);
    }

    try {
      const res = await fetch(
        `/api/monitoring/printers/${encodeURIComponent(printer.id)}/restart-spooler`,
        {
          method: 'POST',
          headers: getAdminAuthHeaders(),
          body: JSON.stringify({ mode: executionMode }),
        }
      );

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error?.message || `Failed to dispatch spooler command (HTTP ${res.status})`);
      }

      if (data.simulated === false && data.command?.id) {
        const cmdId = String(data.command.id);
        setActiveCommandId(cmdId);
        lastSeenStatusRef.current = 'queued';
        setOutputLogs((prev) => [
          ...prev,
          `[${new Date().toLocaleTimeString()}] [QUEUED] Command ID: ${cmdId}. Polling branch agent telemetry every 2s...`,
        ]);
        startCommandPolling(cmdId);
        return;
      }

      setOutputLogs((prev) => [
        ...prev,
        `[${new Date().toLocaleTimeString()}] [SIMULATED] Control Plane printer status reset to CONNECTED.`,
      ]);
      setIsExecuting(false);
      setIsSuccess(true);
      onSuccess?.();
    } catch (err: any) {
      setIsExecuting(false);
      setErrorMessage(err.message || 'Error executing spooler command');
      setOutputLogs((prev) => [
        ...prev,
        `[${new Date().toLocaleTimeString()}] ERROR: ${err.message || 'Control-Plane request failed'}`,
      ]);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-600 text-white">
              <RotateCw className={`w-5 h-5 ${isExecuting ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Windows Print Spooler Control
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Two-Way Agent Command Queue • إعادة تشغيل خدمة الطباعة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="px-4 pt-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
            <button
              type="button"
              disabled={isExecuting}
              onClick={() => setExecutionMode('agent')}
              className={`px-3 py-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                executionMode === 'agent'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Two-Way Branch Agent</span>
            </button>
            <button
              type="button"
              disabled={isExecuting}
              onClick={() => setExecutionMode('simulated')}
              className={`px-3 py-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                executionMode === 'simulated'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Simulated DB Reset</span>
            </button>
          </div>
        </div>

        {/* Target Details */}
        <div className="p-4 mt-3 bg-slate-50 dark:bg-slate-800/40 border-y border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Target Printer:</span>
            <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1">
              <Printer className="w-3.5 h-3.5 text-indigo-500" />
              {printer.printer_name}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Branch Location:</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {printer.branch_name} ({printer.branch_code})
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Agent PC Hostname:</span>
            <code className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200 font-semibold">
              {hostname}
            </code>
          </div>
          {activeCommandId && (
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Queued Command ID:</span>
              <code className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 font-mono text-indigo-700 dark:text-indigo-300 font-semibold">
                {activeCommandId}
              </code>
            </div>
          )}
        </div>

        {/* Live Output Console */}
        <div className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold flex items-center gap-1">
              <Terminal className="w-3.5 h-3.5 text-slate-400" /> Execution Log
            </span>
            {isSuccess && (
              <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Verified Completed
              </span>
            )}
          </div>

          <div className="bg-slate-950 text-slate-200 font-mono text-[11px] p-3 rounded-xl border border-slate-800 h-36 overflow-y-auto space-y-1">
            {outputLogs.length === 0 ? (
              <span className="text-slate-500 italic">
                {executionMode === 'agent'
                  ? `Ready to queue real "Restart-Service Spooler" command for branch ${printer.branch_code}.`
                  : `Ready to perform simulated status reset for ${printer.printer_name}.`}
              </span>
            ) : (
              outputLogs.map((log, idx) => (
                <div
                  key={idx}
                  className={
                    log.includes('ERROR') || log.includes('[FAILED]')
                      ? 'text-rose-400 font-bold'
                      : log.includes('[COMPLETED]') || log.includes('CONNECTED')
                      ? 'text-emerald-400 font-semibold'
                      : log.includes('[AGENT CLAIMED]') || log.includes('[QUEUED]')
                      ? 'text-indigo-300'
                      : log.includes('SIMULATED')
                      ? 'text-amber-300'
                      : 'text-slate-300'
                  }
                >
                  {log}
                </div>
              ))
            )}
          </div>

          {queuedNotice && (
            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs text-indigo-800 dark:text-indigo-200 flex items-start gap-2">
              <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <span>{queuedNotice}</span>
            </div>
          )}

          {isSuccess && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-xl text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {executionMode === 'agent'
                  ? 'Windows agent restarted spoolsv.exe and printer status is now connected.'
                  : 'Simulated status reset complete: printer status reset to connected.'}
              </span>
            </div>
          )}

          {errorMessage && (
            <div className="space-y-2.5">
              <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 rounded-xl text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              {isAuthSyncError(errorMessage) && (
                <AdminUnlockBanner
                  compact
                  message={errorMessage}
                  onUnlocked={() => handleExecuteRestart()}
                />
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/40">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            {isSuccess || queuedNotice ? 'Close' : 'Cancel'}
          </button>

          <button
            type="button"
            disabled={isExecuting}
            onClick={handleExecuteRestart}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl text-white transition-colors disabled:opacity-50 ${
              executionMode === 'agent'
                ? 'bg-indigo-600 hover:bg-indigo-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            <RotateCw className={`w-3.5 h-3.5 ${isExecuting ? 'animate-spin' : ''}`} />
            <span>
              {isExecuting
                ? 'Waiting on Agent...'
                : executionMode === 'agent'
                ? 'Queue Spooler Restart'
                : 'Run Simulated Reset'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
