import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { parse, notFound, badRequest } from '../lib/errors.js';
import { storage, IMAGE_TYPES } from '../lib/storage.js';
import { requireAdmin } from '../middleware/auth.js';
import { upload, uploadMedia } from '../middleware/upload.js';
import { MEDIA_TYPES } from '../lib/storage.js';
import { signedMediaUrl } from '../lib/signed.js';
import { loadInspections } from '../lib/inspections.js';
import fs from 'node:fs/promises';

const r = Router();
r.use('/admin', ...requireAdmin);          // every /api/admin/* route is admin-only, server-side

const idParam = (v) => parse(z.coerce.number().int().positive(), v);
const audit = (c, req, action, entity, id, details) =>
  c.query('SELECT fn_audit($1,$2,$3,$4,$5,$6)', [req.user.id, action, entity, id, details ? JSON.stringify(details) : null, req.ip]);
const money = z.union([z.coerce.number().min(0).max(10000000), z.literal(''), z.null()])
  .transform((v) => (v === '' || v === null ? null : Math.round(v * 100) / 100));
const page = (q) => {
  const p = parse(z.object({ page: z.coerce.number().int().min(1).default(1), page_size: z.coerce.number().int().min(1).max(200).default(25) }), q);
  return { limit: p.page_size, offset: (p.page - 1) * p.page_size, page: p.page, page_size: p.page_size };
};
const csv = (res, filename, rows, columns) => {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    let s = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;                 // block spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + [columns.join(','), ...rows.map((row) => columns.map((c) => esc(row[c])).join(','))].join('\n'));
};

// ======================= DASHBOARD =======================
r.get('/admin/dashboard', async (req, res) => {
  await query('SELECT fn_expire_holds()');
  const [stats, recent, queue] = await Promise.all([
    query('SELECT fn_dashboard_stats() AS s'),
    query(`SELECT id, booking_ref, customer_name, car_name, pickup_at, return_at, status, status_label, payment_status, balance_due
             FROM v_booking_summary ORDER BY created_at DESC LIMIT 8`),
    query(`SELECT b.id, b.booking_ref, b.customer_name, b.car_name, b.status_label, 'cancel_request' AS kind
             FROM v_booking_summary b WHERE b.cancel_requested ORDER BY b.updated_at DESC LIMIT 10`),
  ]);
  res.json({ ok: true, stats: stats.rows[0].s, recent_bookings: recent.rows, cancel_requests: queue.rows });
});

// ======================= CARS =======================
const carSchema = z.object({
  name: z.string().trim().min(2).max(120),
  make: z.string().trim().max(60).optional().nullable(),
  model: z.string().trim().max(60).optional().nullable(),
  vehicle_type: z.string().trim().max(40).optional().nullable(),
  registration_no: z.string().trim().max(30).optional().nullable(),
  seats: z.coerce.number().int().min(1).max(60),
  transmission: z.string().trim().max(20).optional().nullable(),
  fuel_type: z.string().trim().max(20).optional().nullable(),
  luggage_capacity: z.string().trim().max(60).optional().nullable(),
  description: z.string().trim().max(3000).optional().nullable(),
  features: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  status: z.enum(['active', 'disabled', 'archived']).default('active'),
  availability: z.enum(['available', 'maintenance', 'unavailable']).default('available'),
  sort_order: z.coerce.number().int().default(0),
  pricing: z.object({
    hourly_rate: money, half_day_rate: money, daily_rate: money, multi_day_rate: money,
    multi_day_min_days: z.coerce.number().int().min(2).max(60).default(3),
    deposit_amount: money.refine((v) => v !== null, 'Deposit is required'),
    advance_amount: money.optional().default(null),
  }),
});
const nul = (v) => (v === '' || v === undefined ? null : v);

async function loadCar(c, id) {
  const { rows } = await c.query(
    `SELECT c.*, row_to_json(p) AS pricing,
            COALESCE((SELECT json_agg(json_build_object('id', i.id, 'file_key', i.file_key, 'sort_order', i.sort_order)
                       ORDER BY i.sort_order, i.id) FROM car_images i WHERE i.car_id = c.id), '[]') AS images,
            (SELECT count(*) FROM bookings b WHERE b.car_id = c.id)::int AS booking_count
       FROM cars c LEFT JOIN car_pricing p ON p.car_id = c.id WHERE c.id = $1`, [id]);
  if (!rows[0]) throw notFound('Car not found.');
  const car = rows[0];
  car.images = car.images.map((i) => ({ id: i.id, url: storage.publicUrl(i.file_key), sort_order: i.sort_order }));
  return car;
}

r.get('/admin/cars', async (req, res) => {
  const { rows } = await query(`SELECT id FROM cars ORDER BY (status='archived'), sort_order, id`);
  const cars = [];
  for (const { id } of rows) cars.push(await loadCar({ query }, id));
  res.json({ ok: true, cars });
});

r.get('/admin/cars/:id', async (req, res) => res.json({ ok: true, car: await loadCar({ query }, idParam(req.params.id)) }));

