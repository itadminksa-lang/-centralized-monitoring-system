/**
 * AddBranchModal Component
 * 
 * End-to-end branch provisioning modal that seamlessly registers a new branch site
 * into both the central PostgreSQL database and the Network & SIM fleet inventory.
 * Generates dynamic, domain-aware Windows Agent onboarding scripts.
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  Building2,
  Plus,
  CheckCircle2,
  Copy,
  Check,
  FileCode,
  Download,
  AlertCircle,
  Laptop,
  Terminal,
  ArrowRight,
  Shield,
  Wifi,
  MapPin,
  Radio,
  FileSpreadsheet,
  Globe,
  Sparkles,
} from 'lucide-react';
import { SAUDI_CITIES, getCityMetadata } from '../utils/cityUtils.js';
import { createBranch, fetchCustomers } from '../services/adminApi.js';
import { fetchBranchNetworkState } from '../services/branchNetworkApi.js';
import { AdminCustomer } from '../types/admin.js';
import { BranchNetworkRecord } from '../types/branchNetwork.js';
import { loadBranchNetworkData, saveBranchNetworkData } from '../data/branchNetworkSeed.js';
import { setBranchClosedState } from '../utils/branchStatusHelper.js';
import { AdminUnlockBanner, isAuthSyncError } from './AdminUnlockBanner.js';

interface AddBranchModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerId?: string;
  customerName?: string;
  onBranchAdded: () => void;
  initialCity?: string;
}

const ROUTER_OPTIONS: { id: BranchNetworkRecord['router_model']; label: string }[] = [
  { id: 'RUTX50', label: 'RUTX50 (Teltonika 5G/4G Industrial)' },
  { id: 'ZTE', label: 'ZTE (High-speed 5G CPE)' },
  { id: 'FIBER', label: 'FIBER (Dedicated Optical ONT)' },
  { id: 'HUAWEI', label: 'HUAWEI (Business Router)' },
  { id: 'STC', label: 'STC Industrial Gateway' },
  { id: 'Other', label: 'Other / Standard' },
];

const OPERATORS: BranchNetworkRecord['operator'][] = ['Mobily', 'STC', 'Zain', 'FIBER', 'GLOBAL IT'];

export const AddBranchModal: React.FC<AddBranchModalProps> = ({
  isOpen,
  onClose,
  customerId,
  customerName,
  onBranchAdded,
  initialCity,
}) => {
  const [activeStep, setActiveStep] = useState<'form' | 'agent_setup'>('form');

  // Customer resolution
  const [availableCustomers, setAvailableCustomers] = useState<AdminCustomer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(customerId || '');
  const [selectedCustomerCode, setSelectedCustomerCode] = useState<string>('343');

  // Form Fields
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [city, setCity] = useState(initialCity || '');
  const [routerModel, setRouterModel] = useState<BranchNetworkRecord['router_model']>('RUTX50');
  const [operator, setOperator] = useState<BranchNetworkRecord['operator']>('Mobily');
  const [simNumber, setSimNumber] = useState('');
  const [address, setAddress] = useState('');

  // Status & copy feedbacks
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successBranch, setSuccessBranch] = useState<{ code: string; name: string } | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [copiedPowershell, setCopiedPowershell] = useState(false);

  // Fetch available customers if not provided or to ensure valid ID
  useEffect(() => {
    if (isOpen) {
      fetchCustomers()
        .then((list) => {
          setAvailableCustomers(list);
          if (list.length > 0) {
            // Find matched or fallback to first active customer
            const matched = customerId ? list.find((c) => c.id === customerId) : list[0];
            const target = matched || list[0];
            setSelectedCustomerId(target.id);
            setSelectedCustomerCode(target.code);
          }
        })
        .catch(() => {
          // If customer fetch fails, preserve default customer
          if (customerId) setSelectedCustomerId(customerId);
        });
    }
  }, [isOpen, customerId]);

  // Sync city on open
  useEffect(() => {
    if (isOpen) {
      setActiveStep('form');
      setErrorMessage(null);
      setSuccessBranch(null);
      if (initialCity && initialCity !== 'all') {
        const meta = getCityMetadata(initialCity);
        setCity(meta.nameEn);
        if (!branchCode) {
          setBranchCode('PHA-');
        }
      } else {
        setCity('Riyadh');
        if (!branchCode) {
          setBranchCode('PHA-');
        }
      }
    }
  }, [isOpen, initialCity]);

  if (!isOpen) return null;

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://monitoring.local';
  const currentCode = (successBranch?.code || branchCode || 'PHA-107').trim().toUpperCase();
  const currentCustomerCode = selectedCustomerCode || '343';

  // 1-Click PowerShell command
  const powershellCommand = `$Env:API_BASE_URL = "${currentOrigin}"
$Env:CUSTOMER_CODE = "${currentCustomerCode}"
$Env:BRANCH_CODE = "${currentCode}"
$Env:BRANCH_CITY = "${city || 'Riyadh'}"
# Start Centralized Printer Monitoring Agent Daemon
python -m src.main`;

  // Bulletproof Batch file content that NEVER closes on error
  const batchScriptContent = `@echo off
setlocal enabledelayedexpansion
title Centralized Printer Monitoring Agent - ${currentCode}
color 0B

echo ==================================================================
echo   CENTRALIZED PRINTER MONITORING AGENT
echo   Branch: ${currentCode} ^| Tenant: ${currentCustomerCode}
echo ==================================================================
cd /d "%~dp0"

:: 1. Check Python installation
set PYTHON_CMD=
python --version >nul 2>&1
if %errorlevel% equ 0 (
    set PYTHON_CMD=python
) else (
    py --version >nul 2>&1
    if %errorlevel% equ 0 set PYTHON_CMD=py
)

if "%PYTHON_CMD%"=="" (
    color 0C
    echo [ERROR] Python is not installed or not in system PATH!
    echo Please install Python 3.10+ from python.org and check "Add python.exe to PATH".
    echo.
    pause
    exit /b 1
)

echo [OK] Using: %PYTHON_CMD%

:: 2. Auto-generate .env if missing
if not exist ".env" (
    echo [INFO] Generating .env configuration...
    (
        echo CUSTOMER_CODE=${currentCustomerCode}
        echo BRANCH_CODE=${currentCode}
        echo API_BASE_URL=${currentOrigin}
        echo # Set only if AGENT_AUTH_TOKEN is enabled on the Control Plane server
        echo AGENT_AUTH_TOKEN=
        echo AGENT_POLL_INTERVAL_SECONDS=15
    ) > .env
)

:: 3. Auto-install lightweight libraries if needed
%PYTHON_CMD% -c "import dotenv, requests" >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Installing required libraries (requests, python-dotenv)...
    %PYTHON_CMD% -m pip install requests python-dotenv
    if %errorlevel% neq 0 (
        color 0C
        echo [ERROR] Failed to install Python dependencies.
        pause
        exit /b 1
    )
)

:: 4. Start agent monitoring daemon
echo.
echo [INFO] Starting Live Hardware Monitoring Loop...
echo [INFO] Auto-detecting connected BIXOLON, Zebra, and HP printers...
echo [INFO] Press Ctrl+C anytime to stop.
echo.

%PYTHON_CMD% -m src.main

if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [ALERT] Agent process terminated with code %errorlevel%.
)
echo.
pause`;

  // .env file content
  const envContent = `CUSTOMER_CODE=${currentCustomerCode}
BRANCH_CODE=${currentCode}
API_BASE_URL=${currentOrigin}
# Set only if AGENT_AUTH_TOKEN is enabled on the Control Plane server
AGENT_AUTH_TOKEN=
AGENT_POLL_INTERVAL_SECONDS=15`;

  const copyToClipboard = (text: string, type: 'script' | 'env' | 'powershell') => {
    navigator.clipboard.writeText(text);
    if (type === 'script') {
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } else if (type === 'env') {
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 2500);
    } else {
      setCopiedPowershell(true);
      setTimeout(() => setCopiedPowershell(false), 2500);
    }
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const submitBranchCreation = async () => {
    if (!branchCode.trim() || !branchName.trim() || !city.trim()) {
      setErrorMessage('Please fill in Branch Code, Branch Name, and City.');
      return;
    }

    if (!selectedCustomerId) {
      setErrorMessage('Please select a Customer / Tenant account.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    const cleanCode = branchCode.trim().toUpperCase();
    const cleanName = branchName.trim();
    const cleanCity = city.trim();

    try {
      // 1. Unified single-source-of-truth branch creation (Monitoring + Network/SIM + IT Assets)
      await createBranch(selectedCustomerId, {
        branch_code: cleanCode,
        name: cleanName,
        city: cleanCity,
        country: 'SA',
        is_active: true,
        router_model: routerModel,
        operator,
        sim_number: simNumber.trim(),
        address: address.trim() || `${cleanName} - ${cleanCity}`,
        district: cleanCity,
      });

      // 2. Refresh local Network cache from unified server state (fall back cleanly if offline)
      try {
        const netSnapshot = await fetchBranchNetworkState();
        saveBranchNetworkData(netSnapshot.branches);
      } catch {
        const existingFleet = loadBranchNetworkData();
        const vendor: BranchNetworkRecord['vendor'] =
          operator === 'Mobily'
            ? 'Mobily'
            : operator === 'Zain'
            ? 'Zain'
            : operator === 'GLOBAL IT'
            ? 'Global IT'
            : 'STC';

        const newRecord: BranchNetworkRecord = {
          id: `net_${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
          branch_code: cleanCode,
          name: cleanName,
          city: cleanCity,
          district: cleanCity,
          address: address.trim() || `${cleanName} - ${cleanCity}`,
          google_maps_url: '',
          sim_number: simNumber.trim() || '—',
          sim_serial: '—',
          service_number: '—',
          router_model: routerModel,
          operator: operator,
          vendor: vendor,
          status: 'active',
          custom_fields: { linked_branch_code: cleanCode },
        };

        const filtered = existingFleet.filter((b) => b.branch_code !== cleanCode);
        filtered.unshift(newRecord);
        saveBranchNetworkData(filtered);
      }

      // 3. Mark branch as active in helper
      setBranchClosedState(cleanCode, false);

      setSuccessBranch({
        code: cleanCode,
        name: cleanName,
      });

      setActiveStep('agent_setup');
      onBranchAdded();
    } catch (err: any) {
      setErrorMessage(
        err?.message || 'Failed to create branch in database. Verify network connection and permissions.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitBranchCreation();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden animate-in fade-in duration-150">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {activeStep === 'form' ? 'Add New Physical Branch' : 'Branch Ready — Agent Installation'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeStep === 'form'
                  ? 'Register a new branch location, assign hardware router/SIM, and generate agent configs.'
                  : 'Run the agent script on the branch computer to start ingesting local USB/network printers.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveStep('form')}
            className={`flex-1 py-3 text-xs font-semibold text-center border-b-2 transition-all flex items-center justify-center gap-2 ${
              activeStep === 'form'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-800/60'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
            }`}
          >
            <span>1. Branch & Hardware Profile</span>
            {successBranch && <Check className="w-3.5 h-3.5 text-emerald-500" />}
          </button>
          <button
            type="button"
            disabled={!successBranch}
            onClick={() => setActiveStep('agent_setup')}
            className={`flex-1 py-3 text-xs font-semibold text-center border-b-2 transition-all flex items-center justify-center gap-2 ${
              activeStep === 'agent_setup'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-800/60'
                : !successBranch
                ? 'border-transparent text-slate-300 dark:text-slate-700 cursor-not-allowed'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
            }`}
          >
            <span>2. 1-Click Windows Agent Setup</span>
            {successBranch && <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />}
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 max-h-[75vh] overflow-y-auto">
          {activeStep === 'form' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMessage && (
                <div className="space-y-2.5">
                  <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <div>
                      <span className="font-bold">Error:</span> {errorMessage}
                    </div>
                  </div>
                  {isAuthSyncError(errorMessage) && (
                    <AdminUnlockBanner
                      compact
                      message={errorMessage}
                      onUnlocked={() => submitBranchCreation()}
                    />
                  )}
                </div>
              )}

              {/* Tenant / Customer Selection */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tenant / Corporate Account <span className="text-rose-500">*</span>
                </label>
                {availableCustomers.length > 1 ? (
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedCustomerId(id);
                      const c = availableCustomers.find((item) => item.id === id);
                      if (c) setSelectedCustomerCode(c.code);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {availableCustomers.map((cust) => (
                      <option key={cust.id} value={cust.id}>
                        {cust.name} ({cust.code}) — {cust.status}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between">
                    <span className="font-semibold">
                      {customerName || availableCustomers[0]?.name || 'Primary Tenant'}
                    </span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-indigo-600 font-bold">
                      Code: {selectedCustomerCode}
                    </span>
                  </div>
                )}
              </div>

              {/* Branch Code & Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Branch Code <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. PHA-107, PHA-250"
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white uppercase font-mono font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">Unique pharmacy identifier used across all modules</p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Branch Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Al Mujtama Leading Pharmacy 107"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">Recognizable operational name on map & table</p>
                </div>
              </div>

              {/* City Selection with Saudi Chips */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  City / Location <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Riyadh, Jeddah, Makkah, Madinah..."
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />

                {/* 1-Click Saudi City Quick-Picks */}
                <div className="mt-2 space-y-1">
                  <span className="text-[10px] text-slate-400 block font-medium">Quick Pick Saudi City (اختيار سريع):</span>
                  <div className="flex flex-wrap gap-1">
                    {SAUDI_CITIES.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCity(c.nameEn);
                          if (!branchCode || branchCode.includes('-')) {
                            setBranchCode(`${c.codePrefix}-`);
                          }
                        }}
                        className={`text-[10px] px-2 py-0.5 rounded-lg border transition-all ${
                          city.toLowerCase() === c.nameEn.toLowerCase()
                            ? 'bg-indigo-600 text-white border-indigo-600 font-bold shadow-2xs'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {c.emoji} {c.nameEn}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Hardware & Network Details (Router & SIM) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Branch Router Model (راوتر الفرع)
                  </label>
                  <select
                    value={routerModel}
                    onChange={(e) => setRouterModel(e.target.value as BranchNetworkRecord['router_model'])}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
                  >
                    {ROUTER_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Network Provider / Operator (المشغل)
                  </label>
                  <select
                    value={operator}
                    onChange={(e) => setOperator(e.target.value as BranchNetworkRecord['operator'])}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
                  >
                    {OPERATORS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* SIM Number & Address (Optional) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    SIM Number / Service No (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 0599132523"
                    value={simNumber}
                    onChange={(e) => setSimNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Physical Address / District (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. King Fahd Road, Olaya Dist"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Helpful Info Callout */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2.5">
                <Laptop className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900 dark:text-slate-200">
                    Automated Hardware Discovery:
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Once created, you get a pre-configured 1-click Windows Agent script. When run on the branch PC, it will auto-scan all USB, Network, Bixolon, Zebra, and HP printers and sync them to this console.
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? 'Provisioning Branch...' : 'Create Branch & Get Installer'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Success Banner */}
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">
                    Branch {currentCode} Successfully Registered!
                  </p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-1">
                    Branch has been added to the database and fleet network. Follow the steps below to start live hardware monitoring.
                  </p>
                </div>
              </div>

              {/* Option 1: 1-Click PowerShell Command (Recommended) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 text-indigo-600" />
                    <span>Option A: Run 1-Liner PowerShell (Fastest)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(powershellCommand, 'powershell')}
                    className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-all shadow-2xs"
                  >
                    {copiedPowershell ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPowershell ? 'Copied!' : 'Copy PowerShell'}</span>
                  </button>
                </div>
                <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto border border-slate-800 leading-relaxed">
                  {powershellCommand}
                </pre>
              </div>

              {/* Option 2: Download Batch & Config */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-indigo-600" />
                  <span>Option B: Download Ready-to-Run Files</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => downloadFile(batchScriptContent, `run_agent_${currentCode}.bat`, 'text/plain')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-slate-800 dark:text-slate-200 flex items-center gap-1.5 shadow-2xs"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Download run_agent_{currentCode}.bat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadFile(envContent, '.env', 'text/plain')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-slate-800 dark:text-slate-200 flex items-center gap-1.5 shadow-2xs"
                  >
                    <FileCode className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Download .env Config</span>
                  </button>
                </div>
              </div>

              {/* Done button */}
              <div className="flex items-center justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors"
                >
                  Done & View Dashboard
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
