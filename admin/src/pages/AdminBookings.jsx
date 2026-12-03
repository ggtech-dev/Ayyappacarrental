import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, openPrivateFile } from '@shared/lib/api.js';
import { inr, dateTime, isoToLocal, localToIso, PAYMENT_LABELS, DEPOSIT_LABELS, PLAN_LABELS, VERIF_LABELS } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Empty, Field, useAction, Modal, Pager } from '@shared/components/ui.jsx';
import { QuoteBreakdown } from '@shared/components/CarBits.jsx';

const STATUSES = ['payment_pending', 'payment_under_review', 'confirmed', 'ready_for_pickup', 'active', 'returned', 'completed', 'rejected', 'cancelled', 'expired'];
const label = (s) => s.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

export function AdminBookings() {
  const [sp, setSp] = useSearchParams();
  const qs = sp.toString();
  const [d, { loading, error }] = useLoad(() => api('/admin/bookings?' + qs), [qs]);
  const upd = (k, v) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== 'page') n.delete('page'); setSp(n); };
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Bookings</h1>
      <div className="card filters">
        <Field label="Status">{(p) => <select {...p} value={sp.get('status') || ''} onChange={(e) => upd('status', e.target.value)}><option value="">All</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>}</Field>
        <Field label="Payment">{(p) => <select {...p} value={sp.get('payment_status') || ''} onChange={(e) => upd('payment_status', e.target.value)}><option value="">All</option>{Object.entries(PAYMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
        <Field label="Pickup from">{(p) => <input {...p} type="date" value={sp.get('from') || ''} onChange={(e) => upd('from', e.target.value)} />}</Field>
        <Field label="Pickup to">{(p) => <input {...p} type="date" value={sp.get('to') || ''} onChange={(e) => upd('to', e.target.value)} />}</Field>
        <Field label="Customer / ref">{(p) => <input {...p} defaultValue={sp.get('customer') || ''} onKeyDown={(e) => e.key === 'Enter' && upd('customer', e.target.value)} placeholder="Enter to search" />}</Field>
        <label className="check small"><input type="checkbox" checked={sp.get('cancel_requested') === 'true'} onChange={(e) => upd('cancel_requested', e.target.checked ? 'true' : '')} /> Cancellation requests</label>
      </div>
      <ErrorAlert error={error} />
      {loading ? <Spinner /> : d.bookings.length === 0 ? <Empty>No bookings match.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Ref</th><th>Customer</th><th>Car</th><th>Pickup → Return</th><th>Status</th><th>Payment</th><th className="right">Rental</th><th className="right">Balance</th><th>Deposit</th></tr></thead>
          <tbody>{d.bookings.map((b) => (
            <tr key={b.id}>
              <td><Link to={`/admin/bookings/${b.id}`}><strong>{b.booking_ref}</strong></Link>{b.cancel_requested && <div><Badge status="due">Cancel req.</Badge></div>}</td>
              <td>{b.customer_name}<div className="small muted">{b.customer_phone}</div></td><td>{b.car_name}</td>
              <td className="small nowrap">{dateTime(b.pickup_at)}<br />{dateTime(b.return_at)}</td>
              <td><Badge status={b.status}>{b.status_label}</Badge></td>
              <td><Badge status={b.payment_status}>{PAYMENT_LABELS[b.payment_status]}</Badge></td>
              <td className="right">{inr(Number(b.rental_amount) + Number(b.other_charges))}</td><td className="right">{inr(b.balance_due)}</td>
              <td><Badge status={b.deposit_status}>{DEPOSIT_LABELS[b.deposit_status]}</Badge></td>
            </tr>))}</tbody>
        </table></div>
      )}
      {d && <Pager page={d.page} pageSize={d.page_size} total={d.total} onPage={(p) => upd('page', String(p))} />}
    </div>
  );
}

// which manual moves the admin can make from each status
const NEXT = {
  payment_pending: ['rejected', 'cancelled'],
  payment_under_review: ['rejected', 'cancelled'],
  confirmed: ['ready_for_pickup', 'active', 'cancelled'],
  ready_for_pickup: ['active', 'cancelled'],
  returned: ['completed'],
};
const NEEDS_REASON = ['rejected', 'cancelled'];

