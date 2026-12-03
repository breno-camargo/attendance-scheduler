import { z } from 'zod';

import { EMAIL_DOMAIN } from './constants';
import { parseSystemTypes } from './formatting';
import { parseMonthlyVisits } from './monthly-visits';

const cuidSchema = z.string().regex(/^c[a-z0-9]{24}$/, 'ID inválido');
const dateInputSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Data inválida')
  .refine((v) => !isNaN(Date.parse(v)), 'Data inválida');

export const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z
    .string()
    .min(8)
    .regex(/[a-zA-Z]/)
    .regex(/\d/),
});

// Esquema para Clientes (Prédios/Shoppings)
const clientFields = z.object({
  name: z.string().min(2, 'Nome do cliente é obrigatório').max(200),
  phone: z.string().max(20).optional().or(z.literal('')),
  visitsPerMonth: z
    .string()
    .or(z.number())
    .transform((v) => parseMonthlyVisits(v) || 2)
    .refine(
      (v) => v >= 1 && v <= 30 && Number.isInteger(v * 2),
      'Informe de 1 a 30 visitas, em passos de 0,5',
    ),
  monthlyExtraVisitInJanuary: z.boolean().optional(),
  frequency: z.enum(['MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL']),
  targetMonths: z.string().max(50).optional(),
  professionalId: z.string().max(50).optional(),
  // Normaliza tokens individualmente — protege contra inputs com espaço (Excel) ou case misto
  systemTypes: z
    .string()
    .max(200)
    .optional()
    .transform((v) => (v ? parseSystemTypes(v).join(',') : v)),
  preferredDays: z.string().max(20).optional(),
});

function validateMonthlyAlternation(data: z.output<typeof clientFields>, ctx: z.RefinementCtx) {
  if (data.visitsPerMonth % 1 === 0.5) {
    if (data.frequency !== 'MONTHLY') {
      ctx.addIssue({
        code: 'custom',
        path: ['frequency'],
        message: 'A alternância de visitas exige frequência mensal',
      });
    } else if (data.monthlyExtraVisitInJanuary === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['monthlyExtraVisitInJanuary'],
        message: 'Escolha a quantidade de visitas em janeiro',
      });
    }
  }
}

export const clientSchema = clientFields
  .extend({ professionalId: cuidSchema })
  .superRefine(validateMonthlyAlternation);

export const updateClientSchema = clientFields
  .extend({
    professionalId: cuidSchema,
    phone: clientFields.shape.phone.refine(
      (phone) => !phone?.includes('*'),
      'Informe o telefone completo',
    ),
  })
  .superRefine(validateMonthlyAlternation);

// Esquema para Profissionais (Técnicos)
export const professionalSchema = z.object({
  name: z.string().min(2, 'Nome do profissional é obrigatório').max(200),
  email: z.string().min(1, 'E-mail é obrigatório').max(200).email('E-mail inválido'),
  phone: z.string().max(20).optional().or(z.literal('')),
  supervisorId: cuidSchema.optional().nullable().or(z.literal('')),
  contractIds: z.array(cuidSchema).max(100).optional(),
});

// Esquema para Equipe Interna
export const internalContactSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório').max(200),
  role: z.string().max(100).optional().or(z.literal('')),
  phone: z
    .string({ error: 'Celular é obrigatório' })
    .trim()
    .min(1, 'Celular é obrigatório')
    .max(20),
  email: z
    .string({ error: 'E-mail é obrigatório' })
    .trim()
    .min(1, 'E-mail é obrigatório')
    .max(200)
    .email('Informe um e-mail válido'),
});

export const teamAccessEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .email()
  .refine((email) => email.endsWith(`@${EMAIL_DOMAIN.toLowerCase()}`));

// Esquema para Agendamentos Manuais
export const appointmentSchema = z.object({
  clientId: z.string().min(1, 'clientId é obrigatório'),
  professionalId: z.string().min(1, 'professionalId é obrigatório'),
  contractId: z.string().optional().nullable(),
  date: z
    .string()
    .min(1, 'Data é obrigatória')
    .refine((v) => !isNaN(Date.parse(v)), 'Data inválida'),
  type: z.enum(['VISITA_TECNICA', 'TESTE_SDAI']).default('VISITA_TECNICA'),
  observation: z.string().max(500).optional().default(''),
});

// Esquema para Atualização Parcial de Agendamento
export const appointmentSwapSchema = z
  .object({
    firstId: cuidSchema,
    secondId: cuidSchema,
    firstDay: z.iso.date(),
    secondDay: z.iso.date(),
  })
  .refine(
    ({ firstId, secondId, firstDay, secondDay }) => firstId !== secondId && firstDay !== secondDay,
  );

export const appointmentPatchSchema = z.object({
  type: z.enum(['VISITA_TECNICA', 'TESTE_SDAI']).optional(),
  observation: z.string().max(500).optional(),
  date: dateInputSchema.optional(),
});

export const scheduleYearSchema = z
  .number()
  .or(z.string().transform((value) => Number(value)))
  .pipe(z.number().int().min(2020).max(2100));

// Esquema para Geração de Agenda
export const generateScheduleSchema = z.object({
  professionalId: z.string().regex(/^c[a-z0-9]{24}$/, 'ID de profissional inválido'),
  year: scheduleYearSchema.default(() => new Date().getFullYear()),
});

// Esquema para Feriados
export const holidaySchema = z.object({
  date: z
    .string()
    .min(1, 'Data é obrigatória')
    .refine((v) => !isNaN(Date.parse(v)), 'Data inválida'),
  name: z.string().min(1, 'Nome do feriado é obrigatório').max(200),
});

const contactPersonSchema = z.object({
  action: z.string().optional(),
  contact: z.string().optional(),
  role: z.string(),
  name: z.string(),
  phone: z.string(),
  email: z.string(),
});

export const contactsSchema = z.object({
  maintenance: z.array(contactPersonSchema).max(20),
  escalation: z.array(contactPersonSchema).max(20),
});
