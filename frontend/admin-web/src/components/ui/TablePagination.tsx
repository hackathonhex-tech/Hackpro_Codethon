'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

interface TablePaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  compact?: boolean;
}

export function TablePagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  compact = false,
}: TablePaginationProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openDirection, setOpenDirection] = useState<'up' | 'down'>('up');
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  if (totalItems === 0) return null;

  const toggleMenu = () => {
    if (!menuOpen && triggerRef.current && typeof window !== 'undefined') {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenDirection(spaceBelow < 160 ? 'up' : 'down');
    }
    setMenuOpen((prev) => !prev);
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 font-poppins tabular-nums print:hidden ${
        compact
          ? 'pt-2.5 mt-2 border-t border-[#E0E1F5] text-[11px]'
          : 'px-4 py-3.5 border-t border-[#E0E1F5] bg-white text-xs'
      }`}
    >
      <div className="flex items-center gap-3 text-slate-600">
        <span>
          Showing <strong className="text-[#1A1B24] font-semibold">{start}</strong> to{' '}
          <strong className="text-[#1A1B24] font-semibold">{end}</strong> of{' '}
          <strong className="text-[#1A1B24] font-semibold">{totalItems}</strong> results
        </span>

        {onPageSizeChange && (
          <div
            ref={dropdownRef}
            className={`relative flex items-center gap-2 ${
              compact ? 'pl-2 border-l border-[#E0E1F5]' : 'ml-1 pl-3 border-l border-[#E0E1F5]'
            }`}
          >
            {!compact && <span className="text-slate-400">Rows:</span>}
            <button
              ref={triggerRef}
              type="button"
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              aria-label="Rows per page"
              onClick={toggleMenu}
              className={`inline-flex items-center justify-between gap-1.5 min-w-[58px] px-2.5 py-1 rounded-[7px] border text-xs font-semibold font-poppins tabular-nums transition-all cursor-pointer ${
                menuOpen
                  ? 'bg-[#EEF2FF] border-[#3760F8]/50 text-[#3760F8] shadow-[0_2px_8px_rgba(55,96,248,0.14)]'
                  : 'bg-[#F7F8FC] border-[#E0E1F5] text-[#1A1B24] hover:border-[#3760F8]/40 hover:bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]'
              }`}
            >
              <span>{pageSize}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                  menuOpen ? 'rotate-180 text-[#3760F8]' : ''
                }`}
              />
            </button>

            {menuOpen && (
              <div
                role="listbox"
                aria-label="Rows per page"
                className={`absolute left-0 z-50 min-w-[84px] p-1 bg-white rounded-[8px] border border-[#E0E1F5] shadow-[0_12px_28px_-6px_rgba(15,23,42,0.16),0_4px_10px_-2px_rgba(55,96,248,0.08)] font-poppins ${
                  openDirection === 'up' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                }`}
              >
                {pageSizeOptions.map((opt) => {
                  const isSelected = opt === pageSize;
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onPageSizeChange(opt);
                        setMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-xs font-poppins tabular-nums transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#EEF2FF] text-[#3760F8] font-semibold'
                          : 'text-[#444655] font-medium hover:bg-[#F7F8FC] hover:text-[#1A1B24]'
                      }`}
                    >
                      <span>{opt}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#3760F8]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E0E1F5] bg-white text-slate-600 hover:text-[#1A1B24] hover:bg-[#F7F8FC] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer font-medium"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>
        <span className="px-2.5 text-[#1A1B24] font-semibold tabular-nums whitespace-nowrap">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E0E1F5] bg-white text-slate-600 hover:text-[#1A1B24] hover:bg-[#F7F8FC] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer font-medium"
        >
          <span>Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