async function saveCar(c, req, id, b) {
  const vals = [b.name, nul(b.make), nul(b.model), nul(b.vehicle_type), nul(b.registration_no)?.toUpperCase() ?? null,
    b.seats, nul(b.transmission), nul(b.fuel_type), nul(b.luggage_capacity), nul(b.description), b.features,
    b.status, b.availability, b.sort_order];
  let carId = id;
  if (id) {
    const u = await c.query(
      `UPDATE cars SET name=$1, make=$2, model=$3, vehicle_type=$4, registration_no=$5, seats=$6, transmission=$7,
              fuel_type=$8, luggage_capacity=$9, description=$10, features=$11, status=$12, availability=$13, sort_order=$14
        WHERE id=$15`, [...vals, id]);
    if (!u.rowCount) throw notFound('Car not found.');
  } else {
    carId = (await c.query(
      `INSERT INTO cars (name, make, model, vehicle_type, registration_no, seats, transmission, fuel_type, luggage_capacity,
                         description, features, status, availability, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, vals)).rows[0].id;
  }
  const p = b.pricing;
  await c.query(
    `INSERT INTO car_pricing (car_id, hourly_rate, half_day_rate, daily_rate, multi_day_rate, multi_day_min_days,
                              deposit_amount, advance_amount, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (car_id) DO UPDATE SET hourly_rate=EXCLUDED.hourly_rate, half_day_rate=EXCLUDED.half_day_rate,
       daily_rate=EXCLUDED.daily_rate, multi_day_rate=EXCLUDED.multi_day_rate, multi_day_min_days=EXCLUDED.multi_day_min_days,
       deposit_amount=EXCLUDED.deposit_amount, advance_amount=EXCLUDED.advance_amount, updated_by=EXCLUDED.updated_by`,
    [carId, p.hourly_rate, p.half_day_rate, p.daily_rate, p.multi_day_rate, p.multi_day_min_days, p.deposit_amount,
      p.advance_amount, req.user.id]);
  if (![p.hourly_rate, p.half_day_rate, p.daily_rate, p.multi_day_rate].some((v) => v !== null)) {
    throw badRequest('Set at least one rental rate.', { 'pricing.daily_rate': 'Set at least one rate' });
  }
  await audit(c, req, id ? 'car_updated' : 'car_created', 'car', carId, { name: b.name, pricing: p });
  return carId;
}

r.post('/admin/cars', async (req, res) => {
  const b = parse(carSchema, req.body);
  const id = await tx((c) => saveCar(c, req, null, b));
  res.status(201).json({ ok: true, car: await loadCar({ query }, id) });
});

r.put('/admin/cars/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(carSchema, req.body);
  await tx((c) => saveCar(c, req, id, b));
  res.json({ ok: true, car: await loadCar({ query }, id) });
});

r.patch('/admin/cars/:id/status', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({
    status: z.enum(['active', 'disabled', 'archived']).optional(),
    availability: z.enum(['available', 'maintenance', 'unavailable']).optional(),
  }), req.body);
  await tx(async (c) => {
    const u = await c.query(`UPDATE cars SET status = COALESCE($1,status), availability = COALESCE($2,availability) WHERE id=$3`,
      [b.status ?? null, b.availability ?? null, id]);
    if (!u.rowCount) throw notFound('Car not found.');
    await audit(c, req, 'car_status', 'car', id, b);
  });
  res.json({ ok: true, car: await loadCar({ query }, id) });
});

// Cars with booking history are archived, never deleted, so history stays intact.
r.delete('/admin/cars/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const result = await tx(async (c) => {
    const used = (await c.query('SELECT count(*)::int n FROM bookings WHERE car_id=$1', [id])).rows[0].n;
    if (used > 0) {
      await c.query(`UPDATE cars SET status='archived' WHERE id=$1`, [id]);
      await audit(c, req, 'car_archived', 'car', id);
      return { archived: true, keys: [] };
    }
    const keys = (await c.query('SELECT file_key FROM car_images WHERE car_id=$1', [id])).rows.map((x) => x.file_key);
    await c.query('DELETE FROM tracking_updates WHERE car_id=$1', [id]);
    const d = await c.query('DELETE FROM cars WHERE id=$1', [id]);
    if (!d.rowCount) throw notFound('Car not found.');
    await audit(c, req, 'car_deleted', 'car', id);
    return { archived: false, keys };
  });
  for (const k of result.keys) await storage.remove(k);
  res.json({ ok: true, archived: result.archived,
    message: result.archived ? 'Car has booking history, so it was archived instead of deleted.' : 'Car deleted.' });
});

r.post('/admin/cars/:id/images', upload.array('images', 10), async (req, res) => {
  const id = idParam(req.params.id);
  if (!req.files?.length) throw badRequest('Choose at least one photo.');
  await loadCar({ query }, id);
  const saved = [];
  try {
    for (const f of req.files) saved.push(await storage.save(f, { visibility: 'public', folder: 'cars', allowed: IMAGE_TYPES }));
    await tx(async (c) => {
      const max = (await c.query('SELECT COALESCE(max(sort_order),0) m FROM car_images WHERE car_id=$1', [id])).rows[0].m;
      let i = 1;
      for (const s of saved) await c.query('INSERT INTO car_images (car_id, file_key, sort_order) VALUES ($1,$2,$3)', [id, s.key, max + i++]);
      await audit(c, req, 'car_images_added', 'car', id, { count: saved.length });
    });
  } catch (e) {
    for (const s of saved) await storage.remove(s.key);
    throw e;
  }
  res.status(201).json({ ok: true, car: await loadCar({ query }, id) });
});

r.put('/admin/cars/:id/images/order', async (req, res) => {
  const id = idParam(req.params.id);
  const { image_ids } = parse(z.object({ image_ids: z.array(z.number().int().positive()).min(1) }), req.body);
  await tx(async (c) => {
    for (const [i, imgId] of image_ids.entries()) {
      await c.query('UPDATE car_images SET sort_order=$1 WHERE id=$2 AND car_id=$3', [i + 1, imgId, id]);
    }
    await audit(c, req, 'car_images_reordered', 'car', id);
  });
  res.json({ ok: true, car: await loadCar({ query }, id) });
});

r.delete('/admin/cars/:id/images/:imageId', async (req, res) => {
  const id = idParam(req.params.id);
  const imageId = idParam(req.params.imageId);
  const key = await tx(async (c) => {
    const { rows } = await c.query('DELETE FROM car_images WHERE id=$1 AND car_id=$2 RETURNING file_key', [imageId, id]);
    if (!rows[0]) throw notFound('Image not found.');
    await audit(c, req, 'car_image_deleted', 'car', id, { image: imageId });
    return rows[0].file_key;
  });
  await storage.remove(key);
  res.json({ ok: true, car: await loadCar({ query }, id) });
});

// ======================= CUSTOMERS & DOCUMENTS =======================
r.get('/admin/customers', async (req, res) => {
  const f = parse(z.object({
    verification: z.enum(['not_submitted', 'pending', 'approved', 'rejected']).optional(),
    q: z.string().trim().max(60).optional(),
  }).passthrough(), req.query);
  const pg = page(req.query);
  const params = [];
  const where = [`u.role = 'customer'`];
  if (f.verification) { params.push(f.verification); where.push(`u.verification_status = $${params.length}`); }
  if (f.q) { params.push(`%${f.q}%`); where.push(`(u.full_name ILIKE $${params.length} OR u.phone ILIKE $${params.length} OR u.email ILIKE $${params.length})`); }
  params.push(pg.limit, pg.offset);
  const { rows } = await query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.account_status, u.verification_status, u.created_at,
            (SELECT count(*) FROM customer_documents d WHERE d.user_id=u.id AND d.is_current AND d.status='pending')::int AS pending_docs,
            (SELECT count(*) FROM bookings b WHERE b.customer_id=u.id)::int AS bookings,
            count(*) OVER()::int AS total
       FROM users u WHERE ${where.join(' AND ')}
      ORDER BY (SELECT count(*) FROM customer_documents d WHERE d.user_id=u.id AND d.is_current AND d.status='pending') DESC, u.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  res.json({ ok: true, customers: rows, total: rows[0]?.total || 0, page: pg.page, page_size: pg.page_size });
});

r.get('/admin/customers/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const u = (await query(`SELECT id, full_name, email, phone, account_status, verification_status, created_at, last_login_at
                            FROM users WHERE id=$1 AND role='customer'`, [id])).rows[0];
  if (!u) throw notFound('Customer not found.');
  const [docs, bookings] = await Promise.all([
    query(`SELECT d.id, d.doc_type, d.original_name, d.mime_type, d.size_bytes, d.status, d.reject_reason, d.is_current,
                  d.reviewed_at, r.full_name AS reviewed_by_name, d.created_at, d.file_key LIKE 'purged:%' AS purged
             FROM customer_documents d LEFT JOIN users r ON r.id = d.reviewed_by
            WHERE d.user_id=$1 ORDER BY d.is_current DESC, d.created_at DESC`, [id]),
    query(`SELECT id, booking_ref, car_name, pickup_at, return_at, status_label, payment_status, balance_due
             FROM v_booking_summary WHERE customer_id=$1 ORDER BY created_at DESC`, [id]),
  ]);
  res.json({ ok: true, customer: u, documents: docs.rows, bookings: bookings.rows });
});

r.post('/admin/documents/:id/review', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ decision: z.enum(['approved', 'rejected']), reason: z.string().trim().max(500).optional() }), req.body);
  const status = await tx(async (c) =>
    (await c.query('SELECT fn_review_document($1,$2,$3,$4) AS s', [id, req.user.id, b.decision, b.reason || null])).rows[0].s);
  res.json({ ok: true, verification_status: status });
});

r.patch('/admin/customers/:id/status', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ account_status: z.enum(['active', 'blocked']) }), req.body);
  await tx(async (c) => {
    const u = await c.query(`UPDATE users SET account_status=$1 WHERE id=$2 AND role='customer'`, [b.account_status, id]);
    if (!u.rowCount) throw notFound('Customer not found.');
    if (b.account_status === 'blocked') await c.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [id]);
    await audit(c, req, 'customer_' + b.account_status, 'user', id);
  });
  res.json({ ok: true });
});

// Retention action: permanently removes the customer's identity files (rows keep the review history).
r.delete('/admin/customers/:id/documents', async (req, res) => {
  const id = idParam(req.params.id);
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }), req.body);
  const keys = await tx(async (c) => {
    const { rows } = await c.query(
      `UPDATE customer_documents d SET file_key = 'purged:' || d.id, is_current = FALSE
         FROM (SELECT id, file_key FROM customer_documents WHERE user_id=$1 AND file_key NOT LIKE 'purged:%' FOR UPDATE) old
        WHERE d.id = old.id RETURNING old.file_key`, [id]);
    await c.query('SELECT fn_refresh_verification($1)', [id]);
    await audit(c, req, 'documents_purged', 'user', id, { reason, files: rows.length });
    return rows.map((x) => x.file_key);
  });
  for (const k of keys) await storage.remove(k);
  res.json({ ok: true, removed: keys.length });
});

// ======================= BOOKINGS =======================
function bookingFilters(qs) {
  const f = parse(z.object({
    status: z.string().trim().max(30).optional(),
    payment_status: z.enum(['unpaid', 'part_paid', 'under_review', 'advance_paid', 'fully_paid']).optional(),
    car_id: z.coerce.number().int().positive().optional(),
    customer: z.string().trim().max(60).optional(),
    from: z.string().date().optional(),
    to: z.string().date().optional(),
    cancel_requested: z.enum(['true']).optional(),
  }).passthrough(), qs);
  const params = [];
  const where = ['TRUE'];
  const add = (sql, v) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)); };
  if (f.status) add('status = ?', f.status);
  if (f.payment_status) add('payment_status = ?', f.payment_status);
  if (f.car_id) add('car_id = ?', f.car_id);
  if (f.customer) add('(customer_name ILIKE ? OR customer_phone ILIKE ? OR booking_ref ILIKE ?)', `%${f.customer}%`);
  if (f.from) add(`pickup_at >= (?::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`, f.from);
  if (f.to) add(`pickup_at < ((?::date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`, f.to);
  if (f.cancel_requested) where.push('cancel_requested');
  return { where: where.join(' AND '), params };
}

r.get('/admin/bookings', async (req, res) => {
  await query('SELECT fn_expire_holds()');
  const { where, params } = bookingFilters(req.query);
  const pg = page(req.query);
  const { rows } = await query(
    `SELECT id, booking_ref, customer_id, customer_name, customer_phone, car_id, car_name, pickup_at, return_at, rate_plan,
            rental_amount, other_charges, advance_amount, deposit_amount, amount_paid, balance_due, status, status_label,
            payment_status, deposit_status, deposit_held, cancel_requested, created_at, count(*) OVER()::int AS total
       FROM v_booking_summary WHERE ${where} ORDER BY created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, pg.limit, pg.offset]);
  res.json({ ok: true, bookings: rows, total: rows[0]?.total || 0, page: pg.page, page_size: pg.page_size });
});

r.get('/admin/bookings/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = (await query('SELECT * FROM v_booking_summary WHERE id=$1', [id])).rows[0];
  if (!b) throw notFound('Booking not found.');
  const [history, evidence, payments, deposits, tracking, verification] = await Promise.all([
    query(`SELECT h.from_status, h.to_status, fn_status_label(h.to_status) label, h.reason, h.created_at, u.full_name actor
             FROM booking_status_history h LEFT JOIN users u ON u.id=h.actor_id WHERE booking_id=$1 ORDER BY h.id`, [id]),
    query(`SELECT pe.id, pe.upi_reference, pe.claimed_amount, pe.paid_at, pe.status, pe.verified_amount, pe.decision_reason,
                  pe.verified_at, u.full_name verified_by_name, pe.created_at
             FROM payment_evidence pe LEFT JOIN users u ON u.id=pe.verified_by WHERE booking_id=$1 ORDER BY pe.id`, [id]),
    query(`SELECT p.id, p.kind, p.amount, p.method, p.reference, p.notes, p.created_at, u.full_name recorded_by_name
             FROM payments p JOIN users u ON u.id=p.recorded_by WHERE booking_id=$1 ORDER BY p.id`, [id]),
    query(`SELECT d.id, d.entry_type, d.amount, d.method, d.reason, d.created_at, u.full_name recorded_by_name
             FROM deposit_ledger d JOIN users u ON u.id=d.recorded_by WHERE booking_id=$1 ORDER BY d.id`, [id]),
    query(`SELECT id, status_text, location_text, latitude, longitude, source, created_at FROM tracking_updates
            WHERE booking_id=$1 ORDER BY created_at DESC LIMIT 20`, [id]),
    query(`SELECT verification_status FROM users WHERE id=$1`, [b.customer_id]),
  ]);
  const [insp, terms] = await Promise.all([
    loadInspections(id),
    query(`SELECT t.version, t.title, bk.terms_accepted_at AS accepted_at FROM bookings bk
             JOIN terms_versions t ON t.id = bk.terms_version_id WHERE bk.id = $1`, [id]),
  ]);
  res.json({ ok: true, booking: b, inspections: insp, terms: terms.rows[0] || null,
    customer_verification: verification.rows[0]?.verification_status,
    history: history.rows, payment_proofs: evidence.rows, payments: payments.rows, deposit_ledger: deposits.rows, tracking: tracking.rows });
});

r.post('/admin/bookings/:id/status', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({
    to: z.enum(['confirmed', 'ready_for_pickup', 'active', 'completed', 'rejected', 'cancelled', 'payment_pending']),
    reason: z.string().trim().max(500).optional(),
  }), req.body);
  const row = await tx(async (c) =>
    (await c.query('SELECT * FROM fn_change_booking_status($1,$2,$3,$4)', [id, b.to, req.user.id, b.reason || null])).rows[0]);
  res.json({ ok: true, status: row.status });
});

r.post('/admin/bookings/:id/return', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({ actual_return_at: z.string().datetime({ offset: true }).optional(), note: z.string().trim().max(300).optional() }), req.body);
  await tx((c) => c.query('CALL pr_mark_returned($1,$2,$3,$4)', [id, b.actual_return_at || null, req.user.id, b.note || null]));
  res.json({ ok: true });
});

