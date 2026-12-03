# Deploying Ayyappa Car Rental

One small Ubuntu VPS (1 vCPU / 2 GB RAM is enough) runs everything: PostgreSQL, one Node process and Nginx.

| Address | What | Served from |
|---|---|---|
| `https://ayyappacars.in` | Customer website + installable app | `user/dist` |
| `https://admin.ayyappacars.in/admin` | Admin panel | `admin/dist` |
| `/api` on both | API | `server/` (port 5004, pm2) |

Replace `ayyappacars.in` with the real domain in `deploy/nginx.conf`, `user/.env.production` and `admin/.env.production`.

## 1. DNS
At the domain registrar add **A records** pointing to the VPS IP: `@`, `www`, `admin`.

## 2. Server packages (once) — Ubuntu 24.04 LTS
PostgreSQL **18** comes from the official PostgreSQL repository (Ubuntu's own package is 16, which cannot
restore a backup made with pg_dump 18). Node.js **24 LTS** (Node 20 is end-of-life).
```bash
sudo apt update && sudo apt install -y nginx git certbot python3-certbot-nginx postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y && sudo apt install -y postgresql-18
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt install -y nodejs
sudo npm i -g pm2
```

## 3. Database (once)
```bash
sudo -u postgres psql
```
Paste `database/00_create_db_and_user.sql` **with a new strong password** (not the one used on the laptop).

## 4. Code (once)
```bash
sudo mkdir -p /var/www && cd /var/www
git clone <your-repo-url> ayyappa-car-rental && cd ayyappa-car-rental
cp server/.env.example server/.env && nano server/.env
```
In `server/.env` set: `NODE_ENV=production`, `PGPASSWORD` (step 3), a new `JWT_ACCESS_SECRET`
(`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`),
`CORS_ORIGINS=https://ayyappacars.in,https://admin.ayyappacars.in`, `APP_URL=https://ayyappacars.in`.

```bash
chmod +x deploy/*.sh && ./deploy/update.sh       # installs, builds and starts the API with pm2
cd server && npm run migrate && npm run create-admin -- --dob 1990-01-01   # real admin details
pm2 save && pm2 startup
```

## 4b. Firewall (once)
Only SSH and the web ports should be open. The API listens on 127.0.0.1:5004 in production, so it is reachable only through Nginx.
```bash
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw --force enable
```

## 5. Nginx + HTTPS (once)
```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/ayyappa-car-rental
sudo ln -s /etc/nginx/sites-available/ayyappa-car-rental /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d ayyappacars.in -d www.ayyappacars.in -d admin.ayyappacars.in
```
HTTPS is required for the phone "install app" button and the secure login cookie.

## 6. Daily backup (once)
```bash
crontab -e
30 2 * * * /var/www/ayyappa-car-rental/deploy/backup.sh >> /var/log/ayyappa-backup.log 2>&1
```
Copy `backups/` off the server regularly. Restore: `pg_restore -d car_rental_database -U car_rental --clean db_<date>.dump` and untar uploads into `server/`.

## Every update after that
```bash
cd /var/www/ayyappa-car-rental && ./deploy/update.sh
```

## Moving existing laptop data (cars, photos, settings)
```bash
# on the laptop
pg_dump -U car_rental -d car_rental_database -Fc -f ayyappa.dump
# copy ayyappa.dump and the server/uploads folder to the VPS, then:
pg_restore -U car_rental -d car_rental_database --clean --no-owner ayyappa.dump
```
Delete the demo customer and sample bookings before launch (Admin → Customers / Bookings), or start with an empty database and only re-add the cars.
