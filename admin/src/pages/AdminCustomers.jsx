import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, openPrivateFile } from '@shared/lib/api.js';
import { dateTime, inr, DOC_LABELS, VERIF_LABELS, PAYMENT_LABELS } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Empty, Field, useAction, Modal, Pager } from '@shared/components/ui.jsx';

export function AdminCustomers() {
  const [sp, setSp] = useSearchParams();
  const v = sp.get('verification') || '';
  const q = sp.get('q') || '';
  const page = Number(sp.get('page') || 1);
  const [d, { loading, error }] = useLoad(() => api(`/admin/customers?${new URLSearchParams({ ...(v && { verification: v }), ...(q && { q }), page })}`), [v, q, page]);
  const upd = (k, val) => { const n = new URLSearchParams(sp); if (val) n.set(k, val); else n.delete(k); if (k !== 'page') n.delete('page'); setSp(n); };
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Customers &amp; identity review</h1>
      <div className="row">
        <select value={v} onChange={(e) => upd('verification', e.target.value)} style={{ maxWidth: 240 }} aria-label="Verification filter">
          <option value="">All customers</option><option value="pending">Pending review</option><option value="rejected">Rejected</option>
          <option value="approved">Verified</option><option value="not_submitted">Not submitted</option>
        </select>
        <input placeholder="Search name / phone / email" defaultValue={q} onKeyDown={(e) => e.key === 'Enter' && upd('q', e.target.value)} style={{ maxWidth: 300 }} aria-label="Search" />
      </div>
      <ErrorAlert error={error} />
      {loading ? <Spinner /> : d.customers.length === 0 ? <Empty>No customers found.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Verification</th><th>Pending docs</th><th>Bookings</th><th>Joined</th></tr></thead>
          <tbody>{d.customers.map((c) => (
            <tr key={c.id}>
              <td><Link to={`/admin/customers/${c.id}`}><strong>{c.full_name}</strong></Link>{c.account_status === 'blocked' && <> <Badge status="blocked">Blocked</Badge></>}</td>
              <td className="nowrap">{c.phone}</td><td>{c.email || '—'}</td>
              <td><Badge status={c.verification_status}>{VERIF_LABELS[c.verification_status]}</Badge></td>
              <td>{c.pending_docs > 0 ? <Link className="btn btn-primary btn-sm" to={`/admin/customers/${c.id}`}>Review {c.pending_docs}</Link> : '—'}</td>
              <td>{c.bookings}</td><td className="nowrap">{dateTime(c.created_at)}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      {d && <Pager page={d.page} pageSize={d.page_size} total={d.total} onPage={(p) => upd('page', String(p))} />}
    </div>
  );
}

export function AdminCustomerDetail() {
  const { id } = useParams();
  const [d, { loading, error, reload }] = useLoad(() => api('/admin/customers/' + id), [id]);
  const [reject, setReject] = useState(null);
  const [purge, setPurge] = useState(null);
  const act = useAction();
  if (loading) return <Spinner />;
  if (error) return <ErrorAlert error={error} />;
  const c = d.customer;
  const review = async (docId, decision, reason) => {
    const r = await act.run(() => api(`/admin/documents/${docId}/review`, { method: 'POST', body: { decision, reason } }));
    if (r) { setReject(null); reload(); }
  };
  const current = d.documents.filter((x) => x.is_current);
  const history = d.documents.filter((x) => !x.is_current);
  return (
    <div className="stack">
      <div className="row between">
        <div><h1 style={{ margin: 0 }}>{c.full_name}</h1><div className="muted">{c.phone} · {c.email || 'no email'} · joined {dateTime(c.created_at)}</div></div>
        <div className="row">
          <Badge status={c.verification_status}>{VERIF_LABELS[c.verification_status]}</Badge>
          <button className="btn btn-ghost btn-sm" onClick={() => act.run(() => api(`/admin/customers/${c.id}/status`, { method: 'PATCH', body: { account_status: c.account_status === 'active' ? 'blocked' : 'active' } })).then(reload)}>
            {c.account_status === 'active' ? 'Block account' : 'Unblock account'}</button>
        </div>
      </div>
      <ErrorAlert error={act.error} />
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Identity documents</h2>
        <p className="small muted" style={{ margin: 0 }}>Open each file, check the name matches and the document is clear and valid, then approve or reject with a reason.</p>
        {current.length === 0 ? <Empty>No documents uploaded yet.</Empty> : current.map((doc) => (
          <div key={doc.id} className="row between card card-tight">
            <div>
              <strong>{DOC_LABELS[doc.doc_type]}</strong> <Badge status={doc.status}>{doc.status}</Badge>
              <div className="small muted">Uploaded {dateTime(doc.created_at)}{doc.reviewed_at && ` · reviewed ${dateTime(doc.reviewed_at)} by ${doc.reviewed_by_name || '—'}`}</div>
              {doc.reject_reason && <div className="small" style={{ color: 'var(--bad)' }}>Reason: {doc.reject_reason}</div>}
            </div>
            <div className="row">
              {!doc.purged && <button className="btn btn-ghost btn-sm" onClick={() => openPrivateFile(`/files/document/${doc.id}`)}>Open file</button>}
              {doc.status !== 'approved' && <button className="btn btn-ok btn-sm" disabled={act.busy} onClick={() => review(doc.id, 'approved')}>Approve</button>}
              {doc.status !== 'rejected' && <button className="btn btn-danger btn-sm" disabled={act.busy} onClick={() => setReject({ id: doc.id, reason: '' })}>Reject</button>}
            </div>
          </div>
        ))}
        {history.length > 0 && (
          <details><summary className="small">Previous uploads ({history.length})</summary>
            <ul className="small">{history.map((h) => <li key={h.id}>{DOC_LABELS[h.doc_type]} — {h.status} — {dateTime(h.created_at)}{h.purged && ' (file deleted)'}</li>)}</ul>
          </details>
        )}
        <div><button className="btn btn-danger btn-sm" onClick={() => setPurge('')}>Delete all ID files (retention)</button></div>
      </div>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Bookings</h2>
        {d.bookings.length === 0 ? <Empty>No bookings.</Empty> : (
          <div className="table-wrap"><table><thead><tr><th>Ref</th><th>Car</th><th>Pickup</th><th>Status</th><th>Payment</th><th className="right">Balance</th></tr></thead>
            <tbody>{d.bookings.map((b) => (
              <tr key={b.id}><td><Link to={`/admin/bookings/${b.id}`}>{b.booking_ref}</Link></td><td>{b.car_name}</td><td>{dateTime(b.pickup_at)}</td>
                <td>{b.status_label}</td><td>{PAYMENT_LABELS[b.payment_status]}</td><td className="right">{inr(b.balance_due)}</td></tr>))}</tbody></table></div>
        )}
      </div>
      {reject && (
        <Modal title="Reject document" onClose={() => setReject(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); review(reject.id, 'rejected', reject.reason); }}>
            <Field label="Reason shown to the customer">{(p) => <textarea {...p} required value={reject.reason} onChange={(e) => setReject({ ...reject, reason: e.target.value })} placeholder="e.g. Photo is blurry — please upload a clear photo of the front side" />}</Field>
            <ErrorAlert error={act.error} />
            <button className="btn btn-danger" disabled={act.busy}>Reject &amp; ask to re-upload</button>
          </form>
        </Modal>
      )}
      {purge !== null && (
        <Modal title="Delete identity files" onClose={() => setPurge(null)}>
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault();
            const r = await act.run(() => api(`/admin/customers/${c.id}/documents`, { method: 'DELETE', body: { reason: purge } }));
            if (r) { setPurge(null); reload(); }
          }}>
            <div className="alert alert-warn small">Files are permanently deleted. Review history is kept. The customer will need to upload again before their next booking.</div>
            <Field label="Reason">{(p) => <input {...p} required value={purge} onChange={(e) => setPurge(e.target.value)} placeholder="e.g. Retention period ended / customer request" />}</Field>
            <button className="btn btn-danger" disabled={act.busy}>Delete files</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