r.post('/admin/bookings/:id/offline-payment', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({
    amount: z.coerce.number().positive(), method: z.enum(['cash', 'upi', 'phonepe', 'bank', 'other']),
    reference: z.string().trim().max(60).optional(), notes: z.string().trim().max(300).optional(),
  }), req.body);
  await tx((c) => c.query('CALL pr_record_offline_payment($1,$2,$3,$4,$5,$6)',
    [id, b.amount, b.method, b.reference || null, b.notes || null, req.user.id]));
  res.json({ ok: true });
});

r.post('/admin/bookings/:id/deposit', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({
    entry_type: z.enum(['received', 'refund', 'deduction']), amount: z.coerce.number().positive(),
    method: z.enum(['cash', 'upi', 'phonepe', 'bank', 'other']).optional(), reason: z.string().trim().min(3).max(300),
  }), req.body);
  await tx((c) => c.query('CALL pr_record_deposit_entry($1,$2,$3,$4,$5,$6)',
    [id, b.entry_type, b.amount, b.method || null, b.reason, req.user.id]));
  res.json({ ok: true });
});

r.post('/admin/bookings/:id/message', async (req, res) => {
  const id = idParam(req.params.id);
  const { message } = parse(z.object({ message: z.string().trim().min(2).max(500) }), req.body);
  await tx(async (c) => {
    const { rows } = await c.query('UPDATE bookings SET admin_message=$1 WHERE id=$2 RETURNING customer_id, booking_ref', [message, id]);
    if (!rows[0]) throw notFound('Booking not found.');
    await c.query('SELECT fn_notify($1,$2,$3)', [rows[0].customer_id, `Message about ${rows[0].booking_ref}: ${message}`, `/account/bookings/${id}`]);
    await audit(c, req, 'booking_message', 'booking', id, { message });
  });
  res.json({ ok: true });
});

