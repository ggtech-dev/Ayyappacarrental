// Applies database/migrations/*.sql in order, once each, inside a transaction per file.
// Used by `npm run migrate` and automatically when the API starts (AUTO_MIGRATE=true, the default).
import fs from 'node:fs';
import path from 'node:path';
import { BACKEND_ROOT, config } from '../config.js';

export async function runMigrations(pool, log = console.log) {
  const dir = path.resolve(BACKEND_ROOT, '../database/migrations');
  const client = await pool.connect();
  const applied = [];
  try {
    await client.query('SELECT pg_advisory_lock(728114)');          // never two migrators at once
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${config.db.schema}`);
    await client.query(`CREATE TABLE IF NOT EXISTS ${config.db.schema}.schema_migrations (
      filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const done = new Set((await client.query(`SELECT filename FROM ${config.db.schema}.schema_migrations`)).rows.map((r) => r.filename));
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await client.query('BEGIN');
      try {
        await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
        await client.query(`INSERT INTO ${config.db.schema}.schema_migrations (filename) VALUES ($1)`, [f]);
        await client.query('COMMIT');
        applied.push(f);
        log(`✓ migration ${f} applied`);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${f} failed: ${e.message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(728114)').catch(() => {});
    client.release();
  }
  return applied;
}
