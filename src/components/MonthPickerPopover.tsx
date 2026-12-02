import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatMonthLabel, getCurrentMonthKeyClient } from '../utils/format.ts';

interface MonthPickerTriggerProps {
  monthKey: string;
  onChangeMonth: (nextMonthKey: string) => void;
  minMonth?: string;
  maxMonth?: string;
  variant?: 'sidebar' | 'header' | 'field';
  className?: string;
}

const MONTHS_SHORT = [
  'Janv.',
  'Févr.',
  'Mars',
  'Avr.',
  'Mai',
  'Juin',
  'Juil.',
  'Août',
  'Sept.',
  'Oct.',
  'Nov.',
  'Déc.',
];

export function MonthPickerTrigger({
  monthKey,
  onChangeMonth,
  minMonth,
  maxMonth,
  variant = 'sidebar',
  className = '',
}: MonthPickerTriggerProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const currentRealMonth = getCurrentMonthKeyClient();

  const effectiveMinMonth = useMemo(() => {
    const raw = minMonth && /^\d{4}-\d{2}$/.test(minMonth) ? minMonth : currentRealMonth;
    return raw;
  }, [minMonth, currentRealMonth]);

  const effectiveMaxMonth = useMemo(() => {
    const fallbackMax = `${Number(currentRealMonth.slice(0, 4)) + 1}-12`;
    const raw = maxMonth && /^\d{4}-\d{2}$/.test(maxMonth) ? maxMonth : fallbackMax;
    return raw < effectiveMinMonth ? effectiveMinMonth : raw;
  }, [maxMonth, currentRealMonth, effectiveMinMonth]);

  const minYear = Number(effectiveMinMonth.slice(0, 4));
  const maxYear = Number(effectiveMaxMonth.slice(0, 4));

  const clampYear = useCallback(
    (y: number) => Math.max(minYear, Math.min(maxYear, y)),
    [minYear, maxYear]
  );

  const clampMonthKey = useCallback(
    (mk: string) => {
      if (mk < effectiveMinMonth) return effectiveMinMonth;
      if (mk > effectiveMaxMonth) return effectiveMaxMonth;
      return mk;
    },
    [effectiveMinMonth, effectiveMaxMonth]
  );

  const [browseYear, setBrowseYear] = useState<number>(() =>
    clampYear(Number(monthKey.slice(0, 4)) || new Date().getFullYear())
  );

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const activeYear = Number(monthKey.slice(0, 4));
  const activeMonthNum = Number(monthKey.slice(5, 7));

  const yearOptions = useMemo(() => {
    const list: number[] = [];
    for (let y = minYear; y <= maxYear; y += 1) {
      list.push(y);
    }
    return list;
  }, [minYear, maxYear]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popupWidth = 264;
    const popupHeight = 276;

    let left = variant === 'sidebar' ? rect.left + rect.width / 2 - popupWidth / 2 : rect.left;
    left = Math.max(12, Math.min(left, window.innerWidth - popupWidth - 12));

    let top = rect.bottom + 8;
    if (top + popupHeight > window.innerHeight - 12) {
      top = Math.max(12, rect.top - popupHeight - 8);
    }

    setCoords({ top, left });
  }, [variant]);

  function handleToggle() {
    if (!open) {
      setBrowseYear(clampYear(Number(monthKey.slice(0, 4)) || new Date().getFullYear()));
      updatePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  }

  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    function handleViewportChange() {
      updatePosition();
    }

    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, updatePosition]);

  function handleSelectMonth(monthIndexZeroBased: number) {
    const mm = String(monthIndexZeroBased + 1).padStart(2, '0');
    const nextKey = `${browseYear}-${mm}`;
    if (nextKey < effectiveMinMonth || nextKey > effectiveMaxMonth) return;
    onChangeMonth(nextKey);
    setOpen(false);
  }

  const canSelectCurrentMonth =
    currentRealMonth >= effectiveMinMonth && currentRealMonth <= effectiveMaxMonth;

  const triggerClass =
    variant === 'sidebar'
      ? `inline-flex items-center justify-center gap-1.5 px-2 py-1 text-xs font-semibold text-slate-900 hover:bg-white rounded-md transition-colors whitespace-nowrap min-w-0 ${className}`
      : variant === 'field'
      ? `inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 hover:bg-white hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap ${className}`
      : `inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap ${className}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Choisir un mois et une année"
        className={triggerClass}
      >
        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span>{formatMonthLabel(monthKey)}</span>
      </button>

      {open && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-modal="false"
          aria-label="Sélectionner le mois et l'année"
          style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
          className="fixed z-[70] w-[264px] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 space-y-3"
        >
          {/* Year Header */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <button
              type="button"
              disabled={browseYear <= minYear}
              onClick={() => setBrowseYear((y) => Math.max(minYear, y - 1))}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-600"
              aria-label="Année précédente"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <select
              value={clampYear(browseYear)}
              onChange={(e) => setBrowseYear(clampYear(Number(e.target.value)))}
              aria-label="Choisir l'année"
              className="px-2.5 py-1 text-sm font-semibold font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-slate-900 cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={browseYear >= maxYear}
              onClick={() => setBrowseYear((y) => Math.min(maxYear, y + 1))}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-600"
              aria-label="Année suivante"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* 3x4 Month Grid */}
          <div className="grid grid-cols-3 gap-1.5">
            {MONTHS_SHORT.map((label, idx) => {
              const monthNum = idx + 1;
              const candidateKey = `${browseYear}-${String(monthNum).padStart(2, '0')}`;
              const isSelected = browseYear === activeYear && monthNum === activeMonthNum;
              const isCurrentReal = candidateKey === currentRealMonth;
              const isDisabled =
                candidateKey < effectiveMinMonth || candidateKey > effectiveMaxMonth;

              return (
                <button
                  key={label}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => handleSelectMonth(idx)}
                  className={`py-2 px-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    isDisabled
                      ? 'text-slate-300 cursor-not-allowed'
                      : isSelected
                      ? 'bg-slate-900 text-white font-semibold'
                      : isCurrentReal
                      ? 'border border-slate-300 text-slate-900 hover:bg-slate-100'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Footer Quick Action */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!canSelectCurrentMonth}
              onClick={() => {
                onChangeMonth(clampMonthKey(currentRealMonth));
                setOpen(false);
              }}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline disabled:text-slate-300 disabled:no-underline disabled:cursor-not-allowed"
            >
              Mois en cours
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2.5 py-1 text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </>
  );
}