// ======================= PAYMENT REVIEW =======================
r.get('/admin/payment-evidence', async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['pending', 'verified', 'rejected']).default('pending') }).passthrough(), req.query);
  const { rows } = await query(
    `SELECT pe.id, pe.booking_id, b.booking_ref, b.customer_name, b.car_name, b.advance_amount, b.balance_due, b.status_label,
            pe.upi_reference, pe.claimed_amount, pe.paid_at, pe.status, pe.verified_amount, pe.decision_reason, pe.created_at
       FROM payment_evidence pe JOIN v_booking_summary b ON b.id = pe.booking_id
      WHERE pe.status = $1 ORDER BY pe.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 200`, [status]);
  res.json({ ok: true, items: rows });
});

r.post('/admin/payment-evidence/:id/review', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(z.object({
    decision: z.enum(['verified', 'rejected']),
    amount: z.coerce.number().positive().optional(),
    upi_reference: z.string().trim().max(60).optional(),
    reason: z.string().trim().max(500).optional(),
    confirm_checked_bank: z.boolean().optional(),
  }), req.body);
  if (b.decision === 'verified' && !b.confirm_checked_bank) {
    throw badRequest('Confirm that you checked this payment in your bank/UPI app.', { confirm_checked_bank: 'Required' });
  }
  const out = await tx(async (c) => (await c.query('SELECT fn_review_payment($1,$2,$3,$4,$5,$6) AS r',
    [id, req.user.id, b.decision, b.amount ?? null, b.reason || null, b.upi_reference || null])).rows[0].r);
  res.json({ ok: true, result: out });
});

