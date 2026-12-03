import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { inr } from '../lib/format.js';

const Chevron = ({ dir }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

/**
 * Swipeable photo strip: native scroll-snap swipe (next photo peeks in on phones),
 * SVG chevron buttons and dots. Pass index/onChange to control it from outside (e.g. thumbnails).
 */
export function PhotoSlider({ images, alt, className = '', index, onChange }) {
  const [own, setOwn] = useState(0);
  const track = useRef(null);
  const n = images.length;
  const i = Math.min(index ?? own, n - 1);
  const set = (k) => { if (onChange) onChange(k); else setOwn(k); };

  const slideAt = (k) => track.current?.children[k];
  const scrollTo = (k) => {
    const el = slideAt(k);
    if (el) track.current.scrollTo({ left: el.offsetLeft - track.current.offsetLeft, behavior: 'smooth' });
  };
  const go = (k) => scrollTo(Math.max(0, Math.min(n - 1, k)));

  // follow outside changes (thumbnail clicks)
  useEffect(() => {
    const t = track.current, el = slideAt(i);
    if (t && el && Math.abs(t.scrollLeft - (el.offsetLeft - t.offsetLeft)) > 4) scrollTo(i);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const t = track.current;
    if (!t) return;
    let best = 0, dist = Infinity;
    [...t.children].forEach((el, k) => {
      const d = Math.abs(el.offsetLeft - t.offsetLeft - t.scrollLeft);
      if (d < dist) { dist = d; best = k; }
    });
    if (best !== i) set(best);
  };

  return (
    <div className={`slider ${className}`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
        if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
      }}>
      <div className={`slider-track${n > 1 ? ' multi' : ''}`} ref={track} onScroll={onScroll}>
        {images.map((u, k) => (
          <img key={u} src={u} alt={`${alt} photo ${k + 1} of ${n}`} loading="lazy" draggable="false" />
        ))}
      </div>
      {n > 1 && (
        <>
          <button type="button" className="slider-arrow prev" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous photo"><Chevron dir="prev" /></button>
          <button type="button" className="slider-arrow next" onClick={() => go(i + 1)} disabled={i === n - 1} aria-label="Next photo"><Chevron dir="next" /></button>
          <div className="slider-dots">
            {images.map((u, k) => (
              <button type="button" key={u} className={k === i ? 'on' : ''} onClick={() => go(k)} aria-label={`Show photo ${k + 1}`} />
            ))}
          </div>
          <span className="slider-count">{i + 1}/{n}</span>
        </>
      )}
    </div>
  );
}

export const startingPrice = (c) => {
  if (c.daily_rate) return { amount: c.daily_rate, unit: 'per day' };
  if (c.half_day_rate) return { amount: c.half_day_rate, unit: 'per 12 hours' };
  if (c.hourly_rate) return { amount: c.hourly_rate, unit: 'per hour' };
  return null;
};

export function Specs({ car }) {
  const items = [car.vehicle_type, car.seats && `${car.seats} seats`, car.transmission, car.fuel_type].filter(Boolean);
  return <div className="spec">{items.map((t) => <span key={t}>{t}</span>)}</div>;
}

export function CarCard({ car, query = '', offer }) {
  const p = startingPrice(car);
  const unavailable = car.availability !== 'available' || car.available_for_dates === false;
  return (
    <article className="card car-card">
      {offer && <span className="offer-ribbon" title={offer.title}>🏷 {offer.badge_text || 'OFFER'}</span>}
      {car.images?.length
        ? <PhotoSlider className="img" images={car.images} alt={car.name} />
        : <div className="noimg">Photo coming soon</div>}
      <div className="body">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <h3 style={{ margin: 0 }}>{car.name}</h3>
          {car.available_for_dates === true && <span className="badge badge-ok">Available</span>}
          {unavailable && <span className="badge badge-bad">{car.available_for_dates === false ? 'Booked on these dates' : 'Not available'}</span>}
        </div>
        <Specs car={car} />
        <div className="row between" style={{ marginTop: 'auto' }}>
          {p ? <div className="price">{inr(p.amount)} <small>{p.unit}</small></div> : <span className="muted small">Price on request</span>}
          <span className="small muted">Deposit {inr(car.deposit_amount)}</span>
        </div>
        <Link className="btn btn-navy btn-block" to={`/cars/${car.id}${query}`}>View &amp; book</Link>
      </div>
    </article>
  );
}

export function RateTable({ car }) {
  const rows = [
    ['Hourly', car.hourly_rate, 'per hour'],
    ['12-hour package', car.half_day_rate, 'per 12 hours'],
    ['Full day', car.daily_rate, 'per 24 hours'],
    ['Multi-day', car.multi_day_rate, `per day, ${car.multi_day_min_days}+ days`],
  ].filter((r) => r[1] !== null && r[1] !== undefined);
  return (
    <table className="lines">
      <tbody>
        {rows.map(([l, v, u]) => (
          <tr key={l}><td>{l} <span className="small muted">({u})</span></td><td className="right"><strong>{inr(v)}</strong></td></tr>
        ))}
        <tr><td>Refundable security deposit</td><td className="right"><strong>{inr(car.deposit_amount)}</strong></td></tr>
        <tr><td>Booking advance (pay online)</td><td className="right"><strong>{inr(car.advance_amount)}</strong></td></tr>
      </tbody>
    </table>
  );
}

export function QuoteBreakdown({ quote }) {
  if (!quote) return null;
  const items = quote.line_items || [];
  return (
    <table className="lines" aria-label="Price breakdown">
      <tbody>
        {items.map((i) => (
          <tr key={i.label} className={i.type === 'discount' ? 'discount' : undefined}>
            <td>{i.label}{i.detail && <div className="small muted">{i.detail}</div>}</td>
            <td className="right nowrap">{i.type === 'discount' ? `−${inr(Math.abs(i.amount))}` : inr(i.amount)}</td>
          </tr>
        ))}
        <tr className="total"><td>Pay now (advance)</td><td className="right">{inr(quote.advance_amount)}</td></tr>
      </tbody>
    </table>
  );
}
