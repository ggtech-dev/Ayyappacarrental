// Imports car photos from a folder and REPLACES the photos of the matching cars.
// Matching is by file name, e.g. "thar.jpg", "Mahindra Thar 2.png", "swift_front.webp", "dizire.jpg".
//
//   npm run import-photos -- "C:\Users\Goutham\Desktop\phph\photos"
//   npm run import-photos -- "C:\path\to\photos" --dry-run     (only shows what would happen)
//   npm run import-photos -- "C:\path\to\photos" --append      (keeps existing photos, adds these after them)
//
// At the end it prints: cars updated, cars still WITHOUT a real photo, and files that matched no car.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pool, tx } from '../db.js';
import { config } from '../config.js';
import { sniff, IMAGE_TYPES, storage } from '../lib/storage.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const append = args.includes('--append');
const folder = args.find((a) => !a.startsWith('--'));
if (!folder) {
  console.error('Usage: npm run import-photos -- "C:\\path\\to\\photos" [--dry-run] [--append]');
  process.exit(1);
}

// extra spellings people use for the demo models (more specific first)
const ALIASES = {
  dzire: ['dzire', 'dizire', 'dezire', 'desire', 'swiftdzire'],
  scorpio: ['scorpio', 'scorpion', 'scorpion'],
  innova: ['innova', 'crysta', 'inova'],
  ertiga: ['ertiga', 'ertica', 'artiga'],
  santro: ['santro', 'santo', 'sanrro', 'sentro', 'santroold'],
  i20: ['i20', 'i 20', 'i-20', 'hyundaiai', 'hyundaii20'],
  creta: ['creta', 'kreta'],
  bolero: ['bolero', 'bolaro', 'bolerio'],
  thar: ['thar'],
  swift: ['swift', 'swfit'],
};
// Models that are not in the fleet yet: a matching photo ADDS the car (sample prices, editable in Admin → Cars)
const NEW_MODELS = [
  { aliases: ['brezza', 'breeza', 'breza', 'vitarabrezza'], name: 'Maruti Suzuki Brezza', make: 'Maruti Suzuki', model: 'Brezza',
    type: 'SUV', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '3 medium bags', feat: ['Air conditioning', 'Touchscreen', 'Rear camera', 'High seating'],
    desc: 'Compact SUV with a high driving position — comfortable in the city and on highways.', p: [260, 1900, 2800, 2500, 10000] },
  { aliases: ['xuv700', 'xuv7oo', 'mahindraxuv'], name: 'Mahindra XUV700', make: 'Mahindra', model: 'XUV700',
    type: 'SUV', seats: 7, trans: 'Automatic', fuel: 'Diesel', lug: '4 bags (3rd row folded)', feat: ['7 seats', 'Panoramic sunroof', 'ADAS safety features', 'Large touchscreen'],
    desc: 'Premium 7-seater SUV with lots of space and comfort for long family trips.', p: [450, 3200, 4800, 4300, 15000] },
  { aliases: ['baleno'], name: 'Maruti Suzuki Baleno', make: 'Maruti Suzuki', model: 'Baleno',
    type: 'Hatchback', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '2 medium bags', feat: ['Air conditioning', 'Touchscreen with Android Auto / CarPlay', 'Rear camera', 'Good mileage'],
    desc: 'Roomy premium hatchback — light to drive in city traffic and easy on fuel.', p: [170, 1300, 2000, 1800, 7000] },
  { aliases: ['punch', 'tatapunch'], name: 'Tata Punch', make: 'Tata', model: 'Punch',
    type: 'SUV', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '2 medium bags', feat: ['Air conditioning', 'Touchscreen', 'High ground clearance', '5-star safety rating'],
    desc: 'Compact micro SUV with high seating — easy to park and handles rough roads well.', p: [160, 1250, 1900, 1700, 6000] },
  { aliases: ['venue', 'hyundaivenue'], name: 'Hyundai Venue', make: 'Hyundai', model: 'Venue',
    type: 'SUV', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '3 medium bags', feat: ['Air conditioning', 'Touchscreen', 'Rear camera', 'Sunroof'],
    desc: 'Stylish compact SUV — comfortable for city drives and weekend trips.', p: [240, 1800, 2700, 2400, 10000] },
  { aliases: ['nexon', 'tatanexon'], name: 'Tata Nexon', make: 'Tata', model: 'Nexon',
    type: 'SUV', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '3 medium bags', feat: ['Air conditioning', 'Touchscreen', 'Rear camera', '5-star safety rating'],
    desc: 'Safe and solid compact SUV with a smooth ride on highways.', p: [250, 1850, 2800, 2500, 10000] },
  { aliases: ['seltos', 'kiaseltos'], name: 'Kia Seltos', make: 'Kia', model: 'Seltos',
    type: 'SUV', seats: 5, trans: 'Automatic', fuel: 'Diesel', lug: '3 large bags', feat: ['Automatic gearbox', 'Sunroof', 'Ventilated seats', 'Large touchscreen'],
    desc: 'Feature-rich automatic SUV — relaxed driving in traffic and on long highway runs.', p: [300, 2200, 3300, 3000, 10000] },
  { aliases: ['carens', 'kiacarens'], name: 'Kia Carens', make: 'Kia', model: 'Carens',
    type: 'MUV', seats: 7, trans: 'Manual', fuel: 'Petrol', lug: '3 bags (3rd row folded)', feat: ['7 seats', 'Rear AC vents', 'Touchscreen', 'Rear camera'],
    desc: 'Comfortable 7-seater family car with a smooth ride and roomy third row.', p: [280, 2100, 3200, 2900, 10000] },
  { aliases: ['hondacity', 'city'], name: 'Honda City', make: 'Honda', model: 'City',
    type: 'Sedan', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '3 large bags (big boot)', feat: ['Air conditioning', 'Touchscreen', 'Rear camera', 'Spacious rear seat'],
    desc: 'Premium sedan with a big boot and a quiet, comfortable cabin for long trips.', p: [230, 1800, 2700, 2400, 10000] },
  { aliases: ['fortuner', 'toyotafortuner'], name: 'Toyota Fortuner', make: 'Toyota', model: 'Fortuner',
    type: 'SUV', seats: 7, trans: 'Automatic', fuel: 'Diesel', lug: '4 bags (3rd row folded)', feat: ['7 seats', 'Automatic gearbox', 'Powerful diesel engine', 'Leather seats'],
    desc: 'Premium full-size 7-seater SUV — strong, comfortable and great for ghat roads.', p: [600, 4200, 6500, 5900, 25000] },
  { aliases: ['wagonr', 'wagon r', 'wagnor', 'wagan'], name: 'Maruti Suzuki WagonR', make: 'Maruti Suzuki', model: 'WagonR',
    type: 'Hatchback', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '2 medium bags', feat: ['Air conditioning', 'Tall roomy cabin', 'Very good mileage', 'Easy to park'],
    desc: 'Our most affordable car — tall, roomy hatchback that is easy on fuel in city traffic.', p: [130, 1000, 1500, 1350, 5000] },
  { aliases: ['fronx', 'fronks'], name: 'Maruti Suzuki Fronx', make: 'Maruti Suzuki', model: 'Fronx',
    type: 'SUV', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '2 medium bags', feat: ['Air conditioning', 'Touchscreen with Android Auto / CarPlay', 'Rear camera', 'High seating'],
    desc: 'Stylish compact crossover — hatchback-easy to drive with SUV looks and seating.', p: [200, 1500, 2300, 2100, 8000] },
  { aliases: ['sonet', 'kiasonet'], name: 'Kia Sonet', make: 'Kia', model: 'Sonet',
    type: 'SUV', seats: 5, trans: 'Manual', fuel: 'Petrol', lug: '3 medium bags', feat: ['Air conditioning', 'Touchscreen', 'Rear camera', 'Sunroof'],
    desc: 'Feature-packed compact SUV — comfortable for city drives and weekend getaways.', p: [240, 1800, 2700, 2400, 10000] },
  { aliases: ['verna', 'hyundaiverna'], name: 'Hyundai Verna', make: 'Hyundai', model: 'Verna',
    type: 'Sedan', seats: 5, trans: 'Automatic', fuel: 'Petrol', lug: '3 large bags (big boot)', feat: ['Automatic gearbox', 'Sunroof', 'Ventilated seats', 'Large touchscreen'],
    desc: 'Modern automatic sedan — smooth and quiet on highways, relaxed in city traffic.', p: [270, 2000, 3000, 2700, 10000] },
  { aliases: ['nexonev', 'nexon ev', 'tatanexonev'], name: 'Tata Nexon EV', make: 'Tata', model: 'Nexon EV',
    type: 'SUV', seats: 5, trans: 'Automatic', fuel: 'Electric', lug: '3 medium bags', feat: ['Electric — no fuel cost', 'About 300 km real-world range', 'Fast charging', '5-star safety rating'],
    desc: 'Electric SUV — silent, smooth and no petrol bills. Best for city use and short trips.', p: [280, 2100, 3200, 2900, 12000] },
  { aliases: ['hycross', 'innovahycross', 'hicross'], name: 'Toyota Innova Hycross', make: 'Toyota', model: 'Innova Hycross',
    type: 'MUV', seats: 7, trans: 'Automatic', fuel: 'Hybrid', lug: '4 bags (3rd row folded)', feat: ['7 seats', 'Strong hybrid — excellent mileage', 'Automatic gearbox', 'Captain seats / rear AC'],
    desc: 'Premium hybrid 7-seater — very comfortable for family trips and Sabarimala / temple tours.', p: [500, 3500, 5200, 4700, 20000] },
];
const BRAND_WORDS = new Set(['maruti', 'suzuki', 'hyundai', 'mahindra', 'toyota', 'tata', 'honda', 'kia', 'car', 'new', 'n', 'ev']);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

