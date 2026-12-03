import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, downloadFile } from '@shared/lib/api.js';
import { inr, dateTime, DOC_LABELS, PAYMENT_LABELS, DEPOSIT_LABELS } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Empty, Field, useAction, Modal, Pager } from '@shared/components/ui.jsx';

// ======================= TRACKING =======================
export function AdminTracking() {
  const [d, { loading, error, reload }] = useLoad(() => api('/admin/tracking'), []);
  const [form, setForm] = useState(null);
  const [hist, setHist] = useState(null);
  const act = useAction();
  if (loading) return <Spinner />;
  const useMyLocation = () => navigator.geolocation?.getCurrentPosition(
    (p) => setForm((f) => ({ ...f, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6) })),
    () => act.setError(new Error('Could not read this device location.')));
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Car tracking</h1>
      <div className="alert alert-info small">
        Live GPS is <strong>not connected</strong>. Positions shown here are manual updates entered by your staff (with time). When you install a GPS tracker, its feed can be added as a new source — the app never shows made-up locations.
      </div>
      <ErrorAlert error={error || act.error} />
      <div className="table-wrap"><table>
        <thead><tr><th>Car</th><th>Listing</th><th>Current rental</th><th>Last update</th><th>Location</th><th></th></tr></thead>
        <tbody>{d.cars.map((c) => (
          <tr key={c.car_id}>
            <td><strong>{c.car_name}</strong><div className="small mono muted">{c.registration_no}</div></td>
            <td><Badge status={c.status === 'active' ? 'approved' : 'pending'}>{c.status}</Badge> {c.availability !== 'available' && <Badge status="due">{c.availability}</Badge>}</td>
            <td>{c.active_booking ? <>{c.active_booking}<div className="small muted">{c.active_customer} · due {dateTime(c.due_back)}</div></> : <span className="muted">—</span>}</td>
            <td>{c.last_update ? <>{c.status_text}<div className="small muted">{dateTime(c.last_update)} · {c.source}</div></> : <span className="muted">No updates</span>}</td>
            <td className="small">{c.location_text || ''}{c.latitude && (<div>
              <a href={`https://www.openstreetmap.org/?mlat=${c.latitude}&mlon=${c.longitude}#map=15/${c.latitude}/${c.longitude}`} target="_blank" rel="noreferrer">Open map ↗</a></div>)}</td>
            <td className="nowrap">
              <button className="btn btn-navy btn-sm" onClick={() => setForm({ car_id: c.car_id, car_name: c.car_name, status_text: c.active_booking ? 'On trip' : 'Parked at office', location_text: '', latitude: '', longitude: '' })}>Update</button>{' '}
              <button className="btn btn-ghost btn-sm" onClick={() => api('/admin/tracking/' + c.car_id).then((r) => setHist({ name: c.car_name, rows: r.updates }))}>History</button>
            </td>
          </tr>))}</tbody>
      </table></div>
      {form && (
        <Modal title={`Update · ${form.car_name}`} onClose={() => setForm(null)}>
          <form className="stack" onSubmit={async (e) => {
            e.preventDefault();
            const body = { car_id: form.car_id, status_text: form.status_text, location_text: form.location_text || undefined,
              ...(form.latitude && form.longitude ? { latitude: form.latitude, longitude: form.longitude } : {}) };
            const r = await act.run(() => api('/admin/tracking', { method: 'POST', body }));
            if (r) { setForm(null); reload(); }
          }}>
            <Field label="Status">{(p) => <input {...p} list="trk" required value={form.status_text} onChange={(e) => setForm({ ...form, status_text: e.target.value })} />}</Field>
            <datalist id="trk"><option>Parked at office</option><option>On trip</option><option>Out for delivery</option><option>At service centre</option><option>Returning</option></datalist>
            <Field label="Location description">{(p) => <input {...p} value={form.location_text} onChange={(e) => setForm({ ...form, location_text: e.target.value })} placeholder="e.g. Hyderabad, near Jubilee Bus Station" />}</Field>
            <div className="grid grid-2">
              <Field label="Latitude (optional)">{(p) => <input {...p} inputMode="decimal" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} />}</Field>
              <Field label="Longitude (optional)">{(p) => <input {...p} inputMode="decimal" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} />}</Field>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={useMyLocation}>Use this device's location (staff with the car)</button>
            <ErrorAlert error={act.error} />
            <button className="btn btn-primary" disabled={act.busy}>Save update</button>
          </form>
        </Modal>
      )}
      {hist && (
        <Modal title={`History · ${hist.name}`} onClose={() => setHist(null)} wide>
          {hist.rows.length === 0 ? <Empty>No updates yet.</Empty> : (
            <ul className="timeline">{hist.rows.map((t) => (
              <li key={t.id}><strong>{t.status_text}</strong>{t.location_text && ` · ${t.location_text}`}{t.booking_ref && <span className="small"> ({t.booking_ref})</span>}
                <div className="small muted">{dateTime(t.created_at)} · {t.recorded_by_name || t.source}{t.latitude && ` · ${t.latitude}, ${t.longitude}`}</div></li>))}
            </ul>)}
        </Modal>
      )}
    </div>
  );
}

