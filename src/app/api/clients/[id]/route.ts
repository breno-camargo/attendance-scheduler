import {
  ApiUtils,
  getScopedProfessionalIds,
  requireAuthWithScope,
  requireClientInScope,
  requireProfessionalInScope,
} from '@/lib/api-utils';
import { writeAuditLog } from '@/lib/audit-log';
import { monthlyVisitSettings } from '@/lib/monthly-visits';
import prisma from '@/lib/prisma';
import { updateClientSchema } from '@/lib/schemas';

/** GET /api/clients/[id] — dados completos para edição, dentro do escopo do usuário. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  if (!id || !/^c[a-z0-9]{24}$/.test(id)) return ApiUtils.error('ID inválido', null, 400);

  try {
    const scopeError = await requireClientInScope(result.auth, id);
    if (scopeError) return scopeError;
    const profIds = await getScopedProfessionalIds(result.auth);
    const client = await prisma.client.findUnique({
      where: { id },
      include: {
        contracts: {
          where: profIds ? { professionalId: { in: profIds } } : undefined,
          include: {
            professional: { select: { id: true, name: true, email: true, phone: true } },
          },
        },
      },
    });
    if (!client) return ApiUtils.error('Cliente não encontrado', null, 404);
    return ApiUtils.success(client);
  } catch (error: unknown) {
    return ApiUtils.error('Erro ao carregar cliente', error);
  }
}

/**
 * PUT /api/clients/[id]
 * Atualiza o nome do cliente e os dados do seu contrato principal.
 * Se o contrato não existir, cria um novo automaticamente.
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

    const validation = updateClientSchema.safeParse(body);
    if (!validation.success) {
      return ApiUtils.error(validation.error.issues[0]?.message ?? 'Dados inválidos', null, 400);
    }

    const data = validation.data;
    const clientScopeError = await requireClientInScope(auth, id);
    if (clientScopeError) return clientScopeError;
    const professionalScopeError = await requireProfessionalInScope(auth, data.professionalId);
    if (professionalScopeError) return professionalScopeError;

    const professional = await prisma.professional.findUnique({
      where: { id: data.professionalId },
      select: { supervisorId: true },
    });
    if (!professional) return ApiUtils.error('Técnico não encontrado', null, 404);
    if (!professional.supervisorId) {
      return ApiUtils.error(
        'Vincule o técnico a um supervisor antes de salvar o contrato',
        null,
        400,
      );
    }

    const client = await prisma.client.findUnique({
      where: { id },
      include: {
        contracts: {
          select: {
            id: true,
            professionalId: true,
            frequency: true,
            visitsPerMonth: true,
            monthlyExtraVisitInJanuary: true,
            systemTypes: true,
            targetMonths: true,
            preferredDays: true,
          },
        },
      },
    });

    if (!client) {
      return ApiUtils.error('Cliente não encontrado', null, 404);
    }

    const contractId = client.contracts[0]?.id;

    const updatedClient = await prisma.client.update({
      where: { id },
      data: {
        name: ApiUtils.capitalizeName(data.name),
        phone: data.phone === '' ? null : data.phone,
        contracts: contractId
          ? {
              update: {
                where: { id: contractId },
                data: {
                  professionalId: data.professionalId,
                  systemTypes: data.systemTypes || null,
                  ...monthlyVisitSettings(data),
                  frequency: data.frequency || 'MONTHLY',
                  targetMonths: data.targetMonths || null,
                  preferredDays: data.preferredDays || null,
                },
              },
            }
          : {
              create: {
                professionalId: data.professionalId,
                systemTypes: data.systemTypes || 'SDAI',
                ...monthlyVisitSettings(data),
                frequency: data.frequency || 'MONTHLY',
                targetMonths: data.targetMonths || null,
                preferredDays: data.preferredDays || null,
              },
            },
      },
      include: {
        contracts: {
          include: {
            professional: { select: { id: true, name: true, email: true, phone: true } },
          },
        },
      },
    });

    const before = {
      name: client.name,
      phone: client.phone,
      contract: client.contracts[0] ?? null,
    };
    const contract =
      updatedClient.contracts.find((item) => item.id === contractId) ?? updatedClient.contracts[0];
    const after = {
      name: updatedClient.name,
      phone: updatedClient.phone,
      contract: contract
        ? {
            id: contract.id,
            professionalId: contract.professionalId,
            frequency: contract.frequency,
            visitsPerMonth: contract.visitsPerMonth,
            monthlyExtraVisitInJanuary: contract.monthlyExtraVisitInJanuary,
            systemTypes: contract.systemTypes,
            targetMonths: contract.targetMonths,
            preferredDays: contract.preferredDays,
          }
        : null,
    };
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      await writeAuditLog({
        session,
        action: 'CLIENT_UPDATED',
        entityType: 'CLIENT',
        entityId: id,
        entityLabel: updatedClient.name,
        metadata: { before, after },
      });
    }

    return ApiUtils.success(updatedClient);
  } catch (error: unknown) {
    return ApiUtils.error('Erro ao atualizar cliente', error);
  }
}

/**
 * DELETE /api/clients/[id]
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
    const clientScopeError = await requireClientInScope(auth, id);
    if (clientScopeError) return clientScopeError;

    const existing = await prisma.client.findUnique({
      where: { id },
      select: { id: true, name: true, contracts: { select: { id: true } } },
    });
    if (!existing) {
      return ApiUtils.error('Cliente não encontrado', null, 404);
    }

    await prisma.client.delete({ where: { id } });
    await writeAuditLog({
      session,
      action: 'CLIENT_DELETED',
      entityType: 'CLIENT',
      entityId: existing.id,
      entityLabel: existing.name,
      metadata: { contractCount: existing.contracts.length },
    });
    return ApiUtils.success({ success: true });
  } catch (error: unknown) {
    return ApiUtils.error('Erro ao excluir cliente', error);
  }
}
