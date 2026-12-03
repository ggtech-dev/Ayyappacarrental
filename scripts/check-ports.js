// Checks that this project's ports are free before starting, so it never
// collides with other projects on the same laptop.
//   node scripts/check-ports.js         -> checks server + user + admin, and that PostgreSQL is reachable
//   node scripts/check-ports.js server  -> API server only (+ PostgreSQL)
//   node scripts/check-ports.js user    -> customer website only
//   node scripts/check-ports.js admin   -> admin panel only
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readEnv = (file) => {
  try {
    return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
  } catch { return {}; }
};
const be = readEnv(path.join(root, 'server/.env'));
const fe = readEnv(path.join(root, 'user/.env'));
const ad = readEnv(path.join(root, 'admin/.env'));
const BACKEND = Number(be.PORT || 5004);
const USER = Number(fe.VITE_DEV_PORT || 5177);
const ADMIN = Number(ad.VITE_DEV_PORT || 5178);
const PG = Number(be.PGPORT || 5432);
const PGHOST = be.PGHOST || 'localhost';

const canConnect = (port, host) => new Promise((res) => {
  const s = net.connect({ port, host });
  s.setTimeout(800);
  s.once('connect', () => { s.destroy(); res(true); });
  s.once('timeout', () => { s.destroy(); res(false); });
  s.once('error', () => res(false));
});
const canListen = (port) => new Promise((res) => {
  const srv = net.createServer().once('error', () => res(false)).once('listening', () => srv.close(() => res(true)));
  srv.listen(port, '0.0.0.0');
});
const isFree = async (port) => !(await canConnect(port, '127.0.0.1')) && !(await canConnect(port, '::1')) && (await canListen(port));

const mode = process.argv[2] || 'all';
let failed = false;
const check = async (label, port, envHint) => {
  if (await isFree(port)) console.log(`  ✓ ${label} port ${port} is free`);
  else { failed = true; console.error(`  ✗ ${label} port ${port} is BUSY (used by another project). Change ${envHint} and try again.`); }
};

console.log('Ayyappa Car Rental — port check');
if (mode === 'all' || mode === 'server') await check('API server', BACKEND, 'PORT in server/.env (and VITE_API_PORT in user/.env and admin/.env)');
if (mode === 'all' || mode === 'user') await check('Customer website', USER, 'VITE_DEV_PORT in user/.env');
if (mode === 'all' || mode === 'admin') await check('Admin panel', ADMIN, 'VITE_DEV_PORT in admin/.env');
if (mode === 'all' || mode === 'server') {
  if (await canConnect(PG, PGHOST === 'localhost' ? '127.0.0.1' : PGHOST)) console.log(`  ✓ PostgreSQL reachable on ${PGHOST}:${PG}`);
  else { failed = true; console.error(`  ✗ PostgreSQL not reachable on ${PGHOST}:${PG}. Start the PostgreSQL service.`); }
}
if (failed) process.exit(1);
