'use client';

import React, { useState, useRef, useEffect, useMemo, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label?: string;
  error?: string;
  options?: SelectOption[];
  leftIcon?: React.ReactNode;
  selectSize?: 'sm' | 'md';
  placeholder?: string;
  wrapperClassName?: string;
  onValueChange?: (value: string) => void;
}

function extractOptionsFromChildren(nodes: React.ReactNode, acc: SelectOption[] = []): SelectOption[] {
  React.Children.forEach(nodes, (child) => {
    if (!child || typeof child === 'boolean') return;
    if (Array.isArray(child)) {
      extractOptionsFromChildren(child, acc);
      return;
    }
    if (React.isValidElement(child)) {
      if (child.type === React.Fragment) {
        extractOptionsFromChildren((child.props as any)?.children, acc);
        return;
      }
      const p: any = child.props || {};
      if (p.value !== undefined || child.type === 'option') {
        const rawLabel = Array.isArray(p.children)
          ? p.children.map((c: any) => (c == null || typeof c === 'boolean' ? '' : String(c))).join('')
          : p.children ?? p.value ?? '';
        acc.push({
          value: String(p.value ?? ''),
          label: String(rawLabel),
          disabled: Boolean(p.disabled),
        });
      }
    }
  });
  return acc;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      error,
      options,
      leftIcon,
      selectSize = 'md',
      className = '',
      wrapperClassName = 'w-full',
      children,
      id,
      value,
      defaultValue,
      onChange,
      onValueChange,
      disabled,
      placeholder = 'Select option...',
      ...props
    },
    ref
  ) => {
    const [isOpen, setIsOpen] = useState(false);
    const [menuPos, setMenuPos] = useState<{
      top?: number;
      bottom?: number;
      left: number;
      width: number;
      maxHeight: number;
    } | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    const parsedOptions: SelectOption[] = useMemo(() => {
      if (options && options.length > 0) return options;
      if (!children) return [];
      return extractOptionsFromChildren(children);
    }, [options, children]);

    const currentValue = value !== undefined ? String(value) : defaultValue !== undefined ? String(defaultValue) : '';
    const selectedOption = parsedOptions.find((opt) => opt.value === currentValue);
    const displayLabel = selectedOption ? selectedOption.label : placeholder;

    const updateMenuPosition = () => {
      if (!triggerRef.current || typeof window === 'undefined') return;
      const rect = triggerRef.current.getBoundingClientRect();
      const gap = 6;
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
      const maxWidth = window.innerWidth - 16;
      const width = Math.min(Math.max(rect.width, 140), maxWidth);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);

      if (openUp) {
        setMenuPos({
          bottom: window.innerHeight - rect.top + gap,
          left,
          width,
          maxHeight: Math.min(260, Math.max(120, spaceAbove - gap)),
        });
      } else {
        setMenuPos({
          top: rect.bottom + gap,
          left,
          width,
          maxHeight: Math.min(260, Math.max(120, spaceBelow - gap)),
        });
      }
    };

    const toggleOpen = () => {
      if (disabled) return;
      if (!isOpen) {
        updateMenuPosition();
        setIsOpen(true);
      } else {
        setIsOpen(false);
      }
    };

    useEffect(() => {
      if (!isOpen) return;

      const handleOutsideClick = (event: MouseEvent) => {
        const target = event.target as Node;
        const inTrigger = containerRef.current?.contains(target);
        const inMenu = menuRef.current?.contains(target);
        if (!inTrigger && !inMenu) {
          setIsOpen(false);
        }
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          setIsOpen(false);
        }
      };

      const handleReposition = (event: Event) => {
        if (event.type === 'scroll' && menuRef.current?.contains(event.target as Node)) {
          return;
        }
        updateMenuPosition();
      };

      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
      window.addEventListener('resize', handleReposition);
      window.addEventListener('scroll', handleReposition, true);
      return () => {
        document.removeEventListener('mousedown', handleOutsideClick);
        document.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('resize', handleReposition);
        window.removeEventListener('scroll', handleReposition, true);
      };
    }, [isOpen]);

    const handleSelect = (opt: SelectOption) => {
      if (opt.disabled) return;
      setIsOpen(false);

      if (onValueChange) {
        onValueChange(opt.value);
      }

      if (onChange) {
        const syntheticEvent = {
          target: { value: opt.value, name: props.name || '' },
          currentTarget: { value: opt.value, name: props.name || '' },
        } as unknown as React.ChangeEvent<HTMLSelectElement>;

        onChange(syntheticEvent);
      }
    };

    const sizeClasses =
      selectSize === 'sm'
        ? 'py-1.5 text-xs pl-3 pr-8 min-h-[36px]'
        : 'py-2 text-xs pl-3.5 pr-9 min-h-[40px]';

    const paddingWithLeftIcon = leftIcon ? (selectSize === 'sm' ? 'pl-8' : 'pl-9') : '';

    return (
      <div ref={containerRef} className={`${wrapperClassName} space-y-1.5 relative font-poppins`}>
        {label && (
          <label className="block text-xs font-semibold text-slate-700 tracking-tight">
            {label}
          </label>
        )}

        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          onClick={toggleOpen}
          className={`
            w-full relative flex items-center justify-between rounded-[8px] font-poppins font-medium text-[#1A1B24] bg-white
            border transition-all duration-150 cursor-pointer shadow-[0_1px_3px_rgba(15,23,42,0.04)] text-left
            hover:border-[#C7D2FE] hover:bg-[#F7F8FC]
            focus:outline-none focus:ring-2 focus:ring-[#3760F8]/20 focus:border-[#3760F8]
            disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-[#F7F8FC]
            ${isOpen ? 'border-[#3760F8] ring-2 ring-[#3760F8]/20 bg-[#F7F8FC]' : error ? 'border-rose-300' : 'border-[#E0E1F5]'}
            ${sizeClasses}
            ${paddingWithLeftIcon}
            ${className}
          `}
        >
          {leftIcon && (
            <span className="absolute left-3 pointer-events-none text-slate-400 flex items-center justify-center">
              {leftIcon}
            </span>
          )}

          <span className="truncate block font-semibold text-[#1A1B24]">
            {displayLabel}
          </span>

          <span
            className={`absolute right-3 pointer-events-none text-slate-400 flex items-center justify-center transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-[#3760F8]' : ''
            }`}
          >
            <ChevronDown className="w-3.5 h-3.5 stroke-[2.2]" />
          </span>
        </button>

        {isOpen &&
          menuPos &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              role="listbox"
              style={{
                position: 'fixed',
                top: menuPos.top,
                bottom: menuPos.bottom,
                left: menuPos.left,
                width: menuPos.width,
                maxHeight: menuPos.maxHeight,
              }}
              className="z-[9999] bg-white rounded-[8px] border border-[#E0E1F5] shadow-[0_12px_32px_-4px_rgba(15,23,42,0.16),0_4px_12px_-2px_rgba(55,96,248,0.08)] overflow-y-auto p-1 font-poppins"
            >
              {parsedOptions.length === 0 ? (
                <div className="px-3 py-2 text-xs text-slate-400 italic">No options available</div>
              ) : (
                parsedOptions.map((opt) => {
                  const isSelected = opt.value === currentValue;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onClick={() => handleSelect(opt)}
                      className={`
                        w-full text-left px-3 py-2 rounded-[6px] text-xs font-poppins flex items-center justify-between gap-2 transition-colors
                        ${
                          isSelected
                            ? 'bg-[#EEF2FF] text-[#3760F8] font-semibold'
                            : 'text-[#444655] font-medium hover:bg-[#F7F8FC] hover:text-[#1A1B24]'
                        }
                        ${opt.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
                      `}
                    >
                      <span className="flex items-center gap-2 truncate">
                        {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                        <span className="truncate">{opt.label}</span>
                      </span>

                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#3760F8] shrink-0 stroke-[2.5]" />
                      )}
                    </button>
                  );
                })
              )}
            </div>,
            document.body
          )}

        {/* Hidden select to preserve form submission & ref compatibility */}
        <select
          ref={ref}
          id={id}
          value={currentValue}
          onChange={onChange}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          {...props}
        >
          {parsedOptions.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </select>

        {error && <p className="text-[11px] font-medium text-rose-600">{error}</p>}
      </div>
    );
  }
);

Select.displayName = 'Select';
