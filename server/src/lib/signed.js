// Short-lived signed links for private inspection photos/videos, so <img> and <video>
// (which cannot send an Authorization header) can load them — and video seeking works.
import crypto from 'node:crypto';
import { config } from '../config.js';

const TTL_SECONDS = 2 * 60 * 60;
const mac = (kind, id, exp) => crypto.createHmac('sha256', config.jwtSecret).update(`${kind}:${id}:${exp}`).digest('base64url');

export function signedMediaUrl(id) {
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  return `/api/files/inspection/${id}?exp=${exp}&sig=${mac('inspection', id, exp)}`;
}

export function verifyMedia(id, exp, sig) {
  const e = Number(exp);
  if (!sig || !Number.isFinite(e) || e < Date.now() / 1000) return false;
  const a = Buffer.from(mac('inspection', id, e));
  const b = Buffer.from(String(sig));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
