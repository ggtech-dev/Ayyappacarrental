import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '@shared/lib/api.js';
import { inr } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Badge, Empty, Field, useAction } from '@shared/components/ui.jsx';

export function AdminCars() {
  const [d, { loading, error, reload }] = useLoad(() => api('/admin/cars'), []);
  const act = useAction();
  if (loading) return <Spinner />;
  const setStatus = (id, body) => act.run(() => api(`/admin/cars/${id}/status`, { method: 'PATCH', body })).then(reload);
  return (
    <div className="stack">
      <div className="row between"><h1 style={{ margin: 0 }}>Cars &amp; prices</h1><Link className="btn btn-primary" to="/admin/cars/new">+ Add car</Link></div>
      <ErrorAlert error={error || act.error} />
      {d.cars.length === 0 ? <Empty>No cars yet. Add your first car.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Car</th><th>Reg. no</th><th>Seats</th><th className="right">Hour</th><th className="right">12 h</th><th className="right">Day</th><th className="right">Multi-day</th><th className="right">Deposit</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{d.cars.map((c) => (
            <tr key={c.id} style={{ opacity: c.status === 'archived' ? 0.55 : 1 }}>
              <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                {c.images[0] ? <img src={c.images[0].url} alt="" style={{ width: 64, height: 40, objectFit: 'cover', borderRadius: 6 }} /> : <span className="badge badge-warn">No photo</span>}
                <Link to={`/admin/cars/${c.id}`}><strong>{c.name}</strong></Link></div></td>
              <td className="mono nowrap">{c.registration_no || '—'}</td><td>{c.seats}</td>
              <td className="right">{inr(c.pricing?.hourly_rate)}</td><td className="right">{inr(c.pricing?.half_day_rate)}</td>
              <td className="right">{inr(c.pricing?.daily_rate)}</td><td className="right">{inr(c.pricing?.multi_day_rate)}</td>
              <td className="right">{inr(c.pricing?.deposit_amount)}</td>
              <td><Badge status={c.status === 'active' ? 'approved' : c.status === 'disabled' ? 'pending' : 'expired'}>{c.status}</Badge>
                {c.availability !== 'available' && <> <Badge status="due">{c.availability}</Badge></>}</td>
              <td className="nowrap">
                <Link className="btn btn-ghost btn-sm" to={`/admin/cars/${c.id}`}>Edit</Link>{' '}
                {c.status === 'active'
                  ? <button className="btn btn-ghost btn-sm" disabled={act.busy} onClick={() => setStatus(c.id, { status: 'disabled' })}>Disable</button>
                  : <button className="btn btn-ok btn-sm" disabled={act.busy} onClick={() => setStatus(c.id, { status: 'active' })}>{c.status === 'archived' ? 'Restore' : 'Enable'}</button>}
              </td>
            </tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
}

function PriceInput({ car, setP, fe, k, label, hint }) {
  return <Field label={label} hint={hint} error={fe[`pricing.${k}`]}>{(p) => <input {...p} type="number" min="0" step="0.01" value={car.pricing[k]} onChange={setP(k)} />}</Field>;
}

const EMPTY = {
  name: '', make: '', model: '', vehicle_type: '', registration_no: '', seats: 5, transmission: '', fuel_type: '',
  luggage_capacity: '', description: '', features: [], status: 'active', availability: 'available', sort_order: 0,
  pricing: { hourly_rate: '', half_day_rate: '', daily_rate: '', multi_day_rate: '', multi_day_min_days: 3, deposit_amount: 10000, advance_amount: '' },
};

export function AdminCarEdit() {
  const { id } = useParams();
  const isNew = id === 'new';
  const nav = useNavigate();
  const [car, setCar] = useState(null);
  const [, { loading, error }] = useLoad(async () => {
    if (isNew) { setCar(EMPTY); return EMPTY; }
    const d = await api('/admin/cars/' + id);
    const p = d.car.pricing || EMPTY.pricing;
    const c = { ...d.car, pricing: Object.fromEntries(Object.entries({ ...EMPTY.pricing, ...p }).map(([k, v]) => [k, v ?? ''])) };
    setCar(c); return c;
  }, [id]);
  const [featText, setFeatText] = useState(null);
  const act = useAction();
  const img = useAction();
  if (loading || !car) return error ? <ErrorAlert error={error} /> : <Spinner />;
  const fe = act.error?.fields || {};
  const set = (k) => (e) => setCar({ ...car, [k]: e.target.value });
  const setP = (k) => (e) => setCar({ ...car, pricing: { ...car.pricing, [k]: e.target.value } });
  const feats = featText ?? car.features.join('\n');

  const save = async (e) => {
    e.preventDefault();
    const body = { ...car, features: feats.split('\n').map((s) => s.trim()).filter(Boolean) };
    delete body.images; delete body.booking_count; delete body.id; delete body.created_at; delete body.updated_at;
    const pricing = { ...body.pricing }; delete pricing.car_id; delete pricing.updated_at; delete pricing.updated_by;
    body.pricing = pricing;
    const r = await act.run(() => isNew ? api('/admin/cars', { method: 'POST', body }) : api('/admin/cars/' + id, { method: 'PUT', body }));
    if (r) { setFeatText(null); if (isNew) nav('/admin/cars/' + r.car.id, { replace: true }); else setCar((c) => ({ ...c, ...r.car, pricing: c.pricing })); }
  };
  const uploadImgs = async (files) => {
    if (!files.length) return;
    const fd = new FormData();
    [...files].forEach((f) => fd.append('images', f));
    const r = await img.run(() => api(`/admin/cars/${id}/images`, { method: 'POST', form: fd }));
    if (r) setCar((c) => ({ ...c, images: r.car.images }));
  };
  const delImg = async (imageId) => {
    if (!confirm('Remove this photo from the website?')) return;
    const r = await img.run(() => api(`/admin/cars/${id}/images/${imageId}`, { method: 'DELETE' }));
    if (r) setCar((c) => ({ ...c, images: r.car.images }));
  };
  const move = async (i, dir) => {
    const ids = car.images.map((x) => x.id);
    const j = i + dir; if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const r = await img.run(() => api(`/admin/cars/${id}/images/order`, { method: 'PUT', body: { image_ids: ids } }));
    if (r) setCar((c) => ({ ...c, images: r.car.images }));
  };
  const remove = async () => {
    if (!confirm('Delete this car? Cars with booking history are archived instead, so history is kept.')) return;
    const r = await act.run(() => api('/admin/cars/' + id, { method: 'DELETE' }));
    if (r) { alert(r.message); nav('/admin/cars'); }
  };

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>{isNew ? 'Add car' : car.name}</h1>
      <form className="stack" onSubmit={save}>
        <div className="card grid grid-3">
          <Field label="Display name *" error={fe.name}>{(p) => <input {...p} required value={car.name} onChange={set('name')} placeholder="e.g. Toyota Innova Crysta" />}</Field>
          <Field label="Make">{(p) => <input {...p} value={car.make || ''} onChange={set('make')} />}</Field>
          <Field label="Model">{(p) => <input {...p} value={car.model || ''} onChange={set('model')} />}</Field>
          <Field label="Type" hint="Hatchback, Sedan, SUV, MUV…">{(p) => <input {...p} list="types" value={car.vehicle_type || ''} onChange={set('vehicle_type')} />}</Field>
          <datalist id="types"><option>Hatchback</option><option>Sedan</option><option>SUV</option><option>MUV</option><option>Tempo Traveller</option></datalist>
          <Field label="Registration no (admin only)" error={fe.registration_no}>{(p) => <input {...p} value={car.registration_no || ''} onChange={set('registration_no')} />}</Field>
          <Field label="Seats *" error={fe.seats}>{(p) => <input {...p} type="number" min="1" max="60" required value={car.seats} onChange={set('seats')} />}</Field>
          <Field label="Transmission">{(p) => <select {...p} value={car.transmission || ''} onChange={set('transmission')}><option value="">—</option><option>Manual</option><option>Automatic</option></select>}</Field>
          <Field label="Fuel">{(p) => <select {...p} value={car.fuel_type || ''} onChange={set('fuel_type')}><option value="">—</option><option>Petrol</option><option>Diesel</option><option>CNG</option><option>Electric</option><option>Hybrid</option></select>}</Field>
          <Field label="Luggage capacity">{(p) => <input {...p} value={car.luggage_capacity || ''} onChange={set('luggage_capacity')} placeholder="e.g. 3 large bags" />}</Field>
          <Field label="Listing status">{(p) => <select {...p} value={car.status} onChange={set('status')}><option value="active">Active (bookable)</option><option value="disabled">Disabled (hidden)</option><option value="archived">Archived</option></select>}</Field>
          <Field label="Availability">{(p) => <select {...p} value={car.availability} onChange={set('availability')}><option value="available">Available</option><option value="maintenance">In maintenance</option><option value="unavailable">Unavailable</option></select>}</Field>
          <Field label="Display order">{(p) => <input {...p} type="number" value={car.sort_order} onChange={set('sort_order')} />}</Field>
        </div>
        <div className="card grid grid-2">
          <Field label="Description">{(p) => <textarea {...p} value={car.description || ''} onChange={set('description')} />}</Field>
          <Field label="Included features" hint="One per line">{(p) => <textarea {...p} value={feats} onChange={(e) => setFeatText(e.target.value)} />}</Field>
        </div>
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Prices (₹)</h2>
          <p className="small muted" style={{ margin: 0 }}>Leave a rate empty if you don't offer that plan. Changing prices never changes existing bookings — each booking keeps its own price snapshot.</p>
          <div className="grid grid-4">
            <PriceInput car={car} setP={setP} fe={fe} k="hourly_rate" label="Per hour" />
            <PriceInput car={car} setP={setP} fe={fe} k="half_day_rate" label="12-hour package" />
            <PriceInput car={car} setP={setP} fe={fe} k="daily_rate" label="Full day (24 h)" />
            <PriceInput car={car} setP={setP} fe={fe} k="multi_day_rate" label="Multi-day (per day)" />
            <Field label="Multi-day from (days)">{(p) => <input {...p} type="number" min="2" value={car.pricing.multi_day_min_days} onChange={setP('multi_day_min_days')} />}</Field>
            <PriceInput car={car} setP={setP} fe={fe} k="deposit_amount" label="Refundable deposit *" />
            <PriceInput car={car} setP={setP} fe={fe} k="advance_amount" label="Car-specific advance" hint="Used only when Settings → advance mode is 'per car'" />
          </div>
        </div>
        <ErrorAlert error={act.error} />
        <div className="row">
          <button className="btn btn-primary" disabled={act.busy}>{act.busy ? 'Saving…' : isNew ? 'Create car' : 'Save changes'}</button>
          {!isNew && <button type="button" className="btn btn-danger" onClick={remove}>Delete / archive</button>}
        </div>
      </form>

      {!isNew && (
        <div className="card stack">
          <div className="row between">
            <h2 style={{ margin: 0 }}>Photos</h2>
            <label className="btn btn-navy" style={{ cursor: 'pointer' }}>{img.busy ? 'Working…' : '+ Upload photos'}
              <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={img.busy}
                onChange={(e) => { uploadImgs(e.target.files); e.target.value = ''; }} />
            </label>
          </div>
          <p className="small muted" style={{ margin: 0 }}>First photo is the cover. JPG/PNG/WebP up to 5 MB each, up to 10 at once.</p>
          <ErrorAlert error={img.error} />
          {car.images.length === 0 ? <Empty>No photos yet.</Empty> : (
            <div className="img-grid">{car.images.map((im, i) => (
              <figure key={im.id}>
                <img src={im.url} alt={`Photo ${i + 1}`} />
                <figcaption>
                  <span>
                    <button className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move left">←</button>
                    <button className="btn btn-ghost btn-sm" disabled={i === car.images.length - 1} onClick={() => move(i, 1)} aria-label="Move right">→</button>
                  </span>
                  <button className="btn btn-danger btn-sm" onClick={() => delImg(im.id)}>Remove</button>
                </figcaption>
              </figure>))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
