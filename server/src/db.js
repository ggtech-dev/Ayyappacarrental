import pg from 'pg';
import { config } from './config.js';

// BIGINT ids fit safely in JS numbers for this application; NUMERIC money stays a string (exact).
pg.types.setTypeParser(20, (v) => parseInt(v, 10));
// ...and BIGINT[] (e.g. promotions.car_ids) as arrays of numbers, not strings
const parseTextArray = pg.types.getTypeParser(1016);
pg.types.setTypeParser(1016, (v) => parseTextArray(v).map((x) => (x === null ? null : parseInt(x, 10))));

export const pool = new pg.Pool({
  ...config.db,
  max: 10,
  options: `-c search_path=${config.db.schema},public -c timezone=Asia/Kolkata`,
});

pool.on('error', (err) => console.error('[db] idle client error', err.message));

export const query = (text, params) => pool.query(text, params);

/** Run fn(client) inside a transaction. */
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
