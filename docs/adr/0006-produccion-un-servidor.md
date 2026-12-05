# ADR-0006: Producción en un servidor con Docker Compose y Caddy

- Estado: aceptada
- Fecha: 2026-12-04
- Decisiones del Gerente: D-06 (pendiente: el proveedor), D-14, D-23, D-32 y el plan P5 aprobado el
  2026-12-04

## Contexto

ADR-0001 fijó un solo servidor con Docker Compose y ADR-0004 la tabla de rutas del origen único.
Faltaba cómo se construye y se publica la plataforma, y cómo llega a la API la IP real de cada
cliente, de la que depende el límite de login de D-23 (muchos participantes detrás del mismo Wi-Fi).

## Decisión

**Imágenes por commit** (`infra/docker/`), construidas con la raíz del repo como contexto:

- `api.Dockerfile`: `runtime` (la API, `node dist/index.js`) y `migrate` (`prisma migrate deploy`
  con el CLI de Prisma y `apps/api/prisma/migrations`).
- `market-data.Dockerfile`.
- `caddy.Dockerfile`: compila `apps/web` y copia `dist` dentro de la imagen de Caddy.

Cada imagen es completa, así que el rollback (P6) es volver a las imágenes del commit anterior, en
un paso.

**Compose** (`infra/compose.prod.yml`, proyecto `coin-prod`): `caddy`, un solo `api`,
`market-data`, `postgres`, `redis` y `migrate`, que solo corre a mano (`run --rm migrate`).

- Solo Caddy publica puertos: 80, 443 y 443/udp. La API, la base y Redis no se abren en el
  servidor.
- Los secretos viven en un archivo del servidor (`COIN_ENV_FILE`, `/srv/coin/env/coin.env`), nunca
  en el repo. Solo la API lo recibe entero; market-data, `migrate`, la base y Redis reciben solo
  sus variables (market-data no ve `AUTH_TOKEN_SECRET`).
- `POSTGRES_PASSWORD` solo lleva letras y números: va dentro de `DATABASE_URL` sin codificar.
- La compose fija lo que no debe cambiar entre entornos: `NODE_ENV=production` (decide el `Secure`
  de `coin_session` y `coin_device`), las URL internas y `API_TRUST_PROXY`.
- `API_ALLOWED_ORIGINS=https://<COIN_DOMAIN>` va desde ya. Es obligatoria en producción cuando
  entre la tarea 5 del Backend; antes, la API la ignora.

**Caddy** (`infra/Caddyfile`) replica la tabla de ADR-0004 y sirve la web con `index.html` (sin
caché) en toda ruta que no sea `/api/*`, `/market/*`, `/ws/*` ni `/assets/*`. `/assets/*` tiene
caché larga y da 404 si el archivo no existe, para que una página vieja no reciba HTML como JS.
El dominio sale de `COIN_DOMAIN` (un subdominio por entorno, D-32). Con `localhost`, Caddy usa su
CA interna; con un dominio real, pide el certificado solo.

**IP real del cliente (D-23):**

- Red interna con subred fija `172.30.0.0/24` y Caddy en `172.30.0.10`.
- Caddy reemplaza `X-Forwarded-For` por la IP que ve (`header_up X-Forwarded-For {remote_host}`) y
  no confía en la cabecera del cliente: no tiene `trusted_proxies`.
- La API confía solo en esa IP (`API_TRUST_PROXY=172.30.0.10`).
- Si algún día se pone una CDN delante, Caddy necesitará `trusted_proxies` con sus rangos.

**Operación (P6, `infra/scripts/`):** `deploy.sh <commit>` respalda, construye las imágenes del
commit, migra, levanta y revisa la salud por Caddy; `rollback.sh` vuelve al commit anterior sin
build ni tocar la base; `db-backup.sh` guarda 72 respaldos; `db-restore.sh` restaura y reconcilia
cada saldo con `ledger_entries`. Un candado común deja correr un solo script a la vez: el cron de
respaldos se salta su turno si hay un deploy o una restauración en curso.

**Regla fija de migraciones (Gerente, 2026-12-05):** toda migración es compatible hacia atrás: el
código del commit anterior debe funcionar con la base ya migrada. Así, si la salud falla, el deploy
vuelve solo a las imágenes anteriores sin tocar la base. Una migración que no cumple (borrar o
renombrar tablas o columnas, cambiar un tipo, `SET NOT NULL`, columna `NOT NULL` sin `DEFAULT`,
quitar un `DEFAULT`, `UNIQUE` o `CHECK` en una tabla existente) se hace en dos despliegues, o se
marca con `-- coin:incompatible`; `deploy.sh` revisa cada sentencia de las migraciones nuevas. Si el deploy ve una así, no revierte solo: se detiene y dice cómo
volver (`rollback.sh --force` y `db-restore.sh` con el respaldo `pre-deploy`).

## Consecuencias

- Prueba local del 2026-12-04, con `FEED=live`: la web y `/ingreso` responden con `index.html`;
  `/api/health` y `/market/health` dan 200 por Caddy; `/ws/market` entrega ticks de Binance; con un
  techo de 20, el intento 21 recibe 429 aunque cada intento mandaba un `X-Forwarded-For` falso
  distinto; el log de la API registra la IP del cliente, ni la de Caddy ni la falsa.
- La imagen `migrate` es grande (trae las dependencias de desarrollo), pero solo corre al migrar.
- P6 (scripts) y P9 (staging) se apoyan en esta compose. El proveedor sigue pendiente (D-06).
