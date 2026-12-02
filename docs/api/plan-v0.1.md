# Plan del Agente Backend Motor de Trading — V0.1

Actualizado: 2026-12-01, sobre `main` `b1abd56`. Fuentes:

- `docs/decisiones-gerente.md` (D-01 a D-22);
- ADR-0004 (contrato v2);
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
- **Una sola voz:** lo que haga falta de otro agente se le pide al Gerente en un mensaje G<n>, con
  opciones y recomendación. Nunca directamente a otro agente.
- **Reglas del motor:** si una tarea cambia una regla, actualiza `docs/engine-rules.md` y avisa a QA
  por medio del Gerente. El PR espera al de QA con sus propiedades al día (`AGENTS.md`).
- **D-21:** el PR que arregla un defecto voltea solo su `it.fails`, en cualquier archivo de
  `tests/`, y lo dice en la descripción. Nada más de `tests/`.
- **Migraciones:** nunca `prisma migrate dev`; se generan con `prisma migrate diff` más SQL a mano,
  y se revisa que no quede drift.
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

Con la tarea 4 están hechos:

- el login con `coin_session` y `POST /auth/logout` con lista negra en Redis;
- `coin_device` con 10 fallos por dispositivo y 2.000 por IP, y el dispositivo conocido exento del
  techo;
- G-A, G-B, G-C y los 5 casos de QA en `tests/security/login-device.integration.test.ts`.

## Orden (Gerente, 2026-11-27)

6 → 5 → 7 → 8. Después, la 9 (ranking) y los GET de posiciones, órdenes e historial, cuando el
contrato 2.1 esté en `main`. La 10 (scripts) se puede hacer con datos inventados, y la 11 va al
final.

## Paso 1 — Tarea 6: `GET /account` con `accountResponseSchema`

- **Objetivo:** que `GET /account` responda `{ account: accountView, positions }`, con
  `realizedPnl` y `unrealizedPnl`.
- **Archivos:** `apps/api/src/modules/accounts/get-account.ts`, `routes.ts` y
  `trading.integration.test.ts`.
- **Cálculo:**
  - `realizedPnl`: suma de `positions.realized_pnl` de la cuenta, abiertas y cerradas;
  - `unrealizedPnl`: `marketValue(quantity, bid) − costBasis` de las abiertas;
  - invariante: `equity − initialBalance = realizedPnl + unrealizedPnl`, al centavo.

  Se borra el tipo local `AccountView` y se usa `AccountResponse` del contrato.

- **Depende de:** nada.
- **Tests:**
  - la respuesta pasa `accountResponseSchema.parse`;
  - el invariante se cumple después de comprar, vender en parte y cerrar;
  - una posición sin tick se valora a su precio de entrada.
- **Se verifica:** `pnpm --filter @coin/api test` en verde con 0 skipped.
- **Estimado:** 0,5 sesiones. La misma vista sirve para el WS (paso 2).

## Paso 2 — Tarea 5: WS de cuenta

- **Objetivo:** `/ws/account` autenticado con la cookie, que revisa `Origin`, cierra con 4401 y
  manda los eventos del contrato `ws-account`.
- **Archivos:** `app.ts` (o `apps/api/src/ws/`), `env.ts`, `.env.example`, `place-order.ts` y
  tests nuevos con `app.injectWS`.
- **Comportamiento:**
  - `API_ALLOWED_ORIGINS` (obligatoria en producción con `https://<dominio>`). Un `Origin` fuera de
    la lista → 403 en el handshake, sin 4401.
  - Sin sesión válida → 4401 al conectar. También cuando la sesión vence (`expiresAt`) o se revoca
    con logout. No se manda un mensaje `error` antes del 4401.
  - `account.snapshot` al conectar. Después de cada ejecución, en orden: `order.filled` u
    `order.rejected`, `position.update` o `position.closed`, y `account.update`.
  - Eventos por memoria detrás de una interfaz `AccountEvents` (un solo proceso, A2). Se publican
    después del commit, nunca dentro de la transacción.
- **Depende de:** decisión del Gerente sobre cuántas órdenes trae el snapshot (recomiendo 50).
- **Tests:**
  - `Origin` malo → 403;
  - sin cookie, vencida o revocada → 4401;
  - el snapshot llega primero;
  - una orden produce los tres eventos en orden;
  - el vencimiento con el WS abierto da 4401 (reloj falso).
- **Se verifica:** tests en verde. Marca las casillas "Login con cookie… y WS de cuenta
  autenticado (D-04)" y "Eventos del WS de cuenta".
- **Estimado:** 1,5 sesiones.

## Paso 3 — Tarea 7: orden por monto (D-09)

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
  `quantity > 0 OR (status = 'rejected' AND amount_usd IS NOT NULL)`.
- **Depende de:** QA, que pone al día sus propiedades en su propio PR antes de fusionar, porque
  cambia una regla del motor.
- **Tests:**
  - motor: floor con `quantityPrecision` de 0 a 8;
  - integración: compra por monto, rechazo con `quantity = 0`, repetición del `clientOrderId` y
    monto que no cabe.
- **Estimado:** 1 sesión.

## Paso 4 — Tarea 8: `POST /positions/:id/close`

- **Objetivo:** con `closePositionRequestSchema` (`{ clientOrderId }`), vender la posición completa
  al `bid`, con la exención de cierre de D-01.
- **Archivos:** `routes.ts`, `place-order.ts` (refactor para recibir lado, símbolo y cantidad ya
  resueltos) y `trading.integration.test.ts`.
