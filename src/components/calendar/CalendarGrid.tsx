'use client';

import { useMemo, useState, useCallback, useEffect, useRef } from 'react';

import { contractTextColor, fallbackVisitColor } from '@/lib/calendar-colors';
import type { Appointment } from '@/types';

interface CalendarGridProps {
  year: number;
  appointments: Appointment[];
  contractColors: ReadonlyMap<string, string>;
  filterContractId: string | null;
  holidays: ReadonlyMap<string, string>;
  onDayClick: (dateStr: string) => void;
  onHolidayClick: (dateStr: string, name: string) => void;
  onMoveAppointment?: (appointmentId: string, newDate: string, targetId?: string) => void;
  lastSwap?: {
    firstDay: string;
    secondDay: string;
    firstColor?: string;
    secondColor?: string;
    confirmedAt: number;
  };
}

const swapDuration = 550;
const landingDuration = 450;

function animateBetween(marker: HTMLElement, grid: DOMRect, from: DOMRect, to: DOMRect) {
  const startX = from.left + from.width / 2 - grid.left;
  const startY = from.top + from.height / 2 - grid.top;
  const endX = to.left + to.width / 2 - grid.left;
  const endY = to.top + to.height / 2 - grid.top;
  const dx = endX - startX;
  const dy = endY - startY;
  const distance = Math.hypot(dx, dy);
  const arc = distance ? Math.min(24, distance / 3) / distance : 0;

  return marker.animate(
    [
      { transform: `translate(${startX}px, ${startY}px)`, opacity: 0.9 },
      {
        transform: `translate(${(startX + endX) / 2 - dy * arc}px, ${(startY + endY) / 2 + dx * arc}px)`,
        opacity: 1,
        offset: 0.5,
      },
      { transform: `translate(${endX}px, ${endY}px)`, opacity: 0.9 },
    ],
    { duration: swapDuration, easing: 'ease-in-out' },
  );
}

