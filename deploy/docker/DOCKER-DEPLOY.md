# Docker deployment — Ayyappa Car Rental on ayyappacarrentals.com

Server: Ubuntu 24.04 LTS · IP 65.20.92.164 · everything runs in Docker.

```
Internet ──► nginx (container, 80/443) ──proxy network──► ayyappa-app (container, :5004)
                                                              │
                                                         db network
                                                              ▼
                                                   postgres (container, PostgreSQL 18)
                                                   ├─ car_rental_database   (this app)
                                                   └─ other_app_db …        (future apps)
```

| Folder on server | What |
|---|---|
| `/opt/platform` | shared Nginx + PostgreSQL 18 + Certbot (one for all apps) |
| `/opt/apps/ayyappa-car-rental` | this app (git clone) |

Only Nginx is open to the internet. PostgreSQL listens on `127.0.0.1:5432` of the server only; the app
container is not published at all.

---

## 0. DNS (at your domain registrar)
Add three **A records** → `65.20.92.164`: `@` (ayyappacarrentals.com), `www`, `admin`.
DNS can take 5–60 minutes. Check from the server: `getent hosts ayyappacarrentals.com admin.ayyappacarrentals.com`

## 1. Prepare the server (SSH as root)
```bash
apt update && apt upgrade -y
apt install -y git ufw curl ca-certificates
# if Nginx/PostgreSQL were installed directly on the server earlier, stop them (Docker needs ports 80/443):
systemctl disable --now nginx 2>/dev/null; systemctl disable --now postgresql 2>/dev/null
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
timedatectl set-timezone Asia/Kolkata
```

## 2. Install Docker (Engine + Compose plugin)
```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker --version && docker compose version
```
Note: Docker publishes ports itself; the published ports here are only 80/443 (Nginx) and 127.0.0.1:5432.

## 3. Get the code and set up the platform folder
```bash
mkdir -p /opt/apps && cd /opt/apps
git clone https://github.com/ggtech-dev/Ayyappacarrental.git ayyappa-car-rental
cp -r /opt/apps/ayyappa-car-rental/deploy/docker/platform /opt/platform
chmod +x /opt/platform/*.sh
mkdir -p /opt/platform/backups /opt/platform/certbot/www /opt/platform/certbot/conf
```

## 4. Start PostgreSQL 18 + Nginx
Choose a strong **superuser** password for PostgreSQL (only for administration):
```bash
cd /opt/platform
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env && chmod 600 .env
docker compose up -d postgres nginx
docker compose ps          # postgres "healthy", nginx "Up"
```

## 5. Create the app database and restore the backup
From your **Windows PC** (new Command Prompt), copy the backup and uploads:
```bat
scp D:\dump\carrental\car_rental_database_20261203_1257.dump root@65.20.92.164:/opt/platform/backups/
scp -r D:\dump\carrental\uploads root@65.20.92.164:/opt/apps/ayyappa-car-rental/server/
```
Back on the server — pick a password for the app's database user (write it down for step 6):
```bash
cd /opt/platform
./new-database.sh car_rental_database car_rental 'APP-DB-PASSWORD-HERE'
docker exec postgres pg_restore -U car_rental -d car_rental_database --no-owner /backups/car_rental_database_20261203_1257.dump
docker exec postgres psql -U car_rental -d car_rental_database -c "select count(*) as cars from car_rental_database.cars;"
chown -R 1000:1000 /opt/apps/ayyappa-car-rental/server/uploads     # the app runs as user 1000 inside Docker
```
Expected: `cars = 26`.

## 6. App settings — `server/.env`
```bash
cd /opt/apps/ayyappa-car-rental/server
cat > .env <<EOF
NODE_ENV=production
PORT=5004
CORS_ORIGINS=https://ayyappacarrentals.com,https://www.ayyappacarrentals.com,https://admin.ayyappacarrentals.com
APP_URL=https://ayyappacarrentals.com
PGHOST=postgres
PGPORT=5432
PGDATABASE=car_rental_database
PGUSER=car_rental
PGPASSWORD=APP-DB-PASSWORD-HERE
PGSCHEMA=car_rental_database
JWT_ACCESS_SECRET=$(openssl rand -hex 48)
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_DAYS=7
UPLOAD_DIR=./uploads
MAX_UPLOAD_MB=5
EOF
chmod 600 .env
```
(Replace `APP-DB-PASSWORD-HERE` with the password from step 5.)

