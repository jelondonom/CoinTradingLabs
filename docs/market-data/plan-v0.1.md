# Plan del Agente Datos de Mercado — V0.1

Actualizado: 2026-12-04 (`main` en `9a878b2`). Fuentes: `docs/decisiones-gerente.md` (D-28),
ADR-0004, ADR-0005, `docs/checklist-v0.md`, `apps/api/prisma/README.md` (tabla `candles`) y las
órdenes del Gerente del 2026-11-27, 2026-12-03 y 2026-12-04. Si este plan choca con
`decisiones-gerente.md`, manda `decisiones-gerente.md`.
Se pone al día en el PR de cada tarea que lo cambie.

## Reglas para cada paso

- Rama `<tipo>/<tarea>` desde `origin/main`, en `C:\dev\ctl-datos-<tarea>`. Al fusionar se borran
  la rama remota y la carpeta.
- Flujo: plan del paso → OK del Gerente → código y tests → tests, `pnpm lint` y `pnpm build` →
  `/code-review` → PR con la plantilla llena → CI en verde con `main` al día. El merge lo hace el
  Gerente.
- Tests: si el cambio no toca la base, basta `pnpm --filter @coin/market-data test` (Gerente,
  2026-12-03, en G1). Si la toca (paso 4), avisar al Gerente antes de `pnpm test` en la raíz: la
  base de pruebas se comparte con Backend y QA.
- En el mismo PR: la casilla de `docs/checklist-v0.md` (solo con evidencia) y este plan al día.
- Antes de empezar en una carpeta nueva: `pnpm install` y `pnpm build:shared`.

## Lo que ya existe y sirve de base

- `apps/market-data/src/candle-aggregator.ts`: arma en memoria la vela en curso de cada símbolo
  e intervalo desde los ticks (`openTime = floor(ts / intervalMs) * intervalMs`) y devuelve la
  que se termina, que va al `CandleStore` (paso 1).
- `publishTick` en `apps/market-data/src/app.ts`: por cada tick arma las 6 velas y manda por WS
  la del intervalo que pidió cada cliente (`candleInterval` en `subscribe`), solo de sus
  `candleSymbols` si los indicó (A11).
- Contrato: `packages/shared/src/candle.ts` (`CANDLES_PATH = '/candles'`, `candlesQuerySchema`,
  `candlesResponseSchema`, `CANDLES_DEFAULT_LIMIT = 500`, `CANDLES_MAX_LIMIT = 1000`).
- Enrutamiento: Vite ya manda `^/market/` a market-data quitando `/market`
  (`apps/web/vite.config.ts:17-20`). Caddy de producción: [SIN VERIFICAR], es del Arquitecto.

## Antes del paso 1 — WS de mercado (orden G1 → A11 → paso 1, Gerente y Arquitecto, 2026-12-03)

