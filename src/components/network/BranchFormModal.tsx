/**
 * BranchFormModal Component
 * 
 * Comprehensive modal to Create a New Branch or Edit an Existing Branch.
 * Allows editing Branch Code (كود الفرع), Name, City, District, Address,
 * Router Model, Operator, Vendor, SIM Number, SIM Serial (ICCID), Service Number,
 * Google Maps URL, Status, and all Dynamic Custom Columns.
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  Building2,
  Radio,
  Wifi,
  MapPin,
  Fingerprint,
  Save,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  BranchNetworkRecord,
  CustomColumnDefinition,
} from '../../types/branchNetwork.js';

interface BranchFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  branchToEdit?: BranchNetworkRecord | null;
  existingBranches: BranchNetworkRecord[];
  customColumns: CustomColumnDefinition[];
  onSaveBranch: (branch: BranchNetworkRecord) => void;
}

const COMMON_CITIES = [
  'Jeddah',
  'Makkah',
  'Taif',
  'Riyadh',
  'Madina',
  'Jazan',
  'Yanbu',
  'Saabar',
  'Dammam',
  'Khobar',
  'Tabuk',
  'Abha',
];

const ROUTER_MODELS = ['RUTX50', 'ZTE', 'HUAWEI', 'FIBER', 'STC', 'Other'] as const;
const OPERATORS = ['Mobily', 'STC', 'Zain', 'GLOBAL IT', 'FIBER'] as const;
const VENDORS = ['STC', 'Mobily', 'Global IT', 'Zain'] as const;

export const BranchFormModal: React.FC<BranchFormModalProps> = ({
  isOpen,
  onClose,
  branchToEdit,
  existingBranches,
  customColumns,
  onSaveBranch,
}) => {
  const isEditing = !!branchToEdit;

  // Form fields
  const [branchCode, setBranchCode] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Jeddah');
  const [customCity, setCustomCity] = useState('');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [simNumber, setSimNumber] = useState('');
  const [simSerial, setSimSerial] = useState('');
  const [serviceNumber, setServiceNumber] = useState('');
  const [routerModel, setRouterModel] = useState<BranchNetworkRecord['router_model']>('RUTX50');
  const [operator, setOperator] = useState<BranchNetworkRecord['operator']>('Mobily');
  const [vendor, setVendor] = useState<BranchNetworkRecord['vendor']>('Mobily');
  const [status, setStatus] = useState<BranchNetworkRecord['status']>('active');
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Initialize or reset form when modal opens
  useEffect(() => {
    if (!isOpen) return;

    setErrorMsg(null);

    if (branchToEdit) {
      // Edit existing branch
      setBranchCode(branchToEdit.branch_code || '');
      setName(branchToEdit.name || '');

      if (COMMON_CITIES.includes(branchToEdit.city)) {
        setCity(branchToEdit.city);
        setCustomCity('');
      } else {
        setCity('Custom');
        setCustomCity(branchToEdit.city || '');
      }

      setDistrict(branchToEdit.district || '');
      setAddress(branchToEdit.address || '');
      setGoogleMapsUrl(branchToEdit.google_maps_url || '');
      setSimNumber(branchToEdit.sim_number || '');
      setSimSerial(branchToEdit.sim_serial || '');
      setServiceNumber(branchToEdit.service_number || '');
      setRouterModel(branchToEdit.router_model || 'RUTX50');
      setOperator(branchToEdit.operator || 'Mobily');
      setVendor(branchToEdit.vendor || 'Mobily');
      setStatus(branchToEdit.status || 'active');
      setCustomFields(branchToEdit.custom_fields || {});
    } else {
      // New branch: generate next sequential PHA code
      let nextCode = 'PHA-100';
      const codes = existingBranches
        .map((b) => b.branch_code)
        .filter((c) => /^PHA-\d+$/i.test(c))
        .map((c) => parseInt(c.replace(/^PHA-/i, ''), 10))
        .filter((n) => !isNaN(n));

      if (codes.length > 0) {
        const maxCode = Math.max(...codes);
        nextCode = `PHA-${maxCode + 1}`;
      }

      setBranchCode(nextCode);
      setName('');
      setCity('Jeddah');
      setCustomCity('');
      setDistrict('');
      setAddress('');
      setGoogleMapsUrl('');
      setSimNumber('');
      setSimSerial('');
      setServiceNumber('');
      setRouterModel('RUTX50');
      setOperator('Mobily');
      setVendor('Mobily');
      setStatus('active');

      // Populate default custom field values
      const initialCustom: Record<string, string | number | boolean> = {};
      customColumns
        .filter((c) => c.isCustom)
        .forEach((col) => {
          initialCustom[col.id] = col.defaultValue || '';
        });
      setCustomFields(initialCustom);
    }
  }, [isOpen, branchToEdit, existingBranches, customColumns]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanCode = branchCode.trim().toUpperCase();
    if (!cleanCode) {
      setErrorMsg('Branch Code (كود الفرع) is required.');
      return;
    }

    // Check duplicate code if creating or changing code
    const duplicate = existingBranches.find(
      (b) => b.branch_code.toUpperCase() === cleanCode && b.id !== branchToEdit?.id
    );

    if (duplicate) {
      setErrorMsg(`Branch Code "${cleanCode}" is already in use by branch "${duplicate.name}". Please use a unique code.`);
      return;
    }

    const effectiveCity = city === 'Custom' ? customCity.trim() || 'Other' : city;

    const record: BranchNetworkRecord = {
      id: branchToEdit ? branchToEdit.id : `branch_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      branch_code: cleanCode,
      name: name.trim() || `${effectiveCity} ${cleanCode}`,
      city: effectiveCity,
      district: district.trim(),
      address: address.trim(),
      google_maps_url: googleMapsUrl.trim(),
      sim_number: simNumber.trim(),
      sim_serial: simSerial.trim(),
      service_number: serviceNumber.trim(),
      router_model: routerModel,
      operator: operator,
      vendor: vendor,
      status: status,
      ping_ms: branchToEdit?.ping_ms,
      last_checked: branchToEdit?.last_checked || new Date().toISOString(),
      custom_fields: customFields,
    };

    onSaveBranch(record);
    onClose();
  };

  const userCustomCols = customColumns.filter((c) => c.isCustom);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in overflow-y-auto"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-6">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-600/20">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>{isEditing ? 'Edit Branch Details' : 'Add New Branch'}</span>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  {branchCode || 'Code'}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEditing
                  ? 'Update Branch Code, location, router hardware, and SIM identifiers'
                  : 'Register a new branch in the Fleet Inventory and configure its telecom line'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-6 max-h-[75vh] overflow-y-auto text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Section 1: Branch Identification & Location */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                1. Branch Identification & Location (بيانات وهوية الفرع)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Branch Code */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  كود الفرع (Branch Code) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                    placeholder="e.g. PHA-107"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Unique pharmacy code (e.g. PHA-100, PHA-107)
                </span>
              </div>

              {/* Branch Name */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اسم الفرع (Branch Name)
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Al Mujtama Leading Pharmacy 107"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* City Selection */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المدينة (City)
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {COMMON_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="Custom">Other City / مدينة أخرى...</option>
                </select>

                {city === 'Custom' && (
                  <input
                    type="text"
                    required
                    value={customCity}
                    onChange={(e) => setCustomCity(e.target.value)}
                    placeholder="Enter city name..."
                    className="w-full mt-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                )}
              </div>

              {/* District */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  الحي (District)
                </label>
                <input
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  placeholder="e.g. Al Rawdah / التحلية"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Full Address */}
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  العنوان بالتفصيل (Full Street Address)
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. Prince Mohammed Bin Abdulaziz St, Near Centerpoint"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Google Maps URL */}
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-blue-500" />
                  رابط خرائط جوجل (Google Maps GPS URL)
                </label>
                <input
                  type="url"
                  value={googleMapsUrl}
                  onChange={(e) => setGoogleMapsUrl(e.target.value)}
                  placeholder="https://maps.google.com/?q=21.5433,39.1728"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Telecom & Hardware Configuration */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-indigo-500" />
                2. Router Hardware & Telecom Provider (الراوتر والمشغل)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Router Model */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  موديل الراوتر (Router Model)
                </label>
                <select
                  value={routerModel}
                  onChange={(e) => setRouterModel(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {ROUTER_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {/* Operator */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المشغل (Operator)
                </label>
                <select
                  value={operator}
                  onChange={(e) => {
                    const op = e.target.value as any;
                    setOperator(op);
                    if (op === 'Mobily') setVendor('Mobily');
                    else if (op === 'STC') setVendor('STC');
                    else if (op === 'Zain') setVendor('Zain');
                    else if (op === 'GLOBAL IT') setVendor('Global IT');
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              </div>

              {/* Vendor */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المزود (Vendor)
                </label>
                <select
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {VENDORS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {/* Operational Status */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  حالة الفرع (Status)
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="active">Active (متصل ونشط)</option>
                  <option value="closed">Closed (مغلق)</option>
                  <option value="maintenance">Maintenance (تحت الصيانة)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: SIM Card & Line Identifiers */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Fingerprint className="w-3.5 h-3.5 text-indigo-500" />
                3. SIM Card & Line Identifiers (بيانات الشريحة والخط)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* SIM Mobile Number */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  رقم الشريحة (SIM MSISDN)
                </label>
                <input
                  type="text"
                  value={simNumber}
                  onChange={(e) => setSimNumber(e.target.value)}
                  placeholder="0583196960"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* SIM Serial ICCID */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  الرقم التسلسلي (SIM Serial / ICCID)
                </label>
                <input
                  type="text"
                  value={simSerial}
                  onChange={(e) => setSimSerial(e.target.value)}
                  placeholder="8996601442111166699"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Service Number / Circuit Account */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  رقم الخدمة أو الحساب (Service No.)
                </label>
                <input
                  type="text"
                  value={serviceNumber}
                  onChange={(e) => setServiceNumber(e.target.value)}
                  placeholder="966583196960"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Section 4: Dynamic Custom Fields (User-added Columns) */}
          {userCustomCols.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-indigo-500" />
                  4. Custom Columns & Metadata (الأعمدة الإضافية)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {userCustomCols.map((col) => (
                  <div key={col.id}>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {col.label}
                    </label>
                    <input
                      type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
                      value={String(customFields[col.id] ?? '')}
                      onChange={(e) =>
                        setCustomFields((prev) => ({
                          ...prev,
                          [col.id]: e.target.value,
                        }))
                      }
                      placeholder={`Enter ${col.label}...`}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Actions Footer */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              Cancel (إلغاء)
            </button>

            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold rounded-xl text-white bg-indigo-600 hover:bg-indigo-700 transition-colors flex items-center gap-1.5 shadow-sm shadow-indigo-600/20 active:scale-95"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isEditing ? 'Save Changes (حفظ التعديلات)' : 'Add Branch (إضافة الفرع)'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
