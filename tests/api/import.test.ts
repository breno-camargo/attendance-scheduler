import type { PrismaClient } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { mockDeep } from 'vitest-mock-extended';
import { mockReset } from 'vitest-mock-extended';

const excelMock = vi.hoisted(() => ({
  worksheets: [] as any[],
}));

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

const mockGetServerSession = vi.fn();
vi.mock('next-auth', () => ({
  getServerSession: (...args: any[]) => mockGetServerSession(...args),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

const mockCheckImportRateLimit = vi.fn();
const mockCheckPreviewRateLimit = vi.fn();
vi.mock('@/lib/rate-limit', () => ({
  checkImportRateLimit: (...args: any[]) => mockCheckImportRateLimit(...args),
  checkPreviewRateLimit: (...args: any[]) => mockCheckPreviewRateLimit(...args),
}));

const mockAudit = vi.fn();
vi.mock('@/lib/audit', () => ({ audit: (...args: any[]) => mockAudit(...args) }));

vi.mock('exceljs', () => ({
  default: {
    Workbook: vi.fn(function Workbook() {
      return {
        xlsx: { load: vi.fn().mockResolvedValue(undefined) },
        get worksheets() {
          return excelMock.worksheets;
        },
      };
    }),
  },
}));

import { POST } from '@/app/api/import/route';
import prisma from '@/lib/prisma';

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

function makeRequest(file: any = makeFile()) {
  return {
    headers: new Headers(),
    formData: vi.fn(async () => ({
      get: (key: string) => (key === 'file' ? file : null),
    })),
  } as any as Request;
}

function makeFile(overrides: Partial<File> = {}) {
  return {
    name: 'clientes.xlsx',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    size: 1024,
    arrayBuffer: vi.fn(async () => new ArrayBuffer(8)),
    ...overrides,
  } as any as File;
}

function makeSheet(rowCount: number) {
  return {
    rowCount,
    getRow(rowNumber: number) {
      if (rowNumber === 1) {
        return {
          eachCell: (_opts: unknown, cb: (cell: { value: string }, col: number) => void) => {
            cb({ value: 'Cliente' }, 1);
          },
        };
      }
      return {
        getCell: () => ({ value: `Cliente ${rowNumber}` }),
      };
    },
  };
}

function makeCompleteSheet(clientPhone = '') {
  const headers = ['Cliente', 'Técnico', 'Escopo', 'Sistemas', 'Telefone'];
  const values = ['Cliente Teste', 'Técnico Teste', 'Supervisor Teste', 'CFTV', clientPhone];
  return {
    rowCount: 2,
    getRow(rowNumber: number) {
      if (rowNumber === 1)
        return {
          eachCell: (_opts: unknown, cb: (cell: { value: string }, col: number) => void) =>
            headers.forEach((value, index) => cb({ value }, index + 1)),
        };
      return { getCell: (column: number) => ({ value: values[column - 1] }) };
    },
  };
}

const adminSession = { user: { id: 'admin-1', name: 'Admin' } };
const filteredSession = {
  user: {
    id: 'supervisor-1',
    name: 'Supervisor',
    role: 'Supervisor',
    internalContactId: 'contact-1',
  },
};

beforeEach(() => {
  mockReset(prismaMock);
  vi.clearAllMocks();
  excelMock.worksheets = [];
  mockGetServerSession.mockResolvedValue(adminSession);
  mockCheckImportRateLimit.mockResolvedValue(true);
  mockCheckPreviewRateLimit.mockResolvedValue(true);
});

describe('POST /api/import', () => {
  it('flags a masked phone before importing it', async () => {
    excelMock.worksheets = [makeCompleteSheet('(11) 9****-7005')];
    prismaMock.professional.findMany.mockResolvedValue([]);
    prismaMock.client.findMany.mockResolvedValue([]);
    prismaMock.internalContact.findMany.mockResolvedValue([
      { id: 'supervisor-1', name: 'Supervisor Teste', role: 'Supervisor' },
    ] as any);

    const response = await POST(makeRequest());
    expect(response.status).toBe(200);
    expect((await response.json()).rowStatuses[0]).toMatchObject({ status: 'error' });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('shows a preview without writing and requires corrections before confirmation', async () => {
    excelMock.worksheets = [makeCompleteSheet()];
    prismaMock.professional.findMany.mockResolvedValue([]);
    prismaMock.client.findMany.mockResolvedValue([]);
    prismaMock.internalContact.findMany.mockResolvedValue([
      { id: 'supervisor-1', name: 'Supervisor Teste', role: 'Supervisor' },
    ] as any);

    const preview = await POST(makeRequest());
    expect(preview.status).toBe(200);
    expect((await preview.json()).preview).toBe(true);
    expect((await preview.json()).rowStatuses[0].status).toBe('ready');
    expect((await preview.json()).summary).toMatchObject({
      contracts: 1,
      clients: 1,
      technicians: 1,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();

    const rows = (await preview.json()).rows.map((row: Record<string, string>) => ({
      ...row,
      Escopo: '',
    }));
    const confirmation = await POST({
      headers: new Headers(),
      formData: async () => ({
        get: (key: string) => (key === 'rows' ? JSON.stringify(rows) : null),
      }),
    } as unknown as Request);
    expect(confirmation.status).toBe(400);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('confirms valid rows inside one transaction', async () => {
    prismaMock.professional.findMany.mockResolvedValue([
      { id: 'tech-1', name: 'Técnico Teste', supervisorId: 'supervisor-1' },
    ] as any);
    prismaMock.client.findMany.mockResolvedValue([
      { id: 'client-1', name: 'Cliente Teste', contracts: [] },
    ] as any);
    prismaMock.internalContact.findMany.mockResolvedValue([
      { id: 'supervisor-1', name: 'Supervisor Teste', role: 'Supervisor' },
    ] as any);
    prismaMock.$transaction.mockImplementation(
      (callback: (tx: typeof prismaMock) => Promise<unknown>) => callback(prismaMock),
    );

    const rows = [
      {
        Cliente: 'Cliente Teste',
        Técnico: 'Técnico Teste',
        Escopo: 'Supervisor Teste',
        Sistemas: 'CFTV',
      },
    ];
    const response = await POST({
      headers: new Headers(),
      formData: async () => ({
        get: (key: string) => (key === 'rows' ? JSON.stringify(rows) : null),
      }),
    } as unknown as Request);

    expect(response.status).toBe(200);
    expect(prismaMock.$transaction).toHaveBeenCalledOnce();
    expect(prismaMock.contract.createMany).toHaveBeenCalledOnce();
  });

  it('marks a repeated contract inside the spreadsheet before saving', async () => {
    prismaMock.professional.findMany.mockResolvedValue([
      { id: 'tech-1', name: 'Técnico Teste', supervisorId: 'supervisor-1' },
    ] as any);
    prismaMock.client.findMany.mockResolvedValue([
      { id: 'client-1', name: 'Cliente Teste', contracts: [] },
    ] as any);
    prismaMock.internalContact.findMany.mockResolvedValue([
      { id: 'supervisor-1', name: 'Supervisor Teste', role: 'Supervisor' },
    ] as any);
    const row = {
      Cliente: 'Cliente Teste',
      Técnico: 'Técnico Teste',
      Escopo: 'Supervisor Teste',
      Sistemas: 'CFTV',
    };
    const response = await POST({
      headers: new Headers(),
      formData: async () => ({
        get: (key: string) =>
          key === 'rows' ? JSON.stringify([row, row]) : key === 'preview' ? 'true' : null,
      }),
    } as unknown as Request);
    const preview = await response.json();
    expect(preview.rowStatuses.map((entry: { status: string }) => entry.status)).toEqual([
      'ready',
      'duplicate',
    ]);
    expect(preview.summary).toMatchObject({ contracts: 1, duplicates: 1 });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
  it('retorna 401 sem sessão', async () => {
    mockGetServerSession.mockResolvedValueOnce(null);

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
  });

  it('bloqueia usuários com escopo filtrado', async () => {
    mockGetServerSession.mockResolvedValueOnce(filteredSession);
    const request = makeRequest();

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(request.formData).not.toHaveBeenCalled();
  });

  it('aplica rate limit antes de processar o arquivo', async () => {
    mockCheckPreviewRateLimit.mockResolvedValueOnce(false);
    const request = makeRequest();

    const response = await POST(request);

    expect(response.status).toBe(429);
    expect(mockCheckPreviewRateLimit).toHaveBeenCalledWith('import:admin-1');
    expect(request.formData).toHaveBeenCalledOnce();
  });

  it('rejeita planilhas acima do limite de linhas', async () => {
    excelMock.worksheets = [makeSheet(502)];

    const response = await POST(makeRequest());

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('Máximo permitido: 500 linhas');
    expect(prismaMock.client.createMany).not.toHaveBeenCalled();
    expect(prismaMock.contract.createMany).not.toHaveBeenCalled();
  });
});
