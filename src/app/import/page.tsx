'use client';

import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';

import { GlassCard } from '@/components/ui/glass-card';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';

interface ImportPreview {
  rows: Record<string, string>[];
  errors: string[];
  warnings: string[];
  rowStatuses: { status: 'ready' | 'existing' | 'duplicate' | 'error'; message: string }[];
  summary: {
    contracts: number;
    clients: number;
    technicians: number;
    existing: number;
    duplicates: number;
    errors: number;
  };
  supervisors: string[];
  technicians: string[];
  clients: string[];
}

const systemOptions = ['SDAI', 'CFTV', 'SAP', 'SCA', 'SAI'];
const dayOptions = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'];
const frequencyOptions = ['Mensal', 'Bimestral', 'Trimestral', 'Semestral', 'Anual'];

export default function ImportPage() {
  const { showToast } = useToast();
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [previewRows, setPreviewRows] = useState<Record<string, string>[] | null>(null);
  const [analysis, setAnalysis] = useState<ImportPreview | null>(null);
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [supervisors, setSupervisors] = useState<string[]>([]);
  const [technicians, setTechnicians] = useState<string[]>([]);
  const [clients, setClients] = useState<string[]>([]);
  const [newClientRows, setNewClientRows] = useState<Set<number>>(new Set());
  const [newTechnicianRows, setNewTechnicianRows] = useState<Set<number>>(new Set());
  const [bulkSupervisor, setBulkSupervisor] = useState('');
  const [bulkTechnician, setBulkTechnician] = useState('');
  const [importResult, setImportResult] = useState<{
    created: number;
    skipped: number;
    techsCreated: number;
    clientsCreated: number;
    errors: string[];
  } | null>(null);

  const downloadTemplate = async () => {
    // Dynamic import: exceljs é ~500KB; carrega só quando o user clica em baixar
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'CompaSSS';
    const ws = wb.addWorksheet('Contratos', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    // Colunas
    ws.columns = [
      { header: 'Cliente', key: 'cliente', width: 32 },
      { header: 'Telefone', key: 'telefone', width: 18 },
      { header: 'Sistemas', key: 'sistemas', width: 20 },
      { header: 'Visitas/Mês', key: 'visitas', width: 14 },
      { header: 'Frequência', key: 'frequencia', width: 16 },
      { header: 'Dias Preferidos', key: 'dias', width: 22 },
      { header: 'Técnico', key: 'tecnico', width: 24 },
      { header: 'Telefone Técnico', key: 'telTec', width: 18 },
      { header: 'Email Técnico', key: 'emailTec', width: 30 },
      { header: 'Escopo', key: 'escopo', width: 22 },
    ];

    // Estilo do cabeçalho
    const headerRow = ws.getRow(1);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1a1a2e' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = {
        bottom: { style: 'medium', color: { argb: 'FF6366f1' } },
      };
    });
    headerRow.height = 28;

    // Exemplos
    const examples = [
      [
        'Paulista Office Park',
        '(11) 99999-0000',
        'SDAI,CFTV',
        2,
        'Mensal',
        'Seg,Qua,Sex',
        'João Silva',
        '(11) 97777-0000',
        'joao.silva',
        'Gabriel Domingos',
      ],
      [
        'Shopping Center Norte',
        '(11) 98888-0000',
        'SDAI',
        1,
        'Mensal',
        '',
        'João Silva',
        '',
        '',
        'Gabriel Domingos',
      ],
      [
        'Condomínio Alphaville',
        '',
        'SCA,SAP',
        1,
        'Trimestral',
        'Ter,Qui',
        'Maria Santos',
        '(11) 96666-0000',
        'maria.santos',
        'Victor Lopes',
      ],
    ];

    examples.forEach((row) => {
      const added = ws.addRow(row);
      added.eachCell((cell) => {
        cell.font = { size: 10, color: { argb: 'FF666666' }, italic: true };
      });
    });

    // Data validation (dropdowns) nas linhas 2 a 200
    for (let r = 2; r <= 200; r++) {
      // Visitas/Mês
      ws.getCell(`D${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"1,2,3,4,5,6,7,8,9,10"'],
        showErrorMessage: true,
      };

      // Frequência
      ws.getCell(`E${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Mensal,Bimestral,Trimestral,Semestral,Anual"'],
        showErrorMessage: true,
      };

      // Dias Preferidos
      ws.getCell(`F${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Seg,Ter,Qua,Qui,Sex,Qua;Sex,Seg;Qua;Sex,Ter;Qui"'],
        showErrorMessage: true,
        errorStyle: 'warning' as 'warning',
        errorTitle: 'Dias',
        error: 'Selecione da lista ou digite (separe com vírgula)',
      };
    }

    // Gera e baixa
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template_contratos_compasss.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = useCallback(
    async (file: File) => {
      setLoading(true);
      try {
        const formData = new FormData();
        formData.append('file', file);

        const res = await fetch('/api/import', {
          method: 'POST',
          body: formData,
        });

        const data = await res.json();

        if (!res.ok) {
          showToast(data.error || 'Erro ao importar', 'error');
          return;
        }

        if (data.preview) {
          setPreviewRows(data.rows);
          setAnalysis(data);
          const firstError = data.rowStatuses.findIndex(
            (row: { status: string }) => row.status === 'error',
          );
          setReviewIndex(firstError < 0 ? data.rows.length : firstError);
          setPreviewErrors(data.errors);
          setPreviewWarnings(data.warnings);
          setSupervisors(data.supervisors);
          setTechnicians(data.technicians);
          setClients(data.clients);
          setNewTechnicianRows(new Set());
          setNewClientRows(new Set());
          setImportResult(null);
          return;
        }
        setImportResult({
          created: data.created,
          skipped: data.skipped,
          techsCreated: data.techsCreated || 0,
          clientsCreated: data.clientsCreated || 0,
          errors: data.errors || [],
        });
      } catch {
        showToast('Falha de conexão. Tente novamente.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [showToast],
  );

  const confirmImport = async () => {
    if (!previewRows || !analysis || analysis.errors.length) return;
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('rows', JSON.stringify(previewRows));
      const response = await fetch('/api/import', { method: 'POST', body: formData });
      const data = await response.json();
      if (!response.ok) {
        setPreviewErrors(Array.isArray(data.details) ? data.details : [data.error]);
        setAnalysis(null);
        return;
      }
      setPreviewRows(null);
      setAnalysis(null);
      setReviewIndex(null);
      setPreviewErrors([]);
      setPreviewWarnings([]);
      setImportResult(data);
    } catch {
      showToast('Falha de conexão. Tente novamente.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const editRow = (index: number, key: string, value: string) => {
    setPreviewRows(
      (current) =>
        current?.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)) ??
        null,
    );
    setPreviewErrors([]);
    setAnalysis(null);
  };

  const refreshAnalysis = async (): Promise<ImportPreview | null> => {
    if (!previewRows) return null;
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('rows', JSON.stringify(previewRows));
      formData.append('preview', 'true');
      const response = await fetch('/api/import', { method: 'POST', body: formData });
      const data = await response.json();
      if (!response.ok) {
        setPreviewErrors(Array.isArray(data.details) ? data.details : [data.error]);
        return null;
      }
      setAnalysis(data);
      setPreviewErrors(data.errors);
      setPreviewWarnings(data.warnings);
      setSupervisors(data.supervisors);
      setTechnicians(data.technicians);
      setClients(data.clients);
      return data;
    } catch {
      showToast('Falha ao analisar a planilha.', 'error');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const advanceReview = async () => {
    if (reviewIndex === null || !previewRows) return;
    const current = await refreshAnalysis();
    if (!current) return;
    if (current.rowStatuses[reviewIndex]?.status === 'error') return;
    const nextError = current.rowStatuses.findIndex(
      (row, index) => index > reviewIndex && row.status === 'error',
    );
    setReviewIndex(nextError < 0 ? previewRows.length : nextError);
  };

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) handleImport(file);
    },
    [handleImport],
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleImport(file);
      e.target.value = '';
    },
    [handleImport],
  );

  return (
    <div style={{ padding: '4rem 2rem', maxWidth: '800px', margin: '0 auto' }}>
      <div className="page-header">
        <div>
          <h1 className="title" style={{ margin: 0 }}>
            Importar Contratos
          </h1>
          <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem', fontSize: '1.1rem' }}>
            Importe contratos em massa a partir de uma planilha Excel.
          </p>
        </div>
      </div>

      {/* Instruções */}
      <GlassCard style={{ marginBottom: '2rem' }}>
        <h2
          style={{
            fontSize: '1rem',
            color: 'var(--foreground)',
            textTransform: 'uppercase',
            letterSpacing: '1px',
            margin: '0 0 1rem 0',
          }}
        >
          Como funciona
        </h2>
        <ol
          style={{
            color: 'var(--text-muted)',
            fontSize: '0.95rem',
            lineHeight: '1.8',
            paddingLeft: '1.2rem',
            margin: 0,
          }}
        >
          <li>
            Baixe o{' '}
            <button
              onClick={downloadTemplate}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--primary)',
                cursor: 'pointer',
                textDecoration: 'underline',
                font: 'inherit',
                fontWeight: 700,
                padding: 0,
              }}
            >
              template Excel
            </button>{' '}
            com as colunas e exemplos
          </li>
          <li>Preencha com os dados dos seus contratos</li>
          <li>Arraste o arquivo ou clique pra fazer upload</li>
          <li>Revise e corrija as linhas antes de confirmar a importação</li>
        </ol>

        <div
          style={{
            marginTop: '1.2rem',
            padding: '0.8rem 1rem',
            borderRadius: '10px',
            background: 'var(--primary-subtle)',
            border: '1px solid var(--border)',
            fontSize: '0.85rem',
            color: 'var(--text-muted)',
          }}
        >
          <strong style={{ color: 'var(--foreground)' }}>Colunas da planilha:</strong> Cliente,
          Telefone, Sistemas (SDAI, CFTV, SCA...), Visitas/Mês, Frequência (Mensal, Trimestral...),
          Dias Preferidos (Seg, Ter...), Técnico, Telefone Técnico, Email Técnico, Escopo (nome do
          responsável direto cadastrado)
        </div>
      </GlassCard>

      {/* Upload area */}
      <GlassCard style={{ marginBottom: '2rem' }}>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          style={{
            border: `2px dashed ${dragging ? 'var(--primary)' : 'var(--border)'}`,
            borderRadius: '16px',
            padding: '3rem 2rem',
            textAlign: 'center',
            background: dragging ? 'var(--primary-subtle)' : 'transparent',
            transition: 'background 0.2s ease',
            cursor: 'pointer',
          }}
          onClick={() => document.getElementById('file-input')?.click()}
        >
          <input
            id="file-input"
            type="file"
            accept=".xlsx"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>{loading ? '...' : '📁'}</div>
          <p
            style={{
              fontSize: '1.1rem',
              fontWeight: 600,
              color: 'var(--foreground)',
              marginBottom: '0.5rem',
            }}
          >
            {loading ? 'Analisando...' : 'Arraste a planilha aqui'}
          </p>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
            ou clique para selecionar o arquivo (.xlsx)
          </p>
        </div>
      </GlassCard>

      <Modal
        isOpen={previewRows !== null && reviewIndex !== null}
        onClose={() => {
          setPreviewRows(null);
          setAnalysis(null);
          setReviewIndex(null);
        }}
        title={
          previewRows && reviewIndex !== null && reviewIndex < previewRows.length
            ? `Contrato ${reviewIndex + 1} de ${previewRows.length}`
            : 'Resumo da importação'
        }
        maxWidth="620px"
        footer={
          previewRows &&
          reviewIndex !== null && (
            <>
              <button
                className="btn-secondary"
                disabled={loading || reviewIndex === 0}
                onClick={() => setReviewIndex(Math.max(0, reviewIndex - 1))}
              >
                Voltar
              </button>
              {reviewIndex < previewRows.length ? (
                <button className="btn-primary" disabled={loading} onClick={advanceReview}>
                  {loading ? 'Analisando...' : 'Próximo contrato'}
                </button>
              ) : (
                <button
                  className="btn-primary"
                  disabled={loading || !analysis || analysis.errors.length > 0}
                  onClick={confirmImport}
                >
                  {loading ? 'Importando...' : 'Confirmar importação'}
                </button>
              )}
            </>
          )
        }
      >
        {previewRows && reviewIndex !== null && reviewIndex < previewRows.length ? (
          <>
            <p style={{ color: 'var(--text-muted)' }}>Linha {reviewIndex + 2} da planilha</p>
            {analysis?.rowStatuses[reviewIndex] && (
              <p
                role="status"
                style={{
                  color:
                    analysis.rowStatuses[reviewIndex].status === 'error'
                      ? 'var(--danger)'
                      : 'var(--primary)',
                }}
              >
                {analysis.rowStatuses[reviewIndex].message}
              </p>
            )}
            {previewErrors
              .filter((error) => error.startsWith(`Linha ${reviewIndex + 2}:`))
              .map((error) => (
                <p key={error} role="alert" style={{ color: 'var(--danger)' }}>
                  {error}
                </p>
              ))}
            {(
              [
                'Cliente',
                'Técnico',
                'Escopo',
                'Sistemas',
                'Visitas/Mês',
                'Frequência',
                'Dias Preferidos',
                'Telefone',
                'Telefone Técnico',
                'Email Técnico',
              ] as const
            ).map((key) => {
              const row = previewRows[reviewIndex];
              return (
                <div key={key} className="form-field" style={{ marginBottom: '0.75rem' }}>
                  <span>{key === 'Escopo' ? 'Responsável direto' : key}</span>
                  {key === 'Cliente' ? (
                    <>
                      <select
                        className="form-input"
                        aria-label="Cliente"
                        value={
                          newClientRows.has(reviewIndex) ||
                          (row.Cliente &&
                            !clients.some(
                              (name) => name.toLowerCase() === row.Cliente.trim().toLowerCase(),
                            ))
                            ? '__new__'
                            : row.Cliente || ''
                        }
                        onChange={(event) => {
                          if (event.target.value === '__new__') {
                            setNewClientRows((current) => new Set(current).add(reviewIndex));
                            editRow(reviewIndex, key, '');
                          } else {
                            setNewClientRows((current) => {
                              const next = new Set(current);
                              next.delete(reviewIndex);
                              return next;
                            });
                            editRow(reviewIndex, key, event.target.value);
                          }
                        }}
                      >
                        <option value="">Selecione o cliente</option>
                        {clients.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                        <option value="__new__">Novo cliente</option>
                      </select>
                      {(newClientRows.has(reviewIndex) ||
                        (row.Cliente &&
                          !clients.some(
                            (name) => name.toLowerCase() === row.Cliente.trim().toLowerCase(),
                          ))) && (
                        <input
                          className="form-input"
                          aria-label="Nome do novo cliente"
                          placeholder="Nome do novo cliente"
                          value={row.Cliente || ''}
                          onChange={(event) => editRow(reviewIndex, key, event.target.value)}
                        />
                      )}
                    </>
                  ) : key === 'Técnico' ? (
                    <>
                      <select
                        className="form-input"
                        aria-label="Técnico"
                        value={
                          newTechnicianRows.has(reviewIndex) ||
                          (row.Técnico &&
                            !technicians.some(
                              (name) => name.toLowerCase() === row.Técnico.trim().toLowerCase(),
                            ))
                            ? '__new__'
                            : row.Técnico || ''
                        }
                        onChange={(event) => {
                          if (event.target.value === '__new__') {
                            setNewTechnicianRows((current) => new Set(current).add(reviewIndex));
                            editRow(reviewIndex, key, '');
                          } else {
                            setNewTechnicianRows((current) => {
                              const next = new Set(current);
                              next.delete(reviewIndex);
                              return next;
                            });
                            editRow(reviewIndex, key, event.target.value);
                          }
                        }}
                      >
                        <option value="">Selecione o técnico</option>
                        {technicians.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                        <option value="__new__">Novo técnico</option>
                      </select>
                      {(newTechnicianRows.has(reviewIndex) ||
                        (row.Técnico &&
                          !technicians.some(
                            (name) => name.toLowerCase() === row.Técnico.trim().toLowerCase(),
                          ))) && (
                        <input
                          className="form-input"
                          aria-label="Nome do novo técnico"
                          placeholder="Nome completo do novo técnico"
                          value={row.Técnico || ''}
                          onChange={(event) => editRow(reviewIndex, key, event.target.value)}
                        />
                      )}
                    </>
                  ) : key === 'Escopo' ? (
                    <select
                      className="form-input"
                      value={row.Escopo || ''}
                      onChange={(event) => editRow(reviewIndex, key, event.target.value)}
                    >
                      <option value="">Selecione o responsável direto</option>
                      {row.Escopo &&
                        !supervisors.some(
                          (name) => name.toLowerCase() === row.Escopo.toLowerCase(),
                        ) && <option value={row.Escopo}>{row.Escopo} — não cadastrado</option>}
                      {supervisors.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  ) : key === 'Sistemas' ? (
                    <>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                        {systemOptions.map((system) => {
                          const selected = (row.Sistemas || '')
                            .split(',')
                            .map((value) => value.trim().toUpperCase());
                          return (
                            <label key={system}>
                              <input
                                type="checkbox"
                                checked={selected.includes(system)}
                                onChange={(event) => {
                                  const next = event.target.checked
                                    ? [...selected, system]
                                    : selected.filter((value) => value !== system);
                                  editRow(
                                    reviewIndex,
                                    key,
                                    [...new Set(next.filter(Boolean))].join(','),
                                  );
                                }}
                              />{' '}
                              {system}
                            </label>
                          );
                        })}
                      </div>
                      <input
                        className="form-input"
                        aria-label="Outros sistemas"
                        placeholder="Outros sistemas, separados por vírgula"
                        value={(row.Sistemas || '')
                          .split(',')
                          .map((value) => value.trim())
                          .filter((value) => value && !systemOptions.includes(value.toUpperCase()))
                          .join(',')}
                        onChange={(event) => {
                          const standard = (row.Sistemas || '')
                            .split(',')
                            .map((value) => value.trim())
                            .filter((value) => systemOptions.includes(value.toUpperCase()));
                          editRow(
                            reviewIndex,
                            key,
                            [...standard, event.target.value].filter(Boolean).join(','),
                          );
                        }}
                      />
                    </>
                  ) : key === 'Frequência' ? (
                    <select
                      className="form-input"
                      value={
                        frequencyOptions.find(
                          (option) =>
                            option.toLowerCase() ===
                            (row.Frequência || row.Frequencia || 'Mensal').toLowerCase(),
                        ) || ''
                      }
                      onChange={(event) => editRow(reviewIndex, key, event.target.value)}
                    >
                      <option value="">Selecione a frequência</option>
                      {frequencyOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : key === 'Visitas/Mês' ? (
                    <select
                      className="form-input"
                      value={row['Visitas/Mês'] || row.Visitas || '2'}
                      onChange={(event) => editRow(reviewIndex, key, event.target.value)}
                    >
                      {Array.from({ length: 30 }, (_, index) => String(index + 1)).map((count) => (
                        <option key={count} value={count}>
                          {count}
                        </option>
                      ))}
                    </select>
                  ) : key === 'Dias Preferidos' ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                      {dayOptions.map((day) => {
                        const selected = (row['Dias Preferidos'] || row.Dias || '')
                          .split(/[,;]/)
                          .map((value) => value.trim());
                        return (
                          <label key={day}>
                            <input
                              type="checkbox"
                              checked={selected.some(
                                (value) => value.toLowerCase() === day.toLowerCase(),
                              )}
                              onChange={(event) =>
                                editRow(
                                  reviewIndex,
                                  key,
                                  (event.target.checked
                                    ? [...selected, day]
                                    : selected.filter(
                                        (value) => value.toLowerCase() !== day.toLowerCase(),
                                      )
                                  )
                                    .filter(Boolean)
                                    .join(','),
                                )
                              }
                            />{' '}
                            {day}
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <input
                      className="form-input"
                      value={row[key] ?? ''}
                      onChange={(event) => editRow(reviewIndex, key, event.target.value)}
                    />
                  )}
                </div>
              );
            })}
          </>
        ) : (
          <>
            {analysis && (
              <p role="status">
                {analysis.summary.contracts} contratos, {analysis.summary.clients} clientes e{' '}
                {analysis.summary.technicians} técnicos para criar. {analysis.summary.existing} já
                cadastrados e {analysis.summary.duplicates} repetidos na planilha.
              </p>
            )}
            {analysis && analysis.errors.length > 0 && (
              <button
                className="btn-secondary"
                onClick={() =>
                  setReviewIndex(analysis.rowStatuses.findIndex(({ status }) => status === 'error'))
                }
              >
                Revisar pendências
              </button>
            )}
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', margin: '1rem 0' }}>
              <select
                className="form-input"
                aria-label="Responsável para linhas vazias"
                value={bulkSupervisor}
                onChange={(event) => setBulkSupervisor(event.target.value)}
              >
                <option value="">Responsável para linhas vazias</option>
                {supervisors.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                className="form-input"
                aria-label="Técnico para linhas vazias"
                value={bulkTechnician}
                onChange={(event) => setBulkTechnician(event.target.value)}
              >
                <option value="">Técnico para linhas vazias</option>
                {technicians.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <button
                className="btn-secondary"
                disabled={!bulkSupervisor && !bulkTechnician}
                onClick={() => {
                  setPreviewRows(
                    (current) =>
                      current?.map((row) => ({
                        ...row,
                        Escopo: row.Escopo || bulkSupervisor,
                        Técnico: row.Técnico || bulkTechnician,
                      })) ?? null,
                  );
                  setAnalysis(null);
                }}
              >
                Preencher campos vazios
              </button>
            </div>
            {previewWarnings.length > 0 && (
              <details>
                <summary>{previewWarnings.length} avisos sobre dados opcionais</summary>
                {previewWarnings.map((warning, index) => (
                  <p key={index}>{warning}</p>
                ))}
              </details>
            )}
            {previewErrors.length > 0 && (
              <div role="alert" style={{ color: 'var(--danger)' }}>
                {previewErrors.map((error, index) => (
                  <p key={index}>{error}</p>
                ))}
              </div>
            )}
            {!analysis && (
              <button
                className="btn-secondary"
                disabled={loading}
                onClick={() => {
                  void refreshAnalysis();
                }}
              >
                Atualizar análise
              </button>
            )}
          </>
        )}
      </Modal>
      {/* Modal de resultado */}
      {importResult &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.7)',
              zIndex: 99999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backdropFilter: 'blur(6px)',
            }}
            onClick={() => setImportResult(null)}
          >
            <div
              className="glass-panel animate-fade-in"
              style={{
                maxWidth: '420px',
                width: '90%',
                padding: '2.5rem',
                textAlign: 'center',
                border:
                  importResult.errors.length > 0
                    ? '1px solid rgba(239, 68, 68, 0.3)'
                    : '1px solid rgba(16, 185, 129, 0.3)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Accent line */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: '3px',
                  background:
                    importResult.errors.length > 0
                      ? 'linear-gradient(90deg, transparent, #ef4444, transparent)'
                      : 'linear-gradient(90deg, transparent, #34d399, transparent)',
                  borderRadius: '12px 12px 0 0',
                }}
              />

              <div style={{ fontSize: '3rem', marginBottom: '0.5rem' }}>
                {importResult.errors.length > 0 ? '⚠️' : '✅'}
              </div>

              <h2 style={{ margin: '0 0 1.5rem', fontSize: '1.3rem', fontWeight: 700 }}>
                Importação Concluída
              </h2>

              <div
                style={{
                  display: 'flex',
                  gap: '1.2rem',
                  justifyContent: 'center',
                  marginBottom: '1.5rem',
                  flexWrap: 'wrap',
                }}
              >
                {importResult.created > 0 && (
                  <div style={{ textAlign: 'center', minWidth: '70px' }}>
                    <div
                      style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: '#34d399',
                        lineHeight: 1,
                      }}
                    >
                      {importResult.created}
                    </div>
                    <div
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        fontWeight: 600,
                        marginTop: '4px',
                      }}
                    >
                      {importResult.created === 1 ? 'Contrato' : 'Contratos'}
                    </div>
                  </div>
                )}
                {importResult.clientsCreated > 0 && (
                  <div style={{ textAlign: 'center', minWidth: '70px' }}>
                    <div
                      style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: '#60a5fa',
                        lineHeight: 1,
                      }}
                    >
                      {importResult.clientsCreated}
                    </div>
                    <div
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        fontWeight: 600,
                        marginTop: '4px',
                      }}
                    >
                      {importResult.clientsCreated === 1 ? 'Cliente novo' : 'Clientes novos'}
                    </div>
                  </div>
                )}
                {importResult.techsCreated > 0 && (
                  <div style={{ textAlign: 'center', minWidth: '70px' }}>
                    <div
                      style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: '#c084fc',
                        lineHeight: 1,
                      }}
                    >
                      {importResult.techsCreated}
                    </div>
                    <div
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        fontWeight: 600,
                        marginTop: '4px',
                      }}
                    >
                      {importResult.techsCreated === 1 ? 'Técnico novo' : 'Técnicos novos'}
                    </div>
                  </div>
                )}
                {importResult.skipped > 0 && (
                  <div style={{ textAlign: 'center', minWidth: '70px' }}>
                    <div
                      style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: '#fbbf24',
                        lineHeight: 1,
                      }}
                    >
                      {importResult.skipped}
                    </div>
                    <div
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        fontWeight: 600,
                        marginTop: '4px',
                      }}
                    >
                      Já {importResult.skipped === 1 ? 'existia' : 'existiam'}
                    </div>
                  </div>
                )}
                {importResult.errors.length > 0 && (
                  <div style={{ textAlign: 'center', minWidth: '70px' }}>
                    <div
                      style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: '#f87171',
                        lineHeight: 1,
                      }}
                    >
                      {importResult.errors.length}
                    </div>
                    <div
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        fontWeight: 600,
                        marginTop: '4px',
                      }}
                    >
                      {importResult.errors.length === 1 ? 'Erro' : 'Erros'}
                    </div>
                  </div>
                )}
              </div>

              {importResult.errors.length > 0 && (
                <div
                  style={{
                    textAlign: 'left',
                    padding: '0.8rem 1rem',
                    borderRadius: '10px',
                    background: 'rgba(239, 68, 68, 0.06)',
                    border: '1px solid rgba(239, 68, 68, 0.15)',
                    marginBottom: '1.5rem',
                    maxHeight: '120px',
                    overflowY: 'auto',
                  }}
                >
                  {importResult.errors.map((err, i) => (
                    <p
                      key={i}
                      style={{
                        margin: i > 0 ? '4px 0 0' : 0,
                        fontSize: '0.82rem',
                        color: '#f87171',
                      }}
                    >
                      {err}
                    </p>
                  ))}
                </div>
              )}

              <button
                onClick={() => setImportResult(null)}
                className="btn-primary"
                style={{ width: '100%', padding: '0.8rem' }}
              >
                Fechar
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