- **Comportamiento:**
  - 201 si es nueva, 200 si repite el `clientOrderId`;
  - posición ajena o ya cerrada → 404;
  - `:id` que no es UUID → 400;
  - sin precio → orden rechazada guardada;
  - cuenta en el límite D-13 de órdenes.
- **Depende de:** decisión del Gerente sobre el 404 (recomiendo 404 sin revelar si la posición
  existe).
- **Tests:** cierre, repetición, otra cuenta, posición ya cerrada, tick obsoleto y dos cierres a la
  vez.
- **Se verifica:** marca la casilla "Orden por monto (D-09) y `POST /positions/:id/close`".
- **Estimado:** 1 sesión.

## Paso 5 — Tarea 9: ranking (D-12)

- **Objetivo:** `GET /leaderboard?cutoff=live|two_day|thirty_day` (A7), con caché, desempate D-12
  y la foto inmutable del día 2.
- **Comportamiento:**
  - una sola competencia que termina a los 30 días, más un corte al final del día 2 (G5);
  - el enum `leaderboard_cutoff` ya tiene `two_day` y `thirty_day`;
  - foto con trigger append-only y una sola por corte, tomada en una transacción a la hora del
    corte;
  - el ranking en vivo se calcula cada pocos segundos, nunca en cada petición;
  - una foto que todavía no existe → 404.
- **Depende de:**
  - el contrato 2.1 con `leaderboard.ts` (Arquitecto);
  - la fecha del corte del día 2 (Gerente);
  - G9 (Gerente).
- **Tests:** foto inmutable, una por corte, orden de D-12 con empates armados a mano y coincidencia
  con `audit:leaderboard` de QA (D-19).
- **Estimado:** 1,5 sesiones.

## Paso 6 — GET de posiciones, órdenes e historial

- **Objetivo:** las rutas que defina el contrato 2.1.
- **Depende de:** el contrato 2.1 (Arquitecto).
- **Estimado:** 1 sesión.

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
- **Se verifica:** marca la casilla "Script de cuentas desde CSV (D-20)".
- **Estimado:** 1 sesión.

## Paso 8 — Tarea 11: `docs/engine-rules.md` al contrato v2

- **§10:** cerrar las solicitudes cumplidas, con su evidencia.
- **§11:** una sola tabla de rutas, errores y límites. El comentario de CI ya está al día.
- **Estimado:** 0,5 sesiones.

## Decisiones pendientes del Gerente

**G9. Desempate del ranking (D-12): tres aclaraciones antes de la tarea 9**

- **Contexto.** D-12 (provisional) dice: "retorno con 4 decimales; si empatan, menos órdenes; si
  siguen empatados, quien llegó primero a ese retorno". Para programarlo sin ambigüedad faltan tres
  definiciones. La base guarda el retorno como fracción en `leaderboard_snapshots.return_pct`
  (`DECIMAL(12,6)`).
- **a. ¿Qué son "4 decimales"?**
  - Opción 1: porcentaje con 4 decimales (5,1234 %), que distingue diferencias de 0,10 USD sobre
    100.000.
  - Opción 2: fracción con 4 decimales (0,0512), que solo distingue 10 USD y produce más empates.
  - **Recomiendo** la opción 1, truncando hacia abajo, en la línea de D-01: nadie sube por
    redondeo.
- **b. ¿Qué cuenta como "orden"?**
  - Opción 1: solo las ejecutadas (fills).
  - Opción 2: todas, también las rechazadas.
  - **Recomiendo** solo las ejecutadas: un rechazo por precio obsoleto no depende del participante.
- **c. ¿Qué es "llegar primero a ese retorno"?** Con posiciones abiertas, el retorno cambia en cada
  tick y no hay un momento claro.
  - **Recomiendo** usar la hora del último fill de la cuenta: el momento en que fijó su cartera
    final. Sin fills, la hora de creación de la cuenta. Es determinista y QA lo puede reconstruir
    desde la base.
- **Bloquea:** la tarea 9 (ranking). No bloquea las tareas 6, 5, 7, 8 ni 10.

Otras decisiones pendientes:

- Fechas de inicio y fin de la competencia y del corte del día 2, y quién entrega la lista de
  asistentes y cuándo (G3c). Solo hacen falta para correr los scripts en producción.
- Cuántas órdenes trae `account.snapshot` (paso 2). Recomiendo 50.
- Si el 404 vale para una posición ajena o ya cerrada (paso 4). Recomiendo que sí.
- Un test de la ruta para el `warn` de G-B. Hoy está probado solo en el limitador; recomiendo
  agregarlo en el paso 2, que ya toca los logs.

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
  - orden 6 → 5 → 7 → 8, y después 9, GET de historial, 10 y 11.
- **Arquitecto, 2026-11-22:**
  - A1: staging con `NODE_ENV=production`;
  - A2: un proceso de API;
  - A3: `quantity` 0 sin precio;
  - A4: 422 `invalid_quantity` para un monto que no cabe;
  - A5: comando del script y carpeta `/srv/coin/private/`;
  - A6: `*.cuentas.csv` en `.gitignore` y dos borrados en el runbook;
  - A7: `GET /leaderboard?cutoff=…`;
  - A8: override de `effect`.
- **QA:**
  - Q1–Q6: arnés, DEF-003 y umbral por símbolo;
  - Q10: alerta de `effect` cerrada;
  - R17: 5 casos de login por dispositivo, ya `it` (PR #40);
  - R12 queda parcial.
