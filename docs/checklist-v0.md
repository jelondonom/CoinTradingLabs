# Checklist V0.1 — COIN Trading Labs

V0.1 = cerrar la v0: flujo completo, usable desde el celular, con precios de Binance o simulados.
Un ítem solo se marca `[x]` con evidencia: commit, PR, comando o reporte.
Las decisiones que aplican están en `docs/decisiones-gerente.md` (D-xx).

## Definición global de V0.1 terminada

- [x] `pnpm install && pnpm dev` levanta todo en local sin pasos manuales — `pnpm dev` corre `db:setup` (migraciones y semilla) antes de las apps. Prueba del 2026-12-12 contra un Postgres vacío en el puerto 55432, con `DATABASE_URL` solo en `.env`: 4 migraciones, 31 instrumentos, 1 competencia y 3 cuentas; la segunda vez, "No pending migrations" y los mismos conteos; con la base caída se detiene con P1001. Desde cero en 5432 lo confirma el Gerente en su máquina (D2).
- [x] CI en verde sobre `main`, con los tests de integración corriendo (no `skipped`) — corrida #182 de `main` (`794d6e9`, 2026-12-12): "Tests con Postgres y Redis" y "Verificar que ningún test quedó saltado" en verde. Las 8 suites `*.integration.test.ts` usan `describe.skipIf` sin base o sin Redis: si no corrieran, Vitest escribiría `skipped` y ese paso fallaría.
- [ ] Flujo completo: entrar con código → ver gráfica con historial y precio en vivo → comprar por monto → ver posición con P&L vivo → cerrar → saldo y P&L realizado actualizados → aparecer en el ranking.
- [ ] El flujo funciona en celular (360 px) y en escritorio.
- [ ] Cero defectos Críticos o Altos abiertos.
- [ ] Staging con HTTPS (bloqueado por D-06 hasta elegir hosting).
- [ ] Reporte Go/No-Go de QA y demo aprobada por el Gerente.

## Supuestos V0.1

Saldo 100.000 USD · 1:1 · solo largos · solo órdenes market · monto mínimo 10 USD · 31 símbolos
24/7 · login por código con cookie `httpOnly`.

## Fuera de alcance V0.1

Órdenes limit/stop, SL/TP, margen y stop-out, ventas en corto, indicadores, herramientas de
dibujo, calendario de bolsa, onboarding guiado, idioma inglés, producción.

---

## Agente Arquitecto + DevOps

- [x] Monorepo pnpm: `apps/api`, `apps/market-data`, `apps/web`, `packages/shared` — `5ba729f`.
- [x] Docker Compose con PostgreSQL 17 y Redis — `infra/docker-compose.yml`.
- [x] CI: lint, test y build en cada PR.
- [x] Contratos v1 con 31 símbolos y mensaje `status` — `48faaae`.
- [x] `.env.example` completo y variables validadas con Zod.
- [x] `/health` en `api` y `market-data`.
- [x] ADRs 0001–0003 y README de arranque.
- [x] Contrato v2 (D-03, D-04, D-09, D-11) con ADR y `CONTRACT_VERSION = 2` — `docs/adr/0004-contrato-v2.md`, 33 tests en `contracts.test.ts`.
- [x] Postgres y Redis en el CI: los `*.integration.test.ts` corren — PR #14; corrida #62 de `main` (`166fffa`) con "Tests con Postgres y Redis" y "Verificar que ningún test quedó saltado" en verde.
- [x] `.gitignore` incluye `.claude/` — `8578dbc`.
- [x] Caddy con HTTPS y un solo origen (`/api`, `/ws/*`, velas) — `infra/Caddyfile` e `infra/compose.prod.yml` (ADR-0006); prueba local del 2026-12-04 con `FEED=live`: web e `index.html` en `/ingreso`, `/api/health` y `/market/health` en 200, ticks por `/ws/market`, 429 en el intento 21 con `X-Forwarded-For` falso y la IP del cliente en el log. HTTPS con dominio real, en staging (P9).
- [x] Scripts de despliegue, rollback, respaldo y restauración, listos para un VPS con Docker — `infra/scripts/` (ADR-0006); prueba local del 2026-12-05 con la compose de producción: respaldo → volumen borrado → restauración con 3 cuentas y 5 asientos que cuadran; un saldo alterado hace fallar la reconciliación y deja la API apagada; rollback en 10 s; salud rota → vuelta automática en 9 s; el candado frena un respaldo y un deploy durante una restauración; migración con `DROP COLUMN` y salud rota → se detiene sin revertir y muestra cómo volver. En un VPS real, en staging (P9).
- [x] Opciones de hosting entregadas al Gerente (D-06) — `docs/hosting-opciones.md`: Oracle Bogotá, Vultr Ciudad de México y Hetzner, con precios oficiales del 2026-12-03 y recomendación.
- [ ] Staging desplegado (después de D-06).
- [x] `docs/runbook.md` en borrador — despliegue, rollback, respaldos (cron cada hora y cada 15 minutos en el congreso), restauración, incidentes (API, feed, base, servidor), alerta del 50 % y plan B, borrados de G6 y congelamiento; con `infra/scripts/compose.sh`. Prueba local del 2026-12-05: plan B en 8 s desde la alerta hasta que entra un dispositivo nuevo, y casos de API, feed y base reproducidos. El simulacro de QA, en staging (P9).

