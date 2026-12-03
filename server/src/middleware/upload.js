import multer from 'multer';
import { config } from '../config.js';

// Files are held in memory, type-checked by magic bytes in storage.save(), then written with a random name.
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 10, fields: 30 },
});

// Inspection photos/videos: written to a temp folder on disk (videos can be large), max 20 files × 150 MB.
import os from 'node:os';
export const uploadMedia = multer({
  storage: multer.diskStorage({ destination: os.tmpdir() }),
  limits: { fileSize: 150 * 1024 * 1024, files: 20, fields: 10 },
});
