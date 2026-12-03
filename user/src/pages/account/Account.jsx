import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, openPrivateFile } from '@shared/lib/api.js';
import { useAuth } from '@shared/lib/auth.jsx';
import { inr, dateTime, DOC_LABELS, VERIF_LABELS, PAYMENT_LABELS, DEPOSIT_LABELS, PLAN_LABELS } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Empty, Field, useAction, Modal } from '@shared/components/ui.jsx';
import { QuoteBreakdown } from '@shared/components/CarBits.jsx';
import { MediaGallery, FUEL_LABELS } from '@shared/components/Media.jsx';

function ConditionStage({ bookingId, stage, ins, onDone }) {
  const [mode, setMode] = useState(null);   // 'dispute'
  const [note, setNote] = useState('');
  const act = useAction();
  const title = stage === 'pickup' ? 'At pickup' : 'At return';
  if (!ins || !ins.recorded_at) {
    return <div className="card card-tight"><strong>{title}</strong><p className="small muted" style={{ margin: '4px 0 0' }}>Not recorded yet. Our staff record photos, videos, odometer and fuel when the car is handed {stage === 'pickup' ? 'over' : 'back'}.</p></div>;
  }
  const respond = async (response) => {
    const r = await act.run(() => api(`/bookings/${bookingId}/inspections/${stage}/respond`, { method: 'POST', body: { response, note: note || undefined } }));
    if (r) { setMode(null); onDone(); }
  };
  return (
    <div className="card card-tight stack">
      <div className="row between">
        <strong>{title}</strong>
        {ins.customer_response === 'agreed' && <Badge status="approved">✓ You confirmed</Badge>}
        {ins.customer_response === 'disputed' && <Badge status="rejected">You reported a problem</Badge>}
        {!ins.customer_response && <Badge status="pending">Please review</Badge>}
      </div>
      <div className="grid grid-2 small">
        <div>Odometer<br /><strong>{ins.odometer_km?.toLocaleString('en-IN')} km</strong></div>
        <div>Fuel<br /><strong>{FUEL_LABELS[ins.fuel_level]}</strong></div>
      </div>
      {ins.notes && <div className="small"><strong>Staff notes:</strong> {ins.notes}</div>}
      <MediaGallery media={ins.media} />
      {ins.customer_note && <div className="small"><strong>Your note:</strong> {ins.customer_note}</div>}
      {!ins.customer_response && mode !== 'dispute' && (
        <div className="row">
          <button className="btn btn-ok btn-sm" disabled={act.busy} onClick={() => respond('agreed')}>✓ This is correct</button>
          <button className="btn btn-danger btn-sm" onClick={() => setMode('dispute')}>Report a problem</button>
        </div>
      )}
      {mode === 'dispute' && (
        <div className="stack">
          <Field label="What is wrong or missing?">{(p) => <textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Scratch on the left door is not shown; fuel was less than ½" />}</Field>
          <div className="row"><button className="btn btn-danger btn-sm" disabled={act.busy} onClick={() => respond('disputed')}>Send report</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setMode(null)}>Cancel</button></div>
        </div>
      )}
      <ErrorAlert error={act.error} />
    </div>
  );
}