// ======================= REPORTS =======================
export function AdminReports() {
  const [tab, setTab] = useState('bookings');
  const [f, setF] = useState({ from: '', to: '', status: '', payment_status: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  // tag the data with its tab: right after a tab click the previous tab's data is still here for one render
  const [d, { loading, error }] = useLoad(() => api(`/admin/reports/${tab}?${qs}`).then((x) => ({ ...x, tab })), [tab, qs]);
  const csv = (name) => downloadFile(`/admin/reports/${tab}?${qs}${qs ? '&' : ''}format=csv`, name).catch((e) => alert(e.message));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Reports</h1>
      <div className="tabs">{[['bookings', 'Bookings'], ['fleet', 'Fleet'], ['payments', 'Payments & deposits'], ['documents', 'ID verification']].map(([k, l]) =>
        <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {(tab === 'bookings' || tab === 'payments') && (
        <div className="card filters">
          <Field label="From">{(p) => <input {...p} type="date" value={f.from} onChange={set('from')} />}</Field>
          <Field label="To">{(p) => <input {...p} type="date" value={f.to} onChange={set('to')} />}</Field>
          {tab === 'bookings' && <Field label="Payment">{(p) => <select {...p} value={f.payment_status} onChange={set('payment_status')}><option value="">All</option>{Object.entries(PAYMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>}
          <button className="btn btn-navy" onClick={() => csv(`${tab}-report.csv`)}>⬇ Export CSV</button>
        </div>
      )}
      {tab === 'fleet' && <div><button className="btn btn-navy" onClick={() => csv('fleet-report.csv')}>⬇ Export CSV</button></div>}
      {tab === 'documents' && <div><button className="btn btn-navy" onClick={() => csv('id-verification-report.csv')}>⬇ Export CSV</button></div>}
      <ErrorAlert error={error} />
      {loading || d?.tab !== tab ? (!error && <Spinner />) : tab === 'bookings' ? (
        <>
          <div className="grid grid-4">
            <div className="card stat"><div className="v">{d.rows.length}</div><div className="l">Bookings</div></div>
            <div className="card stat"><div className="v">{inr(d.totals.rental)}</div><div className="l">Rental value</div></div>
            <div className="card stat"><div className="v">{inr(d.totals.paid)}</div><div className="l">Collected</div></div>
            <div className="card stat"><div className="v">{inr(d.totals.balance)}</div><div className="l">Outstanding</div></div>
          </div>
          <div className="table-wrap"><table>
            <thead><tr><th>Ref</th><th>Customer</th><th>Car</th><th>Period</th><th>Rate</th><th className="right">Advance</th><th className="right">Paid</th><th className="right">Balance</th><th>Deposit</th><th>Status</th></tr></thead>
            <tbody>{d.rows.map((r) => (
              <tr key={r.booking_ref}><td>{r.booking_ref}</td><td>{r.customer_name}</td><td>{r.car_name}</td>
                <td className="small nowrap">{dateTime(r.pickup_at)}<br />{dateTime(r.return_at)}</td><td className="small">{r.rate_formula}</td>
                <td className="right">{inr(r.advance_amount)}</td><td className="right">{inr(r.amount_paid)}</td><td className="right">{inr(r.balance_due)}</td>
                <td className="small">{inr(r.deposit_amount)} · {DEPOSIT_LABELS[r.deposit_status]}</td><td>{r.status}</td></tr>))}</tbody>
          </table></div>
        </>
      ) : tab === 'fleet' ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Car</th><th>Reg.</th><th>Status</th><th>Active now</th><th>Upcoming</th><th>Next pickup</th><th>Completed</th><th>Hours rented</th><th className="right">Revenue</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id}><td>{r.name}</td><td className="mono">{r.registration_no}</td><td>{r.status} / {r.availability}</td><td>{r.active_now}</td><td>{r.upcoming}</td>
              <td className="small">{dateTime(r.next_pickup)}</td><td>{r.completed_rentals}</td><td>{r.hours_rented}</td><td className="right">{inr(r.revenue)}</td></tr>))}</tbody>
        </table></div>
      ) : tab === 'payments' ? (
        <>
          <div className="grid grid-4">
            <div className="card stat"><div className="v">{inr(d.totals.rental_collected)}</div><div className="l">Rental collected</div></div>
            <div className="card stat"><div className="v">{inr(d.totals.deposit_received)}</div><div className="l">Deposits received</div></div>
            <div className="card stat"><div className="v">{inr(d.totals.deposit_refunded)}</div><div className="l">Deposits refunded</div></div>
            <div className="card stat"><div className="v">{inr(d.totals.deposit_deducted)}</div><div className="l">Deposits deducted</div></div>
          </div>
          <h2>Rental payments (verified)</h2>
          {d.payments.length === 0 ? <Empty>None in this period.</Empty> : <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th>Booking</th><th>Customer</th><th>Type</th><th>Method</th><th>Reference</th><th className="right">Amount</th><th>By</th></tr></thead>
            <tbody>{d.payments.map((p, i) => <tr key={i}><td className="small">{dateTime(p.created_at)}</td><td>{p.booking_ref}</td><td>{p.customer}</td><td>{p.kind}</td><td>{p.method}</td><td className="mono small">{p.reference}</td><td className="right">{inr(p.amount)}</td><td className="small">{p.recorded_by}</td></tr>)}</tbody>
          </table></div>}
          <h2>Deposit ledger</h2>
          {d.deposits.length === 0 ? <Empty>None in this period.</Empty> : <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th>Booking</th><th>Customer</th><th>Entry</th><th>Reason</th><th className="right">Amount</th><th>By</th></tr></thead>
            <tbody>{d.deposits.map((p, i) => <tr key={i}><td className="small">{dateTime(p.created_at)}</td><td>{p.booking_ref}</td><td>{p.customer}</td><td>{p.entry_type}</td><td className="small">{p.reason}</td><td className="right">{inr(p.amount)}</td><td className="small">{p.recorded_by}</td></tr>)}</tbody>
          </table></div>}
        </>
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Customer</th><th>Document</th><th>Status</th><th>Uploaded</th><th>Reviewed</th><th>By</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id} style={{ opacity: r.is_current ? 1 : 0.55 }}><td><Link to={`/admin/customers/${r.customer_id}`}>{r.customer}</Link></td><td>{DOC_LABELS[r.doc_type]}{!r.is_current && ' (old)'}</td>
              <td><Badge status={r.status}>{r.status}</Badge>{r.reject_reason && <div className="small">{r.reject_reason}</div>}</td>
              <td className="small">{dateTime(r.uploaded_at)}</td><td className="small">{dateTime(r.reviewed_at)}</td><td className="small">{r.reviewed_by || '—'}</td></tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
}

// ======================= SETTINGS =======================
function SettingInput({ s, set, fe, k, label, hint, type = 'text', area }) {
  return (
    <Field label={label} hint={hint} error={fe[k]}>{(p) => area
      ? <textarea {...p} value={s[k] ?? ''} onChange={set(k)} />
      : <input {...p} type={type} value={s[k] ?? ''} onChange={set(k)} />}</Field>
  );
}

export function AdminSettings() {
  const [s, setS] = useState(null);
  const [, { loading, error }] = useLoad(async () => { const d = await api('/admin/settings'); setS(d.settings); return d; }, []);
  const act = useAction();
  const qr = useAction();
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (saved) { const t = setTimeout(() => setSaved(false), 3000); return () => clearTimeout(t); } return undefined; }, [saved]);
  if (loading || !s) return error ? <ErrorAlert error={error} /> : <Spinner />;
  const fe = act.error?.fields || {};
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    const keys = ['business_name', 'contact_phone', 'contact_email', 'contact_address', 'business_hours', 'upi_id', 'phonepe_number', 'whatsapp_number',
      'advance_mode', 'default_advance', 'hold_minutes', 'min_rental_hours', 'grace_minutes', 'late_fee_per_hour', 'free_cancel_hours',
      'cancellation_policy', 'privacy_policy', 'document_retention_days'];
    const r = await act.run(() => api('/admin/settings', { method: 'PUT', body: Object.fromEntries(keys.map((k) => [k, s[k]])) }));
    if (r) setSaved(true);
  };
  return (
    <form className="stack" onSubmit={save}>
      <h1 style={{ margin: 0 }}>Settings</h1>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Business &amp; contact</h2>
        <div className="grid grid-2">
          <SettingInput s={s} set={set} fe={fe} k="business_name" label="Business name" /><SettingInput s={s} set={set} fe={fe} k="contact_phone" label="Contact phone (Chat → Call)" /><SettingInput s={s} set={set} fe={fe} k="whatsapp_number" label="WhatsApp number (Chat → WhatsApp)" />
          <SettingInput s={s} set={set} fe={fe} k="contact_email" label="Contact email (Chat → Email)" /><SettingInput s={s} set={set} fe={fe} k="business_hours" label="Business hours" />
          <SettingInput s={s} set={set} fe={fe} k="contact_address" label="Address" />
        </div>
      </div>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>UPI / PhonePe payment</h2>
        <div className="grid grid-2">
          <SettingInput s={s} set={set} fe={fe} k="upi_id" label="UPI ID" hint="e.g. ayyappacars@okaxis — shown to customers on the payment page" />
          <SettingInput s={s} set={set} fe={fe} k="phonepe_number" label="PhonePe number" />
        </div>
        <div className="row">
          {s.payment_qr_url ? <img className="qr" src={s.payment_qr_url} alt="Current payment QR" /> : <span className="muted small">No QR uploaded yet.</span>}
          <label className="btn btn-navy" style={{ cursor: 'pointer' }}>{qr.busy ? 'Uploading…' : 'Upload QR / scanner image'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async (e) => {
              const f = e.target.files[0]; e.target.value = ''; if (!f) return;
              const fd = new FormData(); fd.append('qr', f);
              const r = await qr.run(() => api('/admin/settings/qr', { method: 'POST', form: fd }));
              if (r) setS({ ...s, payment_qr_url: r.payment_qr_url });
            }} />
          </label>
        </div>
        <ErrorAlert error={qr.error} />
      </div>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Booking rules</h2>
        <div className="grid grid-3">
          <Field label="Advance mode">{(p) => <select {...p} value={s.advance_mode} onChange={set('advance_mode')}><option value="global">Same advance for all cars</option><option value="car">Per car (set on each car)</option></select>}</Field>
          <SettingInput s={s} set={set} fe={fe} k="default_advance" label="Default booking advance (₹)" type="number" />
          <SettingInput s={s} set={set} fe={fe} k="hold_minutes" label="Unpaid request hold (minutes)" type="number" hint="Released automatically after this" />
          <SettingInput s={s} set={set} fe={fe} k="min_rental_hours" label="Minimum rental (hours)" type="number" />
          <SettingInput s={s} set={set} fe={fe} k="grace_minutes" label="Late-return grace (minutes)" type="number" />
          <SettingInput s={s} set={set} fe={fe} k="late_fee_per_hour" label="Late fee per hour (₹)" type="number" />
          <SettingInput s={s} set={set} fe={fe} k="free_cancel_hours" label="Free cancellation up to (hours before)" type="number" />
          <SettingInput s={s} set={set} fe={fe} k="document_retention_days" label="ID document retention (days)" type="number" hint="Policy reference for staff" />
        </div>
        <SettingInput s={s} set={set} fe={fe} k="cancellation_policy" label="Cancellation & refund policy (shown to customers)" area />
        <SettingInput s={s} set={set} fe={fe} k="privacy_policy" label="Privacy policy" area hint="Have this reviewed for your business — the app does not claim legal compliance." />
      </div>
      <ErrorAlert error={act.error} />
      {saved && <div className="alert alert-ok">Settings saved.</div>}
      <div><button className="btn btn-primary" disabled={act.busy}>{act.busy ? 'Saving…' : 'Save settings'}</button></div>
    </form>
  );
}

// ======================= AUDIT =======================
export function AdminAudit() {
  const [page, setPage] = useState(1);
  const [d, { loading, error }] = useLoad(() => api('/admin/audit?page_size=50&page=' + page), [page]);
  if (loading) return <Spinner />;
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Audit log</h1>
      <ErrorAlert error={error} />
      <div className="table-wrap"><table>
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
        <tbody>{d.rows.map((r) => (
          <tr key={r.id}><td className="small nowrap">{dateTime(r.created_at)}</td><td>{r.actor || 'system'}</td><td>{r.action}</td>
            <td className="small">{r.entity} #{r.entity_id}</td><td className="small mono" style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.details ? JSON.stringify(r.details) : ''}</td></tr>))}</tbody>
      </table></div>
      <Pager page={page} pageSize={50} total={d.total} onPage={setPage} />
    </div>
  );
}