## Agente Datos de Mercado y Tiempo Real

- [x] Proveedor elegido: Binance, 0 USD (D-08).
- [x] Catálogo de 31 símbolos con mapa a formato interno.
- [x] Feed simulado con semilla y feed real de Binance tras `FeedAdapter`.
- [x] Redis: `last:{symbol}` y `ticks:{symbol}`.
- [x] WebSocket público con suscripción por símbolo y límite de 4/s.
- [x] Mensaje `status` con precio obsoleto y reconexión con backoff.
- [x] `staleAfterMs` leído desde `packages/shared` (D-11) — `gateway/stale-tracker.ts` sin copia local; test de umbral por símbolo en `stale-tracker.test.ts`.
- [x] `marketOpen` en `status` según D-05 — `symbolStatus()` único punto de decisión: cerrado si el precio está obsoleto o el instrumento está deshabilitado (`instruments.tradable`, leído cada 30 s, M3, paso 4a); prueba en vivo de 60 s con 31 símbolos. Con `FEED=live` el 2026-12-11, `tradable = false` en AAPL llegó como `marketOpen: false, stale: false` a los 19 s y volvió a los 30 s; test de integración contra Postgres.
- [x] Velas de 1m persistidas en la tabla del Backend (D-18) — `candles/pg-candle-store.ts` (paso 4b): upsert por lotes con el SQL de `apps/api/prisma/README.md`; test de integración contra Postgres (lote, upsert del hueco, rango, CHECK y llave foránea). En vivo el 2026-12-12 con `FEED=live`: 171 060 velas guardadas al arrancar y las de 1m cerradas en vivo; tras reiniciar market-data, `GET /candles` de 1m, 1h y 1d en BTCUSD, AAPL y XAUUSD sin huecos y con la vela en curso igual a Binance. También se guardan las mayores.
- [x] Velas derivadas: 5m, 15m, 1h, 4h y 1d — salen de las de 1m (`candles/derive.ts`, paso 3), volumen 0 (Gerente, P1). Con datos reales del 2026-12-06, sumar las klines de 1m de Binance da exactamente su kline de 1h, 4h y 1d en BTCUSD, ETHUSD, EURUSD, AAPL y XAUUSD (15 de 15); con `FEED=live`, `GET /candles` de 1h y 1d consecutivas. La caída que cruza un período de 5 minutos se probó el 2026-12-17 con un proxy local (`docs/market-data/evidencia-reconexion.md`).
- [x] Historial desde Binance al arrancar y tras reconectar, sin huecos — `history/backfill.ts` (paso 2). El 2026-12-17, con `FEED=live`: al arrancar, 186 series y 0 fallidas; después, con un proxy local que cortó Binance 2 minutos, dos veces, en los 31 símbolos no falta ni se repite ninguna vela de 1m, 5m y 1h, en `GET /candles` y en la tabla `candles`; las 124 velas de 1m del corte son iguales a las de Binance. Evidencia en `docs/market-data/evidencia-reconexion.md`. El corte real de red es otra casilla.
- [x] REST de velas según el contrato v2 — `GET /candles` (`gateway/candles-route.ts`): tests de `candles-route.test.ts` (rango, `limit`, 400 `validation_error`, vela en curso al final) en verde; con `FEED=live`, 1m, 5m y 1d cumplen `candlesResponseSchema`. El historial de Binance es otra casilla.
- [x] Feed de repetición (`adapters/replay.ts`) con mensajes grabados — `FEED=replay` (paso 5): grabación real de 10 minutos de los 31 símbolos en `apps/market-data/recordings/` (18 694 mensajes, 0 rechazados), mismo normalizador que el feed real, repite al terminar y está bloqueado en producción sin orden del Gerente. Tests de `replay.test.ts` en verde; en vivo, sin conexión a Binance, 31/31 símbolos con ticks en una vuelta completa y máximo 4 por segundo.
- [ ] Prueba de reconexión cortando la red. Queda para staging (Gerente, 2026-12-17); con proxy local ya pasó.

