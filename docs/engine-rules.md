# Reglas del motor de trading (V0)

- Responsable: Agente Backend Motor de Trading.
- Estado: V0, aprobado por el Gerente el 2026-11-16.
- Código: `apps/api/src/engine/`. Esquema: `apps/api/prisma/schema.prisma`.

Este documento es la referencia para implementar y probar el motor. Si el código y este documento
no coinciden, es un error en uno de los dos.

## 1. Supuestos V0

| Tema                  | Regla V0                                                             |
| --------------------- | -------------------------------------------------------------------- |
| Saldo inicial         | 100.000 USD por cuenta                                               |
| Apalancamiento        | 1:1. Sin margen ni stop-out                                          |
| Tipos de orden        | Solo `market`                                                        |
| Dirección             | Solo largos. Una venta únicamente reduce o cierra una posición larga |
| Venta parcial         | Permitida                                                            |
| Cierre automático     | Un stop loss y un take profit por posición (D-42, §13)               |
| Comisiones            | Ninguna. El único costo es la diferencia entre `bid` y `ask`         |
| Moneda                | Todo cotiza y se liquida en USD                                      |
| Posiciones por cuenta | Una posición abierta por símbolo (posición neta, precio promedio)    |
| Ranking (D-25)        | Retorno truncado hacia −∞ a 4 decimales en %; desempate en §11       |

Comisiones, tamaño máximo por orden y límite de posiciones abiertas siguen pendientes de decisión
del Gerente. Mientras no se decidan, no existen.

## 2. Principios

1. El servidor es la única fuente de verdad. El cliente envía símbolo, lado, cantidad y
   `clientOrderId`; nunca precios, saldos ni P&L. El stop loss y el take profit (§13) son el único
   precio que envía: dicen cuándo vender, nunca a cuánto.
2. El motor es puro: recibe estado (cuenta, posición, instrumento, tick, hora) y devuelve un
   resultado. No lee reloj, red ni base de datos.
3. Todo cálculo usa `decimal.js`. Los valores viajan como `number` en el cable (ADR-0002) y se
   convierten solo en el borde de la API.
4. Las órdenes de una misma cuenta se procesan en serie, y cada ejecución ocurre dentro de una
   sola transacción de base de datos.
5. El saldo se deriva de `ledger_entries`, que es solo de inserción.

## 3. Precio de ejecución

- Una compra se ejecuta al `ask` del último tick del servidor.
- Una venta se ejecuta al `bid` del último tick del servidor.
- El precio del tick se usa tal cual, sin redondeo adicional. Con cada ejecución se guardan
  `bid`, `ask` y la marca de tiempo del tick (`fills.tick_bid`, `tick_ask`, `tick_ts`).
- Una orden market se ejecuta completa o se rechaza. No hay ejecución parcial.

## 4. Redondeo

- **Cantidad**: debe tener como máximo `quantityPrecision` decimales y ser mayor o igual a
  `minQuantity`. Si no, la orden se rechaza con `invalid_quantity`. El motor nunca redondea una
  cantidad pedida por el cliente; en una orden por monto, la calcula redondeando hacia abajo (§6).
- **Monto de una ejecución** (`notional`): `cantidad × precio`, redondeado a centavos siempre en
  contra del participante (D-01). En una compra se redondea hacia arriba (`ROUND_CEIL`) y en una
  venta hacia abajo (`ROUND_FLOOR`). Es el único valor que mueve el libro contable.
- **Por qué** (DEF-001): con redondeo al más cercano, comprar en trozos y vender de golpe al
  mismo precio creaba dinero (hasta medio centavo por orden). Con el redondeo en contra, a precio
  fijo ninguna secuencia de órdenes sube el equity.
- **Resto del dinero** (valor de mercado, costo liberado en una venta parcial): se redondea a
  centavos al más cercano, la mitad hacia arriba (`ROUND_HALF_UP`). Estos valores no mueven el
  saldo.

## 5. Validaciones y rechazos

Las validaciones se evalúan en este orden. La primera que falla define el motivo. Una orden
rechazada se guarda con `status = rejected` y su motivo, y no genera asientos contables.

| Orden | Condición                                                                      | Motivo                  |
| ----- | ------------------------------------------------------------------------------ | ----------------------- |
| 1     | El instrumento está deshabilitado (`tradable = false`)                         | `market_closed`         |
| 2     | La hora está fuera de la ventana de la competencia `[startsAt, endsAt)`        | `market_closed`         |
| 3     | No hay ningún tick del símbolo                                                 | `no_price`              |
| 4     | El tick es obsoleto: `ahora − tick.ts > umbral` o `tick.ts − ahora > 2 s`      | `stale_price`           |
| 5     | La cantidad (pedida o calculada) no cumple `quantityPrecision` o `minQuantity` | `invalid_quantity`      |
| 6     | `notional < 10 USD`, salvo una venta que cierra toda la posición               | `below_minimum`         |
| 7     | Compra: `notional > saldo`                                                     | `insufficient_funds`    |
| 8     | Venta: no hay posición abierta o `cantidad > cantidad de la posición`          | `insufficient_position` |

Notas:

- **Mercado cerrado**: en V0 no hay horarios por tipo de activo, porque los precios de acciones y
  materias primas vienen de contratos que cotizan todos los días a toda hora.
- **Precio obsoleto** (D-11): el umbral de cada símbolo es `staleAfterMs(symbol)`, de
  `@coin/shared`, la misma función con la que `market-data` marca el precio obsoleto. Así la
  pantalla y el motor nunca se contradicen. La API se lo pasa al motor en cada orden
  (`apps/api/src/modules/orders/place-order.ts`); no hay variable de entorno.
