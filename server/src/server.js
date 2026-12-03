import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config.js';
import { pool, query } from './db.js';
import { errorHandler } from './lib/errors.js';
import { runMigrations } from './lib/migrations.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import customerRoutes from './routes/customer.js';
import adminRoutes from './routes/admin.js';
import fileRoutes from './routes/files.js';

const app = express();
app.set('trust proxy', 1);           // behind Nginx in production
app.disable('x-powered-by');

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-site' },
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'img-src': ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
      'frame-src': ["'self'", 'https://www.openstreetmap.org'],
      'object-src': ["'self'", 'blob:'],
    },
  },
}));
app.use(cors({ origin: config.corsOrigins, credentials: true }));
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());

app.get('/api/health', async (req, res) => {
  await query('SELECT 1');
  res.json({ ok: true, service: 'ayyappa-car-rental', time: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api', publicRoutes);
app.use('/api', fileRoutes);
app.use('/api', customerRoutes);
app.use('/api', adminRoutes);
app.use('/api', (req, res) => res.status(404).json({ ok: false, error: { message: 'API route not found.' } }));

// Only the PUBLIC part of the upload folder is served statically. Private files go through /api/files/*.
app.use('/uploads/public', express.static(path.join(config.uploadDir, 'public'), {
  maxAge: '7d', fallthrough: false, index: false, dotfiles: 'deny',
}));

// Production: serve the built sites from the same port.
//   admin.<domain>  (or admin.localhost) -> admin/dist   (admin panel)
//   everything else                      -> user/dist    (customer website + PWA)
const isAdminHost = (req) => req.hostname.startsWith('admin.');
function serveSite(dist, when) {
  if (!fs.existsSync(path.join(dist, 'index.html'))) return;
  const files = express.static(dist, {
    index: false,
    setHeaders: (res, file) => {
      if (/sw\.js$|manifest\.webmanifest$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    },
  });
  app.use((req, res, next) => (when(req) ? files(req, res, next) : next()));
  app.use((req, res, next) => {
    if (!when(req) || req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}
serveSite(config.adminDist, isAdminHost);
// /admin on the customer domain goes to the admin sub-domain
app.get(/^\/admin(\/.*)?$/, (req, res, next) => {
  if (isAdminHost(req) || !config.isProd) return next();
  const host = req.get('host').replace(/^www\./, '');
  res.redirect(302, `${req.protocol}://admin.${host}${req.originalUrl}`);
});
serveSite(config.userDist, (req) => !isAdminHost(req));

app.use(errorHandler(config.isProd));

// release unpaid holds every 5 minutes
setInterval(() => query('SELECT fn_expire_holds()').catch((e) => console.error('[holds]', e.message)), 5 * 60 * 1000).unref();

// Bring the database up to date before accepting requests (set AUTO_MIGRATE=false to manage it manually).
if (process.env.AUTO_MIGRATE !== 'false') {
  try {
    await runMigrations(pool);
  } catch (e) {
    console.error(`\n✗ ${e.message}\nThe API did not start. Fix the problem above, then save any file or restart.\n`);
    process.exit(1);
  }
}

// Production: listen on the loopback only, so the API is reachable just through Nginx (HTTPS, real client IP
// for rate limits). Without this a directly exposed :5004 lets anyone fake X-Forwarded-For and skip the limits.
// Set HOST=0.0.0.0 in server/.env only if you really need direct access.
const host = process.env.HOST || (config.isProd ? '127.0.0.1' : undefined);
const server = app.listen(config.port, host, () => {
  console.log(`Ayyappa Car Rental API running on http://${host || 'localhost'}:${config.port} (${config.env})`);
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\nPort ${config.port} is already in use by another project. Set a free PORT in server/.env and try again.\n`);
    process.exit(1);
  }
  throw e;
});

const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
