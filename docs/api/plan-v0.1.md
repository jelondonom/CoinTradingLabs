# Plan del Agente Backend Motor de Trading — V0.1

Actualizado: 2026-12-02, sobre `main` `9bc6a7a`. Fuentes:

- `docs/decisiones-gerente.md` (D-01 a D-32);
- ADR-0004 (contrato v2) y ADR-0005 (contrato 2.1);
- `docs/engine-rules.md`;
- `docs/checklist-v0.md`;
- las decisiones del Gerente G1–G8, G-A, G-B y G-C, y las respuestas del Arquitecto y de QA (al
  final).

Si este plan choca con `decisiones-gerente.md`, manda `decisiones-gerente.md`. Se pone al día en el
PR de cada tarea que lo cambie (G8). El resumen para el sucesor está en la PARTE C de
`docs/agents/backend-motor.md`.

## Reglas de trabajo para cada tarea

- **Rama y carpeta:** `git worktree add -b <tipo>/<tarea> ../ctl-backend-<tarea> origin/main`.
  Dentro: `pnpm install --frozen-lockfile` y `pnpm build:shared`. Al fusionar se borran la rama
  remota, la rama local y la carpeta.
- **Flujo:**
  1. Plan y OK del Gerente.
  2. Código y tests.
  3. `pnpm test` con Postgres y Redis (`pnpm infra:up`; ningún test `skipped`), `pnpm lint` y
     `pnpm build` en la raíz.
  4. `/code-review`.
  5. Traer `main` y repetir los tests.
  6. Push y PR con la plantilla llena.
  7. El merge lo hace el Gerente.
- **Base de pruebas** (Gerente, 2026-12-05; reemplaza la regla del 2026-12-02): la base local
  (`coin_api_test` y las demás `coin_api_test_*`) es del Backend, que corre `pnpm test` sin pedir
  permiso. QA valida sus cambios en el CI, salvo cuando escribe tests de integración nuevos: ahí
  el Gerente avisa al Backend, que no corre tests de integración hasta que la base quede libre.
- **Una sola voz:** lo que haga falta de otro agente se le pide al Gerente en un mensaje G<n>, con
  opciones y recomendación. Nunca directamente a otro agente.
- **Reglas del motor:** si una tarea cambia una regla, actualiza `docs/engine-rules.md` y avisa a QA
  por medio del Gerente. El PR espera al de QA con sus propiedades al día (`AGENTS.md`).
- **D-21:** el PR que arregla un defecto voltea solo su `it.fails`, en cualquier archivo de
  `tests/`, y lo dice en la descripción. Nada más de `tests/`.
- **Migraciones:** nunca `prisma migrate dev`; se generan con `prisma migrate diff` más SQL a mano,
  y se revisa que no quede drift. Toda migración es compatible hacia atrás (Gerente, 2026-12-05):
  la versión anterior del código funciona con la base ya migrada, porque el deploy revierte la
  imagen si la salud falla, pero no la base. Agregar columnas, tablas o índices, o relajar un
  CHECK, sí; borrar o renombrar en el mismo deploy, no. Si hace falta romperla, se avisa en el plan
  y se despliega en dos pasos. Cada plan con migración dice si es compatible y por qué.
- **Dependencias:** solo con OK del Gerente; la versión exacta se confirma en npm y va en el PR.
- **Arnés de QA:** construye `TradingRateLimits` con `loadEnv({}).rateLimits` y arma `TradingDeps`
  a mano. Una variable o dependencia nueva necesita default o ser opcional.
- **Checklist:** las casillas de `docs/checklist-v0.md` se marcan en el mismo PR, solo con evidencia.

## Hecho