## Agente Backend Motor de Trading

- [x] Esquema Prisma, migración inicial y seed (31 instrumentos y 3 cuentas demo) — `d8cfa0a`.
- [x] `docs/engine-rules.md`.
- [x] Motor puro market con `decimal.js`; cobertura 100 %.
- [x] `POST /orders` idempotente por `clientOrderId`; ejecución al `ask`/`bid`.
- [x] `ledger_entries` append-only; su suma coincide con el saldo.
- [x] `GET /account` — v2 con `accountResponseSchema` (`realizedPnl` y `unrealizedPnl`): tests "GET /account v2" de `trading.integration.test.ts` (invariante de P&L al centavo y posición sin tick).
- [x] DEF-002: tick con fecha futura rechazado (D-11) — PR #10 (`0fc8d0f`); QA cerró el defecto el 2026-11-18 (`docs/qa/defectos.md`).
- [x] DEF-001: redondeo en contra del participante y mínimo de 10 USD (D-01) — PR #12 y PR #15 (ajuste de QA a E2, E4 y R1); QA cerró el defecto el 2026-11-18 (`docs/qa/defectos.md`).
- [x] DEF-003: una cantidad que no cabe en `orders.quantity` responde 422 `invalid_quantity`, sin orden y auditada — `tests/security/def-003.integration.test.ts` (ya `it`) y el test DEF-003 de `trading.integration.test.ts` en verde; QA cierra el defecto.
- [x] Límite de peticiones en login y órdenes (D-13) — tests de `rate-limiter.test.ts`, `counter-store.integration.test.ts` y `trading.integration.test.ts` (límites D-13) en verde; QA valida los números.
- [x] Tabla de velas (D-18) — migración `20261121000000_candles`; tests de `candles.integration.test.ts` en verde; contrato con Datos en `apps/api/prisma/README.md`.
- [x] Login con cookie `httpOnly` y WS de cuenta autenticado (D-04) — cookie en el PR #40; WS en la tarea 5: tests de `apps/api/src/ws/account-ws.integration.test.ts` ("Origin fuera de la lista o ausente → 403", "sin cookie, con cookie falsa, vencida o revocada → 4401", "logout con el WS abierto…" y "la sesión vence con el WS abierto…"), en verde con Postgres.
- [x] Orden por monto (D-09) y `POST /positions/:id/close` — tarea 7 (PR #71): tests "orden por monto (D-09)" de `trading.integration.test.ts` y del motor en `market-order.test.ts`, más las propiedades de QA (PR #72); tarea 8: tests "POST /positions/:id/close (tarea 8)" (cierre al `bid`, menos de 10 USD por D-31, repetición con 200, el mismo 404 para ajena, cerrada o inexistente, 400, 401, tick obsoleto y dos cierres a la vez con una y con dos colas) y el test de eventos del cierre en `account-ws.integration.test.ts`, en verde.
- [x] `GET` de posiciones, órdenes e historial — `GET /orders` paginado con cursor (el historial, D-26) y `GET /positions` (`routes.ts`, `orders/list-orders.ts`): tests "listas" de `trading.integration.test.ts` (120 órdenes en 50 + 50 + 20 sin huecos ni repetidas, empates por `id`, orden nueva en medio, cuenta ajena, 400 y 401; `GET /positions` igual a `GET /account`) y `order-cursor.test.ts` en verde.
- [x] Eventos del WS de cuenta: orden, posición y saldo — tests "el snapshot llega primero…", "compra, venta parcial y cierre…" y "una orden rechazada solo produce order.rejected…" de `apps/api/src/ws/account-ws.integration.test.ts`, en verde con Postgres; el de orden falla si se cambia el orden de los eventos.
- [x] Umbral obsoleto por símbolo desde `shared`; `stale_price` hacia afuera — PR #23 (test "umbral obsoleto por símbolo desde @coin/shared (D-11)") y test "rechazos" de `trading.integration.test.ts` (`stale_price` tal cual); `toPublicRejectReason` borrado.
- [x] Errores con el formato `apiError` del contrato v2 — `AppError` toma el estado de `API_ERROR_HTTP_STATUS`; tests "errores del contrato (apiErrorSchema)" de `app.test.ts` y `app-error.test.ts` en verde; DEF-004 de QA ya `it` en `api-conformance.test.ts`.
- [x] Ranking por retorno con caché y desempate D-12 — tarea 9 (D-25, que reemplaza el desempate provisional de D-12): `GET /leaderboard` en `modules/leaderboard/`. Tests de `engine/ranking.test.ts` (truncado con negativos, empates de D-25 y R3 armados a mano) y de `leaderboard.integration.test.ts` en verde con Postgres: 401, 400, 404, contrato, top 50 con `me` fuera, caché de 5 s, foto sin lo ejecutado después del corte, una sola foto, solo inserción, temporizador con desfase menor a 1 s, respaldo que no toma una foto vencida (más de 15 min) y deja el error, y detención sin foto a medias. Los tests de la foto y del temporizador fallan si se quita el filtro por la hora del corte o el temporizador.
- [x] Script de cuentas desde CSV (D-20) — tarea 10: `accounts:import`, `competition:create` y `ranking:snapshot` en `apps/api/src/scripts/` (uso en su `README.md`). Tests de `csv.test.ts`, `attendees.test.ts` (errores con su línea), `private-files.test.ts` (sufijo, dentro del repo, sin sobrescribir) y `scripts.integration.test.ts` en verde con Postgres: los códigos del archivo sirven para entrar, saldo inicial y `initial_deposit`, sin `fullName` ni `email` en la base, todo o nada con una falla a la mitad (ni cuentas ni archivos), `--append`, `--dry-run`, fechas con zona y corrección solo antes del inicio, y la foto manual con la orden en la auditoría. Probado también con el script compilado (`node dist/scripts/import-accounts.js`) contra una base temporal.

## Agente Frontend + Gráficas + UX

- [x] Bocetos móvil y escritorio aprobados — `docs/web/bocetos/terminal-v1.html`.
- [x] Lista de símbolos con precio en vivo y estado obsoleto.
- [x] Gráfica con Lightweight Charts v5 y `series.update()`.
- [x] 360 px y escritorio sin scroll horizontal (lo construido).
- [x] Atribución a TradingView visible.
- [x] Textos en `i18n`.
- [x] `vite` actualizado (D-15) y archivos sin uso borrados — `vite` 8.3.8 ya es la última versión y `pnpm audit` no reporta `picomatch`, así que se cierra sin cambio (G2; salida en el PR de `chore/web-vite-testids`). `use-market-feed.ts` y `use-api-health.ts`, borrados.
- [x] `data-testid` acordados con QA — `docs/qa/data-testid.md` (PR #24). Los de lo que ya existe están aplicados en `chore/web-vite-testids`, con una sola copia por nombre, probada en `apps/web/src/app.test.tsx`.
- [x] Pantalla de ingreso por código (D-04) — `/ingreso` (PR #37) con la cookie real del Backend (PR #40) y el arreglo de `checkSession` (P1, PR de `fix/web-check-session`). Contra la API real, en 360×740 y 1280×800: `DEMO1-AAAAA` entra con `coin_session` `HttpOnly; SameSite=Strict`, que `document.cookie` no ve; al recargar sigue la sesión (`GET /api/account` 200); Salir responde 204 y al recargar queda en `/ingreso` (401).
- [x] Historial de velas y temporalidades 1m, 5m y 1h verificadas — la gráfica pide `GET /market/candles` y se suscribe con `candleSymbols` solo del símbolo activo (P6, PR #59). Con el historial de Binance (PR #58, `FEED=live`, 186 series al día), en 360×740 y 1280×800: 1m, 5m y 1h salen `data-state="ready"` con 500 velas desde la carga, en BTCUSD, AAPL, XAUUSD y EURUSD; sin scroll horizontal ni `data-testid` repetidos. Capturas en el PR de `docs/web-velas-casilla`.
- [x] Estado del símbolo: en vivo, sin precio o no disponible (D-05) — `symbolState` (P6, PR #59) con `status.marketOpen` desde `instruments.tradable` (M3, PR #74). Con market-data real (`FEED=live`), en 360×740 y 1280×800: `tradable = false` en AAPL lo deja `symbol-status-AAPL` `unavailable` ("No disponible") y `ticket-status` `unavailable` con Comprar y Vender desactivados; al volver a `true`, `live` y `ready` a los 11,7 s. En la misma corrida, NFLX y EURUSD en `no-price` y MSFT en `stale`. Capturas en el PR de `docs/web-estado-simbolo`.
- [x] Ticket por monto conectado a `POST /orders`, con confirmación y mínimo de 10 USD — `amountUsd` con `clientOrderId` reutilizado al reintentar (P4/F6, PR de `feat/web-ticket-monto`). Contra la API real, en 360×740 y 1280×800: una compra de 1.000 USD confirmada muestra `ticket-result` `success` con la cantidad y el precio de la orden del servidor (0,01051 BTCUSD a 95.111,74; gastado 999,63 USD, igual a la baja del saldo); 10 USD deja `ticket-status` en `below-minimum`; una venta mayor que la posición da `data-error-code="insufficient_position"`; con la API caída sale "No supimos si la orden llegó" y "Reintentar" manda el mismo `clientOrderId` (una sola orden). Capturas en el PR.
- [x] Posiciones con P&L vivo y botón Cerrar — P5/F7, PR de `feat/web-posiciones`, con la tarea 8 (PR #76). Contra la API real, en 360×740 y 1280×800: `position-pnl-<símbolo>` (`data-value`), el total y `account-equity` iguales a `GET /account` al centavo y moviéndose con los ticks; `position-close-ETHUSD` → `position-confirm` cerró la posición (la fila se va, saldo +49,90 USD igual a `position-result`); con la API apagada, `data-error-code="http"` y "Reintentar" manda el mismo `clientOrderId` (una sola venta); `history-row` con `data-order-id` en el orden del servidor y "Ver más" de 50 a 53 sin repetidas. Capturas en el PR.
- [x] Saldo y equity visibles — barra superior con `account-balance`, `account-equity` y `account-realized-pnl` (con `data-value`), del `GET /account` y del WS de cuenta (P3, PR de `feat/web-account-ws`). Contra la API real, en 1280×800 las tres en la barra y en 360×740 Patrimonio en la barra y el resto en la pestaña "Cuenta": iguales a `GET /account` y al día tras órdenes de prueba (P&L realizado −0,49 USD tras vender 0,004 BTC). Capturas en el PR.
- [x] Ranking simple con la posición del usuario resaltada — P8, PR de `feat/web-ranking`, con la tarea 9 (PR #89 y #93). Contra la API real (`FEED=live`), en 360×740 y 1280×800: las filas y `ranking-me` iguales a `GET /api/leaderboard?cutoff=live`, con la fila propia `data-me="true"` y la marca "Tú"; "Día 2" y "Final" con 404 muestran `ranking-empty` `not-taken` sin "Tu puesto"; `live` se pide cada 30 a 35 s solo con la vista abierta y la página visible; sin sesión no se pide. Retorno con 2 decimales truncados y 4 en las filas que empatan a 2 (test en `return-format.test.ts`). Capturas en el PR.
- [x] Errores del servidor en español claro — en `/ingreso`, contra la API real, un código inválido muestra "Ese código no es válido. Revísalo e intenta de nuevo." (`login-error` con `data-error-code="unauthorized"`). Con la API caída muestra "El servidor no está disponible en este momento" (`data-error-code="http"`). La tabla es exhaustiva para `API_ERROR_CODES` (`apps/web/src/lib/api/error-message.ts`, F3), y la prueba es del PR de `feat/web-login`.
- [x] Bundle dividido: ningún chunk mayor a 500 kB — `pnpm --filter @coin/web build` sin aviso: `index` 134,68 kB, `chart` 170,28 kB y `react` 218,74 kB (antes, uno de 524,88 kB). La app, igual con `vite preview` en 360×740 y 1280×800 (PR de `perf/web-bundle`).

## Agente QA + Seguridad

- [x] Plan de pruebas por riesgo — `docs/qa/plan.md`.
- [x] Borrador del reglamento anti-trampa.
- [x] 16 tests de propiedades sobre invariantes contables.
- [x] Lista de defectos con severidad — `docs/qa/defectos.md`.
- [x] Reglamento actualizado con D-05, D-08, D-12, D-13 y D-19 — `docs/qa/reglamento-anti-trampa.md` v0.4 (límites de D-13 validados y aviso de `coin_device` aprobado por el Gerente el 2026-11-25).
- [x] `tests/security/`: payloads manipulados contra los esquemas v2 — PR #19: `tests/security/payloads-v2.test.ts` y `api-conformance.test.ts` en verde con `pnpm test`; hallazgos DEF-003 y DEF-004 en `docs/qa/defectos.md`.
- [x] `tests/security/`: cuenta ajena y sesión vencida o alterada — `tests/security/session.integration.test.ts`: 17 casos en verde (REST, `GET /orders` con cursor, `GET /positions` y WS de cuenta: 401, 4401 y 403); cada regla rota a propósito pone un caso en rojo (`docs/qa/plan.md`, paso 2). Falta `GET /leaderboard`, que todavía no existe.
- [x] Idempotencia y concurrencia probadas con Postgres — `tests/security/orders-concurrency.integration.test.ts`: 7 casos en verde con dos instancias de la API sobre la misma base (mismo `clientOrderId` en paralelo, entre cuentas, rechazado o con otro cuerpo; ráfagas de compras y ventas); cada regla rota a propósito pone un caso en rojo (`docs/qa/plan.md`, paso 3).
- [x] DEF-001 y DEF-002 vueltos a probar y cerrados — `docs/qa/defectos.md` (sección "Cierre"); `tests/properties/engine-defects.test.ts` en verde con `pnpm test`.
- [x] E2E con Playwright del flujo completo, en móvil y escritorio — `tests/e2e/`: los 7 pasos (con el ranking en vivo y los cortes sin foto, B1), el invitado, el monto mínimo y la venta parcial, en verde a 360×740 y 1280×800 en tres corridas seguidas del 2026-12-13 sobre `main` en `046c24e`; cada regla rota a propósito pone un caso en rojo (`docs/qa/plan.md`, paso 6). Corre en el CI en cada PR y en `main` (Gerente, 2026-12-17; PR #113): verde en `main` en `7333e4c`, [corrida](https://github.com/jelondonom/CoinTradingLabs/actions/runs/50023503413).
- [x] k6 de 500 conexiones WebSocket en local — `docs/qa/k6-ws-local.md`: 1.000/1.000 sesiones correctas, 0 errores, conexión en 11 ms (p95).
- [ ] k6 de 500 conexiones WebSocket en staging, 2 horas (fase 2, depende de D-06).
- [x] k6 de ráfagas contra `POST /orders` y ráfaga de apertura del login, en local (D-30) — con el arreglo de DEF-005 (PR #116), el 2026-12-18 sobre `main` en `3ec5b4b`: p95 de `POST /orders` de 14,4 y 16,9 ms con 450 cuentas, 0 respuestas inesperadas, login sin 429 y la base cuadra; DEF-005 queda por confirmar en staging. Antes, el 2026-12-12: login, duplicados y límite pasan; el p95 de `POST /orders` no (1,99 s con 450 cuentas, DEF-005; compilada, 3,71 s y 4,8 % de 500, DEF-006, cerrado con el PR #83 (0 de 500 y p95 de 2,56 s); `docs/qa/k6-rafagas-local.md`).
- [ ] k6 de ráfagas contra `POST /orders` y ráfaga de apertura del login, en staging (D-30; depende de D-06).
- [x] `pnpm audit` sin vulnerabilidades altas — vuelto a medir el 2026-12-12 sobre `main` en `b4d1c0e`, con el override de D-30 (PR #84, `cross-spawn` 7.1.1): 0 críticas, 0 altas, 0 moderadas y 1 baja de desarrollo (`minimatch`); producción sin alertas (`docs/qa/audit-v0.1.md`).
- [ ] Reporte Go/No-Go de V0.1 — `docs/qa/go-no-go-v0.1.md`. Borrador del 2026-12-12: No-Go provisional hasta staging. El simulacro pasó a V1.0 (Gerente, 2026-12-17).
