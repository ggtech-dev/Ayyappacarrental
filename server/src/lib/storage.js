// Storage abstraction. Local disk today; swap this module for S3/R2 later
// without touching routes. Keys look like "public/cars/<id>.jpg" or "private/documents/<id>.pdf".
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { badRequest } from './errors.js';

const TYPES = {
  'image/jpeg': { ext: '.jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: '.png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: '.webp', magic: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  'application/pdf': { ext: '.pdf', magic: (b) => b.subarray(0, 5).toString() === '%PDF-' },
  // videos: ISO base media (MP4 / iPhone MOV) and WebM (Android/Chrome recordings)
  'video/quicktime': { ext: '.mov', magic: (b) => b.subarray(4, 8).toString() === 'ftyp' && b.subarray(8, 10).toString() === 'qt' },
  'video/mp4': { ext: '.mp4', magic: (b) => b.subarray(4, 8).toString() === 'ftyp' && b.subarray(8, 10).toString() !== 'qt' },
  'video/webm': { ext: '.webm', magic: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
};

/** Detects the real file type from its bytes (never trusts the filename or browser MIME). */
export function sniff(buffer, allowed) {
  for (const mime of allowed) {
    if (TYPES[mime]?.magic(buffer)) return { mime, ext: TYPES[mime].ext };
  }
  return null;
}

function resolveKey(key) {
  const full = path.resolve(config.uploadDir, key);
  if (!full.startsWith(config.uploadDir + path.sep)) throw new Error('Invalid storage key');
  return full;
}

export const storage = {
  /** Saves a validated upload. visibility: 'public' | 'private'. Returns the storage key. */
  async save(file, { visibility, folder, allowed }) {
    if (!file?.buffer?.length) throw badRequest('Please choose a file to upload.');
    const t = sniff(file.buffer, allowed);
    if (!t) throw badRequest(`Unsupported file. Allowed: ${allowed.map((m) => TYPES[m].ext).join(', ')}`);
    const key = `${visibility}/${folder}/${Date.now()}-${crypto.randomBytes(12).toString('hex')}${t.ext}`;
    const full = resolveKey(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, file.buffer, { flag: 'wx' });
    return { key, mime: t.mime, size: file.buffer.length };
  },
  /** Same as save() but for a file multer already wrote to a temp path (large videos never sit in RAM). */
  async saveFromTemp(file, { visibility, folder, allowed }) {
    if (!file?.path || !file.size) throw badRequest('Please choose a file to upload.');
    const fh = await fs.open(file.path, 'r');
    const head = Buffer.alloc(16);
    try { await fh.read(head, 0, 16, 0); } finally { await fh.close(); }
    const t = sniff(head, allowed);
    if (!t) { await fs.unlink(file.path).catch(() => {}); throw badRequest(`Unsupported file "${file.originalname}". Use JPG, PNG, WebP, MP4, MOV or WebM.`); }
    const key = `${visibility}/${folder}/${Date.now()}-${crypto.randomBytes(12).toString('hex')}${t.ext}`;
    const full = resolveKey(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    try { await fs.rename(file.path, full); } catch {                 // different drive: copy then delete
      await fs.copyFile(file.path, full); await fs.unlink(file.path).catch(() => {});
    }
    return { key, mime: t.mime, size: file.size, kind: t.mime.startsWith('video/') ? 'video' : 'photo' };
  },
  fullPath(key) {
    const full = resolveKey(key);
    return fssync.existsSync(full) ? full : null;
  },
  async remove(key) {
    if (!key) return;
    await fs.unlink(resolveKey(key)).catch(() => {});
  },
  stream(key) {
    const full = resolveKey(key);
    if (!fssync.existsSync(full)) return null;
    return fssync.createReadStream(full);
  },
  publicUrl(key) {
    return key && key.startsWith('public/') ? `/uploads/${key}` : null;
  },
};

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'];
export const DOC_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
