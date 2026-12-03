import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@shared/lib/auth.jsx';
import { api } from '@shared/lib/api.js';
import { Field, ErrorAlert, useAction } from '@shared/components/ui.jsx';
import { InstallBanner } from '../components/InstallApp.jsx';
import { ADMIN_URL } from '../components/Layout.jsx';
import { Icon } from '../components/Icons.jsx';

const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : null);
// latest allowed birth date = today minus 18 years (for the date picker)
const maxDob = (() => { const d = new Date(); d.setFullYear(d.getFullYear() - 18); return d.toISOString().slice(0, 10); })();

const AUTH_POINTS = [
  ['tag', 'orange', 'Clear prices', 'See every rupee before you book'],
  ['shield', 'blue', 'Verify once', 'Your ID is stored privately and securely'],
  ['wallet', 'violet', 'Easy UPI advance', 'Reserve with a small advance payment'],
  ['headset', 'green', 'Real support', 'WhatsApp, call or email anytime'],
];

function AuthShell({ title, children, sub }) {
  return (
    <div className="container page auth-page">
      <div className="auth-card">
        <aside className="auth-side">
          <span className="eyebrow light">Ayyappa Car Rental</span>
          <h2>Self-drive cars, booked the simple way.</h2>
          <ul>
            {AUTH_POINTS.map(([ic, tone, t, d]) => (
              <li key={t} className={`tone-${tone}`}>
                <span className="auth-ic"><Icon name={ic} size={18} /></span>
                <div><strong>{t}</strong><span>{d}</span></div>
              </li>
            ))}
          </ul>
        </aside>
        <div className="auth-main stack">
          <h1 style={{ margin: 0 }}>{title}</h1>
          {sub}
          {children}
        </div>
      </div>
      <div className="auth-install"><InstallBanner /></div>
    </div>
  );
}

