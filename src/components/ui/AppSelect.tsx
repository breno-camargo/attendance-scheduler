'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import styles from './app-select.module.css';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface AppSelectProps {
  id?: string;
  label?: string;
  ariaLabel?: string;
  value: string;
  options: SelectOption[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  compact?: boolean;
  centerValue?: boolean;
  revealMenuOnOpen?: boolean;
  className?: string;
  style?: React.CSSProperties;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function AppSelect({
  id,
  label,
  ariaLabel,
  value,
  options,
  onValueChange,
  disabled = false,
  searchable = false,
  searchPlaceholder = 'Buscar...',
  compact = false,
  centerValue = false,
  revealMenuOnOpen = false,
  className,
  style,
  open: controlledOpen,
  onOpenChange,
}: AppSelectProps) {
  const generatedId = useId();
  const selectId = id ?? `select-${generatedId.replace(/:/g, '')}`;
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const [query, setQuery] = useState('');
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 260 });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const setOpen = useCallback(
    (next: boolean) => {
      if (onOpenChange) onOpenChange(next);
      else setLocalOpen(next);
    },
    [onOpenChange],
  );
  const selected = options.find((option) => option.value === value);
  const visible = options.filter((option) =>
    option.label.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')),
  );

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuPosition({
        top: rect.bottom + 6,
        left: rect.left,
        width: rect.width,
        maxHeight: Math.max(110, window.innerHeight - rect.bottom - 16),
      });
    };
    updatePosition();
    if (revealMenuOnOpen) {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) {
        const desiredHeight = Math.min(380, options.length * 40 + (searchable ? 52 : 10));
        const availableHeight = window.innerHeight - rect.bottom - 16;
        if (desiredHeight > availableHeight) {
          const panelTop = rootRef.current?.closest('section')?.getBoundingClientRect().top;
          const topbarBottom =
            document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
          const maxScroll =
            panelTop === undefined ? Infinity : Math.max(0, panelTop - topbarBottom - 10);
          window.scrollBy({
            top: Math.min(Math.ceil(desiredHeight - availableHeight), maxScroll),
            behavior: 'smooth',
          });
        }
      }
    }
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, options.length, revealMenuOnOpen, searchable]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, setOpen]);

  useEffect(() => {
    if (open && searchable) searchRef.current?.focus({ preventScroll: true });
    if (open && !searchable) {
      const selectedOption = menuRef.current?.querySelector<HTMLButtonElement>(
        'button[aria-selected="true"]:not(:disabled)',
      );
      (
        selectedOption ?? menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      )?.focus({ preventScroll: true });
    }
    if (!open) setQuery(''); // eslint-disable-line react-hooks/set-state-in-effect -- reinicia busca ao fechar
  }, [open, searchable]);

  const choose = (nextValue: string) => {
    onValueChange(nextValue);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  return (
    <div ref={rootRef} className={`${styles.root} ${className ?? ''}`} style={style}>
      {label && (
        <span id={`${selectId}-label`} className={styles.label}>
          {label}
        </span>
      )}
      <button
        id={selectId}
        ref={triggerRef}
        type="button"
        className={`${styles.trigger} ${compact ? styles.compact : ''} ${centerValue ? styles.centerValue : ''}`}
        aria-label={ariaLabel ?? (label ? undefined : selected?.label)}
        aria-labelledby={label ? `${selectId}-label ${selectId}-value` : undefined}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? `${selectId}-options` : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span id={`${selectId}-value`} className={styles.value}>
          {selected?.label ?? value}
        </span>
        <svg className={styles.chevron} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="m6 9 6 6 6-6"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            data-app-select-menu
            id={`${selectId}-options`}
            className={styles.menu}
            onKeyDown={(event) => {
              if (event.key === 'Tab') {
                event.preventDefault();
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
                return;
              }
              if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const buttons = Array.from(
                menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
              );
              if (buttons.length === 0) return;
              const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? buttons.length - 1
                    : event.key === 'ArrowUp'
                      ? index <= 0
                        ? buttons.length - 1
                        : index - 1
                      : (index + 1) % buttons.length;
              buttons[next]?.focus();
            }}
            style={{
              top: menuPosition.top,
              left: menuPosition.left,
              width: menuPosition.width,
              maxHeight: menuPosition.maxHeight,
            }}
          >
            {searchable && (
              <input
                ref={searchRef}
                type="search"
                className={styles.search}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            )}
            <div
              className={styles.options}
              role="listbox"
              aria-label={ariaLabel ?? label ?? 'Opções'}
            >
              {visible.length === 0 && <p className={styles.empty}>Nenhuma opção encontrada.</p>}
              {visible.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={value === option.value}
                  className={styles.option}
                  disabled={option.disabled}
                  onClick={() => choose(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
