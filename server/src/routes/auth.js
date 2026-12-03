import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { query, tx } from '../db.js';
import { config } from '../config.js';
import { parse, HttpError, badRequest } from '../lib/errors.js';
import { signAccessToken, requireAuth } from '../middleware/auth.js';

const r = Router();
const COOKIE = 'ayr_rt';
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Only failed attempts count: many customers on Jio/Airtel share one public IP (carrier NAT),
// so counting successful sign-ins would lock real people out; password guessing is still capped.
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { ok: false, error: { message: 'Too many attempts. Please wait 15 minutes and try again.' } } });

const password = z.string().min(8, 'At least 8 characters').max(72)
  .regex(/[A-Za-z]/, 'Include a letter').regex(/[0-9]/, 'Include a number');
const phone = z.string().trim().regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number');
const username = z.string().trim().toLowerCase()
  .regex(/^[a-z0-9_.]{4,30}$/, '4–30 characters: letters, numbers, dot or underscore');
const dob = z.string().date('Enter your date of birth').refine((d) => {
  const age = (Date.now() - new Date(d + 'T00:00:00+05:30')) / (365.25 * 86400000);
  return age >= 18 && age <= 100;
}, 'You must be at least 18 years old');

const publicUser = (u) => ({
  id: u.id, username: u.username, full_name: u.full_name, email: u.email, phone: u.phone, role: u.role,
  verification_status: u.verification_status,
});

async function issueSession(res, user) {
  const raw = crypto.randomBytes(48).toString('hex');
  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`,
    [user.id, sha(raw), config.refreshDays],
  );
  res.cookie(COOKIE, raw, {
    httpOnly: true, sameSite: 'strict', secure: config.isProd, path: '/api/auth',
    maxAge: config.refreshDays * 86400000,
  });
  return { access_token: signAccessToken(user), user: publicUser(user) };
}

r.post('/register', authLimiter, async (req, res) => {
  const b = parse(z.object({
    full_name: z.string().trim().min(2, 'Enter your full name').max(120),
    username,
    email: z.string().trim().toLowerCase().email('Enter a valid email').max(160).optional().or(z.literal('')),
    phone,
    date_of_birth: dob,
    password,
  }), req.body);
  const hash = await bcrypt.hash(b.password, 12);
  const phoneNorm = b.phone.replace(/^\+91/, '');
  const { rows } = await query(
    `INSERT INTO users (username, full_name, email, phone, date_of_birth, password_hash)
     VALUES ($1, $2, NULLIF($3,''), $4, $5, $6) RETURNING *`,
    [b.username, b.full_name, b.email || '', phoneNorm, b.date_of_birth, hash],
  ).catch((e) => {
    if (e.code === '23505') {
      const field = /username/.test(e.constraint || e.detail || '') ? 'username'
        : /phone/.test(e.constraint || e.detail || '') ? 'phone' : 'email';
      throw new HttpError(409, field === 'username' ? 'This username is taken. Please choose another.'
        : `An account with this ${field} already exists. Please sign in.`, { [field]: 'Already registered' });
    }
    throw e;
  });
  await query(`SELECT fn_audit($1,'register','user',$1,NULL,$2)`, [rows[0].id, req.ip]);
  res.status(201).json({ ok: true, ...(await issueSession(res, rows[0])) });
});

r.post('/login', authLimiter, async (req, res) => {
  const b = parse(z.object({ identifier: z.string().trim().min(3), password: z.string().min(1) }), req.body);
  const id = b.identifier.toLowerCase().replace(/^\+91/, '');
  const { rows } = await query(
    `SELECT * FROM users WHERE username = $1 OR phone = $1 OR lower(email) = $1
      ORDER BY (username = $1) DESC LIMIT 1`, [id],
  );
  const u = rows[0];
  // compare against a dummy hash when user is missing to keep timing similar
  const ok = await bcrypt.compare(b.password, u?.password_hash || DUMMY_HASH);
  if (!u || !ok) throw new HttpError(401, 'Incorrect username or password.');
  if (u.account_status !== 'active') throw new HttpError(403, 'This account is blocked. Please contact support.');
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [u.id]);
  await query(`SELECT fn_audit($1,'login','user',$1,NULL,$2)`, [u.id, req.ip]);
  res.json({ ok: true, ...(await issueSession(res, u)) });
});

// rotates the refresh token on every use
r.post('/refresh', async (req, res) => {
  const raw = req.cookies?.[COOKIE];
  if (!raw) throw new HttpError(401, 'Not signed in.');
  const result = await tx(async (c) => {
    const { rows } = await c.query(
      `UPDATE refresh_tokens SET revoked_at = now()
        WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now() RETURNING user_id`, [sha(raw)],
    );
    if (!rows[0]) return null;
    const u = (await c.query(`SELECT * FROM users WHERE id = $1 AND account_status = 'active'`, [rows[0].user_id])).rows[0];
    return u || null;
  });
  if (!result) {
    res.clearCookie(COOKIE, { path: '/api/auth' });
    throw new HttpError(401, 'Session expired. Please sign in again.');
  }
  res.json({ ok: true, ...(await issueSession(res, result)) });
});

r.post('/logout', async (req, res) => {
  const raw = req.cookies?.[COOKIE];
  if (raw) await query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1', [sha(raw)]);
  res.clearCookie(COOKIE, { path: '/api/auth' });
  res.json({ ok: true });
});

r.get('/me', requireAuth, (req, res) => res.json({ ok: true, user: publicUser(req.user) }));

// Forgot password: mobile number + date of birth must match, then a new password is set.
// Wrong attempts are counted per account in PostgreSQL (5 wrong = locked 30 min) on top of the IP rate limit.
r.post('/reset-password', authLimiter, async (req, res) => {
  const b = parse(z.object({
    phone, date_of_birth: z.string().date('Enter your date of birth'), password,
    confirm_password: z.string(),
  }).refine((v) => v.password === v.confirm_password, { message: 'Passwords do not match', path: ['confirm_password'] }), req.body);
  const hash = await bcrypt.hash(b.password, 12);
  const { rows } = await query('SELECT fn_reset_password_by_dob($1,$2,$3,$4) AS r', [b.phone, b.date_of_birth, hash, req.ip]);
  if (rows[0].r !== 'ok') {
    throw new HttpError(400, 'Mobile number and date of birth do not match our records.',
      { date_of_birth: 'Does not match' });
  }
  res.clearCookie(COOKIE, { path: '/api/auth' });
  res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
});

export default r;
