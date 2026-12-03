import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';

import { ApiUtils, requireAuthWithScope, requireMasterAccount } from '@/lib/api-utils';
import { canCreateTeamAccess, migrateRole, UNIQUE_ROLES } from '@/lib/constants';
import prisma from '@/lib/prisma';
import { internalContactSchema, teamAccessEmailSchema } from '@/lib/schemas';

/**
 * GET /api/internal-contacts/[id]
 * Retorna dados completos (sem máscara) — usado nos formulários de edição.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;

  if (result.auth.scope === 'filtered' && params.id !== result.auth.internalContactId) {
    return ApiUtils.error('Sem permissão', null, 403);
  }

  if (!params.id || !/^c[a-z0-9]{24}$/.test(params.id)) {
    return ApiUtils.error('ID inválido', null, 400);
  }

  const contact = await prisma.internalContact.findUnique({ where: { id: params.id } });
  if (!contact) return ApiUtils.error('Contato não encontrado', null, 404);
  return ApiUtils.success(contact);
}

export async function PUT(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  // Escopo filtrado: só pode editar o próprio contato
  if (result.auth.scope === 'filtered' && params.id !== result.auth.internalContactId) {
    return ApiUtils.error('Você só pode editar seu próprio contato', null, 403);
  }

  try {
    if (!params.id || !/^c[a-z0-9]{24}$/.test(params.id)) {
      return ApiUtils.error('ID inválido', null, 400);
    }
    const body = await request.json();

    const validation = internalContactSchema.safeParse(body);
    if (!validation.success) {
      return ApiUtils.error(validation.error.issues[0]?.message ?? 'Dados inválidos', null, 400);
    }

    const data = validation.data;
    const role =
      result.auth.scope === 'all' && data.role !== undefined ? migrateRole(data.role) : undefined;

    // Transaction para garantir atomicidade na validação de cargo único
    const updated = await prisma.$transaction(
      async (tx) => {
        const linked = await tx.internalContact.findUnique({
          where: { id: params.id, users: { some: {} } },
          select: {
            role: true,
            email: true,
            _count: { select: { users: { where: { mustChangePassword: true } } } },
          },
        });
        if (
          linked &&
          role !== undefined &&
          migrateRole(linked.role ?? '') !== role &&
          !(canCreateTeamAccess(linked.role) && canCreateTeamAccess(role))
        ) {
          return { error: ApiUtils.error('Este integrante tem um acesso vinculado', null, 409) };
        }
        if (role && UNIQUE_ROLES.includes(role)) {
          const existing = await tx.internalContact.findFirst({
            where: {
              role,
              id: { not: params.id },
            },
          });
          if (existing) {
            throw new Error(
              `UNIQUE_ROLE:O cargo de '${data.role}' já está ocupado por ${existing.name}.`,
            );
          }
        }

        let email: string | undefined = data.email;
        if (linked && canCreateTeamAccess(linked.role)) {
          if (email.toLowerCase() === linked.email?.trim().toLowerCase()) {
            email = undefined;
          } else {
            if (result.auth.scope !== 'all') {
              return {
                error: ApiUtils.error(
                  'Apenas o administrador pode alterar o e-mail de acesso',
                  null,
                  403,
                ),
              };
            }
            const accessEmail = teamAccessEmailSchema.safeParse(email);
            if (!accessEmail.success) {
              return {
                error: ApiUtils.error(
                  'Informe um e-mail corporativo válido para manter o acesso',
                  null,
                  400,
                ),
              };
            }
            email = accessEmail.data;
            const username = email.split('@')[0];
            const firstAccess = linked._count.users > 0;
            await tx.user.updateMany({
              where: { internalContactId: params.id },
              data: {
                username,
                resetToken: null,
                resetTokenExpiry: null,
                ...(firstAccess && {
                  password: await bcrypt.hash(username, 10),
                  passwordChangedAt: new Date(),
                }),
              },
            });
          }
        }

        return {
          contact: await tx.internalContact.update({
            where: { id: params.id },
            data: {
              name: ApiUtils.capitalizeName(data.name),
              role: role === '' ? null : role,
              phone: data.phone,
              email,
            },
          }),
        };
      },
      { isolationLevel: 'Serializable' },
    );
    if (updated.error) return updated.error;
    return ApiUtils.success(updated.contact);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg.startsWith('UNIQUE_ROLE:')) {
      return ApiUtils.error(msg.replace('UNIQUE_ROLE:', ''), null, 400);
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return ApiUtils.error('Já existe um acesso com esse e-mail', null, 409);
      }
      if (error.code === 'P2034') {
        return ApiUtils.error('O cadastro mudou. Atualize a lista e tente novamente.', null, 409);
      }
    }
    console.error('[Staff] Falha ao atualizar contato', error instanceof Error ? error.name : null);
    return ApiUtils.error('Erro ao atualizar contato', null, 500);
  }
}

export async function DELETE(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  if (result.auth.scope === 'filtered') {
    return ApiUtils.error('Apenas o coordenador pode alterar a equipe interna', null, 403);
  }

  try {
    if (!params.id || !/^c[a-z0-9]{24}$/.test(params.id)) {
      return ApiUtils.error('ID inválido', null, 400);
    }
    const removeAccess = new URL(request.url).searchParams.get('removeAccess') === 'true';
    if (removeAccess) {
      const master = await requireMasterAccount();
      if (master.error) return master.error;
    }
    const actorId = result.session.user?.id;
    if (removeAccess && !actorId) {
      return ApiUtils.error('Entre novamente para excluir um acesso vinculado', null, 401);
    }
    await prisma.$transaction(
      async (tx) => {
        if (removeAccess) {
          await tx.user.deleteMany({
            where: { internalContactId: params.id, id: { not: actorId } },
          });
        }
        // Impede que uma conta mantenha acesso após perder o vínculo com a equipe.
        await tx.internalContact.delete({ where: { id: params.id, users: { none: {} } } });
      },
      { isolationLevel: 'Serializable' },
    );
    return ApiUtils.success({ success: true });
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        return ApiUtils.error(
          'Não foi possível excluir. Confira o vínculo do integrante e atualize a lista.',
          null,
          409,
        );
      }
      if (error.code === 'P2034') {
        return ApiUtils.error('O cadastro mudou. Atualize a lista e tente novamente.', null, 409);
      }
    }
    return ApiUtils.error('Erro ao excluir contato', error);
  }
}
