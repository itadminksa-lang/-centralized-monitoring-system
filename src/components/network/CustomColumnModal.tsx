import React, { useState } from 'react';
import { X, Plus, Columns, Check, Hash, Calendar, Tag, FileText } from 'lucide-react';
import { CustomColumnDefinition } from '../../types/branchNetwork.js';

interface CustomColumnModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddColumn: (column: CustomColumnDefinition) => void;
  existingColumns: CustomColumnDefinition[];
}

export const CustomColumnModal: React.FC<CustomColumnModalProps> = ({
  isOpen,
  onClose,
  onAddColumn,
  existingColumns,
}) => {
  const [columnName, setColumnName] = useState('');
  const [columnType, setColumnType] = useState<'text' | 'number' | 'date' | 'badge'>('text');
  const [defaultValue, setDefaultValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = columnName.trim();
    if (!trimmed) {
      setError('Please provide a column name / يرجى كتابة اسم العمود');
      return;
    }

    // Generate safe unique ID
    const sanitized = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const columnId = `custom_${sanitized}_${Date.now().toString(36)}`;

    // Check duplicate
    if (existingColumns.some(c => c.label.toLowerCase() === trimmed.toLowerCase())) {
      setError('A column with this name already exists / يوجد عمود بنفس الاسم');
      return;
    }

    const newColumn: CustomColumnDefinition = {
      id: columnId,
      label: trimmed,
      type: columnType,
      visible: true,
      isCustom: true,
      defaultValue: defaultValue.trim() || undefined,
    };

    onAddColumn(newColumn);
    setColumnName('');
    setDefaultValue('');
    setError(null);
    onClose();
  };

  const quickPresets = [
    { label: 'Static IP', type: 'text' as const, defaultVal: '10.x.x.x' },
    { label: 'SIM Renewal Date', type: 'date' as const, defaultVal: '' },
    { label: 'Branch Manager (مدير الفرع)', type: 'text' as const, defaultVal: '' },
    { label: 'Switch Hardware', type: 'text' as const, defaultVal: 'Cisco / D-Link' },
    { label: 'POS Terminal Count', type: 'number' as const, defaultVal: '2' },
    { label: 'Monthly Telecom Bill (SAR)', type: 'number' as const, defaultVal: '250' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Columns className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Add Custom Column / إضافة عمود جديد
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Define a custom field to track across all branches
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-medium">
              {error}
            </div>
          )}

          {/* Quick presets */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2 uppercase tracking-wider">
              Quick Suggestions / اقتراحات سريعة
            </label>
            <div className="flex flex-wrap gap-2">
              {quickPresets.map((preset) => (
                <button
                  type="button"
                  key={preset.label}
                  onClick={() => {
                    setColumnName(preset.label);
                    setColumnType(preset.type);
                    setDefaultValue(preset.defaultVal);
                    setError(null);
                  }}
                  className="px-2.5 py-1 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/40 hover:text-indigo-600 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 transition-colors"
                >
                  + {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Column Name */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Column Name (اسم العمود) <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={columnName}
              onChange={(e) => {
                setColumnName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Static IP, Renewal Date, Switch Model..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>

          {/* Data Type Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              Data Type (نوع البيانات)
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setColumnType('text')}
                className={`p-3 rounded-xl border flex items-center gap-3 transition-all text-left ${
                  columnType === 'text'
                    ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <FileText className="w-4 h-4 text-indigo-500" />
                <div>
                  <div className="text-xs font-bold">Text (نص)</div>
                  <div className="text-[10px] text-slate-400">Notes, names, IPs</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setColumnType('number')}
                className={`p-3 rounded-xl border flex items-center gap-3 transition-all text-left ${
                  columnType === 'number'
                    ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Hash className="w-4 h-4 text-emerald-500" />
                <div>
                  <div className="text-xs font-bold">Number (رقم)</div>
                  <div className="text-[10px] text-slate-400">Port count, costs, terminals</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setColumnType('date')}
                className={`p-3 rounded-xl border flex items-center gap-3 transition-all text-left ${
                  columnType === 'date'
                    ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Calendar className="w-4 h-4 text-amber-500" />
                <div>
                  <div className="text-xs font-bold">Date (تاريخ)</div>
                  <div className="text-[10px] text-slate-400">Renewal, installation date</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setColumnType('badge')}
                className={`p-3 rounded-xl border flex items-center gap-3 transition-all text-left ${
                  columnType === 'badge'
                    ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Tag className="w-4 h-4 text-purple-500" />
                <div>
                  <div className="text-xs font-bold">Badge / Tag (شارة)</div>
                  <div className="text-[10px] text-slate-400">Categorical status tags</div>
                </div>
              </button>
            </div>
          </div>

          {/* Default Value */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Default Value (القيمة الافتراضية - اختياري)
            </label>
            <input
              type="text"
              value={defaultValue}
              onChange={(e) => setDefaultValue(e.target.value)}
              placeholder="Leave blank or enter initial value for existing branches..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>

          {/* Live Preview */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800 text-xs">
            <span className="text-slate-400 block mb-1 font-mono uppercase text-[10px]">Column Preview:</span>
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200">
                {columnName.trim() || 'Custom Column Name'}
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-medium">
                {columnType.toUpperCase()}
              </span>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel (إلغاء)
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/20 flex items-center gap-2 transition-all active:scale-95"
            >
              <Plus className="w-4 h-4" />
              Add Column to Fleet
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
