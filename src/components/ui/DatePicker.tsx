'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import AppSelect from './AppSelect';
import styles from './date-picker.module.css';

const months = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
const weekdays = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

interface DatePickerProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  initialYear?: number;
}

function dateParts(value: string, fallbackYear: number) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) return { year: Number(match[1]), month: Number(match[2]) - 1 };
  return { year: fallbackYear, month: new Date().getMonth() };
}

export default function DatePicker({ id, label, value, onChange, initialYear }: DatePickerProps) {
  const generatedId = useId();
  const fieldId = id ?? `date-${generatedId.replace(/:/g, '')}`;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => dateParts(value, initialYear ?? new Date().getFullYear()));
  const [position, setPosition] = useState({ top: 0, left: 0, width: 304 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(304, window.innerWidth - 24);
      const height = 348;
      setPosition({
        top:
          rect.bottom + height + 8 > window.innerHeight
            ? Math.max(8, rect.top - height - 8)
            : rect.bottom + 8,
        left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
        width,
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target) &&
        !(target instanceof Element && target.closest('[data-app-select-menu]'))
      )
        setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[data-app-select-menu]')) {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const moveMonth = (offset: number) => {
    setView((current) => {
      const next = new Date(current.year, current.month + offset, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };
  const firstWeekday = new Date(view.year, view.month, 1).getDay();
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const cells = Array.from(
    { length: firstWeekday + daysInMonth },
    (_, index) => index - firstWeekday + 1,
  );
  const displayValue = value ? value.split('-').reverse().join('/') : 'Selecione uma data';

  return (
    <div className={styles.field}>
      <label htmlFor={fieldId} className="form-label">
        {label}
      </label>
      <button
        id={fieldId}
        ref={triggerRef}
        type="button"
        className={`${styles.trigger} ${value ? '' : styles.placeholder}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open) setView(dateParts(value, initialYear ?? new Date().getFullYear()));
          setOpen(!open);
        }}
      >
        <span>{displayValue}</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
          <path d="M7 3v4m10-4v4M3 10h18" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            data-date-picker-menu
            className={styles.popover}
            role="dialog"
            aria-label={`Escolher ${label.toLowerCase()}`}
            style={position}
          >
            <div className={styles.header}>
              <button
                type="button"
                className={styles.nav}
                aria-label="Mês anterior"
                onClick={() => moveMonth(-1)}
              >
                ‹
              </button>
              <div className={styles.monthYear}>
                <AppSelect
                  ariaLabel="Mês"
                  value={String(view.month)}
                  onValueChange={(next) => setView({ ...view, month: Number(next) })}
                  options={months.map((month, index) => ({ value: String(index), label: month }))}
                  compact
                />
                <AppSelect
                  ariaLabel="Ano"
                  value={String(view.year)}
                  onValueChange={(next) => setView({ ...view, year: Number(next) })}
                  options={Array.from({ length: 101 }, (_, index) => 2020 + index).map((year) => ({
                    value: String(year),
                    label: String(year),
                  }))}
                  compact
                  searchable
                  searchPlaceholder="Buscar ano..."
                />
              </div>
              <button
                type="button"
                className={styles.nav}
                aria-label="Próximo mês"
                onClick={() => moveMonth(1)}
              >
                ›
              </button>
            </div>
            <div className={styles.grid}>
              {weekdays.map((day, index) => (
                <span key={index} className={styles.weekday}>
                  {day}
                </span>
              ))}
              {cells.map((day, index) =>
                day < 1 ? (
                  <span key={`empty-${index}`} />
                ) : (
                  <button
                    key={day}
                    type="button"
                    className={`${styles.day} ${value === `${view.year}-${String(view.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` ? styles.selected : ''}`}
                    aria-label={`${day} de ${months[view.month]} de ${view.year}`}
                    onClick={() => {
                      onChange(
                        `${view.year}-${String(view.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
                      );
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                  >
                    {day}
                  </button>
                ),
              )}
            </div>
            <div className={styles.footer}>
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                Limpar
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  onChange(
                    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
                  );
                  setOpen(false);
                }}
              >
                Hoje
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
