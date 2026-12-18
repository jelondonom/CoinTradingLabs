# Plan del Agente Datos de Mercado — V0.1

Actualizado: 2026-12-18 (`main` en `388d876`). Fuentes: `docs/decisiones-gerente.md` (D-28, D-33),
ADR-0004, ADR-0005, `docs/checklist-v0.md`, `apps/api/prisma/README.md` (tabla `candles`) y las
órdenes del Gerente del 2026-11-27, 2026-12-03, 2026-12-04, 2026-12-05, 2026-12-10, 2026-12-11, 2026-12-12, 2026-12-13
2026-12-17 y 2026-12-18. Si este plan choca con
`decisiones-gerente.md`, manda `decisiones-gerente.md`.
Se pone al día en el PR de cada tarea que lo cambie.

## Reglas para cada paso

- Rama `<tipo>/<tarea>` desde `origin/main`, en `C:\dev\ctl-datos-<tarea>`. Al fusionar se borran
  la rama remota y la carpeta.
- Flujo: plan del paso → OK del Gerente → código y tests → tests, `pnpm lint` y `pnpm build` →
  `/code-review` → PR con la plantilla llena → CI en verde con `main` al día. El merge lo hace el
  Gerente.
- Tests: basta `pnpm --filter @coin/market-data test` (Gerente, 2026-12-03, en G1); nunca
  `pnpm test` en la raíz en local (lo corre el CI). Los de integración usan bases propias
  `coin_md_test_*` y corren en local sin aviso (Gerente, 2026-12-10, P2 del paso 4); nunca tocan
  `coin_api_test*` ni `coin_qa_*`.
- En el mismo PR: la casilla de `docs/checklist-v0.md` (solo con evidencia) y este plan al día.
- Antes de empezar en una carpeta nueva: `pnpm install` y `pnpm build:shared`.

## Lo que ya existe y sirve de base

- `apps/market-data/src/candle-aggregator.ts`: arma en memoria la vela en curso de cada símbolo
  e intervalo (`openTime = floor(ts / intervalMs) * intervalMs`) y devuelve las que se terminan,
  que van al `CandleStore` (paso 1). Los ticks arman la de 1m y la de 1m arma las mayores
  (paso 3, `candles/derive.ts`). `seed()` la siembra con la de Binance (paso 2).
- `apps/market-data/src/history/`: historial de Binance al arrancar y al reconectar (paso 2).
- `normalizer/symbol-map.ts`: cripto y EURUSD del spot de Binance; acciones, ETF y materias primas
  de sus contratos perpetuos (11 spot y 20 futuros). Coincide con D-33 (revisado el 2026-12-05).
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

## Paso 1 — `GET /candles` con almacén en memoria — HECHO (PR #55)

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

## Paso 2 — Historial desde Binance al arrancar y al reconectar — HECHO (PR #58)

- **Objetivo:** la gráfica arranca con pasado real y no quedan huecos tras una caída.
- **Archivos** (`apps/market-data/src/`): `history/binance-klines.ts` (cliente REST con `fetch`
  nativo, 10 s de tope por pedido), `history/backfill.ts`, `seed()` en `candle-aggregator.ts`,
  `applyHistory` y `lastClosedOpenTime` en `app.ts`, disparo en `index.ts` (solo `FEED=live`),
  `env.ts` y `.env.example` (`BINANCE_SPOT_REST_URL`, `BINANCE_FUTURES_REST_URL`).
- **Endpoints:** spot `https://api.binance.com/api/v3/klines`, futuros
  `https://fapi.binance.com/fapi/v1/klines`. El mercado de cada símbolo sale de
  `normalizer/symbol-map.ts`. **El servidor de producción debe alcanzar estos REST
  (`api.binance.com` y `fapi.binance.com`), no solo los WebSocket** (Gerente, 2026-12-05; lo
  pasa al Arquitecto para su prueba de P9).
- **Límites de Binance (medidos el 2026-12-05):** spot 6000 de peso/min, peso 2 por pedido;
  futuros 2400/min, peso 1 (`limit` < 100), 2 (100–499) o 5 (500–1000), según
  `x-mbx-used-weight-1m`.
