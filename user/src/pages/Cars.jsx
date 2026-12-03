import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '@shared/lib/api.js';
import { useAuth } from '@shared/lib/auth.jsx';
import { inr, dateTime, localToIso, isoToLocal, plusHours, PLAN_LABELS } from '@shared/lib/format.js';
import { useLoad, Spinner, ErrorAlert, Empty, Field, useAction, Modal } from '@shared/components/ui.jsx';
import { TermsText } from './Terms.jsx';
import { CarCard, Specs, RateTable, QuoteBreakdown, PhotoSlider } from '@shared/components/CarBits.jsx';
import { offerForCar } from '@shared/lib/promo.js';
import { PromoCarousel, usePromotions } from '../components/PromoCarousel.jsx';

export function Cars() {
  const [sp, setSp] = useSearchParams();
  const [f, setF] = useState({
    q: sp.get('q') || '', type: sp.get('type') || '', seats: sp.get('seats') || '', max_daily: sp.get('max_daily') || '',
    from: sp.get('from') || '', to: sp.get('to') || '',
    coupon: sp.get('coupon') || '',     // from an offer's "Book now" — passed on to the car page
  });
  const promos = usePromotions() || [];
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
    return p.toString();
  }, [f]);
  const apiQs = useMemo(() => {
    const p = new URLSearchParams(qs);
    if (f.from && f.to) { p.set('from', localToIso(f.from)); p.set('to', localToIso(f.to)); } else { p.delete('from'); p.delete('to'); }
    p.delete('coupon');
    return p.toString();
  }, [qs, f.from, f.to]);
  useEffect(() => { const t = setTimeout(() => setSp(qs, { replace: true }), 300); return () => clearTimeout(t); }, [qs, setSp]);
  const [data, { loading, error }] = useLoad(() => api('/cars?' + apiQs), [apiQs]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const carQuery = (() => {
    const p = new URLSearchParams();
    if (f.from && f.to) { p.set('from', f.from); p.set('to', f.to); }
    if (f.coupon) p.set('coupon', f.coupon);
    return p.toString() ? `?${p}` : '';
  })();
  const datesBad = f.from && f.to && f.to <= f.from;

  return (
    <>
    <section className="page-hero"><div className="container"><h1>Our fleet</h1><p>Well-maintained cars with clear prices. Add your pickup and return times to see what's free.</p></div></section>
    <div className="container page">
      {f.coupon && <div className="alert alert-ok small" style={{ marginBottom: 12 }}>Coupon <strong>{f.coupon}</strong> will be applied when you choose a car (if the offer conditions match).</div>}
      <PromoCarousel compact />
      <form className="card filters" onSubmit={(e) => e.preventDefault()} aria-label="Filter cars">
        <Field label="Search">{(p) => <input {...p} placeholder="e.g. Innova" value={f.q} onChange={set('q')} />}</Field>
        <Field label="Type">{(p) => (
          <select {...p} value={f.type} onChange={set('type')}>
            <option value="">All types</option>
            {(data?.filters.types || []).map((t) => <option key={t}>{t}</option>)}
          </select>)}</Field>
        <Field label="Seats (min)">{(p) => (
          <select {...p} value={f.seats} onChange={set('seats')}>
            <option value="">Any</option><option value="5">5+</option><option value="7">7+</option>
          </select>)}</Field>
        <Field label="Max ₹ / day">{(p) => <input {...p} type="number" min="0" step="100" value={f.max_daily} onChange={set('max_daily')} />}</Field>
        <Field label="Pickup">{(p) => <input {...p} type="datetime-local" value={f.from} onChange={set('from')} />}</Field>
        <Field label="Return" error={datesBad ? 'Return must be after pickup' : null}>{(p) => <input {...p} type="datetime-local" value={f.to} min={f.from} onChange={set('to')} />}</Field>
      </form>
      <p className="small muted" style={{ marginTop: 8 }}>Add pickup and return times to see which cars are free. All times are Indian Standard Time.</p>
      <ErrorAlert error={error} />
      {loading && !data ? <Spinner /> : data?.cars.length === 0 ? (
        <Empty>No cars match these filters. <button className="btn btn-ghost btn-sm" onClick={() => setF({ q: '', type: '', seats: '', max_daily: '', from: '', to: '', coupon: f.coupon })}>Clear filters</button></Empty>
      ) : (
        <div className="grid grid-3" style={{ marginTop: 8 }}>{data?.cars.map((c) => <CarCard key={c.id} car={c} query={carQuery} offer={offerForCar(promos, c.id)} />)}</div>
      )}
    </div>
    </>
  );
}

const PENDING_KEY = 'ayr_pending_booking';

