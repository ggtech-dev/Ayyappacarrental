import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@shared/lib/api.js';
import { offerBookLink } from '@shared/lib/promo.js';
import { PromoSlide } from '@shared/components/PromoSlide.jsx';

// Offers are fetched once per page load and shared by the carousel and the car-card badges.
// Returns null while loading, then the list (empty if there are no offers or the request failed).
let cache = null;
let pending = null;
export function usePromotions() {
  const [list, setList] = useState(cache);
  useEffect(() => {
    if (cache) return;
    pending ||= api('/promotions').then((d) => (cache = d.promotions)).catch(() => (pending = null, []));
    pending.then((l) => setList(l || []));
  }, []);
  return list;
}

const AUTO_MS = 5000;
const Chevron = ({ d }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

/** Auto-scrolling offers banner: next offer every 5 s, pauses on hover / touch / keyboard focus. */
export function PromoCarousel({ compact = false }) {
  const promos = usePromotions() || [];
  const track = useRef(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const resume = useRef(null);
  const n = promos.length;
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const scrollTo = (k) => {
    const t = track.current, el = t?.children[k];
    if (el) t.scrollTo({ left: el.offsetLeft - t.offsetLeft, behavior: 'smooth' });
  };
  const go = (k) => scrollTo((k + n) % n);

  useEffect(() => {
    if (n < 2 || paused || reduceMotion) return undefined;
    const t = setInterval(() => { if (!document.hidden) go(i + 1); }, AUTO_MS);
    return () => clearInterval(t);
  }, [n, i, paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(resume.current), []);

  const onScroll = () => {
    const t = track.current;
    if (!t) return;
    const k = Math.round(t.scrollLeft / t.clientWidth);
    if (k !== i && k >= 0 && k < n) setI(k);
  };
  // after a swipe, wait a bit before auto-scrolling again
  const touched = () => { setPaused(true); clearTimeout(resume.current); resume.current = setTimeout(() => setPaused(false), 8000); };

  if (!n) return null;
  return (
    <section className={`promo-carousel${compact ? ' compact' : ''}`} aria-roledescription="carousel" aria-label="Offers"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} onTouchStart={touched}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft') go(i - 1); if (e.key === 'ArrowRight') go(i + 1); }}>
      <div className="promo-track" ref={track} onScroll={onScroll}>
        {promos.map((p, k) => (
          <div className="promo-item" key={p.id} role="group" aria-roledescription="slide" aria-label={`Offer ${k + 1} of ${n}`}>
            <PromoSlide promo={p} actions={<>
              <Link className="btn btn-primary btn-sm" to={offerBookLink(p)} tabIndex={k === i ? 0 : -1}>Book now</Link>
              <Link className="btn btn-ghost btn-sm" to={`/offers#offer-${p.id}`} tabIndex={k === i ? 0 : -1}>Details</Link>
            </>} />
          </div>
        ))}
      </div>
      {n > 1 && (
        <>
          <button type="button" className="slider-arrow prev" onClick={() => go(i - 1)} aria-label="Previous offer"><Chevron d="M15 5l-7 7 7 7" /></button>
          <button type="button" className="slider-arrow next" onClick={() => go(i + 1)} aria-label="Next offer"><Chevron d="M9 5l7 7-7 7" /></button>
          <div className="slider-dots">
            {promos.map((p, k) => (
              <button type="button" key={p.id} className={k === i ? 'on' : ''} onClick={() => go(k)} aria-label={`Show offer ${k + 1}`} aria-current={k === i} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
