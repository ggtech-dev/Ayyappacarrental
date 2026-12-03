import { useState } from 'react';
import { offerBadge, offerPeriod } from '../lib/promo.js';

export function CouponChip({ code }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };
  return (
    <span className="coupon-chip">
      <span className="small">Code</span> <strong>{code}</strong>
      <button type="button" onClick={copy} aria-label={`Copy coupon code ${code}`}>{copied ? 'Copied ✓' : 'Copy'}</button>
    </span>
  );
}

/** One offer banner. Same design on the website carousel, the Offers page and the admin preview. */
export function PromoSlide({ promo, actions, large = false }) {
  const bg = promo.image_url
    ? { backgroundImage: `linear-gradient(90deg, rgba(15,39,66,.94) 0%, rgba(15,39,66,.78) 45%, rgba(15,39,66,.18) 100%), url("${promo.image_url}")` }
    : undefined;
  return (
    <div className={`promo-slide${promo.image_url ? ' has-img' : ''}${large ? ' large' : ''}`} style={bg}>
      <div className="promo-body">
        <span className="promo-badge">{offerBadge(promo)}</span>
        <h3>{promo.title || 'Offer title'}</h3>
        {promo.subtitle && <p className="promo-sub">{promo.subtitle}</p>}
        <p className="promo-when">{offerPeriod(promo)}{promo.first_booking_only ? ' · first booking' : ''}</p>
        <div className="promo-actions">
          {promo.coupon_code && <CouponChip code={promo.coupon_code} />}
          {actions}
        </div>
      </div>
    </div>
  );
}