// ======================= SETTINGS =======================
const SETTINGS_SCHEMA = z.object({
  business_name: z.string().trim().min(2).max(120),
  contact_phone: z.string().trim().max(30),
  contact_email: z.string().trim().max(120),
  contact_address: z.string().trim().max(300),
  business_hours: z.string().trim().max(120),
  upi_id: z.string().trim().max(80).regex(/^$|^[\w.\-]{2,}@[a-zA-Z]{2,}$/, 'Looks like an invalid UPI ID (example: name@okaxis)'),
  phonepe_number: z.string().trim().max(20),
  whatsapp_number: z.string().trim().max(20).regex(/^$|^(\+?91)?[6-9]\d{9}$/, 'Enter a 10-digit mobile number'),
  advance_mode: z.enum(['global', 'car']),
  default_advance: z.coerce.number().min(0).max(1000000),
  hold_minutes: z.coerce.number().int().min(10).max(10080),
  min_rental_hours: z.coerce.number().min(1).max(72),
  grace_minutes: z.coerce.number().int().min(0).max(600),
  late_fee_per_hour: z.coerce.number().min(0).max(100000),
  free_cancel_hours: z.coerce.number().int().min(0).max(720),
  cancellation_policy: z.string().trim().max(3000),
  privacy_policy: z.string().trim().max(5000),
  document_retention_days: z.coerce.number().int().min(30).max(3650),
}).partial();

r.get('/admin/settings', async (req, res) => {
  const { rows } = await query('SELECT key, value FROM app_settings');
  const s = Object.fromEntries(rows.map((x) => [x.key, x.value]));
  s.payment_qr_url = storage.publicUrl(s.payment_qr_key);
  res.json({ ok: true, settings: s });
});

r.put('/admin/settings', async (req, res) => {
  const b = parse(SETTINGS_SCHEMA, req.body);
  await tx(async (c) => {
    for (const [k, v] of Object.entries(b)) {
      await c.query('UPDATE app_settings SET value=$1, updated_by=$2 WHERE key=$3', [JSON.stringify(v), req.user.id, k]);
    }
    await audit(c, req, 'settings_updated', 'settings', null, b);
  });
  res.json({ ok: true });
});

r.post('/admin/settings/qr', upload.single('qr'), async (req, res) => {
  const saved = await storage.save(req.file, { visibility: 'public', folder: 'payment', allowed: IMAGE_TYPES });
  const old = await tx(async (c) => {
    const prev = (await c.query(`SELECT value #>> '{}' k FROM app_settings WHERE key='payment_qr_key'`)).rows[0]?.k;
    await c.query(`UPDATE app_settings SET value=$1, updated_by=$2 WHERE key='payment_qr_key'`, [JSON.stringify(saved.key), req.user.id]);
    await audit(c, req, 'payment_qr_updated', 'settings', null);
    return prev;
  });
  if (old) await storage.remove(old);
  res.json({ ok: true, payment_qr_url: storage.publicUrl(saved.key) });
});

// ======================= TRACKING =======================
r.get('/admin/tracking', async (req, res) => {
  const { rows } = await query(
    `SELECT c.id car_id, c.name car_name, c.registration_no, c.status, c.availability,
            t.status_text, t.location_text, t.latitude, t.longitude, t.source, t.created_at AS last_update,
            ab.booking_ref AS active_booking, ab.customer_name AS active_customer, ab.return_at AS due_back
       FROM cars c
       LEFT JOIN LATERAL (SELECT * FROM tracking_updates WHERE car_id=c.id ORDER BY created_at DESC LIMIT 1) t ON TRUE
       LEFT JOIN LATERAL (SELECT booking_ref, customer_name, return_at FROM v_booking_summary
                           WHERE car_id=c.id AND status='active' LIMIT 1) ab ON TRUE
      WHERE c.status <> 'archived' ORDER BY c.sort_order, c.id`);
  res.json({ ok: true, cars: rows, live_gps_enabled: false });
});

r.get('/admin/tracking/:carId', async (req, res) => {
  const carId = idParam(req.params.carId);
  const { rows } = await query(
    `SELECT t.*, b.booking_ref, u.full_name recorded_by_name FROM tracking_updates t
       LEFT JOIN bookings b ON b.id=t.booking_id LEFT JOIN users u ON u.id=t.recorded_by
      WHERE t.car_id=$1 ORDER BY t.created_at DESC LIMIT 100`, [carId]);
  res.json({ ok: true, updates: rows });
});

r.post('/admin/tracking', async (req, res) => {
  const b = parse(z.object({
    car_id: z.coerce.number().int().positive(),
    status_text: z.string().trim().min(2).max(120),
    location_text: z.string().trim().max(200).optional(),
    latitude: z.coerce.number().min(-90).max(90).optional(),
    longitude: z.coerce.number().min(-180).max(180).optional(),
  }).refine((v) => (v.latitude == null) === (v.longitude == null), { message: 'Give both latitude and longitude, or neither', path: ['latitude'] }), req.body);
  const row = await tx(async (c) => {
    const active = (await c.query(`SELECT id FROM bookings WHERE car_id=$1 AND status='active' LIMIT 1`, [b.car_id])).rows[0];
    const { rows } = await c.query(
      `INSERT INTO tracking_updates (car_id, booking_id, status_text, location_text, latitude, longitude, source, recorded_by)
       VALUES ($1,$2,$3,$4,$5,$6,'manual',$7) RETURNING *`,
      [b.car_id, active?.id || null, b.status_text, b.location_text || null, b.latitude ?? null, b.longitude ?? null, req.user.id]);
    await audit(c, req, 'tracking_update', 'car', b.car_id, { status: b.status_text });
    return rows[0];
  });
  res.status(201).json({ ok: true, update: row });
});

// ======================= REPORTS =======================
r.get('/admin/reports/bookings', async (req, res) => {
  const { where, params } = bookingFilters(req.query);
  const { rows } = await query(
    `SELECT booking_ref, customer_name, customer_phone, car_name, registration_no, pickup_at, return_at, rate_plan,
            price_snapshot->>'formula' AS rate_formula, rental_amount, other_charges, advance_amount, amount_paid, balance_due,
            deposit_amount, deposit_status, deposit_held, payment_status, status_label AS status, created_at
       FROM v_booking_summary WHERE ${where} ORDER BY pickup_at DESC LIMIT 5000`, params);
  if (req.query.format === 'csv') {
    await query(`SELECT fn_audit($1,'report_export','report',NULL,'{"report":"bookings"}'::jsonb,$2)`, [req.user.id, req.ip]);
    return csv(res, 'bookings-report.csv', rows, Object.keys(rows[0] || { booking_ref: 1 }));
  }
  const totals = rows.reduce((t, x) => ({
    rental: t.rental + Number(x.rental_amount) + Number(x.other_charges), paid: t.paid + Number(x.amount_paid),
    // same rule as the dashboard: only bookings that are going ahead (confirmed → returned) are owed money;
    // unpaid requests may never happen, so they are not counted as outstanding
    balance: t.balance + (['Confirmed', 'Ready for Pickup', 'Active', 'Returned'].includes(x.status) ? Number(x.balance_due) : 0),
  }), { rental: 0, paid: 0, balance: 0 });
  res.json({ ok: true, rows, totals });
});