const exists = await fs.stat(folder).catch(() => null);
if (!exists?.isDirectory()) {
  console.error(`✗ Folder not found: ${folder}`);
  process.exit(1);
}

try {
  const allFiles = (await fs.readdir(folder)).map((f) => norm(path.parse(f).name));
  const existing = (await pool.query(`SELECT lower(model) m, lower(name) n FROM cars`)).rows;
  const added = [];
  for (const nm of NEW_MODELS) {
    if (!allFiles.some((f) => nm.aliases.some((a) => f.includes(norm(a))))) continue;
    if (existing.some((e) => norm(e.m) === norm(nm.model) || norm(e.n).includes(norm(nm.model)))) continue;
    added.push(nm.name);
    if (dryRun) continue;
    await tx(async (cl) => {
      const order = (await cl.query('SELECT COALESCE(max(sort_order),0)+1 n FROM cars')).rows[0].n;
      const id = (await cl.query(
        `INSERT INTO cars (name, make, model, vehicle_type, seats, transmission, fuel_type, luggage_capacity, description, features, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [nm.name, nm.make, nm.model, nm.type, nm.seats, nm.trans, nm.fuel, nm.lug, nm.desc, nm.feat, order])).rows[0].id;
      const [h, hd, d, md, dep] = nm.p;
      await cl.query(`INSERT INTO car_pricing (car_id, hourly_rate, half_day_rate, daily_rate, multi_day_rate, multi_day_min_days, deposit_amount)
                      VALUES ($1,$2,$3,$4,$5,3,$6)`, [id, h, hd, d, md, dep]);
      await cl.query(`SELECT fn_audit(NULL,'car_created_by_photo_import','car',$1)`, [id]);
    });
  }
  const cars = (await pool.query(`SELECT id, name, make, model, status FROM cars WHERE status <> 'archived' ORDER BY sort_order, id`)).rows;

  // build match keys for every car: aliases + significant words from its model/name
  const keyed = cars.map((c) => {
    const words = `${c.model || ''} ${c.name}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !BRAND_WORDS.has(w));
    const keys = new Set(words.map(norm));
    for (const [k, list] of Object.entries(ALIASES)) if (keys.has(k) || norm(c.model) === k) list.forEach((a) => keys.add(norm(a)));
    if (norm(c.model)) keys.add(norm(c.model));
    for (const nm of NEW_MODELS) if (norm(c.model) === norm(nm.model)) nm.aliases.forEach((a) => keys.add(norm(a)));
    const slug = Object.keys(ALIASES).find((k) => keys.has(k)) || norm(c.model) || norm(c.name);
    return { ...c, slug, keys: [...keys].filter(Boolean).sort((a, b) => b.length - a.length) };
  });

  const files = (await fs.readdir(folder)).filter((f) => !f.startsWith('.')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const matches = new Map();   // carId -> [files]
  const unmatched = [];
  const rejected = [];

  for (const f of files) {
    const full = path.join(folder, f);
    const st = await fs.stat(full);
    if (!st.isFile()) continue;
    if (!/\.(jpe?g|png|webp|heic|heif|avif|gif|bmp)$/i.test(f)) continue;   // ignore desktop.ini, .txt etc.
    const base = norm(path.parse(f).name);
    // longest key wins, so "swift dzire" goes to Dzire, not Swift
    let best = null;
    for (const c of keyed) for (const k of c.keys) if (base.includes(k) && (!best || k.length > best.len)) best = { car: c, len: k.length };
    if (!best) { unmatched.push(f); continue; }
    const buf = await fs.readFile(full);
    const t = sniff(buf, IMAGE_TYPES);
    if (!t) { rejected.push(`${f} (not JPG/PNG/WebP — convert it, e.g. HEIC/AVIF are not supported)`); continue; }
    if (buf.length > 8 * 1024 * 1024) { rejected.push(`${f} (${(buf.length / 1048576).toFixed(1)} MB — please keep photos under 8 MB)`); continue; }
    if (!matches.has(best.car.id)) matches.set(best.car.id, []);
    matches.get(best.car.id).push({ file: f, buf, ext: t.ext });
  }

  console.log(`\nFolder: ${folder}`);
  console.log(`Found ${files.length} file(s)${dryRun ? '  (DRY RUN — nothing changed)' : ''}${append ? '  (APPEND — existing photos kept)' : ''}\n`);

  if (added.length) console.log(`  + ${dryRun ? 'Would ADD' : 'ADDED'} new car(s) with sample prices (edit in Admin → Cars): ${added.join(', ')}\n`);
  const updated = [];
  for (const c of keyed) {
    const list = matches.get(c.id);
    if (!list) continue;
    if (!dryRun) {
      const newKeys = [];
      for (const item of list) {
        const key = `public/cars/${Date.now()}-${crypto.randomBytes(10).toString('hex')}${item.ext}`;
        const dest = path.join(config.uploadDir, key);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, item.buf);
        newKeys.push(key);
      }
      const oldKeys = await tx(async (cl) => {
        const old = append ? []
          : (await cl.query('DELETE FROM car_images WHERE car_id = $1 RETURNING file_key', [c.id])).rows.map((r) => r.file_key);
        let n = append ? (await cl.query('SELECT COALESCE(max(sort_order),0)+1 n FROM car_images WHERE car_id = $1', [c.id])).rows[0].n : 1;
        for (const k of newKeys) await cl.query('INSERT INTO car_images (car_id, file_key, sort_order) VALUES ($1,$2,$3)', [c.id, k, n++]);
        await cl.query(`SELECT fn_audit(NULL,'car_photos_imported','car',$1,$2)`, [c.id, JSON.stringify({ files: list.map((x) => x.file), append })]);
        return old;
      });
      for (const k of oldKeys) await storage.remove(k);
    }
    updated.push(c.id);
    console.log(`  ✓ ${c.name.padEnd(26)} ← ${list.map((x) => x.file).join(', ')}`);
  }

  const missing = keyed.filter((c) => !matches.has(c.id));
  console.log(`\n${updated.length} car(s) ${dryRun ? 'would get' : 'now have'} your photos.`);
  if (missing.length) {
    console.log(`\n✗ Still WITHOUT your photos (${missing.length}) — please provide images for:`);
    for (const c of missing) console.log(`    - ${c.name}${c.status !== 'active' ? ` (${c.status})` : ''}   → name the file e.g. "${c.slug.slice(0, 14)}_1.jpg"`);
  } else {
    console.log('\n✓ Every car has your photos.');
  }
  if (unmatched.length) {
    console.log(`\n? Files that matched NO car (${unmatched.length}) — rename them with the car model, or add that car in Admin → Cars first:`);
    unmatched.forEach((f) => console.log(`    - ${f}`));
  }
  if (rejected.length) {
    console.log(`\n! Skipped (${rejected.length}):`);
    rejected.forEach((f) => console.log(`    - ${f}`));
  }
  console.log('');
} catch (e) {
  console.error('✗ Import failed:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
