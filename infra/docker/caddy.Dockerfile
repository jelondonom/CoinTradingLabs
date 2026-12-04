# syntax=docker/dockerfile:1
# Caddy con el build de `apps/web` dentro (ADR-0006): cada commit es una imagen completa y el
# rollback es volver a la imagen anterior. Contexto: la raíz del repo.

FROM node:24.23-alpine AS web
WORKDIR /repo
RUN corepack enable
# Capa de dependencias: solo cambia con el lockfile, así un cambio de código no las descarga otra vez.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile \
  && pnpm --filter @coin/shared build \
  && pnpm --filter @coin/web build

FROM caddy:2.11-alpine
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=web /repo/apps/web/dist /srv/web
