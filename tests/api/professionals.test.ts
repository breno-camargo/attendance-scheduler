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

const mockGetServerSession = vi.fn().mockResolvedValue({ user: { name: 'Admin' } });
vi.mock('next-auth', () => ({
  getServerSession: (...args: any[]) => mockGetServerSession(...args),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import {
  DELETE as DELETE_PROFESSIONAL,
  PUT as PUT_PROFESSIONAL,
} from '@/app/api/professionals/[id]/route';
import { GET, POST } from '@/app/api/professionals/route';
import { TECHNICAL_LEADER_ROLE } from '@/lib/constants';
import prisma from '@/lib/prisma';

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

beforeEach(() => {
  mockReset(prismaMock);
  prismaMock.internalContact.findUnique.mockResolvedValue({ role: 'Supervisor' } as any);
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1', name: 'Admin' } });
  prismaMock.auditLog.create.mockResolvedValue({} as any);
  delete process.env.EMAIL_DOMAIN;
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const mockProfessional = {
  id: 'clprof00000000000000000001',
  name: 'Carlos Silva',
  email: 'carlos@compasss.com.br',
  phone: '(11) 91234-5678',
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
};

const validProfessionalBody = {
  name: 'Carlos Silva',
  email: 'carlos@compasss.com.br',
  phone: '(11) 91234-5678',
  supervisorId: 'cabcdefghijklmnopqrstuvwx',
};

const filteredUser = {
  user: {
    id: 'supervisor-1',
    name: 'Supervisor',
    role: 'Supervisor',
    internalContactId: 'ccccccccccccccccccccccccc',
  },
};

// ---------------------------------------------------------------------------
// GET /api/professionals
// ---------------------------------------------------------------------------
describe('GET /api/professionals', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const response = await GET(new Request('http://localhost/api/professionals'));

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns a list of professionals on success', async () => {
    prismaMock.professional.findMany.mockResolvedValue([mockProfessional] as any);

    const response = await GET(new Request('http://localhost/api/professionals'));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0].name).toBe('Carlos Silva');
    expect(body[0].email).toBe('c****@compasss.com.br');
  });

  it('returns an empty array when no professionals exist', async () => {
    prismaMock.professional.findMany.mockResolvedValue([]);

    const response = await GET(new Request('http://localhost/api/professionals'));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual([]);
  });

  it('returns 500 when Prisma throws', async () => {
    prismaMock.professional.findMany.mockRejectedValue(new Error('DB unavailable'));

    const response = await GET(new Request('http://localhost/api/professionals'));

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// POST /api/professionals
// ---------------------------------------------------------------------------
describe('POST /api/professionals', () => {
  it('requires a responsible contact for an admin-created technician', async () => {
    const { supervisorId: _supervisorId, ...body } = validProfessionalBody;
    const response = await POST(
      new Request('http://localhost/api/professionals', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    );
    expect(response.status).toBe(400);
    expect(prismaMock.professional.create).not.toHaveBeenCalled();
  });

  it('rejects a responsible contact without a supervisor or leader role', async () => {
    prismaMock.internalContact.findUnique.mockResolvedValueOnce({
      role: 'Comercial Serviços',
    } as any);
    const response = await POST(
      new Request('http://localhost/api/professionals', {
        method: 'POST',
        body: JSON.stringify(validProfessionalBody),
      }),
    );
    expect(response.status).toBe(400);
    expect(prismaMock.professional.create).not.toHaveBeenCalled();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify(validProfessionalBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(401);
  });

  it('creates a professional and returns 201', async () => {
    prismaMock.professional.create.mockResolvedValue(mockProfessional as any);

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify(validProfessionalBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.name).toBe('Carlos Silva');
    expect(body.email).toBe('carlos@compasss.com.br');
    expect(prismaMock.professional.create).toHaveBeenCalledWith({
      data: validProfessionalBody,
    });
  });

  it.each(['Supervisor', TECHNICAL_LEADER_ROLE])(
    'assigns a technician to the signed-in %s',
    async (role) => {
      mockGetServerSession.mockResolvedValueOnce({ user: { ...filteredUser.user, role } });
      const supervisorId = filteredUser.user.internalContactId;
      prismaMock.professional.create.mockResolvedValue({ ...mockProfessional, supervisorId });

      const req = new Request('http://localhost/api/professionals', {
        method: 'POST',
        body: JSON.stringify({ ...validProfessionalBody, supervisorId }),
        headers: { 'Content-Type': 'application/json' },
      });

      const response = await POST(req);
      expect(response.status).toBe(201);
      expect(prismaMock.professional.create).toHaveBeenCalledWith({
        data: { ...validProfessionalBody, supervisorId },
      });
    },
  );

  it.each([
    { supervisorId: null },
    { supervisorId: '' },
    { supervisorId: 'cbbbbbbbbbbbbbbbbbbbbbbbb' },
    { contractIds: ['cbbbbbbbbbbbbbbbbbbbbbbbb'] },
  ])('blocks a team lead from bypassing the creation scope (%j)', async (fields) => {
    mockGetServerSession.mockResolvedValueOnce(filteredUser);
    const response = await POST(
      new Request('http://localhost/api/professionals', {
        method: 'POST',
        body: JSON.stringify({ ...validProfessionalBody, ...fields }),
      }),
    );
    expect(response.status).toBe(403);
    expect(prismaMock.professional.create).not.toHaveBeenCalled();
    expect(prismaMock.contract.updateMany).not.toHaveBeenCalled();
  });

  it('stores a full email as-is without appending a domain', async () => {
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.professional.create.mockImplementation(async ({ data }: any) => ({
      ...mockProfessional,
      email: data.email,
    }));

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ ...validProfessionalBody, phone: '' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const createCall = prismaMock.professional.create.mock.calls[0][0] as any;
    expect(createCall.data.email).toBe('carlos@compasss.com.br');
  });

  it('uses EMAIL_DOMAIN env var domain when set (full email stored correctly)', async () => {
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.professional.create.mockImplementation(async ({ data }: any) => ({
      ...mockProfessional,
      email: data.email,
    }));

    process.env.EMAIL_DOMAIN = 'minha-empresa.com.br';

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({
        ...validProfessionalBody,
        name: 'Ana Souza',
        email: 'ana@minha-empresa.com.br',
        phone: '',
      }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const createCall = prismaMock.professional.create.mock.calls[0][0] as any;
    expect(createCall.data.email).toBe('ana@minha-empresa.com.br');
  });

  it('capitalizes the professional name correctly (prepositions stay lowercase)', async () => {
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.professional.create.mockImplementation(async ({ data }: any) => ({
      ...mockProfessional,
      name: data.name,
    }));

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ ...validProfessionalBody, name: 'carlos silva de souza' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.name).toBe('Carlos Silva de Souza');
  });

  it('capitalizes names with multiple prepositions', async () => {
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.professional.create.mockImplementation(async ({ data }: any) => ({
      ...mockProfessional,
      name: data.name,
    }));

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ ...validProfessionalBody, name: 'joao da silva dos santos' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    const body = await response.json();
    expect(body.name).toBe('Joao da Silva dos Santos');
  });

  it('returns 400 when name is missing', async () => {
    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@compasss.com.br', phone: '' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns 400 when name is too short (less than 2 chars)', async () => {
    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ name: 'A', email: 'a@compasss.com.br', phone: '' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(400);
  });

  it('returns 400 when email format is invalid', async () => {
    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ name: 'Carlos Silva', email: 'not-an-email', phone: '' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns 400 when email is empty string', async () => {
    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ name: 'Carlos Silva', email: '', phone: '' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(400);
  });

  it('stores null for optional phone when not provided', async () => {
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.professional.create.mockImplementation(async ({ data }: any) => ({
      ...mockProfessional,
      phone: data.phone,
    }));

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify({ ...validProfessionalBody, phone: undefined }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const createCall = prismaMock.professional.create.mock.calls[0][0] as any;
    expect(createCall.data.phone).toBeNull();
  });

  it('returns 500 when Prisma create throws', async () => {
    prismaMock.professional.create.mockRejectedValue(new Error('Unique constraint on email'));

    const req = new Request('http://localhost/api/professionals', {
      method: 'POST',
      body: JSON.stringify(validProfessionalBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// PUT /api/professionals/[id]
// ---------------------------------------------------------------------------
describe('PUT /api/professionals/[id]', () => {
  const validProfessionalId = 'cabcdefghijklmnopqrstuvwx';

  it.each(['cbbbbbbbbbbbbbbbbbbbbbbbb', null, ''])(
    'blocks a filtered reassignment or unlink (%s)',
    async (supervisorId) => {
      mockGetServerSession.mockResolvedValueOnce(filteredUser);

      const req = new Request(`http://localhost/api/professionals/${validProfessionalId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...validProfessionalBody, supervisorId }),
        headers: { 'Content-Type': 'application/json' },
      });

      const response = await PUT_PROFESSIONAL(req, {
        params: Promise.resolve({ id: validProfessionalId }),
      });

      expect(response.status).toBe(403);
      expect(prismaMock.professional.update).not.toHaveBeenCalled();
    },
  );

  it('requires ownership in the update query when a team lead edits a technician', async () => {
    mockGetServerSession.mockResolvedValueOnce(filteredUser);
    const supervisorId = filteredUser.user.internalContactId;
    prismaMock.professional.findUnique.mockResolvedValue({
      ...mockProfessional,
      supervisorId,
    } as any);
    prismaMock.professional.update.mockResolvedValue({ ...mockProfessional, supervisorId });
    const response = await PUT_PROFESSIONAL(
      new Request(`http://localhost/api/professionals/${validProfessionalId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...validProfessionalBody, supervisorId }),
      }),
      { params: Promise.resolve({ id: validProfessionalId }) },
    );
    expect(response.status).toBe(200);
    expect(prismaMock.professional.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: validProfessionalId, supervisorId } }),
    );
  });

  it('records the before and after values when a technician changes', async () => {
    prismaMock.professional.findUnique.mockResolvedValue({
      ...mockProfessional,
      supervisorId: validProfessionalBody.supervisorId,
    } as any);
    prismaMock.professional.update.mockResolvedValue({
      ...mockProfessional,
      name: 'Carlos Souza',
      supervisorId: validProfessionalBody.supervisorId,
    } as any);

    const response = await PUT_PROFESSIONAL(
      new Request(`http://localhost/api/professionals/${validProfessionalId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...validProfessionalBody, name: 'Carlos Souza' }),
      }),
      { params: Promise.resolve({ id: validProfessionalId }) },
    );

    expect(response.status).toBe(200);
    const log = prismaMock.auditLog.create.mock.calls[0]?.[0].data;
    expect(log).toMatchObject({
      action: 'PROFESSIONAL_UPDATED',
      entityId: validProfessionalId,
      actorLabel: 'Admin',
    });
    expect(JSON.parse(log?.metadataJson ?? '{}')).toMatchObject({
      before: { name: 'Carlos Silva' },
      after: { name: 'Carlos Souza' },
    });
  });

  it('does not audit a save without changes', async () => {
    const existing = {
      ...mockProfessional,
      supervisorId: validProfessionalBody.supervisorId,
    };
    prismaMock.professional.findUnique.mockResolvedValue(existing as any);
    prismaMock.professional.update.mockResolvedValue(existing as any);

    const response = await PUT_PROFESSIONAL(
      new Request(`http://localhost/api/professionals/${validProfessionalId}`, {
        method: 'PUT',
        body: JSON.stringify(validProfessionalBody),
      }),
      { params: Promise.resolve({ id: validProfessionalId }) },
    );

    expect(response.status).toBe(200);
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/professionals/[id]
// ---------------------------------------------------------------------------
describe('DELETE /api/professionals/[id]', () => {
  it('deletes a professional and writes PROFESSIONAL_DELETED audit log', async () => {
    const validProfessionalId = 'cabcdefghijklmnopqrstuvwx';
    const existingProfessional = { ...mockProfessional, id: validProfessionalId };
    prismaMock.professional.findUnique.mockResolvedValue(existingProfessional as any);
    prismaMock.$transaction.mockResolvedValue([
      { count: 0 },
      { count: 2 },
      { count: 5 },
      existingProfessional,
    ] as any);

    const req = new Request(`http://localhost/api/professionals/${validProfessionalId}`, {
      method: 'DELETE',
    });

    const response = await DELETE_PROFESSIONAL(req, {
      params: Promise.resolve({ id: validProfessionalId }),
    });

    expect(response.status).toBe(200);
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        actorLabel: 'Admin',
        action: 'PROFESSIONAL_DELETED',
        entityType: 'PROFESSIONAL',
        entityId: validProfessionalId,
        entityLabel: existingProfessional.name,
      }),
    });
    const data = prismaMock.auditLog.create.mock.calls[0][0].data;
    expect(JSON.parse(data.metadataJson ?? '{}')).toMatchObject({
      detachedContractCount: 2,
      detachedAppointmentCount: 5,
    });
  });
});