- **Comportamiento:**
  - Al arrancar: por símbolo e intervalo, las últimas 1000 velas directo de Binance. Son
    31 × 6 = 186 pedidos, máximo 4 a la vez.
  - Al reconectar (cada `connected` del feed): por serie, desde el `openTime` de la última vela
    terminada guardada (incluida) hasta la vela en curso; si la brecha pasa de 1000 intervalos,
    las últimas 1000. Desde el paso 3, solo 1m (ver paso 3). Si ya corre un relleno, queda uno
    solo pendiente.
  - Una vela de Binance con el mismo `openTime` pisa la guardada en vivo; no se repiten velas.
  - La última fila con `closeTime` > ahora − 5 s (margen por si el reloj local va adelantado) es
    la vela en curso: siembra la del agregador con el OHLC de Binance y volumen 0 (Gerente, P1;
    D-28). Nunca se guarda como terminada.
  - Precios redondeados a `pricePrecision`; volumen de las terminadas = campo `[5]`.
  - Cada fila se valida con Zod y `candleSchema`; una inválida o desalineada se descarta y se
    registra.
  - Reintentos (4 intentos, backoff de 1 s a 30 s) ante red caída, 5xx, 429 y 418; un 429/418
    respeta `Retry-After` y frena a todas las series. Un 4xx distinto no se reintenta. Una serie
    que falla se registra y no frena a las demás: queda con velas en vivo hasta la siguiente
    reconexión. Un error dentro del relleno se registra y no tumba el proceso.
- **Tests:** `binance-klines.test.ts` (8), `backfill.test.ts` (8), `seed` en
  `candle-aggregator.test.ts` (4), "el historial de Binance pisa las velas en vivo…" en
  `app.test.ts` y `env.test.ts`. 122 tests de market-data en verde.
- **Verificado al arrancar (2026-12-05, `FEED=live`, `node dist/index.js`):**
  - Relleno del arranque: 186 series, 0 fallidas, 170.920 velas, 14,3 s, peso máximo 600 de
    2400/min (futuros).
  - `GET /candles?limit=1000` de 1m, 1h y 1d para BTCUSD, AAPL y XAUUSD: 1000 velas consecutivas
    y alineadas, sin saltos (AAPL 1d trae 244 y XAUUSD 1d 360: es todo lo que tiene Binance).
  - La vela 1d en curso tiene el mismo `openTime` y open que Binance.
  - Memoria con el almacén lleno: RSS 148,6 MB, heap usado ~68–70 MB (G3 aceptó ~190 MB).
  - WS de 60 s: 31/31 símbolos con ticks, máximo 4/s.
- **Reconexión:** probada solo en tests y con el relleno corto que dispara el `connected`
  inicial (186 pedidos cortos, 11,6 s, peso 720). La caída de 2 minutos se probó en el paso 6, y
  ahí se marcó la casilla del checklist.

## Paso 3 — Velas derivadas 5m, 15m, 1h, 4h y 1d — HECHO (PR #66)

- **Objetivo:** una sola fuente: las velas mayores salen de las de 1m, en vivo y tras el
  historial de una reconexión. Al reconectar basta pedir 1m: 31 pedidos en vez de 186.
- **Archivos** (`apps/market-data/src/`): `candles/derive.ts` (funciones puras), el agregador
  (`update(tick)` devuelve las 6 velas en curso y las terminadas; `foldHistory`), `applyHistory`
  en `app.ts` y `history/backfill.ts`.