r.get('/admin/reports/fleet', async (req, res) => {
  const { rows } = await query(
    `SELECT c.id, c.name, c.registration_no, c.vehicle_type, c.status, c.availability,
            count(b.*) FILTER (WHERE b.status IN ('completed','returned'))::int AS completed_rentals,
            count(b.*) FILTER (WHERE b.status IN ('confirmed','ready_for_pickup') AND b.pickup_at > now())::int AS upcoming,
            count(b.*) FILTER (WHERE b.status = 'active')::int AS active_now,
            COALESCE(round(sum(EXTRACT(EPOCH FROM (COALESCE(b.actual_return_at,b.return_at)-b.pickup_at))/3600)
                     FILTER (WHERE b.status IN ('completed','returned','active')))::int, 0) AS hours_rented,
            COALESCE(sum(b.amount_paid),0) AS revenue,
            min(b.pickup_at) FILTER (WHERE b.status IN ('confirmed','ready_for_pickup') AND b.pickup_at > now()) AS next_pickup
       FROM cars c LEFT JOIN bookings b ON b.car_id=c.id
      GROUP BY c.id ORDER BY c.sort_order, c.id`);
  if (req.query.format === 'csv') return csv(res, 'fleet-report.csv', rows, Object.keys(rows[0] || { id: 1 }));
  res.json({ ok: true, rows });
});

r.get('/admin/reports/payments', async (req, res) => {
  const f = parse(z.object({ from: z.string().date().optional(), to: z.string().date().optional() }).passthrough(), req.query);
  const params = [f.from || '2000-01-01', f.to || '2999-12-31'];
  const range = (t) => `${t}.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata' AND ${t}.created_at < (($2::date)+1)::timestamp AT TIME ZONE 'Asia/Kolkata'`;
  const [payments, deposits] = await Promise.all([
    query(`SELECT p.created_at, b.booking_ref, u.full_name customer, p.kind, p.amount, p.method, p.reference, r.full_name recorded_by
             FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN users u ON u.id=b.customer_id JOIN users r ON r.id=p.recorded_by
            WHERE ${range('p')} ORDER BY p.created_at DESC`, params),
    query(`SELECT d.created_at, b.booking_ref, u.full_name customer, d.entry_type, d.amount, d.method, d.reason, r.full_name recorded_by
             FROM deposit_ledger d JOIN bookings b ON b.id=d.booking_id JOIN users u ON u.id=b.customer_id JOIN users r ON r.id=d.recorded_by
            WHERE ${range('d')} ORDER BY d.created_at DESC`, params),
  ]);
  if (req.query.format === 'csv') {
    const rows = [
      ...payments.rows.map((x) => ({ ledger: 'rental_payment', type: x.kind, ...x })),
      ...deposits.rows.map((x) => ({ ledger: 'deposit', type: x.entry_type, ...x })),
    ];
    return csv(res, 'payments-deposits.csv', rows, ['created_at', 'ledger', 'type', 'booking_ref', 'customer', 'amount', 'method', 'reference', 'reason', 'recorded_by']);
  }
  const sum = (arr, pred) => arr.filter(pred).reduce((t, x) => t + Number(x.amount), 0);
  res.json({ ok: true, payments: payments.rows, deposits: deposits.rows, totals: {
    rental_collected: sum(payments.rows, (x) => x.kind !== 'refund') - sum(payments.rows, (x) => x.kind === 'refund'),
    deposit_received: sum(deposits.rows, (x) => x.entry_type === 'received'),
    deposit_refunded: sum(deposits.rows, (x) => x.entry_type === 'refund'),
    deposit_deducted: sum(deposits.rows, (x) => x.entry_type === 'deduction'),
  } });
});

r.get('/admin/reports/documents', async (req, res) => {
  const { rows } = await query(
    `SELECT d.id, u.id customer_id, u.full_name customer, u.phone, d.doc_type, d.status, d.reject_reason, d.is_current,
            d.created_at uploaded_at, d.reviewed_at, r.full_name reviewed_by
       FROM customer_documents d JOIN users u ON u.id=d.user_id LEFT JOIN users r ON r.id=d.reviewed_by
      ORDER BY (d.status='pending' AND d.is_current) DESC, d.created_at DESC LIMIT 1000`);
  if (req.query.format === 'csv') return csv(res, 'id-verification-report.csv', rows, Object.keys(rows[0] || { id: 1 }));
  res.json({ ok: true, rows });
});

