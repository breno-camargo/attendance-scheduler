import { Prisma } from '@prisma/client';

import { ApiUtils, professionalScopeWhere, requireAuthWithScope } from '@/lib/api-utils';
import { writeAuditLog } from '@/lib/audit-log';
import { toDateKey } from '@/lib/date-utils';
import { getHolidaysForYear } from '@/lib/holidays';
import prisma from '@/lib/prisma';
import { renumberContractVisits } from '@/lib/schedule-service';
import { appointmentSwapSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const result = await requireAuthWithScope();
  if ('error' in result) return result.error;

  const validation = appointmentSwapSchema.safeParse(await request.json().catch(() => null));
  if (!validation.success)
    return ApiUtils.error('Selecione duas visitas em datas diferentes', null, 400);
  const { firstId, secondId, firstDay, secondDay } = validation.data;

  try {
    const scope = professionalScopeWhere(result.auth);
    const swapped = await prisma.$transaction(
      async (tx) => {
        const appointments = await tx.appointment.findMany({
          where: { id: { in: [firstId, secondId] }, ...(scope && { professional: scope }) },
          select: { id: true, date: true, contractId: true, professionalId: true, type: true },
        });
        const first = appointments.find(({ id }) => id === firstId);
        const second = appointments.find(({ id }) => id === secondId);
        if (!first || !second) {
          return { error: ApiUtils.error('Visitas indisponíveis para troca', null, 404) };
        }
        if (!first.professionalId || first.professionalId !== second.professionalId) {
          return { error: ApiUtils.error('Escolha duas visitas do mesmo técnico', null, 400) };
        }
        if (toDateKey(first.date) !== firstDay || toDateKey(second.date) !== secondDay) {
          return {
            error: ApiUtils.error(
              'As datas mudaram. Atualize a agenda e tente de novo.',
              null,
              409,
            ),
          };
        }

        const years = new Set([first.date.getUTCFullYear(), second.date.getUTCFullYear()]);
        const anyFixedHoliday = [...years].some((year) =>
          getHolidaysForYear(year).some(({ date }) => date === firstDay || date === secondDay),
        );
        const customHoliday =
          !anyFixedHoliday &&
          (await tx.holiday.findFirst({
            where: {
              fixed: false,
              OR: [firstDay, secondDay].map((day) => ({
                date: { gte: new Date(day), lt: new Date(new Date(day).getTime() + 86_400_000) },
              })),
            },
            select: { id: true },
          }));
        if (anyFixedHoliday || customHoliday) {
          return {
            error: ApiUtils.error('Não é possível trocar uma visita para um feriado', null, 400),
          };
        }

        await tx.appointment.update({ where: { id: first.id }, data: { date: second.date } });
        await tx.appointment.update({ where: { id: second.id }, data: { date: first.date } });

        const contracts = new Set(
          [first, second]
            .filter(({ type }) => type === 'VISITA_TECNICA')
            .map(({ contractId }) => contractId),
        );
        for (const contractId of contracts) {
          if (!contractId) continue;
          for (const year of years) {
            await renumberContractVisits(contractId, year, {
              transaction: tx,
              preserveCustomObservations: true,
            });
          }
        }
        return { first, second };
      },
      { isolationLevel: 'Serializable' },
    );
    if (swapped.error) return swapped.error;

    await writeAuditLog({
      session: result.session,
      action: 'APPOINTMENTS_SWAPPED',
      entityType: 'APPOINTMENT',
      entityId: firstId,
      metadata: { secondId, firstDate: swapped.first.date, secondDate: swapped.second.date },
    });
    return ApiUtils.success({ success: true });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2025', 'P2034'].includes(error.code)
    ) {
      return ApiUtils.error('A agenda mudou. Atualize e tente de novo.', null, 409);
    }
    return ApiUtils.error('Erro ao trocar as datas das visitas', error);
  }
}
