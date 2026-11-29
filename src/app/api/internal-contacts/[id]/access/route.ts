import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';

import { ApiUtils, rateLimitKeyFromSession, requireAuthWithScope } from '@/lib/api-utils';
import { writeAuditLog } from '@/lib/audit-log';
import { canCreateTeamAccess, EMAIL_DOMAIN } from '@/lib/constants';
import prisma from '@/lib/prisma';
import { checkApiRateLimit } from '@/lib/rate-limit';
import { teamAccessEmailSchema } from '@/lib/schemas';

export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  if (result.auth.scope !== 'all' || result.session.user?.mustChangePassword) {
    return ApiUtils.error('Apenas o administrador pode criar acessos', null, 403);
  }

  const { id } = await props.params;
  if (!/^c[a-z0-9]{24}$/.test(id)) return ApiUtils.error('ID inválido', null, 400);

  try {
    if (
      !(await checkApiRateLimit(`team-access:${rateLimitKeyFromSession(result.session, request)}`))
    ) {
      return ApiUtils.error('Muitas tentativas. Aguarde um instante e tente novamente.', null, 429);
    }

    const created = await prisma.$transaction(
      async (tx) => {
        const contact = await tx.internalContact.findUnique({
          where: { id },
          select: { name: true, role: true, email: true, _count: { select: { users: true } } },
        });
        if (!contact) return { error: ApiUtils.error('Integrante não encontrado', null, 404) };
        if (!canCreateTeamAccess(contact.role)) {
          return {
            error: ApiUtils.error('O acesso é para supervisores e líderes técnicos', null, 400),
          };
        }
        if (contact._count.users > 0) {
          return {
            error: ApiUtils.error('Este integrante já tem um acesso cadastrado', null, 409),
          };
        }
        const email = teamAccessEmailSchema.safeParse(contact.email);
        if (!email.success) {
          return {
            error: ApiUtils.error(
              `Cadastre um e-mail @${EMAIL_DOMAIN} válido em Equipe para criar o acesso.`,
              null,
              400,
            ),
          };
        }
        const username = email.data.split('@')[0];
        return {
          email: email.data,
          temporaryPassword: username,
          user: await tx.user.create({
            data: {
              username,
              name: contact.name,
              password: await bcrypt.hash(username, 10),
              internalContactId: id,
              mustChangePassword: true,
            },
            select: { id: true, name: true },
          }),
        };
      },
      { isolationLevel: 'Serializable' },
    );
    if (created.error) return created.error;

    await writeAuditLog({
      session: result.session,
      action: 'TEAM_ACCESS_CREATED',
      entityType: 'USER',
      entityId: created.user.id,
      entityLabel: created.user.name,
      metadata: { internalContactId: id },
    });

    return NextResponse.json(
      { email: created.email, temporaryPassword: created.temporaryPassword },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return ApiUtils.error('Já existe um acesso com esse e-mail', null, 409);
      }
      if (error.code === 'P2034' || error.code === 'P2003') {
        return ApiUtils.error(
          'O cadastro foi alterado. Atualize a lista e tente novamente.',
          null,
          409,
        );
      }
    }
    // Erros de escrita do Prisma podem incluir o hash da senha.
    console.error('[TeamAccess] Falha ao criar acesso', error instanceof Error ? error.name : null);
    return ApiUtils.error('Erro ao criar acesso', null, 500);
  }
}
