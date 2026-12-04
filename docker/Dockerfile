# syntax=docker/dockerfile:1
#
# Bidrix – Produktions-Image (Frontend, API, WebSockets, Game Engine in einem Prozess).
# Bauen:  docker build -f docker/Dockerfile -t bidrix .
# Node führt die TypeScript-Quellen des Servers direkt aus (Type Stripping); gebündelt wird nur das Web-Frontend.
# Im Image liegen keine Geheimnisse: Zugangsdaten kommen zur Laufzeit über Umgebungsvariablen (siehe .env.example).

# Node 26 (aktuelle stabile Linie), Alpine 3.24, per Digest fixiert. Aktualisieren: siehe docs/operations.md.
ARG NODE_IMAGE=node:26.14.0-alpine3.24@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f
ARG PNPM_VERSION=12.26.0

# ---------------------------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION
ENV CI=true \
    PNPM_STORE_DIR=/pnpm/store
RUN npm install --global --no-fund --no-audit "pnpm@${PNPM_VERSION}" && npm cache clean --force
WORKDIR /app

# Nur Manifeste: diese Schicht bleibt im Cache, solange sich Abhängigkeiten nicht ändern.
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/game-engine/package.json packages/game-engine/

# ---------------------------------------------------------------------------------------------------------------
# Web-Frontend bauen (Vite). Typprüfung, Lint und Tests laufen in der CI, nicht im Image-Build.
FROM manifests AS build
RUN --mount=type=cache,id=bidrix-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store
COPY . .
RUN pnpm --filter @bidrix/web build

# ---------------------------------------------------------------------------------------------------------------
# Ausschließlich die Produktionsabhängigkeiten des Servers (und seiner Workspace-Pakete).
FROM manifests AS prod-deps
RUN --mount=type=cache,id=bidrix-pnpm-store,target=/pnpm/store \
    pnpm install --prod --frozen-lockfile --store-dir /pnpm/store \
      --filter "@bidrix/server..."

# ---------------------------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ARG VERSION=dev
ARG REVISION=unknown
LABEL org.opencontainers.image.title="Bidrix" \
      org.opencontainers.image.description="Selbst gehostete Multiplayer-Listen-Quizshow" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

# npm/npx/corepack werden zur Laufzeit nicht gebraucht – weniger Angriffsfläche.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    && mkdir -p /data && chown node:node /data && chmod 0700 /data

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data

WORKDIR /app
# Workspace-Layout bleibt erhalten: die Workspace-Pakete liegen außerhalb von node_modules, damit Node ihre
# TypeScript-Quellen ausführen darf (Type Stripping ist in node_modules gesperrt).
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=prod-deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=prod-deps /app/packages/game-engine/node_modules ./packages/game-engine/node_modules
COPY package.json pnpm-workspace.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY packages/game-engine/package.json ./packages/game-engine/
COPY packages/game-engine/src ./packages/game-engine/src
COPY apps/server/package.json ./apps/server/
COPY apps/server/drizzle ./apps/server/drizzle
COPY apps/server/src ./apps/server/src
COPY content ./content
COPY --from=build /app/apps/web/dist ./apps/web/dist

USER node
WORKDIR /app/apps/server
EXPOSE 8080
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/main.ts"]
