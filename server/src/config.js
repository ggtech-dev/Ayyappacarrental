import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(here, '..');

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 5004),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5177').split(',').map((s) => s.trim()).filter(Boolean),
  appUrl: process.env.APP_URL || 'http://localhost:5177',
  db: {
    host: process.env.PGHOST || 'localhost',
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE || 'car_rental_database',
    user: process.env.PGUSER || 'car_rental',
    password: required('PGPASSWORD'),
    schema: process.env.PGSCHEMA || 'car_rental_database',
  },
  jwtSecret: required('JWT_ACCESS_SECRET'),
  accessTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshDays: Number(process.env.REFRESH_TOKEN_DAYS || 7),
  uploadDir: path.resolve(BACKEND_ROOT, process.env.UPLOAD_DIR || './uploads'),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 5) * 1024 * 1024,
  userDist: path.resolve(BACKEND_ROOT, '../user/dist'),
  adminDist: path.resolve(BACKEND_ROOT, '../admin/dist'),
};

if (config.isProd && config.jwtSecret.length < 32) {
  throw new Error('JWT_ACCESS_SECRET must be at least 32 characters in production.');
}