r.get('/admin/audit', async (req, res) => {
  const pg = page(req.query);
  const { rows } = await query(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at, u.full_name actor, count(*) OVER()::int total
       FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT $1 OFFSET $2`, [pg.limit, pg.offset]);
  res.json({ ok: true, rows, total: rows[0]?.total || 0, page: pg.page });
});

// ======================= INSPECTIONS (pickup / return gallery) =======================
r.get('/admin/inspections', async (req, res) => {
  const f = parse(z.object({
    state: z.enum(['all', 'pickup_due', 'return_due', 'awaiting_customer', 'disputed', 'complete']).default('all'),
    q: z.string().trim().max(60).optional(),
  }).passthrough(), req.query);
  const params = [];
  const where = [`(inspection_state <> 'none' OR status IN ('confirmed','ready_for_pickup','active'))`];
  if (f.state !== 'all') { params.push(f.state); where.push(`inspection_state = $${params.length}`); }
  if (f.q) { params.push(`%${f.q}%`); where.push(`(customer_name ILIKE $${params.length} OR car_name ILIKE $${params.length} OR booking_ref ILIKE $${params.length} OR customer_phone ILIKE $${params.length})`); }
  const { rows } = await query(
    `SELECT * FROM v_inspection_summary WHERE ${where.join(' AND ')}
      ORDER BY CASE inspection_state WHEN 'pickup_due' THEN 1 WHEN 'return_due' THEN 2 WHEN 'disputed' THEN 3
                    WHEN 'awaiting_customer' THEN 4 ELSE 5 END, pickup_at DESC LIMIT 300`, params);
  const counts = (await query(`SELECT inspection_state, count(*)::int n FROM v_inspection_summary GROUP BY 1`)).rows;
  res.json({ ok: true, counts: Object.fromEntries(counts.map((c) => [c.inspection_state, c.n])),
    rows: rows.map((x) => ({ ...x, cover_url: x.cover_media_id ? signedMediaUrl(x.cover_media_id) : null })) });
});

r.get('/admin/bookings/:id/inspections', async (req, res) => {
  const id = idParam(req.params.id);
  const b = (await query(`SELECT booking_id AS id, booking_ref, status, status_label, customer_id, customer_name, customer_phone,
                                 car_id, car_name, registration_no, pickup_at, return_at FROM v_inspection_summary WHERE booking_id=$1`, [id])).rows[0];
  if (!b) throw notFound('Booking not found.');
  res.json({ ok: true, booking: b, inspections: await loadInspections(id) });
});

const stageParam = (v) => parse(z.enum(['pickup', 'return']), v);

r.put('/admin/bookings/:id/inspections/:stage', async (req, res) => {
  const id = idParam(req.params.id);
  const stage = stageParam(req.params.stage);
  const b = parse(z.object({
    odometer_km: z.coerce.number().int().min(0).max(2000000),
    fuel_level: z.enum(['empty', '1/4', '1/2', '3/4', 'full']),
    notes: z.string().trim().max(2000).optional(),
  }), req.body);
  await tx((c) => c.query('CALL pr_save_inspection($1,$2,$3,$4,$5,$6)', [id, stage, b.odometer_km, b.fuel_level, b.notes || null, req.user.id]));
  res.json({ ok: true, inspections: await loadInspections(id) });
});

r.post('/admin/bookings/:id/inspections/:stage/media', uploadMedia.array('files', 20), async (req, res) => {
  const id = idParam(req.params.id);
  const stage = stageParam(req.params.stage);
  const files = req.files || [];
  const cleanup = () => Promise.all(files.map((f) => fs.unlink(f.path).catch(() => {})));
  if (!files.length) throw badRequest('Choose photos or videos to upload.');
  const saved = [];
  try {
    for (const f of files) saved.push({ ...(await storage.saveFromTemp(f, { visibility: 'private', folder: 'inspections', allowed: MEDIA_TYPES })), name: f.originalname });
    await tx(async (c) => {
      for (const sv of saved) {
        await c.query('SELECT fn_add_inspection_media($1,$2,$3,$4,$5,$6,$7,$8)',
          [id, stage, sv.kind, sv.key, sv.mime, sv.size, (req.body.caption || '').slice(0, 200) || null, req.user.id]);
      }
    });
  } catch (e) {
    for (const sv of saved) await storage.remove(sv.key);
    await cleanup();
    throw e;
  }
  await cleanup();
  res.status(201).json({ ok: true, added: saved.length, inspections: await loadInspections(id) });
});

r.delete('/admin/inspection-media/:mediaId', async (req, res) => {
  const mediaId = idParam(req.params.mediaId);
  const key = await tx(async (c) => (await c.query('SELECT fn_delete_inspection_media($1,$2) AS k', [mediaId, req.user.id])).rows[0].k);
  await storage.remove(key);
  res.json({ ok: true });
});

// ======================= TERMS & CONDITIONS =======================
r.get('/admin/terms', async (req, res) => {
  const { rows } = await query(
    `SELECT t.id, t.version, t.title, t.content, t.change_note, t.is_current, t.published_at, u.full_name AS published_by_name,
            (SELECT count(*) FROM bookings b WHERE b.terms_version_id = t.id)::int AS bookings_accepted
       FROM terms_versions t LEFT JOIN users u ON u.id = t.published_by ORDER BY t.version DESC`);
  res.json({ ok: true, versions: rows });
});

r.post('/admin/terms', async (req, res) => {
  const b = parse(z.object({
    title: z.string().trim().min(3).max(160),
    content: z.string().trim().min(50, 'Terms are too short').max(50000),
    change_note: z.string().trim().max(300).optional(),
  }), req.body);
  const t = await tx(async (c) => (await c.query('SELECT * FROM fn_publish_terms($1,$2,$3,$4)', [b.title, b.content, b.change_note || null, req.user.id])).rows[0]);
  res.status(201).json({ ok: true, version: t.version });
});

// ======================= OFFERS & PROMOTIONS =======================
// Discount rules live in fn_promo_check / fn_quote_with_offer (database/migrations/005_promotions.sql).
const PROMO_COLUMNS = `p.*,
  (SELECT count(*) FROM bookings b WHERE b.promotion_id = p.id AND b.status NOT IN ('cancelled','expired','rejected'))::int AS used_count,
  (SELECT COALESCE(sum(b.discount_amount), 0) FROM bookings b WHERE b.promotion_id = p.id
      AND b.status NOT IN ('cancelled','expired','rejected')) AS discount_given`;
const promoOut = ({ image_key, ...p }) => ({ ...p, image_url: storage.publicUrl(image_key) });
async function loadPromo(c, id) {
  const { rows } = await c.query(`SELECT ${PROMO_COLUMNS} FROM promotions p WHERE p.id = $1`, [id]);
  if (!rows[0]) throw notFound('Offer not found.');
  return promoOut(rows[0]);
}

const optText = (max) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const optDate = z.union([z.string().datetime({ offset: true }), z.literal(''), z.null()]).optional().transform((v) => v || null);
const promoSchema = z.object({
  title: z.string().trim().min(3).max(120),
  subtitle: optText(200),
  description: optText(3000),
  badge_text: optText(30),
  discount_type: z.enum(['percent', 'flat']),
  discount_value: z.coerce.number().positive().max(1000000),
  max_discount: money.optional(),
  coupon_code: z.string().trim().toUpperCase().max(30)
    .regex(/^[A-Z0-9_-]*$/, 'Use letters, numbers, - or _ only (no spaces)').optional().nullable().transform((v) => v || null),
  starts_at: z.string().datetime({ offset: true }),
  ends_at: optDate,
  min_days: z.coerce.number().int().min(0).max(365).default(0),
  car_ids: z.array(z.coerce.number().int().positive()).max(500).default([]),
  pickup_weekdays: z.array(z.coerce.number().int().min(1).max(7)).max(7).default([]),
  first_booking_only: z.boolean().default(false),
  usage_limit: z.union([z.coerce.number().int().positive(), z.literal(''), z.null()]).optional().transform((v) => (v === '' || v == null ? null : v)),
  is_active: z.boolean().default(true),
  show_on_site: z.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
})
  .refine((v) => v.discount_type !== 'percent' || v.discount_value <= 90, { message: 'A percentage offer can be at most 90%', path: ['discount_value'] })
  .refine((v) => !v.ends_at || new Date(v.ends_at) > new Date(v.starts_at), { message: 'End must be after the start', path: ['ends_at'] });

const PROMO_FIELDS = ['title', 'subtitle', 'description', 'badge_text', 'discount_type', 'discount_value', 'max_discount', 'coupon_code',
  'starts_at', 'ends_at', 'min_days', 'car_ids', 'pickup_weekdays', 'first_booking_only', 'usage_limit', 'is_active', 'show_on_site', 'sort_order'];
// a second offer with the same coupon code -> a clear field error instead of a generic duplicate message
const dupCoupon = (e) => {
  if (e.code === '23505' && /coupon/.test(e.constraint || '')) throw badRequest('Please check the highlighted fields.', { coupon_code: 'Another offer already uses this coupon code.' });
  throw e;
};
const promoValues = (b) => PROMO_FIELDS.map((k) => (k === 'pickup_weekdays' || k === 'car_ids' ? [...new Set(b[k])].sort((x, y) => x - y) : b[k] ?? null));

r.get('/admin/promotions', async (req, res) => {
  const { rows } = await query(`SELECT ${PROMO_COLUMNS} FROM promotions p ORDER BY p.is_active DESC, p.sort_order, p.starts_at DESC, p.id DESC`);
  res.json({ ok: true, promotions: rows.map(promoOut) });
});

r.get('/admin/promotions/:id', async (req, res) => {
  res.json({ ok: true, promotion: await loadPromo({ query }, idParam(req.params.id)) });
});

r.post('/admin/promotions', async (req, res) => {
  const b = parse(promoSchema, req.body);
  const id = await tx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO promotions (${PROMO_FIELDS.join(', ')}, created_by)
       VALUES (${PROMO_FIELDS.map((_, i) => `$${i + 1}`).join(', ')}, $${PROMO_FIELDS.length + 1}) RETURNING id`,
      [...promoValues(b), req.user.id]);
    await audit(c, req, 'promotion_created', 'promotion', rows[0].id, { title: b.title, code: b.coupon_code });
    return rows[0].id;
  }).catch(dupCoupon);
  res.status(201).json({ ok: true, promotion: await loadPromo({ query }, id) });
});