| Tarea                                                                | Evidencia                                             |
| -------------------------------------------------------------------- | ----------------------------------------------------- |
| DEF-002: tick con fecha futura (D-11)                                | PR #10                                                |
| DEF-001: redondeo y mínimo de 10 USD (D-01)                          | PR #12 y PR #15                                       |
| Límite de peticiones (D-13)                                          | PR #17                                                |
| Tabla de velas (D-18)                                                | PR #20                                                |
| DEF-003: cantidad fuera de `DECIMAL(28,8)`                           | PR #21                                                |
| Umbral obsoleto por símbolo desde `shared`                           | PR #23 (QA confirmó en Q5)                            |
| Alerta alta de `effect`                                              | PR #30 del Arquitecto, verificado; QA lo cerró en Q10 |
| Tarea 3: errores del contrato, `stale_price` hacia afuera y DEF-004  | PR #34                                                |
| Tarea 4: sesión por cookie, logout y límite de login por dispositivo | PR #40                                                |
| Tarea 6: `GET /account` con `accountResponseSchema`                  | PR #48                                                |
| Tarea 5: WS de cuenta con cookie, `Origin`, 4401, snapshot y eventos | PR #62                                                |
| Listas: `GET /orders` y `GET /positions`                             | PR #67                                                |
| Tarea 7: orden por monto (D-09)                                      | PR #71                                                |
| Tarea 8: `POST /positions/:id/close`                                 | PR #76                                                |
| DEF-006: órdenes con 500 bajo carga (pool agotado)                   | PR #83                                                |
| Tarea 9: ranking (D-25), en vivo y fotos de los cortes               | PR #89                                                |
| Tarea 9: el respaldo de las fotos vence a los 15 min (P1)            | PR de `feat/api-ranking-respaldo`                     |
| DEF-005, arreglo 1: menos consultas por orden                        | PR de `fix/api-orden-consultas`                       |

Con la tarea 4 están hechos:

- el login con `coin_session` y `POST /auth/logout` con lista negra en Redis;
- `coin_device` con 10 fallos por dispositivo y 2.000 por IP, y el dispositivo conocido exento del
  techo;
- G-A, G-B, G-C y los 5 casos de QA en `tests/security/login-device.integration.test.ts`.

## Orden (Gerente, 2026-12-02, G10)

6 → 5 → listas (`GET /orders` y `GET /positions`) → 7 → 8 → 9. La 10 (scripts) se puede hacer
con datos inventados, y la 11 va al final. Motivo: el Frontend necesita primero el WS de cuenta
(saldo y equity en vivo); las listas, después, para posiciones e historial, que va tras la tarea 7.

## Paso 1 — Tarea 6: `GET /account` con `accountResponseSchema` (hecho)

- `get-account.ts` responde `AccountResponse` del contrato; se borró el tipo local `AccountView`.
- `realizedPnl`: suma de `positions.realized_pnl` de la cuenta, abiertas y cerradas.
  `unrealizedPnl`: suma de `marketValue(quantity, bid) − costBasis` de las abiertas.
- Saldo, posiciones y P&L realizado se leen en una transacción de solo lectura con
  `RepeatableRead` (B1, Gerente, 2026-12-02); desde DEF-005, arreglo 1, en una sola consulta con la
  misma garantía (P2, Gerente, 2026-12-17): el invariante
  `equity − initialBalance = realizedPnl + unrealizedPnl` se cumple al centavo.
- Tests "GET /account v2" de `trading.integration.test.ts`: `accountResponseSchema.parse`, el
  invariante en cuenta nueva, compra, venta parcial y cierre, y una posición sin tick valorada a su
  precio de entrada. La misma vista sirve para el snapshot del WS (paso 2).

## Paso 2 — Tarea 5: WS de cuenta (hecho)

Plan aprobado por el Gerente el 2026-12-04. Detalle del comportamiento en `docs/engine-rules.md`
§11 ("WS de cuenta").

- `apps/api/src/ws/account-ws.ts`: `Origin` contra `API_ALLOWED_ORIGINS` (403, también sin
  `Origin`, B3), sesión con la misma `readSession` que REST (`modules/auth/session.ts`), 4401 al
  conectar sin sesión, al vencer y al hacer logout con ese token, snapshot en la cola de la cuenta
  con las últimas `ORDERS_DEFAULT_LIMIT` órdenes (D-27), `ping`/`pong`.
