'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';

import type { SchedulePreviewData } from '@/types';

interface SchedulePreviewModalProps {
  isOpen: boolean;
  preview: SchedulePreviewData | null;
  year: number;
  // Anos em que o técnico já tem agenda (asc), para explicar a retenção.
  existingYears: number[];
  loading: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

const MONTH_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const metricCardStyle: React.CSSProperties = {
  flex: 1,
  minWidth: '105px',
  padding: '0.75rem',
  borderRadius: '8px',
  background: 'var(--input-bg)',
  border: '1px solid var(--border)',
  textAlign: 'center',
};

const metricLabelStyle: React.CSSProperties = {
  fontSize: '0.7rem',
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '1px',
  marginBottom: '0.25rem',
};

const metricValueStyle: React.CSSProperties = {
  fontSize: '1.35rem',
  fontWeight: 800,
  color: 'var(--foreground)',
};

export default function SchedulePreviewModal({
  isOpen,
  preview,
  year,
  existingYears,
  loading,
  onConfirm,
  onClose,
}: SchedulePreviewModalProps) {
  useEffect(() => {
    if (!isOpen || loading) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen || typeof document === 'undefined' || !preview) return null;

  const futureYears = existingYears.filter((y) => y > year);
  const isDestructive = preview.existingCount > 0 || preview.pastAppointmentsCount > 0;
  const delta = preview.count - preview.existingCount;
  const deltaLabel = delta > 0 ? `+${delta}` : String(delta);

  const primaryMessage = isDestructive
    ? `Substituição de agenda: ${preview.existingCount} → ${preview.count} (${deltaLabel})`
    : 'Nenhum atendimento deste ano será substituído.';

  const pastYearsNote =
    preview.pastAppointmentsCount > 0
      ? `${preview.pastAppointmentsCount} atendimento(s) deste técnico anteriores a ${year} serão excluídos. Os PDFs antigos deixarão de mostrar essas visitas.`
      : null;
  const futureYearsNote =
    futureYears.length > 0 ? `Agendas futuras (${futureYears.join(', ')}) serão mantidas.` : null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.95)',
        zIndex: 99999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backdropFilter: 'blur(10px)',
        padding: '1rem',
      }}
      role="presentation"
    >
      <div
        className="glass-panel animate-fade-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-modal-title"
        style={{
          width: '100%',
          maxWidth: '600px',
          padding: 0,
          border: '1px solid var(--primary)',
          height: '88vh',
          maxHeight: '88vh',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: '1.25rem 1.5rem 0.9rem',
            borderBottom: '1px solid var(--primary-border-subtle)',
            flexShrink: 0,
          }}
        >
          <h3
            id="preview-modal-title"
            style={{ marginBottom: '0.25rem', fontSize: '1.35rem', fontWeight: 800 }}
          >
            Prévia da agenda {year}
          </h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem', margin: 0 }}>
            Revise o impacto antes de confirmar. Nada é gravado até você clicar em confirmar.
          </p>
        </div>

        <div style={{ padding: '1rem 1.5rem', overflowY: 'auto', flex: 1, minHeight: 0 }}>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
            <div style={metricCardStyle}>
              <div style={metricLabelStyle}>Total</div>
              <div style={metricValueStyle}>{preview.count}</div>
            </div>
            <div style={metricCardStyle}>
              <div style={metricLabelStyle}>Contratos</div>
              <div style={metricValueStyle}>{preview.contractCount}</div>
            </div>
            <div style={metricCardStyle}>
              <div style={metricLabelStyle}>Visitas</div>
              <div style={metricValueStyle}>{preview.byType.VISITA_TECNICA}</div>
            </div>
            <div style={metricCardStyle}>
              <div style={metricLabelStyle}>Testes SDAI</div>
              <div style={metricValueStyle}>{preview.byType.TESTE_SDAI}</div>
            </div>
          </div>

          <div
            style={{
              padding: '0.75rem 0.85rem',
              borderRadius: '8px',
              background: isDestructive ? 'rgba(234, 88, 12, 0.12)' : 'rgba(34, 197, 94, 0.12)',
              border: `1px solid ${isDestructive ? '#ea580c' : '#22c55e'}`,
              marginBottom: '1rem',
              fontSize: '0.86rem',
              lineHeight: 1.35,
            }}
          >
            <div>{primaryMessage}</div>
            {pastYearsNote && (
              <div style={{ marginTop: '0.4rem', fontWeight: 700, color: '#f97316' }}>
                {pastYearsNote}
              </div>
            )}
            {futureYearsNote && (
              <div style={{ marginTop: '0.4rem', color: 'var(--text-muted)' }}>
                {futureYearsNote}
              </div>
            )}
          </div>

          {preview.warnings.length > 0 && (
            <div style={{ marginBottom: '1.5rem' }}>
              <div
                style={{
                  fontSize: '0.75rem',
                  color: 'var(--text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '1px',
                  marginBottom: '0.5rem',
                }}
              >
                Alertas
              </div>
              <ul
                style={{
                  margin: 0,
                  padding: 0,
                  listStyle: 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.4rem',
                }}
              >
                {preview.warnings.slice(0, 5).map((w, i) => {
                  // Tooltip leve pra debug — inclui o code e campos opcionais
                  // quando presentes (Tier B). Nada de UI fancy.
                  const debugParts: string[] = [w.code];
                  if (w.date) debugParts.push(`date: ${w.date}`);
                  if (typeof w.month === 'number') debugParts.push(`month: ${w.month}`);
                  if (typeof w.missingCount === 'number') {
                    debugParts.push(`missingCount: ${w.missingCount}`);
                  }
                  return (
                    <li
                      key={`${w.contractId}-${w.code}-${i}`}
                      title={debugParts.join(' | ')}
                      style={{
                        padding: '0.6rem 0.8rem',
                        borderRadius: '6px',
                        background: 'rgba(234, 179, 8, 0.08)',
                        border: '1px solid rgba(234, 179, 8, 0.3)',
                        fontSize: '0.85rem',
                        lineHeight: 1.4,
                        display: 'flex',
                        gap: '0.5rem',
                      }}
                    >
                      <span aria-hidden style={{ opacity: 0.9 }}>
                        ⚠️
                      </span>
                      <span>
                        {w.clientName && (
                          <strong style={{ marginRight: '0.35rem' }}>{w.clientName}:</strong>
                        )}
                        {w.message}
                      </span>
                    </li>
                  );
                })}
                {preview.warnings.length > 5 && (
                  <li
                    style={{
                      fontSize: '0.8rem',
                      color: 'var(--text-muted)',
                      paddingLeft: '0.2rem',
                    }}
                  >
                    +{preview.warnings.length - 5} alerta
                    {preview.warnings.length - 5 === 1 ? '' : 's'}
                  </li>
                )}
              </ul>
            </div>
          )}

          <div style={{ marginBottom: '1.5rem' }}>
            <div
              style={{
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '1px',
                marginBottom: '0.5rem',
              }}
            >
              Distribuição por mês
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(6, 1fr)',
                gap: '0.5rem',
              }}
            >
              {MONTH_LABELS.map((label, month) => {
                const counts = preview.byMonth[month] ?? { VISITA_TECNICA: 0, TESTE_SDAI: 0 };
                const total = counts.VISITA_TECNICA + counts.TESTE_SDAI;
                return (
                  <div
                    key={month}
                    style={{
                      padding: '0.5rem',
                      borderRadius: '6px',
                      background: total > 0 ? 'var(--input-bg)' : 'transparent',
                      border: '1px solid var(--border)',
                      textAlign: 'center',
                      fontSize: '0.75rem',
                    }}
                  >
                    <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{label}</div>
                    <div style={{ color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                      {counts.VISITA_TECNICA}v / {counts.TESTE_SDAI}s
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div
          style={{
            padding: '1rem 1.5rem',
            borderTop: '1px solid var(--primary-border-subtle)',
            background: 'var(--card-bg)',
            display: 'flex',
            gap: '0.75rem',
            flexShrink: 0,
          }}
        >
          <button
            onClick={onConfirm}
            className="btn-primary"
            style={{ flex: 1 }}
            disabled={loading}
          >
            {loading ? 'Gerando...' : 'Confirmar geração'}
          </button>
          <button
            onClick={onClose}
            className="btn-secondary"
            style={{ flex: 1 }}
            disabled={loading}
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
