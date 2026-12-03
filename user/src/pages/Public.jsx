import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@shared/lib/api.js';
import { useLoad, Spinner } from '@shared/components/ui.jsx';
import { CarCard, startingPrice } from '@shared/components/CarBits.jsx';
import { inr, isoToLocal, plusHours } from '@shared/lib/format.js';
import { Icon } from '../components/Icons.jsx';
import { usePublicSettings } from '../components/Layout.jsx';
import { PromoCarousel, usePromotions } from '../components/PromoCarousel.jsx';
import { offerForCar } from '@shared/lib/promo.js';

const SectionHead = ({ eyebrow, title, sub, action }) => (
  <div className="sec-head">
    <div>
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
    {action}
  </div>
);

function HeroSearch({ types }) {
  const nav = useNavigate();
  const [f, setF] = useState({ from: isoToLocal(plusHours(24)).slice(0, 16), to: isoToLocal(plusHours(48)).slice(0, 16), type: '' });
  const bad = f.from && f.to && f.to <= f.from;
  const submit = (e) => {
    e.preventDefault();
    if (bad) return;
    const p = new URLSearchParams();
    if (f.from && f.to) { p.set('from', f.from); p.set('to', f.to); }
    if (f.type) p.set('type', f.type);
    nav(`/cars?${p}`);
  };
  return (
    <form className="hero-search" onSubmit={submit} aria-label="Find a car">
      <label><span><Icon name="calendar" size={15} /> Pickup</span>
        <input type="datetime-local" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} required /></label>
      <label><span><Icon name="calendar" size={15} /> Return</span>
        <input type="datetime-local" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} aria-invalid={bad || undefined} required /></label>
      <label><span><Icon name="car" size={15} /> Car type</span>
        <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          <option value="">All types</option>
          {types.map((t) => <option key={t}>{t}</option>)}
        </select></label>
      <button className="btn btn-primary" disabled={bad}><Icon name="search" size={18} /> Find cars</button>
      {bad && <p className="hero-search-err">Return time must be after pickup.</p>}
    </form>
  );
}

const FEATURES = [
  ['tag', 'Transparent pricing', 'orange', 'Every rupee is shown before you book — rent, advance and refundable deposit. No hidden charges.'],
  ['shield', 'Verified & secure', 'blue', 'Customer IDs are checked once and stored privately. Only authorised staff can see them.'],
  ['sparkle', 'Clean, maintained cars', 'teal', 'Each car is inspected with photos at pickup and return, so the condition is always on record.'],
  ['wallet', 'Easy UPI payments', 'violet', 'Reserve with a small advance via UPI or PhonePe. Pay the balance at pickup.'],
  ['clock', 'Flexible plans', 'rose', 'Hourly, 12-hour, daily and multi-day rates — pick what suits your trip.'],
  ['headset', 'Real support', 'green', 'Talk to us on WhatsApp, call or email whenever you need help.'],
];
const STEP_TONES = ['blue', 'violet', 'teal', 'orange', 'green', 'rose'];

