# Plan de ejecución del Arquitecto — V0.1

Fecha: 2026-12-02 · `main` revisado en `0662a68` · Dueño: Agente Arquitecto + DevOps.
Resumen y reglas del rol: `docs/agents/arquitecto-devops.md` (PARTE C).

Cada paso sigue el flujo del rol: plan → OK del Gerente → carpeta propia
(`git worktree add -b <rama> ../ctl-arquitecto-<tarea> origin/main`) → `pnpm test` y `pnpm lint`
→ `/code-review` → PR con la plantilla. El merge lo hace el Gerente.

## Orden y estado

| Paso | Qué                           | Casilla de la checklist          | Depende de                      | ¿Se puede ya? | Sesiones |
| ---- | ----------------------------- | -------------------------------- | ------------------------------- | ------------- | -------- |
| P1   | Alertas de `pnpm audit`       | Global: cero Críticos o Altos    | 2026-12-12 (D-30)               | En PR         | 0,5      |
| P2   | `AGENTS.md` alineado con D-21 | —                                | Nada                            | Hecho (#54)   | 0,1      |
| P3   | Opciones de hosting           | Opciones de hosting (D-06)       | Nada                            | Hecho (#50)   | 0,5      |
| P4   | Contrato 2.1                  | Pedido del Gerente               | Nada                            | Hecho (#46)   | 1        |
| P5   | Producción local con Caddy    | Caddy con HTTPS y un solo origen | Nada                            | Hecho (#57)   | 1,5      |
| P6   | Scripts de operación          | Scripts de despliegue…           | P5                              | Hecho (#60)   | 1        |
| P7   | Runbook en borrador           | `docs/runbook.md`                | P5, P6 (comandos)               | Hecho (#65)   | 0,5      |
| P7.1 | Script de alertas (D-32)      | —                                | P6, P7                          | En PR         | 0,5      |
| P8   | Ruleset de `main`             | —                                | Gerente                         | No            | 0        |
| P8.1 | E2E de Playwright en el CI    | —                                | Nada                            | En PR         | 0,5      |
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
  - `'foreground-child>cross-spawn'` en **≥ 7.1.1**, no 7.1.0: la alerta alta GHSA-w3gc-668g-rf8f
    solo se cierra en 7.1.1 (aviso de QA por el Gerente, 2026-12-05). Se aplica el 2026-12-12
    (D-30) y debe cubrir las dos rutas (Prisma y ESLint);
  - para `minimatch`, probar `'@typescript-eslint/typescript-estree>minimatch': ^11.0.8`. Si
    `pnpm lint` falla con esa versión, no se fuerza: se documenta como riesgo aceptado (solo
    desarrollo) en el PR y se avisa al Gerente.
- **Depende de:** nada.
- **Entregable:** PR `chore(deps)` con el lockfile actualizado.
- **Tests:** `pnpm test`, `pnpm lint`, `pnpm build`, `pnpm --filter @coin/api exec prisma
validate`.
- **Verificación:** `pnpm audit` sin críticas ni altas.
- **Estado (2026-12-12):** en PR (`chore/deps-cross-spawn`). `cross-spawn` 7.1.1 exacta en las dos
  rutas (`eslint>cross-spawn` y `foreground-child>cross-spawn`, la de Prisma): es la única versión
  corregida con dos semanas publicada (7.1.2 salió el 2026-11-29). `minimatch` 11.0.9 en
  `typescript-estree`, por la misma regla; `pnpm lint` pasa con ella. `pnpm audit`: 0 críticas,
  0 altas, 0 moderadas y 1 baja (GHSA-3924-r96c-gp9w, `minimatch` ≤ 11.0.9, solo desarrollo, se
  corrige en 11.0.10). La casilla de `pnpm audit` es de QA: la vuelve a marcar QA.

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
    arranca (aviso del Gerente, 2026-12-04). En `main` desde la tarea 5 del Backend (#62). La
    compose la arma desde `COIN_DOMAIN`;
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

## P5.1 — `DATABASE_URL` para market-data (G4 de Datos)

- **Pedido del Gerente (2026-12-10):** market-data lee la base desde el paso 4a de Datos (velas de
  1m e instrumentos operables). Va primero porque frena ese merge.
- **Cambio:** en `infra/compose.prod.yml`, market-data recibe `DATABASE_URL` con el mismo usuario
  de la base que la API y espera a que `postgres` esté sano; `.env.example` lo dice. Sigue sin el
  archivo de secretos (no ve `AUTH_TOKEN_SECRET`). `db-restore.sh` ya para market-data antes de
  recrear la base.
- **Verificación:** `docker compose config` muestra la variable y la dependencia.
- **Estado:** en PR (`fix/compose-market-data-db`).

## P6 — Scripts de despliegue, rollback, respaldo y restauración

- **Objetivo:** operar un VPS Linux con Docker sin pasos manuales sueltos.
- **Archivos:** `infra/scripts/{lib,deploy,rollback,db-backup,db-restore}.sh`. Sin alias en
  `package.json`: en el servidor no hay pnpm.
- **Diseño** (aprobado con ajustes el 2026-12-05; detalle en ADR-0006):
  - `deploy.sh <commit>`: revisa `coin.env` (permisos 600, `POSTGRES_PASSWORD` de 24 o más letras
    y números, `AUTH_TOKEN_SECRET` de 32 o más); respaldo `pre-deploy`; `git archive` del commit a
    `/srv/coin/releases/`; build con `COIN_IMAGE_TAG=<commit>`; `run --rm migrate`;
    `up -d --wait`; salud por Caddy; guarda el commit actual y el anterior.
  - Si la salud falla, vuelve solo a las imágenes anteriores. Las migraciones deben ser compatibles
    hacia atrás; si una nueva no lo parece, se detiene sin revertir y dice cómo volver.
  - `rollback.sh`: imágenes y compose del commit anterior, sin build y sin tocar la base.
  - `db-backup.sh`: `pg_dump -Fc` a `/srv/coin/backups/`, con fecha y motivo; guarda 72; el
    pre-deploy más reciente no cuenta. Cron sin instalar (cada hora; cada 15 minutos en el
    congreso), para el runbook. La copia fuera del servidor va en P9.
  - `db-restore.sh <archivo> --yes`: respaldo de seguridad, restauración y reconciliación de cada
    cuenta contra `ledger_entries` (`docs/engine-rules.md` §9); si no cuadra, la API queda apagada.
- **Depende de:** P5.
- **Tests:** en local con la compose de producción: a) respaldo → borrar el volumen → restaurar →
  reconciliar; b) un saldo alterado hace fallar la reconciliación; c) dos commits y rollback
  cronometrado; d) salud rota → vuelta automática; e) migración no compatible y salud rota → se
  detiene sin revertir; además, el candado frena un respaldo y un deploy durante una restauración.
  Revisión con shellcheck (imagen Docker, solo local).
- **Estado:** hecho (#60). Pruebas del 2026-12-05, todas bien: rollback en 10 s,
  vuelta automática en 9 s, restauración en 11 s.
- **Entregable:** PR con los scripts y la salida de esas pruebas.

## P6.1 — Copia de respaldos fuera del servidor (plan; nada en la nube aún)

- **Pedido y respuestas del Gerente (2026-12-13):** Oracle Object Storage dentro del Always Free
  (D-36), sin costo. S3: solo producción; staging lo prueba una vez con un ciclo de vida de 1 día.
  S4: regla de retención de 35 días, nunca bloqueada. S5: cifrada con gpg; corregida el mismo día a un
  par de llaves (C1 a C3, abajo). Las credenciales nunca van al repo.
- **Límites del Always Free** (documentación de Oracle, 2026-12-13): 20 GB en total sumando
  Standard, Infrequent Access y Archive; 50.000 llamadas a la API al mes; en la región de origen.
  Qué pasa si una cuenta Free Tier pasa el límite: no lo dice [SIN VERIFICAR].
- **Bucket** `coin-backups` en la región de origen: nivel Standard (Archive cobra un mínimo de 90
  días), privado, sin versiones (versiones y retención no se pueden combinar).
- **Credencial:** una URL pre-autenticada de solo escritura ("Permit object writes", sin listar,
  vence el 2027-12-31). No sirve para leer, listar ni borrar. Oracle la muestra una sola vez: vive
  solo en `/srv/coin/env/offsite.env` (600) y en el gestor del Gerente. Sin CLI de Oracle ni
  llaves de API: se sube con `curl -X PUT`. Si el usuario que la creó pierde permisos, deja de
  servir.
- **Cifrado (S5, corregida por el Gerente el 2026-12-13, C1 a C3):** el cron cifra cada noche sin
  nadie presente; con una frase, esa frase tendría que vivir en el servidor. Por eso se cifra con un
  **par de llaves gpg**:
  - **C1:** solo la **llave pública** entra al servidor; cifra, pero no abre las copias.
  - **C2:** el Gerente crea el par en su PC con Gpg4win. El Arquitecto le da los pasos exactos
    con el PR de `db-offsite.sh`.
  - **C3:** la llave privada exportada y su frase, en el gestor de contraseñas del Gerente, y una
    segunda copia de la llave fuera de línea, en una USB.
  - La llave privada y su frase nunca van al chat, al repo ni al servidor. Sin ellas, ninguna copia
    se puede restaurar (runbook §4).
- **Script `db-offsite.sh`** (PR aparte): una vez al día, por cron, toma el respaldo horario más
  reciente, lo comprueba con `pg_restore --list`, lo cifra y lo sube como
  `coin-<fecha>-daily.dump.gpg`. Si pesa más de 450 MB no lo sube y escribe `ERROR` (35 × 450 MB ≈
  16 GB < 20 GB). Unas 30 llamadas al mes.
- **35 días:** una regla de retención de 35 días (sin bloquear: bloquearla no se deshace) impide
  sobrescribir o borrar una copia con la URL. Una regla de ciclo de vida borra lo de más de 36 días;
  necesita la política de IAM `Allow service objectstorage-<región> to manage object-family in
compartment <compartimento>`.
- **Lo que hace el Gerente en la consola** (va a la guía cuando llegue la hora): crear el bucket,
  la política de IAM, la retención, el ciclo de vida y la URL; crear en su PC el par de llaves gpg
  y pasar solo la pública.
- **Verificación (en staging, una vez):** subir una copia; comprobar que la URL no deja listar ni
  leer; ver que el ciclo de 1 día la borra. **La restauración la prueba el Gerente:** baja la copia
  y la descifra en su PC con su llave privada; el `.dump` descifrado (no la llave) pasa a staging y
  se restaura con `db-restore.sh` (plan de QA §4.6). Después se apaga en staging.
- **Script (Gerente, 2026-12-13):** `infra/scripts/db-offsite.sh`, en PR
  (`chore/infra-db-offsite`). Cifra solo con la llave pública, directo desde su archivo
  (`--recipient-file`, sin llavero ni agente de gpg); si el archivo trae una privada, se niega.
  Comprueba que la copia quedó cifrada para esa llave. Sale con 1 si falla gpg, la subida o
  `pg_restore --list`. Pasos de Gpg4win para el Gerente: guía P9, sección F. Runbook §4.2.
- **Verificación (2026-12-13, en local con GnuPG 2.4, un `postgres:17-alpine` suelto y un servidor
  PUT falso; nada en Oracle):** sube un respaldo nuevo y no repite el mismo; con el servidor en 500
  reintenta, sale con 1 y lo sube en la vuelta siguiente; sale con 1 con una llave privada, una
  llave vencida, un respaldo dañado, una URL que no es de Oracle, una copia de más del máximo y
  sin postgres. Las 3 copias recibidas se abren con la llave privada de prueba y son idénticas al
  respaldo. La URL no sale en el log. shellcheck limpio.
- **Estado:** script en PR; la configuración en Oracle y la prueba de restauración del Gerente
  esperan a staging (P9).

## P7 — Runbook en borrador

- **Objetivo:** que cualquiera pueda operar el evento.
- **Archivos:** `docs/runbook.md` (nuevo).
- **Contenido mínimo:**
  - despliegue, rollback, respaldo y restauración, con los comandos de P6;
  - las dos líneas de cron de `db-backup.sh` (cada hora; cada 15 minutos los 2 días del
    congreso), que instala el Gerente;
  - **deploy detenido por una migración no compatible:** `rollback.sh --force` y después
    `db-restore.sh` con el respaldo `pre-deploy` que indica el script;
  - caída del feed: `status` obsoleto en todos los símbolos o `market-data` degradado;
  - caída de la base: la salud de la API en `degraded`;
  - caída del servidor: servidor nuevo, restauración del respaldo y DNS;
  - **la API no arranca:** lo primero que se revisa es `API_ALLOWED_ORIGINS` (obligatoria en
    producción; la compose la arma desde `COIN_DOMAIN` de `coin.env`). También se nombra en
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
- **Estado:** en PR (`docs/runbook`), plan aprobado el 2026-12-05 con `infra/scripts/compose.sh`
  (P7-1), solo el comando manual para la alerta del 50 % (P7-2: el script de alertas va en su
  propio paso cuando el Gerente confirme el canal) y el congelamiento como "fecha del evento − 7
  días" (P7-3). Prueba local del 2026-12-05: plan B en 8 s desde la alerta hasta que entra un
  dispositivo nuevo; `restart` no relee `coin.env` y `up -d --no-deps` sí; casos 5.1 a 5.3
  reproducidos. Fusionado en #65.

## P7.1 — Script de alertas (D-32)

- **Objetivo:** que el equipo se entere sin mirar logs del aviso de login del 50 %, del feed
  caído y de la salud degradada o sin respuesta.
- **Archivos:** `infra/scripts/alert-check.sh` (nuevo), `lib.sh` (`file_value`, `lock_busy`),
  `docs/runbook.md` §9, §6.1 y §1, `.env.example`.
- **Decisiones del Gerente (2026-12-06):** webhook genérico, sin cambiar código para Slack,
  Discord o Telegram; A1 la URL en `/srv/coin/env/alert.env` (600), aparte de `coin.env`: la API
  no la recibe; A2 cuerpo por defecto con `text` y `content`, Telegram con
  `COIN_ALERT_WEBHOOK_BODY`; A3 recordatorio cada 15 minutos mientras siga mal. El canal es solo
  del equipo que opera, nunca de los participantes.
- **Cómo funciona:** cron cada minuto, una vuelta a la vez (`flock`); avisa al cambiar de estado
  (`ALERTA`, `recuperado`) y repite (`SIGUE`); no revisa la salud con el candado de un deploy,
  rollback o restauración, ni el feed en los primeros 60 s de market-data; si el webhook falla, no
  guarda el estado y reintenta (el aviso de login, hasta una hora atrás); si Docker no responde,
  la salud por Caddy avisa igual. La URL no va al log ni a `ps`.
- **Verificación:** prueba local del 2026-12-06 con la compose de producción y un receptor de
  webhook: `--test`; aviso de login con la IP tras 12 fallos (una sola vez); con el webhook caído
  el aviso de login no se pierde (reintento con 20 minutos de atraso simulados); API degradada
  con `postgres` parado, recordatorio y `recuperado`; webhook con 500 → `exit 1` y reintento;
  market-data o API paradas → "no responde"; Redis parado → API y market-data degradados;
  candado vivo → no revisa, candado muerto → sí; feed caído con el WebSocket de Binance
  inalcanzable → nada a los 17 s, alerta a los 69 s y `recuperado`; cuerpo de Telegram; sin URL
  → solo log; JSON válido con comillas, `&` y `%s` en el mensaje. En Linux (contenedor): sin
  Docker sigue y avisa por la salud; con `flock` tomado, la vuelta se salta. shellcheck limpio.
- **Falta:** el canal real (probablemente un grupo de Telegram); con él, `--test` en staging (P9).
- **Estado:** en PR (`feat/infra-alertas`).

## P7.2 — `pnpm dev` sin pasos manuales (casilla global)

- **Plan aprobado (Gerente, 2026-12-12):** `pnpm dev` corre `db:setup` (migraciones y semilla de
  `@coin/api`) después de compilar `packages/shared` y antes de las apps. La semilla ya se podía
  repetir sin duplicar.
- **D1:** `db:migrate` lee `../../.env` como `db:seed` (una línea en `apps/api/package.json`, con
  aviso al Backend por el Gerente): antes, con otro `DATABASE_URL` en `.env`, migraba una base y
  sembraba otra.
- **D2:** la casilla se marca con la prueba en un Postgres temporal (puerto 55432); el Gerente la
  confirma desde cero en su máquina.
- **Estado:** en PR (`feat/dev-db-setup`).

## P7.3 — Alerta de foto del ranking vencida (tarea 9 del Backend)

- **Pedido del Gerente (2026-12-12):** la API deja un error si una foto del ranking no se toma por
  llegar más de 15 min tarde. `alert-check.sh` lo avisa y el runbook dice qué revisar y que la
  decisión es del Gerente.
- **Cambio:** `alert-check.sh` lee una sola vez los logs de `api` y busca el aviso de login y el
  campo fijo `"alert":"leaderboard_snapshot_expired"`, cada uno con su archivo de estado; si el
  webhook falla, se reintenta. Runbook §5.5 nuevo y una fila en §9.
- **Depende de:** el PR del Backend con el error (`feat/api-ranking-respaldo`). Sin él, el aviso
  no sale nunca, pero tampoco falla.
- **Verificación:** 2026-12-12, con un contenedor falso de `api` y un receptor de webhook: un aviso
  por foto vencida, no se repite, con el webhook caído se reintenta junto al de login, y dos
  fotos en una vuelta van en un solo aviso. shellcheck limpio.
- **Estado:** en PR (`feat/infra-alerta-ranking`).

## P9.0 — Semilla de producción en `deploy.sh` (S3 del Gerente, 2026-12-12)

- **Por qué:** `deploy.sh` migraba pero no cargaba los 31 instrumentos; en un servidor nuevo no se
  podía operar.
- **Cambio:** después de migrar y antes de levantar los servicios, `run --rm --no-deps api node
dist/db/seed.js` con la imagen nueva. Se puede repetir y en producción no crea cuentas.
- **Verificación:** 2026-12-12, primer deploy local con la compose de producción en base vacía:
  31 instrumentos, 0 usuarios, 0 competencias y market-data sano; la semilla otra vez, los mismos
  conteos. shellcheck limpio.
- **Estado:** en PR (`fix/deploy-semilla`).

## P9.1 — Prueba de humo tras cada deploy (`smoke-staging.sh`)

- **Pedido del Gerente (2026-12-13):** revisar HTTPS, `/api/health`, el WebSocket de mercado y un
  precio fresco; salir con 1 si algo falla. Se corre a mano tras el deploy (S1); falla si el
  certificado vence en menos de 14 días (S2).
- **Cómo:** `curl` por Caddy con `--resolve` (certificado validado, salvo `localhost`), `openssl`
  para el vencimiento, y el WebSocket con el Node de la imagen de la API desplegada, en la red de la
  compose hacia la IP de Caddy. Importa `WS_MARKET_PATH`, `staleAfterMs`, `MAX_TICK_FUTURE_MS` y
  `symbolSchema` de `@coin/shared`. Sin dependencias nuevas.
- **Verificación (2026-12-13, compose de producción en local, `FEED=live`):** todo bien → 0 con
  BTCUSD y EURUSD. Sale con 1, diciendo qué falló, con: un símbolo fuera del contrato,
  market-data parado, market-data arriba sin llegar a Binance (`feed down` y `stale:true`), la API
  parada, Caddy parado, un dominio que no es el del certificado y Docker caído. shellcheck limpio.
  El vencimiento del certificado se prueba en staging (`localhost` lo omite).
- **Estado:** en PR (`chore/infra-smoke-offsite`).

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

## P8.1 — E2E de Playwright en el CI (pedido del Gerente, 2026-12-17)

- **Objetivo:** que cada PR valide el flujo del participante sin cargar la máquina de QA. Reemplaza
  la decisión del 2026-12-12 (P2 de QA: "no en el CI").
- **Costo: 0.** Repo público y `ubuntu-latest`; nunca las "larger runners", que cobran.
- **Cambio:** trabajo "E2E (Playwright)" en `ci.yml`, en paralelo con "Lint, test y build", con
  Postgres 17 y Redis 8. Corre en todos los PR, un worker, sin reintentos. Playwright se detiene a
  los 10 minutos y el trabajo a los 15, para alcanzar a guardar las trazas.
- **Trazas:** si falla, 7 días en la corrida. Solo cuentas sintéticas de una base que ya se borró;
  si algún día traen otra cosa, se apagan y se avisa al Gerente.
- **Verificación (2026-12-17, en GitHub, rama de prueba ya borrada):** 4 corridas en verde (#244,
  #245, #246 y #250, la última con la versión final); el trabajo tarda entre 84 y 160 s. Con
  `position-confirm` renombrado a propósito (#248), rojo solo en el paso 5, en móvil y escritorio,
  y la traza guardada. Las #247 y #249 fallaron por errores de los commits temporales en `ci.yml`,
  no por el E2E.
- **Obligatorio para fusionar:** después de 10 corridas seguidas sin fallos falsos (Gerente), y
  cuando el Gerente active P8. La cuenta empieza con la corrida de este PR.
- **Falta:** sumar el caso Q10 (caída del feed) cuando QA lo tenga en `main`.
- **Estado:** en PR (`ci/e2e-playwright`).

## P9 — Staging

- **Objetivo:** staging con HTTPS, igual a producción.
- **Depende de:**
  - D-06;
  - el servidor creado por el Gerente, con acceso SSH que configura él;
  - un subdominio que apunte al servidor;
  - P5 y P6.
- **Primer paso, antes del plan mensual** (Gerente, 2026-12-03): en una máquina por horas de la
  región elegida, la prueba de salida a Binance de `docs/hosting-opciones.md`: los dos WebSocket
  del feed y los dos REST de velas (`api.binance.com/api/v3/klines` y
  `fapi.binance.com/fapi/v1/klines`, que el paso 2 de Datos pide al arrancar; Gerente,
  2026-12-05). Si falla cualquiera, se cambia de región antes de pagar nada más.
- **Copia diaria fuera del servidor** (Gerente, 2026-12-05): un respaldo al día en el Object
  Storage del proveedor, guardado 35 días.
- **Pasos:** Docker en el servidor; carpetas `/srv/coin/{env,backups,private}`; secretos solo
  ahí; `deploy.sh`; respaldo y restauración probados en un servidor limpio (`docs/qa/plan.md`
  §4.6).
- **Verificación:**
  - certificado válido;
  - pruebas de aceptación de P5 contra el dominio;
  - en el log, la IP de cada cliente y no la de Caddy;
  - QA puede correr k6 de 500 WebSocket, la ráfaga de login y ZAP.
- **Entregable:** URL de staging y el commit desplegado, informados al Gerente.
- **Estado (2026-12-10):** guía del Gerente en `docs/infra/p9-guia-gerente.md` (presupuesto de
  1 USD, máquina A1 2/4 en la región de origen y prueba de Binance). Ajustes del Gerente
  (D-35 a D-37): cuenta ya creada y en Free Tier, sin plan B de pago, Telegram en junio de 2027.
  Si la prueba pasa, esa máquina queda como staging (P9-1). Ojo: el Free Tier da 2 OCPU y 12 GB
  de A1 en total, así que staging usa todas las OCPU gratis.
- **Plan del primer despliegue (aprobado por el Gerente, 2026-12-12):**
  - **S1:** el Arquitecto corre los comandos por SSH desde el PC del Gerente, paso a paso y con
    su OK para empezar. El Gerente carga la llave en el `ssh-agent`; la llave privada nunca se
    copia ni se muestra.
  - **S2:** dominio de staging `cointradinglabs-staging.duckdns.org` (DuckDNS está en la Public
    Suffix List: el límite de Let's Encrypt no se comparte). La IP reservada se verifica en la
    consola; si el Free Tier no la incluye, el runbook dirá cómo actualizar DuckDNS. El dominio de
    producción se decide en 2027.
  - **S3:** `deploy.sh` corre la semilla de producción tras migrar (P9.0, `fix/deploy-semilla`).
  - **S4:** sin cuentas de prueba con códigos públicos: las de QA llegan con los scripts de la
    tarea 10 del Backend.
  - **S5:** 2 OCPU / 4 GB con swap.
  - **Pasos del Gerente en Oracle y DuckDNS:** sección E de la guía (puertos 80/443 TCP y 443 UDP,
    IP pública y subdominio).
  - **Pasos del Arquitecto en el servidor:** Docker y Compose, swap de 4 GB, reloj sincronizado,
    firewall del servidor para 80 y 443, `/srv/coin` y `coin.env` (600, secretos generados ahí,
    `FEED=live`), `deploy.sh`, verificación (certificado, salud, ticks, IP real, rollback,
    respaldo y restauración) y cron de respaldos y alertas.
  - **Fuera:** copia diaria al Object Storage (plan propio) y Telegram (junio de 2027).

## Decisiones pendientes del Gerente

| Decisión                                   | Afecta a          | Recomendación                                        |
| ------------------------------------------ | ----------------- | ---------------------------------------------------- |
| D-06: hosting y región                     | P9                | Elegir entre las opciones de P3                      |
| Dominio o subdominio por entorno           | P5 (local no), P9 | Un subdominio para staging y otro para producción    |
| Canal de alertas (aviso del 50 %, caídas)  | P7.1              | Grupo de Telegram del equipo; lo confirma el Gerente |
| Activar el ruleset                         | P8                | Activarlo ya, con el repo público                    |
| `minimatch` si el override rompe el lint   | P1                | Riesgo aceptado: es moderada y solo de desarrollo    |
| Fecha del evento (congelamiento de 7 días) | P7                | [SIN VERIFICAR]: no está en el repo                  |