function Progress({ verification, booking }) {
  const st = booking?.status;
  const steps = [
    ['Account created', 'done'],
    ['Documents submitted', verification === 'not_submitted' ? 'now' : 'done'],
    [verification === 'rejected' ? 'Verification: action needed' : 'Verification', verification === 'approved' ? 'done' : verification === 'rejected' ? 'fail' : verification === 'pending' ? 'now' : ''],
    ['Booking requested', booking ? 'done' : verification === 'approved' ? 'now' : ''],
    ['Advance payment', !booking ? '' : ['payment_pending', 'payment_under_review'].includes(st) ? 'now' : ['expired', 'rejected', 'cancelled'].includes(st) && booking.amount_paid === '0.00' ? 'fail' : 'done'],
    ['Confirmed', ['confirmed', 'ready_for_pickup', 'active', 'returned', 'completed'].includes(st) ? 'done' : ''],
    ['Active', ['active'].includes(st) ? 'now' : ['returned', 'completed'].includes(st) ? 'done' : ''],
    [['cancelled', 'rejected', 'expired'].includes(st) ? booking.status_label : 'Completed', st === 'completed' ? 'done' : ['cancelled', 'rejected', 'expired'].includes(st) ? 'fail' : ''],
  ];
  // phones: the tracker scrolls sideways — bring the current (or last finished) step into view
  const ref = useRef(null);
  useEffect(() => {
    const ol = ref.current;
    if (!ol || ol.scrollWidth <= ol.clientWidth) return;
    const items = [...ol.children];
    const target = items.find((li) => li.classList.contains('now') || li.classList.contains('fail')) || items.filter((li) => li.classList.contains('done')).pop();
    if (target) ol.scrollLeft = target.offsetLeft - ol.clientWidth / 2 + target.offsetWidth / 2;
  });
  return <ol ref={ref} className="progress" aria-label="Your progress" style={{ margin: 0 }}>{steps.map(([t, c]) => <li key={t} className={c}>{t}</li>)}</ol>;
}

