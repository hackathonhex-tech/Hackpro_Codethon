'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPageChange: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  pageSizeOptions?: number[];
  className?: string;
}

export function Pagination({
  page,
  totalPages,
  total,
  limit,
  onPageChange,
  onLimitChange,
  pageSizeOptions = [10, 25, 50],
  className = '',
}: PaginationProps) {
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

  if (total === 0) return null;

  const toggleMenu = () => {
    if (!menuOpen && triggerRef.current && typeof window !== 'undefined') {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenDirection(spaceBelow < 150 ? 'up' : 'down');
    }
    setMenuOpen((prev) => !prev);
  };

  const startItem = (page - 1) * limit + 1;
  const endItem = Math.min(page * limit, total);

  // Generate page numbers with ellipsis
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (page > 3) pages.push('...');
      const start = Math.max(2, page - 1);
      const end = Math.min(totalPages - 1, page + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (page < totalPages - 2) pages.push('...');
      pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-between gap-4 py-3.5 px-4 bg-white border border-[#E0E1F5] rounded-[10px] shadow-[0_4px_14px_-2px_rgba(15,23,42,0.05),0_1px_3px_0_rgba(15,23,42,0.03)] text-xs text-slate-600 font-poppins tabular-nums print:hidden ${className}`}
    >
      <div className="flex items-center gap-3">
        <span>
          Showing <strong className="text-[#1A1B24] font-semibold">{startItem}</strong> to{' '}
          <strong className="text-[#1A1B24] font-semibold">{endItem}</strong> of{' '}
          <strong className="text-[#1A1B24] font-semibold">{total}</strong> results
        </span>

        {onLimitChange && (
          <div ref={dropdownRef} className="relative flex items-center gap-2 ml-2 border-l border-[#E0E1F5] pl-3">
            <span className="text-slate-400">Rows:</span>
            <button
              ref={triggerRef}
              type="button"
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              onClick={toggleMenu}
              className={`inline-flex items-center justify-between gap-2 min-w-[60px] px-2.5 py-1 rounded-[7px] border text-xs font-semibold font-poppins tabular-nums transition-all cursor-pointer ${
                menuOpen
                  ? 'bg-[#EEF2FF] border-[#3760F8]/50 text-[#3760F8] shadow-[0_2px_8px_rgba(55,96,248,0.14)]'
                  : 'bg-[#F7F8FC] border-[#E0E1F5] text-[#1A1B24] hover:border-[#3760F8]/40 hover:bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]'
              }`}
            >
              <span>{limit}</span>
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
                className={`absolute left-3 z-50 min-w-[84px] p-1 bg-white rounded-[8px] border border-[#E0E1F5] shadow-[0_12px_28px_-6px_rgba(15,23,42,0.16),0_4px_10px_-2px_rgba(55,96,248,0.08)] font-poppins ${
                  openDirection === 'up' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                }`}
              >
                {pageSizeOptions.map((opt) => {
                  const isSelected = opt === limit;
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onLimitChange(opt);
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
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E0E1F5] text-slate-600 hover:text-[#1A1B24] hover:bg-[#F7F8FC] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer font-medium"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>

        <div className="flex items-center gap-1">
          {getPageNumbers().map((p, idx) =>
            typeof p === 'string' ? (
              <span key={`ellipsis-${idx}`} className="px-2 py-1 text-slate-400">
                ...
              </span>
            ) : (
              <button
                key={`page-${p}`}
                type="button"
                onClick={() => onPageChange(p)}
                className={`w-8 h-8 rounded-[6px] font-semibold font-poppins tabular-nums text-xs transition-all cursor-pointer ${
                  p === page
                    ? 'bg-[#3760F8] text-white shadow-[0_2px_6px_rgba(55,96,248,0.28)]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {p}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#E0E1F5] text-slate-600 hover:text-[#1A1B24] hover:bg-[#F7F8FC] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer font-medium"
        >
          <span>Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