function PasswordInput({ value, onChange, autoComplete, ...p }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <input {...p} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={onChange} style={{ paddingRight: 64 }} />
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShow(!show)}
        style={{ position: 'absolute', right: 4, top: 5, minHeight: 34, border: 0 }} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [f, setF] = useState({ identifier: '', password: '' });
  const act = useAction();
  const submit = async (e) => {
    e.preventDefault();
    const u = await act.run(() => login(f.identifier.trim(), f.password));
    if (u?.role === 'admin') window.location.assign(ADMIN_URL);
    else if (u) nav(safeNext(sp.get('next')) || '/account', { replace: true });
  };
  return (
    <AuthShell title="Sign in" sub={<>
      {sp.get('reason') === 'book' && <div className="alert alert-info small">Sign in or create an account to continue your booking. Your selected car and dates are saved.</div>}
      {sp.get('reset') && <div className="alert alert-ok small">Password updated. Sign in with your new password.</div>}
    </>}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Username or mobile number">{(p) => <input {...p} autoComplete="username" autoCapitalize="none" required value={f.identifier} onChange={(e) => setF({ ...f, identifier: e.target.value })} />}</Field>
        <Field label="Password">{(p) => <PasswordInput {...p} autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
        <ErrorAlert error={act.error} />
        <button className="btn btn-primary btn-block" disabled={act.busy}>{act.busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <div className="row between small">
        <Link to="/forgot-password">Forgot password?</Link>
        <Link to={`/register${sp.get('next') ? `?next=${encodeURIComponent(sp.get('next'))}` : ''}`}>New here? Create an account</Link>
      </div>
    </AuthShell>
  );
}

export function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [f, setF] = useState({ full_name: '', username: '', phone: '', email: '', date_of_birth: '', password: '', confirm: '', agree: false });
  const act = useAction();
  const fe = act.error?.fields || {};
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (f.password !== f.confirm) { act.setError(Object.assign(new Error('Passwords do not match.'), { fields: { confirm: 'Passwords do not match' } })); return; }
    if (!f.agree) { act.setError(new Error('Please accept the privacy policy to continue.')); return; }
    const u = await act.run(() => register({
      full_name: f.full_name, username: f.username.trim().toLowerCase(), phone: f.phone.replace(/\s/g, ''),
      email: f.email, date_of_birth: f.date_of_birth, password: f.password,
    }));
    if (u) nav(`/account/documents${sp.get('next') ? `?next=${encodeURIComponent(sp.get('next'))}` : '?welcome=1'}`, { replace: true });
  };
  return (
    <AuthShell title="Create your account" sub={<p className="muted" style={{ margin: 0 }}>Takes a minute. Next you'll upload your ID documents for a one-time check.</p>}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Full name (as on driving licence)" error={fe.full_name}>{(p) => <input {...p} autoComplete="name" required value={f.full_name} onChange={set('full_name')} />}</Field>
        <Field label="Username" hint="4–30 characters: letters, numbers, dot or underscore. You'll sign in with this." error={fe.username}>
          {(p) => <input {...p} autoComplete="username" autoCapitalize="none" spellCheck={false} required value={f.username}
            onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '') })} />}</Field>
        <Field label="Mobile number" hint="10-digit Indian mobile" error={fe.phone}>{(p) => <input {...p} type="tel" inputMode="numeric" autoComplete="tel" required value={f.phone} onChange={set('phone')} />}</Field>
        <Field label="Date of birth" hint="Used with your mobile number to reset your password. Must be 18+." error={fe.date_of_birth}>
          {(p) => <input {...p} type="date" max={maxDob} min="1920-01-01" autoComplete="bday" required value={f.date_of_birth} onChange={set('date_of_birth')} />}</Field>
        <Field label="Email (optional)" error={fe.email}>{(p) => <input {...p} type="email" autoComplete="email" value={f.email} onChange={set('email')} />}</Field>
        <Field label="Password" hint="At least 8 characters with a letter and a number" error={fe.password}>{(p) => <PasswordInput {...p} autoComplete="new-password" required value={f.password} onChange={set('password')} />}</Field>
        <Field label="Confirm password" error={fe.confirm}>{(p) => <PasswordInput {...p} autoComplete="new-password" required value={f.confirm} onChange={set('confirm')} />}</Field>
        <label className="check small"><input type="checkbox" checked={f.agree} onChange={set('agree')} /> <span>I agree to the <Link to="/privacy" target="_blank">privacy policy</Link> and consent to identity verification.</span></label>
        <ErrorAlert error={act.error} />
        <button className="btn btn-primary btn-block" disabled={act.busy}>{act.busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      <p className="small" style={{ margin: 0 }}>Already registered? <Link to="/login">Sign in</Link></p>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const nav = useNavigate();
  const [f, setF] = useState({ phone: '', date_of_birth: '', password: '', confirm_password: '' });
  const act = useAction();
  const fe = act.error?.fields || {};
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (f.password !== f.confirm_password) { act.setError(Object.assign(new Error('Passwords do not match.'), { fields: { confirm_password: 'Passwords do not match' } })); return; }
    const r = await act.run(() => api('/auth/reset-password', { method: 'POST', body: { ...f, phone: f.phone.replace(/\s/g, '') } }));
    if (r) nav('/login?reset=1', { replace: true });
  };
  return (
    <div className="container page" style={{ maxWidth: 520 }}>
      <form className="card stack" onSubmit={submit} noValidate>
        <h1 style={{ margin: 0 }}>Reset password</h1>
        <p className="muted" style={{ margin: 0 }}>Enter the mobile number and date of birth on your account, then choose a new password.</p>
        <Field label="Mobile number" error={fe.phone}>{(p) => <input {...p} type="tel" inputMode="numeric" autoComplete="tel" required value={f.phone} onChange={set('phone')} />}</Field>
        <Field label="Date of birth" error={fe.date_of_birth}>{(p) => <input {...p} type="date" max={maxDob} min="1920-01-01" required value={f.date_of_birth} onChange={set('date_of_birth')} />}</Field>
        <Field label="New password" hint="At least 8 characters with a letter and a number" error={fe.password}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" required value={f.password} onChange={set('password')} />}</Field>
        <Field label="Confirm new password" error={fe.confirm_password}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" required value={f.confirm_password} onChange={set('confirm_password')} />}</Field>
        <ErrorAlert error={act.error} />
        <button className="btn btn-primary" disabled={act.busy}>{act.busy ? 'Updating…' : 'Update password'}</button>
        <p className="small muted" style={{ margin: 0 }}>After 5 wrong attempts, password reset is paused for 30 minutes. Can't remember your date of birth on file? Use the Chat button to contact us.</p>
        <p className="small" style={{ margin: 0 }}>Remembered it? <Link to="/login">Sign in</Link></p>
      </form>
    </div>
  );
}
