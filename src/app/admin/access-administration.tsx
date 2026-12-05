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

import styles from './access-administration.module.css';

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

  const eligible = staff
    .filter((person) => canCreateTeamAccess(person.role))
    .sort((a, b) => Number((a._count?.users ?? 0) > 0) - Number((b._count?.users ?? 0) > 0));
  const activeCount = eligible.filter((person) => (person._count?.users ?? 0) > 0).length;
  const pendingCount = eligible.length - activeCount;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>ADMINISTRAÇÃO / CONTAS</span>
          <h1 className="title">Acessos ao sistema</h1>
          <p className={styles.intro}>
            Controle quem pode entrar no sistema. O cadastro e os dados da pessoa ficam em Equipe.
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link href="/admin/audit" className={styles.teamLink}>
            Histórico de alterações
          </Link>
          <Link href="/staff" className={styles.teamLink}>
            <span aria-hidden="true">↗</span> Ir para Equipe
          </Link>
        </div>
      </header>

      <div className={styles.overview} aria-label="Resumo dos acessos">
        <div className={styles.metric}>
          <span className={styles.metricLabel}>LOGINS ATIVOS</span>
          <strong>{loading ? '—' : activeCount}</strong>
          <span className={styles.metricDetail}>Podem acessar a própria equipe</span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>SEM LOGIN</span>
          <strong>{loading ? '—' : pendingCount}</strong>
          <span className={styles.metricDetail}>Aguardam criação de acesso</span>
        </div>
      </div>

      <section className={styles.section} aria-labelledby="access-list-title">
        <div className={styles.sectionHeading}>
          <div>
            <h2 id="access-list-title">Supervisores e líderes</h2>
            <p>Crie um login para permitir o acesso ou revogue um login existente.</p>
          </div>
          {!loading && <span className={styles.count}>{eligible.length} pessoas</span>}
        </div>

        <div className={styles.list}>
          {loading && <p className={styles.empty}>Carregando acessos...</p>}
          {!loading && eligible.length === 0 && (
            <p className={styles.empty}>
              Nenhum supervisor ou líder técnico cadastrado. Cadastre a pessoa em Equipe para criar
              um login.
            </p>
          )}
          {eligible.map((person) => {
            const hasAccess = (person._count?.users ?? 0) > 0;
            const initials = person.name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase())
              .join('');
            return (
              <GlassCard key={person.id} className={styles.card} hoverable={false}>
                <div className={styles.person}>
                  <span className={styles.avatar} aria-hidden="true">
                    {initials}
                  </span>
                  <div className={styles.identity}>
                    <strong>{person.name}</strong>
                    <span>{person.role}</span>
                  </div>
                </div>
                <div className={styles.cardActions}>
                  <span
                    className={`${styles.status} ${hasAccess ? styles.active : styles.inactive}`}
                  >
                    <span className={styles.statusDot} aria-hidden="true" />
                    {hasAccess ? 'Login ativo' : 'Sem login'}
                  </span>
                  {hasAccess ? (
                    <button
                      type="button"
                      className={styles.revokeButton}
                      onClick={() => deleteAccess(person)}
                    >
                      Revogar login
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.createButton}
                      onClick={() => createAccess(person)}
                    >
                      Criar login
                    </button>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      </section>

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