- **Tick del futuro** (D-11, DEF-002): un tick con fecha más de 2 segundos posterior a la hora del
  servidor también es obsoleto (`MAX_TICK_FUTURE_MS`, de `@coin/shared`). Los 2 segundos toleran
  relojes un poco desalineados; sin este límite, un tick mal fechado seguiría sirviendo aunque el
  feed se caiga.
- **Monto mínimo** (D-01): 10 USD por orden (`MIN_ORDER_USD`, de `@coin/shared`), comparado contra el `notional` ya
  redondeado en su dirección. Una venta de toda la posición siempre se permite: si no, una
  posición que vale menos de 10 USD quedaría atrapada (decisión del Gerente, 2026-11-18). Una
  venta sin posición y por menos de 10 USD se rechaza con `below_minimum`, porque la fila 6 va
  antes que la 8.
- **Idempotencia**: si llega una orden con un `clientOrderId` que la cuenta ya usó, se devuelve la
  orden original sin ejecutar nada.
- **Orden por monto** (D-09): las filas 1 a 4 van primero porque sin precio no hay cantidad que
  calcular; ese rechazo se guarda con `quantity = 0` y su `amountUsd` (A3). Con precio, la
  cantidad se calcula (§6) y la orden sigue desde la fila 5 como una por cantidad. Si la cantidad
  calculada es 0 (el monto no alcanza una unidad de `quantityPrecision`), la fila 5 rechaza con
  `invalid_quantity` y `quantity = 0`, antes que `below_minimum`. Una venta por más que la
  posición da `insufficient_position`, sin recortar (T2, Gerente, 2026-12-06): vender todo va por
  `POST /positions/:id/close` (D-31).

## 6. Efecto de una ejecución

### Compra

1. `notional = redondearHaciaArriba(cantidad × ask)`.
2. Asiento contable `trade_buy` por `−notional`. El saldo baja en `notional`.
3. Posición: si no hay una abierta, se crea. Luego `quantity += cantidad` y
   `costBasis += notional`.
4. `avgEntryPrice = costBasis / quantity`.
5. P&L realizado del fill: 0.

### Venta

Sea `Q` la cantidad de la posición antes de vender y `q` la cantidad vendida.

1. `notional = redondearHaciaAbajo(q × bid)`.
2. Costo liberado: si `q = Q`, es todo `costBasis`. Si `q < Q`, es
   `redondear(costBasis × q / Q)`.
3. P&L realizado del fill: `notional − costo liberado`. Se acumula en `positions.realized_pnl`.
4. Asiento contable `trade_sell` por `+notional`. El saldo sube en `notional`.
5. Posición: `quantity −= q` y `costBasis −= costo liberado`. `avgEntryPrice` no cambia.
6. Si `quantity` queda en cero, la posición se cierra (`closedAt`) y se emite `position.closed`.

### Orden por monto (D-09)

1. `cantidad = redondearHaciaAbajo(amountUsd / precio)` a `quantityPrecision` decimales, con el
   precio de ejecución: `ask` en compras y `bid` en ventas (`quantityForAmount` en
   `apps/api/src/engine/market-order.ts`).
2. La orden sigue como una por cantidad: §5 desde la fila 5 y la compra o la venta de arriba, con
   el redondeo de D-01.
3. **Lo gastado nunca supera el monto redondeado al centavo hacia arriba** (T1, Gerente,
   2026-12-06): `cantidad × ask ≤ amountUsd` por el redondeo hacia abajo, y el `notional` de la
   compra es ese producto redondeado hacia arriba al centavo. Con un monto en centavos (lo que
   manda la web), lo gastado nunca supera el monto. Un `amountUsd` con más de 2 decimales se
   acepta; en ese caso lo gastado puede pasar el monto por menos de un centavo, nunca su
   redondeo hacia arriba.
4. La orden guarda el monto pedido en `orders.amount_usd` y la cantidad calculada en
   `orders.quantity`. Si esa cantidad no cabe en `DECIMAL(28,8)` (un monto enorme sobre un precio
   muy bajo), la orden se guarda rechazada con `invalid_quantity` y `quantity = 0`.

El P&L se calcula desde `costBasis` y no desde el precio promedio para que no se pierdan centavos:
la suma del P&L realizado y no realizado siempre es igual a `equity − saldo inicial`.

## 7. Saldo, P&L y equity

- **Saldo** (`balance`): efectivo disponible. Es la suma de `amount` de los asientos de la cuenta.
- **Valor de mercado de una posición**: `redondear(quantity × bid)`. Una posición larga se valora
  al `bid` porque es el precio al que se podría vender.
- **P&L no realizado**: `valor de mercado − costBasis`.
- **P&L realizado**: suma de `realizedPnl` de los fills de venta.
- **Equity**: `saldo + suma del valor de mercado de las posiciones abiertas`.
- **Retorno** (ranking): `(equity − saldo inicial) / saldo inicial`. En el ranking se trunca hacia
  −∞ a 4 decimales en porcentaje (6 de fracción), en contra del participante (D-25, D-01).

Si un símbolo no tiene tick reciente, su posición se valora con el último tick conocido. Si no
tiene ningún tick, se valora a su precio promedio de entrada (P&L no realizado cero).

## 8. Ejemplo completo

Cuenta nueva con 100.000,00 USD. Instrumento BTCUSD.

**Paso 1. Compra de 0,5 BTC** con tick `bid = 60.000,00` y `ask = 60.010,00`.

- `notional = 0,5 × 60.010,00 = 30.005,00`
- Saldo: `100.000,00 − 30.005,00 = 69.995,00`
- Posición: `quantity = 0,5`, `costBasis = 30.005,00`, `avgEntryPrice = 60.010,00`
- Valor de mercado: `0,5 × 60.000,00 = 30.000,00`
- P&L no realizado: `30.000,00 − 30.005,00 = −5,00`
- Equity: `69.995,00 + 30.000,00 = 99.995,00`