- **Comportamiento:**
  - Los ticks arman la vela de 1m; cada cambio de la de 1m actualiza la vela en curso de 5m…1d:
    open del minuto más antiguo, high máximo, low mínimo, close del más nuevo. Cuando empieza su
    período siguiente, la mayor queda terminada y va al almacén. En vivo, el WS y `GET /candles`
    muestran lo mismo que antes.
  - Volumen 0 en las derivadas (Gerente, P1): un volumen parcial engaña más que un 0 claro. Las
    velas mayores que llegan directo de Binance traen su volumen real.
  - Una vela mayor sembrada con la de Binance fija el open del período: ningún minuto lo cambia.
  - El historial de 1m de una reconexión se suma a la vela mayor en curso; completa la última
    terminada aquí si empalma con ella (sin hueco entre lo visto en vivo y el historial); y arma
    los períodos de la caída que cubre enteros. Nunca toca una vela mayor más vieja, nunca guarda
    una a medias y solo vuelve a guardar la última terminada si el historial la cambió. Una vela
    mayor que llega directo de Binance manda: el historial de 1m ya no la toca.
  - Al arrancar se piden los 6 intervalos (1000 velas de 1d no salen de 1m). Al reconectar, solo
    1m; una serie mayor se pide si no tiene velas o si la caída pasó de 1000 minutos (Gerente,
    P2). Qué series pedir se decide antes de pedir nada; cada pedido se arma justo antes de salir.
  - Minutos sin ticks (G2) no dan vela ni precio.
- **Tests:** `derive.test.ts` (5), `candle-aggregator.test.ts` (22: derivadas, alineación 4h/1d,
  G2, semilla, `foldHistory`), `backfill.test.ts` (11) y "el historial de 1m de una reconexión
  completa la vela de 1h…" en `app.test.ts`. 144 tests de market-data en verde.
- **Verificado (2026-12-06 UTC):**
  - Con datos reales: sumar las klines de 1m de Binance con `deriveFromMinutes` da exactamente su
    kline de 1h, 4h y 1d (open, high, low, close) en BTCUSD, ETHUSD, EURUSD (spot), AAPL y
    XAUUSD (futuros): 15 de 15 iguales, incluido 1d con 1440 minutos.
  - `FEED=live`, `node dist/index.js`, dos corridas (la segunda tras los arreglos del
    `/code-review`): relleno del arranque 186 series, 0 fallidas, 14,3 s y 19,5 s, peso 626 y
    600; relleno del `connected` 31 pedidos y 155 series derivadas, 2,1 s y 2,2 s (antes, 186
    pedidos y 11,6 s).
  - `GET /candles?limit=1000` de 1m, 1h y 1d (BTCUSD, AAPL, XAUUSD), en las dos corridas:
    consecutivas y alineadas; la vela 1d en curso con el mismo open que Binance.
  - WS de 60 s: 31/31 símbolos con ticks y máximo 4/s desde el segundo 1, en las dos corridas.
    Obsoletos al final: ninguno en la segunda; MSFT en la primera (madrugada del domingo UTC).
    Este paso no toca el camino de los ticks ni el umbral de obsoleto; que Binance no mandara
    precios de MSFT ese minuto queda [SIN VERIFICAR]. La grabación del paso 5 (sábado
    2026-12-12) es consistente con eso: el `bookTicker` de MSFT pasa hasta 53 s sin mensajes.
- **La caída que cruza un período de 5 minutos se probó en el paso 6, con proxy local.**

## Paso 4 — Guardar en `candles` y leer `tradable` (M3)

