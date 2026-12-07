import type { PrismaClient } from '@prisma/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { mockDeep } from 'vitest-mock-extended';
import { mockReset } from 'vitest-mock-extended';

vi.mock('@/lib/prisma', async () => {
  const { mockDeep } = await import('vitest-mock-extended');
  return { default: mockDeep<PrismaClient>() };
});

vi.mock('next/server', () => ({
  NextResponse: {
    json: vi.fn((data: any, opts: any) => ({
      json: async () => data,
      status: opts?.status || 200,
      data,
    })),
  },
}));

const mockGetServerSession = vi
  .fn()
  .mockResolvedValue({ user: { name: 'Admin', role: 'Coordenador' } });
vi.mock('next-auth', () => ({
  getServerSession: (...args: any[]) => mockGetServerSession(...args),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { GET } from '@/app/api/stats/route';
import prisma from '@/lib/prisma';

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;
const statsRequest = new Request('http://localhost/api/stats?year=2027');

beforeEach(() => {
  mockReset(prismaMock);
  mockGetServerSession.mockResolvedValue({ user: { name: 'Admin', role: 'Coordenador' } });
});

describe('GET /api/stats', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const response = await GET(statsRequest);

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns correct counts and aggregates pendingTechs server-side', async () => {
    prismaMock.client.count.mockResolvedValue(5);
    prismaMock.professional.count.mockResolvedValue(3);
    prismaMock.contract.findMany.mockResolvedValue([
      { id: 'c1', professional: { name: 'Tec A' }, _count: { appointments: 2 } },
      { id: 'c2', professional: { name: 'Tec B' }, _count: { appointments: 1 } },
      { id: 'c3', professional: { name: 'Tec C' }, _count: { appointments: 0 } },
      { id: 'c4', professional: { name: 'Tec A' }, _count: { appointments: 0 } },
      { id: 'c5', professional: null, _count: { appointments: 0 } },
      { id: 'c6', professional: { name: 'Tec C' }, _count: { appointments: 0 } },
      { id: 'c7', professional: { name: 'Tec B' }, _count: { appointments: 0 } },
    ] as any);

    const response = await GET(statsRequest);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      clients: 5,
      professionals: 3,
      totalContracts: 7,
      contractsWithSchedule: 2,
    });
    // Pendentes: c3 (Tec C), c4 (Tec A), c5 (sem técnico), c6 (Tec C), c7 (Tec B).
    // Dedup + sort.
    expect(body.pendingTechs).toEqual(['Sem técnico', 'Tec A', 'Tec B', 'Tec C']);
    expect(prismaMock.contract.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          _count: {
            select: {
              appointments: {
                where: {
                  date: { gte: new Date('2027-01-01'), lt: new Date('2028-01-01') },
                  status: { not: 'CANCELLED' },
                },
              },
            },
          },
        }),
      }),
    );
    expect(prismaMock.appointment.findMany).not.toHaveBeenCalled();
    // Garantia explícita: shape antiga não vaza mais.
    expect(body).not.toHaveProperty('contractsDetail');
  });

  it('não seleciona client.name nem systemTypes na query de contratos', async () => {
    prismaMock.client.count.mockResolvedValue(0);
    prismaMock.professional.count.mockResolvedValue(0);
    prismaMock.contract.findMany.mockResolvedValue([]);

    await GET(statsRequest);

    const findManyCall = prismaMock.contract.findMany.mock.calls[0][0] as any;
    expect(findManyCall.select).toEqual({
      id: true,
      professional: { select: { name: true } },
      _count: { select: { appointments: { where: expect.any(Object) } } },
    });
  });

  it('returns zero counts when database is empty', async () => {
    prismaMock.client.count.mockResolvedValue(0);
    prismaMock.professional.count.mockResolvedValue(0);
    prismaMock.contract.findMany.mockResolvedValue([]);

    const response = await GET(statsRequest);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      clients: 0,
      professionals: 0,
      totalContracts: 0,
      contractsWithSchedule: 0,
      pendingTechs: [],
    });
  });

  it('returns 500 when a Prisma call throws', async () => {
    prismaMock.client.count.mockRejectedValue(new Error('DB connection failed'));
    prismaMock.professional.count.mockResolvedValue(0);
    prismaMock.contract.findMany.mockResolvedValue([]);

    const response = await GET(statsRequest);

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns 500 when contract.findMany throws', async () => {
    prismaMock.client.count.mockResolvedValue(2);
    prismaMock.professional.count.mockResolvedValue(1);
    prismaMock.contract.findMany.mockRejectedValue(new Error('findMany failure'));

    const response = await GET(statsRequest);

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });
});
