import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, getToken, refreshSession } from '@shared/lib/api.js';
import { dateTime } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Empty, Field, useAction } from '@shared/components/ui.jsx';
import { MediaGallery, FUEL_LABELS } from '@shared/components/Media.jsx';

const STATES = [
  ['all', 'All'], ['pickup_due', 'Pickup due'], ['return_due', 'Return due'],
  ['awaiting_customer', 'Awaiting customer'], ['disputed', 'Disputed'], ['complete', 'Complete'],
];
const STATE_TONE = { pickup_due: 'due', return_due: 'due', awaiting_customer: 'pending', disputed: 'rejected', complete: 'approved', none: 'expired' };
const STATE_LABEL = Object.fromEntries(STATES);
const RESP = { agreed: ['approved', 'Customer agreed'], disputed: ['rejected', 'Customer disputed'] };

export function AdminInspections() {
  const [sp, setSp] = useSearchParams();
  const state = sp.get('state') || 'all';
  const q = sp.get('q') || '';
  const [d, { loading, error }] = useLoad(() => api(`/admin/inspections?${new URLSearchParams({ state, ...(q && { q }) })}`), [state, q]);
  const upd = (k, v) => { const n = new URLSearchParams(sp); if (v && v !== 'all') n.set(k, v); else n.delete(k); setSp(n); };
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Pickup &amp; return inspections</h1>
      <p className="small muted" style={{ margin: 0 }}>Record odometer, fuel, photos and videos at every handover and return. A booking cannot be marked Active or Returned without them.</p>
      <div className="tabs">
        {STATES.map(([k, l]) => (
          <button key={k} className={state === k ? 'on' : ''} onClick={() => upd('state', k)}>
            {l}{k !== 'all' && d?.counts?.[k] ? ` (${d.counts[k]})` : ''}
          </button>
        ))}
      </div>
      <input placeholder="Search customer, car, phone or booking ref — press Enter" defaultValue={q} style={{ maxWidth: 420 }}
        onKeyDown={(e) => e.key === 'Enter' && upd('q', e.target.value)} aria-label="Search" />
      <ErrorAlert error={error} />
      {loading ? <Spinner /> : d.rows.length === 0 ? <Empty>Nothing here.</Empty> : (
        <div className="grid grid-3">
          {d.rows.map((r) => (
            <Link key={r.booking_id} to={`/admin/inspections/${r.booking_id}`} className="card car-card" style={{ textDecoration: 'none', color: 'inherit' }}>
              {r.cover_url ? <img className="img" src={r.cover_url} alt="" loading="lazy" /> : <div className="noimg">No photos yet</div>}
              <div className="body">
                <div className="row between"><strong>{r.car_name}</strong><Badge status={STATE_TONE[r.inspection_state]}>{STATE_LABEL[r.inspection_state] || 'Not started'}</Badge></div>
                <div className="small">{r.customer_name} · {r.customer_phone}</div>
                <div className="small muted">{r.booking_ref} · {r.status_label} · {dateTime(r.pickup_at)}</div>
                <div className="small">
                  Pickup: {r.pickup_recorded_at ? `${r.pickup_km?.toLocaleString('en-IN')} km · ${FUEL_LABELS[r.pickup_fuel]} · ${r.pickup_media} files` : '—'}<br />
                  Return: {r.return_recorded_at ? `${r.return_km?.toLocaleString('en-IN')} km · ${FUEL_LABELS[r.return_fuel]} · ${r.return_media} files` : '—'}
                  {r.km_driven != null && <><br /><strong>{r.km_driven.toLocaleString('en-IN')} km driven</strong></>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Upload with a real progress bar (videos can be large). */
function uploadWithProgress(url, form, onProgress) {
  const send = (token) => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api' + url);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(Object.assign(new Error(data?.error?.message || `Upload failed (${xhr.status})`), { status: xhr.status }));
    };
    xhr.onerror = () => reject(new Error('Network error during upload.'));
    xhr.send(form);
  });
  return send(getToken()).catch(async (e) => {
    if (e.status !== 401) throw e;
    const s = await refreshSession();
    if (!s) throw e;
    return send(getToken());
  });
}

function StagePanel({ booking, stage, ins, prev, onChange }) {
  const editable = stage === 'pickup'
    ? ['confirmed', 'ready_for_pickup', 'active'].includes(booking.status)
    : ['active', 'returned'].includes(booking.status);
  const [f, setF] = useState({ odometer_km: '', fuel_level: '', notes: '' });
  useEffect(() => {
    setF({ odometer_km: ins?.odometer_km ?? '', fuel_level: ins?.fuel_level ?? '', notes: ins?.notes ?? '' });
  }, [ins?.recorded_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pct, setPct] = useState(null);
  const save = useAction();
  const up = useAction();
  const fe = save.error?.fields || {};
  const locked = !!ins?.customer_response;
  const title = stage === 'pickup' ? 'Pickup (handover)' : 'Return';

  const submit = async (e) => {
    e.preventDefault();
    const r = await save.run(() => api(`/admin/bookings/${booking.id}/inspections/${stage}`, { method: 'PUT', body: f }));
    if (r) onChange(r.inspections);
  };
  const upload = async (files) => {
    if (!files.length) return;
    const fd = new FormData();
    [...files].forEach((x) => fd.append('files', x));
    setPct(0);
    const r = await up.run(() => uploadWithProgress(`/admin/bookings/${booking.id}/inspections/${stage}/media`, fd, setPct));
    setPct(null);
    if (r) onChange(r.inspections);
  };
  const del = async (m) => {
    if (!window.confirm(`Delete this ${m.type}?`)) return;
    const r = await up.run(() => api(`/admin/inspection-media/${m.id}`, { method: 'DELETE' }));
    if (r) onChange((await api(`/admin/bookings/${booking.id}/inspections`)).inspections);
  };

  return (
    <section className="card stack">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{title}</h2>
        {ins?.customer_response ? <Badge status={RESP[ins.customer_response][0]}>{RESP[ins.customer_response][1]}</Badge>
          : ins?.recorded_at ? <Badge status="pending">Waiting for customer</Badge> : <Badge status="expired">Not recorded</Badge>}
      </div>
      {ins?.customer_note && <div className={`alert ${ins.customer_response === 'disputed' ? 'alert-bad' : 'alert-info'} small`}><strong>Customer:</strong> {ins.customer_note}</div>}
      {!editable && !ins && <p className="small muted" style={{ margin: 0 }}>
        {stage === 'pickup' ? 'Available once the booking is confirmed.' : 'Available once the car is handed over (Active).'}</p>}

      {(editable || ins) && (
        <form className="stack" onSubmit={submit}>
          <div className="grid grid-2">
            <Field label="Odometer (km)" error={fe.odometer_km} hint={prev?.odometer_km != null ? `Pickup was ${prev.odometer_km.toLocaleString('en-IN')} km` : undefined}>
              {(p) => <input {...p} type="number" inputMode="numeric" min="0" required disabled={!editable} value={f.odometer_km} onChange={(e) => setF({ ...f, odometer_km: e.target.value })} />}</Field>
            <Field label="Fuel level" error={fe.fuel_level}>{(p) => (
              <select {...p} required disabled={!editable} value={f.fuel_level} onChange={(e) => setF({ ...f, fuel_level: e.target.value })}>
                <option value="">Select…</option>{Object.entries(FUEL_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>)}</Field>
          </div>
          <Field label="Notes (scratches, dents, accessories, cleanliness)">{(p) => <textarea {...p} disabled={!editable} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Small scratch on rear bumper (already existing). Spare wheel, jack and 2 floor mats present." />}</Field>
          <ErrorAlert error={save.error} />
          {editable && <div className="row">
            <button className="btn btn-navy btn-sm" disabled={save.busy}>{save.busy ? 'Saving…' : ins?.recorded_at ? 'Update details' : 'Save details'}</button>
            {locked && <span className="small muted">Saving again asks the customer to confirm again.</span>}
          </div>}
        </form>
      )}

      {(editable || ins?.media?.length > 0) && (
        <div className="stack">
          <div className="row between">
            <strong>Photos &amp; videos</strong>
            {editable && !locked && (
              <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                {pct !== null ? `Uploading ${pct}%…` : '+ Add photos / videos'}
                <input type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" className="sr-only"
                  disabled={pct !== null} onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
              </label>
            )}
          </div>
          {editable && !locked && <p className="small muted" style={{ margin: 0 }}>On a phone this opens the camera. Cover all four sides, roof, wheels, interior, dashboard (odometer + fuel) and any existing damage. Up to 20 files at once, videos up to 150 MB.</p>}
          {pct !== null && <div style={{ height: 6, background: 'var(--border)', borderRadius: 3 }}><div style={{ width: `${pct}%`, height: '100%', background: 'var(--saffron)', borderRadius: 3 }} /></div>}
          <ErrorAlert error={up.error} />
          <MediaGallery media={ins?.media || []} onDelete={editable && !locked ? del : undefined} />
        </div>
      )}
      {ins?.recorded_at && <div className="small muted">Recorded {dateTime(ins.recorded_at)} by {ins.recorded_by_name || 'staff'}{ins.customer_responded_at && ` · customer responded ${dateTime(ins.customer_responded_at)}`}</div>}
    </section>
  );
}

export function AdminInspectionDetail() {
  const { bookingId } = useParams();
  const [d, { loading, error, setData }] = useLoad(() => api(`/admin/bookings/${bookingId}/inspections`), [bookingId]);
  if (loading) return <Spinner />;
  if (error) return <ErrorAlert error={error} />;
  const b = d.booking;
  const ins = d.inspections;
  const onChange = (inspections) => setData({ ...d, inspections });
  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h1 style={{ margin: 0 }}>{b.car_name} <span className="muted mono small">{b.registration_no}</span></h1>
          <div className="muted"><Link to={`/admin/customers/${b.customer_id}`}>{b.customer_name}</Link> · {b.customer_phone} · <Link to={`/admin/bookings/${b.id}`}>{b.booking_ref}</Link></div>
          <div className="small muted">{dateTime(b.pickup_at)} → {dateTime(b.return_at)}</div>
        </div>
        <div className="row">
          <Badge status={b.status}>{b.status_label}</Badge>
          {ins.km_driven != null && <span className="badge badge-info">{ins.km_driven.toLocaleString('en-IN')} km driven</span>}
        </div>
      </div>
      {['confirmed', 'ready_for_pickup'].includes(b.status) && ins.pickup?.recorded_at && ins.pickup.media.some((m) => m.type === 'photo') && (
        <div className="alert alert-ok small">Pickup record complete. You can now <Link to={`/admin/bookings/${b.id}`}>hand over the car (mark Active)</Link>.</div>
      )}
      {b.status === 'active' && ins.return?.recorded_at && ins.return.media.some((m) => m.type === 'photo') && (
        <div className="alert alert-ok small">Return record complete. You can now <Link to={`/admin/bookings/${b.id}`}>mark the car returned</Link>.</div>
      )}
      <div className="stage-grid">
        <StagePanel booking={b} stage="pickup" ins={ins.pickup} onChange={onChange} />
        <StagePanel booking={b} stage="return" ins={ins.return} prev={ins.pickup} onChange={onChange} />
      </div>
    </div>
  );
}
