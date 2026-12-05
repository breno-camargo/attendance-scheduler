'use client';

import { useMemo, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { GlassCard } from '@/components/ui/glass-card';
import { parseSystemTypes } from '@/lib/formatting';
import { monthlyVisitsAverage } from '@/lib/monthly-visits';
import type { Client, Professional } from '@/types';

import FilterSelect from './FilterSelect';
import styles from './client-table.module.css';

interface ClientTableProps {
  clients: Client[];
  professionals: Professional[];
  scheduleUnavailable: boolean;
  onEdit: (client: Client) => void;
  onDelete: (id: string, name: string) => void;
}

const FREQ_LABELS: Record<string, string> = {
  MONTHLY: 'Mensal',
  BIMONTHLY: 'Bimestral',
  QUARTERLY: 'Trimestral',
  SEMIANNUAL: 'Semestral',
  ANNUAL: 'Anual',
};

// Cores fixas por sistema conhecido
const SYSTEM_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  SDAI: { bg: 'rgba(239, 68, 68, 0.15)', text: '#f87171', border: 'rgba(239, 68, 68, 0.35)' },
  CFTV: { bg: 'rgba(0, 140, 63, 0.15)', text: '#12aa5a', border: 'rgba(0, 140, 63, 0.35)' },
  SCA: { bg: 'rgba(168, 85, 247, 0.15)', text: '#c084fc', border: 'rgba(168, 85, 247, 0.35)' },
  SAP: { bg: 'rgba(59, 130, 246, 0.15)', text: '#60a5fa', border: 'rgba(59, 130, 246, 0.35)' },
  SAI: { bg: 'rgba(234, 179, 8, 0.15)', text: '#fbbf24', border: 'rgba(234, 179, 8, 0.35)' },
  INTERFONIA: {
    bg: 'rgba(100, 116, 139, 0.15)',
    text: '#94a3b8',
    border: 'rgba(100, 116, 139, 0.35)',
  },
};

// Paleta de fallback para sistemas desconhecidos (cíclica)
const FALLBACK_PALETTE = [
  { bg: 'rgba(180, 83, 9, 0.15)', text: '#d97706', border: 'rgba(180, 83, 9, 0.35)' }, // marrom/âmbar
  { bg: 'rgba(236, 72, 153, 0.15)', text: '#f472b6', border: 'rgba(236, 72, 153, 0.35)' }, // rosa
  { bg: 'rgba(20, 184, 166, 0.15)', text: '#2dd4bf', border: 'rgba(20, 184, 166, 0.35)' }, // teal
  { bg: 'rgba(99, 102, 241, 0.15)', text: '#818cf8', border: 'rgba(99, 102, 241, 0.35)' }, // índigo
  { bg: 'rgba(245, 158, 11, 0.15)', text: '#fcd34d', border: 'rgba(245, 158, 11, 0.35)' }, // âmbar claro
  { bg: 'rgba(6, 182, 212, 0.15)', text: '#22d3ee', border: 'rgba(6, 182, 212, 0.35)' }, // ciano
];

// Cache estável para cores de sistemas desconhecidos (usa closure para evitar module-level mutável)
const unknownSystemColors = new Map<string, number>();

function getSystemColor(system: string) {
  const key = system.trim().toUpperCase();
  if (SYSTEM_COLORS[key]) return SYSTEM_COLORS[key];

  if (!unknownSystemColors.has(key)) {
    unknownSystemColors.set(key, unknownSystemColors.size % FALLBACK_PALETTE.length);
  }
  return FALLBACK_PALETTE[unknownSystemColors.get(key)!];
}

function SystemBadge({ system }: { system: string }) {
  const { bg, text, border } = getSystemColor(system);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '3px 10px',
        borderRadius: '100px',
        fontSize: '0.68rem',
        fontWeight: 800,
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        background: bg,
        color: text,
        border: `1px solid ${border}`,
      }}
    >
      {system.trim()}
    </span>
  );
}

