// Loads demo data: 9 sample cars with illustrated photos and sample prices,
// one demo customer and (if an admin exists) two sample bookings.
// The client edits/replaces all of this from the admin panel.
//   npm run seed:demo            (skips if cars already exist)
//   npm run seed:demo -- --force (adds demo data even if cars exist)
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, tx } from '../db.js';
import { BACKEND_ROOT, config } from '../config.js';

const CARS = [
  { slug: 'swift', name: 'Maruti Suzuki Swift', make: 'Maruti Suzuki', model: 'Swift', type: 'Hatchback', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '2 small bags', reg: 'TS02 EA 1101',
    feat: ['Air conditioning', 'Bluetooth music', 'Power windows', 'Rear parking sensors'], p: [150, 1200, 1800, 1600, 5000],
    desc: 'Easy-to-drive city hatchback with great mileage. Ideal for short trips and daily errands.' },
  { slug: 'dzire', name: 'Maruti Suzuki Dzire', make: 'Maruti Suzuki', model: 'Dzire', type: 'Sedan', seats: 5, trans: 'Manual', fuel: 'CNG', lug: '3 medium bags', reg: 'TS02 EB 2202',
    feat: ['Air conditioning', 'Power steering', 'Low running cost (CNG)'], p: [180, 1400, 2200, 2000, 8000],
    desc: 'Economical compact sedan with a big boot. Popular for outstation trips.' },
  { slug: 'santro', name: 'Hyundai Santro', make: 'Hyundai', model: 'Santro', type: 'Hatchback', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '2 small bags', reg: 'TS02 EC 3303',
    feat: ['Air conditioning', 'Tall-boy design, easy entry', 'Very easy to park'], p: [140, 1100, 1600, 1450, 5000],
    desc: 'Budget-friendly tall hatchback — comfortable for elders and simple to drive in traffic.' },
  { slug: 'i20', name: 'Hyundai i20', make: 'Hyundai', model: 'i20', type: 'Hatchback', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '2 medium bags', reg: 'TS02 ED 4404',
    feat: ['Air conditioning', 'Touchscreen with Android Auto', 'Rear camera'], p: [170, 1300, 2000, 1800, 7000],
    desc: 'Premium hatchback with a comfortable cabin and modern infotainment.' },
  { slug: 'creta', name: 'Hyundai Creta', make: 'Hyundai', model: 'Creta', type: 'SUV', seats: 5, trans: 'Automatic', fuel: 'Diesel', lug: '3 large bags', reg: 'TS02 EE 5505',
    feat: ['Panoramic sunroof', 'Ventilated seats', '360° camera', 'Cruise control'], p: [300, 2200, 3200, 2900, 10000],
    desc: 'Feature-rich automatic SUV with high seating and a smooth ride.' },
  { slug: 'bolero', name: 'Mahindra Bolero', make: 'Mahindra', model: 'Bolero', type: 'SUV', seats: 7, trans: 'Manual', fuel: 'Diesel', lug: '3 bags (rear seats folded)', reg: 'TS02 EF 6606',
    feat: ['7 seats', 'Tough suspension for village roads', 'High ground clearance'], p: [280, 2000, 3000, 2700, 10000],
    desc: 'Rugged, reliable 7-seater that handles any road — a favourite for family functions and temple trips.' },
  { slug: 'thar', name: 'Mahindra Thar', make: 'Mahindra', model: 'Thar', type: 'SUV', seats: 4, trans: 'Manual', fuel: 'Diesel', lug: '2 small bags', reg: 'TS02 EG 7707',
    feat: ['4x4 off-road', 'Hard top', 'Touchscreen', 'Adventure ready'], p: [400, 2800, 4000, 3600, 15000],
    desc: 'Iconic 4x4 for weekend adventures and photo-worthy road trips. Experienced drivers preferred.' },
  { slug: 'scorpio', name: 'Mahindra Scorpio-N', make: 'Mahindra', model: 'Scorpio-N', type: 'SUV', seats: 7, trans: 'Manual', fuel: 'Diesel', lug: '4 bags (3rd row folded)', reg: 'TS02 EH 8808',
    feat: ['7 seats', 'Touchscreen', 'Rear AC vents', 'Strong road presence'], p: [350, 2500, 3800, 3400, 15000],
    desc: 'Powerful 7-seater SUV built for long highway journeys and rough roads.' },
  { slug: 'innova', name: 'Toyota Innova Crysta', make: 'Toyota', model: 'Innova Crysta', type: 'MUV', seats: 7, trans: 'Manual', fuel: 'Diesel', lug: '4 large bags', reg: 'TS02 EJ 9909',
    feat: ['7 captain/bench seats', 'Rear AC', 'Very comfortable ride', 'Large boot'], p: [380, 2800, 4200, 3800, 15000],
    desc: 'The most trusted family and pilgrimage vehicle — roomy, reliable and comfortable.' },
  { slug: 'ertiga', name: 'Maruti Suzuki Ertiga', make: 'Maruti Suzuki', model: 'Ertiga', type: 'MUV', seats: 7, trans: 'Manual', fuel: 'Petrol', lug: '3 medium bags', reg: 'TS02 EK 1010',
    feat: ['7 seats', 'Rear AC vents', 'Good mileage'], p: [250, 1900, 2900, 2600, 10000],
    desc: 'Affordable 7-seater for families, with good mileage and easy handling.' },
];