- `apps/api/src/ws/account-events.ts`: `AccountEvents` en memoria (A2), opcional en `TradingDeps`;
  `buildApp` pone uno si falta, así el arnés de QA no cambia.
- `place-order.ts` publica después del commit y dentro de la cola: `order.filled`,
  `position.update` o `position.closed` y `account.update`; un rechazo solo `order.rejected` (B2).
- `API_ALLOWED_ORIGINS` en `env.ts` y `.env.example`, obligatoria en producción.
- Tests: `ws/account-ws.integration.test.ts` (base `coin_api_test_ws`), `ws/account-events.test.ts`,
  `env.test.ts` y el `warn` de G-B en la ruta (D-27) en `trading.integration.test.ts`, con
  `logStream` de `buildApp`.

## Paso 3 — Listas: `GET /orders` y `GET /positions` (contrato 2.1) (hecho)

- **Objetivo:** las listas de ADR-0005, en su propio PR (G10).
- **`GET /orders`** (`ORDERS_PATH`, la misma ruta del `POST`): query con `ordersQuerySchema`
  (`limit` 50 por defecto, 100 como máximo) y respuesta `ordersResponseSchema`
  (`{ orders, nextCursor }`), de la más nueva a la más antigua.
  - Cursor (A9): `base64url("<createdAt en ms>:<id>")`. Orden `createdAt DESC, id DESC`; la página
    siguiente trae las órdenes con `(createdAt, id) < cursor`, así que una orden nueva no corre las
    páginas. Usa el índice `orders (account_id, created_at)`.
  - Un cursor que no se decodifica, sin los dos campos o con un `id` que no es UUID → 400
    `validation_error`. En la última página, `nextCursor: null`.
- **`GET /positions`** (`POSITIONS_PATH`): `positionsResponseSchema`, solo las abiertas, con la
  misma valoración de `GET /account` (A10).
- **Archivos:** `routes.ts`, `modules/orders/order-cursor.ts` (cursor) y `list-orders.ts`
  (consulta), con `order-cursor.test.ts` y `trading.integration.test.ts`.
- **Gerente, 2026-12-05:** plan aprobado; L1 A (misma lectura que `GET /account`); L2 A (`limit`
  fuera de 1–100 → 400).
- **Tests:** esquemas del contrato, paginación sin saltos ni repetidos con una orden nueva en medio,
  cursor inválido → 400, otra cuenta no ve las órdenes y sin sesión → 401.
- **Se verifica:** marca la casilla "`GET` de posiciones, órdenes e historial".
- **Estimado:** 1 sesión.

## Paso 4 — Tarea 7: orden por monto (D-09) (hecho)

- **Objetivo:** aceptar `amountUsd` y guardar `Order.amountUsd`.
- **Archivos:** `engine/market-order.ts` o un helper nuevo en `engine/`, `place-order.ts`,
  `routes.ts`, `dto.ts`, una migración nueva y `docs/engine-rules.md` §5, §6 y §11.
- **Comportamiento:**
  - cantidad = `floor(amountUsd / precio)` a `quantityPrecision` decimales, con el `ask` en compras
    y el `bid` en ventas, y después D-01;
  - sin precio, se guarda `quantity = 0` con su `amountUsd` (A3);
  - si el monto no alcanza una unidad, `invalid_quantity` y `quantity = 0`;
  - un monto que no cabe en la columna → 422 `invalid_quantity` sin orden y con `order.refused`
    (A4);
  - se quita el bloqueo temporal de `place-order.ts`.
- **Migración:** columna `orders.amount_usd`. El CHECK `orders_quantity_positive` pasa a
  `quantity > 0 OR (status = 'rejected' AND amount_usd IS NOT NULL)`. Compatible hacia atrás: la
  columna es nueva y admite nulos, el CHECK solo se relaja (el código viejo siempre guarda
  `quantity > 0`) y el código viejo puede leer una orden con `quantity = 0`, porque `orderSchema`
  acepta `quantity` no negativa.
