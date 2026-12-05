import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';

import styles from './audit.module.css';

export const dynamic = 'force-dynamic';

type AuditSearchParams = Promise<{ type?: string; page?: string }>;

const fieldLabels: Record<string, string> = {
  name: 'Nome',
  phone: 'Telefone',
  email: 'E-mail',
  professionalId: 'Técnico responsável',
  supervisorId: 'Responsável direto',
  frequency: 'Frequência',
  visitsPerMonth: 'Visitas por mês',
  monthlyExtraVisitInJanuary: 'Visita extra em janeiro',
  systemTypes: 'Sistemas',
  targetMonths: 'Meses de visita',
  preferredDays: 'Dias preferenciais',
};

type Snapshot = Record<string, unknown>;

function readMetadata(value: string | null): { before: Snapshot; after: Snapshot } | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object') return null;
    const metadata = parsed as { before?: unknown; after?: unknown };
    if (!metadata.before || !metadata.after) return null;
    if (typeof metadata.before !== 'object' || typeof metadata.after !== 'object') return null;
    return { before: metadata.before as Snapshot, after: metadata.after as Snapshot };
  } catch {
    return null;
  }
}

function changedFields(before: Snapshot, after: Snapshot) {
  const previous = { ...before, ...(before.contract as Snapshot | null) };
  const current = { ...after, ...(after.contract as Snapshot | null) };
  delete previous.contract;
  delete current.contract;
  delete previous.id;
  delete current.id;
  return Object.keys(fieldLabels)
    .filter(
      (field) => JSON.stringify(previous[field] ?? null) !== JSON.stringify(current[field] ?? null),
    )
    .map((field) => ({
      label: fieldLabels[field],
      before: previous[field],
      after: current[field],
    }));
}

function displayValue(value: unknown) {
  if (value === null || value === undefined || value === '') return 'Não informado';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  return String(value);
}

export default async function AuditPage({ searchParams }: { searchParams: AuditSearchParams }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.sessionInvalidated || session.user.mustChangePassword) {
    redirect('/login');
  }
  const account = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { username: true, active: true },
  });
  if (!account?.active || account.username !== 'breno.camargo') redirect('/');

  const params = await searchParams;
  const type =
    params.type === 'CLIENT_UPDATED' || params.type === 'PROFESSIONAL_UPDATED'
      ? params.type
      : 'all';
  const parsedPage = Number(params.page);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 100) : 1;
  const logs = await prisma.auditLog.findMany({
    where: { action: type === 'all' ? { in: ['CLIENT_UPDATED', 'PROFESSIONAL_UPDATED'] } : type },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * 30,
    take: 31,
    select: {
      id: true,
      createdAt: true,
      action: true,
      actorLabel: true,
      entityLabel: true,
      metadataJson: true,
    },
  });
  const hasNext = logs.length > 30;
  const visibleLogs = logs.slice(0, 30);
  const pageUrl = (nextPage: number) =>
    `/admin/audit?type=${encodeURIComponent(type)}&page=${nextPage}`;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>ADMINISTRAÇÃO / HISTÓRICO</span>
          <h1>Alterações de cadastros</h1>
          <p>Veja quem editou clientes, contratos e técnicos, com os valores antes e depois.</p>
        </div>
        <Link href="/admin" className={styles.backLink}>
          Voltar aos acessos
        </Link>
      </header>

      <nav className={styles.filters} aria-label="Filtrar histórico">
        <Link href="/admin/audit" aria-current={type === 'all' ? 'page' : undefined}>
          Todos
        </Link>
        <Link
          href="/admin/audit?type=CLIENT_UPDATED"
          aria-current={type === 'CLIENT_UPDATED' ? 'page' : undefined}
        >
          Clientes e contratos
        </Link>
        <Link
          href="/admin/audit?type=PROFESSIONAL_UPDATED"
          aria-current={type === 'PROFESSIONAL_UPDATED' ? 'page' : undefined}
        >
          Técnicos
        </Link>
      </nav>

      <section className={styles.list} aria-label="Alterações recentes">
        {visibleLogs.length === 0 && (
          <p className={styles.empty}>
            Ainda não há alterações registradas neste filtro. O histórico começa com as próximas
            edições.
          </p>
        )}
        {visibleLogs.map((log) => {
          const metadata = readMetadata(log.metadataJson);
          const changes = metadata ? changedFields(metadata.before, metadata.after) : [];
          return (
            <article key={log.id} className={styles.card}>
              <div className={styles.cardHeader}>
                <div>
                  <span className={styles.kind}>
                    {log.action === 'CLIENT_UPDATED' ? 'Cliente e contrato' : 'Técnico'}
                  </span>
                  <h2>{log.entityLabel || 'Cadastro sem nome'}</h2>
                </div>
                <time dateTime={log.createdAt.toISOString()}>
                  {new Intl.DateTimeFormat('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                    timeZone: 'America/Sao_Paulo',
                  }).format(log.createdAt)}
                </time>
              </div>
              <p className={styles.actor}>
                Alterado por <strong>{log.actorLabel}</strong>
              </p>
              {changes.length > 0 ? (
                <div className={styles.changes}>
                  {changes.map((change) => (
                    <div key={change.label} className={styles.change}>
                      <strong>{change.label}</strong>
                      <span>{displayValue(change.before)}</span>
                      <span className={styles.arrow} aria-label="mudou para">
                        →
                      </span>
                      <span>{displayValue(change.after)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={styles.emptyDetail}>
                  Detalhes desta alteração não estão disponíveis.
                </p>
              )}
            </article>
          );
        })}
      </section>

      {(page > 1 || hasNext) && (
        <nav className={styles.pagination} aria-label="Páginas do histórico">
          {page > 1 && <Link href={pageUrl(page - 1)}>← Anterior</Link>}
          <span>Página {page}</span>
          {hasNext && <Link href={pageUrl(page + 1)}>Próxima →</Link>}
        </nav>
      )}
    </main>
  );
}
