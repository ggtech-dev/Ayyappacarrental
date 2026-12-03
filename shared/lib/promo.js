// Plain-language text for offers, used on the website and in the admin preview.
// The real discount rules are enforced in PostgreSQL (fn_promo_check / fn_quote_with_offer).
import { inr, TZ } from './format.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const day = (v) => new Date(v).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });

export const offerHeadline = (p) =>
  p.discount_type === 'percent' ? `${Number(p.discount_value)}% off` : `${inr(p.discount_value)} off`;

export const offerBadge = (p) => p.badge_text || offerHeadline(p).toUpperCase();

/** "Mon–Thu" for a run of days, otherwise "Mon, Wed, Sat". */
export function weekdayText(days = []) {
  const d = [...new Set(days.map(Number))].sort((a, b) => a - b);
  if (!d.length) return 'any day';
  const run = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  return run && d.length > 2 ? `${DAYS[d[0] - 1]}–${DAYS[d[d.length - 1] - 1]}` : d.map((x) => DAYS[x - 1]).join(', ');
}

export const offerStarted = (p) => new Date(p.starts_at).getTime() <= Date.now();

/** Short validity line, e.g. "Pickups 15 Nov 2026 – 20 Jan 2027". */
export function offerPeriod(p) {
  if (p.ends_at) return offerStarted(p) ? `Valid for pickups until ${day(p.ends_at)}` : `Pickups ${day(p.starts_at)} – ${day(p.ends_at)}`;
  return offerStarted(p) ? 'No end date' : `Starts ${day(p.starts_at)}`;
}

/** Every condition in plain words. `carNames` = names of the selected cars (optional). */
export function offerRules(p, carNames = p.cars?.map((c) => c.name)) {
  const r = [];
  if (p.discount_type === 'percent' && p.max_discount) r.push(`Save up to ${inr(p.max_discount)}`);
  r.push(offerPeriod(p));
  if (Number(p.min_days) > 0) r.push(`Rent for ${p.min_days} days or more`);
  if (p.pickup_weekdays?.length) r.push(`Pickup on ${weekdayText(p.pickup_weekdays)}`);
  const ids = p.car_ids || [];
  if (!ids.length) r.push('All cars');
  else if (carNames?.length && carNames.length <= 4) r.push(`Only: ${carNames.join(', ')}`);
  else r.push(`${ids.length} selected cars`);
  if (p.first_booking_only) r.push('First booking only');
  if (p.usage_limit) r.push(`Limited to ${p.usage_limit} bookings`);
  r.push(p.coupon_code ? `Use code ${p.coupon_code} when booking` : 'Applied automatically — no code needed');
  r.push('Not on the refundable deposit · one offer per booking');
  return r;
}

/** The automatic, already-started offer shown as a badge on a car card (first by display order). */
export const offerForCar = (promos = [], carId) =>
  promos.find((p) => !p.coupon_code && offerStarted(p) && (!p.car_ids?.length || p.car_ids.includes(carId)));

/** Where "Book now" goes: the car itself when an offer is for exactly one car. Coupon is pre-filled. */
export function offerBookLink(p) {
  const qs = p.coupon_code ? `?coupon=${encodeURIComponent(p.coupon_code)}` : '';
  return p.car_ids?.length === 1 ? `/cars/${p.car_ids[0]}${qs}` : `/cars${qs}`;
}
