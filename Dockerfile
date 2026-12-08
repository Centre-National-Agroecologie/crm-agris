# Image de production : build Astro puis serveur Node-standalone exécuté par Bun
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM deps AS build
# astro.config.mjs lit APP_URL au build (security.allowedDomains : confiance dans X-Forwarded-Proto du proxy)
ARG APP_URL
COPY . .
RUN test -n "$APP_URL" && bun run build

FROM oven/bun:1-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
# Scripts de maintenance (geo:missing, links:videos, auth:login-link…) : ils importent la logique de src/
# (alias @/ résolu par Bun via tsconfig.json)
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
USER bun
EXPOSE 4321
HEALTHCHECK --interval=30s --timeout=5s CMD bun -e "fetch('http://localhost:4321/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "./dist/server/entry.mjs"]