export function AdminBookingDetail() {
  const { id } = useParams();
  const [d, { loading, error, reload }] = useLoad(() => api('/admin/bookings/' + id), [id]);
  const [modal, setModal] = useState(null);
  const act = useAction();
  if (loading) return <Spinner />;
  if (error) return <ErrorAlert error={error} />;
  const b = d.booking;
  const done = async (fn) => { const r = await act.run(fn); if (r) { setModal(null); reload(); } };
  const changeStatus = (to) => NEEDS_REASON.includes(to) ? setModal({ type: 'status', to, reason: '' })
    : done(() => api(`/admin/bookings/${b.id}/status`, { method: 'POST', body: { to } }));

  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h1 style={{ margin: 0 }}>{b.booking_ref} · {b.car_name}</h1>
          <div className="muted"><Link to={`/admin/customers/${b.customer_id}`}>{b.customer_name}</Link> · {b.customer_phone} · <Badge status={d.customer_verification}>{VERIF_LABELS[d.customer_verification]}</Badge></div>
        </div>
        <Badge status={b.status}>{b.status_label}</Badge>
      </div>
      {b.cancel_requested && <div className="alert alert-warn"><strong>Customer requested cancellation:</strong> {b.cancel_reason}. Decide below (Cancel with a reason, and record any refund).</div>}
      <ErrorAlert error={act.error} />

      <div className="card row">
        <strong>Actions:</strong>
        {(NEXT[b.status] || []).map((to) => (
          <button key={to} className={`btn btn-sm ${NEEDS_REASON.includes(to) ? 'btn-danger' : 'btn-navy'}`} disabled={act.busy} onClick={() => changeStatus(to)}>
            {to === 'active' ? 'Hand over car (Active)' : `Mark ${label(to)}`}
          </button>
        ))}
        {b.status === 'active' && <button className="btn btn-sm btn-navy" onClick={() => setModal({ type: 'return', at: isoToLocal(new Date()), note: '' })}>Mark returned</button>}
        {['confirmed', 'ready_for_pickup', 'active', 'returned'].includes(b.status) && Number(b.balance_due) > 0 &&
          <button className="btn btn-sm btn-ghost" onClick={() => setModal({ type: 'pay', amount: b.balance_due, method: 'cash', reference: '', notes: '' })}>Record balance payment</button>}
        <button className="btn btn-sm btn-ghost" onClick={() => setModal({ type: 'deposit', entry_type: Number(b.deposit_received) === 0 ? 'received' : 'refund', amount: Number(b.deposit_received) === 0 ? b.deposit_amount : b.deposit_held, method: 'cash', reason: '' })}>Deposit entry</button>
        <button className="btn btn-sm btn-ghost" onClick={() => setModal({ type: 'msg', message: '' })}>Message customer</button>
      </div>

      {(() => {
        const ins = d.inspections || {};
        const st = (x) => (!x?.recorded_at ? 'Not recorded' : `${x.odometer_km?.toLocaleString('en-IN')} km · ${x.fuel_level} · ${x.media.length} files${x.customer_response ? ` · customer ${x.customer_response}` : ''}`);
        const needPickup = ['confirmed', 'ready_for_pickup'].includes(b.status) && !ins.pickup?.recorded_at;
        const needReturn = b.status === 'active' && !ins.return?.recorded_at;
        return (
          <div className={`card row between ${needPickup || needReturn ? 'stat hl' : ''}`}>
            <div className="small">
              <strong>Car condition:</strong> Pickup — {st(ins.pickup)} · Return — {st(ins.return)}
              {ins.km_driven != null && <> · <strong>{ins.km_driven.toLocaleString('en-IN')} km driven</strong></>}
              {needPickup && <div style={{ color: 'var(--warn)' }}>Record the pickup photos, odometer and fuel before handing over the car.</div>}
              {needReturn && <div style={{ color: 'var(--warn)' }}>Record the return photos, odometer and fuel before marking returned.</div>}
            </div>
            <Link className="btn btn-navy btn-sm" to={`/admin/inspections/${b.id}`}>Open inspection &amp; gallery</Link>
          </div>
        );
      })()}

      <div className="detail-grid">
        <div className="stack">
          <div className="card grid grid-2">
            <div><div className="small muted">Pickup</div><strong>{dateTime(b.pickup_at)}</strong></div>
            <div><div className="small muted">Return</div><strong>{dateTime(b.return_at)}</strong>{b.actual_return_at && <div className="small">Actual: {dateTime(b.actual_return_at)}</div>}</div>
            <div><div className="small muted">Plan</div>{PLAN_LABELS[b.rate_plan]}</div>
            <div><div className="small muted">Car reg.</div><span className="mono">{b.registration_no || '—'}</span></div>
            {b.customer_note && <div style={{ gridColumn: '1/-1' }}><div className="small muted">Customer note</div>{b.customer_note}</div>}
            <div style={{ gridColumn: '1/-1' }}><div className="small muted">Terms accepted</div>
              {d.terms ? <>v{d.terms.version} · {d.terms.title} · {dateTime(d.terms.accepted_at)}</> : <span className="muted">— (booked before terms were introduced)</span>}</div>
          </div>
          <div className="card">
            <h2>Price (snapshot at booking)</h2>
            <QuoteBreakdown quote={{ ...b.price_snapshot, advance_amount: b.advance_amount }} />
            <table className="lines" style={{ marginTop: 8 }}><tbody>
              <tr><td>Other charges</td><td className="right">{inr(b.other_charges)}</td></tr>
              <tr><td>Verified rental payments</td><td className="right">{inr(b.amount_paid)}</td></tr>
              <tr className="total"><td>Balance due</td><td className="right">{inr(b.balance_due)}</td></tr>
            </tbody></table>
          </div>
          <div className="card">
            <h2>Payment proofs</h2>
            {d.payment_proofs.length === 0 ? <Empty>None uploaded.</Empty> : d.payment_proofs.map((p) => (
              <div key={p.id} className="row between card card-tight" style={{ marginBottom: 8 }}>
                <div className="small">
                  <strong>{p.upi_reference || 'No reference given'}</strong> · claimed {inr(p.claimed_amount)} · {dateTime(p.created_at)}
                  <div><Badge status={p.status}>{p.status}</Badge> {p.verified_amount && `${inr(p.verified_amount)} by ${p.verified_by_name}`} {p.decision_reason && `— ${p.decision_reason}`}</div>
                </div>
                <div className="row">
                  <button className="btn btn-ghost btn-sm" onClick={() => openPrivateFile(`/files/payment/${p.id}`)}>View screenshot</button>
                  {p.status === 'pending' && <Link className="btn btn-primary btn-sm" to="/admin/payments">Review</Link>}
                </div>
              </div>
            ))}
          </div>
          <div className="card">
            <h2>Ledger</h2>
            <h3 className="small muted">Rental payments</h3>
            {d.payments.length === 0 ? <p className="small muted">None.</p> : (
              <table className="lines"><tbody>{d.payments.map((p) => (
                <tr key={p.id}><td>{label(p.kind)} · {p.method}{p.reference && ` · ${p.reference}`}<div className="small muted">{dateTime(p.created_at)} by {p.recorded_by_name}{p.notes && ` — ${p.notes}`}</div></td><td className="right">{inr(p.amount)}</td></tr>
              ))}</tbody></table>)}
            <h3 className="small muted" style={{ marginTop: 12 }}>Security deposit · <Badge status={b.deposit_status}>{DEPOSIT_LABELS[b.deposit_status]}</Badge> · held {inr(b.deposit_held)} of {inr(b.deposit_amount)}</h3>
            {d.deposit_ledger.length === 0 ? <p className="small muted">No deposit entries.</p> : (
              <table className="lines"><tbody>{d.deposit_ledger.map((x) => (
                <tr key={x.id}><td>{label(x.entry_type)}{x.method && ` · ${x.method}`} — {x.reason}<div className="small muted">{dateTime(x.created_at)} by {x.recorded_by_name}</div></td>
                  <td className="right" style={{ color: x.entry_type === 'received' ? 'inherit' : 'var(--bad)' }}>{x.entry_type === 'received' ? '' : '−'}{inr(x.amount)}</td></tr>
              ))}</tbody></table>)}
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h2>History</h2>
            <ul className="timeline">{d.history.map((h, i) => (
              <li key={i}><strong>{h.label}</strong> <span className="small muted">by {h.actor || 'system'}</span>{h.reason && <div className="small">{h.reason}</div>}<div className="small muted">{dateTime(h.created_at)}</div></li>
            ))}</ul>
          </div>
          {d.tracking.length > 0 && (
            <div className="card"><h2>Tracking updates</h2>
              <ul className="timeline">{d.tracking.map((t) => <li key={t.id}><strong>{t.status_text}</strong>{t.location_text && ` · ${t.location_text}`}<div className="small muted">{dateTime(t.created_at)}</div></li>)}</ul>
            </div>
          )}
        </div>
      </div>

      {modal?.type === 'status' && (
        <Modal title={`${label(modal.to)} booking`} onClose={() => setModal(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); done(() => api(`/admin/bookings/${b.id}/status`, { method: 'POST', body: { to: modal.to, reason: modal.reason } })); }}>
            <Field label="Reason (shown to the customer)">{(p) => <textarea {...p} required value={modal.reason} onChange={(e) => setModal({ ...modal, reason: e.target.value })} />}</Field>
            {Number(b.amount_paid) > 0 && <div className="alert alert-info small">Customer has paid {inr(b.amount_paid)}. Record any refund separately as a payment note / deposit refund according to your policy.</div>}
            <ErrorAlert error={act.error} />
            <button className="btn btn-danger" disabled={act.busy}>Confirm</button>
          </form>
        </Modal>
      )}
      {modal?.type === 'return' && (
        <Modal title="Mark car returned" onClose={() => setModal(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); done(() => api(`/admin/bookings/${b.id}/return`, { method: 'POST', body: { actual_return_at: localToIso(modal.at), note: modal.note || undefined } })); }}>
            <Field label="Actual return time" hint="Late fee is added automatically after the grace period (see Settings)">{(p) => <input {...p} type="datetime-local" required value={modal.at} onChange={(e) => setModal({ ...modal, at: e.target.value })} />}</Field>
            <Field label="Note (fuel, km, condition)">{(p) => <input {...p} value={modal.note} onChange={(e) => setModal({ ...modal, note: e.target.value })} />}</Field>
            <ErrorAlert error={act.error} />
            <button className="btn btn-primary" disabled={act.busy}>Mark returned</button>
          </form>
        </Modal>
      )}
      {modal?.type === 'pay' && (
        <Modal title="Record payment received" onClose={() => setModal(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); done(() => api(`/admin/bookings/${b.id}/offline-payment`, { method: 'POST', body: { amount: modal.amount, method: modal.method, reference: modal.reference || undefined, notes: modal.notes || undefined } })); }}>
            <p className="small muted" style={{ margin: 0 }}>For rental money only — use “Deposit entry” for the security deposit.</p>
            <Field label="Amount (₹)">{(p) => <input {...p} type="number" min="1" step="0.01" required value={modal.amount} onChange={(e) => setModal({ ...modal, amount: e.target.value })} />}</Field>
            <Field label="Method">{(p) => <select {...p} value={modal.method} onChange={(e) => setModal({ ...modal, method: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="phonepe">PhonePe</option><option value="bank">Bank transfer</option><option value="other">Other</option></select>}</Field>
            <Field label="Reference (UPI txn id)">{(p) => <input {...p} value={modal.reference} onChange={(e) => setModal({ ...modal, reference: e.target.value })} />}</Field>
            <Field label="Notes">{(p) => <input {...p} value={modal.notes} onChange={(e) => setModal({ ...modal, notes: e.target.value })} />}</Field>
            <ErrorAlert error={act.error} />
            <button className="btn btn-primary" disabled={act.busy}>Save payment</button>
          </form>
        </Modal>
      )}
      {modal?.type === 'deposit' && (
        <Modal title="Deposit ledger entry" onClose={() => setModal(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); done(() => api(`/admin/bookings/${b.id}/deposit`, { method: 'POST', body: { entry_type: modal.entry_type, amount: modal.amount, method: modal.method, reason: modal.reason } })); }}>
            <div className="small muted">Deposit {inr(b.deposit_amount)} · received {inr(b.deposit_received)} · currently held {inr(b.deposit_held)}</div>
            <Field label="Entry">{(p) => <select {...p} value={modal.entry_type} onChange={(e) => setModal({ ...modal, entry_type: e.target.value })}><option value="received">Received from customer</option><option value="refund">Refund to customer</option><option value="deduction">Deduction (damage / fuel / fines)</option></select>}</Field>
            <Field label="Amount (₹)">{(p) => <input {...p} type="number" min="1" step="0.01" required value={modal.amount} onChange={(e) => setModal({ ...modal, amount: e.target.value })} />}</Field>
            <Field label="Method">{(p) => <select {...p} value={modal.method} onChange={(e) => setModal({ ...modal, method: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="phonepe">PhonePe</option><option value="bank">Bank</option><option value="other">Other</option></select>}</Field>
            <Field label="Reason / note (required)">{(p) => <input {...p} required value={modal.reason} onChange={(e) => setModal({ ...modal, reason: e.target.value })} placeholder={modal.entry_type === 'deduction' ? 'e.g. Scratch on rear bumper — ₹1,500' : 'e.g. Collected at pickup'} />}</Field>
            <ErrorAlert error={act.error} />
            <button className="btn btn-primary" disabled={act.busy}>Save entry</button>
          </form>
        </Modal>
      )}
      {modal?.type === 'msg' && (
        <Modal title="Message customer" onClose={() => setModal(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); done(() => api(`/admin/bookings/${b.id}/message`, { method: 'POST', body: { message: modal.message } })); }}>
            <Field label="Message (shown on their booking and dashboard)">{(p) => <textarea {...p} required value={modal.message} onChange={(e) => setModal({ ...modal, message: e.target.value })} placeholder="e.g. Pickup from our Karimnagar office, bring your original licence." />}</Field>
            <ErrorAlert error={act.error} />
            <button className="btn btn-primary" disabled={act.busy}>Send</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function AdminPayments() {
  const [status, setStatus] = useState('pending');
  const [d, { loading, error, reload }] = useLoad(() => api('/admin/payment-evidence?status=' + status), [status]);
  const [rev, setRev] = useState(null);
  const act = useAction();
  const submit = async (e) => {
    e.preventDefault();
    const r = await act.run(() => api(`/admin/payment-evidence/${rev.item.id}/review`, { method: 'POST', body: {
      decision: rev.decision, amount: rev.decision === 'verified' ? rev.amount : undefined, upi_reference: rev.ref || undefined,
      reason: rev.reason || undefined, confirm_checked_bank: rev.checked } }));
    if (r) { setRev(null); reload(); }
  };
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Payment review</h1>
      <div className="alert alert-info small">Open the screenshot, then <strong>check your bank / UPI app</strong> for a matching credit (amount, transaction ID, time). Only then mark it verified. A screenshot alone never confirms a booking.</div>
      <div className="tabs">{['pending', 'verified', 'rejected'].map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{label(s)}</button>)}</div>
      <ErrorAlert error={error} />
      {loading ? <Spinner /> : d.items.length === 0 ? <Empty>Nothing here.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Uploaded</th><th>Booking</th><th>Customer</th><th>UPI ref</th><th className="right">Claimed</th><th className="right">Advance</th><th>Screenshot</th><th></th></tr></thead>
          <tbody>{d.items.map((x) => (
            <tr key={x.id}>
              <td className="nowrap small">{dateTime(x.created_at)}</td>
              <td><Link to={`/admin/bookings/${x.booking_id}`}>{x.booking_ref}</Link><div className="small muted">{x.car_name}</div></td>
              <td>{x.customer_name}</td><td className="mono small">{x.upi_reference || '—'}</td>
              <td className="right">{inr(x.claimed_amount)}</td><td className="right">{inr(x.advance_amount)}</td>
              <td><button className="btn btn-ghost btn-sm" onClick={() => openPrivateFile(`/files/payment/${x.id}`)}>Open</button></td>
              <td className="nowrap">{x.status === 'pending' ? <>
                <button className="btn btn-ok btn-sm" onClick={() => setRev({ item: x, decision: 'verified', amount: x.claimed_amount || x.advance_amount, ref: x.upi_reference || '', reason: '', checked: false })}>Verify</button>{' '}
                <button className="btn btn-danger btn-sm" onClick={() => setRev({ item: x, decision: 'rejected', reason: '' })}>Reject</button></>
                : <span className="small">{x.status === 'verified' ? inr(x.verified_amount) : x.decision_reason}</span>}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      {rev && (
        <Modal title={rev.decision === 'verified' ? 'Verify payment' : 'Reject payment proof'} onClose={() => setRev(null)}>
          <form className="stack" onSubmit={submit}>
            <div className="small">Booking <strong>{rev.item.booking_ref}</strong> · {rev.item.customer_name} · advance {inr(rev.item.advance_amount)}</div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openPrivateFile(`/files/payment/${rev.item.id}`)}>Open screenshot</button>
            {rev.decision === 'verified' ? (<>
              <Field label="Amount actually received (₹)">{(p) => <input {...p} type="number" min="1" step="0.01" required value={rev.amount} onChange={(e) => setRev({ ...rev, amount: e.target.value })} />}</Field>
              <Field label="UPI transaction ID (as in your bank app)">{(p) => <input {...p} value={rev.ref} onChange={(e) => setRev({ ...rev, ref: e.target.value })} />}</Field>
              <label className="check"><input type="checkbox" checked={rev.checked} onChange={(e) => setRev({ ...rev, checked: e.target.checked })} required />
                <span>I checked our bank / UPI app and this amount was credited.</span></label>
              <Field label="Note (optional)">{(p) => <input {...p} value={rev.reason} onChange={(e) => setRev({ ...rev, reason: e.target.value })} />}</Field>
            </>) : (
              <Field label="Reason (shown to the customer)">{(p) => <textarea {...p} required value={rev.reason} onChange={(e) => setRev({ ...rev, reason: e.target.value })} placeholder="e.g. No matching credit found for this transaction ID" />}</Field>
            )}
            <ErrorAlert error={act.error} />
            <button className={`btn ${rev.decision === 'verified' ? 'btn-ok' : 'btn-danger'}`} disabled={act.busy}>{rev.decision === 'verified' ? 'Mark verified' : 'Reject'}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