## 7. Build and start the app container
```bash
cd /opt/apps/ayyappa-car-rental
docker compose up -d --build          # first build takes a few minutes
docker compose ps                      # ayyappa-app "Up (healthy)" after ~40 s
docker logs --tail 20 ayyappa-app     # "Ayyappa Car Rental API running on http://0.0.0.0:5004 (production)"
```

## 8. HTTPS certificate + enable the site
DNS from step 0 must already point to the server.
```bash
cd /opt/platform
docker compose run --rm certbot certonly --webroot -w /var/www/certbot \
  -d ayyappacarrentals.com -d www.ayyappacarrentals.com -d admin.ayyappacarrentals.com \
  --email YOUR-EMAIL@example.com --agree-tos --no-eff-email
mv nginx/conf.d/ayyappacarrentals.com.conf.disabled nginx/conf.d/ayyappacarrentals.com.conf
docker exec nginx nginx -t && docker exec nginx nginx -s reload
```

## 9. Test
- Customer site: https://ayyappacarrentals.com
- Admin panel:   https://admin.ayyappacarrentals.com/admin
- `curl -s https://ayyappacarrentals.com/api/health`  →  `{"ok":true,...}`

## 10. Nightly backups + certificate renewal
```bash
(crontab -l 2>/dev/null; \
 echo "30 2 * * * /opt/platform/backup.sh >> /var/log/platform-backup.log 2>&1"; \
 echo "0 3 * * 1 /opt/platform/renew-certs.sh >> /var/log/platform-certs.log 2>&1") | crontab -
/opt/platform/backup.sh && ls -lh /opt/platform/backups     # run once now to check
```
Copy `/opt/platform/backups` off the server regularly (e.g. `scp` to your PC).

---

## Everyday commands
| Task | Command |
|---|---|
| Deploy new code | `cd /opt/apps/ayyappa-car-rental && git pull && docker compose up -d --build` |
| App logs | `docker logs -f --tail 100 ayyappa-app` |
| Restart app | `docker restart ayyappa-app` |
| Status of everything | `docker ps` |
| New / reset admin | `docker exec -it ayyappa-app node src/scripts/create-admin.js` |
| Database shell | `docker exec -it postgres psql -U car_rental -d car_rental_database` |
| pgAdmin from your PC | SSH tunnel: `ssh -L 5433:127.0.0.1:5432 root@65.20.92.164`, then connect pgAdmin to `localhost:5433` |
| Reload Nginx after a config change | `docker exec nginx nginx -t && docker exec nginx nginx -s reload` |

Database migrations run automatically when the app container starts.

## Add another app / domain later (same machine, same PostgreSQL)
1. DNS: A record of the new domain → `65.20.92.164`.
2. Database (if needed): `/opt/platform/new-database.sh newapp_db newapp_user 'password'` — the app uses `PGHOST=postgres`.
3. Run the app's container on the shared networks — in its `docker-compose.yml`:
   ```yaml
   services:
     newapp:
       image: ...
       container_name: newapp
       restart: unless-stopped
       networks: [proxy, db]      # db only if it needs PostgreSQL
   networks:
     proxy: { external: true }
     db: { external: true }
   ```
   Do not publish its port (`ports:`) — Nginx reaches it by container name.
4. Certificate: `cd /opt/platform && docker compose run --rm certbot certonly --webroot -w /var/www/certbot -d newdomain.com -d www.newdomain.com --email ... --agree-tos --no-eff-email`
5. Nginx: `cp nginx/conf.d/_another-app.conf.example nginx/conf.d/newdomain.com.conf`, edit the domain and `newapp:PORT`, then reload Nginx.
The nightly `backup.sh` automatically includes every database in the container.

## Before handing over to the client
The restored backup still contains QA test data (`qa.user…` customers, `qa.admin`, test bookings).
Remove them, or restore a cleaned dump, before real customers use the site.
