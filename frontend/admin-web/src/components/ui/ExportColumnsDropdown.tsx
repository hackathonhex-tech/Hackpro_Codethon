'use client';

import { useState, useRef, useEffect } from 'react';
import { ChevronDown, Download, FileSpreadsheet, Check } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface ExportColumnDef {
  key: string;
  label: string;
  group?: string;
}

interface ExportColumnsDropdownProps {
  columns: ExportColumnDef[];
  disabled?: boolean;
  onExport: (format: 'csv' | 'xlsx', selectedKeys: string[]) => void;
}

export function ExportColumnsDropdown({
  columns,
  disabled = false,
  onExport,
}: ExportColumnsDropdownProps) {
  const [openFormat, setOpenFormat] = useState<'csv' | 'xlsx' | null>(null);
  const [selected, setSelected] = useState<string[]>(() => columns.map((c) => c.key));
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openFormat) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenFormat(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openFormat]);

  const toggleKey = (key: string) => {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const groups = Array.from(new Set(columns.map((c) => c.group || 'Fields')));

  const handleDownload = (format: 'csv' | 'xlsx') => {
    if (selected.length === 0) return;
    const ordered = columns.map((c) => c.key).filter((k) => selected.includes(k));
    onExport(format, ordered);
    setOpenFormat(null);
  };

  return (
    <div ref={containerRef} className="relative flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        className="whitespace-nowrap shrink-0"
        disabled={disabled}
        onClick={() => setOpenFormat((prev) => (prev === 'csv' ? null : 'csv'))}
        leftIcon={<Download className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
      >
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          Export CSV
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </span>
      </Button>

      <Button
        size="sm"
        className="whitespace-nowrap shrink-0"
        disabled={disabled}
        onClick={() => setOpenFormat((prev) => (prev === 'xlsx' ? null : 'xlsx'))}
        leftIcon={<FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />}
      >
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          Export Excel
          <ChevronDown className="w-3.5 h-3.5 opacity-80 shrink-0" />
        </span>
      </Button>

      {openFormat && (
        <div className="absolute right-0 top-full mt-2 z-50 w-80 bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_12px_32px_-4px_rgba(15,23,42,0.16)] font-poppins overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-[#F7F8FC]">
            <div>
              <p className="text-xs font-bold text-slate-900">
                Select {openFormat === 'csv' ? 'CSV' : 'Excel'} Columns
              </p>
              <p className="text-[10.5px] text-slate-500">
                {selected.length} of {columns.length} attributes selected
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setSelected(columns.map((c) => c.key))}
                className="text-[#3760F8] hover:underline cursor-pointer"
              >
                All
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setSelected([])}
                className="text-slate-500 hover:underline cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto p-3 space-y-3">
            {groups.map((group) => (
              <div key={group} className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {group}
                </p>
                <div className="space-y-1">
                  {columns
                    .filter((c) => (c.group || 'Fields') === group)
                    .map((col) => {
                      const checked = selected.includes(col.key);
                      return (
                        <button
                          key={col.key}
                          type="button"
                          onClick={() => toggleKey(col.key)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-xs transition-colors cursor-pointer ${
                            checked
                              ? 'bg-[#EEF2FF] text-[#3760F8] font-medium'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className="truncate">{col.label}</span>
                          <span
                            className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#3760F8] border-[#3760F8] text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>

          <div className="px-4 py-3 border-t border-slate-100 bg-[#F7F8FC] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOpenFormat(null)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <Button
              size="sm"
              disabled={selected.length === 0}
              onClick={() => handleDownload(openFormat)}
            >
              Download {openFormat === 'csv' ? 'CSV' : 'Excel'} ({selected.length})
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
