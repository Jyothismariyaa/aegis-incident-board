# Aegis: one image that serves the API, live updates and the built web app on port 8080.

FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
# The schema is needed by `prisma generate`, which runs on install.
COPY server/prisma server/prisma
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    WEB_DIST=/app/web/dist \
    UPLOAD_DIR=/data/uploads
# Only what the server needs to run: its production packages, the compiled server and the built web app.
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
COPY server/prisma server/prisma
RUN npm ci --omit=dev --workspace server --include-workspace-root=false && npm cache clean --force && rm -rf /root/.cache /tmp/*
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://localhost:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply database migrations, load demo data (safe to repeat), then start.
CMD ["sh", "-c", "npx prisma migrate deploy --schema server/prisma/schema.prisma && if [ \"$SEED_DEMO_DATA\" != \"false\" ]; then node server/dist/prisma/seed.js; fi && node server/dist/src/index.js"]
