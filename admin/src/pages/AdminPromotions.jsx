import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '@shared/lib/api.js';
import { inr, dateTime, isoToLocal, localToIso } from '@shared/lib/format.js';
import { offerHeadline, offerRules, weekdayText } from '@shared/lib/promo.js';
import { PromoSlide } from '@shared/components/PromoSlide.jsx';
import { useLoad, Spinner, ErrorAlert, Badge, Empty, Field, useAction } from '@shared/components/ui.jsx';

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];

/** Live / Scheduled / Ended / Paused, with the badge tone used elsewhere in the admin panel. */
function offerState(p) {
  const now = Date.now();
  if (!p.is_active) return ['Paused', 'pending'];
  if (p.ends_at && new Date(p.ends_at).getTime() < now) return ['Ended', 'expired'];
  if (new Date(p.starts_at).getTime() > now) return ['Scheduled', 'active'];
  if (p.usage_limit && p.used_count >= p.usage_limit) return ['Fully used', 'expired'];
  return ['Live', 'approved'];
}

export function AdminPromotions() {
  const [d, { loading, error, reload }] = useLoad(() => api('/admin/promotions'), []);
  const act = useAction();
  if (loading) return <Spinner />;
  const toggle = (p) => act.run(() => api(`/admin/promotions/${p.id}/status`, { method: 'PATCH', body: { is_active: !p.is_active } })).then(reload);
  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h1 style={{ margin: 0 }}>Offers &amp; promotions</h1>
          <p className="small muted" style={{ margin: 0 }}>Offers appear in the sliding banner on the website. The discount is applied to the rental price — never to the deposit — and one offer is used per booking (the biggest).</p>
        </div>
        <Link className="btn btn-primary" to="/admin/promotions/new">+ New offer</Link>
      </div>
      <ErrorAlert error={error || act.error} />
      {d.promotions.length === 0 ? <Empty>No offers yet. Create your first offer — e.g. a Sabarimala season discount.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Offer</th><th>Discount</th><th>How it applies</th><th>Period (pickups)</th><th>Status</th><th className="right">Used</th><th className="right">Discount given</th><th>Actions</th></tr></thead>
          <tbody>{d.promotions.map((p) => {
            const [label, tone] = offerState(p);
            return (
              <tr key={p.id} style={{ opacity: label === 'Ended' || !p.is_active ? 0.65 : 1 }}>
                <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                  <div className="promo-thumb"><PromoSlide promo={p} /></div>
                  <div><Link to={`/admin/promotions/${p.id}`}><strong>{p.title}</strong></Link>
                    {!p.show_on_site && <div className="small muted">Hidden from website (private code)</div>}</div>
                </div></td>
                <td className="nowrap">{offerHeadline(p)}{p.discount_type === 'percent' && p.max_discount ? <div className="small muted">max {inr(p.max_discount)}</div> : null}</td>
                <td>{p.coupon_code ? <span className="mono"><strong>{p.coupon_code}</strong></span> : 'Automatic'}
                  <div className="small muted">
                    {[p.min_days > 0 && `${p.min_days}+ days`, p.pickup_weekdays.length > 0 && weekdayText(p.pickup_weekdays),
                      p.car_ids.length > 0 && `${p.car_ids.length} cars`, p.first_booking_only && 'first booking'].filter(Boolean).join(' · ') || 'all cars, any dates'}
                  </div></td>
                <td className="small nowrap">{dateTime(p.starts_at)}<br />→ {p.ends_at ? dateTime(p.ends_at) : 'no end'}</td>
                <td><Badge status={tone}>{label}</Badge></td>
                <td className="right">{p.used_count}{p.usage_limit ? ` / ${p.usage_limit}` : ''}</td>
                <td className="right">{inr(p.discount_given)}</td>
                <td className="nowrap">
                  <Link className="btn btn-ghost btn-sm" to={`/admin/promotions/${p.id}`}>Edit</Link>{' '}
                  <button className={`btn btn-sm ${p.is_active ? 'btn-ghost' : 'btn-ok'}`} disabled={act.busy} onClick={() => toggle(p)}>{p.is_active ? 'Pause' : 'Activate'}</button>
                </td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </div>
  );
}

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
const EMPTY = {
  title: '', subtitle: '', description: '', badge_text: '', discount_type: 'percent', discount_value: 10, max_discount: '',
  coupon_code: '', starts_at: startOfToday(), ends_at: '', min_days: 0, car_ids: [], pickup_weekdays: [],
  first_booking_only: false, usage_limit: '', is_active: true, show_on_site: true, sort_order: 0, image_url: null,
};
const SEVEN_PLUS = (c) => Number(c.seats) >= 7;

export function AdminPromotionEdit() {
  const { id } = useParams();
  const isNew = id === 'new';
  const nav = useNavigate();
  const [p, setP] = useState(null);
  const [cars, setCars] = useState([]);
  const [, { loading, error }] = useLoad(async () => {
    const [c, d] = await Promise.all([api('/admin/cars'), isNew ? null : api('/admin/promotions/' + id)]);
    setCars(c.cars.filter((x) => x.status !== 'archived'));
    const v = isNew ? EMPTY : { ...EMPTY, ...Object.fromEntries(Object.entries(d.promotion).map(([k, x]) => [k, x ?? ''])) };
    setP({ ...v, car_ids: v.car_ids || [], pickup_weekdays: v.pickup_weekdays || [] });
    return v;
  }, [id]);
  const act = useAction();
  const img = useAction();
  if (loading || !p) return error ? <ErrorAlert error={error} /> : <Spinner />;
  const fe = act.error?.fields || {};
  const set = (k) => (e) => setP({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggleIn = (k, v) => setP({ ...p, [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] });
  const carNames = cars.filter((c) => p.car_ids.includes(c.id)).map((c) => c.name);

  const save = async (e) => {
    e.preventDefault();
    const body = {
      title: p.title, subtitle: p.subtitle, description: p.description, badge_text: p.badge_text,
      discount_type: p.discount_type, discount_value: p.discount_value,
      max_discount: p.discount_type === 'percent' ? p.max_discount : '',
      coupon_code: p.coupon_code, starts_at: p.starts_at, ends_at: p.ends_at || null,
      min_days: p.min_days || 0, car_ids: p.car_ids, pickup_weekdays: p.pickup_weekdays,
      first_booking_only: !!p.first_booking_only, usage_limit: p.usage_limit, is_active: !!p.is_active,
      show_on_site: !!p.show_on_site, sort_order: p.sort_order || 0,
    };
    const r = await act.run(() => isNew ? api('/admin/promotions', { method: 'POST', body }) : api('/admin/promotions/' + id, { method: 'PUT', body }));
    if (r) {
      if (isNew) nav('/admin/promotions/' + r.promotion.id + '?created=1', { replace: true });
      else setP((x) => ({ ...x, ...Object.fromEntries(Object.entries(r.promotion).map(([k, v]) => [k, v ?? ''])) }));
    }
  };
  const upload = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('image', file);
    const r = await img.run(() => api(`/admin/promotions/${id}/image`, { method: 'POST', form: fd }));
    if (r) setP((x) => ({ ...x, image_url: r.promotion.image_url }));
  };
  const removeImg = async () => {
    if (!confirm('Remove the banner picture?')) return;
    const r = await img.run(() => api(`/admin/promotions/${id}/image`, { method: 'DELETE' }));
    if (r) setP((x) => ({ ...x, image_url: null }));
  };
  const remove = async () => {
    if (!confirm('Delete this offer? Offers already used in bookings are switched off instead, so history is kept.')) return;
    const r = await act.run(() => api('/admin/promotions/' + id, { method: 'DELETE' }));
    if (r) { alert(r.message); nav('/admin/promotions'); }
  };
  // datetime-local <-> ISO (IST)
  const dateField = (k, label, hint) => (
    <Field label={label} hint={hint} error={fe[k]}>{(f) => (
      <input {...f} type="datetime-local" value={p[k] ? isoToLocal(p[k]) : ''} onChange={(e) => setP({ ...p, [k]: e.target.value ? localToIso(e.target.value) : '' })} />
    )}</Field>
  );
  const preview = { ...p, coupon_code: p.coupon_code?.trim().toUpperCase() || null, cars: cars.filter((c) => p.car_ids.includes(c.id)), max_discount: p.max_discount || null };

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>{isNew ? 'New offer' : p.title}</h1>
      {new URLSearchParams(location.search).get('created') && <div className="alert alert-ok small">Offer saved. Add a banner picture below (optional) — without one, the banner uses the brand colours.</div>}
      <div className="promo-editor">
        <form className="stack" onSubmit={save}>
          <div className="card stack">
            <h2 style={{ margin: 0 }}>Banner</h2>
            <Field label="Title *" error={fe.title}>{(f) => <input {...f} required maxLength={120} value={p.title} onChange={set('title')} placeholder="e.g. Sabarimala Season Special" />}</Field>
            <div className="grid grid-2">
              <Field label="Short line under the title" error={fe.subtitle}>{(f) => <input {...f} maxLength={200} value={p.subtitle} onChange={set('subtitle')} placeholder="e.g. 15% off 3+ day trips on 7-seaters" />}</Field>
              <Field label="Badge text" hint={`Leave empty for "${offerHeadline(p).toUpperCase()}"`} error={fe.badge_text}>{(f) => <input {...f} maxLength={30} value={p.badge_text} onChange={set('badge_text')} placeholder="e.g. 15% OFF" />}</Field>
            </div>
            <Field label="Description (Offers page)" error={fe.description}>{(f) => <textarea {...f} maxLength={3000} value={p.description} onChange={set('description')} placeholder="Explain the offer in simple words." />}</Field>
          </div>

          <div className="card stack">
            <h2 style={{ margin: 0 }}>Discount</h2>
            <div className="grid grid-3">
              <Field label="Type">{(f) => (
                <select {...f} value={p.discount_type} onChange={set('discount_type')}>
                  <option value="percent">% off the rental</option><option value="flat">₹ amount off</option>
                </select>)}</Field>
              <Field label={p.discount_type === 'percent' ? 'Percent (max 90) *' : 'Amount ₹ *'} error={fe.discount_value}>{(f) => (
                <input {...f} type="number" min="1" max={p.discount_type === 'percent' ? 90 : undefined} step="1" required value={p.discount_value} onChange={set('discount_value')} />)}</Field>
              {p.discount_type === 'percent' && (
                <Field label="Maximum discount ₹" hint="Optional cap, e.g. 2000" error={fe.max_discount}>{(f) => <input {...f} type="number" min="0" step="50" value={p.max_discount} onChange={set('max_discount')} />}</Field>
              )}
            </div>
          </div>

          <div className="card stack">
            <h2 style={{ margin: 0 }}>When &amp; which bookings</h2>
            <div className="grid grid-3">
              {dateField('starts_at', 'Pickups from *', 'The offer applies to pickups in this period')}
              {dateField('ends_at', 'Pickups until', 'Empty = no end date')}
              <Field label="Minimum rental days" hint="0 = any length" error={fe.min_days}>{(f) => <input {...f} type="number" min="0" max="365" value={p.min_days} onChange={set('min_days')} />}</Field>
            </div>
            <div>
              <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>Pickup days <span className="muted" style={{ fontWeight: 400 }}>(none selected = any day)</span></div>
              <div className="chips">{DAYS.map(([n, l]) => (
                <button type="button" key={n} className={`chip-toggle${p.pickup_weekdays.includes(n) ? ' on' : ''}`} onClick={() => toggleIn('pickup_weekdays', n)} aria-pressed={p.pickup_weekdays.includes(n)}>{l}</button>
              ))}</div>
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <div className="row between">
                <div className="small" style={{ fontWeight: 600 }}>Cars <span className="muted" style={{ fontWeight: 400 }}>({p.car_ids.length ? `${p.car_ids.length} selected` : 'none selected = all cars'})</span></div>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setP({ ...p, car_ids: [] })}>All cars</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setP({ ...p, car_ids: cars.filter(SEVEN_PLUS).map((c) => c.id) })}>Only 7-seaters</button>
                </div>
              </div>
              <div className="car-pick">{cars.map((c) => (
                <label key={c.id} className="check small"><input type="checkbox" checked={p.car_ids.includes(c.id)} onChange={() => toggleIn('car_ids', c.id)} /> <span>{c.name} <span className="muted">· {c.seats} seats</span></span></label>
              ))}</div>
            </div>
            <div className="grid grid-2">
              <label className="check"><input type="checkbox" checked={!!p.first_booking_only} onChange={set('first_booking_only')} /> <span>First booking only <span className="small muted">(new customers)</span></span></label>
              <Field label="Usage limit" hint="Total bookings that can use it. Empty = unlimited" error={fe.usage_limit}>{(f) => <input {...f} type="number" min="1" value={p.usage_limit} onChange={set('usage_limit')} />}</Field>
            </div>
          </div>

          <div className="card stack">
            <h2 style={{ margin: 0 }}>Coupon &amp; visibility</h2>
            <div className="grid grid-2">
              <Field label="Coupon code" hint="Empty = automatic (applies by itself). With a code, customers type it when booking." error={fe.coupon_code}>{(f) => (
                <input {...f} maxLength={30} value={p.coupon_code} onChange={(e) => setP({ ...p, coupon_code: e.target.value.toUpperCase().replace(/\s+/g, '') })} placeholder="e.g. FIRST300" style={{ textTransform: 'uppercase' }} />)}</Field>
              <Field label="Banner order" hint="Lower numbers show first">{(f) => <input {...f} type="number" value={p.sort_order} onChange={set('sort_order')} />}</Field>
            </div>
            <label className="check"><input type="checkbox" checked={!!p.show_on_site} onChange={set('show_on_site')} /> <span>Show on the website banner and Offers page <span className="small muted">(untick for a private code you share on WhatsApp)</span></span></label>
            <label className="check"><input type="checkbox" checked={!!p.is_active} onChange={set('is_active')} /> <span>Active <span className="small muted">(untick to pause the offer)</span></span></label>
          </div>

          <ErrorAlert error={act.error} />
          <div className="row">
            <button className="btn btn-primary" disabled={act.busy}>{act.busy ? 'Saving…' : isNew ? 'Create offer' : 'Save changes'}</button>
            {!isNew && <button type="button" className="btn btn-danger" onClick={remove}>Delete</button>}
          </div>
        </form>

        <div className="preview stack">
          <div className="card stack">
            <h2 style={{ margin: 0 }}>Preview</h2>
            <PromoSlide promo={preview} actions={<span className="btn btn-primary btn-sm" aria-hidden="true">Book now</span>} />
            <div>
              <strong className="small">Conditions customers will see</strong>
              <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{offerRules(preview, carNames).map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
            {!isNew && <p className="small muted" style={{ margin: 0 }}>Used in {p.used_count} booking(s) · {inr(p.discount_given)} discount given.</p>}
          </div>
          <div className="card stack">
            <div className="row between">
              <h2 style={{ margin: 0 }}>Banner picture</h2>
              {!isNew && (
                <label className="btn btn-navy btn-sm" style={{ cursor: 'pointer' }}>{img.busy ? 'Uploading…' : p.image_url ? 'Change picture' : '+ Upload picture'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={img.busy}
                    onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
                </label>
              )}
            </div>
            {isNew ? <p className="small muted" style={{ margin: 0 }}>Save the offer first, then add a picture.</p> : (
              <>
                <p className="small muted" style={{ margin: 0 }}>Wide picture works best (e.g. 1600 × 600). JPG/PNG/WebP up to 5 MB. The text sits on the left, so keep the car on the right side.</p>
                <ErrorAlert error={img.error} />
                {p.image_url && <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={removeImg}>Remove picture</button>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
