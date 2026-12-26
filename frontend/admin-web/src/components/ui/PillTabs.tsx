'use client';

import React from 'react';

export interface PillTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

interface PillTabsProps<T extends string = string> {
  items: PillTabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  size?: 'sm' | 'md';
  className?: string;
}

export function PillTabs<T extends string = string>({
  items,
  activeId,
  onChange,
  size = 'sm',
  className = '',
}: PillTabsProps<T>) {
  return (
    <div
      className={`inline-flex items-center p-1 bg-[#F1F3FA] rounded-[8px] gap-1 border border-[#E0E1F5] overflow-x-auto scrollbar-none font-poppins ${className}`}
    >
      {items.map((item) => {
        const isActive = activeId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            className={`
              flex items-center gap-1.5 rounded-[6px] font-semibold transition-all whitespace-nowrap cursor-pointer
              ${size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-xs'}
              ${
                isActive
                  ? 'bg-white text-[#1A1B24] shadow-[0_2px_6px_rgba(15,23,42,0.06)] border border-[#E0E1F5]'
                  : 'text-slate-600 hover:text-[#1A1B24] hover:bg-white/60'
              }
            `}
          >
            {item.icon && (
              <span className={isActive ? 'text-[#3760F8]' : 'text-slate-400'}>
                {item.icon}
              </span>
            )}
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={`px-1.5 py-0.2 rounded-[4px] text-[10px] font-poppins tabular-nums ${
                  isActive
                    ? 'bg-[#EEF2FF] text-[#3760F8] font-semibold'
                    : 'bg-slate-200/70 text-slate-500'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
