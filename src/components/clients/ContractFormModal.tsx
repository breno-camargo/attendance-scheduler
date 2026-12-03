'use client';

import { useState, useEffect } from 'react';

import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';
import { clientsApi } from '@/lib/api-client';
import { capitalizeName, formatPhone, parseSystemTypes } from '@/lib/formatting';
import { monthlyVisitsAverage, parseMonthlyVisits } from '@/lib/monthly-visits';
import type { Client, Professional } from '@/types';

interface ContractFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (savedClient: Pick<Client, 'id' | 'name'> | null) => void;
  editingId: string | null;
  initialData?: Client | null;
  professionals: Professional[];
}

const DEFAULT_SYSTEMS = ['SDAI', 'CFTV', 'SAP', 'SCA', 'SAI'];

export default function ContractFormModal({
  isOpen,
  onClose,
  onSuccess,
  editingId,
  initialData,
  professionals,
}: ContractFormModalProps) {
  const { showToast } = useToast();
  const eligibleProfessionals = professionals.filter((professional) => professional.supervisorId);
  const contract = initialData?.contracts?.[0];
  const initialPhone = formatPhone(initialData?.phone || '');
  const formId = 'contract-form';
  const monthNames = [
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
  const dayNames = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'];

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [visitsPerMonth, setVisitsPerMonth] = useState('2');
  const [januaryVisits, setJanuaryVisits] = useState('');
  const [frequency, setFrequency] = useState('MONTHLY');
  const [targetMonths, setTargetMonths] = useState<number[]>([]);
  const [professionalId, setProfessionalId] = useState('');
  const [availableSystems, setAvailableSystems] = useState<string[]>(DEFAULT_SYSTEMS);
  const [selectedSystems, setSelectedSystems] = useState<string[]>(['SDAI', 'CFTV']);
  const [preferredDays, setPreferredDays] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [newSystem, setNewSystem] = useState('');
  const isMonthly = frequency === 'MONTHLY';
  const monthlyAverage = parseMonthlyVisits(visitsPerMonth);
  const alternates =
    isMonthly && monthlyAverage >= 1 && monthlyAverage < 30 && monthlyAverage % 1 === 0.5;
  const lowerVisits = Math.floor(monthlyAverage);
  const period =
    frequency === 'BIMONTHLY'
      ? 2
      : frequency === 'QUARTERLY'
        ? 3
        : frequency === 'SEMIANNUAL'
          ? 6
          : frequency === 'ANNUAL'
            ? 12
            : 1;
  const firstMonth = targetMonths.length > 0 ? Math.min(...targetMonths) : null;

  useEffect(() => {
    if (isOpen) {
      setName(initialData?.name || '');
      setPhone(initialPhone);
      if (contract) {
        setVisitsPerMonth(
          monthlyVisitsAverage(contract).toLocaleString('pt-BR', { useGrouping: false }),
        );
        setJanuaryVisits(
          contract.monthlyExtraVisitInJanuary == null
            ? ''
            : contract.monthlyExtraVisitInJanuary
              ? 'high'
              : 'low',
        );
        setFrequency(contract.frequency || 'MONTHLY');
        setProfessionalId(contract.professionalId || '');
        const savedSystems = parseSystemTypes(contract.systemTypes);
        setSelectedSystems(savedSystems);
        setAvailableSystems([...new Set([...DEFAULT_SYSTEMS, ...savedSystems])]);
        setTargetMonths(
          contract.frequency !== 'MONTHLY' && contract.targetMonths
            ? contract.targetMonths.split(',').map(Number)
            : [],
        );
        setPreferredDays(
          contract.preferredDays ? contract.preferredDays.split(',').map(Number) : [],
        );
      } else {
        setVisitsPerMonth('2');
        setJanuaryVisits('');
        setFrequency('MONTHLY');
        setTargetMonths([]);
        setProfessionalId(
          professionals.find((professional) => professional.supervisorId)?.id || '',
        );
        setAvailableSystems([...DEFAULT_SYSTEMS]);
        setSelectedSystems(['SDAI', 'CFTV']);
        setPreferredDays([]);
      }
    }
  }, [isOpen, initialData, initialPhone, contract, professionals]);

  const toggleTargetMonth = (m: number) => {
    if (targetMonths.includes(m)) {
      setTargetMonths(targetMonths.filter((prev) => prev !== m));
      return;
    }

    const newMonths = new Set(targetMonths);
    for (let i = m; i < 12; i += period) newMonths.add(i);
    setTargetMonths([...newMonths].sort((a, b) => a - b));
  };

  const toggleSystem = (sys: string) => {
    setSelectedSystems(
      selectedSystems.includes(sys)
        ? selectedSystems.filter((s) => s !== sys)
        : [...selectedSystems, sys],
    );
  };

  const addCustomSystem = () => {
    const upper = newSystem.trim().toUpperCase();
    if (!upper) return;
    if (!availableSystems.includes(upper)) setAvailableSystems([...availableSystems, upper]);
    if (!selectedSystems.includes(upper)) setSelectedSystems([...selectedSystems, upper]);
    setNewSystem('');
  };

  const removeSystem = (e: React.MouseEvent, sys: string) => {
    e.stopPropagation();
    if (DEFAULT_SYSTEMS.includes(sys)) return;
    setAvailableSystems(availableSystems.filter((s) => s !== sys));
    setSelectedSystems(selectedSystems.filter((s) => s !== sys));
  };

  const togglePreferredDay = (day: number) => {
    setPreferredDays(
      preferredDays.includes(day)
        ? preferredDays.filter((d) => d !== day)
        : [...preferredDays, day],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!professionalId || !eligibleProfessionals.some(({ id }) => id === professionalId)) {
      showToast('Selecione um técnico vinculado a um supervisor.', 'error');
      return;
    }
    if (
      isMonthly &&
      (monthlyAverage < 1 || monthlyAverage > 30 || !Number.isInteger(monthlyAverage * 2))
    ) {
      showToast('Informe de 1 a 30 visitas, em passos de 0,5.', 'error');
      return;
    }
    if (alternates && !januaryVisits) {
      showToast('Escolha a quantidade de visitas em janeiro.', 'error');
      return;
    }
    setSaving(true);
    const payload = {
      name: capitalizeName(name),
      phone: editingId && phone === initialPhone && phone.includes('*') ? undefined : phone,
      visitsPerMonth: isMonthly
        ? monthlyAverage
        : lowerVisits >= 1 && lowerVisits <= 30
          ? lowerVisits
          : 2,
      ...(alternates && { monthlyExtraVisitInJanuary: januaryVisits === 'high' }),
      frequency,
      targetMonths: isMonthly ? '' : targetMonths.join(','),
      professionalId,
      systemTypes: selectedSystems.join(','),
      preferredDays: preferredDays.join(','),
    };
    try {
      const res = editingId
        ? await clientsApi.update(editingId, payload)
        : await clientsApi.create(payload);
      if (res.ok) {
        onSuccess(res.data);
        onClose();
      } else {
        showToast(`Erro ao salvar: ${res.error || 'Falha no servidor'}`, 'error');
      }
    } catch {
      showToast('Erro de conexão com o servidor.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleBtnStyle = (selected: boolean, disabled = false): React.CSSProperties => ({
    padding: '6px 0',
    borderRadius: '6px',
    border: `1px solid ${selected ? 'var(--primary)' : 'var(--border)'}`,
    background: selected ? 'var(--primary-subtle)' : 'var(--input-bg)',
    color: selected ? 'var(--primary)' : disabled ? 'var(--text-muted)' : 'var(--foreground)',
    fontSize: '0.75rem',
    fontWeight: 700,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.3 : 1,
    transition: 'opacity 0.15s, background 0.15s',
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editingId ? 'Editar Contrato' : 'Novo Contrato'}
      maxWidth="700px"
      footer={
        <>
          <button
            type="submit"
            form={formId}
            disabled={saving || eligibleProfessionals.length === 0}
            className="btn-primary"
            style={{ flex: 1 }}
          >
            {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Criar Contrato'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary"
            style={{ flex: 1 }}
            disabled={saving}
          >
            Cancelar
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={handleSave}
        style={{ display: 'flex', gap: '1rem', flexDirection: 'column' }}
      >
        <div style={{ display: 'flex', gap: '0.8rem' }}>
          <div className="form-field" style={{ flex: 2 }}>
            <label htmlFor="contract-name" className="form-label">
              Nome do Cliente (Prédio/Shopping)
            </label>
            <input
              id="contract-name"
              className="form-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Ex: Shopping Ibirapuera"
            />
          </div>
          <div className="form-field" style={{ flex: 1 }}>
            <label htmlFor="contract-phone" className="form-label">
              Telefone (Opcional)
            </label>
            <input
              id="contract-phone"
              className="form-input"
              type="text"
              placeholder="(11) 99999-9999"
              value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))}
              maxLength={15}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.8rem' }}>
          <div className="form-field" style={{ flex: 1 }}>
            <label htmlFor="contract-freq" className="form-label">
              Frequência
            </label>
            <select
              id="contract-freq"
              className="form-input"
              value={frequency}
              onChange={(e) => {
                setFrequency(e.target.value);
                setTargetMonths([]);
                setJanuaryVisits('');
              }}
              required
              style={{ cursor: 'pointer' }}
            >
              <option value="MONTHLY">Mensal</option>
              <option value="BIMONTHLY">Bimestral</option>
              <option value="QUARTERLY">Trimestral</option>
              <option value="SEMIANNUAL">Semestral</option>
              <option value="ANNUAL">Anual</option>
            </select>
          </div>
          {isMonthly && (
            <div className="form-field" style={{ flex: 1 }}>
              <label htmlFor="contract-visits" className="form-label">
                Visitas/Mês
              </label>
              <input
                id="contract-visits"
                className="form-input"
                type="text"
                inputMode="decimal"
                value={visitsPerMonth}
                onChange={(e) => setVisitsPerMonth(e.target.value)}
                required
              />
            </div>
          )}
          <div className="form-field" style={{ flex: 2 }}>
            <label htmlFor="contract-prof" className="form-label">
              Técnico Responsável
            </label>
            <select
              id="contract-prof"
              className="form-input"
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
              required
              style={{ cursor: 'pointer' }}
            >
              <option value="">Selecione o Técnico</option>
              {eligibleProfessionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {eligibleProfessionals.length === 0 && (
              <small>Cadastre um técnico vinculado a um supervisor para criar contratos.</small>
            )}
          </div>
        </div>

        {alternates && (
          <div className="form-field">
            <label htmlFor="contract-january-visits" className="form-label">
              Visitas em janeiro
            </label>
            <select
              id="contract-january-visits"
              className="form-input"
              value={januaryVisits}
              onChange={(e) => setJanuaryVisits(e.target.value)}
              required
            >
              <option value="">Selecione quantas visitas fazer em janeiro</option>
              <option value="low">{lowerVisits} visitas</option>
              <option value="high">{lowerVisits + 1} visitas</option>
            </select>
          </div>
        )}

        {!isMonthly && (
          <div className="form-field" role="group" aria-labelledby="contract-visit-months">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '0.5rem',
              }}
            >
              <span id="contract-visit-months" className="form-label" style={{ margin: 0 }}>
                Meses de visita
              </span>
              {targetMonths.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTargetMonths([])}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--danger, #f87171)',
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                  }}
                >
                  Limpar
                </button>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '4px' }}>
              {monthNames.map((m, i) => {
                const isSelected = targetMonths.includes(i);
                const isDisabled = firstMonth !== null && (i - firstMonth) % period !== 0;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={isDisabled}
                    aria-pressed={isSelected}
                    onClick={() => toggleTargetMonth(i)}
                    style={toggleBtnStyle(isSelected, isDisabled)}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
            <div
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                background: 'rgba(234,179,8,0.08)',
                border: '1px solid rgba(234,179,8,0.2)',
                marginTop: '8px',
              }}
            >
              <p style={{ color: '#eab308', fontSize: '0.75rem', margin: 0, fontWeight: 700 }}>
                ⚠️ Modo Baixa Frequência — testes SDAI devem ser inseridos manualmente.
              </p>
            </div>
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.8rem',
            alignItems: 'start',
          }}
        >
          <div className="form-field" style={{ margin: 0 }}>
            <label className="form-label">Dias de Preferência (Opcional)</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              {[1, 2, 3, 4, 5].map((d, i) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => togglePreferredDay(d)}
                  style={{
                    ...toggleBtnStyle(preferredDays.includes(d)),
                    flex: 1,
                    padding: '10px 0',
                  }}
                >
                  {dayNames[i]}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field" style={{ margin: 0 }}>
            <label className="form-label">Sistemas Mantidos</label>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              {availableSystems.map((sys) => (
                <div key={sys} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => toggleSystem(sys)}
                    style={{
                      ...toggleBtnStyle(selectedSystems.includes(sys)),
                      padding: '7px 14px',
                      paddingRight: !DEFAULT_SYSTEMS.includes(sys) ? '26px' : '14px',
                    }}
                  >
                    {sys}
                  </button>
                  {!DEFAULT_SYSTEMS.includes(sys) && (
                    <span
                      onClick={(e) => removeSystem(e, sys)}
                      style={{
                        position: 'absolute',
                        right: '4px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--danger, #f87171)',
                        fontSize: '0.7rem',
                        cursor: 'pointer',
                        fontWeight: 700,
                      }}
                    >
                      &times;
                    </span>
                  )}
                </div>
              ))}
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <input
                  type="text"
                  value={newSystem}
                  onChange={(e) => setNewSystem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomSystem();
                    }
                  }}
                  placeholder="Novo sistema"
                  style={{
                    width: '90px',
                    padding: '5px 8px',
                    borderRadius: '6px',
                    border: '1px dashed var(--primary)',
                    background: 'var(--input-bg)',
                    color: 'var(--foreground)',
                    fontSize: '0.75rem',
                  }}
                />
                <button
                  type="button"
                  onClick={addCustomSystem}
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    border: '1px dashed var(--primary)',
                    background: 'var(--primary-subtle)',
                    color: 'var(--primary)',
                    fontSize: '1rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}
