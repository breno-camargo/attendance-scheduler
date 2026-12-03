'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import CreateAccessModal from '@/components/staff/create-access-modal';
import { useConfirm } from '@/components/ui/confirm-modal';
import { GlassCard } from '@/components/ui/glass-card';
import { useToast } from '@/components/ui/toast';
import { staffApi } from '@/lib/api-client';
import { canCreateTeamAccess } from '@/lib/constants';
import type { InternalContact } from '@/types';

export default function AccessAdministration() {
  const { showToast } = useToast();
  const [confirmModal, confirm] = useConfirm();
  const [staff, setStaff] = useState<InternalContact[]>([]);
  const [selected, setSelected] = useState<InternalContact | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const result = await staffApi.list();
    if (result.data) setStaff(result.data);
    else showToast(result.error || 'Erro ao carregar equipe', 'error');
    setLoading(false);
  }, [showToast]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- fetch inicial
  }, [load]);

  const createAccess = async (contact: InternalContact) => {
    const result = await staffApi.getById(contact.id);
    if (result.data) setSelected(result.data);
    else showToast(result.error || 'Erro ao carregar integrante', 'error');
  };

  const deleteAccess = async (contact: InternalContact) => {
    const confirmed = await confirm({
      title: 'Revogar login',
      message: `Revogar o login de ${contact.name}? A pessoa continuará cadastrada na Equipe, mas não poderá entrar no sistema.`,
    });
    if (!confirmed) return;
    const result = await staffApi.deleteAccess(contact.id);
    if (result.ok) {
      setStaff((current) =>
        current.map((person) =>
          person.id === contact.id ? { ...person, _count: { users: 0 } } : person,
        ),
      );
      showToast('Login revogado com sucesso');
    } else {
      showToast(result.error || 'Erro ao revogar login', 'error');
    }
  };

  const eligible = staff.filter((person) => canCreateTeamAccess(person.role));

  return (
    <main style={{ maxWidth: '1000px', margin: '0 auto', padding: '4rem 2rem' }}>
      <div className="page-header">
        <div>
          <h1 className="title" style={{ margin: 0 }}>
            Acessos ao sistema
          </h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Crie ou revogue logins de supervisores e líderes técnicos. Os dados das pessoas ficam em
            Equipe.
          </p>
        </div>
        <Link href="/staff" className="btn-secondary">
          Abrir cadastro da equipe
        </Link>
      </div>

      <div style={{ display: 'grid', gap: '1rem', marginTop: '2rem' }}>
        {loading && <p>Carregando acessos...</p>}
        {!loading && eligible.length === 0 && <p>Nenhum supervisor ou líder técnico cadastrado.</p>}
        {eligible.map((person) => {
          const hasAccess = (person._count?.users ?? 0) > 0;
          return (
            <GlassCard
              key={person.id}
              style={{
                padding: '1.25rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>{person.name}</strong>
                <p style={{ margin: '0.25rem 0', color: 'var(--text-muted)' }}>
                  {person.role} · {hasAccess ? 'Login ativo' : 'Sem login'}
                </p>
              </div>
              {hasAccess ? (
                <button
                  type="button"
                  className="btn-icon btn-icon-red"
                  onClick={() => deleteAccess(person)}
                >
                  Revogar login
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-icon btn-icon-green"
                  onClick={() => createAccess(person)}
                >
                  Criar login
                </button>
              )}
            </GlassCard>
          );
        })}
      </div>

      {selected && (
        <CreateAccessModal
          contact={selected}
          onClose={() => setSelected(null)}
          onCreated={(id) =>
            setStaff((current) =>
              current.map((person) =>
                person.id === id ? { ...person, _count: { users: 1 } } : person,
              ),
            )
          }
        />
      )}
      {confirmModal}
    </main>
  );
}
