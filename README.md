# Ayyappa Car Rental Services

Customer car-rental website + secure admin panel, installable as an app (PWA) on Android, iPhone/iPad, Samsung and laptops.

```
ayyappa-car-rental/
├─ user/       customer website + PWA      dev :5177   live https://<domain>
├─ admin/      admin panel                  dev :5178   live https://admin.<domain>/admin
├─ server/     Node.js + Express API        :5004       /api on both sites (serves both built sites in production)
├─ shared/     code used by user/ and admin/ (API client, sign-in, formatting, UI, styles) — imported as @shared/...
├─ database/   PostgreSQL migrations (applied automatically when the API starts)
├─ deploy/     nginx.conf, pm2 file, update.sh, backup.sh, DEPLOY.md
├─ docs/       car photo prompts
└─ scripts/    check-ports.js, demo image generator
```

Customers never download admin code: `user/` and `admin/` are separate builds. Every admin action is still checked on the server.

Ports 5000–5003 and 5173–5176 are left alone for your other projects. All dev servers refuse to start on a busy port instead of jumping to another one, and `scripts/check-ports.js` checks before every start.

---

## 1. One-time setup (Windows)

If the PostgreSQL user, database and schema (`car_rental` / `car_rental_database`) don't exist yet, run `database/00_create_db_and_user.sql` as the `postgres` superuser (choose your own password).

Open **Command Prompt** in this folder and run:

```bat
setup-windows.bat
```

It does the following (you can also run each line yourself):

```bat
cd server
npm install
copy .env.example .env      :: then set PGPASSWORD and JWT_ACCESS_SECRET
npm run migrate             :: creates all tables, functions, procedures
npm run create-admin        :: asks for admin name, username, mobile, date of birth, email, password
npm run seed:demo           :: demo cars with photos + prices, a demo customer, 2 sample bookings
cd ..\user  && npm install
cd ..\admin && npm install
```

## 2. Run (development)

```bat
start-dev.bat
```

Opens three windows:

- Customer site: **http://localhost:5177** (install-app page: /install)
- Admin panel: **http://localhost:5178/admin** (sign in with the admin you created)
- API: http://localhost:5004

The demo customer's password is printed by `npm run seed:demo` (phone `9000000001`).

## 3. Run like production (single port, PWA enabled)

```bat
start-production.bat
```

Builds both sites; the API then serves everything from port 5004:
website **http://localhost:5004**, admin **http://admin.localhost:5004/admin**.
On a server, follow **deploy/DEPLOY.md** (Nginx + SSL + pm2 + daily backups); after that every update is `./deploy/update.sh`.

---

## Update 2 — username login, inspections gallery, terms, chat button

- **Sign in with username** (or mobile). Registration asks for a username and date of birth (18+).
  Existing accounts got usernames automatically: the first admin is `admin`, customers are `user<ID>`.
- **Forgot password:** mobile number + date of birth must match, then new password + confirm. After 5 wrong attempts the reset pauses for 30 minutes. Admins without a date of birth reset with `npm run create-admin`.
- **Inspections & gallery** (Admin → Inspections & gallery): odometer, fuel, notes, photos and videos (MP4/MOV/WebM, up to 150 MB) at pickup and return.
  A booking **cannot be marked Active or Returned** until that stage has odometer, fuel and at least one photo (database trigger).
  The customer sees the same gallery on their booking and taps **This is correct** or **Report a problem**. Confirmed evidence cannot be deleted.
- **Terms & Conditions** (Admin → Terms & Conditions): edit and publish new versions anytime. Customers must tick *I accept* for the current version to book; each booking stores the version accepted. Public page `/terms`.
- **Chat button** on customer pages: WhatsApp, Email (Gmail) and Call. Numbers are set in Admin → Settings (WhatsApp number, contact phone, contact email).
- **Automatic database updates:** the API applies new files in `database/migrations` when it starts. Set `AUTO_MIGRATE=false` in `server/.env` to run `npm run migrate` yourself instead.

## Installable app (PWA)

- **Login and Register pages** show a "Download the Ayyappa Cars app" bar with **Android · iPhone/iPad · Samsung · Laptop/PC** buttons.
  - Android Chrome, Samsung Internet, Chrome/Edge on laptop → one-tap **Install** (native install dialog).
  - iPhone/iPad → step-by-step "Share → Add to Home Screen" instructions (Apple does not allow one-tap install).
- **Direct link:** `https://your-domain/install` — share it on WhatsApp/SMS; it has a QR code so a laptop visitor can scan and install on a phone.
- Icons, splash colours, offline page, app shortcuts (Browse cars, My bookings) are included.
- Live data (`/api`) and private files are never cached; car photos and the app shell are.