const force = process.argv.includes('--force');
const imgSrc = path.join(BACKEND_ROOT, 'seed/images');
const rnd = () => crypto.randomBytes(10).toString('hex');

async function copyToStorage(src, folder) {
  const key = `public/${folder}/${Date.now()}-${rnd()}${path.extname(src)}`;
  const dest = path.join(config.uploadDir, key);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.copyFile(src, dest);
  return key;
}

async function samplePrivateFile(label, folder = 'documents') {
  // tiny valid PDF that clearly says SAMPLE — no real identity data
  const text = `SAMPLE ${label} - DEMO DATA ONLY`;
  const content = `BT /F1 18 Tf 40 760 Td (${text}) Tj ET`;
  const pdf = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n` +
    `3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n` +
    `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n` +
    `trailer<</Root 1 0 R>>\n%%EOF`;
  const key = `private/${folder}/${Date.now()}-${rnd()}.pdf`;
  const dest = path.join(config.uploadDir, key);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, pdf);
  return { key, size: pdf.length };
}

try {
  const existing = (await pool.query('SELECT count(*)::int n FROM cars')).rows[0].n;
  if (existing && !force) {
    console.log(`Cars already exist (${existing}). Nothing seeded. Use "npm run seed:demo -- --force" to add demo cars anyway.`);
    process.exit(0);
  }
  const carIds = {};
  await tx(async (c) => {
    let order = 1;
    for (const car of CARS) {
      const id = (await c.query(
        `INSERT INTO cars (name, make, model, vehicle_type, registration_no, seats, transmission, fuel_type, luggage_capacity, description, features, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [car.name, car.make, car.model, car.type, force ? null : car.reg, car.seats, car.trans, car.fuel, car.lug, car.desc, car.feat, order++],
      )).rows[0].id;
      const [h, hd, d, md, dep] = car.p;
      await c.query(`INSERT INTO car_pricing (car_id, hourly_rate, half_day_rate, daily_rate, multi_day_rate, multi_day_min_days, deposit_amount)
                     VALUES ($1,$2,$3,$4,$5,3,$6)`, [id, h, hd, d, md, dep]);
      // uses every image named <slug>_1, <slug>_2, ... (.jpg/.jpeg/.png/.webp) in seed/images
      const files = (await fs.readdir(imgSrc))
        .filter((f) => new RegExp(`^${car.slug}_\\d+\\.(jpe?g|png|webp)$`, 'i').test(f)).sort();
      let n = 1;
      for (const f of files) {
        const key = await copyToStorage(path.join(imgSrc, f), 'cars');
        await c.query('INSERT INTO car_images (car_id, file_key, sort_order) VALUES ($1,$2,$3)', [id, key, n++]);
      }
      carIds[car.slug] = id;
    }
  });
  console.log(`✓ ${CARS.length} demo cars with photos and prices added (Swift, Dzire, Santro, i20, Creta, Bolero, Thar, Scorpio-N, Innova, Ertiga)`);

  // demo customer (approved) with clearly-marked sample documents
  const demoPhone = '9000000001';
  let customer = (await pool.query('SELECT id FROM users WHERE phone=$1', [demoPhone])).rows[0];
  let demoPassword = null;
  if (!customer) {
    demoPassword = 'Demo' + crypto.randomInt(100000, 999999) + 'x';
    customer = (await pool.query(
      `INSERT INTO users (username, full_name, phone, email, date_of_birth, password_hash)
       VALUES ('democustomer', 'Demo Customer', $1, 'demo.customer@example.com', '1995-01-15', $2) RETURNING id`,
      [demoPhone, await bcrypt.hash(demoPassword, 12)])).rows[0];
    for (const t of ['aadhaar', 'driving_licence', 'pan']) {
      const f = await samplePrivateFile(t.toUpperCase());
      await pool.query(`INSERT INTO customer_documents (user_id, doc_type, file_key, original_name, mime_type, size_bytes, status, reviewed_at)
                        VALUES ($1,$2,$3,$4,'application/pdf',$5,'approved', now())`, [customer.id, t, f.key, `sample-${t}.pdf`, f.size]);
    }
    await pool.query('SELECT fn_refresh_verification($1)', [customer.id]);
    console.log(`✓ Demo customer: username democustomer  password ${demoPassword}  (mobile ${demoPhone}, DOB 1995-01-15, verified)`);
  }

  const admin = (await pool.query(`SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1`)).rows[0];
  if (!admin) {
    console.log('ℹ No admin account yet, so sample bookings were skipped (cars and demo customer were added). This is fine.');
  } else if (carIds.innova) {
    await tx(async (c) => {
      // upcoming confirmed booking (goes through the real booking + payment functions)
      const pickup = new Date(Date.now() + 3 * 86400000); pickup.setUTCHours(4, 30, 0, 0);
      const ret = new Date(pickup.getTime() + 2 * 86400000);
      const terms = (await c.query('SELECT id FROM terms_versions WHERE is_current')).rows[0].id;
      const b = (await c.query('SELECT * FROM fn_create_booking($1,$2,$3,$4,$5,$6,$7)',
        [customer.id, carIds.innova, pickup.toISOString(), ret.toISOString(), 'daily', 'Family trip to Vemulawada (demo)', terms])).rows[0];
      const proof = await samplePrivateFile('PAYMENT SCREENSHOT', 'payments');
      const ev = (await c.query(`INSERT INTO payment_evidence (booking_id, uploaded_by, file_key, mime_type, upi_reference, claimed_amount, paid_at)
                                 VALUES ($1,$2,$5,'application/pdf',$3,$4, now()) RETURNING id`,
        [b.id, customer.id, 'DEMO' + crypto.randomInt(10000000, 99999999), b.advance_amount, proof.key])).rows[0].id;
      await c.query(`SELECT fn_change_booking_status($1,'payment_under_review',$2,'Payment proof uploaded (demo)')`, [b.id, customer.id]);
      await c.query(`SELECT fn_review_payment($1,$2,'verified',$3,'Demo: matched with UPI statement')`, [ev, admin.id, b.advance_amount]);

      // past completed booking (historical sample)
      const start = new Date(Date.now() - 10 * 86400000);
      const end = new Date(start.getTime() + 86400000);
      const snap = { formula: '1 day × ₹1800.00 = ₹1800.00', rate_plan: 'daily', units: 1, unit_rate: 1800, demo: true,
        line_items: [{ label: 'Rental charge', amount: 1800, type: 'rental', detail: '1 day × ₹1800.00 = ₹1800.00' }] };
      const old = (await c.query(
        `INSERT INTO bookings (booking_ref, customer_id, car_id, pickup_at, return_at, actual_return_at, rate_plan, price_snapshot,
                               rental_amount, advance_amount, deposit_amount, amount_paid, status, created_at)
         VALUES ('AYR' || to_char(now(),'YYMM') || nextval('booking_ref_seq'), $1,$2,$3,$4,$4,'daily',$5,1800,500,5000,1800,'completed',$3)
         RETURNING id`, [customer.id, carIds.swift, start.toISOString(), end.toISOString(), snap])).rows[0].id;
      await c.query(`INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, reason, created_at) VALUES
        ($1,NULL,'requested',$2,'Demo history',$4), ($1,'returned','completed',$3,'Demo history',$5)`,
        [old, customer.id, admin.id, start.toISOString(), end.toISOString()]);
      await c.query(`INSERT INTO payments (booking_id, kind, amount, method, reference, recorded_by, created_at) VALUES
        ($1,'advance',500,'upi','DEMO-ADV',$2,$3), ($1,'balance',1300,'cash',NULL,$2,$4)`, [old, admin.id, start.toISOString(), end.toISOString()]);
      await c.query(`INSERT INTO deposit_ledger (booking_id, entry_type, amount, method, reason, recorded_by, created_at) VALUES
        ($1,'received',5000,'cash','Collected at pickup (demo)',$2,$3), ($1,'refund',5000,'upi','Returned without damage (demo)',$2,$4)`,
        [old, admin.id, start.toISOString(), end.toISOString()]);
    });
    console.log('✓ 2 sample bookings added (one upcoming confirmed, one completed)');
  }
  console.log('\nDone. Replace demo cars, photos and prices from Admin → Cars.');
} catch (e) {
  console.error('✗ Seed failed:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
