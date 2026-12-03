import { useCallback, useEffect, useId, useState } from 'react';
import { statusTone } from '../lib/format.js';

export const Badge = ({ status, children }) => <span className={`badge badge-${statusTone(status)}`}>{children}</span>;
export const Spinner = () => <div className="spinner" role="status" aria-label="Loading" />;
export const Empty = ({ children }) => <div className="empty">{children}</div>;

export function ErrorAlert({ error }) {
  if (!error) return null;
  return <div className="alert alert-bad" role="alert">{error.message || String(error)}</div>;
}

export function Field({ label, hint, error, children, id }) {
  const auto = useId();
  const fid = id || auto;
  const child = typeof children === 'function' ? children({ id: fid, 'aria-invalid': !!error, 'aria-describedby': hint ? fid + '-h' : undefined }) : children;
  return (
    <div className="field">
      {label && <label htmlFor={fid}>{label}</label>}
      {child}
      {hint && <span className="hint" id={fid + '-h'}>{hint}</span>}
      {error && <span className="err">{error}</span>}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between" style={{ marginBottom: 12, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <h2 style={{ margin: 0, minWidth: 0 }}>{title}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Loads data with loading / error state. Returns [data, {loading, error, reload, setData}] */
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    return fn().then((data) => setState({ data, loading: false, error: null }))
      .catch((error) => setState({ data: null, loading: false, error }));
  }, deps);
  useEffect(() => { run(); }, [run]);
  return [state.data, { loading: state.loading, error: state.error, reload: run, setData: (d) => setState((s) => ({ ...s, data: d })) }];
}

/** Wraps an async action with busy + error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (fn) => {
    setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError(e); return undefined; } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

export function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
      <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Prev</button>
      <span className="small muted">Page {page} of {pages}</span>
      <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next →</button>
    </div>
  );
}