- **Depende de:** QA, que pone al día sus propiedades en su propio PR antes de fusionar, porque
  cambia una regla del motor.
- **Tests:**
  - motor: floor con `quantityPrecision` de 0 a 8;
  - integración: compra por monto, rechazo con `quantity = 0`, repetición del `clientOrderId` y
    monto que no cabe.
- **Gerente, 2026-12-06:** plan aprobado. T1 A: se acepta un monto con más de 2 decimales; lo
  gastado nunca supera el monto redondeado al centavo hacia arriba (§6). T2 A: venta por más que
  la posición → `insufficient_position`, sin recortar. T3: QA avisado; este PR se fusiona después
  del de QA con sus propiedades, y si salen como `it.fails`, se voltean aquí (D-21).
- **Hecho así:** `executeAmountOrder` y `quantityForAmount` en el motor, aparte de
  `executeMarketOrder`, cuya firma y resultado no cambian (el arnés de QA lo usa con `toEqual`).
  Migración `20261206000000_order_amount`.
- **Estimado:** 1 sesión.

## Paso 5 — Tarea 8: `POST /positions/:id/close` (hecho)

- **Objetivo:** con `closePositionRequestSchema` (`{ clientOrderId }`), vender la posición completa
  al `bid`, aunque valga menos de 10 USD (D-31).
- **Archivos:** `routes.ts`, `place-order.ts` (refactor para recibir lado, símbolo y cantidad ya
  resueltos) y `trading.integration.test.ts`.
- **Comportamiento:**
  - 201 si es nueva, 200 si repite el `clientOrderId`;
  - posición ajena o ya cerrada → 404 sin revelar si existe (D-27);
  - `:id` que no es UUID → 400;
  - sin precio → orden rechazada guardada;
  - cuenta en el límite D-13 de órdenes.
- **Depende de:** nada (D-27 resolvió el 404).
- **Tests:** cierre, repetición, otra cuenta, posición ya cerrada, tick obsoleto y dos cierres a la
  vez.
- **Se verifica:** marca la casilla "Orden por monto (D-09) y `POST /positions/:id/close`".
- **Gerente, 2026-12-10:** plan aprobado; C1 A (un `clientOrderId` ya usado devuelve la orden
  original con 200, como en `POST /orders`).
- **Hecho así:** `placeOrder` y `closePosition` comparten `runOrder`; en un cierre, el símbolo y
  la cantidad salen de la posición, que se vuelve a buscar abierta y de la cuenta con la cuenta
  bloqueada. Tests "POST /positions/:id/close (tarea 8)" y el del WS.
- **Estimado:** 1 sesión.

## Paso 6 — Tarea 9: ranking (D-25)

- **Objetivo:** `GET /leaderboard?cutoff=live|two_day|thirty_day` (`LEADERBOARD_PATH`), con caché,
  el desempate de D-25 y las fotos inmutables del día 2 y del día 30.
- **Comportamiento:**
  - una sola competencia que termina a los 30 días, más un corte al final del día 2 (G5);
  - exige sesión (401); query `leaderboardQuerySchema` y respuesta `leaderboardResponseSchema`,
    top `LEADERBOARD_TOP_N`, con los valores importados de `@coin/shared`;
  - `live` no se guarda: se calcula en memoria con caché de pocos segundos, nunca en cada petición
    (A8). El enum `leaderboard_cutoff` se queda con `two_day` y `thirty_day`;
  - una foto por corte y por cuenta, con trigger que no deja cambiar ni borrar filas, tomada en una
    transacción a la hora del corte. Migración: la llave única deja de incluir `taken_at`.
    Compatible hacia atrás: ningún código anterior lee ni escribe `leaderboard_snapshots`, así
    que cambiar su llave y agregar el trigger no afecta a la versión anterior;
  - `return_pct` sigue como fracción en `DECIMAL(12,6)`: se trunca hacia −∞ antes de guardar y se
    multiplica por 100 solo al armar la respuesta (5,12349 % → `5.1234`; −5,12341 % → `-5.1235`);
  - desempate D-25: mayor retorno; luego menos fills; luego la hora más temprana del último fill
    (sin fills, la creación de la cuenta). Puestos seguidos desde 1;
  - `me` va siempre (también dentro del top, con `isMe` en esa fila); `null` solo si la cuenta no
    tiene puesto en ese corte;
  - una foto que todavía no existe → 404 `not_found`.
