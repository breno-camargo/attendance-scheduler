'use client';

import { signIn, signOut, useSession } from 'next-auth/react';
import { useState } from 'react';

import { Logo } from '@/components/ui/logo';

export default function ChangePasswordPage() {
  const { data: session, status } = useSession();
  const firstAccess = session?.user?.mustChangePassword === true;
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<'form' | 'saving' | 'saved'>('form');
  const showForm = status === 'authenticated' && phase === 'form';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showForm) return;
    setError('');

    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError('A senha deve ter no mínimo 8 caracteres, com pelo menos uma letra e um número.');
      return;
    }
    if (password !== confirm) {
      setError('As senhas não coincidem.');
      return;
    }

    setPhase('saving');
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newPassword: password,
          ...(!firstAccess && { currentPassword }),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erro ao alterar senha.');
        setPhase('form');
        return;
      }
    } catch {
      setError('Falha de conexão. Tente novamente.');
      setPhase('form');
      return;
    }

    setPhase('saved');
    const email = session?.user?.email;
    const login = email
      ? await signIn('credentials', { username: email, password, redirect: false }).catch(
          () => null,
        )
      : null;
    if (!login?.ok || login.error) {
      await signOut({ redirect: false }).catch(() => null);
      window.location.replace('/login');
      return;
    }

    // O roteador pode ter guardado o redirecionamento da sessão temporária.
    window.location.replace('/');
  };

  return (
    <div
      style={{
        minHeight: 'calc(100dvh - var(--nav-height))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0.25rem 1rem',
      }}
    >
      <div
        className="glass-panel"
        style={{ width: '100%', maxWidth: '420px', position: 'relative', padding: '1.5rem 2rem' }}
      >
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '3px',
            background:
              'linear-gradient(90deg, transparent, var(--primary), var(--accent), transparent)',
            borderRadius: '12px 12px 0 0',
          }}
        />

        <div style={{ marginBottom: '1rem', textAlign: 'center' }}>
          <h1
            style={{
              height: '80px',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <Logo size="lg" />
          </h1>
        </div>

        <div
          style={{
            height: '1px',
            background: 'var(--primary-border-subtle)',
            marginBottom: '1rem',
          }}
        />

        {showForm ? (
          <>
            <h2 style={{ textAlign: 'center', margin: '0 0 0.5rem', fontSize: '1.2rem' }}>
              {firstAccess ? 'Defina sua nova senha' : 'Alterar Senha'}
            </h2>
            {firstAccess && (
              <p
                style={{
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: '0.9rem',
                  margin: '0 0 1rem',
                }}
              >
                Este é seu primeiro acesso. Por segurança, escolha uma senha pessoal.
              </p>
            )}

            <form
              onSubmit={handleSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}
            >
              {!firstAccess && (
                <div className="form-field">
                  <label className="form-label" htmlFor="current-password">
                    Senha Atual
                  </label>
                  <input
                    id="current-password"
                    className="form-input"
                    style={{ padding: '0.65rem 0.8rem' }}
                    type="password"
                    autoComplete="current-password"
                    placeholder="Digite sua senha atual"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                  />
                </div>
              )}
              <div className="form-field">
                <label className="form-label" htmlFor="new-password">
                  Nova Senha
                </label>
                <input
                  id="new-password"
                  className="form-input"
                  style={{ padding: '0.65rem 0.8rem' }}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Mínimo 8 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="confirm-password">
                  Confirmar Nova Senha
                </label>
                <input
                  id="confirm-password"
                  className="form-input"
                  style={{ padding: '0.65rem 0.8rem' }}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repita a senha"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                />
              </div>

              {error && (
                <p style={{ color: 'var(--danger, #f87171)', fontSize: '0.85rem', margin: 0 }}>
                  {error}
                </p>
              )}

              <button type="submit" className="btn-primary" style={{ padding: '0.75rem' }}>
                Salvar Senha
              </button>
            </form>
          </>
        ) : (
          <p role="status" style={{ textAlign: 'center', margin: 0 }}>
            {phase === 'saved'
              ? 'Senha atualizada. Redirecionando...'
              : phase === 'saving'
                ? 'Salvando a senha...'
                : 'Carregando sessão...'}
          </p>
        )}
      </div>
    </div>
  );
}
