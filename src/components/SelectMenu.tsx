import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface SelectMenuOption {
  value: string;
  label: string;
}

interface SelectMenuProps {
  id?: string;
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  className?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
}

/**
 * Accessible custom dropdown rendered in DOM so option typography, row height,
 * spacing, and optional search input stay large and crisp on every browser & OS.
 */
export function SelectMenu({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = 'Select…',
  searchable = false,
  searchPlaceholder = 'Search options…',
  className = '',
  buttonClassName = '',
  align = 'left',
}: SelectMenuProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const selected = options.find((opt) => opt.value === value) ?? null;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.label.toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const selectedIdx = filteredOptions.findIndex((o) => o.value === value);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
    if (searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open, searchable]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => (filteredOptions.length ? (idx + 1) % filteredOptions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) =>
        filteredOptions.length ? (idx - 1 + filteredOptions.length) % filteredOptions.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) handleSelect(target.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative min-w-0 ${className}`}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={`tg-input flex cursor-pointer items-center justify-between gap-2 text-left font-medium ${
          open ? 'border-[#C2410C] ring-2 ring-[#C2410C]/15' : ''
        } ${buttonClassName}`}
      >
        <span className="min-w-0 flex-1 truncate text-[#1C1917]">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-5 w-5 shrink-0 text-[#57534E] transition-transform duration-150 ${
            open ? 'rotate-180 text-[#C2410C]' : ''
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute top-full z-50 mt-1.5 min-w-full w-max max-w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-[#D6CFC2] bg-white shadow-[0_12px_28px_rgba(28,25,23,0.14)] ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {searchable && (
            <div className="border-b border-[#E6E0D5] bg-[#FAF8F4] p-2.5">
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5E5852]"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="min-h-[44px] w-full rounded-md border border-[#D6CFC2] bg-white pl-9 pr-3 text-base text-[#1C1917] placeholder:text-[#5E5852] focus:border-[#C2410C] focus:outline-none"
                />
              </div>
            </div>
          )}
          <ul
            id={listboxId}
            role="listbox"
            className="max-h-96 overflow-y-auto overscroll-contain p-1.5"
          >
            {filteredOptions.length === 0 ? (
              <li className="px-4 py-3 text-base text-[#5E5852]">No matching options</li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <li key={opt.value} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={`flex min-h-[46px] w-full items-center justify-between gap-3 rounded-md px-3.5 py-2.5 text-left text-base leading-snug transition-colors duration-100 ${
                        isSelected
                          ? 'bg-[#FFF1EB] font-semibold text-[#9A3412]'
                          : isActive
                          ? 'bg-[#F2EFE9] font-medium text-[#1C1917]'
                          : 'font-medium text-[#1C1917] hover:bg-[#F2EFE9]'
                      }`}
                    >
                      <span className="min-w-0 flex-1 whitespace-normal break-words">
                        {opt.label}
                      </span>
                      {isSelected && (
                        <Check aria-hidden="true" className="h-5 w-5 shrink-0 text-[#C2410C]" />
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
