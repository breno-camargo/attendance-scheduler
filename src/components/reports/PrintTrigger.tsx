'use client';

import { useEffect, useState } from 'react';

export default function PrintTrigger({ title }: { title: string }) {
  const [copyFailed, setCopyFailed] = useState(false);
  const filename = `${title}.pdf`;

  useEffect(() => {
    document.title = title;
    const updatePrintTitle = () => {
      document.title = title;
    };
    window.addEventListener('beforeprint', updatePrintTitle);
    return () => window.removeEventListener('beforeprint', updatePrintTitle);
  }, [title]);

  const print = async () => {
    document.title = title;
    try {
      await navigator.clipboard.writeText(filename);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
    }
    window.print();
  };

  return (
    <div
      className="no-print"
      style={{
        position: 'fixed',
        bottom: '1.5rem',
        right: '1.5rem',
        width: 'min(340px, calc(100vw - 3rem))',
        padding: '1rem',
        borderRadius: '14px',
        background: '#fff',
        border: '1px solid #dbe4e8',
        color: '#172b38',
        zIndex: 1000,
        boxShadow: '0 12px 32px rgba(0,0,0,0.18)',
      }}
    >
      <strong style={{ display: 'block', fontSize: '0.8rem', marginBottom: '0.35rem' }}>
        Nome do PDF
      </strong>
      <input
        aria-label="Nome sugerido para o PDF"
        readOnly
        value={filename}
        onFocus={(event) => event.currentTarget.select()}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: '0.5rem',
          border: '1px solid #cbd5e1',
          borderRadius: '7px',
          color: '#172b38',
          background: '#f8fafc',
          fontSize: '0.76rem',
        }}
      />
      <p style={{ margin: '0.55rem 0 0.75rem', fontSize: '0.72rem', lineHeight: 1.4 }}>
        Para o nome vir preenchido, escolha “Salvar como PDF” no Brave. Se usar “Microsoft Print to
        PDF”, cole o nome com Ctrl+V no campo Nome.
      </p>
      <button
        type="button"
        onClick={print}
        style={{
          width: '100%',
          padding: '0.7rem 1rem',
          borderRadius: '8px',
          border: 'none',
          background: '#2563eb',
          color: '#fff',
          cursor: 'pointer',
          fontSize: '0.9rem',
          fontWeight: 700,
        }}
        aria-label="Imprimir relatório"
      >
        Copiar nome e imprimir
      </button>
      {copyFailed && (
        <p role="status" style={{ margin: '0.5rem 0 0', fontSize: '0.72rem', color: '#b91c1c' }}>
          Não foi possível copiar automaticamente. Selecione o nome acima para copiar.
        </p>
      )}
    </div>
  );
}
