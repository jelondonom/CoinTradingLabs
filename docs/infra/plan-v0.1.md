# Plan de ejecución del Arquitecto — V0.1

Fecha: 2026-12-02 · `main` revisado en `0662a68` · Dueño: Agente Arquitecto + DevOps.
Resumen y reglas del rol: `docs/agents/arquitecto-devops.md` (PARTE C).

Cada paso sigue el flujo del rol: plan → OK del Gerente → carpeta propia
(`git worktree add -b <rama> ../ctl-arquitecto-<tarea> origin/main`) → `pnpm test` y `pnpm lint`
→ `/code-review` → PR con la plantilla. El merge lo hace el Gerente.

## Orden y estado

| Paso | Qué                           | Casilla de la checklist          | Depende de                      | ¿Se puede ya? | Sesiones |
| ---- | ----------------------------- | -------------------------------- | ------------------------------- | ------------- | -------- |
| P1   | Alertas de `pnpm audit`       | Global: cero Críticos o Altos    | 2026-12-12 (D-30)               | No            | 0,5      |
| P2   | `AGENTS.md` alineado con D-21 | —                                | Nada                            | Hecho (#54)   | 0,1      |
| P3   | Opciones de hosting           | Opciones de hosting (D-06)       | Nada                            | Hecho (#50)   | 0,5      |
| P4   | Contrato 2.1                  | Pedido del Gerente               | Nada                            | Hecho (#46)   | 1        |
| P5   | Producción local con Caddy    | Caddy con HTTPS y un solo origen | Nada                            | En PR         | 1,5      |
| P6   | Scripts de operación          | Scripts de despliegue…           | P5                              | No            | 1        |
| P7   | Runbook en borrador           | `docs/runbook.md`                | P5, P6 (comandos)               | Borrador sí   | 0,5      |
| P8   | Ruleset de `main`             | —                                | Gerente                         | No            | 0        |
| P9   | Staging                       | Staging desplegado               | D-06, servidor, dominio, P5, P6 | No            | 1        |

## P1 — Alertas de `pnpm audit`

- **Objetivo:** cerrar la alerta crítica y decidir las moderadas.
- **Hoy:** `pnpm audit` muestra 3 alertas:
  - crítica, `cross-spawn` 7.0.6 (GHSA-ghv9-86vm-4v8m, corregida en ≥ 7.1.0), que llega por
    `prisma` → `@prisma/dev` → `foreground-child`;
  - dos moderadas, `minimatch` 10.2.6 (GHSA-g3hv-75wg-m249 y GHSA-c859-jr93-m5j4, corregidas en
    ≥ 11.0.8), que llega por `@typescript-eslint/typescript-estree` 8.72.2.
- **Archivos:** `pnpm-workspace.yaml` (`overrides`) y `pnpm-lock.yaml`.
- **Cómo:** override acotado, como el de `effect`:
  - `'foreground-child>cross-spawn': ~7.1.0`, que hoy resuelve 7.1.2;
  - para `minimatch`, probar `'@typescript-eslint/typescript-estree>minimatch': ^11.0.8`. Si
    `pnpm lint` falla con esa versión, no se fuerza: se documenta como riesgo aceptado (solo
    desarrollo) en el PR y se avisa al Gerente.
- **Depende de:** nada.
- **Entregable:** PR `chore(deps)` con el lockfile actualizado.
- **Tests:** `pnpm test`, `pnpm lint`, `pnpm build`, `pnpm --filter @coin/api exec prisma
validate`.
- **Verificación:** `pnpm audit` sin críticas ni altas.

## P2 — `AGENTS.md` alineado con D-21

- **Objetivo:** que `AGENTS.md` no contradiga D-21.
- **Hoy:** `AGENTS.md` (sección "Cambios de reglas del motor") dice que la única excepción es
  voltear `it.fails` en `tests/properties/engine-defects.test.ts`. D-21 lo permite en cualquier
  archivo de `tests/`, solo esa línea, en el PR que corrige el defecto y diciéndolo en la
  descripción.
- **Archivos:** `AGENTS.md`.
- **Depende de:** nada.
- **Entregable:** PR `docs` que copia el alcance de D-21.
- **Verificación:** `pnpm lint` (Prettier) y lectura contra `docs/decisiones-gerente.md`.
- **Estado:** en PR (`docs/agents-md-d21`), aprobado por el Gerente el 2026-12-04.

## P3 — Opciones de hosting (D-06)

- **Objetivo:** 2 o 3 opciones para que el Gerente decida D-06.
- **Archivos:** `docs/hosting-opciones.md` (nuevo).
- **Contenido por opción:**
  - proveedor y región fuera de EE. UU. (Binance bloquea EE. UU.);
  - tamaño desde 4 vCPU y 8 GB, con disco y transferencia;
  - costo mensual en USD, con el enlace a la página oficial de precios y la fecha de consulta;
  - si permite snapshots o respaldos del servidor, y dónde guardar los respaldos fuera de él.
- **Depende de:** nada. Para la salida a Binance, los hosts están en `.env.example`
  (`BINANCE_SPOT_WS_URL`, `BINANCE_FUTURES_WS_URL`).
- **Entregable:** el documento con una recomendación.
- **Verificación:** cada precio con su fuente oficial. Sin fuente se escribe [SIN VERIFICAR].
- **Estado:** en PR (`docs/hosting-opciones`), plan aprobado el 2026-12-03 con dos agregados del
  Gerente: un tamaño de 2 vCPU / 4 GB por proveedor y el nivel gratuito de Oracle en Bogotá.
  Recomendación: Oracle Cloud Bogotá (Ampere A1); alternativa: Vultr Ciudad de México. La prueba
  de salida a Binance es el primer paso de P9.

## P4 — Contrato 2.1

- **Objetivo:** las respuestas que faltan para el ranking y las listas. Es un cambio que solo
  agrega: `CONTRACT_VERSION` sigue en 2.
- **Estado:** en PR (`feat/shared-contrato-2-1`), plan aprobado el 2026-12-02. Detalle en
  `docs/adr/0005-contrato-2-1.md`.
- **Archivos:** `packages/shared/src/leaderboard.ts` (nuevo), `order.ts`, `position.ts`,
  `ws-market.ts`, `query.ts` (ayudante interno), `index.ts`, `contracts.test.ts` y ADR-0005.
- **Ranking (D-25):**
  - `GET /leaderboard?cutoff=live|two_day|thirty_day`, con `live` por defecto. Exige sesión.
  - Respuesta `{ cutoff, asOf, rows, me }`: top 50 y la fila propia siempre (aprobado por el
    Gerente el 2026-12-02, por la fila fija `ranking-me`); cada fila con `isMe`.
  - Cada fila: `rank`, `displayName`, `returnPct` (porcentaje con 4 decimales, truncado hacia
    abajo) y `equity`.
  - Desempate de D-25, que calcula el Backend. Una foto que no existe: 404 `not_found`.
- **Listas (D-26):** `GET /orders?limit&cursor` (historial, 50 por defecto y 100 como máximo,
  `nextCursor` opaco) y `GET /positions` (abiertas).
- **`candleSymbols` (D-26):** opcional en `subscribe`; exige `candleInterval` y debe estar dentro de
  `symbols`.
- **Tests:** casos válidos e inválidos de cada esquema en `contracts.test.ts`; `pnpm test` y
  `pnpm -r typecheck` sin romper ninguna app.
- **Al fusionar:** la lista de qué adapta cada agente va al Gerente (Consecuencias de ADR-0005).

## P4.1 — Aclaraciones del contrato 2.1

- **Estado:** en PR (`fix/shared-contrato-2-1-aclaraciones`), aprobado por el Gerente el
  2026-12-03.
- **Cambios:** `candleSymbols` vacía tras un `unsubscribe` = sin velas hasta otro `subscribe` con
  `candleInterval` (A11.1 de Datos); `me` igual a su fila de `rows` cuando está en el top
  (observación de QA). Sin cambio de `CONTRACT_VERSION`.

## P5 — Producción local con Caddy, un solo origen e IP real

- **Objetivo:** la plataforma completa corriendo con la compose de producción en local, detrás de
  Caddy con HTTPS.
- **Archivos:** `infra/Caddyfile`, `infra/compose.prod.yml`, los Dockerfile de `api` y
  `market-data`, `.env.example` y un ADR de producción con el siguiente número libre de
  `docs/adr/`. El build de `web` (`apps/web/dist`) lo sirve Caddy como archivos estáticos. La
  imagen de `api` debe incluir el CLI de Prisma y `apps/api/prisma/migrations`, porque P6 migra
  con ella.
- **Rutas** (tabla de ADR-0004):
  - `/api/*` → `api` sin el prefijo `/api`;
  - `/market/*` → `market-data` sin el prefijo `/market`;
  - `/ws/account` → `api`;
  - `/ws/market` → `market-data`;
  - cualquier otra ruta → archivo estático o `index.html`. Esto se lo prometiste al Frontend.
- **IP real del cliente** (pedido del Gerente, 2026-11-24):
  - red interna con subred fija (por ejemplo `172.30.0.0/24`) e IP fija para Caddy;
  - `API_TRUST_PROXY` con exactamente esa IP;
  - en Caddy, `header_up X-Forwarded-For {remote_host}` y sin `trusted_proxies`, para que una
    cabecera falsa del cliente se reemplace;
  - solo Caddy publica puertos (80 y 443): el puerto de la API no se abre en el servidor;
  - en `.env.example`, reemplazar el ejemplo `172.18.0.0/16` por la IP fija de Caddy.
  - Si algún día se pone una CDN delante, Caddy necesitará `trusted_proxies`.
- **Acuerdos que debe cumplir:**
  - un solo contenedor `api`;
  - `NODE_ENV=production`, que decide el `Secure` de las cookies `coin_session` y `coin_device`;
  - `FEED=live` en producción;
  - `API_ALLOWED_ORIGINS=https://<dominio>`, obligatoria en producción: sin ella la API no
    arranca (aviso del Gerente, 2026-12-04). Llega con la tarea 5 del Backend, en curso: todavía
    no está en `main`. Va en la compose de producción y en el `.env` del servidor;
  - secretos solo en el servidor, nunca en el repo.
- **Depende de:** nada para correrlo en local. Caddy usa `tls internal` para `https://localhost`.
- **Tests de aceptación (en local):**
  1. la web carga en `https://localhost/`, y al recargar `/ingreso` se recibe `index.html`;
  2. `/api/health` y la salud de `market-data` responden 200 a través de Caddy;
  3. el WebSocket de `/ws/market` se conecta;
  4. con `RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN` bajo (por ejemplo 20), logins fallidos sin cookie y
     con un `X-Forwarded-For` falso distinto en cada intento igual reciben 429 al pasar el techo;
  5. en el log de la API, `ip` es la del cliente: ni la de Caddy ni la falsa.
- **Entregable:** PR con los archivos, el ADR y el resultado de las 5 pruebas.
- **Estado:** en PR (`feat/infra-prod-local`), aprobado el 2026-12-04. Las 5 pruebas pasaron en
  local con `FEED=live` (ADR-0006, "Consecuencias"). Archivos: `infra/docker/*.Dockerfile`,
  `infra/Caddyfile`, `infra/compose.prod.yml`, `.dockerignore`, `.env.example` y ADR-0006.

## P6 — Scripts de despliegue, rollback, respaldo y restauración

- **Objetivo:** operar un VPS Linux con Docker sin pasos manuales sueltos.
- **Archivos:** `infra/scripts/deploy.sh`, `rollback.sh`, `db-backup.sh` y `db-restore.sh`. Si
  ayuda, alias en `package.json`.
- **Diseño:**
  - `deploy.sh <commit>`: respaldo previo; build de las imágenes del commit; migraciones con
    `docker compose run --rm api` (`db:migrate`); `up -d`; chequeo de salud; registro del commit
    desplegado y del anterior.
  - `rollback.sh`: vuelve al commit anterior en menos de 5 minutos. Las migraciones solo van hacia
    adelante: si una no es compatible, se restaura el respaldo previo al despliegue.
  - `db-backup.sh`: `pg_dump -Fc` a `/srv/coin/backups/`, con fecha y motivo, y rotación. La copia
    fuera del servidor la decide el Gerente según el proveedor.
  - `db-restore.sh <archivo>`: restaura en una base limpia y reconcilia. La suma de
    `ledger_entries` de cada cuenta debe coincidir con su saldo (`docs/engine-rules.md`).
- **Depende de:** P5.
- **Tests:** en local con la compose de producción: respaldo → borrar el volumen → restaurar →
  reconciliar. Además, desplegar dos commits y hacer rollback midiendo el tiempo.
- **Entregable:** PR con los scripts y la salida de esas pruebas.

## P7 — Runbook en borrador

- **Objetivo:** que cualquiera pueda operar el evento.
- **Archivos:** `docs/runbook.md` (nuevo).
- **Contenido mínimo:**
  - despliegue, rollback, respaldo y restauración, con los comandos de P6;
  - caída del feed: `status` obsoleto en todos los símbolos o `market-data` degradado;
  - caída de la base: la salud de la API en `degraded`;
  - caída del servidor: servidor nuevo, restauración del respaldo y DNS;
  - **la API no arranca:** lo primero que se revisa es `API_ALLOWED_ORIGINS` en el `.env` del
    servidor (obligatoria en producción, llega con la tarea 5 del Backend). También se nombra en
    despliegue y en servidor nuevo;
  - **alerta del 50 %:** la API escribe `warn` con el mensaje "login: la IP pasó del 50 % de su
    techo de fallos" y el campo `ip`, una vez por IP y por ventana
    (`apps/api/src/modules/routes.ts`). Hay que avisar por el canal que elija el Gerente;
  - **plan B del techo por IP:** subir `RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN` en el entorno de
    producción y reiniciar solo `api`. Criterio de Go de QA: como máximo 5 minutos desde la
    alerta del 50 % hasta que los dispositivos nuevos vuelven a entrar (`docs/qa/plan.md`);
  - **borrados de reparto** (G6 del Backend, D-20), los dos a cargo del Gerente y en
    `/srv/coin/private/`:
    1. `asistentes.codes.csv`, al terminar de repartir los códigos;
    2. `asistentes.cuentas.csv` y `asistentes.csv`, después del premio de los 30 días y su
       auditoría (D-19);
  - congelamiento de código 7 días antes del evento.
- **Depende de:** el borrador se puede empezar ya; los comandos exactos salen de P5 y P6.
- **Verificación:** QA lo usa en el simulacro de staging (ráfaga de apertura con script hostil).

## P8 — Ruleset de `main`

- **Objetivo:** que un PR en rojo no se pueda fusionar.
- **Lo hace el Gerente** en GitHub: Settings → Rules → Rulesets → New branch ruleset:
  - nombre "main protegida", Enforcement Active, target la rama por defecto, sin bypass;
  - Restrict deletions y Block force pushes;
  - Require a pull request con 0 aprobaciones: todos los PR salen de la misma cuenta y GitHub no
    deja aprobar un PR propio;
  - Require status checks con "Lint, test y build" y "Require branches to be up to date".
- **Verificación:** `curl -s https://api.github.com/repos/jelondonom/CoinTradingLabs/rules/branches/main`
  ya no responde `[]`.
- **Ojo:** si el repo vuelve a ser privado, GitHub Free no permite rulesets.

## P9 — Staging

- **Objetivo:** staging con HTTPS, igual a producción.
- **Depende de:**
  - D-06;
  - el servidor creado por el Gerente, con acceso SSH que configura él;
  - un subdominio que apunte al servidor;
  - P5 y P6.
- **Primer paso, antes del plan mensual** (Gerente, 2026-12-03): en una máquina por horas de la
  región elegida, la prueba de salida a Binance de `docs/hosting-opciones.md`. Si falla, se cambia
  de región antes de pagar nada más.
- **Pasos:** Docker en el servidor; carpetas `/srv/coin/{env,backups,private}`; secretos solo
  ahí; `deploy.sh`; respaldo y restauración probados en un servidor limpio (`docs/qa/plan.md`
  §4.6).
- **Verificación:**
  - certificado válido;
  - pruebas de aceptación de P5 contra el dominio;
  - en el log, la IP de cada cliente y no la de Caddy;
  - QA puede correr k6 de 500 WebSocket, la ráfaga de login y ZAP.
- **Entregable:** URL de staging y el commit desplegado, informados al Gerente.

## Decisiones pendientes del Gerente

| Decisión                                   | Afecta a          | Recomendación                                                                       |
| ------------------------------------------ | ----------------- | ----------------------------------------------------------------------------------- |
| D-06: hosting y región                     | P9                | Elegir entre las opciones de P3                                                     |
| Dominio o subdominio por entorno           | P5 (local no), P9 | Un subdominio para staging y otro para producción                                   |
| Canal de alertas (aviso del 50 %, caídas)  | P7                | `cron` en el servidor que lea los logs y avise por un canal que se lea en el evento |
| Activar el ruleset                         | P8                | Activarlo ya, con el repo público                                                   |
| `minimatch` si el override rompe el lint   | P1                | Riesgo aceptado: es moderada y solo de desarrollo                                   |
| Fecha del evento (congelamiento de 7 días) | P7                | [SIN VERIFICAR]: no está en el repo                                                 |