> **Important:** browsers only allow installing from **https://** (or `localhost` on the same machine). On your phone over Wi-Fi (`http://192.168.x.x:5177`) the site works but the install button won't appear. Host it with SSL (Nginx + Let's Encrypt) and installing works on every device.
> The service worker is active in the production build. To test it in dev, put `VITE_PWA_DEV=true` in `user/.env`.

---

## Car photos

The demo cars use **illustrated placeholder pictures** (generated by `scripts/generate_demo_images.py`). Replace them in either way:

1. **Admin → Cars & prices → (car) → Upload photos** — best: real photos of the client's own cars. First photo is the cover; reorder with ← →.
2. **Before seeding:** drop images named `<slug>_1.jpg`, `<slug>_2.jpg` … (jpg/png/webp) into `server/seed/images/`, then on a fresh database run `npm run seed:demo`. Slugs: `swift dzire santro i20 creta bolero thar scorpio innova ertiga`.

3. **Import a whole folder at once** (replaces the photos of every matching car; add `--append` to keep existing photos; also adds known new models such as Brezza, Nexon, Fortuner with sample prices):
   ```bat
   cd server
   npm run import-photos -- "C:\Users\Goutham\Desktop\phph\photos" --dry-run   :: preview only
   npm run import-photos -- "C:\Users\Goutham\Desktop\phph\photos"
   ```
   Files are matched by name (`thar.jpg`, `Mahindra Thar 2.png`, `swift dizire.jpg` → Dzire). Run it again whenever you add more photos.

Ready-to-paste prompts for AI image tools are in **`docs/car-image-prompts.md`**.

---

## How the business rules work

All money and status rules live in PostgreSQL functions, so the app and any future tool follow the same logic.

| Rule | Where |
|---|---|
| Price quote (hourly / 12-h / daily / multi-day, min hours, advance) | `fn_calc_quote` |
| No double booking — car row lock + overlap check | `fn_create_booking`, `fn_car_has_conflict` |
| Unpaid requests auto-released after *hold minutes* | `fn_expire_holds` (runs every 5 min + on admin pages) |
| Only valid status moves, with history | `fn_valid_transition`, `fn_change_booking_status` |
| Screenshot never marks paid; admin enters received amount; duplicate UPI ref blocked | `fn_submit_payment_evidence`, `fn_review_payment`, unique index |
| Confirm only when ID approved + advance verified + still free | `fn_change_booking_status('confirmed')` |
| Late fee after grace on return | `pr_mark_returned` |
| Deposit is a separate ledger, never revenue | `pr_record_deposit_entry`, `fn_deposit_summary` |
| Cash/UPI balance at pickup | `pr_record_offline_payment` |
| ID verification status from current docs | `fn_add_document`, `fn_review_document`, `fn_refresh_verification` |
| Dashboard numbers | `fn_dashboard_stats`, view `v_booking_summary` |

Each booking stores a **price snapshot**, so changing prices later never changes existing bookings.
Custom SQLSTATEs (`CR400/403/404/409`) map straight to HTTP status codes.

## Security summary

- bcrypt passwords; 15-min JWT access token in memory + rotating httpOnly refresh cookie
- Role check on every `/api/admin/*` request (server-side), blocked users lose access immediately
- Rate limits on login/register/reset and uploads; Helmet security headers; CORS allow-list
- Uploads: type checked by file bytes (not extension), size limit, random names; ID documents and payment screenshots in `uploads/private` — never served statically, only streamed after an ownership/admin check (and logged)
- Public car API never returns registration numbers
- Audit log for admin actions; CSV export escapes formula injection

## Configuration still needed by the client

| Item | Where |
|---|---|
| UPI ID, PhonePe number, QR image | Admin → Settings |
| Contact phone/email/address, business hours | Admin → Settings |
| Advance amount, hold time, late fee, cancellation & privacy text | Admin → Settings |
| Password-reset delivery (SMS / email) | `server/src/routes/auth.js` → `forgot-password` (reset link is printed in the API console until a provider is plugged in — e.g. 2Factor SMS or SMTP) |
| Live GPS | Not connected. Tracking shows manual staff updates only; a tracker feed can be added as source `gps_device` |

## Project layout

```
database/migrations/   001–004 .sql (applied automatically when the API starts, or npm run migrate)
server/src/            server.js, routes/, middleware/, lib/storage.js, scripts/
server/seed/images/    demo car pictures
server/uploads/        public/ (car photos, QR)  private/ (ID docs, payment proofs, inspections)  ← back this up
user/src/              customer pages, components (layout, chat, install banner), lib/pwa.js
user/public/           manifest.webmanifest, sw.js, offline.html, icons/
admin/src/             admin pages (dashboard, bookings, payments, customers, cars, inspections, terms, settings…)
shared/                lib/ (api, auth, format), components/ (ui, CarBits, Media, TermsText), styles.css
deploy/                nginx.conf, ecosystem.config.cjs, update.sh, backup.sh, DEPLOY.md
scripts/               check-ports.js, generate_demo_images.py
```