export function CarDetail() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [data, { loading, error }] = useLoad(() => api('/cars/' + id), [id]);
  const [img, setImg] = useState(0);

  const saved = (() => { try { const p = JSON.parse(sessionStorage.getItem(PENDING_KEY)); return p?.car_id === Number(id) ? p : null; } catch { return null; } })();
  const [form, setForm] = useState(() => ({
    pickup: saved?.pickup || sp.get('from') || isoToLocal(plusHours(24)),
    ret: saved?.ret || sp.get('to') || isoToLocal(plusHours(48)),
    plan: saved?.plan || 'daily',
    note: '',
    coupon: (saved?.coupon || sp.get('coupon') || '').toUpperCase(),
  }));
  const [couponText, setCouponText] = useState(form.coupon);
  const [quote, setQuote] = useState(null);
  const [qErr, setQErr] = useState(null);
  const [available, setAvailable] = useState(true);
  const act = useAction();
  const [terms, setTerms] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const loadTerms = () => api('/terms').then((d) => setTerms(d.terms)).catch(() => {});
  useEffect(() => { loadTerms(); }, []);

  const car = data?.car;
  const plans = car ? Object.keys(PLAN_LABELS).filter((p) => car[{ hourly: 'hourly_rate', half_day: 'half_day_rate', daily: 'daily_rate', multi_day: 'multi_day_rate' }[p]] != null) : [];
  useEffect(() => { if (car && plans.length && !plans.includes(form.plan)) setForm((f) => ({ ...f, plan: plans[0] })); }, [car]); // eslint-disable-line

  useEffect(() => {
    if (!car || !form.pickup || !form.ret) return;
    const t = setTimeout(() => {
      api('/quote', { method: 'POST', body: { car_id: car.id, pickup_at: localToIso(form.pickup), return_at: localToIso(form.ret), rate_plan: form.plan, coupon_code: form.coupon || undefined } })
        .then((d) => { setQuote(d.quote); setAvailable(d.available); setQErr(null); })
        .catch((e) => { setQuote(null); setQErr(e.message); });
    }, 250);
    return () => clearTimeout(t);
  }, [car, form.pickup, form.ret, form.plan, form.coupon]);

  const book = async () => {
    const pending = { car_id: car.id, pickup: form.pickup, ret: form.ret, plan: form.plan, coupon: form.coupon };
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    if (!user) { nav(`/login?next=${encodeURIComponent(`/cars/${car.id}`)}&reason=book`); return; }
    if (user.role !== 'customer') { act.setError(new Error('Admins cannot place bookings. Use a customer account.')); return; }
    if (user.verification_status !== 'approved') { nav(`/account/documents?next=${encodeURIComponent(`/cars/${car.id}`)}`); return; }
    if (!accepted || !terms) { act.setError(new Error('Please read and accept the Terms & Conditions.')); return; }
    const r = await act.run(() => api('/bookings', { method: 'POST', body: {
      car_id: car.id, pickup_at: localToIso(form.pickup), return_at: localToIso(form.ret), rate_plan: form.plan, note: form.note || undefined,
      terms_version_id: terms.id, accept_terms: true,
      coupon_code: quote?.coupon?.applied ? form.coupon : undefined } }).catch((e) => {
      if (/Terms/.test(e.message)) { setAccepted(false); loadTerms(); }   // terms were updated meanwhile
      throw e;
    }));
    if (r) { sessionStorage.removeItem(PENDING_KEY); nav(`/account/bookings/${r.booking.id}?new=1`); }
  };

  if (loading) return <Spinner />;
  if (error) return <div className="container page"><ErrorAlert error={error} /><Link to="/cars">← Back to cars</Link></div>;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const notVerified = user?.role === 'customer' && user.verification_status !== 'approved';
  const canBook = user?.role === 'customer' && !notVerified;

  return (
    <div className="container page">
      <div className="detail-grid">
        <div className="stack">
          {car.images.length ? (
            <div>
              <PhotoSlider className="gallery-main" images={car.images} alt={car.name} index={img} onChange={setImg} />
              {car.images.length > 1 && (
                <div className="thumbs">{car.images.map((u, i) => (
                  <button key={u} className={i === img ? 'on' : ''} onClick={() => setImg(i)} aria-label={`Show photo ${i + 1}`}><img src={u} alt="" /></button>
                ))}</div>
              )}
            </div>
          ) : <div className="noimg" style={{ borderRadius: 12 }}>Photos coming soon</div>}
          <div className="card stack">
            <h1 style={{ margin: 0 }}>{car.name}</h1>
            <Specs car={car} />
            {car.description && <p style={{ margin: 0 }}>{car.description}</p>}
            {car.luggage_capacity && <p className="small" style={{ margin: 0 }}><strong>Luggage:</strong> {car.luggage_capacity}</p>}
            {car.features?.length > 0 && (
              <div><strong className="small">Included features</strong><ul className="feature-chips">{car.features.map((x) => <li key={x}>{x}</li>)}</ul></div>
            )}
          </div>
          <div className="card"><h3>Rates</h3><RateTable car={car} /></div>
          {data.busy.length > 0 && (
            <div className="card">
              <h3>Already booked</h3>
              <ul className="small" style={{ margin: 0 }}>{data.busy.map((b) => <li key={b.pickup_at}>{dateTime(b.pickup_at)} → {dateTime(b.return_at)}</li>)}</ul>
            </div>
          )}
        </div>

        <aside className="card stack sticky" aria-label="Book this car">
          <h2 style={{ margin: 0 }}>Book this car</h2>
          {car.availability !== 'available' && <div className="alert alert-warn">This car is temporarily unavailable.</div>}
          <Field label="Pickup date & time">{(p) => <input {...p} type="datetime-local" value={form.pickup} onChange={set('pickup')} />}</Field>
          <Field label="Return date & time">{(p) => <input {...p} type="datetime-local" value={form.ret} min={form.pickup} onChange={set('ret')} />}</Field>
          <Field label="Rate plan">{(p) => (
            <select {...p} value={form.plan} onChange={set('plan')}>
              {plans.map((k) => <option key={k} value={k}>{PLAN_LABELS[k]}</option>)}
            </select>)}</Field>
          <CouponBox quote={quote} code={form.coupon} text={couponText} setText={setCouponText}
            apply={(c) => setForm((x) => ({ ...x, coupon: c }))} />
          {qErr && <div className="alert alert-warn small">{qErr}</div>}
          {quote && !available && <div className="alert alert-bad small">This car is already booked for part of that time. Please choose other dates.</div>}
          {quote && <QuoteBreakdown quote={quote} />}
          {quote && <p className="small muted" style={{ margin: 0 }}>
            The deposit is refundable and collected at pickup. Late return: {inr(quote.policy.late_fee_per_hour)}/hour after {quote.policy.grace_minutes} min grace.</p>}
          {user?.role === 'customer' && user.verification_status === 'approved' && (
            <Field label="Note for us (optional)">{(p) => <input {...p} maxLength={500} value={form.note} onChange={set('note')} placeholder="e.g. trip to Vemulawada" />}</Field>
          )}
          {canBook && terms && (
            <label className="check small" style={{ background: 'var(--saffron-l)', padding: 10, borderRadius: 10 }}>
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>I have read and accept the <a href="/terms" onClick={(e) => { e.preventDefault(); setShowTerms(true); }}>Terms &amp; Conditions</a> (version {terms.version}) — damage, fuel, fines, km limits and who may drive.</span>
            </label>
          )}
          <ErrorAlert error={act.error} />
          {!user && <div className="alert alert-info small">You'll be asked to sign in. Identity verification (Aadhaar, driving licence, PAN) is needed once before your first booking. Your dates are saved.</div>}
          {notVerified && <div className="alert alert-warn small">Your documents must be approved before booking. We'll keep these dates for you.</div>}
          <button className="btn btn-primary btn-block" onClick={book}
            disabled={act.busy || !quote || !available || car.availability !== 'available' || (canBook && !accepted)}>
            {act.busy ? 'Requesting…' : !user ? 'Book this car — sign in' : notVerified ? 'Upload documents to continue' : `Request booking · pay ${inr(quote?.advance_amount)}`}
          </button>
        </aside>
      </div>
      {showTerms && terms && (
        <Modal title={`${terms.title} · v${terms.version}`} onClose={() => setShowTerms(false)} wide>
          <div className="terms-box"><TermsText terms={terms} /></div>
          <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost" onClick={() => setShowTerms(false)}>Close</button>
            <button className="btn btn-primary" onClick={() => { setAccepted(true); setShowTerms(false); }}>I accept</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** "Have a coupon code?" + what happened: automatic offer applied, coupon applied, or why it didn't apply. */
function CouponBox({ quote, code, text, setText, apply }) {
  const [open, setOpen] = useState(!!code);
  const c = quote?.coupon;
  const save = Number(quote?.discount_amount || 0);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {quote?.promotion && save > 0 && (
        <div className="alert alert-ok small offer-applied">
          <span>🎉 <strong>{quote.promotion.title}</strong> applied — you save <strong>{inr(save)}</strong></span>
          {c?.applied && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { apply(''); setText(''); }}>Remove</button>}
        </div>
      )}
      {c && !c.applied && <div className="alert alert-warn small">Coupon {c.code}: {c.message}</div>}
      {!open ? (
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}>Have a coupon code?</button>
      ) : !c?.applied && (
        <form className="coupon-box" onSubmit={(e) => { e.preventDefault(); apply(text.trim().toUpperCase()); }}>
          <input aria-label="Coupon code" placeholder="Coupon code" maxLength={30} value={text}
            onChange={(e) => setText(e.target.value.toUpperCase().replace(/s+/g, ''))} />
          <button className="btn btn-navy btn-sm" disabled={!text.trim()}>Apply</button>
        </form>
      )}
    </div>
  );
}
