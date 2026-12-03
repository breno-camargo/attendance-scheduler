import { Prisma, type PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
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
  POST as CREATE_ACCESS,
  DELETE as DELETE_ACCESS,
} from '@/app/api/internal-contacts/[id]/access/route';
import { PUT, DELETE } from '@/app/api/internal-contacts/[id]/route';
import { GET, POST } from '@/app/api/internal-contacts/route';
import { EMAIL_DOMAIN, ESCALATION_ROLES, TECHNICAL_LEADER_ROLE } from '@/lib/constants';
import prisma from '@/lib/prisma';

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

beforeEach(() => {
  mockReset(prismaMock);
  mockGetServerSession.mockResolvedValue({ user: { id: 'master-id', name: 'Admin' } });
  prismaMock.user.findUnique.mockResolvedValue({
    username: 'breno.camargo',
    active: true,
  } as never);
  // Mock $transaction to execute the callback with prismaMock as the transaction client
  prismaMock.$transaction.mockImplementation((cb: (tx: typeof prismaMock) => Promise<unknown>) =>
    cb(prismaMock),
  );
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
// Valid CUID-like id matching /^c[a-z0-9]{24}$/
const validId = 'cabcdefghijklmnopqrstuvwx';

const mockContact = {
  id: validId,
  name: 'Maria Oliveira',
  role: 'Supervisor',
  phone: '(11) 91234-5678',
  email: 'maria@compasss.com.br',
  supervisorId: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
};

const validContactBody = {
  name: 'Maria Oliveira',
  role: 'Supervisor',
  phone: '(11) 91234-5678',
  email: 'maria@compasss.com.br',
};

describe('POST /api/internal-contacts/[id]/access', () => {
  const createAccess = (body?: Record<string, unknown>) =>
    CREATE_ACCESS(
      new Request(`http://localhost/api/internal-contacts/${validId}/access`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: validId }) },
    );

  it('denies a supervisor account even for its own contact', async () => {
    prismaMock.user.findUnique.mockResolvedValueOnce({
      username: 'supervisor',
      active: true,
    } as never);
    mockGetServerSession.mockResolvedValueOnce({
      user: { id: 'supervisor-id', role: 'Supervisor', internalContactId: validId },
    });
    expect((await createAccess()).status).toBe(403);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('denies another admin account', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      username: 'outro.admin',
      active: true,
    } as never);
    expect((await createAccess()).status).toBe(403);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it.each([null, 'maria@example.test'])('rejects an unusable contact email (%s)', async (email) => {
    prismaMock.internalContact.findUnique.mockResolvedValue({
      ...mockContact,
      email,
      _count: { users: 0 },
    } as typeof mockContact);
    expect((await createAccess()).status).toBe(400);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('uses the email prefix as the hashed initial password and forces a password change', async () => {
    const contact = {
      ...mockContact,
      role: TECHNICAL_LEADER_ROLE,
      email: `maria.oliveira@${EMAIL_DOMAIN}`,
      _count: { users: 0 },
    };
    prismaMock.internalContact.findUnique.mockResolvedValue(contact);
    const user = { id: validId, name: contact.name } as Awaited<
      ReturnType<typeof prisma.user.create>
    >;
    prismaMock.user.create.mockResolvedValue(user);

    const response = await createAccess({ username: 'outro.usuario' });
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body).toEqual({
      email: `maria.oliveira@${EMAIL_DOMAIN}`,
      temporaryPassword: 'maria.oliveira',
    });
    const data = prismaMock.user.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      username: 'maria.oliveira',
      name: contact.name,
      internalContactId: validId,
      mustChangePassword: true,
    });
    expect(data.password).not.toBe(body.temporaryPassword);
    expect(await bcrypt.compare(body.temporaryPassword, data.password)).toBe(true);
    const audit = prismaMock.auditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ action: 'TEAM_ACCESS_CREATED', entityId: user.id });
    expect(JSON.stringify(audit)).not.toContain(body.temporaryPassword);
  });

  it('rejects an existing login tied to the same contact', async () => {
    const contact = { ...mockContact, _count: { users: 1 } };
    prismaMock.internalContact.findUnique.mockResolvedValue(contact);
    expect((await createAccess()).status).toBe(409);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('returns a conflict if another account already uses the username', async () => {
    const contact = { ...mockContact, _count: { users: 0 } };
    prismaMock.internalContact.findUnique.mockResolvedValue(contact);
    prismaMock.user.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Duplicate username', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    expect((await createAccess()).status).toBe(409);
  });

  it('rejects a role outside the team leads', async () => {
    const contact = { ...mockContact, role: 'Gerente', _count: { users: 0 } };
    prismaMock.internalContact.findUnique.mockResolvedValue(contact);
    expect((await createAccess()).status).toBe(400);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/internal-contacts/[id]/access', () => {
  const deleteAccess = () =>
    DELETE_ACCESS(
      new Request(`http://localhost/api/internal-contacts/${validId}/access`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: validId }) },
    );

  it('removes the login without deleting the contact', async () => {
    prismaMock.user.deleteMany.mockResolvedValue({ count: 1 });
    expect((await deleteAccess()).status).toBe(200);
    expect(prismaMock.user.deleteMany).toHaveBeenCalledWith({
      where: { internalContactId: validId, id: { not: 'master-id' } },
    });
    expect(prismaMock.internalContact.delete).not.toHaveBeenCalled();
  });

  it('denies another admin account', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      username: 'outro.admin',
      active: true,
    } as never);
    expect((await deleteAccess()).status).toBe(403);
    expect(prismaMock.user.deleteMany).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// GET /api/internal-contacts
// ---------------------------------------------------------------------------
describe('GET /api/internal-contacts', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const response = await GET(new Request('http://localhost/api/internal-contacts'));

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns a list of internal contacts on success', async () => {
    prismaMock.internalContact.findMany.mockResolvedValue([mockContact] as any);

    const response = await GET(new Request('http://localhost/api/internal-contacts'));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0].name).toBe('Maria Oliveira');
    expect(body[0].role).toBe('Supervisor');
    expect(prismaMock.internalContact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: undefined,
        include: { _count: { select: { users: true } } },
      }),
    );
  });

  it.each(['Supervisor', TECHNICAL_LEADER_ROLE])(
    'limits %s to their contact and the escalation contacts',
    async (role) => {
      mockGetServerSession.mockResolvedValueOnce({
        user: { role, internalContactId: validId },
      });
      prismaMock.internalContact.findMany.mockResolvedValue([]);

      const response = await GET(new Request('http://localhost/api/internal-contacts'));

      expect(response.status).toBe(200);
      expect(prismaMock.internalContact.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            OR: [
              { id: validId },
              { role: { in: [...ESCALATION_ROLES, 'Comercial Obras/Peças'], mode: 'insensitive' } },
            ],
          },
          include: undefined,
        }),
      );
    },
  );

  it('returns an empty array when no contacts exist', async () => {
    prismaMock.internalContact.findMany.mockResolvedValue([]);

    const response = await GET(new Request('http://localhost/api/internal-contacts'));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual([]);
  });

  it('returns 500 when Prisma throws', async () => {
    prismaMock.internalContact.findMany.mockRejectedValue(new Error('DB error'));

    const response = await GET(new Request('http://localhost/api/internal-contacts'));

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// POST /api/internal-contacts
// ---------------------------------------------------------------------------
describe('POST /api/internal-contacts', () => {
  it('creates an independent technical lead when a legacy request includes a supervisor', async () => {
    const leader = {
      ...mockContact,
      id: 'c000000000000000000000001',
      name: 'Líder Teste',
      role: 'Técnico de Sistemas (Líder)',
    };
    prismaMock.internalContact.create.mockResolvedValue(leader);
    const response = await POST(
      new Request('http://localhost/api/internal-contacts', {
        method: 'POST',
        body: JSON.stringify({
          ...validContactBody,
          name: leader.name,
          role: leader.role,
          supervisorId: validId,
        }),
      }),
    );

    expect(response.status).toBe(201);
    expect(prismaMock.internalContact.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: leader.role }),
      }),
    );
    expect(prismaMock.internalContact.create.mock.calls[0]?.[0].data).not.toHaveProperty(
      'supervisorId',
    );
    expect(prismaMock.internalContact.findUnique).not.toHaveBeenCalled();
  });
  it('returns 401 when unauthenticated', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify(validContactBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(401);
  });

  it('creates a contact and returns 201', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue(null);
    prismaMock.internalContact.create.mockResolvedValue(mockContact as any);

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify(validContactBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.name).toBe('Maria Oliveira');
    expect(body.role).toBe('Supervisor');
  });

  it('capitalizes the contact name correctly', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue(null);
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.internalContact.create.mockImplementation(async ({ data }: any) => ({
      ...mockContact,
      name: data.name,
    }));

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify({ ...validContactBody, name: 'maria de oliveira' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.name).toBe('Maria de Oliveira');
  });

  it('creates another supervisor when the team already has one', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue(mockContact);
    const newSupervisor = { ...mockContact, id: 'cdifferentid0000000000001', name: 'Ana Silva' };
    prismaMock.internalContact.create.mockResolvedValue(newSupervisor);

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify({ ...validContactBody, name: newSupervisor.name }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ name: newSupervisor.name, role: 'Supervisor' });
    expect(prismaMock.internalContact.findFirst).not.toHaveBeenCalled();
  });

  it('returns 400 when the Gerente role is already taken and error names the holder', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue({
      ...mockContact,
      role: 'Gerente',
      name: 'Pedro Costa',
    } as any);

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify({ ...validContactBody, role: 'Gerente' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('Gerente');
    expect(body.error).toContain('Pedro Costa');
  });

  it('allows non-unique roles without calling findFirst', async () => {
    prismaMock.internalContact.create.mockResolvedValue({
      ...mockContact,
      role: 'Tecnico',
    } as any);

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify({ ...validContactBody, role: 'Tecnico' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    expect(prismaMock.internalContact.findFirst).not.toHaveBeenCalled();
  });

  it('returns 400 when name is missing', async () => {
    const { name: _n, ...body } = validContactBody;

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(400);
    const resBody = await response.json();
    expect(resBody).toHaveProperty('error');
  });

  it('still allows omitting the role when contact details are provided', async () => {
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.internalContact.create.mockImplementation(async ({ data }: any) => ({
      ...mockContact,
      role: data.role,
      phone: data.phone,
      email: data.email,
    }));

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify({ ...validContactBody, role: undefined }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(201);
    const createCall = prismaMock.internalContact.create.mock.calls[0][0] as any;
    expect(createCall.data.role).toBeNull();
    expect(createCall.data.phone).toBe(validContactBody.phone);
    expect(createCall.data.email).toBe(validContactBody.email);
  });

  it.each([
    [{ email: undefined }, 'E-mail é obrigatório'],
    [{ phone: '  ' }, 'Celular é obrigatório'],
  ])('rejects a new contact with missing details (%j)', async (fields, message) => {
    const response = await POST(
      new Request('http://localhost/api/internal-contacts', {
        method: 'POST',
        body: JSON.stringify({ ...validContactBody, ...fields }),
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: message });
    expect(prismaMock.internalContact.create).not.toHaveBeenCalled();
  });

  it('returns 500 when Prisma create throws', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue(null);
    prismaMock.internalContact.create.mockRejectedValue(new Error('DB error'));

    const req = new Request('http://localhost/api/internal-contacts', {
      method: 'POST',
      body: JSON.stringify(validContactBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(req);

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// PUT /api/internal-contacts/[id]
// ---------------------------------------------------------------------------
describe('PUT /api/internal-contacts/[id]', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'PUT',
      body: JSON.stringify(validContactBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(401);
  });

  it('allows updating a contact to Supervisor when the team already has one', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue({
      ...mockContact,
      id: 'cdifferentid0000000000099',
    });
    prismaMock.internalContact.update.mockResolvedValue(mockContact);

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'PUT',
      body: JSON.stringify(validContactBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ name: 'Maria Oliveira', role: 'Supervisor' });
    expect(prismaMock.internalContact.findFirst).not.toHaveBeenCalled();
  });

  it('capitalizes the name when updating', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue(null);
    // @ts-expect-error — simplified mock return doesn't match full Prisma client type
    prismaMock.internalContact.update.mockImplementation(async ({ data }: any) => ({
      ...mockContact,
      name: data.name,
    }));

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'PUT',
      body: JSON.stringify({ ...validContactBody, name: 'joao dos santos' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.name).toBe('Joao dos Santos');
  });

  it('updates a linked team login together with the contact email', async () => {
    const linkedContact = { ...mockContact, _count: { users: 0 } };
    prismaMock.internalContact.findUnique.mockResolvedValue(linkedContact);
    const email = `maria.oliveira@${EMAIL_DOMAIN}`;
    prismaMock.internalContact.update.mockResolvedValue({ ...mockContact, email });
    const response = await PUT(
      new Request(`http://localhost/api/internal-contacts/${validId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...validContactBody, email }),
      }),
      { params: Promise.resolve({ id: validId }) },
    );
    expect(response.status).toBe(200);
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
      where: { internalContactId: validId },
      data: { username: 'maria.oliveira', resetToken: null, resetTokenExpiry: null },
    });
    expect(prismaMock.internalContact.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email }) }),
    );
  });

  it('updates the temporary password when the email changes before the first login', async () => {
    const linkedContact = { ...mockContact, _count: { users: 1 } };
    prismaMock.internalContact.findUnique.mockResolvedValue(linkedContact);
    const email = `maria.oliveira@${EMAIL_DOMAIN}`;
    prismaMock.internalContact.update.mockResolvedValue({ ...mockContact, email });
    const response = await PUT(
      new Request(`http://localhost/api/internal-contacts/${validId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...validContactBody, email }),
      }),
      { params: Promise.resolve({ id: validId }) },
    );
    expect(response.status).toBe(200);
    const data = prismaMock.user.updateMany.mock.calls[0]?.[0]?.data;
    expect(data).toMatchObject({
      username: 'maria.oliveira',
      passwordChangedAt: expect.any(Date),
    });
    expect(typeof data?.password).toBe('string');
    expect(await bcrypt.compare('maria.oliveira', String(data?.password))).toBe(true);
  });

  it('prevents a supervisor from renaming their own linked login', async () => {
    mockGetServerSession.mockResolvedValueOnce({
      user: { role: 'Supervisor', internalContactId: validId },
    });
    prismaMock.internalContact.findUnique.mockResolvedValue(mockContact);
    const response = await PUT(
      new Request(`http://localhost/api/internal-contacts/${validId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...validContactBody, email: `outro.usuario@${EMAIL_DOMAIN}` }),
      }),
      { params: Promise.resolve({ id: validId }) },
    );
    expect(response.status).toBe(403);
    expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.internalContact.update).not.toHaveBeenCalled();
  });

  it.each(['email', 'phone'])('rejects an edit clearing the required %s', async (field) => {
    const response = await PUT(
      new Request(`http://localhost/api/internal-contacts/${validId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...validContactBody, [field]: '' }),
      }),
      { params: Promise.resolve({ id: validId }) },
    );
    expect(response.status).toBe(400);
    expect(prismaMock.internalContact.update).not.toHaveBeenCalled();
  });

  it('returns 400 when updating to a UNIQUE role already held by another contact', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue({
      ...mockContact,
      id: 'cdifferentid0000000000099',
      name: 'Outro Gerente',
      role: 'Gerente',
    } as any);

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'PUT',
      body: JSON.stringify({ ...validContactBody, role: 'Gerente' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('Gerente');
  });

  it('allows updating own unique role (self excluded from conflict check)', async () => {
    // findFirst returns null because the only Gerente IS this contact
    // (excluded by `id: { not: params.id }`)
    prismaMock.internalContact.findFirst.mockResolvedValue(null);
    prismaMock.internalContact.update.mockResolvedValue(mockContact as any);

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'PUT',
      body: JSON.stringify({ ...validContactBody, role: 'Gerente' }),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(200);
    expect(prismaMock.internalContact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: validId } }),
      }),
    );
  });

  it('returns 400 when id does not match CUID pattern', async () => {
    const req = new Request('http://localhost/api/internal-contacts/bad-id', {
      method: 'PUT',
      body: JSON.stringify(validContactBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: 'bad-id' }) });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns 400 when name is missing', async () => {
    const { name: _n, ...bodyWithoutName } = validContactBody;

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'PUT',
      body: JSON.stringify(bodyWithoutName),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(400);
  });

  it('returns 500 when Prisma update throws', async () => {
    prismaMock.internalContact.findFirst.mockResolvedValue(null);
    prismaMock.internalContact.update.mockRejectedValue(new Error('Record not found'));

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'PUT',
      body: JSON.stringify(validContactBody),
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await PUT(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/internal-contacts/[id]
// ---------------------------------------------------------------------------
describe('DELETE /api/internal-contacts/[id]', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'DELETE',
    });

    const response = await DELETE(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(401);
  });

  it('deletes a contact and returns { success: true }', async () => {
    prismaMock.internalContact.delete.mockResolvedValue(mockContact as any);

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'DELETE',
    });

    const response = await DELETE(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ success: true });
  });

  it('calls prisma.internalContact.delete with the correct id', async () => {
    prismaMock.internalContact.delete.mockResolvedValue(mockContact as any);

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'DELETE',
    });

    await DELETE(req, { params: Promise.resolve({ id: validId }) });

    expect(prismaMock.internalContact.delete).toHaveBeenCalledWith({
      where: { id: validId, users: { none: {} } },
    });
    expect(prismaMock.user.deleteMany).not.toHaveBeenCalled();
  });

  it('requires explicit confirmation before deleting a contact with a linked account', async () => {
    prismaMock.internalContact.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: 'test',
      }),
    );
    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'DELETE',
    });
    const response = await DELETE(req, { params: Promise.resolve({ id: validId }) });
    expect(response.status).toBe(409);
    expect(prismaMock.user.deleteMany).not.toHaveBeenCalled();
  });

  it('removes linked access in the same transaction when an administrator confirms', async () => {
    mockGetServerSession.mockResolvedValueOnce({ user: { id: 'admin-id', name: 'Admin' } });
    prismaMock.internalContact.delete.mockResolvedValue(mockContact);
    prismaMock.user.deleteMany.mockResolvedValue({ count: 1 });
    const request = new Request(
      `http://localhost/api/internal-contacts/${validId}?removeAccess=true`,
      { method: 'DELETE' },
    );
    const response = await DELETE(request, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(200);
    expect(prismaMock.user.deleteMany).toHaveBeenCalledWith({
      where: { internalContactId: validId, id: { not: 'admin-id' } },
    });
    expect(prismaMock.internalContact.delete).toHaveBeenCalledWith({
      where: { id: validId, users: { none: {} } },
    });
    expect(prismaMock.$transaction).toHaveBeenCalledOnce();
  });

  it('does not allow a supervisor to delete their own contact or access', async () => {
    mockGetServerSession.mockResolvedValueOnce({
      user: { id: 'supervisor-id', role: 'Supervisor', internalContactId: validId },
    });
    const request = new Request(
      `http://localhost/api/internal-contacts/${validId}?removeAccess=true`,
      { method: 'DELETE' },
    );

    const response = await DELETE(request, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(403);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('returns 400 when id does not match CUID pattern', async () => {
    const req = new Request('http://localhost/api/internal-contacts/not-a-cuid', {
      method: 'DELETE',
    });

    const response = await DELETE(req, { params: Promise.resolve({ id: 'not-a-cuid' }) });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });

  it('returns 400 when id is empty string', async () => {
    const req = new Request('http://localhost/api/internal-contacts/', {
      method: 'DELETE',
    });

    const response = await DELETE(req, { params: Promise.resolve({ id: '' }) });

    expect(response.status).toBe(400);
  });

  it('returns 500 when Prisma delete throws (record not found)', async () => {
    prismaMock.internalContact.delete.mockRejectedValue(new Error('Record not found'));

    const req = new Request(`http://localhost/api/internal-contacts/${validId}`, {
      method: 'DELETE',
    });

    const response = await DELETE(req, { params: Promise.resolve({ id: validId }) });

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toHaveProperty('error');
  });
});
