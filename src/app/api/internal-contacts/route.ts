import { ApiUtils, getClientIp, parsePagination, requireAuthWithScope } from '@/lib/api-utils';
import { ESCALATION_ROLES, migrateRole, UNIQUE_ROLES } from '@/lib/constants';
import prisma from '@/lib/prisma';
import { checkApiRateLimit } from '@/lib/rate-limit';
import { internalContactSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

/**
 * GET /api/internal-contacts?page=1&limit=200
 */
export async function GET(request: Request) {
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;

  const allowed = await checkApiRateLimit(getClientIp(request));
  if (!allowed)
    return ApiUtils.error('Muitas requisições. Tente novamente em alguns minutos.', null, 429);

  try {
    const { skip, take } = parsePagination(request.url);
    const { auth } = result;
    const contacts = await prisma.internalContact.findMany({
      where:
        auth.scope === 'filtered'
          ? {
              OR: [
                { id: auth.internalContactId },
                {
                  role: { in: [...ESCALATION_ROLES, 'Comercial Obras/Peças'], mode: 'insensitive' },
                },
              ],
            }
          : undefined,
      orderBy: { createdAt: 'desc' },
      include: auth.scope === 'all' ? { _count: { select: { users: true } } } : undefined,
      skip,
      take,
    });
    return ApiUtils.success(ApiUtils.maskPII(contacts));
  } catch (error: unknown) {
    return ApiUtils.error('Erro ao buscar equipe interna', error);
  }
}

export async function POST(request: Request) {
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;
  if (result.auth.scope === 'filtered') {
    return ApiUtils.error('Apenas o coordenador pode alterar a equipe interna', null, 403);
  }

  try {
    const body = await request.json();

    const validation = internalContactSchema.safeParse(body);
    if (!validation.success) {
      return ApiUtils.error(validation.error.issues[0]?.message ?? 'Dados inválidos', null, 400);
    }

    const data = validation.data;
    const role = migrateRole(data.role || '');

    // transação pra não ter race condition se dois requests tentarem
    // criar o mesmo cargo único ao mesmo tempo
    const contact = await prisma.$transaction(
      async (tx) => {
        if (UNIQUE_ROLES.includes(role)) {
          const existing = await tx.internalContact.findFirst({
            where: { role },
          });
          if (existing) {
            throw new Error(
              `UNIQUE_ROLE:O cargo de '${data.role}' já está ocupado por ${existing.name}.`,
            );
          }
        }

        return tx.internalContact.create({
          data: {
            name: ApiUtils.capitalizeName(data.name),
            role: role || null,
            phone: data.phone,
            email: data.email,
          },
        });
      },
      { isolationLevel: 'Serializable' },
    );

    return ApiUtils.success(contact, 201);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg.startsWith('UNIQUE_ROLE:')) {
      return ApiUtils.error(msg.replace('UNIQUE_ROLE:', ''), null, 400);
    }
    return ApiUtils.error('Erro ao cadastrar equipe', error);
  }
}
