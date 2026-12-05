import { Prisma } from '@prisma/client';

import { ApiUtils, professionalScopeWhere, requireAuthWithScope } from '@/lib/api-utils';
import { writeAuditLog } from '@/lib/audit-log';
import { canCreateTeamAccess } from '@/lib/constants';
import prisma from '@/lib/prisma';
import { professionalSchema } from '@/lib/schemas';

/**
 * GET /api/professionals/[id]
 * Retorna dados completos (sem máscara) de um técnico — usado nos formulários de edição.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  const { auth } = result;

  const { id } = params;
  if (!id || !/^c[a-z0-9]{24}$/.test(id)) {
    return ApiUtils.error('ID inválido', null, 400);
  }

  const prof = await prisma.professional.findUnique({
    where: { id, ...professionalScopeWhere(auth) },
    include: { supervisor: { select: { id: true, name: true, role: true } } },
  });

  if (!prof) {
    if (auth.scope === 'filtered') return ApiUtils.error('Sem permissão', null, 403);
    return ApiUtils.error('Técnico não encontrado', null, 404);
  }
  return ApiUtils.success(prof);
}

/**
 * PUT /api/professionals/[id]
 * Atualiza os dados de um técnico existente.
 */
export async function PUT(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  const { auth, session } = result;

  try {
    const { id } = params;
    if (!id || !/^c[a-z0-9]{24}$/.test(id)) {
      return ApiUtils.error('ID inválido', null, 400);
    }

    const body = await request.json();

    const validation = professionalSchema.safeParse(body);
    if (!validation.success) {
      return ApiUtils.error('Dados inválidos', validation.error.format(), 400);
    }

    const data = validation.data;
    if (auth.scope === 'all' && !data.supervisorId) {
      return ApiUtils.error('Selecione um responsável direto para o técnico', null, 400);
    }
    if (
      auth.scope === 'filtered' &&
      data.supervisorId !== undefined &&
      data.supervisorId !== auth.internalContactId
    ) {
      return ApiUtils.error('Escolha um responsável da sua equipe', null, 403);
    }

    if (data.supervisorId) {
      const responsible = await prisma.internalContact.findUnique({
        where: { id: data.supervisorId },
        select: { role: true },
      });
      if (!responsible || !canCreateTeamAccess(responsible.role)) {
        return ApiUtils.error('Responsável direto inválido', null, 400);
      }
    }

    const existing = await prisma.professional.findUnique({
      where: { id, ...professionalScopeWhere(auth) },
      select: { name: true, email: true, phone: true, supervisorId: true },
    });
    if (!existing) {
      if (auth.scope === 'filtered') {
        return ApiUtils.error('Você não tem permissão para editar este técnico', null, 403);
      }
      return ApiUtils.error('Técnico não encontrado', null, 404);
    }

    const updated = await prisma.professional.update({
      where: { id, ...professionalScopeWhere(auth) },
      data: {
        name: ApiUtils.capitalizeName(data.name),
        email: data.email,
        phone: data.phone || null,
        supervisorId: data.supervisorId || undefined,
      },
    });

    const before = {
      name: existing.name,
      email: existing.email,
      phone: existing.phone,
      supervisorId: existing.supervisorId,
    };
    const after = {
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      supervisorId: updated.supervisorId,
    };
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      await writeAuditLog({
        session,
        action: 'PROFESSIONAL_UPDATED',
        entityType: 'PROFESSIONAL',
        entityId: id,
        entityLabel: updated.name,
        metadata: { before, after },
      });
    }

    return ApiUtils.success(updated);
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      if (auth.scope === 'filtered') {
        return ApiUtils.error('Você não tem permissão para editar este técnico', null, 403);
      }
      return ApiUtils.error('Técnico não encontrado', null, 404);
    }
    return ApiUtils.error('Erro ao editar técnico', error);
  }
}

/**
 * DELETE /api/professionals/[id]
 */
export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  const { auth, session } = result;

  try {
    const { id } = params;
    if (!id || !/^c[a-z0-9]{24}$/.test(id)) {
      return ApiUtils.error('ID inválido', null, 400);
    }

    const where = { id, ...professionalScopeWhere(auth) };
    const existing = await prisma.professional.findUnique({
      where,
      select: { id: true, name: true },
    });
    if (!existing) {
      if (auth.scope === 'filtered') {
        return ApiUtils.error('Você não tem permissão para excluir este técnico', null, 403);
      }
      return ApiUtils.error('Técnico não encontrado', null, 404);
    }

    const [, detachedContracts, detachedAppointments] = await prisma.$transaction([
      prisma.availability.deleteMany({ where: { professionalId: id } }),
      prisma.contract.updateMany({
        where: { professionalId: id },
        data: { professionalId: null },
      }),
      prisma.appointment.updateMany({
        where: { professionalId: id },
        data: { professionalId: null },
      }),
      prisma.professional.delete({ where }),
    ]);

    await writeAuditLog({
      session,
      action: 'PROFESSIONAL_DELETED',
      entityType: 'PROFESSIONAL',
      entityId: existing.id,
      entityLabel: existing.name,
      metadata: {
        detachedContractCount: detachedContracts.count,
        detachedAppointmentCount: detachedAppointments.count,
      },
    });

    return ApiUtils.success({ success: true });
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      if (auth.scope === 'filtered') {
        return ApiUtils.error('Você não tem permissão para excluir este técnico', null, 403);
      }
      return ApiUtils.error('Técnico não encontrado', null, 404);
    }
    return ApiUtils.error('Erro ao excluir técnico', error);
  }
}
