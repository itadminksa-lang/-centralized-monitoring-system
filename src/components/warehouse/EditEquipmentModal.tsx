/**
 * EditEquipmentModal Component
 *
 * Allows IT staff to update equipment details (name, brand, category, model,
 * serial number, condition, rack/bin location, notes) cleanly without deleting stock.
 */

import React, { useState, useEffect } from 'react';
import { X, Save, Pencil, Plus } from 'lucide-react';
import { WarehouseItem, EquipmentCategory, EquipmentCondition } from '../../types/warehouse.js';

interface EditEquipmentModalProps {
  item: WarehouseItem | null;
  onClose: () => void;
  onSaveEquipment: (
    itemId: string,
    updates: Partial<Pick<WarehouseItem, 'name' | 'brand' | 'category' | 'model' | 'serial_number' | 'condition' | 'location_bin' | 'notes'>>
  ) => Promise<void> | void;
  customCategories: string[];
  onAddCustomCategory?: (categoryName: string) => void | Promise<void>;
}

const DEFAULT_CATEGORIES: { id: string; label: string }[] = [
  { id: 'printer', label: 'Printers (HP / Bixolon / Zebra)' },
  { id: 'pos_hardware', label: 'POS Hardware (Cash Drawer / Geidea Stand)' },
  { id: 'network', label: 'Network & Routers (4G/5G / Cisco)' },
  { id: 'computing', label: 'Computing & Displays (CPU / LCD Monitors)' },
  { id: 'cables_accessories', label: 'Cables & Power Adapters' },
];

export const EditEquipmentModal: React.FC<EditEquipmentModalProps> = ({
  item,
  onClose,
  onSaveEquipment,
  customCategories,
  onAddCustomCategory,
}) => {
  const [name, setName] = useState<string>('');
  const [brand, setBrand] = useState<string>('');
  const [category, setCategory] = useState<string>('printer');
  const [model, setModel] = useState<string>('');
  const [serialNumber, setSerialNumber] = useState<string>('');
  const [condition, setCondition] = useState<EquipmentCondition>('working');
  const [locationBin, setLocationBin] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [isAddingCustomCategory, setIsAddingCustomCategory] = useState<boolean>(false);
  const [newCategoryName, setNewCategoryName] = useState<string>('');

  useEffect(() => {
    if (!item) return;
    setName(item.name);
    setBrand(item.brand);
    setCategory(item.category);
    setModel(item.model);
    setSerialNumber(item.serial_number);
    setCondition(item.condition);
    setLocationBin(item.location_bin);
    setNotes(item.notes || '');
    setError(null);
    setIsAddingCustomCategory(false);
    setNewCategoryName('');
  }, [item]);

  if (!item) return null;

  const isKnownStandard = DEFAULT_CATEGORIES.some((c) => c.id === category);
  const isKnownCustom = customCategories.includes(category);

  const handleSaveNewCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (onAddCustomCategory) {
      await onAddCustomCategory(trimmed);
    }
    setCategory(trimmed);
    setNewCategoryName('');
    setIsAddingCustomCategory(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Equipment name cannot be empty.');
      return;
    }
    if (!serialNumber.trim()) {
      setError('Serial number cannot be empty.');
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      await onSaveEquipment(item.id, {
        name: name.trim(),
        brand: brand.trim() || 'Generic',
        category: category as EquipmentCategory,
        model: model.trim() || name.trim(),
        serial_number: serialNumber.trim(),
        condition,
        location_bin: locationBin.trim() || 'Central Bin',
        notes: notes.trim(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save changes.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-6">
        <div className="px-6 py-4 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <Pencil className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Edit Equipment Details / تعديل بيانات الجهاز
              </h2>
              <p className="text-[11px] text-slate-500 font-mono">
                Asset Code: {item.item_code} • Status: {item.status.replace(/_/g, ' ').toUpperCase()}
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
                {onAddCustomCategory && (
                  <button
                    type="button"
                    onClick={() => setIsAddingCustomCategory(!isAddingCustomCategory)}
                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>+ Custom</span>
                  </button>
                )}
              </div>

              {!isAddingCustomCategory ? (
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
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
                    <optgroup label="Custom Categories (فئات مخصصة)">
                      {customCategories.map((custom) => (
                        <option key={custom} value={custom}>
                          ✨ {custom}
                        </option>
                      ))}
                    </optgroup>
                  )}

                  {!isKnownStandard && !isKnownCustom && category && (
                    <option value={category}>{category}</option>
                  )}
                </select>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="New category..."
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
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Brand / Manufacturer
              </label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Model
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Serial Number (الرقم التسلسلي) *
              </label>
              <input
                type="text"
                required
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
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

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Warehouse Bin / Rack (موقع التخزين)
              </label>
              <input
                type="text"
                value={locationBin}
                onChange={(e) => setLocationBin(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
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
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
