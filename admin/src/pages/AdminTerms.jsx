import { useState } from 'react';
import { api } from '@shared/lib/api.js';
import { dateTime } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Field, useAction, Modal } from '@shared/components/ui.jsx';
import { TermsText } from '@shared/components/TermsText.jsx';

export function AdminTerms() {
  const [d, { loading, error, reload }] = useLoad(() => api('/admin/terms'), []);
  const [edit, setEdit] = useState(null);
  const [view, setView] = useState(null);
  const [preview, setPreview] = useState(false);
  const act = useAction();
  if (loading) return <Spinner />;
  if (error) return <ErrorAlert error={error} />;
  const current = d.versions.find((v) => v.is_current);
  const fe = act.error?.fields || {};

  const publish = async (e) => {
    e.preventDefault();
    if (!window.confirm('Publish this as the new version? New bookings must accept it. Old bookings keep the version they accepted.')) return;
    const r = await act.run(() => api('/admin/terms', { method: 'POST', body: edit }));
    if (r) { setEdit(null); reload(); }
  };

  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Terms &amp; Conditions</h1>
        {!edit && <button className="btn btn-primary" onClick={() => setEdit({ title: current?.title || 'Rental Terms & Conditions', content: current?.content || '', change_note: '' })}>Edit &amp; publish new version</button>}
      </div>
      <div className="alert alert-info small">Customers must tick “I accept” for the <strong>current</strong> version to book. Every booking stores the exact version accepted, so editing never changes what earlier customers agreed to. Public page: <a href="/terms" target="_blank" rel="noreferrer">/terms</a></div>

      {edit && (
        <form className="card stack" onSubmit={publish}>
          <h2 style={{ margin: 0 }}>New version {current ? current.version + 1 : 1}</h2>
          <Field label="Title" error={fe.title}>{(p) => <input {...p} required value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />}</Field>
          <Field label="Terms text" error={fe.content} hint="Leave a blank line between sections. Start a section with a number (e.g. “5. Fuel”) to show it as a heading.">
            {(p) => <textarea {...p} required value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} style={{ minHeight: 420, fontFamily: 'inherit' }} />}</Field>
          <Field label="What changed? (internal note)" error={fe.change_note}>{(p) => <input {...p} value={edit.change_note} onChange={(e) => setEdit({ ...edit, change_note: e.target.value })} placeholder="e.g. Added 250 km/day limit and ₹10/km extra" />}</Field>
          <ErrorAlert error={act.error} />
          <div className="row">
            <button className="btn btn-primary" disabled={act.busy}>{act.busy ? 'Publishing…' : 'Publish'}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setPreview(true)}>Preview</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setEdit(null); act.setError(null); }}>Cancel</button>
          </div>
        </form>
      )}

      {current && !edit && (
        <div className="card stack">
          <div className="row between">
            <div><strong>{current.title}</strong> <Badge status="approved">Current · v{current.version}</Badge></div>
            <span className="small muted">Published {dateTime(current.published_at)}{current.published_by_name && ` by ${current.published_by_name}`}</span>
          </div>
          <div className="terms-box"><TermsText terms={current} /></div>
        </div>
      )}

      <div className="card">
        <h2>Version history</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Version</th><th>Title</th><th>Published</th><th>By</th><th>Change note</th><th>Bookings accepted</th><th></th></tr></thead>
          <tbody>{d.versions.map((v) => (
            <tr key={v.id}>
              <td>v{v.version} {v.is_current && <Badge status="approved">current</Badge>}</td><td>{v.title}</td>
              <td className="small nowrap">{dateTime(v.published_at)}</td><td className="small">{v.published_by_name || 'system'}</td>
              <td className="small">{v.change_note || '—'}</td><td>{v.bookings_accepted}</td>
              <td><button className="btn btn-ghost btn-sm" onClick={() => setView(v)}>View</button></td>
            </tr>))}</tbody>
        </table></div>
      </div>

      {(view || (preview && edit)) && (
        <Modal title={view ? `${view.title} · v${view.version}` : 'Preview'} onClose={() => { setView(null); setPreview(false); }} wide>
          <div className="terms-box"><TermsText terms={view || edit} /></div>
        </Modal>
      )}
    </div>
  );
}
