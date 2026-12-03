// Creates (or resets) an admin account. No default password is ever shipped.
//   npm run create-admin
//   or non-interactive: npm run create-admin -- --name "Owner" --username owner --phone 9876543210 --dob 1990-05-20 --email owner@example.com --password "S3cure-pass"
import readline from 'node:readline/promises';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) =>
  (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (k, q) => args[k] ?? (await rl.question(q)).trim();

try {
  const name = await ask('name', 'Admin full name: ');
  const username = (await ask('username', 'Admin username (4-30 letters/numbers): ')).toLowerCase();
  const phone = (await ask('phone', 'Admin mobile (10 digits): ')).replace(/^\+91/, '');
  const dob = await ask('dob', 'Date of birth YYYY-MM-DD (used for forgot password): ');
  const email = (await ask('email', 'Admin email (optional): ')).toLowerCase();
  const password = await ask('password', 'Password (min 10 chars, letters + numbers): ');
  if (!name || !/^[6-9]\d{9}$/.test(phone)) throw new Error('Enter a name and a valid 10-digit mobile number.');
  if (!/^[a-z0-9_.]{4,30}$/.test(username)) throw new Error('Username: 4-30 characters, letters, numbers, dot or underscore.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new Error('Date of birth must look like 1990-05-20.');
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new Error('Password too weak.');
  const hash = await bcrypt.hash(password, 12);
  const existing = (await pool.query('SELECT id FROM users WHERE phone=$1 OR (lower(email)=$2 AND $2<>\'\') OR username=$3 ORDER BY (phone=$1) DESC LIMIT 1', [phone, email, username])).rows[0];
  if (existing) {
    await pool.query(`UPDATE users SET full_name=$1, role='admin', password_hash=$2, account_status='active',
                      verification_status='approved', email=NULLIF($3,''), username=$5, date_of_birth=$6, phone=$7,
                      reset_fail_count=0, reset_locked_until=NULL WHERE id=$4`, [name, hash, email, existing.id, username, dob, phone]);
    console.log(`\n✓ Account #${existing.id} is now admin "${username}" with the new password.`);
  } else {
    const { rows } = await pool.query(
      `INSERT INTO users (full_name, phone, email, password_hash, role, verification_status, username, date_of_birth)
       VALUES ($1,$2,NULLIF($3,''),$4,'admin','approved',$5,$6) RETURNING id`, [name, phone, email, hash, username, dob]);
    console.log(`\n✓ Admin created (id ${rows[0].id}). Sign in at /login with username "${username}".`);
  }
} catch (e) {
  console.error('✗', e.message);
  process.exitCode = 1;
} finally {
  rl.close();
  await pool.end();
}