export default function ClientTable({
  clients,
  professionals,
  scheduleUnavailable,
  onEdit,
  onDelete,
}: ClientTableProps) {
  const [search, setSearch] = useState('');
  const [techFilter, setTechFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [scheduleFilter, setScheduleFilter] = useState('');
  const [openFilter, setOpenFilter] = useState<string | null>(null);

  const teams = useMemo(
    () =>
      Array.from(
        new Map(
          professionals.flatMap(({ supervisor }) =>
            supervisor ? [[supervisor.id, supervisor.name] as const] : [],
          ),
        ).entries(),
      ).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')),
    [professionals],
  );
  const teamByTech = useMemo(
    () => new Map(professionals.map(({ id, supervisorId }) => [id, supervisorId])),
    [professionals],
  );

  // Técnicos únicos vinculados a contratos
  const techs = useMemo(
    () =>
      Array.from(
        new Map(
          clients
            .flatMap((c) => c.contracts || [])
            .filter((ct) => ct.professional)
            .map((ct) => [ct.professional!.id, ct.professional!.name]),
        ).entries(),
      ).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')),
    [clients],
  );
  const visibleTechs = useMemo(
    () => (teamFilter ? techs.filter(([id]) => teamByTech.get(id) === teamFilter) : techs),
    [techs, teamByTech, teamFilter],
  );

  const filtered = useMemo(() => {
    const searchLower = search.toLowerCase();
    return clients.filter((c) => {
      const matchesSearch = c.name.toLowerCase().includes(searchLower);
      const contract = c.contracts?.[0];
      const matchesTech = !techFilter || contract?.professionalId === techFilter;
      const matchesTeam =
        !teamFilter || teamByTech.get(contract?.professionalId ?? '') === teamFilter;
      const hasSchedule = (contract?._count?.appointments ?? 0) > 0;
      const matchesSchedule =
        scheduleUnavailable || !scheduleFilter || hasSchedule === (scheduleFilter === 'scheduled');
      return matchesSearch && matchesTech && matchesTeam && matchesSchedule;
    });
  }, [clients, search, techFilter, teamFilter, teamByTech, scheduleFilter, scheduleUnavailable]);

  const totalContracts = clients.reduce((sum, c) => sum + (c.contracts?.length || 0), 0);
  const filteredContracts = filtered.reduce((sum, c) => sum + (c.contracts?.length || 0), 0);

  return (
    <section className="glass-panel animate-fade-in" style={{ animationDelay: '0.1s' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1rem',
        }}
      >
        <h2 style={{ margin: 0 }}>Contratos Vigentes</h2>
        <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
          {search || techFilter || teamFilter || scheduleFilter
            ? `${filteredContracts} de ${totalContracts}`
            : totalContracts}{' '}
          contrato
          {totalContracts !== 1 ? 's' : ''}
        </span>
      </div>

      <div className={styles.filters}>
        <label className={styles.filterField}>
          <span className={styles.filterLabel}>Cliente</span>
          <input
            type="text"
            aria-label="Buscar cliente"
            placeholder="Buscar cliente..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`form-input ${styles.filterControl}`}
          />
        </label>
        {techs.length > 1 && (
          <FilterSelect
            id="filter-technician"
            label="Técnico"
            value={techFilter}
            options={[
              { value: '', label: 'Todos os técnicos' },
              ...visibleTechs.map(([value, label]) => ({ value, label })),
            ]}
            onChange={setTechFilter}
            open={openFilter === 'technician'}
            onOpenChange={(open) => setOpenFilter(open ? 'technician' : null)}
            searchable
          />
        )}
        {teams.length > 1 && (
          <FilterSelect
            id="filter-team"
            label="Equipe"
            value={teamFilter}
            options={[
              { value: '', label: 'Todas as equipes' },
              ...teams.map(([value, label]) => ({ value, label })),
            ]}
            onChange={(teamId) => {
              setTeamFilter(teamId);
              if (teamId && techFilter && teamByTech.get(techFilter) !== teamId) {
                setTechFilter('');
              }
            }}
            open={openFilter === 'team'}
            onOpenChange={(open) => setOpenFilter(open ? 'team' : null)}
          />
        )}
        <FilterSelect
          id="filter-schedule"
          label="Agenda"
          value={scheduleFilter}
          options={[
            { value: '', label: 'Todas as situações' },
            { value: 'pending', label: 'Sem agenda' },
            { value: 'scheduled', label: 'Com agenda' },
          ]}
          onChange={setScheduleFilter}
          open={openFilter === 'schedule'}
          onOpenChange={(open) => setOpenFilter(open ? 'schedule' : null)}
          disabled={scheduleUnavailable}
        />
      </div>

      {clients.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>📋</div>
          <p>Nenhum cliente cadastrado ainda.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: '2rem', marginBottom: '0.75rem' }}>🔍</div>
          <p>Nenhum contrato encontrado com os filtros selecionados.</p>
        </div>
      ) : (
        <ul
          style={{
            listStyle: 'none',
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          {filtered.map((c, index) => {
            const contract = c.contracts?.[0];
            const freqLabel =
              contract?.frequency === 'MONTHLY'
                ? `${monthlyVisitsAverage(contract).toLocaleString('pt-BR')}x / mês`
                : (FREQ_LABELS[contract?.frequency ?? ''] ?? '—');
            const hasSchedule = (contract?._count?.appointments ?? 0) > 0;
            const systems = parseSystemTypes(contract?.systemTypes);
            return (
              <li
                key={c.id}
                style={{
                  animation: `fadeIn 0.5s var(--ease-out-expo) forwards ${index * 0.08}s`,
                  opacity: 0,
                }}
              >
                <GlassCard
                  className="responsive-card"
                  style={{
                    display: 'flex',
                    alignItems: 'stretch',
                    padding: 0,
                    overflow: 'hidden',
                    borderRadius: '14px',
                    flexWrap: 'wrap',
                  }}
                  hoverable={false}
                >
                  {/* Accent bar */}
                  <div
                    style={{
                      width: '4px',
                      flexShrink: 0,
                      background: 'linear-gradient(180deg, var(--primary), var(--accent))',
                      borderRadius: '14px 0 0 14px',
                    }}
                  />

                  {/* Content */}
                  <div style={{ flex: 1, padding: '1.2rem 1.4rem', minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '10px',
                      }}
                    >
                      <strong
                        style={{
                          fontSize: '1.2rem',
                          color: 'var(--primary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {c.name}
                      </strong>
                      {!scheduleUnavailable && !hasSchedule && (
                        <span
                          style={{
                            fontSize: '0.65rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.5px',
                            padding: '0.15rem 0.5rem',
                            borderRadius: '6px',
                            background: 'rgba(251, 146, 60, 0.1)',
                            color: '#fb923c',
                            border: '1px solid rgba(251, 146, 60, 0.25)',
                            flexShrink: 0,
                          }}
                        >
                          Sem agenda
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        gap: '6px',
                        flexWrap: 'wrap',
                        marginBottom: '10px',
                      }}
                    >
                      <Badge variant="outline">{freqLabel}</Badge>
                      {systems.slice(0, 6).map((sys: string) => (
                        <SystemBadge key={sys} system={sys} />
                      ))}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        gap: '1.2rem',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        fontSize: '0.82rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <strong style={{ color: 'var(--foreground)', fontSize: '0.9rem' }}>
                        Técnico: {contract?.professional?.name || 'Não vinculado'}
                      </strong>
                    </div>
                  </div>

                  {/* Actions */}
                  <div
                    className="client-card-actions"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '1rem',
                      borderLeft: '1px solid var(--primary-border-subtle)',
                      flexShrink: 0,
                    }}
                  >
                    <button onClick={() => onEdit(c)} className="btn-icon btn-icon-orange">
                      <span style={{ fontSize: '1.1rem' }}>✏️</span>Editar
                    </button>
                    <button
                      onClick={() => onDelete(c.id, c.name)}
                      className="btn-icon btn-icon-red"
                    >
                      <span style={{ fontSize: '1.1rem' }}>🗑️</span>Excluir
                    </button>
                  </div>
                </GlassCard>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
