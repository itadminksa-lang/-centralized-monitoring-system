/**
 * Administration Console — Customer & Branch Management Module
 * 
 * Provides enterprise-grade administration for multi-tenant customer accounts,
 * physical branch sites, agent onboarding scripts, and database RLS security audits.
 * Communicates strictly via server-side /api/admin endpoints.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Users,
  Building2,
  Plus,
  Search,
  Edit2,
  Power,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  Key,
  Shield,
  MapPin,
  Globe,
  Sliders,
  Check,
  ChevronRight,
  ShieldAlert,
  Terminal,
  Copy,
  FileSpreadsheet,
  Download,
  Filter,
  Radio,
  Laptop,
  ShieldCheck,
  Database,
  Layers,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import {
  AdminCustomer,
  AdminBranch,
  CreateCustomerPayload,
  UpdateCustomerPayload,
  CreateBranchPayload,
  UpdateBranchPayload,
} from '../../types/admin.js';
import { getCityMetadata, SAUDI_CITIES, normalizeCityName } from '../../utils/cityUtils.js';
import { isBranchClosed, setBranchClosedState } from '../../utils/branchStatusHelper.js';
import {
  fetchCustomers,
  createCustomer,
  updateCustomer,
  fetchBranchesForCustomer,
  createBranch,
  updateBranch,
  syncAllBranches,
  checkAdminAuthStatus,
  getSessionAdminToken,
  setSessionAdminToken,
  fetchAuditLogs,
  OperatorAuditLogEntry,
  getOperatorIdentity,
  setOperatorIdentity,
} from '../../services/adminApi.js';

function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface AdminConsoleProps {
  onBranchesChanged?: () => void;
}

export function AdminConsole({ onBranchesChanged }: AdminConsoleProps = {}) {
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<AdminCustomer | null>(null);
  const [branches, setBranches] = useState<AdminBranch[]>([]);

  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [branchSearchQuery, setBranchSearchQuery] = useState<string>('');
  const [branchCityFilter, setBranchCityFilter] = useState<string>('all');
  const [branchStatusFilter, setBranchStatusFilter] = useState<'all' | 'active' | 'closed'>('all');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isBranchesLoading, setIsBranchesLoading] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Active Admin Sub-Tab
  const [adminTab, setAdminTab] = useState<'tenants' | 'audit'>('tenants');

  // Operator Identity & Live Audit Log state
  const [operatorNameInput, setOperatorNameInput] = useState<string>(() => getOperatorIdentity().name);
  const [auditLogs, setAuditLogs] = useState<OperatorAuditLogEntry[]>([]);
  const [isAuditLoading, setIsAuditLoading] = useState<boolean>(false);
  const [auditFilter, setAuditFilter] = useState<string>('all');

  // Auth requirement state
  const [requiresAuth, setRequiresAuth] = useState<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [authTokenInput, setAuthTokenInput] = useState<string>(getSessionAdminToken() || '');
  const [isAuthed, setIsAuthed] = useState<boolean>(Boolean(getSessionAdminToken()));

  // Customer Modals
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState<boolean>(false);
  const [editingCustomer, setEditingCustomer] = useState<AdminCustomer | null>(null);
  const [customerForm, setCustomerForm] = useState<CreateCustomerPayload>({
    name: '',
    code: '',
    status: 'active',
  });
  const [customerSubmitting, setCustomerSubmitting] = useState<boolean>(false);

  // Branch Modals
  const [isAddBranchOpen, setIsAddBranchOpen] = useState<boolean>(false);
  const [editingBranch, setEditingBranch] = useState<AdminBranch | null>(null);
  const [branchForm, setBranchForm] = useState<CreateBranchPayload>({
    branch_code: '',
    name: '',
    city: 'Riyadh',
    country: 'SA',
    is_active: true,
  });
  const [branchSubmitting, setBranchSubmitting] = useState<boolean>(false);
  const [isSyncingAll, setIsSyncingAll] = useState<boolean>(false);

  // Agent Onboarding Script Modal
  const [agentScriptBranch, setAgentScriptBranch] = useState<AdminBranch | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Auto-dismiss banners
  useEffect(() => {
    if (actionSuccess) {
      const timer = setTimeout(() => setActionSuccess(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [actionSuccess]);

  // Check auth requirement
  useEffect(() => {
    checkAdminAuthStatus()
      .then((st) => {
        setRequiresAuth(st.requires_auth);
      })
      .catch(() => {});
  }, []);

  // Load customers
  const loadCustomers = useCallback(async () => {
    setIsLoading(true);
    setActionError(null);
    try {
      const list = await fetchCustomers(searchQuery);
      setCustomers(list);

      // If a customer is currently selected, keep its reference updated
      if (selectedCustomer) {
        const updated = list.find((c) => c.id === selectedCustomer.id);
        if (updated) {
          setSelectedCustomer(updated);
        }
      }
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err.message || 'Failed to load customers');
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, selectedCustomer]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const loadAuditLogs = useCallback(async () => {
    setIsAuditLoading(true);
    try {
      const entries = await fetchAuditLogs(60, auditFilter);
      setAuditLogs(entries);
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err?.message || 'Failed to load audit log');
    } finally {
      setIsAuditLoading(false);
    }
  }, [auditFilter]);

  useEffect(() => {
    if (adminTab === 'audit') {
      loadAuditLogs();
    }
  }, [adminTab, loadAuditLogs]);

  // Load branches when a customer is selected
  const loadBranches = useCallback(async (customerId: string) => {
    setIsBranchesLoading(true);
    setActionError(null);
    try {
      const list = await fetchBranchesForCustomer(customerId);
      setBranches(list);
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err.message || 'Failed to load branches');
    } finally {
      setIsBranchesLoading(false);
    }
  }, []);

  const handleSelectCustomer = (customer: AdminCustomer) => {
    setSelectedCustomer(customer);
    setBranchSearchQuery('');
    setBranchCityFilter('all');
    setBranchStatusFilter('all');
    loadBranches(customer.id);
  };

  const handleBackToCustomers = () => {
    setSelectedCustomer(null);
    setBranches([]);
    setBranchSearchQuery('');
  };

  // Customer Actions
  const handleOpenAddCustomer = () => {
    setCustomerForm({ name: '', code: '', status: 'active' });
    setActionError(null);
    setIsAddCustomerOpen(true);
  };

  const handleOpenEditCustomer = (customer: AdminCustomer) => {
    setEditingCustomer(customer);
    setCustomerForm({
      name: customer.name,
      code: customer.code,
      status: customer.status,
    });
    setActionError(null);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setCustomerSubmitting(true);

    try {
      if (editingCustomer) {
        await updateCustomer(editingCustomer.id, customerForm);
        setActionSuccess(`Customer '${customerForm.name}' updated successfully.`);
        setEditingCustomer(null);
      } else {
        await createCustomer(customerForm);
        setActionSuccess(`Customer '${customerForm.name}' created successfully.`);
        setIsAddCustomerOpen(false);
      }
      await loadCustomers();
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err.message || 'Failed to save customer');
    } finally {
      setCustomerSubmitting(false);
    }
  };

  const handleToggleCustomerStatus = async (customer: AdminCustomer) => {
    const nextStatus = customer.status === 'active' ? 'inactive' : 'active';
    setActionError(null);
    try {
      await updateCustomer(customer.id, { status: nextStatus });
      setActionSuccess(`Customer '${customer.name}' set to ${nextStatus}.`);
      await loadCustomers();
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err.message || 'Failed to update customer status');
    }
  };

  // Branch Actions
  const handleOpenAddBranch = () => {
    if (!selectedCustomer) return;
    setBranchForm({
      branch_code: '',
      name: '',
      city: 'Riyadh',
      country: 'SA',
      is_active: true,
    });
    setActionError(null);
    setIsAddBranchOpen(true);
  };

  const handleOpenEditBranch = (branch: AdminBranch) => {
    setEditingBranch(branch);
    setBranchForm({
      branch_code: branch.branch_code,
      name: branch.name,
      city: branch.city || 'Riyadh',
      country: branch.country || 'SA',
      is_active: branch.is_active,
    });
    setActionError(null);
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    setActionError(null);
    setBranchSubmitting(true);

    try {
      if (editingBranch) {
        await updateBranch(editingBranch.id, branchForm);
        setActionSuccess(`Branch '${branchForm.name}' updated & synced across modules.`);
        setEditingBranch(null);
      } else {
        await createBranch(selectedCustomer.id, branchForm);
        setActionSuccess(`Branch '${branchForm.name}' added & synced to Network & Assets.`);
        setIsAddBranchOpen(false);
      }
      await loadBranches(selectedCustomer.id);
      onBranchesChanged?.();
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err.message || 'Failed to save branch');
    } finally {
      setBranchSubmitting(false);
    }
  };

  const handleSyncAllModules = async () => {
    setActionError(null);
    setIsSyncingAll(true);
    try {
      const summary = await syncAllBranches();
      setActionSuccess(
        `Unified Sync complete: ${summary.totalBranches} master branches verified (+${summary.networkCreated} Network, +${summary.assetsCreated} IT Assets).`
      );
      onBranchesChanged?.();
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err.message || 'Failed to sync branches');
    } finally {
      setIsSyncingAll(false);
    }
  };

  const handleToggleBranchActive = async (branch: AdminBranch) => {
    if (!selectedCustomer) return;
    setActionError(null);
    const nextActive = !branch.is_active;
    try {
      await updateBranch(branch.id, { is_active: nextActive });
      setBranchClosedState(branch.branch_code, !nextActive);
      setActionSuccess(`Branch '${branch.name}' is now ${nextActive ? 'Active (نشط)' : 'Closed / Inactive (مغلق)'} across all modules.`);
      await loadBranches(selectedCustomer.id);
      onBranchesChanged?.();
    } catch (err: any) {
      if (err?.status === 401 || err?.status === 403) {
        setIsAuthModalOpen(true);
      }
      setActionError(err.message || 'Failed to update branch status');
    }
  };

  // Auth Save
  const handleSaveAuthToken = (e: React.FormEvent) => {
    e.preventDefault();
    setSessionAdminToken(authTokenInput);
    setIsAuthed(Boolean(authTokenInput.trim()));
    setIsAuthModalOpen(false);
    setActionSuccess('Admin session credentials saved.');
    loadCustomers();
    if (selectedCustomer) {
      loadBranches(selectedCustomer.id);
    }
  };

  // Copy helper
  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  // Filtered branches computed in natural numeric order
  const filteredBranches = useMemo(() => {
    return branches
      .filter((b) => {
        // Search
        if (branchSearchQuery) {
          const q = branchSearchQuery.toLowerCase();
          const matches =
            b.name.toLowerCase().includes(q) ||
            b.branch_code.toLowerCase().includes(q) ||
            (b.city && b.city.toLowerCase().includes(q));
          if (!matches) return false;
        }

        // City filter
        if (branchCityFilter !== 'all') {
          if (!b.city || normalizeCityName(b.city).toLowerCase() !== branchCityFilter.toLowerCase()) {
            return false;
          }
        }

        // Status filter
        const closed = isBranchClosed(b.branch_code, b.is_active);
        if (branchStatusFilter === 'active' && closed) return false;
        if (branchStatusFilter === 'closed' && !closed) return false;

        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [branches, branchSearchQuery, branchCityFilter, branchStatusFilter]);

  // Branch statistics
  const branchStats = useMemo(() => {
    let active = 0;
    let closed = 0;
    const citiesSet = new Set<string>();

    branches.forEach((b) => {
      if (isBranchClosed(b.branch_code, b.is_active)) {
        closed++;
      } else {
        active++;
      }
      if (b.city) citiesSet.add(normalizeCityName(b.city));
    });

    return { total: branches.length, active, closed, citiesCount: citiesSet.size };
  }, [branches]);

  // Export Branches to Excel XML
  const handleExportBranchesExcel = () => {
    if (!selectedCustomer) return;
    const rows = filteredBranches
      .map(
        (b) => `<tr>
        <td>${escapeHtml(b.branch_code)}</td>
        <td>${escapeHtml(b.name)}</td>
        <td>${escapeHtml(b.city || '—')}</td>
        <td>${escapeHtml(b.country || 'SA')}</td>
        <td>${b.is_active ? 'ACTIVE' : 'CLOSED'}</td>
        <td>${escapeHtml(b.created_at)}</td>
      </tr>`
      )
      .join('');

    const html = `<html><head><meta charset="utf-8"></head><body>
      <h2>${escapeHtml(selectedCustomer.name)} (${escapeHtml(selectedCustomer.code)}) — Branch Inventory</h2>
      <table border="1">
        <tr><th>Branch Code</th><th>Name</th><th>City</th><th>Country</th><th>Status</th><th>Created</th></tr>
        ${rows}
      </table>
    </body></html>`;

    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${selectedCustomer.code}_Branches_${new Date().toISOString().slice(0, 10)}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      {/* 1. TOP EXECUTIVE KPI CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Tenants Count */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-xs font-semibold">Registered Tenants</span>
            <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white">
            {customers.length}
          </div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-0.5 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>{customers.filter((c) => c.status === 'active').length} Active Accounts</span>
          </div>
        </div>

        {/* Physical Branches */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-xs font-semibold">Physical Sites</span>
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white">
            {selectedCustomer ? branchStats.total : 'Multi-Site Fleet'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {selectedCustomer ? (
              <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                {branchStats.active} Active • {branchStats.closed} Closed
              </span>
            ) : (
              'Organized by Saudi Regions'
            )}
          </div>
        </div>

        {/* Security & Access Control */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-xs font-semibold">Admin Access Control</span>
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Key className="w-3.5 h-3.5 text-indigo-500" />
            <span>{isAuthed ? 'Bearer Token Active' : 'Session Open'}</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {requiresAuth ? 'Strict Token Enforced' : 'Dev / Prototype Mode'}
          </div>
        </div>

        {/* Database RLS Isolation */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
            <span className="text-xs font-semibold">PostgreSQL RLS</span>
            <Database className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            <span>Fail-Closed Enforced</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Tenant Data Strictly Isolated
          </div>
        </div>
      </div>

      {/* 2. SUBHEADER & BREADCRUMB NAVIGATION */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
              <span>Administration</span>
              <ChevronRight className="w-3.5 h-3.5" />
              <button
                type="button"
                onClick={handleBackToCustomers}
                className={`hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors ${
                  !selectedCustomer ? 'text-indigo-600 dark:text-indigo-400 font-bold' : ''
                }`}
              >
                Tenants Directory
              </button>
              {selectedCustomer && (
                <>
                  <ChevronRight className="w-3.5 h-3.5" />
                  <span className="text-slate-900 dark:text-slate-100 font-bold">
                    {selectedCustomer.name} ({selectedCustomer.code}) Branches
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              {selectedCustomer ? `Branch Management — ${selectedCustomer.name}` : 'Corporate Tenants & Multi-Site Fleet'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {selectedCustomer
                ? `Manage branch codes, GPS locations, operational status, and generate 1-click Windows Agent scripts for tenant ${selectedCustomer.code}.`
                : 'Manage corporate customer tenants, codes, and physical branch hierarchies across the Kingdom.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Sub-tab Switcher */}
            <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setAdminTab('tenants')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all ${
                  adminTab === 'tenants'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Tenants & Branches
              </button>
              <button
                type="button"
                onClick={() => setAdminTab('audit')}
                className={`px-3 py-1 rounded-lg font-semibold transition-all flex items-center gap-1 ${
                  adminTab === 'audit'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Audit Trail</span>
              </button>
            </div>

            {/* Operator Name Badge */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Operator:</span>
              <input
                type="text"
                value={operatorNameInput}
                onChange={(e) => {
                  setOperatorNameInput(e.target.value);
                  setOperatorIdentity({ name: e.target.value });
                }}
                placeholder="Operations Console"
                maxLength={60}
                className="w-28 sm:w-36 bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
                title="Operator identity attached to audit logs (X-Operator-Name)"
              />
            </div>

            {/* Admin Auth Status Button */}
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              title={requiresAuth ? 'Admin Authentication Enforced' : 'Admin Security Status'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors"
            >
              <Key className="w-3.5 h-3.5 text-indigo-500" />
              <span>{isAuthed ? 'Admin Key Set' : requiresAuth ? 'Auth Required' : 'Admin Key'}</span>
            </button>

            {/* Back Button or Refresh */}
            {adminTab === 'audit' ? (
              <button
                type="button"
                onClick={() => loadAuditLogs()}
                disabled={isAuditLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAuditLoading ? 'animate-spin text-indigo-600' : ''}`} />
                <span>Refresh Logs</span>
              </button>
            ) : selectedCustomer ? (
              <button
                type="button"
                onClick={handleBackToCustomers}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Customers</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => loadCustomers()}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-indigo-600' : ''}`} />
                <span>Refresh</span>
              </button>
            )}

            {/* Add Button */}
            {adminTab === 'tenants' && (selectedCustomer ? (
              <button
                type="button"
                onClick={handleOpenAddBranch}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Add Branch</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenAddCustomer}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Add Customer</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Notifications */}
      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" />
          <div className="text-xs text-rose-800 dark:text-rose-200 flex-1">
            <span className="font-bold">Error:</span> {actionError}
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-500 hover:text-rose-700 text-xs font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 flex items-start gap-3">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
          <div className="text-xs text-emerald-800 dark:text-emerald-200 flex-1 font-semibold">
            {actionSuccess}
          </div>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="text-emerald-500 hover:text-emerald-700 text-xs font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* VIEW 0: OPERATIONS AUDIT TRAIL                                            */}
      {/* ========================================================================= */}
      {adminTab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Operations Security & Change Audit Log ({auditLogs.length})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
              >
                <option value="all">All Modules</option>
                <option value="branch">Branches</option>
                <option value="customer">Customers</option>
                <option value="printer">Printers</option>
                <option value="warehouse">Warehouse</option>
                <option value="network">Network</option>
              </select>
            </div>
          </div>

          {isAuditLoading ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-indigo-600" />
              <span>Loading audit trail...</span>
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No administrative, printer, or warehouse audit events recorded yet in this session.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-4">Operator</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Target</th>
                    <th className="py-2.5 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {auditLogs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(entry.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-semibold text-slate-900 dark:text-white">{entry.actor}</span>
                        <span className="ml-1.5 text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {entry.actor_role}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          {entry.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {entry.target_type}:{entry.target_id}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 dark:text-slate-200">
                        {entry.summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 1: CUSTOMERS LIST                                                    */}
      {/* ========================================================================= */}
      {adminTab === 'tenants' && !selectedCustomer && (
        <div className="space-y-4">
          {/* Search & Filter Bar */}
          <div className="flex items-center gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-xs">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customers by name or code (e.g. Qasim, 343)..."
                className="w-full pl-9 pr-4 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 font-medium"
              >
                Clear
              </button>
            )}
          </div>

          {/* Customers Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Registered Tenants ({customers.length})
                </h3>
              </div>
              <span className="text-[11px] text-slate-400">Click customer row to view and manage its branch network</span>
            </div>

            {isLoading ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                <RefreshCw className="w-5 h-5 animate-spin text-indigo-600" />
                <span>Loading customers from database...</span>
              </div>
            ) : customers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {searchQuery ? `No customers match query '${searchQuery}'.` : 'No customers provisioned yet.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-4">Customer / Tenant Name</th>
                      <th className="py-2.5 px-4">Tenant Code</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Created Date</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {customers.map((cust) => {
                      const isActive = cust.status === 'active';
                      return (
                        <tr
                          key={cust.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
                          onClick={() => handleSelectCustomer(cust)}
                        >
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-indigo-500" />
                            <span>{cust.name}</span>
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold border border-slate-200 dark:border-slate-700">
                              {cust.code}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                                cust.status === 'active'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : cust.status === 'suspended'
                                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  cust.status === 'active'
                                    ? 'bg-emerald-500'
                                    : cust.status === 'suspended'
                                    ? 'bg-amber-500'
                                    : 'bg-slate-400'
                                }`}
                              />
                              <span className="capitalize">{cust.status}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-500 dark:text-slate-400 text-[11px]">
                            {new Date(cust.created_at).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })}
                          </td>
                          <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSelectCustomer(cust)}
                                title="Manage physical branch locations"
                                className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors flex items-center gap-1"
                              >
                                <Building2 className="w-3 h-3" />
                                <span>Branches</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditCustomer(cust)}
                                title="Edit Customer Details"
                                className="p-1 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleCustomerStatus(cust)}
                                title={isActive ? 'Deactivate Customer' : 'Activate Customer'}
                                className={`p-1 rounded-md transition-colors ${
                                  isActive
                                    ? 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                                    : 'text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                                }`}
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 2: BRANCHES FOR SELECTED CUSTOMER                                    */}
      {/* ========================================================================= */}
      {adminTab === 'tenants' && selectedCustomer && (
        <div className="space-y-4">
          {/* Customer Overview Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-sm">
                {selectedCustomer.code.slice(0, 3)}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {selectedCustomer.name}
                  </h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    Code: {selectedCustomer.code}
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-full capitalize ${
                      selectedCustomer.status === 'active'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {selectedCustomer.status}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-3 flex-wrap">
                  <span>
                    Tenant UUID: <span className="font-mono text-[11px]">{selectedCustomer.id}</span>
                  </span>
                  <span>•</span>
                  <span>
                    Total Branches: <span className="font-bold text-slate-900 dark:text-white">{branches.length}</span>
                  </span>
                  <span>•</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    {branchStats.active} Active Sites
                  </span>
                  {branchStats.closed > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        ⚠️ {branchStats.closed} Closed Sites
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleSyncAllModules}
                disabled={isSyncingAll}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-1.5 disabled:opacity-60"
                title="Reconcile all master branches across Network/SIM and Branch IT Assets"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`} />
                <span>{isSyncingAll ? 'Syncing...' : 'Sync Network & Assets'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportBranchesExcel}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors flex items-center gap-1.5"
                title="Download branches directory as Excel spreadsheet"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenEditCustomer(selectedCustomer)}
                className="px-3 py-1.5 text-xs font-medium rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-1.5"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit Tenant</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddBranch}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ New Branch</span>
              </button>
            </div>
          </div>

          {/* Search & City / Status Filter Strip */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            {/* Search */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={branchSearchQuery}
                onChange={(e) => setBranchSearchQuery(e.target.value)}
                placeholder="Search branches by code, name, city..."
                className="w-full pl-9 pr-4 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* City & Status Filters */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Status Filter Pills */}
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setBranchStatusFilter('all')}
                  className={`px-2 py-0.5 rounded-md font-bold transition-all ${
                    branchStatusFilter === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  All ({branches.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBranchStatusFilter('active')}
                  className={`px-2 py-0.5 rounded-md font-bold transition-all flex items-center gap-1 ${
                    branchStatusFilter === 'active'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  Active ({branchStats.active})
                </button>
                <button
                  type="button"
                  onClick={() => setBranchStatusFilter('closed')}
                  className={`px-2 py-0.5 rounded-md font-bold transition-all flex items-center gap-1 ${
                    branchStatusFilter === 'closed'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  Closed ({branchStats.closed})
                </button>
              </div>

              {/* City Filter Dropdown */}
              <select
                value={branchCityFilter}
                onChange={(e) => setBranchCityFilter(e.target.value)}
                className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
              >
                <option value="all">All Cities (الكل)</option>
                {SAUDI_CITIES.map((c) => (
                  <option key={c.id} value={c.nameEn}>
                    {c.emoji} {c.nameEn}{c.nameAr && c.nameAr !== c.nameEn ? ` (${c.nameAr})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Branches Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Branches for {selectedCustomer.name} ({filteredBranches.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => loadBranches(selectedCustomer.id)}
                disabled={isBranchesLoading}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${isBranchesLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Branches</span>
              </button>
            </div>

            {isBranchesLoading ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                <RefreshCw className="w-5 h-5 animate-spin text-indigo-600" />
                <span>Loading branches from database...</span>
              </div>
            ) : filteredBranches.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-3">
                <span>No branches match your current search or filter.</span>
                <button
                  type="button"
                  onClick={handleOpenAddBranch}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors"
                >
                  Create First Branch
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-4">Branch Code</th>
                      <th className="py-2.5 px-4">Branch Name</th>
                      <th className="py-2.5 px-4">City / Region</th>
                      <th className="py-2.5 px-4">Country</th>
                      <th className="py-2.5 px-4">Status & Fleet</th>
                      <th className="py-2.5 px-4 text-center">Windows Agent</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {filteredBranches.map((b) => {
                      const isClosed = isBranchClosed(b.branch_code, b.is_active);

                      return (
                        <tr
                          key={b.id}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                            isClosed ? 'bg-amber-50/15 dark:bg-amber-950/10' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <span className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700">
                              {b.branch_code}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                            <span className={isClosed ? 'line-through text-slate-400 decoration-amber-500' : ''}>
                              {b.name}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                              <span>{getCityMetadata(b.city).emoji}</span>
                              <span>{getCityMetadata(b.city).nameEn}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                            <span className="flex items-center gap-1 font-mono text-[11px]">
                              <Globe className="w-3 h-3 text-slate-400" />
                              <span>{b.country || 'SA'}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            {/* 1-Click Status Badge Button */}
                            <button
                              type="button"
                              onClick={() => handleToggleBranchActive(b)}
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border cursor-pointer transition-all ${
                                !isClosed
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-300'
                                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300'
                              }`}
                              title={
                                !isClosed
                                  ? 'Branch is Active. Click to Mark as Closed / إغلاق الفرع'
                                  : 'Branch is Closed. Click to Re-Open / إعادة تفعيل الفرع'
                              }
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  !isClosed ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                                }`}
                              />
                              <span>{!isClosed ? 'Active (نشط)' : 'Closed (مغلق)'}</span>
                            </button>
                          </td>
                          <td className="py-3 px-4 text-center">
                            {/* Windows Agent Onboarding Script Button */}
                            <button
                              type="button"
                              onClick={() => setAgentScriptBranch(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 transition-colors"
                              title="Get Windows Agent Installation Script for this branch"
                            >
                              <Terminal className="w-3 h-3 text-indigo-600" />
                              <span>Agent Script</span>
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* 1-Click Toggle Active/Closed */}
                              <button
                                type="button"
                                onClick={() => handleToggleBranchActive(b)}
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                                  isClosed
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-300 hover:bg-emerald-100'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 hover:bg-amber-50 hover:text-amber-600'
                                }`}
                                title={isClosed ? 'Re-open branch' : 'Close branch'}
                              >
                                {isClosed ? '✓ Open' : '✕ Close'}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenEditBranch(b)}
                                title="Edit Branch Details"
                                className="p-1 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: WINDOWS AGENT ONBOARDING SCRIPT                                    */}
      {/* ========================================================================= */}
      {agentScriptBranch && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
                  <Terminal className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Windows Agent Setup Script
                  </h3>
                  <div className="text-[11px] text-slate-400">
                    Branch: {agentScriptBranch.name} ({agentScriptBranch.branch_code}) • Tenant: {selectedCustomer.name} ({selectedCustomer.code})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAgentScriptBranch(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Run this single PowerShell command in Windows Terminal (Administrator) on the branch computer to start ingesting local USB/Network printers:
            </p>

            <div className="relative">
              <pre className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed border border-slate-800">
{`# 1-Click Automated Branch Windows Agent Registration
$Env:API_BASE_URL = "${window.location.origin}"
$Env:CUSTOMER_CODE = "${selectedCustomer.code}"
$Env:BRANCH_CODE = "${agentScriptBranch.branch_code}"
$Env:BRANCH_CITY = "${agentScriptBranch.city || 'Riyadh'}"
# Start Centralized Printer Monitoring Agent Daemon
python -m src.main`}
              </pre>
              <button
                type="button"
                onClick={() => {
                  const cmd = `$Env:API_BASE_URL = "${window.location.origin}"\n$Env:CUSTOMER_CODE = "${selectedCustomer.code}"\n$Env:BRANCH_CODE = "${agentScriptBranch.branch_code}"\n$Env:BRANCH_CITY = "${agentScriptBranch.city || 'Riyadh'}"\npython -m src.main`;
                  handleCopy(cmd, 'powershell');
                }}
                className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1 shadow-sm transition-all"
              >
                {copiedKey === 'powershell' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'powershell' ? 'Copied!' : 'Copy Command'}</span>
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1">
              <div className="font-semibold text-slate-900 dark:text-slate-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>Verification & Fail-Closed Protection:</span>
              </div>
              <p className="text-[11px]">
                Upon execution, the agent securely handshakes with Control Plane at <code className="font-mono text-indigo-500">{window.location.origin}/api/telemetry/ingest</code> using Customer Code <code className="font-mono">{selectedCustomer.code}</code> and Branch <code className="font-mono">{agentScriptBranch.branch_code}</code>.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setAgentScriptBranch(null)}
                className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT CUSTOMER                                                */}
      {/* ========================================================================= */}
      {(isAddCustomerOpen || editingCustomer) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingCustomer ? 'Edit Customer' : 'Add New Customer'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddCustomerOpen(false);
                  setEditingCustomer(null);
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Customer / Tenant Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  placeholder="e.g. Qasim, Apex Enterprises..."
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tenant Code (Unique) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={customerForm.code}
                  onChange={(e) => setCustomerForm({ ...customerForm, code: e.target.value })}
                  placeholder="e.g. 343, APEX-01..."
                  className="w-full px-3 py-1.5 text-xs font-mono uppercase bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <span className="text-[11px] text-slate-400">Used by agents to associate physical branch sites.</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Account Status
                </label>
                <select
                  value={customerForm.status}
                  onChange={(e) =>
                    setCustomerForm({
                      ...customerForm,
                      status: e.target.value as 'active' | 'inactive' | 'suspended',
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="active">Active (Can register agents & monitor)</option>
                  <option value="inactive">Inactive (Agent registration blocked)</option>
                  <option value="suspended">Suspended (Temporarily halted)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddCustomerOpen(false);
                    setEditingCustomer(null);
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={customerSubmitting}
                  className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors shadow-xs disabled:opacity-50 flex items-center gap-1.5"
                >
                  {customerSubmitting && <RefreshCw className="w-3 h-3 animate-spin" />}
                  <span>{editingCustomer ? 'Update Customer' : 'Create Customer'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT BRANCH                                                  */}
      {/* ========================================================================= */}
      {(isAddBranchOpen || editingBranch) && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {editingBranch ? 'Edit Branch' : `Add Branch to ${selectedCustomer.name}`}
                </h3>
                <div className="text-[11px] text-slate-400">Customer Code: {selectedCustomer.code}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAddBranchOpen(false);
                  setEditingBranch(null);
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveBranch} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Branch Code (Unique per Customer) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={branchForm.branch_code}
                  onChange={(e) => setBranchForm({ ...branchForm, branch_code: e.target.value })}
                  placeholder="e.g. PHA-107, PHA-250..."
                  className="w-full px-3 py-1.5 text-xs font-mono uppercase bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Branch Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={branchForm.name}
                  onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                  placeholder="e.g. IT, Main Branch, Olaya Pos..."
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  City / Location
                </label>
                <input
                  type="text"
                  value={branchForm.city || ''}
                  onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                  placeholder="e.g. Makkah, Jeddah, Riyadh, Madinah..."
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {SAUDI_CITIES.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setBranchForm({ ...branchForm, city: c.nameEn })}
                      className="text-[10px] px-1.5 py-0.5 rounded border bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    >
                      {c.emoji} {c.nameEn}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Country Code
                </label>
                <input
                  type="text"
                  maxLength={3}
                  value={branchForm.country || 'SA'}
                  onChange={(e) => setBranchForm({ ...branchForm, country: e.target.value.toUpperCase() })}
                  placeholder="SA"
                  className="w-full px-3 py-1.5 text-xs font-mono uppercase bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={branchForm.is_active}
                    onChange={(e) => setBranchForm({ ...branchForm, is_active: e.target.checked })}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                  />
                  <span>Active Branch (Permits agent registration and telemetry ingestion)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddBranchOpen(false);
                    setEditingBranch(null);
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={branchSubmitting}
                  className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors shadow-xs disabled:opacity-50 flex items-center gap-1.5"
                >
                  {branchSubmitting && <RefreshCw className="w-3 h-3 animate-spin" />}
                  <span>{editingBranch ? 'Update Branch' : 'Add Branch'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADMIN SESSION AUTHENTICATION TOKEN                                 */}
      {/* ========================================================================= */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Admin Authorization Credentials
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {/* Current Auth Status Banner */}
            <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
              requiresAuth
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            }`}>
              <div className="mt-0.5 shrink-0">
                <span className={`w-2 h-2 rounded-full block ${requiresAuth ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'}`} />
              </div>
              <div>
                <div className="font-bold">
                  {requiresAuth ? 'Authentication Enforced (پاسورڈ لازمی ہے)' : 'Open Development Mode (ٹوکن ڈالنا لازمی نہیں ہے)'}
                </div>
                <div className="text-[11px] opacity-90 mt-0.5">
                  {requiresAuth
                    ? 'Server requires valid Bearer token for admin operations.'
                    : 'Currently, the server is running in open access mode. You do NOT need to enter any token to create or modify branches and customers.'}
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              <strong>Yeh kya hai?</strong> Yeh aapke admin panel ka <strong>Security Password (Secret Key)</strong> hai. Jab live production server par <code className="font-mono text-[11px] bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">ADMIN_AUTH_TOKEN</code> set kiya jaye, to koi aam user bina is password ke customer ya branch add/edit nahi kar sakta.
            </p>

            <form onSubmit={handleSaveAuthToken} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Admin Bearer Token / Secret Key (Optional in Dev)
                </label>
                <input
                  type="password"
                  value={authTokenInput}
                  onChange={(e) => setAuthTokenInput(e.target.value)}
                  placeholder="Enter administrative token (if configured)..."
                  className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <span className="text-[11px] text-slate-400">
                  Yeh token sirf aapke browser ki session memory mein rehta hai, kisi file ya public code mein expose nahi hota.
                </span>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setSessionAdminToken(null);
                    setAuthTokenInput('');
                    setIsAuthed(false);
                    setIsAuthModalOpen(false);
                    setActionSuccess('Admin token cleared.');
                  }}
                  className="text-xs text-rose-600 hover:text-rose-700 font-semibold"
                >
                  Clear Token
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAuthModalOpen(false)}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors shadow-xs"
                  >
                    Save Key
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
