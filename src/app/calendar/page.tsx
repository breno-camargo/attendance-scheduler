'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import AppointmentModal from '@/components/calendar/AppointmentModal';
import CalendarGrid from '@/components/calendar/CalendarGrid';
import ItineraryPanel from '@/components/calendar/ItineraryPanel';
import ManualScheduleModal from '@/components/calendar/ManualScheduleModal';
import ScheduleControls from '@/components/calendar/ScheduleControls';
import SchedulePreviewModal from '@/components/calendar/SchedulePreviewModal';
import { useConfirm } from '@/components/ui/confirm-modal';
import { useToast } from '@/components/ui/toast';
import { professionalsApi, holidaysApi, clientsApi, scheduleApi } from '@/lib/api-client';
import { contractColorMap, fallbackVisitColor } from '@/lib/calendar-colors';
import { toDateKey } from '@/lib/date-utils';
import { getHolidaysForYear } from '@/lib/holidays';
import type { Appointment, Professional, Client, SchedulePreviewData } from '@/types';

export default function CalendarPage() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loadedScheduleKey, setLoadedScheduleKey] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [loadingGenerate, setLoadingGenerate] = useState(false);
  const [preview, setPreview] = useState<SchedulePreviewData | null>(null);
  const [reportsOpen, setReportsOpen] = useState(false);
  const [selectedApt, setSelectedApt] = useState<Appointment | null>(null);
  const [newDate, setNewDate] = useState('');
  const [filterContractId, setFilterContractId] = useState<string | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualDate, setManualDate] = useState<string | null>(null);
  const [manualClientId, setManualClientId] = useState('');
  const [manualType, setManualType] = useState('TESTE_SDAI');
  const [clients, setClients] = useState<Client[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [yearInitialized, setYearInitialized] = useState(false);
  const [initialYearSelectionPending, setInitialYearSelectionPending] = useState(false);
  const selectLatestYear = useRef(false);
  const activeProfessionalId = useRef('');
  const [existingYears, setExistingYears] = useState<number[]>([]);
  const [confirmModalEl, confirmAction] = useConfirm();
  const { showToast } = useToast();
  const [customHolidays, setCustomHolidays] = useState<{ date: string; name: string }[]>([]);
  const [selectedHoliday, setSelectedHoliday] = useState<{ date: string; name: string } | null>(
    null,
  );
  const holidayDialog = useRef<HTMLDialogElement>(null);
  const [movingAppointment, setMovingAppointment] = useState(false);
  const [lastSwap, setLastSwap] = useState<{
    scheduleKey: string;
    firstDay: string;
    secondDay: string;
    firstColor?: string;
    secondColor?: string;
    confirmedAt: number;
  } | null>(null);
  const moveInFlight = useRef(false);

  const chooseYear = (nextYear: number) => {
    selectLatestYear.current = false;
    setInitialYearSelectionPending(false);
    setYear(nextYear);
  };

  useEffect(() => {
    const saved = sessionStorage.getItem('calendar-year');
    const savedYear = saved ? Number(saved) : NaN;
    if (Number.isInteger(savedYear) && savedYear >= 2020 && savedYear <= 2100) {
      setYear(savedYear);
    } else {
      selectLatestYear.current = true;
      setInitialYearSelectionPending(true);
    }
    setYearInitialized(true);
  }, []);

  useEffect(() => {
    if (yearInitialized && !initialYearSelectionPending) {
      sessionStorage.setItem('calendar-year', String(year));
    }
  }, [year, yearInitialized, initialYearSelectionPending]);

  useEffect(() => {
    if (professionalId) sessionStorage.setItem('calendar-professional', professionalId);
  }, [professionalId]);

  // Ao trocar de tecnico, volta pra visao geral (sem filtro de contrato).
  useEffect(() => {
    setFilterContractId(null);
  }, [professionalId]);

  // Only show clients that appear in the current professional's appointments
  const linkedClients = useMemo(() => {
    const contractIds = new Set(appointments.map((a) => a.contractId));
    return clients.flatMap((client) => {
      const contracts = (client.contracts ?? []).filter(({ id }) => contractIds.has(id));
      return contracts.length ? [{ ...client, contracts }] : [];
    });
  }, [clients, appointments]);

  const contractColors = useMemo(() => {
    const ids = clients.flatMap((client) =>
      (client.contracts ?? [])
        .filter((contract) => contract.professionalId === professionalId)
        .map(({ id }) => id),
    );
    for (const appointment of appointments) {
      if (appointment.contractId) ids.push(appointment.contractId);
    }
    return contractColorMap(ids);
  }, [appointments, clients, professionalId]);

  const scheduleKey = `${professionalId}:${year}`;
  const activeScheduleKey = useRef(scheduleKey);
  useEffect(() => {
    activeScheduleKey.current = scheduleKey;
  }, [scheduleKey]);
  const reports = useMemo(() => {
    if (loadedScheduleKey !== scheduleKey) return [];

    const reportsByContract = new Map<
      string,
      { contractId: string; clientName: string; href: string; label: string }
    >();
    for (const appointment of appointments) {
      const id = appointment.contractId;
      if (!id || reportsByContract.has(id)) continue;

      const client = linkedClients.find((candidate) => candidate.id === appointment.client?.id);
      const clientName = appointment.client?.name || client?.name || 'Relatório de contrato';
      reportsByContract.set(id, {
        contractId: id,
        clientName,
        href: `/reports/contract/${id}?year=${year}`,
        label: clientName,
      });
    }
    return [...reportsByContract.values()];
  }, [appointments, linkedClients, loadedScheduleKey, scheduleKey, year]);

  useEffect(() => {
    let active = true;
    void professionalsApi.list().then((profsRes) => {
      if (!active) return;
      const profs = profsRes.data ?? [];
      setProfessionals(profs);
      if (profs.length > 0) {
        const saved = sessionStorage.getItem('calendar-professional');
        const match = saved && profs.find((p) => p.id === saved);
        setProfessionalId(match ? saved : profs[0].id);
      }
    });
    void clientsApi.list().then((clientsRes) => {
      if (!active) return;
      const cls = clientsRes.data ?? [];
      setClients(cls);
      if (cls.length > 0) setManualClientId(cls[0].id);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!yearInitialized) return;
    let active = true;
    void holidaysApi.list(year).then(({ data }) => {
      if (active && data) setCustomHolidays(data.filter(({ fixed }) => !fixed));
    });
    return () => {
      active = false;
    };
  }, [year, yearInitialized]);

  const holidays = useMemo(() => {
    const names = new Map(getHolidaysForYear(year).map(({ date, name }) => [date, name]));
    for (const { date, name } of customHolidays) {
      const day = toDateKey(new Date(date));
      if (!day.startsWith(`${year}-`)) continue;
      const existing = names.get(day);
      names.set(day, existing && existing !== name ? `${existing} · ${name}` : name);
    }
    return names;
  }, [customHolidays, year]);

  const fetchAppointments = useCallback(async () => {
    if (!professionalId || !yearInitialized || initialYearSelectionPending) return;
    try {
      const aptsRes = await scheduleApi.listByYear(professionalId, year);
      if (aptsRes.ok && activeScheduleKey.current === scheduleKey) {
        const loadedAppointments = aptsRes.data ?? [];
        setAppointments(loadedAppointments);
        setLoadedScheduleKey(scheduleKey);
        return loadedAppointments;
      }
    } catch {
      showToast('Erro ao carregar agendamentos', 'error');
    }
  }, [professionalId, year, yearInitialized, initialYearSelectionPending, scheduleKey, showToast]);

  // Consulta os anos que o técnico tem agenda. Usado na primeira carga, ao trocar
  // de técnico e após operações destrutivas (clear/generate) pra manter o aviso
  // destrutivo do preview honesto.
  const refreshExistingYears = useCallback(
    async (id: string, opts: { syncYearFromExisting?: boolean } = {}) => {
      const res = await scheduleApi.getExistingYears(id);
      if (activeProfessionalId.current !== id) return;
      if (!res.ok) {
        setInitialYearSelectionPending(false);
        return;
      }
      const years = res.data?.years ?? [];
      setExistingYears(years);
      if (opts.syncYearFromExisting && selectLatestYear.current) {
        selectLatestYear.current = false;
        // Pula pro ano mais recente pra não abrir num ano vazio.
        if (years.length > 0) setYear(years[years.length - 1]);
      }
      setInitialYearSelectionPending(false);
    },
    [],
  );

  useEffect(() => {
    activeProfessionalId.current = professionalId;
  }, [professionalId]);

  useEffect(() => {
    if (!professionalId) return;
    refreshExistingYears(professionalId, { syncYearFromExisting: true });
  }, [professionalId, refreshExistingYears]);

  // clients são carregados no init junto com professionals
  useEffect(() => {
    fetchAppointments();
  }, [fetchAppointments]);

  // Lock body scroll when any modal is open
  useEffect(() => {
    const anyOpen =
      isManualModalOpen || !!selectedApt || !!selectedHoliday || !!preview || reportsOpen;
    document.body.style.overflow = anyOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isManualModalOpen, selectedApt, selectedHoliday, preview, reportsOpen]);

  useEffect(() => {
    if (selectedHoliday && !holidayDialog.current?.open) holidayDialog.current?.showModal();
  }, [selectedHoliday]);

  // Fluxo: preview → modal com resumo/aviso → confirmar → generate.
  // O modal de preview é o único ponto de confirmação; mostra o impacto antes
  // de disparar a transação destrutiva.
  const openPreview = async () => {
    setLoadingPreview(true);
    try {
      const res = await scheduleApi.preview(professionalId, year);
      if (res.ok && res.data) {
        setPreview(res.data);
      } else {
        showToast(res.error || 'Erro ao gerar prévia. Tente novamente.', 'error');
      }
    } catch {
      showToast('Falha de conexão ao gerar prévia. Tente novamente.', 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  const confirmGenerate = async () => {
    setLoadingGenerate(true);
    try {
      const res = await scheduleApi.generate(professionalId, year);
      if (res.ok && res.data) {
        const [generatedAppointments] = await Promise.all([
          fetchAppointments(),
          refreshExistingYears(professionalId),
        ]);
        const generatedContracts = new Set(
          generatedAppointments?.flatMap(({ contractId }) => (contractId ? [contractId] : [])),
        );
        setPreview(null);
        setReportsOpen(generatedContracts.size > 1);
        showToast(
          `${res.data.contractCount} agendas criadas: ${res.data.count} atendimentos agendados`,
        );
      } else {
        showToast(res.error || 'Erro ao gerar agenda. Tente novamente.', 'error');
      }
    } catch {
      showToast('Falha de conexão. Tente novamente.', 'error');
    } finally {
      setLoadingGenerate(false);
    }
  };

  const handleDeleteApt = async () => {
    if (!selectedApt) return;
    const ok = await confirmAction({
      title: 'Excluir visita',
      message: 'Tem certeza que deseja excluir esta visita?',
    });
    if (!ok) return;
    try {
      const res = await scheduleApi.delete(selectedApt.id);
      if (!res.ok) {
        showToast('Erro ao excluir visita.', 'error');
        return;
      }
      fetchAppointments();
      setSelectedApt(null);
    } catch {
      showToast('Falha de conexão. Tente novamente.', 'error');
    }
  };

  const handleToggleType = async () => {
    if (!selectedApt) return;
    const newType = selectedApt.type === 'VISITA_TECNICA' ? 'TESTE_SDAI' : 'VISITA_TECNICA';
    try {
      const res = await scheduleApi.update(selectedApt.id, { type: newType });
      if (!res.ok) {
        showToast('Erro ao alterar tipo.', 'error');
        return;
      }
      fetchAppointments();
      setSelectedApt(null);
    } catch {
      showToast('Falha de conexão. Tente novamente.', 'error');
    }
  };

  const handleUpdateDate = async (): Promise<string | null> => {
    if (!selectedApt || !newDate) return null;
    try {
      const res = await scheduleApi.update(selectedApt.id, { date: newDate });
      if (res.ok) {
        fetchAppointments();
        setSelectedApt(null);
        setNewDate('');
        return null;
      }
      return res.error || 'Erro ao mudar data.';
    } catch {
      return 'Falha de conexão. Tente novamente.';
    }
  };

  const handleDayClick = (dateStr: string) => {
    // Match a prioridade do CalendarGrid: contrato filtrado primeiro, fallback
    // pra qualquer visita do dia. Dimming garante que apt de outro contrato
    // continua clicável sem precisar limpar filtro.
    const aptsOnDay = appointments.filter(
      (a) => new Date(a.date).toISOString().split('T')[0] === dateStr,
    );
    const apt = filterContractId
      ? (aptsOnDay.find((a) => a.contractId === filterContractId) ?? aptsOnDay[0])
      : aptsOnDay[0];

    if (apt) {
      setSelectedApt(apt);
      setNewDate(dateStr);
    } else {
      setManualDate(dateStr);
      setIsManualModalOpen(true);
    }
  };

  const handleManualSave = async () => {
    if (!manualClientId || !manualDate) return;

    const client = clients.find((c) => c.id === manualClientId);
    const matchingContract = client?.contracts?.find((ct) => ct.professionalId === professionalId);
    const contractId = matchingContract?.id ?? client?.contracts?.[0]?.id;

    try {
      const res = await scheduleApi.create({
        clientId: manualClientId,
        professionalId,
        contractId,
        date: manualDate,
        type: manualType,
        observation:
          manualType === 'TESTE_SDAI' ? 'Teste Geral SDAI (Manual)' : 'Visita Extra (Manual)',
      });
      if (res.ok) {
        setIsManualModalOpen(false);
        fetchAppointments();
        showToast('Visita agendada com sucesso');
      } else {
        showToast(res.error || 'Erro ao agendar visita', 'error');
      }
    } catch {
      showToast('Falha de conexão. Tente novamente.', 'error');
    }
  };

  const handleClearSchedule = async () => {
    const ok = await confirmAction({
      title: 'Limpar agenda completa',
      message:
        'Tem certeza que deseja apagar TODA a agenda deste ano para este técnico? Esta ação não pode ser desfeita.',
      variant: 'warning',
      confirmLabel: 'Apagar tudo',
    });
    if (!ok) return;
    setLoading(true);
    try {
      const res = await scheduleApi.clearYear(professionalId, year);
      await Promise.all([fetchAppointments(), refreshExistingYears(professionalId)]);
      if (res.ok) {
        showToast(res.data?.message ?? 'Agenda excluída com sucesso');
      } else {
        showToast(res.error || 'Erro ao excluir agenda. Tente novamente.', 'error');
      }
    } catch {
      showToast('Falha de conexão ao excluir agenda. Tente novamente.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleMoveAppointment = async (
    appointmentId: string,
    newDate: string,
    targetId?: string,
  ) => {
    if (moveInFlight.current || loadedScheduleKey !== scheduleKey) return;
    const source = appointments.find(({ id }) => id === appointmentId);
    const target = targetId ? appointments.find(({ id }) => id === targetId) : undefined;
    if (!source || (targetId && !target)) return;
    const sourceDay = toDateKey(new Date(source.date));
    if (sourceDay === newDate) return;

    moveInFlight.current = true;
    setMovingAppointment(true);
    try {
      const countOn = (day: string) =>
        appointments.filter(({ date }) => toDateKey(new Date(date)) === day).length;
      if (target && (countOn(sourceDay) > 1 || countOn(newDate) > 1)) {
        const description = (appointment: Appointment, day: string) => {
          const date = day.split('-').reverse().join('/');
          return [appointment.client?.name, appointment.observation, date]
            .filter(Boolean)
            .join(' · ');
        };
        const confirmed = await confirmAction({
          title: 'Trocar datas',
          message: `Trocar ${description(source, sourceDay)} com ${description(target, newDate)}?`,
          confirmLabel: 'Trocar',
          variant: 'warning',
        });
        if (!confirmed || activeScheduleKey.current !== scheduleKey) return;
      }

      const res = target
        ? await scheduleApi.swap({
            firstId: source.id,
            secondId: target.id,
            firstDay: sourceDay,
            secondDay: newDate,
          })
        : await scheduleApi.update(appointmentId, { date: newDate });
      if (res.ok) {
        if (activeScheduleKey.current === scheduleKey) {
          setAppointments((current) =>
            current.map((appointment) => {
              if (appointment.id === source.id)
                return { ...appointment, date: target?.date ?? newDate };
              if (appointment.id === target?.id) return { ...appointment, date: source.date };
              return appointment;
            }),
          );
          if (target) {
            setLastSwap({
              scheduleKey,
              firstDay: sourceDay,
              secondDay: newDate,
              firstColor: source.contractId ? contractColors.get(source.contractId) : undefined,
              secondColor: target.contractId ? contractColors.get(target.contractId) : undefined,
              confirmedAt: performance.now(),
            });
          }
          await fetchAppointments();
        }
        if (target) showToast('Datas das visitas trocadas');
      } else {
        showToast(
          res.error || (target ? 'Erro ao trocar as datas' : 'Erro ao mover visita'),
          'error',
        );
      }
    } catch {
      showToast('Falha de conexão. Tente novamente.', 'error');
    } finally {
      moveInFlight.current = false;
      setMovingAppointment(false);
    }
  };

  return (
    <div
      style={{
        padding: '4rem 2rem',
        maxWidth: '1400px',
        margin: '0 auto',
        display: 'flex',
        gap: '2rem',
        flexWrap: 'wrap',
        position: 'relative',
      }}
    >
      {confirmModalEl}

      {selectedHoliday && (
        <dialog
          ref={holidayDialog}
          className="glass-panel modal-panel calendar-holiday-dialog"
          aria-labelledby="calendar-holiday-title"
          aria-describedby="calendar-holiday-description"
          onClose={() => setSelectedHoliday(null)}
        >
          <div className="modal-header">
            <h2 id="calendar-holiday-title">{selectedHoliday.name}</h2>
          </div>
          <div className="modal-body" id="calendar-holiday-description">
            <p>{selectedHoliday.date.split('-').reverse().join('/')}</p>
            <p>Agendamento de visitas bloqueado neste feriado.</p>
          </div>
          <form method="dialog" className="modal-footer">
            <button className="btn-secondary">Fechar</button>
          </form>
        </dialog>
      )}

      <SchedulePreviewModal
        isOpen={!!preview}
        preview={preview}
        year={year}
        existingYears={existingYears}
        loading={loadingGenerate}
        onConfirm={confirmGenerate}
        onClose={() => {
          if (!loadingGenerate) setPreview(null);
        }}
      />

      <ManualScheduleModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        onSave={handleManualSave}
        manualDate={manualDate}
        manualClientId={manualClientId}
        setManualClientId={setManualClientId}
        manualType={manualType}
        setManualType={setManualType}
        clients={clients}
        professionalId={professionalId}
      />

      {selectedApt && (
        <AppointmentModal
          appointment={selectedApt}
          newDate={newDate}
          setNewDate={setNewDate}
          holidayName={
            holidays.get(newDate) ??
            getHolidaysForYear(Number(newDate.slice(0, 4))).find(({ date }) => date === newDate)
              ?.name
          }
          onToggleType={handleToggleType}
          onUpdateDate={handleUpdateDate}
          onDelete={handleDeleteApt}
          onClose={() => {
            setSelectedApt(null);
            setNewDate('');
          }}
        />
      )}

      <div style={{ flex: '1 1 800px' }}>
        <div
          className="page-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            marginBottom: '2rem',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '1rem',
                marginBottom: '0.5rem',
                flexWrap: 'wrap',
              }}
            >
              <h1 className="title" style={{ margin: 0 }}>
                Calendário Operacional{' '}
                <input
                  type="text"
                  inputMode="numeric"
                  value={year}
                  onChange={(e) => {
                    const v = parseInt(e.target.value);
                    if (!isNaN(v)) chooseYear(v);
                  }}
                  onBlur={(e) => {
                    const v = parseInt(e.target.value);
                    if (isNaN(v) || v < 2020 || v > 2100) chooseYear(new Date().getFullYear());
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  maxLength={4}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderBottom: '2px dashed var(--border)',
                    color: 'var(--primary)',
                    WebkitTextFillColor: 'var(--primary)',
                    caretColor: 'var(--primary)',
                    font: 'inherit',
                    width: '4.5ch',
                    textAlign: 'center',
                    padding: 0,
                    outline: 'none',
                    cursor: 'text',
                  }}
                />
              </h1>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <button
                  onClick={() => chooseYear(year - 1)}
                  aria-label="Ano anterior"
                  style={{
                    background: 'var(--input-bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--foreground)',
                    borderRadius: '6px',
                    width: '30px',
                    height: '30px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '1rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  ‹
                </button>
                <button
                  onClick={() => chooseYear(year + 1)}
                  aria-label="Próximo ano"
                  style={{
                    background: 'var(--input-bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--foreground)',
                    borderRadius: '6px',
                    width: '30px',
                    height: '30px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '1rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  ›
                </button>
              </div>
            </div>
            <p style={{ color: 'var(--text-muted)' }}>
              Visualize e gerencie a carga horária e itinerários técnicos.
            </p>
          </div>
          <Link
            href="/"
            className="btn-secondary desktop-only"
            style={{
              textDecoration: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>&larr;</span> Voltar
          </Link>
        </div>

        <ScheduleControls
          professionals={professionals}
          professionalId={professionalId}
          setProfessionalId={setProfessionalId}
          loading={loading}
          loadingPreview={loadingPreview}
          appointments={appointments}
          onGenerate={openPreview}
          onClear={handleClearSchedule}
          reports={reports}
          reportsOpen={reportsOpen}
          setReportsOpen={setReportsOpen}
        />

        <div className="calendar-legend" role="group" aria-label="Legenda do calendário">
          <span>
            <i
              aria-hidden="true"
              className="calendar-color-key"
              style={{ background: 'var(--cal-holiday)' }}
            />{' '}
            Feriado
          </span>
          <span>
            <i
              aria-hidden="true"
              className="calendar-color-key"
              style={{ background: 'var(--cal-test-fill)' }}
            />{' '}
            Teste SDAI
          </span>
          {reports.map(({ contractId, clientName }) => (
            <span key={contractId}>
              <i
                aria-hidden="true"
                className="calendar-color-key"
                style={{ background: contractColors.get(contractId) ?? fallbackVisitColor }}
              />
              {clientName}
            </span>
          ))}
        </div>

        <CalendarGrid
          year={year}
          appointments={appointments}
          contractColors={contractColors}
          filterContractId={filterContractId}
          holidays={holidays}
          onDayClick={handleDayClick}
          onHolidayClick={(date, name) => setSelectedHoliday({ date, name })}
          lastSwap={lastSwap?.scheduleKey === scheduleKey ? lastSwap : undefined}
          onMoveAppointment={movingAppointment ? undefined : handleMoveAppointment}
        />
      </div>

      <ItineraryPanel
        appointments={appointments}
        contractColors={contractColors}
        filterContractId={filterContractId}
        setFilterContractId={setFilterContractId}
        linkedClients={linkedClients}
        onDayClick={handleDayClick}
      />
    </div>
  );
}
