# syntax=docker/dockerfile:1
# Imagen de `apps/market-data` (ADR-0006). Contexto: la raíz del repo.

FROM node:24.23-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile \
  && pnpm --filter @coin/shared build \
  && pnpm --filter @coin/market-data build \
  && pnpm --filter @coin/market-data deploy --prod /out \
  && test -f /out/dist/index.js

FROM node:24.23-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3001
CMD ["node", "dist/index.js"]
