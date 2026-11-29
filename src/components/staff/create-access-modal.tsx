'use client';

import { type FormEvent, useState } from 'react';

import { Modal } from '@/components/ui/modal';
import { staffApi } from '@/lib/api-client';
import { EMAIL_DOMAIN } from '@/lib/constants';
import type { InternalContact } from '@/types';

interface CreateAccessModalProps {
  contact: InternalContact;
  onClose: () => void;
  onCreated: (id: string) => void;
}

export default function CreateAccessModal({ contact, onClose, onCreated }: CreateAccessModalProps) {
  const [credentials, setCredentials] = useState<{
    email: string;
    temporaryPassword: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (!submitting) onClose();
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || credentials || !contact.email) return;
    setError(null);
    setSubmitting(true);
    const result = await staffApi.createAccess(contact.id);
    setSubmitting(false);
    if (result.data) {
      setCredentials(result.data);
      onCreated(contact.id);
    } else {
      setError(result.error ?? 'Não foi possível criar o acesso.');
    }
  }

  return (
    <Modal
      isOpen
      onClose={close}
      title={credentials ? 'Acesso criado' : 'Criar acesso'}
      footer={
        credentials ? (
          <button type="button" className="btn-primary" onClick={close}>
            Concluir
          </button>
        ) : (
          <>
            <button
              type="submit"
              form="team-access-form"
              className="btn-primary"
              disabled={submitting || !contact.email}
            >
              {submitting ? 'Criando...' : 'Criar acesso'}
            </button>
            <button type="button" className="btn-secondary" onClick={close} disabled={submitting}>
              Cancelar
            </button>
          </>
        )
      }
    >
      {credentials ? (
        <div style={{ display: 'grid', gap: '1rem' }}>
          <p>
            A senha temporária é a parte do e-mail antes do @. O integrante deve trocá-la no
            primeiro login.
          </p>
          <label className="form-field">
            <span className="form-label">E-mail de acesso</span>
            <input
              className="form-input"
              readOnly
              value={credentials.email}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
          <label className="form-field">
            <span className="form-label">Senha temporária</span>
            <input
              className="form-input"
              readOnly
              value={credentials.temporaryPassword}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
        </div>
      ) : (
        <form id="team-access-form" onSubmit={submit} style={{ display: 'grid', gap: '1rem' }}>
          <p>
            <strong>{contact.name}</strong> terá acesso aos técnicos, contratos e agendas da própria
            equipe.
          </p>
          {contact.email ? (
            <label className="form-field">
              <span className="form-label">E-mail de acesso</span>
              <input className="form-input" readOnly value={contact.email} />
            </label>
          ) : (
            <p>Cadastre o e-mail @{EMAIL_DOMAIN} do integrante em Editar para criar o acesso.</p>
          )}
          {error && (
            <p role="alert" style={{ color: 'var(--danger)' }}>
              {error}
            </p>
          )}
        </form>
      )}
    </Modal>
  );
}
