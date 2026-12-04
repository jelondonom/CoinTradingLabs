# syntax=docker/dockerfile:1
# Imagen de `apps/api` (ADR-0006). Contexto: la raíz del repo.
#   docker build -f infra/docker/api.Dockerfile --target runtime .   → la API
#   docker build -f infra/docker/api.Dockerfile --target migrate .   → `prisma migrate deploy` (P6)

FROM node:24.23-alpine AS build
WORKDIR /repo
RUN corepack enable
# Capa de dependencias: solo cambia con el lockfile, así un cambio de código no las descarga otra vez.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm fetch
COPY . .
# `pnpm install` corre `prisma generate` (postinstall de @coin/api) y `tsc` compila el cliente a
# `dist`. `deploy` va con `--ignore-scripts`: sin el CLI de Prisma, el postinstall fallaría.
RUN pnpm install --offline --frozen-lockfile \
  && pnpm --filter @coin/shared build \
  && pnpm --filter @coin/api build \
  && pnpm --filter @coin/api deploy --prod --ignore-scripts /out \
  && test -f /out/dist/index.js

# Migraciones: trae el CLI de Prisma (dependencia de desarrollo), el esquema y las migraciones.
FROM build AS migrate
WORKDIR /repo/apps/api
ENV NODE_ENV=production
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM node:24.23-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