- **Depende de:** la fecha del corte del día 2 (Gerente), solo para producción; los tests usan
  fechas inventadas.
- **Tests:** foto inmutable, una por corte, truncado con negativos, orden de D-25 con empates
  armados a mano, la respuesta pasa el esquema y coincidencia con `audit:leaderboard` de QA (D-19).
- **Se verifica:** marca la casilla "Ranking por retorno con caché y desempate".
- **Gerente, 2026-12-12:** plan aprobado.
  - R1 A: el corte `thirty_day` es `ends_at`.
  - R2 A, con un ajuste: un temporizador al instante exacto del corte y la revisión periódica solo
    como respaldo, para que el último tick usado quede a menos de 1 s del corte. El desfase medido
    va en `docs/engine-rules.md`.
  - R3 A: la cuenta creada primero y luego el `id`.
  - P1 A (después de la revisión de código): el respaldo toma la foto solo hasta 15 min después
    del corte. Más tarde deja un `error` en el log y decide el Gerente; la foto se toma solo con
    su orden explícita. El texto del error va a las alertas y al runbook del Arquitecto.
- **Hecho así:**
  - `competitions.two_day_cutoff_at` (nulo mientras D-37 siga pendiente).
  - Cálculo puro en `engine/ranking.ts`.
  - Carga en vivo y reconstrucción a la hora del corte en `modules/leaderboard/standings.ts`.
  - Ruta y caché en `leaderboard.ts`; fotos en `snapshot-scheduler.ts`.
  - Tests en `engine/ranking.test.ts` y `leaderboard.integration.test.ts`.
- **Estimado:** 1,5 sesiones.

## Paso 7 — Tarea 10: script de competencia y script de cuentas (D-20)

- **Objetivo:** `apps/api/src/scripts/create-competition.ts` e `import-accounts.ts`, que se
  compilan a `dist/scripts/`.
- **Competencia:** "COIN Investment Challenge 2027", con inicio, fin (el corte de 30 días) y corte
  del día 2. Permite corregir las fechas antes del inicio.
- **Cuentas:**
  - entrada: CSV `fullName,displayName[,email]`; `displayName` lo llenan los organizadores; los
    nombres repetidos se permiten; `fullName` y `email` nunca se guardan en la base;
  - salida: `*.codes.csv` (códigos para imprimir) y `*.cuentas.csv` (sin códigos, para verificar
    ganadores), los dos con permisos `0600`;
  - el script se niega a escribir dentro del repo.
- **Producción (A5):** `docker compose -f <compose> run --rm -v /srv/coin/private:/private api node
dist/scripts/import-accounts.js /private/asistentes.csv /private/asistentes.codes.csv`.
  [SIN VERIFICAR]: es el comando que propuso el Arquitecto; el archivo de compose de producción lo
  fija él en T4.
- **Depende de:** nada para el código, que se prueba con fixtures `*.ejemplo.csv` de nombres
  inventados. Las fechas y la lista solo hacen falta para correrlo en producción.
- **Tests:**
  - parser (comillas, comas, BOM);
  - validación con números de línea;
  - integración que crea N cuentas cuyos códigos sirven para entrar;
  - una segunda corrida sin `--append` se niega.
- **Aprobado (Gerente, 2026-12-12):**
  - todo o nada, y los códigos nunca salen por consola;
  - S1 A: la foto manual de un corte vencido va en esta tarea (`ranking:snapshot`);
  - S2 A: las fechas se corrigen solo antes del inicio;
  - S3 A: en producción, `--user "$(id -u):$(id -g)"`; el Gerente se lo pasa al Arquitecto.
