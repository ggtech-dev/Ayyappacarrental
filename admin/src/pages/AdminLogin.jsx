import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import { Field, ErrorAlert, useAction } from '@shared/components/ui.jsx';

export const SITE_URL = import.meta.env.VITE_SITE_URL || '/';

const safeNext = (n) => (n && n.startsWith('/admin') && !n.startsWith('//') ? n : null);

export function AdminLogin() {
  const { user, ready, login, logout } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [f, setF] = useState({ identifier: '', password: '' });
  const [show, setShow] = useState(false);
  const [notAdmin, setNotAdmin] = useState(false);
  const act = useAction();

  if (ready && user?.role === 'admin') return <Navigate to={safeNext(sp.get('next')) || '/admin'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setNotAdmin(false);
    const u = await act.run(() => login(f.identifier.trim(), f.password));
    if (!u) return;
    if (u.role !== 'admin') { await logout(); setNotAdmin(true); return; }
    nav(safeNext(sp.get('next')) || '/admin', { replace: true });
  };

  return (
    <div className="container page" style={{ maxWidth: 440 }}>
      <div className="card stack">
        <h1 style={{ margin: 0 }}>Admin sign in</h1>
        <form className="stack" onSubmit={submit} noValidate>
          <Field label="Username or mobile number">{(p) => <input {...p} autoComplete="username" autoCapitalize="none" required value={f.identifier} onChange={(e) => setF({ ...f, identifier: e.target.value })} />}</Field>
          <Field label="Password">{(p) => (
            <div style={{ position: 'relative' }}>
              <input {...p} type={show ? 'text' : 'password'} autoComplete="current-password" required value={f.password}
                onChange={(e) => setF({ ...f, password: e.target.value })} style={{ paddingRight: 64 }} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShow(!show)}
                style={{ position: 'absolute', right: 4, top: 5, minHeight: 34, border: 0 }} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? 'Hide' : 'Show'}
              </button>
            </div>
          )}</Field>
          {notAdmin && <div className="alert alert-bad small">This account is not an admin account. Customers sign in on the <a href={SITE_URL}>website</a>.</div>}
          <ErrorAlert error={act.error} />
          <button className="btn btn-primary btn-block" disabled={act.busy}>{act.busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
        <p className="small muted" style={{ margin: 0 }}>Forgot the admin password? Reset it on the server with <code>npm run create-admin</code>.</p>
      </div>
    </div>
  );
}