- **G1. Último tick al suscribirse (D-28) — HECHO (PR #49).** En el
  `subscribe`, después del `status` de cada símbolo, va su último `tick` si ya tuvo precio; también
  si está obsoleto (el `status` ya dice `stale: true`; Gerente, P1). Sin precio, solo `status`.
  Tests en `app.test.ts` ("último tick al suscribirse (D-28)").
- **A11. `candleSymbols` en `subscribe` (contrato 2.1, ADR-0005) — HECHO (PR #52).** Un `subscribe` con
  `candleInterval` fija las velas: solo `candleSymbols` o, sin él, todos los suscritos (también
  los que se sumen después). Sin `candleInterval`, las velas no cambian. `unsubscribe` quita el
  símbolo de ticks y de `candleSymbols`. **A11.1** (Arquitecto, 2026-12-03): si `candleSymbols`
  queda vacía, no llegan velas hasta otro `subscribe` con `candleInterval`; no vuelve a "todos".
  Tests en `app.test.ts` ("candleSymbols en subscribe (contrato 2.1)").

## Paso 1 — `GET /candles` con almacén en memoria — HECHO en `feat/market-data-candles-rest`

- **Objetivo:** el Frontend pide velas pasadas de los 6 intervalos (`GET /market/candles`).
- **Archivos:** `candles/candle-store.ts` (interfaz asíncrona `CandleStore`, Gerente P1),
  `candles/memory-candle-store.ts`, `gateway/candles-route.ts` y cambios en `candle-aggregator.ts`
  (`update()` devuelve `{ candle, closed }`; `currentCandle()`) y `app.ts` (`buildApp` recibe
  `candleStore`; en memoria por defecto). Todo en `apps/market-data/src/`.
- **Comportamiento:**
  - La query se valida con `candlesQuerySchema`; si falla, HTTP 400
    `{ error: { code: 'validation_error', message } }`.
  - Devuelve las últimas `limit` velas con `openTime` entre `from` y `to` (incluidos), en orden
    ascendente y sin repetir. La vela en curso va al final si cae en el rango.
  - Una vela con el mismo `openTime` reemplaza a la guardada (lo usará el historial del paso 2).
  - Tope de `CANDLES_MAX_LIMIT` (1000) velas por símbolo e intervalo; se borran las más viejas.
  - Si el almacén falla al guardar, se registra y el servicio sigue repartiendo precios.
  - Un tick de un intervalo ya terminado (reloj que retrocede) no reabre ni pisa una vela.
- **Tests:** `memory-candle-store.test.ts`, `candle-aggregator.test.ts`, `gateway/candles-route.test.ts`
  (`server.inject`) y "GET /candles con las velas de los ticks" en `app.test.ts`.
- **Verificado (2026-12-04, `FEED=live`):** `GET /candles` de 1m, 5m y 1d para BTCUSD, AAPL y
  XAUUSD cumple `candlesResponseSchema`, con velas consecutivas y alineadas; `limit=1001` da 400.
- **Memoria medida (`process.memoryUsage`, Windows, Node 24):**
  - Proceso en vivo, `node dist/index.js`, 130 s, almacén casi vacío: RSS 132–133 MB, heap usado
    25–33 MB. Con `tsx`: RSS 103–122 MB.
  - Almacén lleno (31 × 6 × 1000 = 186.000 velas), medido aparte: +28,8 MB de heap y +56 MB de RSS.
  - Peor caso proyectado (no medido): ~190 MB de RSS. Se alcanza cuando el historial del paso 2
    llene el almacén. Aceptado por el Gerente (G3, opción A, 2026-12-04): los ~130 MB de partida ya
    los usa el proceso sin este cambio; el paso 1 suma ~29 MB de heap.
- **Sin historial (paso 2), la gráfica solo ve las velas desde que arrancó el servicio.**

## Paso 2 — Historial desde Binance al arrancar y al reconectar

- **Objetivo:** la gráfica arranca con pasado real y no quedan huecos tras una caída.
- **Archivos:** `apps/market-data/src/history/binance-klines.ts` (cliente REST con `fetch`
  nativo), `apps/market-data/src/history/backfill.ts`, cambios en `adapters/binance.ts` (avisar
  al reconectar) y en `env.ts`/`.env.example` (`BINANCE_SPOT_REST_URL`,
  `BINANCE_FUTURES_REST_URL`).
- **Endpoints (probados en vivo el 2026-11-21):** spot `https://api.binance.com/api/v3/klines`,
  futuros `https://fapi.binance.com/fapi/v1/klines`; `symbol`, `interval`, `startTime`,
  `endTime`, `limit` (máximo 1000). El mercado de cada símbolo sale de `normalizer/symbol-map.ts`.
- **Comportamiento:**
  - Al arrancar: por símbolo e intervalo, las últimas `limit` velas directo de Binance (Binance
    ya da 5m…1d). Son 31 × 6 = 186 llamadas.
  - Al reconectar: desde el `openTime` de la última vela terminada hasta ahora, solo 1m, y se
    vuelven a derivar los demás (paso 3).
  - Descartar la vela con `closeTime` > ahora (la vela en curso).
  - Redondear precios a `pricePrecision`; volumen = campo `[5]`.
  - Validar cada fila con Zod; una fila inválida se descarta y se registra.
- **Depende de:** paso 1 (el almacén).
- **Riesgo:** peso por llamada (spot 2; futuros variable según `limit`) y límite por minuto de
  Binance [SIN VERIFICAR el límite exacto]. Espaciar las llamadas y reintentar con backoff.
- **Tests:** cliente con `fetch` falso (parseo, vela en curso descartada, fila inválida); backfill
  sin huecos ni duplicados cuando el historial se solapa con las velas en vivo.
- **Cómo se verifica:** arrancar con `FEED=live` y pedir `GET /candles` de 1m, 1h y 1d: cada
  respuesta trae `limit` velas consecutivas (`openTime` separados exactamente por el intervalo).
- **Estimado:** 1–1,5 sesiones.

## Paso 3 — Velas derivadas 5m, 15m, 1h, 4h y 1d

- **Objetivo:** una sola fuente: las velas mayores salen de las de 1m terminadas, en vivo y tras
  un historial de reconexión.
- **Archivos:** `apps/market-data/src/candles/derive.ts` y su test; cambios en el agregador.
- **Comportamiento:** al cerrarse una vela de 1m, se actualiza la vela en curso de cada intervalo
  mayor (open de la primera, high máximo, low mínimo, close de la última, volumen sumado); al
  pasar su `openTime + intervalo`, queda terminada y va al almacén.
- **Depende de:** paso 1.
- **Tests:** 60 velas de 1m dan 1 de 1h correcta; 4h alineada a 00/04/08 UTC y 1d a 00:00 UTC;
  minutos faltantes (G2) no inventan precios.
- **Cómo se verifica:** con `FEED=live`, comparar 1h derivada con el kline de 1h de Binance
  (open, high, low, close) en una muestra de control.
- **Estimado:** 0,5–1 sesión.

## Paso 4 — Guardar en `candles` y leer `tradable` (M3)

- **Objetivo:** las velas sobreviven a un reinicio y `status` marca no operable (D-05, M3).
- **Archivos:** `apps/market-data/src/candles/pg-candle-store.ts`,
  `apps/market-data/src/gateway/tradable-reader.ts`, `env.ts` (`DATABASE_URL`, obligatoria en
  producción), `.env.example`, `package.json` (`pg` 8.23.1 y `@types/pg` 8.23.1, ya aprobados).
- **Comportamiento (contrato en `apps/api/prisma/README.md`):**
  - Pool de máximo 5 conexiones.
  - Upsert por lotes con `unnest` al cerrar velas, sin repetir una vela dentro del lote (queda la
    última).
  - `DO UPDATE` solo de `open/high/low/close/volume`.
  - `open_time` como `Date`. Al leer, `NUMERIC` llega como texto: convertir a `number`.
  - Una vela rechazada por una regla CHECK se registra con la vela; el servicio no se cae.
  - Mientras el `INSERT` no termina, la vela recién cerrada no está ni en el almacén ni como vela
    en curso: un `GET /candles` en esa ventana no la ve. Cerrar ese hueco (por ejemplo, el
    agregador la guarda hasta que se confirme). Hallazgo del `/code-review` del paso 1.
  - `SELECT symbol, tradable FROM instruments` cada 30 s. Si falla, se conserva la última lista y
    se registra al caer y al volver.
  - `symbolStatus()` recibe `enabled`; un cambio de `tradable` publica un `status` nuevo al
    momento: `marketOpen: false` con `stale: false` si el precio está vigente (M3).
- **Depende de:** pasos 1–3. Tabla en `main` (PR #20). Base de tests: ayudante propio en
  `apps/market-data/src/testing/` (D-28).
- **Tests:** integración con Postgres real (migraciones de `apps/api/prisma/migrations` en orden
  y un instrumento cargado): lote, upsert del hueco, vela repetida en el lote, lectura de rango;
  unitarios de `tradable-reader` (falla conserva la lista) y del `status` M3.
- **Cómo se verifica:** con `pnpm infra:up`, `db:migrate` y `db:seed`, arrancar, reiniciar
  market-data y ver que `GET /candles` conserva las velas; poner `tradable = false` en un
  símbolo de la base local y ver en `/ws/market` `marketOpen: false, stale: false` en ≤ 30 s.
- **Estimado:** 1 sesión.

## Paso 5 — Feed de repetición

- **Objetivo:** reproducir mensajes grabados de Binance: QA prueba sin red y sirve de
  contingencia si Binance cae.
- **Archivos:** `apps/market-data/src/adapters/replay.ts` (implementa `FeedAdapter`),
  `create-feed.ts`, `env.ts` (`FEED=replay`, `REPLAY_FILE`), una grabación nueva en
  `apps/market-data/recordings/` y un script para grabar.
- **Comportamiento:** cada línea de la grabación lleva el mensaje crudo y su desfase en ms; el
  feed pasa los mensajes por el mismo normalizador que `binance.ts` y respeta los tiempos. `ts`
  es la hora de reproducción (lección 5). Igual que el mock, bloqueado en producción salvo orden
  del Gerente.
- **Depende de:** nada. Los 12 mensajes de `binance.fixtures.ts` no alcanzan: grabar al menos
  10 minutos de los 31 símbolos.
- **Tests:** orden y ritmo con `vi.useFakeTimers()`, mensaje inválido descartado, fin de archivo
  (repetir o parar, decidir en el plan del paso).
- **Cómo se verifica:** `FEED=replay` y el cliente de 60 s: 31 símbolos con ticks.
- **Estimado:** 0,5–1 sesión.

## Paso 6 — Prueba de reconexión cortando la red

- **Objetivo:** evidencia de que el feed se recupera solo y sin huecos.
- **Archivos:** `docs/market-data/evidencia-reconexion.md` (logs y resultados).
- **Cómo:** con `FEED=live`, cortar la red local (Wi-Fi apagado o regla de firewall) 2 minutos y
  volver.
- **Debe verse:**
  - `status` `stale: true` tras el umbral de cada símbolo;
  - reintentos con backoff hasta 30 s;
  - reconexión y `stale: false`;
  - historial que rellena el hueco (paso 2): `GET /candles` de 1m sin `openTime` faltantes ni
    repetidos;
  - con el paso 4, las mismas velas en la tabla.
- **Depende de:** paso 2 (y 4 para la tabla).
- **Estimado:** 0,5 sesión.

## Decisiones del Gerente sobre este plan

G1–G4 quedaron resueltas por D-28 (2026-12-02):

| ID  | Tema                       | Decisión                                                        |
| --- | -------------------------- | --------------------------------------------------------------- |
| G1  | Último tick al suscribirse | Se envía después del `status`, también si el precio es obsoleto |
| G2  | Minutos sin ticks          | Sin vela inventada en vivo; el historial del paso 2 rellena     |
| G3  | Volumen en vivo            | 0 en V0.1; volumen real en V0.2                                 |
| G4  | Base de tests del paso 4   | Ayudante propio en `apps/market-data/src/testing/`              |

## Fuera de V0.1

- Volumen en vivo (D-28), calendario de bolsa (D-05), carga con 500 clientes (QA).