- **Hecho así** (uso completo en `apps/api/src/scripts/README.md`):
  - `competition:create`, `accounts:import` y `ranking:snapshot` en `package.json` (con `tsx`);
    en producción, `node dist/scripts/<script>.js` dentro del contenedor de la API:
    `/srv/coin/bin/compose.sh run --rm --user "$(id -u):$(id -g)" -v /srv/coin/private:/private
api node dist/scripts/import-accounts.js /private/asistentes.csv /private/asistentes.codes.csv`;
  - parser CSV propio (`csv.ts`), validación con Zod y número de línea (`attendees.ts`) y
    archivos privados (`private-files.ts`): temporales con `0600`, nombre final al confirmar;
  - todas las cuentas en una sola transacción con `createAccountInTx`; la cuenta lleva el `id`
    que ya está en `.cuentas.csv`;
  - la foto manual reutiliza `storeSnapshot` del programador de fotos, con `source: 'manual'` y
    la orden en la auditoría.
- **Tests:** `csv.test.ts`, `attendees.test.ts`, `private-files.test.ts` y
  `scripts.integration.test.ts`, en verde con Postgres. El de todo o nada falla si una cuenta se
  crea fuera de la transacción; el de S2 falla si se quita la regla del inicio.
- **Se verifica:** marca la casilla "Script de cuentas desde CSV (D-20)".
- **Estimado:** 1 sesión.

## Paso 8 — Tarea 11: `docs/engine-rules.md` al contrato v2

- **§10:** cerrar las solicitudes cumplidas, con su evidencia.
- **§11:** una sola tabla de rutas, errores y límites. El comentario de CI ya está al día.
- **Estimado:** 0,5 sesiones.
- **Aprobado (Gerente, 2026-12-13):** P4 A, la misma tabla de §10 con una columna "Estado".
- **Hecho así:**
  - §10: las 10 solicitudes cerradas, cada una con su evidencia (PR o test); los números no
    cambian.
  - §11: una sola tabla con ruta, sesión, respuesta, errores y límite, con `GET /health` y
    `GET /leaderboard`, que faltaban. La tabla de "Límites de peticiones" queda con las llaves y
    las variables de D-13. No cambia ninguna regla.

## DEF-007 (Baja, QA): `Cache-Control: private, no-store`

- **Aprobado con cambios (Gerente, 2026-12-13):** en TODAS las respuestas de la API, también
  errores y `/health` (P1 y P2 B); una ruta que necesite caché se excluye con su decisión.
- **Hecho así:** un hook `onSend` en `app.ts`. Tests: `app.test.ts` (`/health`, 404 de Fastify,
  500 y 503), muestra de rutas con cookie en `trading.integration.test.ts` (200, 201, 401 y el 404
  del ranking) y el caso de QA, que pasa de `it.fails` a `it` (D-21). Los tres fallan sin el hook.

## DEF-005, arreglo 1: menos consultas por orden

Aprobado por el Gerente el 2026-12-17 (P1 A, P2 A). Sin cambios de contrato ni de migración.

- La orden se escribe en una sola sentencia (`write-order.ts`), dentro de la misma transacción:
  orden, posición, fill, libro, saldo y auditoría. De 11 consultas a 6; con el WS de cuenta abierto,
  de 19 a 7; un cierre, de 12 a 7; una rechazada, de 7 a 6.
- La vista de la cuenta (`GET /account`, `GET /positions` y el WS) sale de una sola consulta.
- La posición se sigue leyendo después de bloquear la cuenta, en su propia consulta: juntas, con dos
  procesos, podría leer una posición vieja.
- Tests en `write-order.integration.test.ts`: las mismas órdenes dejan las mismas filas en las seis
  tablas, y los mismos eventos del WS, que el camino viejo (`testing/write-order-per-table.ts`);
  tope de consultas por tipo de orden; todo o nada; y dos procesos con el mismo `clientOrderId`.
