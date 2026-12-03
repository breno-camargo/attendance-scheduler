'use client';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useState } from 'react';

import CreateAccessModal from '@/components/staff/create-access-modal';
import { Badge } from '@/components/ui/badge';
import { useConfirm } from '@/components/ui/confirm-modal';
import { GlassCard } from '@/components/ui/glass-card';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';
import { staffApi } from '@/lib/api-client';
import {
  canCreateTeamAccess,
  EMAIL_DOMAIN,
  ESCALATION_ROLES,
  MAINT_ROLES,
  migrateRole,
  TECHNICAL_LEADER_ROLE,
  UNIQUE_ROLES,
} from '@/lib/constants';
import { formatPhone } from '@/lib/formatting';
import type { InternalContact } from '@/types';

type StaffMember = InternalContact;

const ROLE_RANK: Record<string, number> = {
  '(líder)': 10,
  '(lider)': 10,
  supervisor: 20,
  coordenador: 30,
  comercial: 100,
  gerente: 110,
  diretor: 120,
};
const getRank = (role: string) => {
  const r = role.toLowerCase();
  return Object.entries(ROLE_RANK).find(([k]) => r.includes(k))?.[1] ?? 999;
};

function SectionHeader({ icon, label }: { icon: string; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '1.5rem' }}>
      <span style={{ fontSize: '1.4rem' }}>{icon}</span>
      <h2
        style={{
          fontSize: '1.1rem',
          color: 'var(--foreground)',
          textTransform: 'uppercase',
          letterSpacing: '1px',
          margin: 0,
        }}
      >
        {label}
      </h2>
    </div>
  );
}

function StaffItem({
  s,
  index,
  onEdit,
  onDelete,
  canEdit,
  onCreateAccess,
  onDeleteAccess,
}: {
  s: StaffMember;
  index: number;
  onEdit: (s: StaffMember) => void;
  onDelete?: (s: StaffMember) => void;
  canEdit: boolean;
  onCreateAccess?: (s: StaffMember) => void;
  onDeleteAccess?: (s: StaffMember) => void;
}) {
  const hasAccess = (s._count?.users ?? 0) > 0;
  const initials = s.name
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

  return (
    <li
      style={{
        listStyle: 'none',
        animation: `fadeIn 0.6s var(--ease-out-expo) forwards ${index * 0.1}s`,
        opacity: 0,
      }}
    >
      <GlassCard
        className="responsive-card"
        style={{
          marginBottom: '16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '1.5rem 2rem',
        }}
      >
        <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', minWidth: 0, flex: 1 }}>
          <div
            style={{
              width: '50px',
              height: '50px',
              flexShrink: 0,
              background: 'var(--primary-subtle)',
              borderRadius: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid var(--border)',
              fontWeight: 800,
              fontSize: '1rem',
              letterSpacing: '-0.5px',
              color: 'var(--primary)',
            }}
          >
            {initials}
          </div>

          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                marginBottom: '6px',
                flexWrap: 'wrap',
              }}
            >
              <strong
                style={{
                  fontSize: '1.25rem',
                  color: 'var(--foreground)',
                  fontWeight: 700,
                  letterSpacing: '-0.5px',
                }}
              >
                {s.name}
              </strong>
              <Badge variant="primary">{s.role}</Badge>
              {hasAccess && <Badge variant="outline">Acesso cadastrado</Badge>}
            </div>
            <div
              className="info-row-mobile"
              style={{
                display: 'flex',
                gap: '2rem',
                color: 'var(--text-muted)',
                fontSize: '0.85rem',
                fontWeight: 500,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ color: 'var(--primary)', flexShrink: 0 }}
                >
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                {s.phone ?? ''}
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ color: 'var(--primary)', flexShrink: 0 }}
                >
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                  <polyline points="22,6 12,13 2,6" />
                </svg>
                {s.email ?? ''}
              </span>
            </div>
          </div>
        </div>

        {canEdit && (
          <div className="card-actions">
            {onCreateAccess && !hasAccess && (
              <button
                type="button"
                onClick={() => onCreateAccess(s)}
                className="btn-icon btn-icon-green"
              >
                <span aria-hidden="true" style={{ fontSize: '1.1rem' }}>
                  🔑
                </span>
                Criar acesso
              </button>
            )}
            {onDeleteAccess && hasAccess && (
              <button
                type="button"
                onClick={() => onDeleteAccess(s)}
                className="btn-icon btn-icon-red"
              >
                Remover acesso
              </button>
            )}
            <button onClick={() => onEdit(s)} className="btn-icon btn-icon-orange">
              <span style={{ fontSize: '1.1rem' }}>✏️</span>Editar
            </button>
            {onDelete && (
              <button type="button" onClick={() => onDelete(s)} className="btn-icon btn-icon-red">
                <span style={{ fontSize: '1.1rem' }}>🗑️</span>Excluir
              </button>
            )}
          </div>
        )}
      </GlassCard>
    </li>
  );
}

