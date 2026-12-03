// Applies pending database migrations. Safe to run repeatedly.
import { pool } from '../db.js';
import { runMigrations } from '../lib/migrations.js';

try {
  const applied = await runMigrations(pool);
  console.log(applied.length ? `\n${applied.length} migration(s) applied.` : '✓ Database is up to date.');
} catch (e) {
  console.error('✗', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
