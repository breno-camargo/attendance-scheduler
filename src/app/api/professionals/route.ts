import {
  ApiUtils,
  getClientIp,
  parsePagination,
  professionalScopeWhere,
  requireAuthWithScope,
} from '@/lib/api-utils';
import { canCreateTeamAccess } from '@/lib/constants';
import prisma from '@/lib/prisma';
import { checkApiRateLimit } from '@/lib/rate-limit';
import { professionalSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

/**
 * GET /api/professionals?page=1&limit=200
 * Retorna técnicos cadastrados.
 */
export async function GET(request: Request) {
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  const { auth } = result;

  const allowed = await checkApiRateLimit(getClientIp(request));
  if (!allowed)
    return ApiUtils.error('Muitas requisições. Tente novamente em alguns minutos.', null, 429);

  try {
    const { skip, take } = parsePagination(request.url);
    const professionals = await prisma.professional.findMany({
      where: professionalScopeWhere(auth),
      include: { supervisor: { select: { id: true, name: true, role: true } } },
      // orderBy via localeCompare abaixo — Postgres default é case-sensitive e não trata acentos
      orderBy: { id: 'asc' },
      skip,
      take,
    });
    professionals.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

    return ApiUtils.success(ApiUtils.maskPII(professionals));
  } catch (error: unknown) {
    return ApiUtils.error('Falha ao listar técnicos', error);
  }
}

/**
 * POST /api/professionals
 * Cria um novo técnico com validação de dados (Ponto 3 da Auditoria).
 */
export async function POST(request: Request) {
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  const { auth } = result;

  try {
    const body = await request.json();

    // Validação com Zod
    const validation = professionalSchema.safeParse(body);
    if (!validation.success) {
      return ApiUtils.error('Dados inválidos', validation.error.format(), 400);
    }

    const { name, email, phone, supervisorId, contractIds } = validation.data;
    const responsibleId = auth.scope === 'filtered' ? auth.internalContactId : supervisorId;
    if (!responsibleId) {
      return ApiUtils.error('Selecione um responsável direto para o técnico', null, 400);
    }
    if (auth.scope === 'filtered') {
      if (supervisorId !== undefined && supervisorId !== auth.internalContactId) {
        return ApiUtils.error(
          'O técnico deve ficar vinculado ao responsável da sua equipe',
          null,
          403,
        );
      }
      if (contractIds?.length) {
        return ApiUtils.error(
          'Apenas o administrador pode vincular contratos sem técnico',
          null,
          403,
        );
      }
    }

    const responsible = await prisma.internalContact.findUnique({
      where: { id: responsibleId },
      select: { role: true },
    });
    if (!responsible || !canCreateTeamAccess(responsible.role)) {
      return ApiUtils.error('Responsável direto inválido', null, 400);
    }

    const data = {
      name: ApiUtils.capitalizeName(name),
      email,
      phone: phone || null,
      supervisorId: responsibleId,
    };
    const professional = contractIds?.length
      ? await prisma.$transaction(async (tx) => {
          const created = await tx.professional.create({ data });
          await tx.contract.updateMany({
            where: { id: { in: contractIds }, professionalId: null },
            data: { professionalId: created.id },
          });
          return created;
        })
      : await prisma.professional.create({ data });

    return ApiUtils.success(professional, 201);
  } catch (error: unknown) {
    return ApiUtils.error('Erro interno ao criar técnico', error);
  }
}
