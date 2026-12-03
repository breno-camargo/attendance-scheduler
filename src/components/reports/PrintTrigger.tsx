'use client';

import { useEffect } from 'react';

export default function PrintTrigger({ title }: { title: string }) {
  useEffect(() => {
    document.title = title;
    const updatePrintTitle = () => {
      document.title = title;
    };
    window.addEventListener('beforeprint', updatePrintTitle);
    return () => window.removeEventListener('beforeprint', updatePrintTitle);
  }, [title]);

  return (
    <button
      onClick={() => {
        document.title = title;
        window.print();
      }}
      style={{
        position: 'fixed',
        bottom: '2rem',
        right: '2rem',
        padding: '0.75rem 1.5rem',
        borderRadius: '0.5rem',
        border: 'none',
        background: '#3b82f6',
        color: 'white',
        cursor: 'pointer',
        fontSize: '1rem',
        zIndex: 1000,
        boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
      }}
      className="no-print"
      aria-label="Imprimir relatório"
    >
      Imprimir
    </button>
  );
}
