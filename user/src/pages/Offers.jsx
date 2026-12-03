import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { offerBookLink, offerRules } from '@shared/lib/promo.js';
import { PromoSlide } from '@shared/components/PromoSlide.jsx';
import { Spinner, Empty } from '@shared/components/ui.jsx';
import { usePromotions } from '../components/PromoCarousel.jsx';

export function OffersPage() {
  const promos = usePromotions();
  const loc = useLocation();
  // scroll to the offer opened from the banner ("Details")
  useEffect(() => {
    if (!promos?.length || !loc.hash) return;
    document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [promos?.length, loc.hash]);

  return (
    <>
    <section className="page-hero"><div className="container"><h1>Offers &amp; deals</h1><p>Current deals on self-drive cars. The discount shows in the price breakdown before you book.</p></div></section>
    <div className="container page stack">
      {!promos ? <Spinner /> : !promos.length ? <Empty>No offers right now — check back soon. <Link to="/cars">Browse cars</Link></Empty> : (
        <div className="offer-list">
          {promos.map((p) => (
            <article key={p.id} id={`offer-${p.id}`} className="card offer-detail" style={{ scrollMarginTop: 80 }}>
              <PromoSlide promo={p} large actions={<Link className="btn btn-primary btn-sm" to={offerBookLink(p)}>Book now</Link>} />
              <div className="offer-info">
                {p.description && <p style={{ margin: 0 }}>{p.description}</p>}
                <div>
                  <strong className="small">Offer conditions</strong>
                  <ul className="small">{offerRules(p).map((r) => <li key={r}>{r}</li>)}</ul>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
    </>
  );
}