const MONTHS = [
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

function getDaysInMonth(year: number, m: number) {
  return new Date(year, m + 1, 0).getDate();
}

function getFirstDayOfMonth(year: number, m: number) {
  return new Date(year, m, 1).getDay();
}

export default function CalendarGrid({
  year,
  appointments,
  contractColors,
  filterContractId,
  holidays,
  onDayClick,
  onHolidayClick,
  onMoveAppointment,
  lastSwap,
}: CalendarGridProps) {
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [dragFromDate, setDragFromDate] = useState<string | null>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const firstMarkerRef = useRef<HTMLSpanElement>(null);
  const secondMarkerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const calendar = calendarRef.current;
    if (
      !calendar ||
      !lastSwap ||
      performance.now() - lastSwap.confirmedAt > swapDuration + landingDuration
    ) {
      return;
    }

    const firstDay = calendar.querySelector<HTMLElement>(
      `[data-calendar-day="${lastSwap.firstDay}"]`,
    );
    const secondDay = calendar.querySelector<HTMLElement>(
      `[data-calendar-day="${lastSwap.secondDay}"]`,
    );
    if (!firstDay || !secondDay || !firstDay.animate) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animations = [firstDay, secondDay].map((cell) =>
      cell.animate(
        [
          { outline: '2px solid var(--foreground)', outlineOffset: '2px' },
          { outline: '2px solid var(--foreground)', outlineOffset: '2px', offset: 0.55 },
          { outline: '2px solid transparent', outlineOffset: '2px' },
        ],
        {
          duration: reducedMotion ? swapDuration + landingDuration : landingDuration,
          delay: reducedMotion ? 0 : swapDuration - 40,
        },
      ),
    );

    if (!reducedMotion && firstMarkerRef.current && secondMarkerRef.current) {
      const grid = calendar.getBoundingClientRect();
      const from = firstDay.getBoundingClientRect();
      const to = secondDay.getBoundingClientRect();
      animations.push(
        animateBetween(firstMarkerRef.current, grid, from, to),
        animateBetween(secondMarkerRef.current, grid, to, from),
      );
    }

    return () => animations.forEach((animation) => animation.cancel());
  }, [lastSwap]);
  // pre-computa maps pra não ficar fazendo find/filter em cada célula do calendário
  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const a of appointments) {
      const key = new Date(a.date).toISOString().split('T')[0];
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(a);
    }
    return map;
  }, [appointments]);

  // Quando há filtro, prioriza o apt do contrato filtrado mas mantém os outros visíveis (dimmed)
  // pra usuário enxergar ocupação real do dia ao mover visitas
  const getAppointment = (dateStr: string) => {
    const list = appointmentsByDate.get(dateStr);
    if (!list) return undefined;
    if (filterContractId) return list.find((a) => a.contractId === filterContractId) ?? list[0];
    return list[0];
  };

  const getAppointmentCount = (dateStr: string) => {
    return appointmentsByDate.get(dateStr)?.length ?? 0;
  };

  const handleDragStart = (e: React.DragEvent, apt: Appointment, dateStr: string) => {
    e.dataTransfer.setData('text/plain', apt.id);
    e.dataTransfer.effectAllowed = 'move';
    setDragFromDate(dateStr);
  };

  const canDrop = (dateStr: string) =>
    Boolean(
      onMoveAppointment && dragFromDate && dragFromDate !== dateStr && !holidays.has(dateStr),
    );

  const handleDragOver = (e: React.DragEvent, dateStr: string) => {
    if (!canDrop(dateStr)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverDate(dateStr);
  };

  const handleDragLeave = useCallback(() => {
    setDragOverDate(null);
  }, []);

  const finishDrag = () => {
    setDragFromDate(null);
    setDragOverDate(null);
  };

  const handleDrop = (e: React.DragEvent, dateStr: string, target?: Appointment) => {
    e.preventDefault();
    if (canDrop(dateStr)) {
      const aptId = e.dataTransfer.getData('text/plain');
      if (aptId) onMoveAppointment?.(aptId, dateStr, target?.id);
    }
    finishDrag();
  };

  return (
    <div
      ref={calendarRef}
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
        gap: '1.5rem',
        position: 'relative',
      }}
    >
      {MONTHS.map((monthStr, m) => {
        const daysInMonth = getDaysInMonth(year, m);
        const firstDay = getFirstDayOfMonth(year, m);
        const blanks = Array.from({ length: firstDay });
        const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

        return (
          <div
            key={m}
            className="glass-panel animate-fade-in"
            style={{ padding: '1.2rem', animationDelay: `${m * 0.05}s` }}
          >
            <h3
              style={{
                textAlign: 'center',
                marginBottom: '1rem',
                color: 'var(--primary)',
                fontSize: '1.1rem',
                fontWeight: '800',
                textTransform: 'uppercase',
                letterSpacing: '1px',
              }}
            >
              {monthStr}
            </h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                gap: '6px',
                textAlign: 'center',
                fontSize: '0.7rem',
                fontWeight: 800,
                color: 'var(--text-muted)',
                marginBottom: '10px',
              }}
            >
              <div style={{ color: 'var(--cal-sunday)' }}>D</div>
              <div>S</div>
              <div>T</div>
              <div>Q</div>
              <div>Q</div>
              <div>S</div>
              <div style={{ color: 'var(--cal-saturday)' }}>S</div>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                gap: '6px',
              }}
            >
              {blanks.map((_, i) => (
                <div key={`blank-${i}`} />
              ))}
              {days.map((d) => {
                const dateStr = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                const apt = getAppointment(dateStr);
                const aptCount = getAppointmentCount(dateStr);
                const holiday = holidays.get(dateStr);
                const draggable = !holiday && !!apt && !!onMoveAppointment;
                const isSdai = apt?.type === 'TESTE_SDAI';
                const contractColor = apt
                  ? (contractColors.get(apt.contractId ?? '') ?? fallbackVisitColor)
                  : undefined;
                const cellColor = holiday
                  ? 'var(--cal-holiday)'
                  : isSdai
                    ? 'var(--cal-test-fill)'
                    : (contractColor ?? 'var(--surface-input)');
                const textColor = holiday
                  ? '#000'
                  : isSdai
                    ? '#fff'
                    : contractColor
                      ? contractTextColor(contractColor)
                      : 'var(--text-muted)';
                const isDimmed =
                  !holiday && !!filterContractId && !!apt && apt.contractId !== filterContractId;

                const isDragTarget = dragOverDate === dateStr;

                return (
                  <button
                    key={d}
                    type="button"
                    data-calendar-day={dateStr}
                    draggable={draggable}
                    onClick={() =>
                      holiday ? onHolidayClick(dateStr, holiday) : onDayClick(dateStr)
                    }
                    onDragStart={
                      draggable && apt ? (e) => handleDragStart(e, apt, dateStr) : undefined
                    }
                    onDragEnd={finishDrag}
                    onDragOver={(e) => handleDragOver(e, dateStr)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, dateStr, apt)}
                    style={{
                      padding: '8px 0',
                      textAlign: 'center',
                      fontFamily: 'inherit',
                      fontSize: '0.85rem',
                      fontWeight: 800,
                      background: isDragTarget && !apt ? 'var(--primary-subtle)' : cellColor,
                      color: textColor,
                      borderRadius: '6px',
                      cursor: draggable ? 'grab' : 'pointer',
                      border: isDragTarget
                        ? '2px dashed var(--primary)'
                        : apt
                          ? 'none'
                          : '1px solid rgba(255,255,255,0.03)',
                      transition: 'var(--transition-fast)',
                      opacity: isDimmed ? 0.3 : 1,
                      height: '42px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      position: 'relative',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-4px) scale(1.1)';
                      e.currentTarget.style.zIndex = '10';
                      if (!apt) e.currentTarget.style.borderColor = 'var(--primary)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'translateY(0) scale(1)';
                      e.currentTarget.style.zIndex = '1';
                      if (!apt && !isDragTarget)
                        e.currentTarget.style.borderColor = 'rgba(255,255,255,0.03)';
                    }}
                    title={
                      holiday ??
                      (apt
                        ? `${apt.client?.name}: ${apt.type}${aptCount > 1 ? ` (+${aptCount - 1} mais)` : ''}`
                        : undefined)
                    }
                    aria-label={holiday ? `${d} de ${monthStr}: ${holiday}` : undefined}
                    aria-haspopup={holiday ? 'dialog' : undefined}
                  >
                    {d}
                    {isSdai ? (
                      <>
                        <span className="calendar-sdai-label">SDAI</span>
                        <span
                          className="calendar-sdai-contract"
                          style={{ background: contractColor }}
                          aria-hidden="true"
                        />
                      </>
                    ) : (
                      apt && (
                        <span
                          aria-hidden="true"
                          style={{
                            width: '4px',
                            height: '4px',
                            borderRadius: '50%',
                            background: holiday ? contractColor : textColor,
                            marginTop: '2px',
                          }}
                        />
                      )
                    )}
                    {aptCount > 1 && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '2px',
                          right: '3px',
                          fontSize: '0.55rem',
                          fontWeight: 900,
                          lineHeight: 1,
                          color: textColor,
                        }}
                      >
                        +{aptCount - 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <span
        ref={firstMarkerRef}
        className="calendar-swap-marker"
        style={{ background: lastSwap?.firstColor }}
        aria-hidden="true"
      />
      <span
        ref={secondMarkerRef}
        className="calendar-swap-marker"
        style={{ background: lastSwap?.secondColor }}
        aria-hidden="true"
      />
    </div>
  );
}