export function Account() {
  const { user } = useAuth();
  const [me, meState] = useLoad(() => api('/customer/me'), []);
  const [bk] = useLoad(() => api('/customer/bookings'), []);
  if (meState.loading || !bk) return <Spinner />;
  const v = me.user.verification_status;
  const latest = bk.bookings.find((b) => !['completed', 'cancelled', 'rejected', 'expired'].includes(b.status)) || bk.bookings[0];
  const unread = me.notifications.filter((n) => !n.read_at).length;
  const active = bk.bookings.filter((b) => !['completed', 'cancelled', 'rejected', 'expired'].includes(b.status)).length;
  return (
    <>
    <section className="page-hero account-hero">
      <div className="container">
        <div className="account-hero-row">
          <div className="avatar" aria-hidden>{user.full_name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1>Hello, {user.full_name.split(' ')[0]}</h1>
            <p>Manage your bookings, documents and messages in one place.</p>
          </div>
          <Badge status={v}>{VERIF_LABELS[v]}</Badge>
        </div>
        <div className="account-stats">
          <div><strong>{bk.bookings.length}</strong><span>Total bookings</span></div>
          <div><strong>{active}</strong><span>Active</span></div>
          <div><strong>{unread}</strong><span>New messages</span></div>
          <div className="account-actions">
            <Link to="/cars" className="btn btn-primary btn-sm">New booking</Link>
            <Link to="/account/documents" className="btn btn-outline-light btn-sm">My documents</Link>
          </div>
        </div>
      </div>
    </section>
    <div className="container page stack">
      <Progress verification={v} booking={latest} />
      {v === 'not_submitted' && <div className="alert alert-warn">Next step: <Link to="/account/documents">upload your Aadhaar, driving licence and PAN</Link>. You can browse cars meanwhile.</div>}
      {v === 'pending' && <div className="alert alert-info">Your documents are being reviewed. You'll see the result here. <Link to="/account/documents">View documents</Link></div>}
      {v === 'rejected' && <div className="alert alert-bad">One or more documents need to be re-uploaded. <Link to="/account/documents">See what to fix</Link></div>}
      {v === 'approved' && bk.bookings.length === 0 && <div className="alert alert-ok">You're verified! <Link to="/cars">Choose a car</Link> to request your first booking.</div>}

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <section className="card stack">
          <div className="row between"><h2 style={{ margin: 0 }}>My bookings</h2><Link to="/cars" className="btn btn-primary btn-sm">New booking</Link></div>
          {bk.bookings.length === 0 ? <Empty>No bookings yet.</Empty> : bk.bookings.map((b) => (
            <Link key={b.id} to={`/account/bookings/${b.id}`} className="card card-tight booking-row" style={{ textDecoration: 'none', color: 'inherit', display: 'flex', gap: 12 }}>
              {b.image && <img src={b.image} alt="" style={{ width: 96, height: 60, objectFit: 'cover', borderRadius: 8 }} />}
              <div style={{ flex: 1 }}>
                <div className="row between"><strong>{b.car_name}</strong><Badge status={b.status}>{b.status_label}</Badge></div>
                <div className="small muted">{b.booking_ref} · {dateTime(b.pickup_at)} → {dateTime(b.return_at)}</div>
                <div className="small">Rental {inr(b.rental_amount)} · <Badge status={b.payment_status}>{PAYMENT_LABELS[b.payment_status]}</Badge>
                  {b.cancel_requested && <> · <Badge status="pending">Cancellation requested</Badge></>}</div>
              </div>
            </Link>
          ))}
        </section>
        <section className="card stack">
          <div className="row between">
            <h2 style={{ margin: 0 }}>Messages {unread > 0 && <span className="badge badge-warn">{unread} new</span>}</h2>
            {unread > 0 && <button className="btn btn-ghost btn-sm" onClick={() => api('/customer/notifications/read', { method: 'POST' }).then(meState.reload)}>Mark read</button>}
          </div>
          {me.notifications.length === 0 ? <Empty>No messages yet.</Empty> : (
            <ul className="msg-list">{me.notifications.map((n) => {
              const body = <><span className="msg-text">{n.message}</span><span className="msg-time">{dateTime(n.created_at)}</span></>;
              return (
                <li key={n.id} className={n.read_at ? '' : 'unread'}>
                  {n.link ? <Link to={n.link}>{body}</Link> : <div>{body}</div>}
                </li>
              );
            })}
            </ul>
          )}
        </section>
      </div>
    </div>
    </>
  );
}

export function Documents() {
  const { reload: reloadUser } = useAuth();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [me, { loading, error, reload }] = useLoad(() => api('/customer/me'), []);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  if (loading) return <Spinner />;
  if (error) return <div className="container page"><ErrorAlert error={error} /></div>;
  const docs = Object.fromEntries(me.documents.map((d) => [d.doc_type, d]));
  const status = me.user.verification_status;
  const next = sp.get('next');

  const upload = async (type, file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setErr(new Error('File is larger than 5 MB. Please upload a smaller photo or PDF.')); return; }
    setBusy(type); setErr(null);
    const fd = new FormData(); fd.append('doc_type', type); fd.append('file', file);
    try { await api('/customer/documents', { method: 'POST', form: fd }); await reload(); await reloadUser(); } catch (e) { setErr(e); }
    setBusy(null);
  };

  return (
    <div className="container page stack" style={{ maxWidth: 820 }}>
      {sp.get('welcome') && <div className="alert alert-ok">Account created! One last step before you can book: upload your documents.</div>}
      <h1 style={{ margin: 0 }}>Identity verification</h1>
      <p className="muted" style={{ margin: 0 }}>Upload a clear photo (JPG/PNG/WebP) or PDF of each document, max 5 MB. Files are stored privately and seen only by our verification staff.</p>
      {status === 'approved' && (
        <div className="alert alert-ok">✓ You're verified. {next ? <Link to={next}>Continue your booking →</Link> : <Link to="/cars">Choose a car →</Link>}</div>
      )}
      {status === 'pending' && Object.keys(docs).length === 3 && <div className="alert alert-info">All documents submitted — we'll review them shortly. {next && 'Your booking dates are saved.'}</div>}
      <ErrorAlert error={err} />
      <div className="grid">
        {['aadhaar', 'driving_licence', 'pan'].map((t) => {
          const d = docs[t];
          const canUpload = !d || d.status === 'rejected' || d.status === 'pending';
          return (
            <div className="card row between" key={t}>
              <div style={{ flex: '1 1 240px' }}>
                <h3 style={{ margin: 0 }}>{DOC_LABELS[t]}</h3>
                {d ? (
                  <div className="small">
                    <Badge status={d.status}>{d.status === 'pending' ? 'Under review' : d.status === 'approved' ? 'Approved' : 'Rejected'}</Badge>{' '}
                    <button className="btn btn-ghost btn-sm" onClick={() => openPrivateFile(`/files/document/${d.id}`)}>View my upload</button>
                    {d.status === 'rejected' && <div className="err" style={{ marginTop: 6, color: 'var(--bad)' }}>Reason: {d.reject_reason}</div>}
                  </div>
                ) : <div className="small muted">Not uploaded yet</div>}
              </div>
              {canUpload && (
                <label className={`btn ${d ? 'btn-ghost' : 'btn-primary'}`} style={{ cursor: 'pointer' }}>
                  {busy === t ? 'Uploading…' : d ? (d.status === 'rejected' ? 'Upload again' : 'Replace') : 'Upload'}
                  <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture={undefined} className="sr-only"
                    disabled={!!busy} onChange={(e) => { upload(t, e.target.files[0]); e.target.value = ''; }} />
                </label>
              )}
            </div>
          );
        })}
      </div>
      {next && status === 'approved' && <button className="btn btn-primary" onClick={() => nav(next)}>Continue booking</button>}
    </div>
  );
}

export function BookingDetail() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const [d, { loading, error, reload }] = useLoad(() => api('/customer/bookings/' + id), [id]);
  const [pay, setPay] = useState({ ref: '', amount: '', file: null });
  const [cancel, setCancel] = useState(null);
  const act = useAction();
  if (loading) return <Spinner />;
  if (error) return <div className="container page"><ErrorAlert error={error} /></div>;
  const b = d.booking;
  const pi = d.payment_info;
  const canPay = ['payment_pending', 'payment_under_review'].includes(b.status) || (['confirmed', 'ready_for_pickup', 'active', 'returned'].includes(b.status) && Number(b.balance_due) > 0);
  const due = Number(b.amount_paid) < Number(b.advance_amount) ? Number(b.advance_amount) - Number(b.amount_paid) : Number(b.balance_due);
  const upiLink = pi.upi_id ? `upi://pay?pa=${encodeURIComponent(pi.upi_id)}&pn=${encodeURIComponent(pi.payee_name || 'Ayyappa Car Rental')}&am=${due.toFixed(2)}&cu=INR&tn=${encodeURIComponent(b.booking_ref)}` : null;

  const submitProof = async (e) => {
    e.preventDefault();
    if (!pay.file) { act.setError(new Error('Please attach the payment screenshot.')); return; }
    const fd = new FormData();
    fd.append('screenshot', pay.file);
    if (pay.ref) fd.append('upi_reference', pay.ref.trim());
    if (pay.amount) fd.append('amount', pay.amount);
    const r = await act.run(() => api(`/bookings/${b.id}/payment-evidence`, { method: 'POST', form: fd }));
    if (r) { setPay({ ref: '', amount: '', file: null }); reload(); }
  };

  return (
    <div className="container page stack">
      {sp.get('new') && b.status === 'payment_pending' && <div className="alert alert-ok">Booking requested! Pay the advance below to hold the car.</div>}
      <div className="row between">
        <div><h1 style={{ margin: 0 }}>{b.car_name}</h1><div className="muted">Booking {b.booking_ref}</div></div>
        <Badge status={b.status}>{b.status_label}</Badge>
      </div>
      {b.admin_message && <div className="alert alert-info"><strong>Message from us:</strong> {b.admin_message}</div>}
      {b.status === 'payment_pending' && b.hold_expires_at && (
        <div className="alert alert-warn">Pay the advance and upload proof before <strong>{dateTime(b.hold_expires_at)}</strong>, or the request is released automatically.</div>
      )}
      {b.status === 'payment_under_review' && <div className="alert alert-info">We received your payment proof and are matching it with our UPI account. Your booking is confirmed once verified.</div>}

      <div className="detail-grid">
        <div className="stack">
          <div className="card stack">
            <h2 style={{ margin: 0 }}>Trip</h2>
            <div className="grid grid-2">
              <div><div className="small muted">Pickup</div><strong>{dateTime(b.pickup_at)}</strong></div>
              <div><div className="small muted">Return</div><strong>{dateTime(b.return_at)}</strong></div>
              <div><div className="small muted">Plan</div><strong>{PLAN_LABELS[b.rate_plan]}</strong></div>
              <div><div className="small muted">Payment</div><Badge status={b.payment_status}>{PAYMENT_LABELS[b.payment_status]}</Badge></div>
            </div>
          </div>
          <div className="card">
            <h2>Price breakdown</h2>
            <QuoteBreakdown quote={{ ...b.price_snapshot, advance_amount: b.advance_amount }} />
            <table className="lines" style={{ marginTop: 8 }}><tbody>
              <tr><td>Total rental {Number(b.other_charges) > 0 && '(incl. other charges)'}</td><td className="right">{inr(Number(b.rental_amount) + Number(b.other_charges))}</td></tr>
              <tr><td>Paid & verified</td><td className="right">{inr(b.amount_paid)}</td></tr>
              <tr className="total"><td>Balance due</td><td className="right">{inr(b.balance_due)}</td></tr>
              <tr><td>Security deposit <Badge status={b.deposit_status}>{DEPOSIT_LABELS[b.deposit_status]}</Badge></td><td className="right">{inr(b.deposit_amount)}</td></tr>
              {Number(b.deposit_refunded) > 0 && <tr><td>Deposit refunded</td><td className="right">{inr(b.deposit_refunded)}</td></tr>}
              {Number(b.deposit_deducted) > 0 && <tr><td>Deposit deducted</td><td className="right">{inr(b.deposit_deducted)}</td></tr>}
            </tbody></table>
          </div>
          {(d.inspections?.pickup || d.inspections?.return || ['confirmed', 'ready_for_pickup', 'active', 'returned', 'completed'].includes(b.status)) && (
            <div className="card stack">
              <div className="row between">
                <h2 style={{ margin: 0 }}>Car condition</h2>
                {d.inspections?.km_driven != null && <span className="badge badge-info">{d.inspections.km_driven.toLocaleString('en-IN')} km driven</span>}
              </div>
              <p className="small muted" style={{ margin: 0 }}>Photos, videos, odometer and fuel recorded at handover and return. Please check them — this protects both you and us.</p>
              <ConditionStage bookingId={b.id} stage="pickup" ins={d.inspections?.pickup} onDone={reload} />
              {(d.inspections?.return || ['active', 'returned', 'completed'].includes(b.status)) &&
                <ConditionStage bookingId={b.id} stage="return" ins={d.inspections?.return} onDone={reload} />}
            </div>
          )}
          {b.terms && (
            <p className="small muted" style={{ margin: 0 }}>You accepted <Link to="/terms">{b.terms.title}</Link> version {b.terms.version} on {dateTime(b.terms.accepted_at)}.</p>
          )}
          <div className="card">
            <h2>History</h2>
            <ul className="timeline">{d.history.map((h, i) => (
              <li key={i}><strong>{h.label}</strong>{h.reason && <span className="muted"> — {h.reason}</span>}<div className="small muted">{dateTime(h.created_at)}</div></li>
            ))}</ul>
          </div>
        </div>

        <aside className="stack">
          {canPay && (
            <div className="card stack">
              <h2 style={{ margin: 0 }}>Pay {inr(due)}</h2>
              <p className="small muted" style={{ margin: 0 }}>{Number(b.amount_paid) < Number(b.advance_amount) ? 'Booking advance (part of your rental).' : 'Rental balance.'} The refundable deposit is paid separately at pickup.</p>
              {!pi.upi_id && !pi.phonepe_number && !pi.qr_url ? (
                <div className="alert alert-warn">Online payment details are being set up. Please call us to pay.</div>
              ) : (
                <>
                  {pi.qr_url && <img className="qr" src={pi.qr_url} alt="UPI QR code" style={{ width: 220 }} />}
                  {pi.upi_id && <div>UPI ID: <strong className="mono">{pi.upi_id}</strong>{' '}
                    <button className="btn btn-ghost btn-sm" onClick={() => navigator.clipboard?.writeText(pi.upi_id)}>Copy</button></div>}
                  {pi.phonepe_number && <div>PhonePe: <strong className="mono">{pi.phonepe_number}</strong></div>}
                  {upiLink && <a className="btn btn-navy" href={upiLink}>Open UPI app (mobile)</a>}
                  <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
                    <li>Pay exactly <strong>{inr(due)}</strong> using the QR, UPI ID or PhonePe.</li>
                    <li>Write <strong>{b.booking_ref}</strong> in the payment note.</li>
                    <li>Take a screenshot showing the amount and UPI transaction ID.</li>
                    <li>Upload it below. We verify it against our account.</li>
                  </ol>
                </>
              )}
              <form className="stack" onSubmit={submitProof}>
                <Field label="Payment screenshot" hint="JPG, PNG or WebP, max 5 MB">{(p) => (
                  <input {...p} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPay({ ...pay, file: e.target.files[0] })} />)}</Field>
                <Field label="UPI transaction ID (recommended)" error={act.error?.fields?.upi_reference}>{(p) => <input {...p} value={pay.ref} maxLength={60} onChange={(e) => setPay({ ...pay, ref: e.target.value })} />}</Field>
                <Field label="Amount paid (₹)">{(p) => <input {...p} type="number" min="1" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} placeholder={String(due)} />}</Field>
                <ErrorAlert error={act.error} />
                <button className="btn btn-primary" disabled={act.busy}>{act.busy ? 'Uploading…' : 'Submit payment proof'}</button>
              </form>
            </div>
          )}
          {d.payment_proofs.length > 0 && (
            <div className="card stack">
              <h3 style={{ margin: 0 }}>Payment proofs</h3>
              {d.payment_proofs.map((p) => (
                <div key={p.id} className="row between small">
                  <span>{dateTime(p.created_at)} {p.upi_reference && <span className="mono">· {p.upi_reference}</span>}</span>
                  <span><Badge status={p.status}>{p.status === 'pending' ? 'Under review' : p.status === 'verified' ? `Verified ${inr(p.verified_amount)}` : 'Rejected'}</Badge>
                    {' '}<button className="btn btn-ghost btn-sm" onClick={() => openPrivateFile(`/files/payment/${p.id}`)}>View</button></span>
                  {p.status === 'rejected' && <div className="err" style={{ color: 'var(--bad)', width: '100%' }}>{p.decision_reason}</div>}
                </div>
              ))}
            </div>
          )}
          {['payment_pending', 'payment_under_review', 'confirmed', 'ready_for_pickup'].includes(b.status) && (
            <div className="card stack">
              <h3 style={{ margin: 0 }}>Cancellation</h3>
              <p className="small muted" style={{ margin: 0 }}>{d.cancellation_policy}</p>
              {b.cancel_requested ? <div className="alert alert-info small">Cancellation requested — we'll contact you about any refund.</div>
                : <button className="btn btn-danger" onClick={() => setCancel('')}>{b.status === 'payment_pending' ? 'Cancel request' : 'Request cancellation'}</button>}
            </div>
          )}
        </aside>
      </div>
      {cancel !== null && (
        <Modal title="Cancel booking" onClose={() => setCancel(null)}>
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault();
            const r = await act.run(() => api(`/bookings/${b.id}/cancel-request`, { method: 'POST', body: { reason: cancel } }));
            if (r) { setCancel(null); reload(); }
          }}>
            <Field label="Reason">{(p) => <textarea {...p} required value={cancel} onChange={(e) => setCancel(e.target.value)} />}</Field>
            <ErrorAlert error={act.error} />
            <button className="btn btn-danger" disabled={act.busy}>Confirm</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