r.put('/admin/promotions/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = parse(promoSchema, req.body);
  await tx(async (c) => {
    const { rowCount } = await c.query(
      `UPDATE promotions SET ${PROMO_FIELDS.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = $${PROMO_FIELDS.length + 1}`,
      [...promoValues(b), id]);
    if (!rowCount) throw notFound('Offer not found.');
    await audit(c, req, 'promotion_updated', 'promotion', id, { title: b.title, active: b.is_active });
  }).catch(dupCoupon);
  res.json({ ok: true, promotion: await loadPromo({ query }, id) });
});

r.patch('/admin/promotions/:id/status', async (req, res) => {
  const id = idParam(req.params.id);
  const { is_active } = parse(z.object({ is_active: z.boolean() }), req.body);
  await tx(async (c) => {
    const { rowCount } = await c.query('UPDATE promotions SET is_active = $1 WHERE id = $2', [is_active, id]);
    if (!rowCount) throw notFound('Offer not found.');
    await audit(c, req, is_active ? 'promotion_activated' : 'promotion_paused', 'promotion', id);
  });
  res.json({ ok: true, promotion: await loadPromo({ query }, id) });
});

// Used offers are kept (bookings point to them) and switched off instead of deleted.
r.delete('/admin/promotions/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const result = await tx(async (c) => {
    const used = (await c.query('SELECT 1 FROM bookings WHERE promotion_id = $1 LIMIT 1', [id])).rowCount > 0;
    if (used) {
      await c.query('UPDATE promotions SET is_active = FALSE WHERE id = $1', [id]);
      await audit(c, req, 'promotion_paused', 'promotion', id, { reason: 'delete requested but offer was used' });
      return { kept: true };
    }
    const { rows } = await c.query('DELETE FROM promotions WHERE id = $1 RETURNING image_key', [id]);
    if (!rows[0]) throw notFound('Offer not found.');
    await audit(c, req, 'promotion_deleted', 'promotion', id);
    return { kept: false, image: rows[0].image_key };
  });
  if (result.image) await storage.remove(result.image);
  res.json({ ok: true, kept: result.kept,
    message: result.kept ? 'This offer was used in bookings, so it was switched off instead of deleted.' : 'Offer deleted.' });
});

r.post('/admin/promotions/:id/image', upload.single('image'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!req.file) throw badRequest('Choose an image.');
  await loadPromo({ query }, id);
  const saved = await storage.save(req.file, { visibility: 'public', folder: 'promotions', allowed: IMAGE_TYPES });
  let old;
  try {
    old = await tx(async (c) => {
      const prev = (await c.query('SELECT image_key FROM promotions WHERE id = $1 FOR UPDATE', [id])).rows[0].image_key;
      await c.query('UPDATE promotions SET image_key = $1 WHERE id = $2', [saved.key, id]);
      await audit(c, req, 'promotion_image_changed', 'promotion', id);
      return prev;
    });
  } catch (e) {
    await storage.remove(saved.key);
    throw e;
  }
  if (old) await storage.remove(old);
  res.status(201).json({ ok: true, promotion: await loadPromo({ query }, id) });
});

r.delete('/admin/promotions/:id/image', async (req, res) => {
  const id = idParam(req.params.id);
  const old = await tx(async (c) => {
    const row = (await c.query('SELECT image_key FROM promotions WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!row) throw notFound('Offer not found.');
    await c.query('UPDATE promotions SET image_key = NULL WHERE id = $1', [id]);
    await audit(c, req, 'promotion_image_removed', 'promotion', id);
    return row.image_key;
  });
  if (old) await storage.remove(old);
  res.json({ ok: true, promotion: await loadPromo({ query }, id) });
});

export default r;
