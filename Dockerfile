# Ayyappa Car Rental — one image: API + built customer site + built admin panel.
# Build:  docker compose build      (site addresses come from SITE_URL / ADMIN_URL build args)

# ---------- 1. build the two React sites ----------
FROM node:24-alpine AS web
WORKDIR /app
COPY user/package.json user/package-lock.json user/
RUN cd user && npm ci
COPY admin/package.json admin/package-lock.json admin/
RUN cd admin && npm ci
COPY shared ./shared
COPY user ./user
COPY admin ./admin
ARG SITE_URL=https://ayyappacarrentals.com
ARG ADMIN_URL=https://admin.ayyappacarrentals.com
RUN cd user  && VITE_ADMIN_URL="${ADMIN_URL}/admin" npm run build \
 && cd ../admin && VITE_SITE_URL="${SITE_URL}" npm run build

# ---------- 2. runtime: API only needs production dependencies ----------
FROM node:24-alpine
ENV NODE_ENV=production TZ=Asia/Kolkata HOST=0.0.0.0 PORT=5004
RUN apk add --no-cache tzdata
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY database ./database
COPY --from=web /app/user/dist ./user/dist
COPY --from=web /app/admin/dist ./admin/dist
RUN mkdir -p server/uploads && chown -R node:node server/uploads
USER node
WORKDIR /app/server
EXPOSE 5004
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5004/api/health >/dev/null || exit 1
CMD ["node", "src/server.js"]