export function Home() {
  const [data] = useLoad(() => api('/cars'), []);
  const cars = data?.cars || [];
  const hero = cars.find((c) => c.images?.length)?.images[0];
  const promos = usePromotions() || [];
  const s = usePublicSettings();

  const categories = useMemo(() => {
    const m = new Map();
    for (const c of cars) {
      const t = c.vehicle_type || 'Other';
      const e = m.get(t) || { type: t, count: 0, from: null, img: null, seats: 0 };
      e.count++;
      const p = startingPrice(c);
      if (p?.unit === 'per day' && (e.from === null || Number(p.amount) < e.from)) e.from = Number(p.amount);
      if (!e.img && c.images?.length) e.img = c.images[0];
      e.seats = Math.max(e.seats, c.seats || 0);
      m.set(t, e);
    }
    return [...m.values()].sort((a, b) => b.count - a.count);
  }, [cars]);
  const lowest = categories.reduce((min, c) => (c.from !== null && (min === null || c.from < min) ? c.from : min), null);

  return (
    <>
      <section className="home-hero" style={hero ? { '--hero-img': `url("${hero}")` } : undefined}>
        <div className="container home-hero-inner">
          <span className="eyebrow light">Self-drive car rentals</span>
          <h1>Drive your journey,<br />your way.</h1>
          <p className="lead">Hatchbacks, sedans, SUVs and 7-seaters with clear, upfront prices. Verify once, reserve with a small UPI advance and pick up your keys.</p>
          <HeroSearch types={data?.filters?.types || []} />
          <ul className="hero-points">
            <li><Icon name="check" size={16} /> No hidden fees</li>
            <li><Icon name="check" size={16} /> Refundable deposit</li>
            <li><Icon name="check" size={16} /> Free cancellation up to {s.free_cancel_hours || 24} h</li>
          </ul>
        </div>
      </section>

      <section className="stats-band">
        <div className="container stats-grid">
          <div><strong>{cars.length || '—'}</strong><span>Cars in our fleet</span></div>
          <div><strong>{categories.length || '—'}</strong><span>Vehicle categories</span></div>
          <div><strong>{lowest ? inr(lowest) : '—'}</strong><span>Daily rates from</span></div>
          <div><strong>4</strong><span>Flexible rate plans</span></div>
        </div>
      </section>

      {categories.length > 0 && (
        <section className="container section">
          <SectionHead eyebrow="Our fleet" title="Choose the right car for your trip"
            sub="From compact city cars to spacious 7-seaters for family yatras." action={<Link className="link-arrow" to="/cars">View full fleet <Icon name="arrow" size={16} /></Link>} />
          <div className="cat-grid">
            {categories.map((c) => (
              <Link key={c.type} to={`/cars?type=${encodeURIComponent(c.type)}`} className="cat-card">
                <div className="cat-img">{c.img ? <img src={c.img} alt="" loading="lazy" /> : <Icon name="car" size={40} />}</div>
                <div className="cat-body">
                  <h3>{c.type}</h3>
                  <span>{c.count} car{c.count > 1 ? 's' : ''}{c.seats ? ` · up to ${c.seats} seats` : ''}</span>
                  {c.from !== null && <span className="cat-price">from <b>{inr(c.from)}</b>/day</span>}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {promos.length > 0 && (
        <section className="container section section-tight">
          <SectionHead eyebrow="Offers" title="Current deals" action={<Link className="link-arrow" to="/offers">All offers <Icon name="arrow" size={16} /></Link>} />
          <PromoCarousel />
        </section>
      )}

      <section className="section section-alt">
        <div className="container">
          <SectionHead eyebrow="Popular cars" title="Ready when you are" action={<Link className="link-arrow" to="/cars">See all cars <Icon name="arrow" size={16} /></Link>} />
          {!data ? <Spinner /> : (
            <div className="grid grid-3">{cars.slice(0, 6).map((c) => <CarCard key={c.id} car={c} offer={offerForCar(promos, c.id)} />)}</div>
          )}
        </div>
      </section>

      <section className="container section">
        <SectionHead eyebrow="Why choose us" title="A rental experience you can trust" sub="Built around clarity, safety and convenience — from booking to return." />
        <div className="feature-grid">
          {FEATURES.map(([ic, t, tone, d]) => (
            <div className={`feature tone-${tone}`} key={t}>
              <span className="feature-ic"><Icon name={ic} size={24} /></span>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </div>
      </section>

      <HowSteps alt />

      <section className="container section">
        <div className="cta-band">
          <div>
            <h2>Ready to hit the road?</h2>
            <p>Pick your car and dates now — you'll see the full price before you commit.</p>
          </div>
          <div className="cta-actions">
            <Link to="/cars" className="btn btn-primary">Browse cars</Link>
            {s.contact_phone && <a href={`tel:${s.contact_phone}`} className="btn btn-outline-light"><Icon name="phone" size={18} /> Call {s.contact_phone}</a>}
          </div>
        </div>
      </section>
    </>
  );
}

const STEPS = [
  ['search', 'Choose a car', 'Browse cars, photos and prices — no sign-in needed.'],
  ['user', 'Create an account', 'Register with your mobile number and a password.'],
  ['doc', 'Verify once', 'Upload Aadhaar, driving licence and PAN. We review them quickly.'],
  ['calendar', 'Request booking', 'Pick dates and a rate plan. You see every rupee before submitting.'],
  ['wallet', 'Pay advance', 'Pay the booking advance by UPI / PhonePe and upload the screenshot.'],
  ['key', 'Drive', 'We verify the payment, confirm the booking and hand over the keys.'],
];

function HowSteps({ alt }) {
  return (
    <section className={`section ${alt ? 'section-alt' : ''}`}>
      <div className="container">
        <SectionHead eyebrow="How it works" title="Booked in six simple steps" />
        <ol className="steps">
          {STEPS.map(([ic, t, d], i) => (
            <li key={t} className={`tone-${STEP_TONES[i]}`}>
              <span className="step-no">{String(i + 1).padStart(2, '0')}</span>
              <span className="step-ic"><Icon name={ic} size={22} /></span>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const PageHero = ({ title, sub }) => (
  <section className="page-hero"><div className="container"><h1>{title}</h1>{sub && <p>{sub}</p>}</div></section>
);

export function HowItWorks() {
  const s = usePublicSettings();
  return (
    <>
      <PageHero title="How it works" sub="Simple, transparent and secure — here's everything you need to know before booking." />
      <HowSteps />
      <section className="container" style={{ paddingBottom: 64 }}>
        <div className="grid grid-2">
          <div className="card">
            <h3>What you pay</h3>
            <ul>
              <li><strong>Booking advance</strong> (online, by UPI/PhonePe) — part of your rental, shown before you book.</li>
              <li><strong>Rental balance</strong> — the rest of the rental, paid at pickup.</li>
              <li><strong>Refundable security deposit</strong> — collected at pickup and returned after a damage-free return. It is never counted as rent.</li>
              {Number(s.late_fee_per_hour) > 0 && <li><strong>Late return</strong> — ₹{s.late_fee_per_hour}/hour after a {s.grace_minutes}-minute grace period.</li>}
            </ul>
          </div>
          <div className="card">
            <h3>Cancellation</h3>
            <p>{s.cancellation_policy}</p>
            <p className="small muted">Unpaid booking requests are automatically released after {s.hold_minutes} minutes so the car is free for others.</p>
          </div>
        </div>
      </section>
    </>
  );
}

export function Contact() {
  const s = usePublicSettings();
  const wa = s.whatsapp_number || s.contact_phone;
  const items = [
    s.contact_phone && ['phone', 'Call us', s.contact_phone, `tel:${s.contact_phone}`],
    wa && ['headset', 'WhatsApp', wa, `https://wa.me/91${String(wa).replace(/\D/g, '').slice(-10)}`],
    s.contact_email && ['mail', 'Email', s.contact_email, `mailto:${s.contact_email}`],
    s.business_hours && ['clock', 'Business hours', s.business_hours],
    s.contact_address && ['pin', 'Address', s.contact_address],
  ].filter(Boolean);
  return (
    <>
      <PageHero title="Contact & support" sub="We're happy to help with bookings, payments or anything about your trip." />
      <div className="container section-tight" style={{ paddingBottom: 64 }}>
        {items.length === 0 ? <p className="muted">Contact details will be published soon.</p> : (
          <div className="contact-grid">
            {items.map(([ic, label, value, href], i) => {
              const inner = <><span className="feature-ic"><Icon name={ic} size={22} /></span><div><span className="contact-label">{label}</span><strong>{value}</strong></div></>;
              const cls = `contact-card tone-${['blue', 'green', 'rose', 'violet', 'teal'][i % 5]}`;
              return href
                ? <a key={label} className={cls} href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{inner}</a>
                : <div key={label} className={cls}>{inner}</div>;
            })}
          </div>
        )}
      </div>
    </>
  );
}

export function Privacy() {
  const s = usePublicSettings();
  return (
    <div className="container page" style={{ maxWidth: 760 }}>
      <h1>Privacy policy</h1>
      <div className="card" style={{ whiteSpace: 'pre-wrap' }}>{s.privacy_policy}</div>
    </div>
  );
}

export function NotFound() {
  return <div className="container page empty"><h1>Page not found</h1><Link to="/" className="btn btn-primary">Go home</Link></div>;
}
