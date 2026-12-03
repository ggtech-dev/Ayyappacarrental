import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { query, tx } from '../db.js';
import { parse, notFound, badRequest } from '../lib/errors.js';
import { storage, DOC_TYPES, IMAGE_TYPES } from '../lib/storage.js';
import { requireCustomer } from '../middleware/auth.js';
import { loadInspections } from '../lib/inspections.js';
import { upload } from '../middleware/upload.js';

const r = Router();
r.use(['/customer', '/bookings'], ...requireCustomer);

const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { ok: false, error: { message: 'Too many uploads. Please wait a few minutes.' } } });

async function documentsFor(userId) {
  const { rows } = await query(
    `SELECT id, doc_type, original_name, mime_type, status, reject_reason, reviewed_at, created_at
       FROM customer_documents WHERE user_id = $1 AND is_current ORDER BY doc_type`, [userId],
  );
  return rows;
}

r.get('/customer/me', async (req, res) => {
  const notifications = (await query(
    `SELECT id, message, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [req.user.id])).rows;
  res.json({ ok: true, user: req.user, documents: await documentsFor(req.user.id), notifications });
});

r.post('/customer/notifications/read', async (req, res) => {
  await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
});

r.post('/customer/documents', uploadLimiter, upload.single('file'), async (req, res) => {
  const { doc_type } = parse(z.object({ doc_type: z.enum(['aadhaar', 'driving_licence', 'pan']) }), req.body);
  const saved = await storage.save(req.file, { visibility: 'private', folder: 'documents', allowed: DOC_TYPES });
  try {
    await query(`SELECT fn_add_document($1,$2,$3,$4,$5,$6)`,
      [req.user.id, doc_type, saved.key, (req.file.originalname || '').slice(0, 200), saved.mime, saved.size]);
  } catch (e) {
    await storage.remove(saved.key);
    throw e;
  }
  const { rows } = await query('SELECT verification_status FROM users WHERE id = $1', [req.user.id]);
  res.status(201).json({ ok: true, documents: await documentsFor(req.user.id), verification_status: rows[0].verification_status });
});

r.get('/customer/bookings', async (req, res) => {
  const { rows } = await query(
    `SELECT id, booking_ref, car_id, car_name, pickup_at, return_at, rate_plan, rental_amount, other_charges,
            advance_amount, deposit_amount, amount_paid, balance_due, status, status_label, payment_status,
            hold_expires_at, cancel_requested, created_at,
            (SELECT file_key FROM car_images i WHERE i.car_id = v.car_id ORDER BY sort_order, id LIMIT 1) AS image_key
       FROM v_booking_summary v WHERE customer_id = $1 ORDER BY created_at DESC`, [req.user.id],
  );
  res.json({ ok: true, bookings: rows.map(({ image_key, ...b }) => ({ ...b, image: storage.publicUrl(image_key) })) });
});

r.get('/customer/bookings/:id', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { rows } = await query(
    `SELECT id, booking_ref, car_id, car_name, pickup_at, return_at, actual_return_at, rate_plan, price_snapshot,
            rental_amount, other_charges, advance_amount, deposit_amount, amount_paid, balance_due, status, status_label,
            payment_status, hold_expires_at, cancel_requested, cancel_reason, admin_message, customer_note,
            deposit_received, deposit_refunded, deposit_deducted, deposit_held, deposit_status, created_at,
            (SELECT json_build_object('version', t.version, 'title', t.title, 'accepted_at', b.terms_accepted_at)
               FROM bookings b JOIN terms_versions t ON t.id = b.terms_version_id WHERE b.id = v.id) AS terms
       FROM v_booking_summary v WHERE id = $1 AND customer_id = $2`, [id, req.user.id],
  );
  if (!rows[0]) throw notFound('Booking not found.');
  const [history, evidence, settings, inspections] = await Promise.all([
    query(`SELECT from_status, to_status, fn_status_label(to_status) AS label, reason, created_at
             FROM booking_status_history WHERE booking_id = $1 ORDER BY id`, [id]),
    query(`SELECT id, upi_reference, claimed_amount, paid_at, status, verified_amount, decision_reason, created_at
             FROM payment_evidence WHERE booking_id = $1 ORDER BY id`, [id]),
    query(`SELECT key, value FROM app_settings WHERE key IN ('upi_id','phonepe_number','payment_qr_key','cancellation_policy','free_cancel_hours','business_name')`),
    loadInspections(id),
  ]);
  const s = Object.fromEntries(settings.rows.map((x) => [x.key, x.value]));
  res.json({
    ok: true,
    booking: rows[0],
    history: history.rows,
    payment_proofs: evidence.rows,
    payment_info: {
      upi_id: s.upi_id || '', phonepe_number: s.phonepe_number || '',
      qr_url: storage.publicUrl(s.payment_qr_key), payee_name: s.business_name,
    },
    cancellation_policy: s.cancellation_policy,
    inspections,
  });
});

// customer agrees with, or disputes, the recorded pickup/return condition
r.post('/bookings/:id/inspections/:stage/respond', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const stage = parse(z.enum(['pickup', 'return']), req.params.stage);
  const b = parse(z.object({ response: z.enum(['agreed', 'disputed']), note: z.string().trim().max(1000).optional() }), req.body);
  await tx((c) => c.query('CALL pr_customer_respond_inspection($1,$2,$3,$4,$5)', [id, stage, req.user.id, b.response, b.note || null]));
  res.json({ ok: true });
});

r.post('/bookings', async (req, res) => {
  const b = parse(z.object({
    car_id: z.coerce.number().int().positive(),
    pickup_at: z.string().datetime({ offset: true }),
    return_at: z.string().datetime({ offset: true }),
    rate_plan: z.enum(['hourly', 'half_day', 'daily', 'multi_day']),
    note: z.string().trim().max(500).optional(),
    terms_version_id: z.coerce.number().int().positive({ message: 'Please accept the Terms & Conditions' }),
    accept_terms: z.literal(true, { error: 'Please accept the Terms & Conditions' }),
    coupon_code: z.string().trim().max(30).optional(),
  }), req.body);
  const booking = await tx(async (c) => (await c.query(
    `SELECT * FROM fn_create_booking($1,$2,$3,$4,$5,$6,$7,$8)`,
    [req.user.id, b.car_id, b.pickup_at, b.return_at, b.rate_plan, b.note || null, b.terms_version_id, b.coupon_code || null])).rows[0]);
  res.status(201).json({ ok: true, booking: { id: booking.id, booking_ref: booking.booking_ref, status: booking.status } });
});

r.post('/bookings/:id/payment-evidence', uploadLimiter, upload.single('screenshot'), async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({
    upi_reference: z.string().trim().max(60).regex(/^[A-Za-z0-9-]*$/, 'Letters and numbers only').optional(),
    amount: z.coerce.number().positive().max(10000000).optional(),
    paid_at: z.string().datetime({ offset: true }).optional().or(z.literal('')),
  }), req.body);
  if (!req.file) throw badRequest('Please attach the payment screenshot.');
  const saved = await storage.save(req.file, { visibility: 'private', folder: 'payments', allowed: IMAGE_TYPES });
  try {
    await tx((c) => c.query(`SELECT fn_submit_payment_evidence($1,$2,$3,$4,$5,$6,$7)`,
      [id, req.user.id, saved.key, saved.mime, b.upi_reference || null, b.amount ?? null, b.paid_at || null]));
  } catch (e) {
    await storage.remove(saved.key);
    throw e;
  }
  res.status(201).json({ ok: true, message: 'Payment proof received. We will verify it against our UPI account shortly.' });
});

r.post('/bookings/:id/cancel-request', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Please give a short reason').max(500) }), req.body);
  const b = await tx(async (c) => (await c.query(`SELECT * FROM fn_request_cancellation($1,$2,$3)`, [id, req.user.id, reason])).rows[0]);
  res.json({ ok: true, status: b.status, cancel_requested: b.cancel_requested });
});

export default r;
