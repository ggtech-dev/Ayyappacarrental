import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { parse, notFound } from '../lib/errors.js';
import { storage } from '../lib/storage.js';
import { optionalUser } from '../middleware/auth.js';

const r = Router();

// Only safe, public fields. Registration number and internal data are never returned here.
const CAR_COLUMNS = `
  c.id, c.name, c.make, c.model, c.vehicle_type, c.seats, c.transmission, c.fuel_type, c.luggage_capacity,
  c.description, c.features, c.availability,
  p.hourly_rate, p.half_day_rate, p.daily_rate, p.multi_day_rate, p.multi_day_min_days, p.deposit_amount,
  CASE WHEN (SELECT value #>> '{}' FROM app_settings WHERE key='advance_mode') = 'car' AND p.advance_amount IS NOT NULL
       THEN p.advance_amount ELSE fn_setting_num('default_advance', 500) END AS advance_amount,
  COALESCE((SELECT json_agg(i.file_key ORDER BY i.sort_order, i.id) FROM car_images i WHERE i.car_id = c.id), '[]') AS image_keys`;

const toPublic = (c) => {
  const { image_keys, ...rest } = c;
  return { ...rest, images: image_keys.map((k) => storage.publicUrl(k)) };
};

const dt = z.string().datetime({ offset: true }).optional().or(z.literal(''));

r.get('/cars', async (req, res) => {
  const f = parse(z.object({
    q: z.string().trim().max(60).optional(),
    type: z.string().trim().max(40).optional(),
    seats: z.coerce.number().int().min(1).max(60).optional(),
    max_daily: z.coerce.number().min(0).optional(),
    from: dt, to: dt,
  }), req.query);

  const where = [`c.status = 'active'`];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (f.q) add(`(c.name ILIKE ? )`, `%${f.q}%`);
  if (f.type) add(`c.vehicle_type = ?`, f.type);
  if (f.seats) add(`c.seats >= ?`, f.seats);
  if (f.max_daily != null) add(`p.daily_rate <= ?`, f.max_daily);

  let availabilitySql = 'NULL::boolean';
  if (f.from && f.to) {
    params.push(f.from, f.to);
    availabilitySql = `(c.availability = 'available' AND NOT fn_car_has_conflict(c.id, $${params.length - 1}::timestamptz, $${params.length}::timestamptz))`;
  }
  const { rows } = await query(
    `SELECT ${CAR_COLUMNS}, ${availabilitySql} AS available_for_dates
       FROM cars c LEFT JOIN car_pricing p ON p.car_id = c.id
      WHERE ${where.join(' AND ')}
      ORDER BY c.sort_order, c.id`, params,
  );
  const types = (await query(`SELECT DISTINCT vehicle_type FROM cars WHERE status='active' AND vehicle_type IS NOT NULL ORDER BY 1`)).rows
    .map((x) => x.vehicle_type);
  res.json({ ok: true, cars: rows.map(toPublic), filters: { types } });
});

r.get('/cars/:id', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { rows } = await query(
    `SELECT ${CAR_COLUMNS} FROM cars c LEFT JOIN car_pricing p ON p.car_id = c.id WHERE c.id = $1 AND c.status = 'active'`, [id],
  );
  if (!rows[0]) throw notFound('This car is not available.');
  // booked periods (no customer data) so the date picker can warn early
  const busy = await query(
    `SELECT pickup_at, return_at FROM bookings
      WHERE car_id = $1 AND return_at > now()
        AND (status IN ('payment_under_review','confirmed','ready_for_pickup','active')
             OR (status='payment_pending' AND hold_expires_at > now()))
      ORDER BY pickup_at LIMIT 50`, [id],
  );
  res.json({ ok: true, car: toPublic(rows[0]), busy: busy.rows });
});

// Price preview before login — same DB function used when the booking is saved.
// Quote includes the best matching offer. Signed-in customers get first-booking rules checked against their account.
r.post('/quote', optionalUser, async (req, res) => {
  const b = parse(z.object({
    car_id: z.coerce.number().int().positive(),
    pickup_at: z.string().datetime({ offset: true }),
    return_at: z.string().datetime({ offset: true }),
    rate_plan: z.enum(['hourly', 'half_day', 'daily', 'multi_day']),
    coupon_code: z.string().trim().max(30).optional(),
  }), req.body);
  const { rows } = await query(`SELECT fn_quote_with_offer($1,$2,$3,$4,$5,$6) AS q`,
    [b.car_id, b.pickup_at, b.return_at, b.rate_plan, req.userId || null, b.coupon_code || null]);
  const available = (await query(`SELECT NOT fn_car_has_conflict($1,$2,$3) AS ok`, [b.car_id, b.pickup_at, b.return_at])).rows[0].ok;
  res.json({ ok: true, quote: rows[0].q, available });
});

// Offers shown on the website: active, not ended, not private. Coupon codes of public offers are shown on purpose.
r.get('/promotions', async (req, res) => {
  const { rows } = await query(`
    SELECT p.id, p.title, p.subtitle, p.description, p.badge_text, p.image_key, p.discount_type, p.discount_value,
           p.max_discount, p.coupon_code, p.starts_at, p.ends_at, p.min_days, p.car_ids, p.pickup_weekdays,
           p.first_booking_only,
           COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.sort_order, c.id)
                       FROM cars c WHERE c.id = ANY (p.car_ids) AND c.status = 'active'), '[]') AS cars
      FROM promotions p
     WHERE p.is_active AND p.show_on_site AND (p.ends_at IS NULL OR p.ends_at > now())
     ORDER BY p.sort_order, p.starts_at, p.id`);
  res.json({ ok: true, promotions: rows.map(({ image_key, ...p }) => ({ ...p, image_url: storage.publicUrl(image_key) })) });
});

r.get('/terms', async (req, res) => {
  const { rows } = await query(`SELECT id, version, title, content, published_at FROM terms_versions WHERE is_current`);
  res.json({ ok: true, terms: rows[0] || null });
});

r.get('/settings/public', async (req, res) => {
  const { rows } = await query(`SELECT key, value FROM app_settings WHERE is_public`);
  res.json({ ok: true, settings: Object.fromEntries(rows.map((x) => [x.key, x.value])) });
});

export default r;