Plan aprobado el 2026-12-10, en dos PR (P1): primero 4a (M3), porque el Frontend lo espera, y
después 4b (velas en Postgres). G4: el Arquitecto agrega `DATABASE_URL` a market-data en
`infra/compose.prod.yml` (opción A, PR #77); un rol de base propio queda para V0.2 (opción B).

### 4a — `tradable` y `status` M3 — HECHO (PR #74)

- **Archivos:** `db/pool.ts` (pool de 5, conectar y consultar fallan en 5 s como mucho),
  `gateway/tradable-reader.ts` (lee cada 30 s; si falla conserva la lista y registra la caída y
  la vuelta una vez; símbolos fuera del catálogo se ignoran; sin lecturas superpuestas),
  `stale-tracker.ts` (`symbolStatus(…, enabled)` y `setEnabled`), `index.ts` (primera lectura
  antes de abrir el puerto; `/health` con `database` según la última lectura, para responder
  al momento aunque la base cuelgue), `env.ts` (`DATABASE_URL` obligatoria en
  producción), `testing/test-database.ts` (fuera del build) y `.env.example`.
- **Evidencia (2026-12-11):** 161 tests de market-data en verde, con el de integración
  `tradable-reader.integration.test.ts` contra Postgres real (base `coin_md_test_tradable`, las
  migraciones del Backend en orden); `pnpm lint` y `pnpm build` en verde. En vivo (`FEED=live`,
  misma base): `/health` con `database: up`; `UPDATE instruments SET tradable = false` en AAPL →
  `status` `marketOpen: false, stale: false` a los 19,0 s; al habilitarlo, `marketOpen: true` a
  los 29,9 s; BTCUSD sin cambios y 260 ticks en la prueba; 0 errores en el log.

### 4b — Velas en `candles` — HECHO (PR #80)

- **Archivos:** `candles/pg-candle-store.ts`, `index.ts` (con `DATABASE_URL` las velas van a
  Postgres; sin ella, en memoria), `gateway/candles-route.ts` (500 `internal` si la base falla) y
  `history/backfill.ts`.
- **Comportamiento (contrato en `apps/api/prisma/README.md`):**
  - Upsert por lotes de hasta 5000 filas con el SQL del README, en una sola cola y en orden de
    llegada. Una vela repetida en espera va una sola vez: queda la última versión.
  - `addClosed` vuelve en el acto: la vela queda en espera hasta que su `INSERT` termina y
    `GET /candles` la ve igual. Así se cierra el hueco que encontró el `/code-review` del paso 1.
  - Base caída: reintenta con espera creciente (1 s hasta 30 s) y los precios siguen; registra la
    caída y la vuelta una vez. Más de 200 000 velas en espera (~40 MB, G3): descarta las más viejas y lo
    registra. Al cerrar, espera la cola 5 s como mucho; lo que falte lo trae el historial.
  - Una vela que viola una regla CHECK se registra con la vela y se descarta; el resto del lote
    se guarda. Un símbolo sin fila en `instruments` (base sin `db:seed`) se registra una vez por
    lote, con cuántas velas se descartaron.
  - Al leer, `NUMERIC` llega como texto y se convierte a `number`; `open_time` va y vuelve como
    `Date`.
  - La primera corrida del historial de cada proceso pide los 6 intervalos desde su última vela
    guardada: tras un reinicio, las velas mayores en curso necesitan su semilla de Binance. Si no
    puede leer el almacén (base caída), repite el relleno cada 30 s hasta poder.
- **Evidencia (2026-12-12):** 178 tests de market-data en verde, con
  `pg-candle-store.integration.test.ts` contra Postgres real (base `coin_md_test_candles`): lote
  leído por otro almacén (un reinicio) con los precios exactos, upsert del hueco, vela repetida
  en el pedido, rango y `limit`, y velas rechazadas por CHECK y por llave foránea mientras las
  demás se guardan. `pnpm lint` y `pnpm build` en verde. En vivo (`FEED=live`, base propia
  `coin_md_test_live` con los 31 instrumentos):
  - Primer arranque: 186 series, 0 fallidas, 171 060 velas guardadas en 14,8 s, peso 600.
  - Velas de 1m cerradas en vivo guardadas en la tabla. Con market-data apagado 80 s, el segundo
    arranque pidió 186 series con `startTime`, 219 velas, en 11,9 s y con peso 132.
  - Después del reinicio, `GET /candles` de 1m, 1h y 1d en BTCUSD, AAPL y XAUUSD sin huecos
    (1000 velas, salvo AAPL 1d con 251 y XAUUSD 1d con 367, todo lo que tiene Binance), y la vela
    en curso con el mismo open que Binance en las nueve series. `/health` con `database: up` y
    0 errores en el log.

## Paso 5 — Feed de repetición — HECHO (PR #91)

Plan aprobado el 2026-12-12. P1: al terminar la grabación vuelve a empezar y registra cada
vuelta. P2: la grabación de 10 minutos, comprimida, va en el repo. P3: `FEED=replay` usa la misma
`ALLOW_MOCK_FEED_IN_PRODUCTION`; ningún feed no real en producción sin orden del Gerente.

- **Archivos:** `src/adapters/replay.ts` (`name: 'replay'`, `simulated: true`), `create-feed.ts`,
  `env.ts` (`FEED=replay`, `REPLAY_FILE`), `.env.example`, `src/tools/record-binance.ts` (fuera
  del build; `pnpm --filter @coin/market-data record:binance`) y
  `recordings/binance-2026-12-12.jsonl.gz`. El script quedó en `src/tools/` y no en `scripts/`
  para que `tsc` lo revise.
- **Comportamiento:** una línea por mensaje, `{"t": desfase en ms, "m": "spot" | "futures",
"d": mensaje crudo}`. Pasa por el mismo `normalizeBookTicker` que el feed real, con `ts` = hora
  de reproducción (lección 5), y respeta los tiempos grabados. Líneas o mensajes inválidos se
  cuentan y se registran sin detener el feed. Al terminar vuelve a empezar tras una pausa de al menos 1 s: entre el final y
  el inicio hay un salto de precio. No abre conexiones de red. Con un feed que no es `live`
  (simulado o repetición) las velas quedan en memoria y nunca van a la tabla `candles`: sus
  precios no corresponden a su hora (hallazgo del `/code-review`).
- **Grabación:** 2026-12-12, de 13:46 a 13:56 (Colombia), sábado. 18 694 mensajes de los 31
  símbolos, como mucho 4 por segundo y símbolo, 0 rechazados, 438 KB. Con la bolsa cerrada, seis
  contratos pasan más de 30 s sin cambios en su libro (MSFT 53 s, AMZN 38 s, ORCL 49 s, NFLX
  65 s, LLY 169 s y XPTUSD 76 s; LLY no manda nada en los primeros 2 minutos): en la repetición
  se marcan obsoletos por momentos, igual que pasó en vivo.
- **Evidencia (2026-12-12):** 190 tests de market-data en verde (orden y ritmo con timers
  falsos, `ts` de reproducción, vuelta registrada, líneas y mensajes inválidos, `stop` a mitad,
  `.gz`, archivo vacío y la grabación incluida: 10 minutos, 31 símbolos y todos sus mensajes
  pasan el normalizador); `pnpm lint` y `pnpm build` en verde. En vivo con `FEED=replay` y las URL
  de Binance apuntando a un puerto cerrado: cliente de 60 s con 30/31 símbolos con ticks; en una
  vuelta completa (610 s), 31/31, máximo 4 por segundo y símbolo, una vuelta registrada y
  0 errores. `pnpm --filter @coin/market-data deploy --prod` copia `recordings/`: la grabación
  llega a la imagen sin tocar `files`.

## Paso 6 — Prueba de reconexión — HECHO con proxy local; el corte real de red queda para staging

- **Objetivo:** evidencia de que el feed se recupera solo y sin huecos.
- **Cambio del Gerente (2026-12-17):** en vez de apagar el Wi-Fi, un proxy local entre market-data
  y Binance corta 2 minutos. El corte real de red se hace en staging, y hasta entonces la casilla
  "Prueba de reconexión cortando la red" sigue abierta.
- **Evidencia:** `docs/market-data/evidencia-reconexion.md`. Dos cortes el 2026-12-17 (conexiones
  cerradas y conexiones mudas): los 31 símbolos volvieron a `stale: false`, y en 1m, 5m y 1h no
  falta ni se repite ninguna vela, en `GET /candles` y en la tabla `candles`.
- **Lo que salió de este paso:**
  - Defecto: un intento de conexión sin respuesta podía quedar colgado unos 5 minutos. Es DEF-008;
    ver la sección siguiente.
  - G5: el Gerente eligió B (2026-12-18). El Arquitecto sube a 60 s el umbral de NFLX, LLY,
    XPTUSD, AMZN, MSFT, AVGO y ORCL en `packages/shared`.
  - Corte real de red: queda para staging.

## DEF-008 — Límite de 10 s al conectar con Binance — HECHO en `fix/market-data-connect-timeout`

Plan aprobado el 2026-12-18 (Media).

- **Problema:** un servidor que acepta la conexión y no contesta dejaba el intento colgado; con
  Node 24 tardó 306 s en fallar. El vigilante de silencio solo revisa conexiones abiertas, así que
  ese mercado seguía sin precios unos 5 minutos más (sus símbolos sí salían `stale: true`).
- **Arreglo:** `adapters/binance.ts` (`connectTimeoutMs`, 10 s por defecto, el mismo tope que el
  historial). Si la conexión no abre a tiempo, se cierra y entra a los reintentos de siempre con
  la causa `sin respuesta al conectar`. Un evento tardío del intento cortado se ignora, y `stop()`
  no deja temporizadores.
- **Historial:** `history/binance-klines.ts` ya tenía un tope de 10 s por pedido y no tenía el
  defecto. El tope ahora es configurable (`requestTimeoutMs`) para probarlo contra el mismo
  servidor mudo.
- **Tests:** en `adapters/binance.test.ts`, uno con un servidor local real que acepta y nunca
  contesta: dos intentos seguidos se cortan con `sin respuesta al conectar`. Sin el arreglo falla,
  porque no hay ningún corte. También hay tres con timers falsos: corta a los 10 s, no corta una
  conexión que abre a tiempo, y `stop()` a mitad de la conexión. En `history/binance-klines.test.ts`,
  el pedido falla a su tope. 195 tests de market-data en verde, con `pnpm lint` y `pnpm build`.
- **En vivo (2026-12-18, `FEED=live`, puerto 3011, en memoria):** proxy local mudo 2 minutos, que
  acepta los intentos nuevos y nunca contesta. El silencio se detectó a los 31 s. Después, cada
  intento se cortó a los 10 s con esperas de 1975 a 26 413 ms, y el feed volvió solo al abrir el
  proxy, con el historial sin fallas. Antes del arreglo, un solo intento quedaba colgado todo el
  corte.
- **Lo que el arreglo no resuelve:** cortar el intento no libera su conexión TCP. Con Node 24.11 y
  24.23, ni el `close()` de un WebSocket que conecta ni el `abort` de un `fetch` cerraron la
  conexión colgada; la 24.23 la dejó abierta los 330 s que duró la medición. Con la 24.0, el
  `fetch` sí la cerró 4 s después. Lo que sí se cierra al
  instante es una conexión nueva que Node abre en ese momento. Mientras Binance siga aceptando sin
  contestar, cada intento cortado (uno cada 10 a 40 s por mercado) deja una conexión abierta; el
  historial ya tenía este comportamiento con su tope de 10 s. Market-data no tiene acceso a esas
  conexiones con el `WebSocket` y el `fetch` de Node. Se reporta al Gerente aparte.
- **CI:** los primeros tests revisaban que el servidor viera cerrarse la conexión. En local
  pasaban por la conexión nueva y en el CI fallaron. Ahora el test del feed prueba el reintento con
  un segundo corte, y ninguno depende de cuándo suelta Node la conexión.

## Decisiones del Gerente sobre este plan

G1–G4 quedaron resueltas por D-28 (2026-12-02):

| ID  | Tema                       | Decisión                                                        |
| --- | -------------------------- | --------------------------------------------------------------- |
| G1  | Último tick al suscribirse | Se envía después del `status`, también si el precio es obsoleto |
| G2  | Minutos sin ticks          | Sin vela inventada en vivo; el historial del paso 2 rellena     |
| G3  | Volumen en vivo            | 0 en V0.1; volumen real en V0.2                                 |
| G4  | Base de tests del paso 4   | Ayudante propio en `apps/market-data/src/testing/`              |

**G5. Umbral de obsoleto de las acciones quietas** (Gerente, 2026-12-13): opción C, medir con la
bolsa abierta y proponer. Medido el 2026-12-17 (`evidencia-reconexion.md`). Decisión del 2026-12-18:
B, subir a 60 s NFLX, LLY, XPTUSD, AMZN, MSFT, AVGO y ORCL. Lo cambia el Arquitecto en `packages/shared`.

## Fuera de V0.1

- Volumen en vivo (D-28), calendario de bolsa (D-05), carga con 500 clientes (QA).