**Paso 2. Venta de 0,2 BTC** con tick `bid = 62.000,00` y `ask = 62.010,00`.

- `notional = 0,2 × 62.000,00 = 12.400,00`
- Costo liberado: `30.005,00 × 0,2 / 0,5 = 12.002,00`
- P&L realizado: `12.400,00 − 12.002,00 = 398,00`
- Saldo: `69.995,00 + 12.400,00 = 82.395,00`
- Posición: `quantity = 0,3`, `costBasis = 18.003,00`, `avgEntryPrice = 60.010,00`
- Valor de mercado: `0,3 × 62.000,00 = 18.600,00`
- P&L no realizado: `18.600,00 − 18.003,00 = 597,00`
- Equity: `82.395,00 + 18.600,00 = 100.995,00`
- Comprobación: `398,00 + 597,00 = 995,00 = 100.995,00 − 100.000,00`
- Retorno: `995,00 / 100.000,00 = 0,995 %`

Libro contable de la cuenta al final:

| Asiento | Tipo              | Monto       | Saldo después |
| ------- | ----------------- | ----------- | ------------- |
| 1       | `initial_deposit` | +100.000,00 | 100.000,00    |
| 2       | `trade_buy`       | −30.005,00  | 69.995,00     |
| 3       | `trade_sell`      | +12.400,00  | 82.395,00     |

## 9. Invariantes

Los tests del motor y las pruebas de QA deben comprobar siempre:

1. La suma de `ledger_entries.amount` de una cuenta es igual a `accounts.balance`.
2. El saldo nunca es negativo.
3. La cantidad de una posición nunca es negativa.
4. `equity − saldo inicial = P&L realizado + P&L no realizado`.
5. Una posición cerrada tiene `quantity = 0` y `costBasis = 0`.
6. El mismo `clientOrderId` en la misma cuenta nunca produce dos ejecuciones.
7. Un stop loss o un take profit produce como máximo una venta por posición (§13).

## 10. Coordinación de contratos

Solicitudes al Agente Arquitecto sobre `packages/shared`. El Agente Backend no cambia esos
archivos. Una solicitud nueva entra con el número siguiente, como "Abierta", con su dueño; se
cierra con la evidencia que la cumple. Los números no cambian.

