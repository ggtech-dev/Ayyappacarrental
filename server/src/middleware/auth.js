import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../lib/errors.js';

export function signAccessToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.accessTtl });
}

/** Requires a valid access token. Re-checks the user in the DB so blocked users lose access immediately. */
export async function requireAuth(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw new HttpError(401, 'Please sign in to continue.');
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw new HttpError(401, 'Your session has expired. Please sign in again.');
    }
    const { rows } = await query(
      'SELECT id, full_name, email, phone, role, account_status, verification_status FROM users WHERE id = $1',
      [payload.sub],
    );
    const user = rows[0];
    if (!user || user.account_status !== 'active') throw new HttpError(401, 'Account not available.');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** Public routes: remembers who is signed in (req.userId) when a valid token is sent, never rejects. */
export function optionalUser(req, res, next) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) {
    try { req.userId = jwt.verify(h.slice(7), config.jwtSecret).sub; } catch { /* treat as a visitor */ }
  }
  next();
}

export const requireRole = (role) => (req, res, next) =>
  req.user?.role === role ? next() : next(new HttpError(403, 'You do not have permission for this action.'));

export const requireAdmin = [requireAuth, requireRole('admin')];
export const requireCustomer = [requireAuth, requireRole('customer')];