- Medido con 450 cuentas en local: p95 de 23 a 31 ms (antes, de 195 a 5.020 ms). Detalle en
  `docs/api/def-005-diagnostico.md`. QA vuelve a correr propiedades y ráfaga antes de cerrar.

## Decisiones pendientes del Gerente

- Fechas de inicio y fin de la competencia y del corte del día 2, y quién entrega la lista de
  asistentes y cuándo (G3c). Solo hacen falta para correr los scripts y el ranking en producción.

G9 (desempate) quedó resuelto por D-25; el snapshot, el 404 y el `warn` en la ruta, por D-27.

## Decisiones y respuestas

- **Gerente, 2026-11-22:**
  - G1: instalar `@fastify/cookie`;
  - G2: lista negra en Redis al cerrar sesión, abierta si Redis cae; la sesión sigue en 7 días;
  - G3: columnas del CSV y códigos impresos en la entrada;
  - G4: `fullName` obligatorio solo para el reparto, nombres repetidos iguales y `displayName` lo
    llenan los organizadores;
  - G5: nombre de la competencia y dos premios;
  - G6: dos archivos de salida;
  - G7: orden, hoy reemplazado por el del 2026-11-27;
  - G8: este archivo.
- **Gerente, 2026-11-24 y 2026-11-25:**
  - límite de login con la opción A más la extra;
  - G-A: 5 dispositivos conocidos por cuenta cada 30 días;
  - G-B: `warn` al 50 % del techo;
  - G-C: `coin_device` dura 90 días;
  - `Secure` con una sola condición para las dos cookies;
  - D-21 (regla de `it.fails`).
- **Gerente, 2026-11-27:**
  - el dispositivo conocido NO renueva sus 30 días con cada ingreso;
  - orden 6 → 5 → 7 → 8, y después 9, GET de historial, 10 y 11 (reemplazado el 2026-12-02).
- **Gerente, 2026-12-02:**
  - D-23 a D-32 (`docs/decisiones-gerente.md`); para el Backend: D-25 (ranking), D-27 (snapshot de
    50 órdenes, 404 sin revelar y `warn` en la ruta) y D-31 (cierre por menos de 10 USD);
  - G10: las listas van en su propio PR, después de la tarea 5 y antes de la 7;
  - plan de la tarea 6 aprobado; B1: lectura en transacción de solo lectura con `RepeatableRead`;
  - de acuerdo con las notas del Backend a A8–A10 del Arquitecto;
  - base de pruebas `coin_api_test` compartida con QA: avisar antes de correr tests de integración.
- **Gerente, 2026-12-04:**
  - plan de la tarea 5 aprobado. B2 (un rechazo solo manda `order.rejected`) y B3 (sin `Origin` → 403) se aprobaron con el plan sin marcar opción: se aplicó la recomendación del Backend en los
    dos.
- **Arquitecto, 2026-12-02 (contrato 2.1, PR #46, ADR-0005):**
  - A8: `GET /leaderboard` (`live` en memoria, porcentaje truncado hacia −∞, puestos seguidos,
    `me` siempre);
  - A9: `GET /orders` con cursor opaco del Backend;
  - A10: `GET /positions`, solo las abiertas.
- **Arquitecto, 2026-11-22:**
  - A1: staging con `NODE_ENV=production`;
  - A2: un proceso de API;
  - A3: `quantity` 0 sin precio;
  - A4: 422 `invalid_quantity` para un monto que no cabe;
  - A5: comando del script y carpeta `/srv/coin/private/`;
  - A6: `*.cuentas.csv` en `.gitignore` y dos borrados en el runbook;
  - A7: `GET /leaderboard?cutoff=…`;
  - A8 (2026-11-22, no confundir con el A8 del 2026-12-02): override de `effect`.
- **QA:**
  - Q1–Q6: arnés, DEF-003 y umbral por símbolo;
  - Q10: alerta de `effect` cerrada;
  - R17: 5 casos de login por dispositivo, ya `it` (PR #40);
  - R12 queda parcial.