| N.º | Solicitud                                                                               | Afecta a         | Estado                                                                                                                                                                                           |
| --- | --------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Agregar `stale_price` a `orderRejectReasonSchema`                                       | Frontend, QA     | Cerrada: contrato v2 (PR #11). La API lo devuelve tal cual en `rejectReason` (PR #23); test "rechazos: no mueven dinero…" de `trading.integration.test.ts`                                       |
| 2   | Volver obligatorio `clientOrderId` en `placeOrderRequestSchema`                         | Frontend, QA     | Cerrada: contrato v2 (PR #11). Sin `clientOrderId`, `POST /orders` responde 400: propiedad A1 de QA en `tests/security/api-conformance.test.ts`                                                  |
| 3   | Definir con Datos de Mercado la llave y el formato del último tick en Redis             | Datos de Mercado | Cerrada: `last:{symbol}` con un `tickSchema` en JSON. Lo escribe market-data (`redis-tick-publisher.ts`, commit `96efb69`, con su test) y lo lee la API (`tick-source.ts`)                       |
| 4   | Publicar el umbral de precio obsoleto por símbolo en un lugar que el motor pueda leer   | Datos de Mercado | Cerrada: `staleAfterMs` en el contrato v2 (PR #11); el motor lo importa (PR #23), test "umbral obsoleto por símbolo desde @coin/shared (D-11)"                                                   |
| 5   | Confirmar que una posición larga se valora al `bid`                                     | Frontend         | Cerrada: D-10. El comentario de `tickSchema` ya lo dice (PR #26)                                                                                                                                 |
| 6   | Confirmar `quantityPrecision` del catálogo                                              | Datos de Mercado | Cerrada: el motor usa los valores de `INSTRUMENTS` sin cambio; test "invalid_quantity por decimales de más, bajo el mínimo, cero o negativa" de `market-order.test.ts`                           |
| 7   | Mover al contrato el login, la respuesta de `GET /account` y el formato de error        | Frontend, QA     | Cerrada: contrato v2 (PR #11). Adoptada completa: cookie de sesión (PR #40), `GET /account` con `accountResponseSchema` (PR #48) y test "errores del contrato (apiErrorSchema)" de `app.test.ts` |
| 8   | Agregar Postgres al CI para que corran los tests de integración de la API               | QA               | Cerrada: Postgres y Redis en `ci.yml` (PR #14); ningún test puede quedar `skipped`                                                                                                               |
| 9   | Publicar en `shared` la tolerancia de tick futuro (D-11)                                | Datos de Mercado | Cerrada: `MAX_TICK_FUTURE_MS` en `price-freshness.ts` (PR #11); el motor lo usa sin copia propia (PR #23)                                                                                        |
| 10  | Agregar `below_minimum` a los motivos de rechazo y publicar `MIN_ORDER_USD` = 10 (D-01) | Frontend, QA     | Cerrada: contrato v2 (PR #11); el motor y la API ya los usan                                                                                                                                     |

Al 2026-12-13 no queda ninguna abierta (tarea 11).

## 11. API REST V0

Todas las respuestas de error cumplen `apiErrorSchema` de `@coin/shared`:
`{ "error": { "code", "message" } }`. El código es uno de `API_ERROR_CODES` y el estado HTTP sale
de `API_ERROR_HTTP_STATUS` (`apps/api/src/errors/app-error.ts`): `validation_error` (400),
`unauthorized` (401), `not_found` (404), `invalid_quantity` e `invalid_protection` (422),
`rate_limited` (429) e `internal` (500).

- Una ruta que no existe responde 404 `not_found`.
- Un cuerpo que Fastify rechaza antes de la ruta (JSON inválido, demasiado grande u otro
  `Content-Type`) responde 400 `validation_error`, aunque Fastify habría dicho 413 o 415.
- Los errores de la API conservan su código y su estado: un 429 sigue siendo `rate_limited` con
  `Retry-After` y un 401 sigue siendo `unauthorized`.
- Un error no controlado responde 500 `internal` con un mensaje fijo. El detalle va solo al log.
- **Sin caché** (DEF-007, Gerente, 2026-12-13): toda respuesta de la API lleva
  `Cache-Control: private, no-store`, también los errores, `/health` y las rutas que no existen.
  Así una ruta nueva queda cubierta sola. Una ruta que necesite caché se excluye a propósito, con
  decisión del Gerente. Lo pone un hook `onSend` en `app.ts` (`API_CACHE_CONTROL`).

Tabla única de rutas (contrato v2). Toda ruta puede responder además 500 `internal`. Los límites
D-13, con sus llaves y variables, están en "Límites de peticiones" (abajo).

| Ruta                            | Sesión | Respuesta correcta                                                                                                                      | Errores                                                                  | Límite (D-13)                                         |
| ------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------- |
| `GET /health`                   | No     | 200 `healthResponseSchema` con `status: 'ok'`; 503 con `status: 'degraded'` si Postgres o Redis no responden                            | —                                                                        | —                                                     |
| `POST /auth/login`              | No     | 200 `loginResponseSchema` y la cookie `coin_session` (y `coin_device` si no la trae); recibe `loginRequestSchema`                       | 400, 401, 429                                                            | Fallos: 10 por dispositivo y 2.000 por IP cada 15 min |
| `POST /auth/logout`             | No     | 204 siempre; borra la cookie y revoca el token si la sesión era válida                                                                  | —                                                                        | —                                                     |
| `POST /orders`                  | Sí     | 201 `orderSchema`, ejecutada o rechazada (`quantity` o `amountUsd`); 200 con la original si el `clientOrderId` ya se usó                | 400, 401, 422 `invalid_quantity`, 429                                    | 30 por minuto y 1.000 por día UTC, por cuenta         |
| `POST /positions/:id/close`     | Sí     | 201 `orderSchema`: vende la posición completa; 200 con la original si el `clientOrderId` ya se usó; recibe `closePositionRequestSchema` | 400, 401, 404, 429                                                       | Los mismos de `POST /orders`, que cuentan juntos      |
| `PUT /positions/:id/protection` | Sí     | 200 `positionSchema`: fija el stop loss y el take profit (§13); recibe `positionProtectionRequestSchema`                                | 400, 401, 404, 422 `invalid_protection`, `no_price` o `stale_price`, 429 | 60 por minuto, por cuenta                             |
| `GET /account`                  | Sí     | 200 `accountResponseSchema`: `{ account: accountView, positions }` (abiertas)                                                           | 401                                                                      | —                                                     |
| `GET /orders`                   | Sí     | 200 `ordersResponseSchema`, de la más nueva a la más antigua; recibe `ordersQuerySchema`                                                | 400, 401                                                                 | —                                                     |
| `GET /positions`                | Sí     | 200 `positionsResponseSchema`: las abiertas, como en `GET /account`                                                                     | 401                                                                      | —                                                     |
| `GET /leaderboard`              | Sí     | 200 `leaderboardResponseSchema`; recibe `leaderboardQuerySchema` (`live`, `two_day`, `thirty_day`)                                      | 400, 401, 404                                                            | —                                                     |
| WS `/ws/account`                | Sí     | `accountServerMessageSchema`: snapshot y eventos de la cuenta                                                                           | 403 por `Origin`; cierre 4401                                            | —                                                     |

- **`GET /account`** (tarea 6): `account` trae además `realizedPnl` (suma de `realized_pnl` de
  todas las posiciones de la cuenta, abiertas y cerradas) y `unrealizedPnl` (suma de las abiertas,
  valoradas al `bid`, §7). Saldo, posiciones y P&L realizado se leen en una sola consulta (DEF-005,
  Gerente, 2026-12-17; antes, una transacción `RepeatableRead`): salen de la misma foto de la base,
  así que se cumple el invariante 4 de §9 al centavo aunque una orden se ejecute en medio.
- **`GET /orders`** (contrato 2.1, A9): órdenes de la cuenta de la sesión por `createdAt DESC, id
DESC`, en páginas de `limit` (50 si no se envía, 100 como máximo; fuera de 1–100 → 400
  `validation_error`, L2). `nextCursor` es opaco, `base64url("<createdAt en ms>:<id>")`; la página
  siguiente trae las órdenes anteriores a ese punto, así que una orden nueva no corre las páginas.
  En la última página, `nextCursor: null`. Un cursor que no se reconoce → 400 `validation_error`.
  La consulta siempre filtra por la cuenta de la sesión: un cursor de otra cuenta no muestra nada
  ajeno.
- **`GET /positions`** (contrato 2.1, A10): la misma lectura de `GET /account` (L1, Gerente,
  2026-12-05), así que las dos pantallas coinciden al centavo.
- **`POST /positions/:id/close`** (tarea 8): vende toda la cantidad de la posición con una orden
  market al `bid`, aunque valga menos de 10 USD (D-31: la venta de toda la posición está exenta
  del mínimo, §5). Responde 201 con la orden nueva, ejecutada o rechazada (sin precio, precio
  obsoleto o mercado cerrado: la posición sigue abierta).
  - Un `clientOrderId` que la cuenta ya usó devuelve la orden original con 200, sea cual sea y
    aunque la posición ya no exista (C1, Gerente, 2026-12-10).
  - Una posición de otra cuenta, ya cerrada o que no existe responde el mismo 404 `not_found`, con
    el mismo cuerpo: no se revela cuál de los tres casos es (D-27). Un `:id` que no es UUID → 400.
  - Cuenta en el límite D-13 de órdenes, igual que `POST /orders`. En `audit_logs` la orden lleva
    `source: 'close_position'` y el `positionId`. Emite los mismos eventos del WS que una venta:
    `order.filled`, `position.closed` y `account.update`.
- **`GET /leaderboard?cutoff=live|two_day|thirty_day`** (tarea 9, D-25). Exige sesión (401); un
  corte que no existe → 400. Trae el top `LEADERBOARD_TOP_N` (50) y `me`, la fila propia, siempre.
  `me` es `null` solo si la cuenta no tiene puesto en ese corte (se creó después).
  - **Equity** como en §7: saldo más cada posición al `bid` del último tick. Un símbolo sin ningún
    tick se valora a su costo.
  - **Orden**: mayor retorno (ya truncado); si empatan, menos fills; luego el último fill más
    temprano (sin fills, la creación de la cuenta); luego la cuenta creada primero y, por último,
    el `id` (R3, Gerente, 2026-12-12). Puestos seguidos desde 1.
  - **`live`**: se calcula por competencia con saldo, posiciones y fills de una sola transacción
    de solo lectura, y se guarda 5 s. Nunca se calcula en cada petición: las peticiones que llegan
    durante un cálculo esperan ese mismo. `asOf` es la hora del cálculo.
  - **Cortes**: `two_day` es `competitions.two_day_cutoff_at`; `thirty_day` es `ends_at` (R1).
    Las fechas viven en la competencia (D-37: siguen pendientes). Sin fecha, o antes de la foto,
    responde 404 `not_found`. `asOf` es la hora del corte.
  - **Foto de un corte** (R2, Gerente, 2026-12-12). Un temporizador dispara en el instante del
    corte y lee ahí el último tick de cada símbolo. Saldo, posiciones y fills se reconstruyen tal
    como estaban a la hora del corte, desde el libro contable y los fills: lo ejecutado después
    queda fuera por su hora.
    - **Espera de la base:** se lee 25 s después del corte (`maxWait` + `timeout` de una orden,
      DEF-006, más 5 s). Así entra una orden que el motor ejecutó justo antes del corte y que tardó
      en guardarse. Mientras tanto, el corte responde 404.
    - **Desfase medido** entre el corte y la lectura de los ticks: de 0 a 12 ms en 6 corridas
      locales sin carga; el test exige menos de 1 s. Cada foto guarda su desfase (`driftMs`).
      El tick leído es el último conocido; su propia hora (`ts`) puede ser anterior si el precio
      no se movió.
    - **Fecha corregida:** si la fecha de un corte cambia con el temporizador ya armado
      (`competition:create --update`, solo antes del inicio), la revisión siguiente lo vuelve a
      programar a la fecha nueva.
    - **Respaldo:** una revisión cada 30 s, y al arrancar, toma la foto de un corte pasado que no
      la tenga, con los ticks de ese momento. Si la API estaba caída a la hora del corte, el
      desfase es el tiempo que estuvo caída, y queda en la auditoría con `source: 'backup'`.
    - **Foto vencida** (P1, Gerente, 2026-12-12): el respaldo solo toma la foto hasta 15 min
      después del corte. Más tarde no la toma, porque los precios ya no son los del corte y la foto
      no se podría borrar. En su lugar deja una vez por arranque este `error` en el log, con
      `alert: 'leaderboard_snapshot_expired'`, `competitionId`, `cutoff`, `cutoffAt` y
      `lateMinutes`:
      `ranking: foto de corte vencida, no se toma sin orden del Gerente`. El corte sigue
      respondiendo 404.
    - **Si pasa:** decide el Gerente. La foto se toma solo con su orden explícita y por escrito,
      que dice con qué precios (por ejemplo, los del momento de la orden). La ejecuta el Backend
      con `ranking:snapshot` (tarea 10, S1; uso en `apps/api/src/scripts/README.md`). El
      Arquitecto tiene el texto del error en las alertas y en el runbook.
    - **Foto manual:** saldo y posiciones son los de la hora del corte, igual que las otras fotos;
      los precios son los del momento en que se corre el comando. Se niega si la foto ya existe o
      si el corte todavía no llega. La auditoría guarda `source: 'manual'` y el texto de la orden
      (`order`), además de lo de siempre.
    - **Auditoría (D-19):** `audit_log` registra `leaderboard.snapshot`, con los ticks usados
      (`bid`, `ask`, `ts`), `ticksReadAt`, `driftMs` y el número de cuentas, para que QA rehaga la
      foto desde el libro contable.
    - **Inmutable:** una foto por corte y por cuenta (llave única y candado de Postgres) y
      `leaderboard_snapshots` es de solo inserción (trigger: ni `UPDATE`, ni `DELETE`, ni
      `TRUNCATE`).
    - **Despliegues:** no se despliega entre 1 minuto antes de un corte y 1 minuto después. Un
      reinicio en esa ventana pasa la foto al respaldo, con más desfase. Nota para el runbook del
      Arquitecto.
- **WS de cuenta** (`/ws/account`, tarea 5, D-04):
  - **`Origin`**: tiene que estar en `API_ALLOWED_ORIGINS` (obligatoria en producción; en
    desarrollo, `http://localhost:5173`). Fuera de la lista, o sin cabecera `Origin` (B3), responde
    403 antes de abrir el WS.
  - **Sesión**: la misma cookie `coin_session`, con la misma validación que REST. Si falta, no es
    válida, venció o se revocó, el WS abre y cierra con 4401 (`WS_CLOSE_UNAUTHORIZED`), sin
    mensaje `error` antes. Con el WS abierto también cierra con 4401 cuando la sesión vence y
    cuando se hace logout con ese token (los demás sockets de la cuenta siguen abiertos).
  - **Snapshot**: lo primero que llega es `account.snapshot`, con la vista de `GET /account` y las
    últimas `ORDERS_DEFAULT_LIMIT` (50) órdenes, de la más nueva a la más antigua (D-27). Se arma en
    la cola de la cuenta, así que ningún evento se pierde ni se repite entre el snapshot y la
    suscripción.
  - **Eventos**: tras cada orden ejecutada llegan, en orden, `order.filled`, `position.update` o
    `position.closed` y `account.update`. Una orden rechazada solo manda `order.rejected`, porque
    no cambia ni saldo ni posiciones (B2). Una orden repetida por `clientOrderId` no manda nada.
    Un cierre automático manda lo mismo que uno manual; cambiar una línea, solo `position.update` (§13).
    Los eventos se publican después del commit y dentro de la cola de la cuenta; si publicar falla,
    la orden no falla y queda un `error` en el log.
  - **Mensajes del cliente**: `ping` → `pong`; cualquier otro → `error invalid_message`, sin cerrar.
  - **Quien pierde la red**: el servidor manda cada 30 s un `ping` del protocolo WebSocket, distinto del
    mensaje `ping` de arriba; el navegador lo contesta solo. Si al siguiente no hubo respuesta, corta la
    conexión y suelta lo que tenía por enviar: entre 30 y 60 s después de la última señal. Al volver la
    red, la web se conecta otra vez y recibe un snapshot nuevo.
  - Los eventos viven en memoria (un solo proceso de API, A2).

- **Ingreso**: un código de inscripción por asistente, sin contraseña (aprobado por
  el Gerente el 2026-11-16). El código se recorta antes de medir su largo (de 4 a 64, DEF-004) y
  no distingue mayúsculas, espacios ni guiones. La base
  guarda solo su SHA-256.
- **Sesión** (D-04): cookie `coin_session` con el token firmado (`HttpOnly`, `SameSite=Strict`,
  `Path=/` y `Max-Age` de la sesión). El token nunca va en el cuerpo. La cabecera `Authorization`
  no se mira: con una cookie válida decide la cookie, y un Bearer solo da 401. El token dura 7 días
  por defecto (`AUTH_TOKEN_TTL_HOURS`) y se firma con `AUTH_TOKEN_SECRET`.
- **`Secure`**: una sola condición para `coin_session` y `coin_device`, `NODE_ENV=production`
  (staging y producción, siempre con HTTPS). En desarrollo local por http van sin `Secure`.
- **Logout** (G2): `POST /auth/logout` borra la cookie y guarda la huella SHA-256 del token en una
  lista negra de Redis hasta su vencimiento; desde ahí esa cookie da 401, y los WS de cuenta
  abiertos con ese token se cierran con 4401. Si Redis cae, la sesión
  se acepta (falla abierto, como los límites) y queda un aviso en el log. Una sesión robada sin
  logout sigue valiendo hasta que vence (R12 de QA, parcial).
- **`POST /orders`** responde 201 con la orden, ejecutada o rechazada. Una orden rechazada no es
  un error HTTP: llega con `status = rejected` y su `rejectReason`. Si el `clientOrderId` ya se
  usó, responde 200 con la orden original.
- **Cantidad que no cabe en `orders.quantity`** (DEF-003): con más de 8 decimales o con 20 dígitos
  enteros o más, `DECIMAL(28,8)` no la puede guardar ni como orden rechazada. `POST /orders`
  responde 422 `invalid_quantity` sin crear la orden: es un rechazo de negocio sin orden guardada,
  como prevé el contrato v2. El intento queda en el log (`warn`) y en `audit_logs` con
  `action = 'order.refused'`, `entity_type = 'order_request'`, el `clientOrderId` y la cantidad tal
  como llegó: es evidencia de la conducta 5 del reglamento (decisión del Gerente, 2026-11-21). Una
  cantidad inválida que sí cabe (por ejemplo 6 decimales en BTCUSD) sigue el camino normal:
  orden rechazada guardada y 201.
- **Monto que no cabe en `orders.amount_usd`** (A4): la misma escala, `DECIMAL(28,8)`. Un
  `amountUsd` con más de 8 decimales o de 1e20 o más responde 422 `invalid_quantity` sin orden,
  con `order.refused` en `audit_logs` y el monto tal como llegó en `amountUsd`.
- Un campo que el cliente no debe enviar (por ejemplo `price`) se ignora.
- **Fila de órdenes** (DEF-006, Gerente, 2026-12-12): como máximo `DATABASE_POOL_MAX − 4`
  transacciones de orden (`POST /orders` y cierres) corren a la vez; las demás esperan su turno en
  memoria, en orden de llegada. Así las órdenes nunca toman más de `DATABASE_POOL_MAX − 4`
  conexiones a la vez. Las 4 restantes no están apartadas: login, cuenta, listas, WS y los eventos
  de cada orden ya guardada las comparten, y si el pool está lleno esperan en la cola de `pg`. El
  tick, el catálogo y la hora se leen al conseguir lugar: una orden que esperó se ejecuta con el
  precio de ese momento.
  - **Ninguna orden espera sin límite:** si en 10 s no consigue lugar, responde 500 `internal`, no
    se guarda nada y queda un `error` en el log. El cliente puede reintentar con el mismo
    `clientOrderId` sin riesgo de duplicar la orden. El log lleva `accountId` y `clientOrderId`.
  - Como respaldo, Prisma espera hasta 10 s una conexión para iniciar la transacción y la
    transacción dura como máximo 10 s. Si vence (P2028), la respuesta también es 500 y el log
    lleva `accountId` y `clientOrderId`.
  - Los 10 s son por etapa, no de punta a punta. En el peor caso una orden suma 10 s de fila, 10 s
    de espera de conexión y 10 s de transacción (unos 30 s), más lo que tarden las órdenes
    anteriores de la misma cuenta, que van en fila por cuenta. En las mediciones de carga nunca se
    pasó de 1,6 s.
  - El catálogo de instrumentos se lee de memoria y se recarga cada 30 s (P3): un cambio de
    `tradable` tarda como máximo eso en aplicarse.

### Límites de peticiones (D-13)

Los números los propone el Backend y los valida QA (D-13). Ventanas fijas en Redis
(`apps/api/src/modules/rate-limit/`); la ventana de un día va de medianoche a medianoche UTC.
Como las ventanas son fijas, en el borde entre dos ventanas se pueden juntar hasta dos límites
seguidos (por ejemplo, 30 órdenes a las 10:00:59 y otras 30 a las 10:01:00).

| Ruta                            | Llave                              | Qué cuenta                         | Límite | Ventana   | Variable                                          |
| ------------------------------- | ---------------------------------- | ---------------------------------- | ------ | --------- | ------------------------------------------------- |
| `POST /auth/login`              | Dispositivo (cookie `coin_device`) | Solo intentos fallidos (400 y 401) | 10     | 15 min    | `RATE_LIMIT_LOGIN_FAILURES_PER_DEVICE_PER_15_MIN` |
| `POST /auth/login`              | IP del cliente (IPv6: prefijo /64) | Solo intentos fallidos (400 y 401) | 2.000  | 15 min    | `RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN`            |
| `POST /orders`                  | `accountId` del token              | Toda petición autenticada          | 30     | 1 min     | `RATE_LIMIT_ORDERS_PER_MINUTE`                    |
| `POST /orders`                  | `accountId` del token              | Toda petición autenticada          | 1.000  | 1 día UTC | `RATE_LIMIT_ORDERS_PER_DAY`                       |
| `PUT /positions/:id/protection` | `accountId` del token              | Toda petición autenticada          | 60     | 1 min     | `RATE_LIMIT_PROTECTION_PER_MINUTE`                |

- **Respuesta**: 429 con `{ "error": { "code": "rate_limited", "message" } }` y la cabecera
  `Retry-After` en segundos hasta el fin de la ventana. El código está en el contrato v2.
- **Login**: todo intento cuenta desde que entra al handler, de forma atómica, y si sale bien se
  descuenta. Así quedan contados solo los fallidos y una ráfaga simultánea no se salta el límite.
  El costo es que, en una ráfaga, los intentos en curso ocupan cupo durante unos milisegundos. Un
  cuerpo que Fastify rechaza antes del handler (JSON inválido) responde 400 y no cuenta; es barato
  porque no llega a la base. Un login exitoso no reinicia los contadores: si lo hiciera, un
  participante podría alternar su código con intentos al azar. Una IPv6 se agrupa por su prefijo
  /64: quien controla una /64 podría estrenar dirección en cada intento.
- **Login en una IP compartida** (Gerente, 2026-11-24 y 2026-11-25): cientos de asistentes salen
  por la misma IP pública del Wi-Fi del evento, así que el límite principal es por dispositivo.
  - `coin_device`: `HttpOnly`, `SameSite=Lax`, `Path=/` y 90 días. Solo lleva un identificador
    aleatorio de 128 bits, sin datos de la persona. La API la pone en toda respuesta de login cuando
    el navegador no la trae, también si el login falla.
  - Por dispositivo: 10 fallos cada 15 minutos. Aplica siempre, también a un dispositivo conocido.
  - Techo por IP: 2.000 fallos cada 15 minutos. Con el techo agotado, un dispositivo conocido (que
    ya entró con un código válido en los últimos 30 días) sigue pudiendo entrar; uno nuevo recibe
    429, aunque traiga un código válido. Ese 429 no cuenta contra el dispositivo.
  - Una cuenta marca como conocidos hasta 5 dispositivos distintos cada 30 días (G-A). Varios
    ingresos desde el mismo dispositivo ocupan un lugar. El sexto entra igual, pero no queda como
    conocido; no se expulsa al más antiguo.
  - Cuando una IP pasa del 50 % de su techo, queda un `warn` en el log, uno por IP y por ventana
    (G-B). El Arquitecto alerta sobre él.
  - Seguridad: hay 31¹⁰ ≈ 8,2 × 10¹⁴ códigos y 800 válidos (`enrollment-code.ts`). A 8.000 fallos
    por hora desde una IP, la probabilidad de acertar alguno en 30 días es de unos 6 × 10⁻⁶.
  - Los números son iniciales; los valida QA (D-13).
- **Órdenes**: cuentan las ejecutadas, las rechazadas por el motor, las repetidas por
  `clientOrderId` y las mal formadas. Una petición sin sesión (401) no cuenta. Lo que se niega por
  límite no toca la base ni la cola de la cuenta. Una petición negada por el límite de un minuto
  no gasta el cupo del día. El tope diario limita el peor caso de la base a 800 × 1.000 × 30 =
  24 millones de órdenes.
- **Redis caído**: la petición pasa (fail-open) y queda un warning en el log, como máximo uno cada
  10 s. Sin Redis tampoco hay
  precios, así que una orden igual se rechaza con `no_price`.
- **Proxy**: detrás de Caddy, `API_TRUST_PROXY` debe tener la IP o la subred del proxy. Sin eso,
  todas las peticiones llegan con la IP de Caddy y el límite de login se vuelve global. Solo se
  lee `X-Forwarded-For` de las direcciones de esa lista: un cliente directo no puede falsear su IP.

## 12. Fuera de V0

Órdenes limit y stop (el stop loss y el take profit de §13 son líneas de una posición, no órdenes),
cortos, margen, stop-out, comisiones y horarios de mercado por activo. Cada uno requiere una versión
nueva del contrato y de este documento.

## 13. Stop loss y take profit (D-42)

Plan aprobado por el Gerente el 2026-12-29 (SL1 a SL4). Código: `apps/api/src/engine/protection.ts`
(reglas) y, en `apps/api/src/modules/orders/`, `set-protection.ts` (ruta) y `protection-watcher.ts`
(disparo).

### Poner las líneas

- **Qué son:** como máximo un stop loss y un take profit por posición (`positions.stop_loss` y
  `take_profit`). Cubren toda la posición: comprar más o vender una parte no los cambia. Una
  posición nueva nace sin líneas.
- **Cruce:** el stop loss se cruza con `bid ≤ línea` y el take profit con `bid ≥ línea`. El `ask` no
  cuenta, porque una posición larga se vende al `bid` (D-02, D-10).
- **Ruta:** `PUT /positions/:id/protection` recibe siempre las dos líneas; `null` quita una. Las
  revisiones van en este orden y la primera que falla decide la respuesta:

| Orden | Condición                                                                                    | Respuesta                      |
| ----- | -------------------------------------------------------------------------------------------- | ------------------------------ |
| 1     | La posición es de otra cuenta, está cerrada o no existe (D-27)                               | 404 `not_found`                |
| 2     | Una línea tiene más decimales que `pricePrecision` o no cabe en `NUMERIC(20,8)` (1e12 o más) | 422 `invalid_protection`       |
| 3     | El stop loss no queda por debajo del take profit                                             | 422 `invalid_protection`       |
| 4     | Una línea nueva o movida, sin precio vigente (las filas 3 y 4 de §5)                         | 422 `no_price` o `stale_price` |
| 5     | Una línea nueva o movida que el `bid` ya cruzó                                               | 422 `invalid_protection`       |

- **Solo se compara con el precio la línea que cambia.** Así quitar una línea siempre se puede,
  también sin precio y aunque la otra ya esté cruzada.
- No depende de la ventana de la competencia ni de `tradable`: poner una línea no mueve dinero.
- **Barreras:** la misma cola y el mismo bloqueo de la cuenta que una orden. Un cambio de línea y un
  cierre de la misma posición nunca se mezclan: si el cierre gana, el cambio responde 404.
- **Repetir las mismas líneas** responde 200 y no escribe nada.
- **Rastro:** cada cambio deja `position.protection_set` en `audit_log`, con las líneas de antes y de
  después y el tick con el que se revisó. No crea órdenes ni asientos, y no cuenta en el desempate
  del ranking. En el WS de cuenta envía `position.update`.
- **La base no revisa las líneas:** no hay `CHECK`, porque impediría la vuelta automática de un
  despliegue (ADR-0006). Todo cambio pasa por el motor; no se escriben a mano.

### Disparo

- **Precio:** se vende al `bid` del tick que cruzó, que puede ser peor (o mejor) que la línea si el
  precio saltó (SL1). Si se recupera mientras la venta espera su turno, se vende igual, al del cruce.
- **Cantidad:** toda la posición de ese momento, aunque valga menos de `MIN_ORDER_USD`, como en un
  cierre manual (D-31).
- **Qué no dispara:** un precio obsoleto, del futuro o dañado (filas 3 y 4 de §5), el mercado cerrado
  (filas 1 y 2) y un precio anterior al momento en que se puso o se movió la línea. En ningún caso
  queda una orden rechazada: la línea sigue puesta y cuenta el próximo precio.
- **Si el precio envejece en la cola**, tampoco vende: espera el siguiente.
- **Lo que no se ve:** un cruce entre dos ticks (SL2), y uno que pasó y se devolvió con la API caída. Al
  arrancar cuenta el último precio, si está vigente.
- **Una sola venta:** usa la cola, la fila de órdenes y el bloqueo de la cuenta de un cierre manual. Con la
  cuenta bloqueada se revisa otra vez que la posición siga abierta y que la línea sea la misma que
  cruzó el tick. Si la persona la cerró o movió la línea antes, no pasa nada.
- **Hora:** `created_at` es la de la venta, nunca la del cruce: las fotos del ranking reconstruyen el
  saldo con ella. La hora del tick queda en `fills.tick_ts`.
- **Rastro:** la orden, el fill, el asiento (`trade_sell`) y los eventos del WS de un cierre manual, sin
  `clientOrderId`. En `audit_log`, `order.filled` con `source: 'protection'`, la posición, la línea y el
  tick. Cuenta como una orden en el desempate (SL3) y no gasta el cupo de D-13.
- **Cómo vigila:** escucha cada precio en `ticks:{símbolo}` y repasa `last:{símbolo}` cada segundo, por si
  se perdió un aviso. Las líneas están en memoria y se vuelven a leer de la base cada 30 s. Usa como
  máximo la mitad de la fila de órdenes, para no dejar sin lugar a las personas.
- **Si vender falla** (por ejemplo, sin base), reintenta cada segundo con el mismo precio mientras esté
  vigente. El log lleva `alert: 'protection_failed'`, como máximo una vez cada 10 s.
- **Órdenes:** `orders.trigger` y `trigger_price` dicen qué línea disparó un cierre automático y a qué
  precio estaba. Son `null` en toda orden que envía el cliente.
- **Carga:** 450 disparos a la vez, en staging, antes del 2027-01-20 (SL4). Cómo se corre y cuándo pasa:
  [`docs/api/carga-sl-tp.md`](api/carga-sl-tp.md).