export default function StaffPage() {
  const { data: session } = useSession();
  const { showToast } = useToast();
  const [confirmModal, confirm] = useConfirm();
  const [staff, setStaff] = useState<StaffMember[]>([]);

  const isAdmin =
    Boolean(session?.user) &&
    (!session?.user?.internalContactId ||
      (session?.user?.role || '').toLowerCase().includes('coordenador'));
  const isMaster = session?.user?.email?.split('@')[0]?.toLowerCase() === 'breno.camargo';
  const myContactId = session?.user?.internalContactId;
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [emailPrefix, setEmailPrefix] = useState('');
  const [originalEmail, setOriginalEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [accessContact, setAccessContact] = useState<StaffMember | null>(null);
  const staffFormId = 'staff-form';
  const [originalEmailPrefix, originalEmailDomain] = originalEmail.split('@');
  const emailDomain = (emailPrefix === originalEmailPrefix && originalEmailDomain) || EMAIL_DOMAIN;

  const carregarDados = useCallback(async () => {
    try {
      const { data } = await staffApi.list();
      if (data) {
        setStaff(
          data.map((s) => ({
            ...s,
            role: migrateRole(s.role || ''),
          })),
        );
      }
    } catch {
      showToast('Erro ao carregar dados', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    carregarDados(); // eslint-disable-line react-hooks/set-state-in-effect -- fetch inicial
  }, [carregarDados]);

  const resetForm = () => {
    setName('');
    setRole('');
    setEmailPrefix('');
    setOriginalEmail('');
    setPhone('');
    setEditingId(null);
    setIsModalOpen(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailPrefix.trim()) {
      showToast(
        isAdmin ? 'Informe o e-mail' : 'Peça ao administrador para cadastrar seu e-mail',
        'error',
      );
      return;
    }

    if (isAdmin && UNIQUE_ROLES.includes(role)) {
      const existing = staff.find((s) => s.role === role && s.id !== editingId);
      if (existing) {
        showToast(`Atenção: O cargo de ${role} já está ocupado por ${existing.name}.`, 'error');
        return;
      }
    }

    const payload = {
      name,
      email: `${emailPrefix.trim()}@${emailDomain}`,
      phone,
      ...(isAdmin && { role }),
    };

    try {
      const res = editingId
        ? await staffApi.update(editingId, payload)
        : await staffApi.create(payload);
      if (res.ok) {
        carregarDados();
        resetForm();
        showToast('Contato salvo com sucesso');
      } else {
        showToast(`Erro: ${res.error || 'Falha no servidor'}`, 'error');
      }
    } catch {
      showToast('Falha de conexão. Tente novamente.', 'error');
    }
  };

  const handleEdit = async (s: StaffMember) => {
    const res = await staffApi.getById(s.id);
    if (!res.data) {
      showToast('Erro ao carregar dados para edição.', 'error');
      return;
    }
    const full = res.data;
    setEditingId(full.id);
    setName(full.name);
    setRole(migrateRole(full.role || ''));
    const prefix = full.email?.split('@')[0] || '';
    setEmailPrefix(prefix);
    setOriginalEmail(full.email || '');
    setPhone(formatPhone(full.phone || ''));
    setIsModalOpen(true);
  };

  const handleDelete = async (member: StaffMember) => {
    const hasAccess = (member._count?.users ?? 0) > 0;
    const ok = await confirm({
      title: 'Excluir integrante',
      message: hasAccess
        ? `Excluir ${member.name} e remover o acesso vinculado? Técnicos vinculados ficarão sem responsável direto.`
        : `Tem certeza que deseja excluir '${member.name}'?`,
    });
    if (!ok) return;
    const res = await staffApi.delete(member.id, hasAccess);
    if (res.ok) {
      setStaff((current) => current.filter(({ id }) => id !== member.id));
      carregarDados();
      showToast('Contato excluído com sucesso');
    } else {
      showToast(res.error || 'Erro ao excluir integrante', 'error');
    }
  };

  const openAccessForm = async (member: StaffMember) => {
    const res = await staffApi.getById(member.id);
    if (res.data) setAccessContact(res.data);
    else showToast(res.error || 'Erro ao carregar integrante', 'error');
  };

  const handleDeleteAccess = async (member: StaffMember) => {
    const ok = await confirm({
      title: 'Remover acesso',
      message: `Remover o login de ${member.name}? O cadastro e os vínculos da equipe serão mantidos.`,
    });
    if (!ok) return;
    const res = await staffApi.deleteAccess(member.id);
    if (res.ok) {
      setStaff((current) =>
        current.map((s) => (s.id === member.id ? { ...s, _count: { users: 0 } } : s)),
      );
      showToast('Acesso removido com sucesso');
    } else {
      showToast(res.error || 'Erro ao remover acesso', 'error');
    }
  };

  const maintGroup = staff
    .filter((s) => MAINT_ROLES.includes(s.role))
    .sort((a, b) => getRank(a.role) - getRank(b.role));
  const escGroup = staff
    .filter((s) => !MAINT_ROLES.includes(s.role))
    .sort((a, b) => getRank(a.role) - getRank(b.role));

  return (
    <div style={{ padding: '4rem 2rem', maxWidth: '1000px', margin: '0 auto' }}>
      <div className="page-header">
        <div>
          <h1 className="title" style={{ margin: 0, fontSize: '3.2rem', letterSpacing: '-1.5px' }}>
            Painel da Equipe
          </h1>
          <p
            style={{
              color: 'var(--text-muted)',
              marginTop: '0.5rem',
              fontSize: '1.1rem',
              maxWidth: '450px',
            }}
          >
            Gerenciamento oficial de contatos internos e níveis de monitoramento operacional.
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => {
              resetForm();
              setIsModalOpen(true);
            }}
            className="btn-primary"
          >
            + Novo Integrante
          </button>
        )}
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={resetForm}
        title={editingId ? 'Editar Integrante' : 'Novo Integrante'}
        footer={
          <>
            <button type="submit" form={staffFormId} className="btn-primary" style={{ flex: 1 }}>
              {editingId ? 'Salvar Alterações' : 'Cadastrar'}
            </button>
            <button type="button" onClick={resetForm} className="btn-secondary" style={{ flex: 1 }}>
              Cancelar
            </button>
          </>
        }
      >
        <form
          id={staffFormId}
          onSubmit={handleSave}
          style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
        >
          <div className="form-field">
            <label htmlFor="staff-name" className="form-label">
              Nome Completo
            </label>
            <input
              id="staff-name"
              className="form-input"
              type="text"
              placeholder="Nome do integrante"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="staff-role" className="form-label">
              Cargo / Função
            </label>
            <select
              id="staff-role"
              className="form-input"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              disabled={!isAdmin}
              required
              style={{ cursor: 'pointer' }}
            >
              <option value="" disabled>
                Selecione um Cargo
              </option>
              <option value={TECHNICAL_LEADER_ROLE}>{TECHNICAL_LEADER_ROLE}</option>
              <option value="Supervisor">Supervisor</option>
              <option value="Coordenador">Coordenador</option>
              {ESCALATION_ROLES.map((escalationRole) => (
                <option key={escalationRole} value={escalationRole}>
                  {escalationRole}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="staff-email" className="form-label">
              E-mail
            </label>
            <div className="email-input-wrapper">
              <input
                id="staff-email"
                className="form-input"
                type="text"
                placeholder="usuário"
                value={emailPrefix}
                onChange={(e) => setEmailPrefix(e.target.value.split('@')[0])}
                readOnly={!isAdmin}
                required
              />
              <span className="email-domain-badge">@{emailDomain}</span>
            </div>
          </div>
          <div className="form-field">
            <label htmlFor="staff-phone" className="form-label">
              Celular
            </label>
            <input
              id="staff-phone"
              className="form-input"
              type="tel"
              placeholder="(11) 99999-9999"
              value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))}
              maxLength={15}
              required
            />
          </div>
        </form>
      </Modal>

      {accessContact && isMaster && (
        <CreateAccessModal
          contact={accessContact}
          onClose={() => setAccessContact(null)}
          onCreated={(id) =>
            setStaff((current) =>
              current.map((member) =>
                member.id === id ? { ...member, _count: { users: 1 } } : member,
              ),
            )
          }
        />
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '3rem' }}>
        <section>
          <SectionHeader icon="🛠️" label="Manutenção de Sistemas" />
          {maintGroup.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', paddingLeft: '2.5rem' }}>
              Não há contatos técnicos registrados.
            </p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {maintGroup.map((s, i) => (
                <StaffItem
                  key={s.id}
                  s={s}
                  index={i}
                  onEdit={handleEdit}
                  onDelete={
                    isAdmin && s.id !== myContactId && (isMaster || !(s._count?.users ?? 0))
                      ? handleDelete
                      : undefined
                  }
                  canEdit={isAdmin || s.id === myContactId}
                  onCreateAccess={
                    isMaster && canCreateTeamAccess(s.role) ? openAccessForm : undefined
                  }
                  onDeleteAccess={isMaster ? handleDeleteAccess : undefined}
                />
              ))}
            </ul>
          )}
        </section>
        <section>
          <SectionHeader icon="📈" label="Escalonamento e Gestão" />
          {escGroup.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', paddingLeft: '2.5rem' }}>
              Não há contatos de gestão registrados.
            </p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {escGroup.map((s, i) => (
                <StaffItem
                  key={s.id}
                  s={s}
                  index={i + maintGroup.length}
                  onEdit={handleEdit}
                  onDelete={
                    isAdmin && s.id !== myContactId && (isMaster || !(s._count?.users ?? 0))
                      ? handleDelete
                      : undefined
                  }
                  canEdit={isAdmin || s.id === myContactId}
                />
              ))}
            </ul>
          )}
        </section>
      </div>

      {confirmModal}
    </div>
  );
}
