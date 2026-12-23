/**
 * AddEquipmentModal Component
 * 
 * Allows IT staff to register newly transferred equipment from Head Office IT Department
 * into Central Warehouse stock with serial, condition, rack location, and custom category support.
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Package,
  Printer,
  Cpu,
  Monitor,
  Wifi,
  Radio,
  AlertTriangle,
  CheckCircle2,
  Tag,
  FolderPlus,
} from 'lucide-react';
import { WarehouseItem, EquipmentCategory, EquipmentCondition } from '../../types/warehouse.js';
import { cleanText, validateEquipmentPayload } from '../../../shared/validation.js';

interface AddEquipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddEquipment: (item: Omit<WarehouseItem, 'id' | 'item_code' | 'added_date' | 'status'>) => void;
  customCategories?: string[];
  onAddCustomCategory?: (categoryName: string) => void | Promise<void>;
}

const DEFAULT_CATEGORIES: { id: string; label: string }[] = [
  { id: 'printer', label: 'Printers (HP / Bixolon / Zebra)' },
  { id: 'pos_hardware', label: 'POS Hardware (Cash Drawer / Geidea Stand)' },
  { id: 'network', label: 'Network & Routers (4G/5G / Cisco)' },
  { id: 'computing', label: 'Computing & Displays (CPU / LCD Monitors)' },
  { id: 'cables_accessories', label: 'Cables & Power Adapters' },
];

export const AddEquipmentModal: React.FC<AddEquipmentModalProps> = ({
  isOpen,
  onClose,
  onAddEquipment,
  customCategories: externalCustomCategories,
  onAddCustomCategory,
}) => {
  const [name, setName] = useState<string>('');
  const [category, setCategory] = useState<string>('printer');
  const [localCustomCategories, setLocalCustomCategories] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('cpm_custom_categories');
      if (stored) return JSON.parse(stored);
    } catch {}
    return ['Barcode Scanners', 'Biometric / Attendance', 'CCTV & Security', 'UPS & Power Backup'];
  });
  const customCategories = externalCustomCategories ?? localCustomCategories;
  const [isAddingCustomCategory, setIsAddingCustomCategory] = useState<boolean>(false);
  const [newCategoryName, setNewCategoryName] = useState<string>('');

  const [brand, setBrand] = useState<string>('Bixolon');
  const [model, setModel] = useState<string>('');
  const [serialNumber, setSerialNumber] = useState<string>('');
  const [condition, setCondition] = useState<EquipmentCondition>('working');
  const [locationBin, setLocationBin] = useState<string>('Rack A - Shelf 1');
  const [notes, setNotes] = useState<string>('Transferred from Head Office IT Department.');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!externalCustomCategories) {
      try {
        localStorage.setItem('cpm_custom_categories', JSON.stringify(localCustomCategories));
      } catch {}
    } else {
      const isDefault = DEFAULT_CATEGORIES.some((c) => c.id === category);
      const isCustom = externalCustomCategories.includes(category);
      if (!isDefault && !isCustom) {
        setCategory('printer');
      }
    }
  }, [localCustomCategories, externalCustomCategories, category]);

  if (!isOpen) return null;

  // Quick preset loader for commonly moved items
  const applyPreset = (presetName: string, presetCat: string, presetBrand: string, presetModel: string) => {
    setName(presetName);
    setCategory(presetCat);
    setBrand(presetBrand);
    setModel(presetModel);
    setSerialNumber(`${presetBrand.slice(0, 3).toUpperCase()}-${Math.floor(100000 + Math.random() * 900000)}`);
  };

  const handleSaveNewCategory = async () => {
    const trimmed = cleanText(newCategoryName, 80);
    if (!trimmed) return;
    if (onAddCustomCategory) {
      await onAddCustomCategory(trimmed);
    } else if (!localCustomCategories.includes(trimmed)) {
      setLocalCustomCategories((prev) => [...prev, trimmed]);
    }
    setCategory(trimmed);
    setNewCategoryName('');
    setIsAddingCustomCategory(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateEquipmentPayload({
      name,
      category,
      condition,
      serial_number: serialNumber,
    });
    if (!check.valid) {
      setError(check.error || 'Please provide valid equipment details.');
      return;
    }

    setError(null);
    const cleanedName = cleanText(name, 200);
    onAddEquipment({
      name: cleanedName,
      category: category as EquipmentCategory,
      brand: cleanText(brand, 100),
      model: cleanText(model, 120) || cleanedName,
      serial_number: cleanText(serialNumber, 120) || `SN-${Date.now().toString().slice(-6)}`,
      condition,
      location_bin: cleanText(locationBin, 100) || 'Central Bin',
      notes: cleanText(notes, 400),
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-6">
        
        {/* Header */}
        <div className="px-6 py-4 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Add Equipment to Warehouse / إضافة عهدة للمستودع
              </h2>
              <p className="text-[11px] text-slate-500">
                Log items transferred from Head Office IT Department
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Presets for Head Office IT Items */}
        <div className="px-6 pt-3 pb-1 bg-indigo-50/50 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/30">
          <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 uppercase block mb-1.5">
            ⚡ Quick 1-Click Fill (Head Office IT Items):
          </span>
          <div className="flex items-center gap-1.5 flex-wrap pb-2 text-[11px]">
            <button
              type="button"
              onClick={() => applyPreset('Bixolon SRP-350III POS Thermal Printer', 'printer', 'Bixolon', 'SRP-350III')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + Bixolon Printer
            </button>
            <button
              type="button"
              onClick={() => applyPreset('HP LaserJet Pro M404dn', 'printer', 'HP', 'M404dn')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + HP Printer
            </button>
            <button
              type="button"
              onClick={() => applyPreset('Zebra ZD220 Barcode Label Printer', 'printer', 'Zebra', 'ZD220')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + Zebra Printer
            </button>
            <button
              type="button"
              onClick={() => applyPreset('Geidea POS Swivel Terminal Stand', 'pos_hardware', 'Geidea', 'V2 Swivel')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + Geidea Stand
            </button>
            <button
              type="button"
              onClick={() => applyPreset('Heavy Duty Cash Drawer (RJ11 Kickout)', 'pos_hardware', 'Generic', 'CR-410')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + Cash Drawer
            </button>
            <button
              type="button"
              onClick={() => applyPreset('4G/5G Internet Router', 'network', 'TP-Link', 'MR600 LTE')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + Router
            </button>
            <button
              type="button"
              onClick={() => applyPreset('Dell 24" Commercial LCD Monitor', 'computing', 'Dell', 'P2419H')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + LCD Monitor
            </button>
            <button
              type="button"
              onClick={() => applyPreset('Dell OptiPlex Core i5 Desktop CPU', 'computing', 'Dell', 'OptiPlex 7070')}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 font-medium cursor-pointer"
            >
              + CPU Desktop
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Equipment Name & Title *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Bixolon SRP-350III Thermal Receipt Printer"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Category (الفئة)
                </label>
                <button
                  type="button"
                  onClick={() => setIsAddingCustomCategory(!isAddingCustomCategory)}
                  className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>+ Custom Category</span>
                </button>
              </div>

              {!isAddingCustomCategory ? (
                <select
                  value={category}
                  onChange={(e) => {
                    if (e.target.value === '__add_custom__') {
                      setIsAddingCustomCategory(true);
                    } else {
                      setCategory(e.target.value);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <optgroup label="Standard Categories">
                    {DEFAULT_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>

                  {customCategories.length > 0 && (
                    <optgroup label="Custom Added Categories (فئات مخصصة)">
                      {customCategories.map((custom) => (
                        <option key={custom} value={custom}>
                          ✨ {custom}
                        </option>
                      ))}
                    </optgroup>
                  )}

                  <option value="__add_custom__">
                    + Add New Custom Category... (إضافة فئة جديدة)
                  </option>
                </select>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="e.g. Barcode Scanners / CCTV"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={handleSaveNewCategory}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingCustomCategory(false)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[10px] text-indigo-600 dark:text-indigo-400">
                    Saves to system catalog for all items & filters
                  </p>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Brand / Manufacturer
              </label>
              <input
                type="text"
                placeholder="e.g. Bixolon, HP, Zebra, Geidea, Dell"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Serial Number (الرقم التسلسلي)
              </label>
              <input
                type="text"
                placeholder="e.g. BIX-99214 or leave empty for auto"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Condition (حالة الجهاز) *
              </label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as EquipmentCondition)}
                className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              >
                <option value="working">🟢 Working / Ready for Branch (شغال وجاهز)</option>
                <option value="faulty">🟡 Faulty / Needs Maintenance (صيانة / خراب)</option>
                <option value="scrap">🔴 Scrap / Damaged (تالف خردة)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Warehouse Bin / Rack (موقع التخزين)
              </label>
              <input
                type="text"
                placeholder="e.g. Rack A - Shelf 2"
                value={locationBin}
                onChange={(e) => setLocationBin(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Notes
              </label>
              <input
                type="text"
                placeholder="Transferred per CEO order..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="pt-4 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save to Warehouse Stock</span>
            </button>
          </div>

        </form>

      </div>
    </div>
  );
};
