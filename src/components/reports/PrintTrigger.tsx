'use client';

import { useEffect, useState } from 'react';

import styles from './print-trigger.module.css';

export default function PrintTrigger({ title }: { title: string }) {
  const [showDetails, setShowDetails] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const filename = `${title}.pdf`;

  useEffect(() => {
    document.title = title;
    const updatePrintTitle = () => {
      document.title = title;
    };
    window.addEventListener('beforeprint', updatePrintTitle);
    return () => window.removeEventListener('beforeprint', updatePrintTitle);
  }, [title]);

  const copyName = async () => {
    try {
      await navigator.clipboard.writeText(filename);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      setShowDetails(true);
    }
  };

  const print = async () => {
    document.title = title;
    await copyName();
    window.print();
  };

  return (
    <aside className={`no-print ${styles.panel}`} aria-label="Opções de impressão">
      <button
        type="button"
        onClick={print}
        className={styles.printButton}
        aria-label="Imprimir relatório"
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <path d="M6 14h12v7H6z" />
        </svg>
        Imprimir ou salvar PDF
      </button>
      <button
        type="button"
        className={styles.detailsToggle}
        onClick={() => setShowDetails((open) => !open)}
        aria-expanded={showDetails}
        aria-controls="print-file-details"
      >
        Nome do arquivo <span aria-hidden="true">{showDetails ? '⌃' : '⌄'}</span>
      </button>
      {showDetails && (
        <div id="print-file-details" className={styles.details}>
          <div className={styles.filenameRow}>
            <input
              aria-label="Nome sugerido para o PDF"
              readOnly
              value={filename}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button
              type="button"
              onClick={copyName}
              aria-label="Copiar nome do PDF"
              title="Copiar nome"
            >
              Copiar
            </button>
          </div>
          <p>
            “Salvar como PDF” costuma preencher o nome. Com “Microsoft Print to PDF”, cole no campo
            Nome com Ctrl+V.
          </p>
        </div>
      )}
      <span className={styles.status} role="status">
        {copyFailed
          ? 'Selecione o nome acima para copiar.'
          : copied
            ? 'Nome copiado para colar com Ctrl+V.'
            : 'O nome será copiado ao imprimir.'}
      </span>
    </aside>
  );
}
