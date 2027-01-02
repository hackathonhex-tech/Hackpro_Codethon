import React from 'react';

type Color = 'blue' | 'primary' | 'neon' | 'green' | 'yellow' | 'red' | 'gray' | 'purple' | 'orange';

interface BadgeProps {
  children: React.ReactNode;
  color?: Color;
  className?: string;
  dot?: boolean;
}

const colorMap: Record<Color, string> = {
  primary: 'bg-[#EEF2FF]/90 text-[#3760F8]',
  blue: 'bg-[#EEF2FF]/90 text-[#3760F8]',
  neon: 'bg-slate-100/90 text-slate-700 font-semibold',
  green: 'bg-emerald-50/80 text-emerald-700',
  yellow: 'bg-amber-50/80 text-amber-700',
  red: 'bg-rose-50/80 text-rose-600',
  gray: 'bg-slate-100/80 text-slate-600',
  purple: 'bg-indigo-50/80 text-indigo-700',
  orange: 'bg-amber-50/80 text-amber-700',
};

const dotColorMap: Record<Color, string> = {
  primary: 'bg-[#3760F8]',
  blue: 'bg-[#3760F8]',
  neon: 'bg-slate-500',
  green: 'bg-emerald-600',
  yellow: 'bg-amber-600',
  red: 'bg-rose-600',
  gray: 'bg-slate-400',
  purple: 'bg-indigo-600',
  orange: 'bg-amber-600',
};

export function Badge({ children, color = 'gray', className = '', dot = false }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11px] font-semibold font-poppins tabular-nums tracking-tight ${colorMap[color]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${dotColorMap[color]}`} />}
      {children}
    </span>
  );
}
