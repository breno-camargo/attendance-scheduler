import bcrypt from 'bcryptjs';
import { getServerSession } from 'next-auth';

import { ApiUtils } from '@/lib/api-utils';
import { audit } from '@/lib/audit';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { checkChangePasswordRateLimit } from '@/lib/rate-limit';
import { changePasswordSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.sessionInvalidated) {
    return ApiUtils.error('Não autorizado', null, 401);
  }

  try {
    const allowed = await checkChangePasswordRateLimit(session.user.id);
    if (!allowed) {
      return ApiUtils.error('Muitas tentativas. Aguarde alguns minutos.', null, 429);
    }

    const contentType = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (contentType !== 'application/json') {
      return ApiUtils.error('Envie os dados como JSON', null, 415);
    }
    const validation = changePasswordSchema.safeParse(await request.json().catch(() => null));
    if (!validation.success) {
      return ApiUtils.error(
        'A senha deve ter no mínimo 8 caracteres, com pelo menos uma letra e um número',
        null,
        400,
      );
    }
    const { currentPassword, newPassword } = validation.data;

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, password: true, active: true, mustChangePassword: true },
    });
    if (!user?.active) {
      return ApiUtils.error('Não autorizado', null, 401);
    }

    const firstAccess = session.user.mustChangePassword && user.mustChangePassword;
    if (!firstAccess) {
      if (!currentPassword) return ApiUtils.error('Informe a senha atual', null, 400);
      if (!(await bcrypt.compare(currentPassword, user.password))) {
        audit({ event: 'PASSWORD_CHANGE_FAILED', userId: session.user.id });
        return ApiUtils.error('Senha atual incorreta', null, 401);
      }
    }

    const samePassword = await bcrypt.compare(newPassword, user.password);
    if (samePassword) {
      return ApiUtils.error('A nova senha deve ser diferente da senha atual', null, 400);
    }

    const hash = await bcrypt.hash(newPassword, 10);
    const updated = await prisma.user.updateMany({
      where: {
        id: user.id,
        password: user.password,
        active: true,
        mustChangePassword: user.mustChangePassword,
      },
      data: { password: hash, mustChangePassword: false, passwordChangedAt: new Date() },
    });
    if (updated.count === 0) {
      return ApiUtils.error('A senha já foi alterada. Entre novamente para continuar.', null, 409);
    }

    audit({ event: 'PASSWORD_CHANGED', userId: session.user.id });

    return ApiUtils.success({ success: true });
  } catch (error: unknown) {
    console.error('[Auth] Falha ao alterar senha', error instanceof Error ? error.name : null);
    return ApiUtils.error('Erro ao alterar senha', null, 500);
  }
}
