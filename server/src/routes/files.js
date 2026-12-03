// Private files are streamed only after an authorization check. Their storage keys never leave the server.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { parse, notFound } from '../lib/errors.js';
import { storage } from '../lib/storage.js';
import { requireAuth } from '../middleware/auth.js';
import { verifyMedia } from '../lib/signed.js';

const r = Router();

// Inspection photos/videos: authorised by a short-lived signature issued only to the admin
// or the booking's customer. sendFile supports Range requests, so videos can be scrubbed.
r.get('/files/inspection/:id', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  if (!verifyMedia(id, req.query.exp, req.query.sig)) throw notFound('This link has expired. Refresh the page.');
  const { rows } = await query('SELECT file_key, mime_type FROM inspection_media WHERE id = $1', [id]);
  const full = rows[0] && storage.fullPath(rows[0].file_key);
  if (!full) throw notFound('File not found.');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type(rows[0].mime_type);
  res.sendFile(full, { acceptRanges: true, headers: { 'Content-Disposition': 'inline' } });
});

r.use('/files', requireAuth);

async function send(res, row, actor, kind) {
  if (!row) throw notFound('File not found.');
  const stream = storage.stream(row.file_key);
  if (!stream) throw notFound('File is missing from storage.');
  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (actor.role === 'admin') await query(`SELECT fn_audit($1,'file_viewed',$2,$3)`, [actor.id, kind, row.id]);
  stream.pipe(res);
}

r.get('/files/document/:id', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { rows } = await query(
    `SELECT id, file_key, mime_type, user_id FROM customer_documents WHERE id = $1`, [id]);
  const row = rows[0];
  if (row && req.user.role !== 'admin' && row.user_id !== req.user.id) throw notFound('File not found.');
  await send(res, row, req.user, 'customer_document');
});

r.get('/files/payment/:id', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { rows } = await query(
    `SELECT pe.id, pe.file_key, pe.mime_type, b.customer_id
       FROM payment_evidence pe JOIN bookings b ON b.id = pe.booking_id WHERE pe.id = $1`, [id]);
  const row = rows[0];
  if (row && req.user.role !== 'admin' && row.customer_id !== req.user.id) throw notFound('File not found.');
  await send(res, row, req.user, 'payment_evidence');
});

export default r;
