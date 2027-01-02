# Defectos reportados por QA

- Responsable: Agente QA + Seguridad.
- Un defecto Crítico o Alto abierto bloquea el Go.
- QA no corrige: reporta con pasos para reproducir. Un defecto se cierra solo después de volver
  a probarlo.

| ID      | Severidad                       | Módulo      | Estado                                | Título                                                                                      |
| ------- | ------------------------------- | ----------- | ------------------------------------- | ------------------------------------------------------------------------------------------- |
| DEF-001 | Alta                            | Motor       | Cerrado (2026-11-18)                  | El redondeo a centavos por orden crea dinero                                                |
| DEF-002 | Media                           | Motor       | Cerrado (2026-11-18)                  | Un tick con fecha futura nunca se considera obsoleto                                        |
| DEF-003 | Media                           | API         | Cerrado (2026-11-21)                  | Una cantidad fuera de `DECIMAL(28,8)` responde 500                                          |
| DEF-004 | Baja                            | API         | Cerrado (2026-11-24)                  | El login no aplica el esquema del contrato v2                                               |
| DEF-005 | Alta (por confirmar en staging) | API         | Por confirmar en staging (2026-12-18) | Con 450 cuentas a la vez, el p95 de `POST /orders` en local es de 2 s                       |
| DEF-006 | Alta                            | API         | Cerrado (2026-12-12)                  | Bajo carga, una parte de las órdenes responde 500: Prisma no inicia la transacción a tiempo |
| DEF-007 | Baja                            | API         | Cerrado (2026-12-17)                  | `GET /leaderboard` y `GET /account` no mandan `Cache-Control: private, no-store`            |
| DEF-008 | Media                           | Market-data | Cerrado (2026-12-18)                  | Si Binance acepta la conexión y no contesta, market-data tarda unos 5 min en reintentar     |
| DEF-009 | Baja                            | Web         | Cerrado (2026-12-25)                  | Esc no cierra la confirmación si antes se toca su texto                                     |
| DEF-010 | Baja                            | Web         | Cerrado (2026-12-25)                  | En celular, el botón del símbolo en Posiciones mide menos de 44 px de ancho                 |
| DEF-011 | Baja                            | Web         | Cerrado (2026-12-25)                  | En el tema claro, el texto de ejemplo de los campos se lee poco                             |
| DEF-012 | Baja                            | Web         | Cerrado (2026-12-29)                  | En celular, con la letra muy grande, la confirmación de la compra se corta a la derecha     |
| DEF-013 | Baja                            | Web         | Cerrado (2026-12-30)                  | Con los paneles de indicadores bajos, la leyenda tapa el logo de TradingView                |
| DEF-014 | Media                           | Web         | Cerrado (2026-12-31)                  | En iPhone, un doble toque en "Confirmar" abre Ranking y tapa el aviso de la compra          |
| DEF-015 | Alta                            | Web         | Cerrado (2027-01-01)                  | Si la conexión se muere sin avisar, la app sigue diciendo "En vivo" con el precio quieto    |
| DEF-016 | Media                           | Web         | Cerrado (2027-01-01)                  | El punto de los miles se lee como decimal: "50.000" compra 50 USD                           |
| DEF-017 | Media                           | Web         | Cerrado (2027-01-02)                  | Antes de la hora y después del cierre, la app dice que el símbolo no está disponible        |
| DEF-018 | Media                           | Web         | Cerrado (2027-01-01)                  | Pegar el mensaje completo de la invitación da "Ese código no es válido"                     |
| DEF-019 | Media                           | Web         | Cerrado (2027-01-02)                  | "Atrás" desde Ranking saca de la app, y recargar vuelve siempre a BTCUSD en 1m              |
| DEF-020 | Media                           | Web         | Abierto (2026-12-31)                  | Posiciones no muestra cómo vender una parte: solo ofrece cerrar todo                        |
| DEF-021 | Baja                            | Web         | Abierto (2026-12-31)                  | Al cerrar una posición, el aviso no dice si se ganó o se perdió                             |

Probado el 2026-11-16 sobre la rama `feat/api-engine-v0` (commit `9dc48f8`). Vuelto a probar el
mismo día sobre `main` (commit `ed77101`), ya con el motor integrado: los dos seguían abiertos.
Vueltos a probar el 2026-11-18 sobre la rama `qa/cierre-def-001-def-002`, que reúne la corrección
de DEF-001 (`37fc65a`, ajustada al contrato v2 en `11bb4c5`), la de DEF-002 (`0fc8d0f`, ya en
`main`) y `main` al día: los dos se cierran. Detalle en la sección "Cierre" de cada uno.

DEF-003 y DEF-004 se probaron el 2026-11-21 sobre `main` en `4d12094`. DEF-003 se volvió a probar
el mismo día sobre `main` en `268bf1e`, ya con la corrección del PR #21, y se cierra. DEF-004 se
volvió a probar el 2026-11-24 sobre `main` en `7870ec2`, ya con la corrección del PR #34, y se
cierra.

DEF-009, DEF-010 y DEF-011 se volvieron a probar el 2026-12-25 sobre `main` en `6ccf5f0`, ya con la
corrección del PR #140, y se cierran. QA usó la web compilada, con la API y el mercado simulados en
local. Los tres casos de `tests/e2e/screen-rules.spec.ts` dan verde en `main` y rojo contra la web
anterior (`37e6a22`); el de DEF-010, solo en celular, que es donde aplica. El CI de `main` en
`6ccf5f0` está en verde, con el E2E. En `tests/`, el PR #140 solo borró las tres líneas
`test.fail(…)` (D-21).

DEF-015 a DEF-021 salieron de la prueba de "usuario nuevo" del 2026-12-31: la misión del simulacro
(`plan-simulacro.md`) hecha como alguien que nunca vio la app, a 360×740 y 1280×800, en oscuro y en claro,
con la web compilada y `FEED=live`. El código era el de `main` en `e477779`. Los siete se corrigen antes del
piloto del 23 de enero (Gerente, QA16, 2026-12-31).

DEF-015, DEF-016 y DEF-018 se volvieron a probar el 2027-01-01 sobre `main` en `bd51732`, ya con la
corrección de los PR #209, #210 y #212, y se cierran. QA usó la web compilada, con la API y el mercado
simulados en local, en Chromium y WebKit, a 1280×800 y en celular. En ese commit, el E2E del CI está en verde
en los dos navegadores.

DEF-017 y DEF-019 se volvieron a probar de la misma forma el 2027-01-01, con la corrección de los PR #211 y
#213 puesta sobre `main`, y se cierran el 2027-01-02. Lo que entró en `main` (`a292d56`) es lo que se probó: en
la web solo cambiaron después dos comentarios del código. En ese commit, el E2E del CI está en verde en los dos
navegadores.

## DEF-001: el redondeo a centavos por orden crea dinero

- **Severidad**: Alta. Permite subir el retorno sin riesgo de mercado, así que afecta el ranking.
- **Responsable de corregir**: Agente Backend. La regla la decide el Gerente.
- **Dónde**: `apps/api/src/engine/market-order.ts`, cálculo de `notional`
  (`docs/engine-rules.md`, sección 4).

**Pasos**

1. Cuenta nueva con 100.000,00 USD. TRXUSD con `bid = ask = 0,2849`.
2. Enviar 1.000 compras de 1 TRX. Cada una cuesta `1 × 0,2849 = 0,2849`, que se redondea a 0,28.
3. Vender los 1.000 TRX en una sola orden: `1.000 × 0,2849 = 284,90`.

**Resultado esperado**: el saldo final no supera 100.000,00. Comprar y vender al mismo precio no
puede dar ganancia.

**Resultado real**: saldo final de 100.004,90. Con un spread de un tick (`bid = 0,2848`,
`ask = 0,2849`) el saldo final es 100.004,80: el spread no compensa el redondeo.

**Evidencia**: `tests/properties/engine-defects.test.ts`, dos casos marcados con `it.fails`: el
caso concreto de arriba y una propiedad general (a precio fijo, ninguna secuencia de órdenes sube
el equity).

**Alcance**

- Cada orden puede ganar hasta medio centavo. No depende del símbolo: basta elegir una cantidad
  cuyo monto termine por debajo de la mitad del centavo.
- La ganancia crece con el número de órdenes: 200.000 órdenes dan hasta 1.000 USD, un 1 % de
  retorno. Es una estimación a partir del caso medido, no una medición.
- Hoy nada lo frena: `POST /orders` no tiene límite de peticiones ni monto mínimo por orden. La
  ventana de 30 días da tiempo de sobra a un script.

**Opciones para el Gerente** (no las implementa QA): monto mínimo por orden, redondear siempre
en contra del participante (compra hacia arriba, venta hacia abajo), una comisión mínima por
orden, o un límite de órdenes por cuenta. El límite solo reduce el daño; no lo elimina.

**Cierre** (2026-11-18)

- Regla del Gerente (D-01): la compra redondea el monto hacia arriba al centavo y la venta hacia
  abajo; una orden de menos de 10 USD se rechaza con `below_minimum`, salvo la venta que cierra
  toda la posición. Corrección del Backend en `37fc65a` (`docs/engine-rules.md` §4 y §5).
- El caso original ya no sirve para probar el redondeo: el mínimo rechaza cada compra de
  0,2849 USD. Se queda como prueba del mínimo: las 1.000 compras dan `below_minimum` y el saldo
  sigue en 100.000,00.
- Caso que sí distingue el redondeo: 100 compras de 37 TRX a 0,2849 (10,5413 c/u) y una venta de
  3.700. Con el motor corregido cada compra cuesta 10,55 y el saldo final es 99.999,13. Con el
  motor viejo (`main` en `6325ade`) el mismo caso da 100.000,13.
- Propiedad general (a precio fijo, ninguna secuencia sube el equity): 500 corridas en verde. La
  guardia G2 confirma que ejecuta órdenes: 1.113 compras y 543 ventas, y 529 `below_minimum`.
- Propiedades E2 (techo y piso), E4 (un ciclo cuesta el spread más menos de 2 centavos) y R1
  (orden de los rechazos con `below_minimum`) en verde. G1: 125 `below_minimum`.
- Desde `11bb4c5` el motor lee el mínimo de `MIN_ORDER_USD` (`@coin/shared`). Desde la Tarea 3 del
  Backend (PR #34, `dc3d1bf`) la API responde todos los motivos de rechazo tal cual, `below_minimum`
  y `stale_price` incluidos: ya no existe `toPublicRejectReason`.

## DEF-002: un tick con fecha futura nunca se considera obsoleto

- **Severidad**: Media. Necesita un tick mal fechado o relojes desalineados; un participante no
  puede provocarlo por sí solo.
- **Responsable de corregir**: Agente Backend, con Datos de Mercado.
- **Dónde**: `apps/api/src/engine/market-order.ts`, condición `now − tick.ts > staleAfterMs`.

**Pasos**

1. Cuenta nueva. Tick válido con `ts` una hora después de la hora del servidor.
2. Enviar una compra market válida.

**Resultado esperado**: orden rechazada. Un tick del futuro no es un precio confiable.

**Resultado real**: la orden se ejecuta. Como `now − tick.ts` es negativo, ese tick sigue
sirviendo para ejecutar órdenes durante la hora siguiente más el umbral, aunque el feed se caiga.

**Evidencia**: `tests/properties/engine-defects.test.ts`, caso `DEF-002`, marcado con `it.fails`.

**Cierre** (2026-11-18)

- Regla del Gerente (D-11): un tick con fecha más de 2 s posterior a la hora del servidor es
  obsoleto. Corrección del Backend en `0fc8d0f` (PR #10), que también pasó el `it.fails` a `it`
  por orden del Gerente.
- Tick fechado 1 h en el futuro: `stale_price` en 500 corridas.
- Bordes de D-11: +2.000 ms se ejecuta y +2.001 ms da `stale_price`, en 500 corridas.
- El arnés modela ahora los ticks del futuro: R1 y R2 los incluyen. G1: 155 órdenes ejecutadas
  con ticks de hasta 2 s en el futuro y 135 rechazadas con `stale_price` por venir de más de 2 s.

## DEF-003: una cantidad fuera de `DECIMAL(28,8)` responde 500

- **Severidad**: Media. Cualquier participante provoca un 500 a voluntad y el intento no queda en
  `orders` ni en `audit_logs` (la transacción se revierte): se pierde la evidencia de la conducta 5
  del reglamento. No mueve dinero.
- **Responsable de corregir**: Agente Backend (el contrato acepta cualquier número positivo y finito).
- **Dónde**: `apps/api/src/modules/orders/place-order.ts:128`, `tx.order.create()` de la orden
  rechazada. La columna `orders.quantity` es `DECIMAL(28,8)` con `CHECK quantity > 0`.

**Pasos**

1. Cuenta nueva con sesión válida y un tick de BTCUSD.
2. `POST /orders` con `{"symbol":"BTCUSD","side":"buy","type":"market","quantity":1e-30,
"clientOrderId":"<uuid>"}`. Repetir con `4e-9`, `1e20` y `1e21`.

**Resultado esperado**: 4xx, u orden rechazada con su motivo. Nunca 500.

**Resultado real**: 500 `internal` en los cuatro casos. `1e-30` y `4e-9` se redondean a 0 y violan
el CHECK; `1e20` y `1e21` desbordan la columna. Con `0.01` y `6e-9` responde 201.

**Evidencia**: `tests/security/def-003.integration.test.ts`, caso `DEF-003` con `it.fails`, contra
Postgres (corre en el CI).

**Cierre** (2026-11-21)

- Corrección del Backend en `8f91af8` (PR #21): antes de llamar al motor, la API revisa si la
  cantidad cabe en `orders.quantity` (máximo 8 decimales y menos de 10^20). Si no cabe, responde
  422 `invalid_quantity` sin crear la orden (rechazo de negocio sin orden guardada, contrato v2) y
  deja el intento en `audit_logs` con `action = 'order.refused'`. Así se conserva la evidencia de
  la conducta 5, que era parte de la severidad.
- El Backend solo cambió el `it.fails` por `it`. QA ajustó la prueba para que pida exactamente lo
  que dice el contrato: para `1e-30`, `4e-9`, `1e20` y `1e21` la respuesta es 422 con
  `error.code = invalid_quantity`, no se crea ninguna orden y queda una sola fila
  `order.refused` con el `clientOrderId` y la cantidad.
- Bordes que sí caben (`0.00000001` y `12345678901234567000`): responden 201 y la orden rechazada se
  guarda con su motivo, como antes.
- `pnpm test` en verde con Postgres, sin tests omitidos.

## DEF-004: el login no aplica el esquema del contrato v2

- **Severidad**: Baja. Solo cambia 400 por 401 en códigos con espacios alrededor.
- **Responsable de corregir**: Agente Backend, con el login de D-04.
- **Dónde**: `apps/api/src/modules/routes.ts:16`, esquema propio `z.string().min(4).max(64)` sin
  trim, en lugar de `loginRequestSchema` de `@coin/shared`.

**Pasos**

1. `POST /auth/login` con `{"code":"  ab  "}`.
2. `POST /auth/login` con un código de 5 caracteres y 30 espacios a cada lado.

**Resultado esperado**: el paso 1 se rechaza con 400 `validation_error` (sin espacios tiene 2
caracteres); el paso 2 pasa la validación (sin espacios tiene 5).

**Resultado real**: el paso 1 pasa la validación y llega a la base; el paso 2 se rechaza con 400.

**Evidencia**: `tests/security/api-conformance.test.ts`, caso `DEF-004` con `it.fails`, sin Postgres.

**Cierre** (2026-11-24)

- Corrección del Backend en su Tarea 3 (PR #34, `dc3d1bf`): el login usa `loginRequestSchema` de
  `@coin/shared`, que recorta el código antes de medirlo, y un cuerpo inválido responde 400
  `validation_error` (antes `invalid_request`). En el mismo PR el Backend pasó el caso de
  `it.fails` a `it` y no cambió nada más en `tests/` (D-21).
- Vuelto a probar sobre `main` en `7870ec2`: el caso `DEF-004` está en verde en 300 corridas, con los
  dos pasos como ejemplos fijos. `"  ab  "` da 400 sin tocar la base; el código de 5 caracteres con
  30 espacios a cada lado llega a la base.
- QA reforzó el caso: además del 400, exige `error.code = validation_error`.

## DEF-005: con 450 cuentas a la vez, el p95 de `POST /orders` en local es de 2 s

- **Severidad**: Alta, por confirmar en staging. Es el criterio de `plan.md` §9, paso 4 (p95 menor a
  200 ms), y 450 participantes es el escenario del evento. En local la medición es pesimista (API
  sin compilar, Windows, Docker y k6 en la misma máquina).
- **Responsable de corregir**: Agente Backend, si staging lo confirma. QA no diagnostica la causa.
- **Dónde**: `POST /orders` (`apps/api/src/modules/orders/place-order.ts`), con `main` en `6a6e282`.

**Pasos**

1. Seguir `tests/load/README.md`, sección "Ráfagas de órdenes y de login en local", pasos 1 a 3.
2. `k6 run -e API_URL=http://localhost:3100 tests/load/orders-burst.js`.

**Resultado esperado**: p95 de `POST /orders` menor a 200 ms.

**Resultado real**: p95 de 1.998 ms con 114 peticiones por segundo (mediana 976 ms). Con 150
cuentas (54 por segundo), 293 ms; con 50 cuentas (20 por segundo), 241 ms. Las órdenes son
correctas: sin duplicados, libro igual al saldo y sin saldos negativos.

**Evidencia**: [`docs/qa/k6-rafagas-local.md`](k6-rafagas-local.md) (corridas del 2026-12-12) y el
umbral `order_ms` de `tests/load/orders-burst.js`.

**Repetición con la API compilada** (2026-12-12): no mejora. p95 de 3.710 ms con 85 peticiones por
segundo, y además aparece DEF-006. Compilar no explica el retraso.

**Siguiente paso** (Gerente, 2026-12-12): se confirma en staging (paso 5). Si staging cumple, se
cierra con esa evidencia.

**Con el arreglo** (PR #116, Backend; QA volvió a probar el 2026-12-18 sobre `main` en `3ec5b4b`): p95
de 14,4 y 16,9 ms en dos corridas de 450 cuentas, 0 respuestas inesperadas y la base cuadra
([`k6-rafagas-local.md`](k6-rafagas-local.md)). Las propiedades del motor siguen en verde (29/29).
En local cumple. Por decisión del Gerente (2026-12-18), queda **por confirmar en staging**: se
cierra con la ráfaga de staging (paso 5).

## DEF-006: bajo carga, una parte de las órdenes responde 500 (Prisma no inicia la transacción)

- **Severidad**: Alta. El participante ve un error del servidor y su orden no se guarda. En el
  evento pasaría justo en la apertura, cuando más gente opera.
- **Responsable de corregir**: Agente Backend.
- **Dónde**: `POST /orders`, `placeOrder` en `apps/api/src/modules/orders/place-order.ts`
  (`deps.db.$transaction`), con `main` en `f20a5e9`. `createDb` (`apps/api/src/db/prisma.ts`) arma
  `PrismaPg` sin opciones de pool ni de tiempos de transacción. QA no diagnostica la causa.

**Pasos**

1. Seguir `tests/load/README.md`, sección "Ráfagas de órdenes y de login en local", pasos 1 a 3, con
   la API compilada: `pnpm --filter @coin/api build` y `node dist/index.js` en el paso 3.
2. `k6 run -e API_URL=http://localhost:3100 tests/load/orders-burst.js`.

**Resultado esperado**: toda orden válida responde 201 (ejecutada o rechazada) o 200 (reintento).
Nunca 500.

**Resultado real**: 508 de 10.520 peticiones (4,8 %) responden 500 `internal`. El log de la API
tiene 508 errores `Transaction API error: Unable to start a transaction in the given time.`. Esas
órdenes no se guardan; el resto de la base cuadra. En la primera corrida con `tsx` no apareció
(0 de 10.556) [SIN VERIFICAR: por qué difieren las dos corridas].

**Evidencia**: [`docs/qa/k6-rafagas-local.md`](k6-rafagas-local.md), sección "Repetición con la
API compilada", y el umbral `orders_unexpected_status` de `tests/load/orders-burst.js`.

**Siguiente paso** (Gerente, 2026-12-12): el Backend lo corrige en `fix/api-pool-ordenes` y mide
antes y después en su propia ventana. Con su PR fusionado, QA repite `orders-burst.js` y cierra
DEF-006 si no hay ningún 500.

**Cierre** (2026-12-12)

- Corrección del Backend en el PR #83 (`fix/api-pool-ordenes`, en `main` en `794d6e9`):
  - pool configurable (`DATABASE_POOL_MAX`, 20 por defecto);
  - fila de órdenes (`OrderSlots`, como máximo `DATABASE_POOL_MAX − 4` transacciones a la vez);
  - catálogo de instrumentos en memoria;
  - una consulta menos dentro de la transacción.
- Vuelto a probar sobre `main` en `794d6e9`, en la ventana del Gerente (12:13 a 12:15), en las mismas
  condiciones del defecto: API compilada con sus valores por defecto, 450 cuentas y
  `orders-burst.js`. Resultado:
  - 0 respuestas inesperadas de 10.543 (antes 508 con 500);
  - 0 líneas de error en el log de la API (antes 508);
  - las 10 cuentas sobre el límite, con exactamente 30 aceptadas y 10 con 429 (antes 0/10);
  - `verify-orders.ts`: 9.100 órdenes = respuestas 201, libro igual al saldo y sin saldos
    negativos.
- El p95 siguió en 2.560 ms: es DEF-005 y se confirma en staging.

## Cómo se cierra un defecto

1. El responsable corrige y el caso `it.fails` se pone en rojo. En ese mismo PR cambia esa línea a
   `it` (D-21). En los E2E la línea es `test.fail(…)`, y se borra.
2. QA vuelve a probar y actualiza la tabla de este archivo.
3. El caso se queda en `tests/` como prueba de regresión.

## DEF-007: `GET /leaderboard` y `GET /account` no mandan `Cache-Control: private, no-store`

- **Severidad**: Baja (Gerente, P2, 2026-12-13). Con Caddy como está hoy no pasa nada: Caddy no
  guarda respuestas. El riesgo aparece si algo intermedio las guarda (un proxy, un CDN, un caché
  del navegador compartido).
- **Responsable de corregir**: Agente Backend (aviso del Gerente).
- **Dónde**: `apps/api/src/modules/routes.ts`, rutas `GET /leaderboard` y `GET /account`. Ninguna
  respuesta de la API fija `Cache-Control`.

**Pasos**

1. `GET /leaderboard?cutoff=live` con la cookie de una cuenta.
2. `GET /leaderboard?cutoff=two_day` con la misma cookie, con la foto ya tomada.
3. `GET /account` con la misma cookie.

**Resultado esperado**: las tres respuestas llevan `Cache-Control: private, no-store`, porque su
contenido depende de la cookie (`isMe`, `me`, saldo).

**Resultado real**: ninguna trae `Cache-Control`. Un caché intermedio podría servirle a otra persona
el "Tu puesto" o la cuenta de quien pidió primero.

**Evidencia**: `tests/security/leaderboard-exposure.integration.test.ts`, caso `DEF-007` con
`it.fails`. Con la cabecera agregada en una copia local de la API, el caso se pone en rojo, como
debe.

**Arreglo acordado**: `Cache-Control: private, no-store` en esas respuestas (Gerente, 2026-12-13).
Quien lo corrija cambia ese `it.fails` a `it` en su PR (D-21).

**Cierre** (2026-12-17)

- Corrección del Backend en el PR #109 (`2f6ecfc`, en `main` desde el 2026-12-13): un hook `onSend`
  en `apps/api/src/app.ts` pone `Cache-Control: private, no-store` en todas las respuestas de la
  API, también en los errores, `/health` y las rutas inexistentes. Es más de lo que pedía el defecto.
- En `tests/`, el PR solo pasó el caso `DEF-007` de `it.fails` a `it`; las comprobaciones son las
  mismas (D-21).
- Vuelto a probar con el CI, que corre con Postgres y falla si algún test queda saltado:
  - antes, en `c00b9e1`: verde con `it.fails`, o sea que la cabecera faltaba;
  - después, en `main` en `e0859c8`: verde con `it`, o sea que las tres rutas la mandan.
- En local solo se corrió `apps/api/src/app.test.ts`, sin base (12 de 12). El test de integración
  no, por la regla de ventanas del Gerente.

## DEF-008: si Binance acepta la conexión y no contesta, market-data tarda unos 5 min en reintentar

- **Severidad**: Media (Gerente, 2026-12-18). No se opera con precios viejos: los símbolos de ese
  mercado salen `stale: true` y el motor rechaza sus órdenes con `stale_price`. Pero el mercado queda
  cerrado unos 5 minutos más de lo necesario, también después de que la red o Binance vuelven.
- **Lo halló**: Agente Datos de Mercado, en la prueba de reconexión del 2026-12-17
  ([`docs/market-data/evidencia-reconexion.md`](../market-data/evidencia-reconexion.md), "Defecto
  encontrado"). Lo registra QA por pedido del Gerente.
- **Responsable de corregir**: Agente Datos de Mercado, en la rama `fix/market-data-connect-timeout`.
- **Dónde**: `apps/market-data/src/adapters/binance.ts`, con `main` en `388d876`. `connect()` abre
  `new WebSocket(url)` sin límite de tiempo, y `checkSilence()` salta las conexiones que todavía no
  abrieron (`if (!socket || !connection.open) continue;`). Un intento que nunca abre ni falla no lo
  corta nadie hasta que Node se rinde.

**Pasos**

1. Un servidor TCP local que acepta la conexión y nunca contesta (ni el saludo de WebSocket).
2. Apuntar market-data a ese servidor, o a un proxy que se comporte así, con `FEED=live`.
3. Medir cuánto tarda en registrar `binance: mercado caído, se reintenta` después del primer intento.

**Resultado esperado**: el intento se corta en pocos segundos y market-data reintenta con su espera
normal (de 1 a 30 s).

**Resultado real**: el intento queda colgado hasta que `new WebSocket` falla solo. Datos midió 306 s
con Node 24.22.1. Durante ese tiempo no hay reintento.

**Evidencia**

- La de Datos: un solo reintento en el corte B, y 306 s con un servidor que acepta y no contesta
  [SIN VERIFICAR POR QA en market-data].
- QA repitió la parte de Node, sin market-data, el 2026-12-18 con Node 24.22.1: un servidor local
  que acepta y nunca contesta, y `new WebSocket` hacia él. El primer evento fue `error` a los
  **304,7 s**; antes no hubo ni `open` ni `close`. Coincide con los 306 s de Datos.

**Cierre** (2026-12-18)

- Corrección de Datos en el PR #122, en `main` en `2cd8762`: `connectTimeoutMs`, 10 s por defecto. Si
  la conexión no abre a tiempo, se corta y entra a los reintentos de siempre con la causa
  `sin respuesta al conectar`.
- Vuelto a probar por QA sobre `2cd8762`, con Node 24.22.1:
  - el adaptador real, con sus valores por defecto, contra un servidor local que acepta y nunca
    contesta: primer corte a los **10,0 s** y segundo a los 20,7 s. Antes, 304,7 s sin reintento;
  - `binance.test.ts` y `binance-klines.test.ts`: 26 de 26 en verde. Si el corte no hace nada, los dos
    tests de DEF-008 del adaptador dan rojo;
  - CI de `main` en `2cd8762` en verde, con el E2E.
- La prueba con `FEED=live` y un proxy mudo es de Datos (`docs/market-data/plan-v0.1.md`)
  [SIN VERIFICAR POR QA].
- **Queda fuera de este cierre:** cortar el intento no libera su conexión TCP. Según Datos, mientras
  Binance acepte sin contestar, cada intento cortado deja una conexión abierta
  [SIN VERIFICAR POR QA]. Datos lo reporta al Gerente aparte.

## DEF-009: Esc no cierra la confirmación si antes se toca su texto

- **Severidad**: Baja (Gerente, 2026-12-23). No se envía nada sin querer y "Cancelar" funciona siempre.
- **Lo halló**: QA, al preparar el plan de V1.0.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/components/confirm-dialog.tsx:80`, con `main` en `37e6a22`. El `onKeyDown`
  que atiende Esc está en la ventana, así que solo oye las teclas si el foco sigue dentro. Al tocar
  un texto, el foco se va: a `#ticket-section` en el ticket y a `body` en Posiciones.

**Pasos** (a 360×740 y a 1280×800)

1. Tocar "Comprar" en el ticket, o el botón de cerrar de una posición.
2. Tocar el título o los datos de la confirmación.
3. Presionar Esc.

**Resultado esperado**: la confirmación se cierra sin enviar nada y el foco vuelve al botón que la
abrió, igual que sin tocar el texto. En escritorio, la ventana misma dice "Esc cancela".

**Resultado real**: sigue abierta. En celular, además, Shift+Tab sale de la hoja y llega a lo que
está detrás.

**Evidencia**: `tests/e2e/screen-rules.spec.ts`, caso `DEF-009` con `test.fail`, en el ticket. El
cierre de una posición usa la misma ventana y se comportó igual al probarlo a mano.

**Para cerrarlo**: quien lo corrija borra la línea `test.fail(…)` de ese caso en su PR (D-21).

**Cierre** (2026-12-25)

- Corrección de Frontend Terminal en el PR #140: al tocar un texto, el foco se queda en la ventana y
  Esc le llega.
- Pasos repetidos con un guion aparte, a 360×740 y a 1280×800, al comprar y al cerrar una posición,
  tocando el título y los datos: Esc cierra, el foco vuelve al botón que la abrió y no se envía nada.
- A 360×740, Tab y Shift+Tab ya no salen de la hoja.
- El PR arregla además un caso que el defecto no nombraba: si se cae la conexión con la ventana
  abierta, "Confirmar" se desactiva, el foco pasa a "Cancelar" y Esc cierra. Probado al cerrar una
  posición; antes, en celular, seguía abierta.

## DEF-010: en celular, el botón del símbolo en Posiciones mide menos de 44 px de ancho

- **Severidad**: Baja (Gerente, 2026-12-23). Es la forma de ir de una posición a su gráfica; se
  puede tocar, pero cuesta más.
- **Lo halló**: QA, al preparar el plan de V1.0.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/features/positions/positions-view.tsx:123`, con `main` en `37e6a22`. El
  botón tiene alto mínimo (`min-h-11`) pero no ancho mínimo: mide lo que mida el nombre.

**Pasos**

1. A 360×740, comprar un símbolo de nombre corto, como `LLY` o `AAPL`.
2. Abrir "Posiciones" y medir el botón con el nombre del símbolo.

**Resultado esperado**: 44×44 px o más, como los demás controles en celular (A5 de
[`docs/web/plan-v0.1.md`](../web/plan-v0.1.md)).

**Resultado real**: `LLY` mide 25×44 px y `AAPL`, 41×44 px, con la letra de Windows. El ancho depende
de la letra de cada equipo, pero `LLY` queda por debajo en todas las que se probaron.

**Evidencia**: `tests/e2e/screen-rules.spec.ts`, caso `DEF-010` con `test.fail` solo en celular.

**Para cerrarlo**: quien lo corrija borra la línea `test.fail(…)` de ese caso en su PR (D-21).

**Cierre** (2026-12-25)

- Corrección de Frontend Terminal en el PR #140: el botón tiene ancho mínimo de 44 px en celular.
- Medido a 360×740 con una posición en cada uno de los 31 símbolos: ninguno baja de 44×44 px. `LLY` y
  `AAPL` miden 44×44. Antes, 10 de los 31 quedaban por debajo.

## DEF-011: en el tema claro, el texto de ejemplo de los campos se lee poco

- **Severidad**: Baja (Gerente, 2026-12-23). El campo funciona igual; solo cuesta leer su ejemplo.
- **Lo halló**: QA, con la regla automática de contraste, el 2026-12-23.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: el buscador (`apps/web/src/features/symbols/symbol-list.tsx:111`) y el código de ingreso
  (`apps/web/src/features/auth/login-screen.tsx:83`), con `main` en `37e6a22`. Ninguno le da color al
  texto de ejemplo, y Tailwind le pone el del texto normal a la mitad.

**Pasos**

1. En el tema claro, abrir `/ingreso` con el campo vacío y mirar "Tu código".
2. Entrar y mirar "Buscar símbolo o nombre" en la lista de símbolos.

**Resultado esperado**: contraste de 4,5:1 o más. WCAG 2.2 (criterio 1.4.3, nivel AA) también cuenta
el texto de ejemplo.

**Resultado real**: 3,34:1 en el buscador y 3,41:1 en el código de ingreso. En el tema oscuro los dos
pasan.

**Evidencia**: `tests/e2e/screen-rules.spec.ts`, caso `DEF-011` con `test.fail`.

**Para cerrarlo**: quien lo corrija borra la línea `test.fail(…)` de ese caso en su PR (D-21).

**Cierre** (2026-12-25)

- Corrección de Frontend Terminal en el PR #140: el texto de ejemplo usa el gris de los textos
  secundarios (`--muted`).
- Medido en los dos tamaños, con el mismo resultado:

| Campo             | Claro, antes | Claro, ahora | Oscuro, ahora |
| ----------------- | ------------ | ------------ | ------------- |
| Buscador          | 3,34:1       | 5,83:1       | 7,45:1        |
| Código de ingreso | 3,41:1       | 6,36:1       | 6,78:1        |

## DEF-012: en celular, con la letra muy grande, la confirmación de la compra se corta a la derecha

- **Severidad**: Baja. "Cancelar" y "Confirmar" se ven y funcionan; se corta el final de los números.
- **Lo halló**: QA, el 2026-12-28, al revisar las ventanas nuevas.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/features/chart/chart-toolbar.tsx:36`, con `main` en `3553754`. El nombre del
  selector de velas es solo para lectores de pantalla (`sr-only`, en `position: absolute`). `<main>`
  (`apps/web/src/app.tsx:181`) no tiene `position`, así que no lo recorta: la página queda más ancha que
  la pantalla y la ventana toma ese ancho.

**Pasos**

1. En un celular de 360×740, poner la letra al 150 %.
2. Tocar "Comprar" en el ticket.

**Resultado esperado**: la ventana cabe en la pantalla, con todos sus números.

**Resultado real**: la página mide 415 px en una pantalla de 360, y la ventana también. Al monto, la
cantidad, el precio y el costo se les corta el final. Con la letra al 130 % no pasa; al 145 % la página ya
mide 401 px, y al 200 %, 552. También pasa con el zoom del navegador al 150 %.

**Evidencia**: `tests/e2e/screen-rules.spec.ts`, caso `DEF-012`, en celular.

**Cierre** (2026-12-29)

- Corrección de Frontend Terminal en `7d4bc0b`: `<main>` pasa a `position: relative` y recorta esos textos.
- Vuelto a probar con la web compilada y la API simulada en local: el caso da rojo en `main` en `3553754` y
  verde con la corrección, con todo el resto del E2E en verde.
- Con 12 combinaciones de pantalla (de 206 a 740 px de ancho) y de letra (de 100 a 200 %), la página mide lo
  mismo que la pantalla y las ventanas de comprar y de cerrar caben enteras.
- El anillo de foco de la barra de abajo va ahora por dentro de cada botón: se ve entero en los dos temas.

## DEF-013: con los paneles de indicadores bajos, la leyenda tapa el logo de TradingView

- **Severidad**: Baja. Hoy nadie lo ve: la web todavía no tiene el botón para poner indicadores. El aviso de
  licencia del pie de la página sigue a la vista.
- **Lo halló**: QA, el 2026-12-28, al revisar los paneles de la gráfica.
- **Responsable de corregir**: Agente Gráficas + Indicadores.
- **Dónde**: `apps/web/src/features/chart/chart-panes.tsx:80`, con `main` en `3553754`. La leyenda de cada
  panel va arriba a la izquierda, y la librería pone el logo abajo a la izquierda del último panel. Si ese
  panel es bajo, se encuentran.

**Pasos**

1. Con una página de 1366×633 (un portátil de 1366×768), guardar en `localStorage`, en `coin.chart`,
   `{"indicators":[{"id":"rsi"},{"id":"macd"},{"id":"volume"}]}` y recargar.
2. Mirar la esquina de abajo a la izquierda de la gráfica.

**Resultado esperado**: el logo se ve entero. Lleva la atribución que pide la licencia de la gráfica.

**Resultado real**: la leyenda tapa el 36 % del logo, y con cuatro paneles, el 71 %. A 1024×600 pasa desde
el primer panel (9 %, y 64 % con dos). A 1920×950 no pasa.

**Evidencia**: `tests/e2e/screen-rules.spec.ts`, caso `DEF-013` con `test.fail` solo en escritorio: en celular
no hay paneles.

**Para cerrarlo**: quien lo corrija borra la línea `test.fail(…)` de ese caso en su PR (D-21).

**Cierre** (2026-12-30)

- Corrección de Gráficas en el PR #180: la esquina del logo queda reservada. Si el último panel es bajo, su leyenda
  empieza a la derecha del logo.
- Ese PR entró antes que el caso `DEF-013`, así que QA borró la línea `test.fail(…)`.
- Vuelto a probar en `635175e`, con la web compilada y la API simulada en local. El caso da rojo contra la web
  anterior (`a0419ad`) y verde contra la de hoy, en Chromium y en WebKit.
- La parte del logo que tapa la leyenda, igual en los dos navegadores:

| Página   | Paneles | Antes | Ahora |
| -------- | ------- | ----- | ----- |
| 1366×633 | 3       | 36 %  | 0 %   |
| 1366×633 | 4       | 71 %  | 0 %   |
| 1024×600 | 1       | 9 %   | 0 %   |
| 1024×600 | 2       | 64 %  | 0 %   |

## DEF-014: en iPhone, un doble toque en "Confirmar" abre Ranking y tapa el aviso de la compra

- **Severidad**: Media (Gerente, 2026-12-31). Compra una sola vez, pero la persona no ve si compró.
- **Lo halló**: Agente Gráficas + Indicadores. QA lo reprodujo el 2026-12-31.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/lib/second-click.ts:13`, con `main` en `1f01b4c`. La web descarta el segundo toque
  si el `click` dice que es de un dedo. En Safari, el `click` de un dedo dice que es de un ratón
  ([error 282988 de WebKit](https://bugs.webkit.org/show_bug.cgi?id=282988)). El segundo toque llega entonces
  a la barra de abajo.

**Pasos**

1. En un iPhone, tocar "Comprar" en el ticket.
2. En la ventana, tocar "Confirmar" dos veces seguidas.

**Resultado esperado**: una compra, con el aviso "Compra ejecutada" a la vista.

**Resultado real**: una compra, y la app pasa a Ranking sin mostrar el aviso. Con "Cerrar posición" pasa igual.

**Evidencia**: `tests/e2e/ticket.spec.ts`, caso `DEF-014`. Da rojo solo en WebKit y en celular.

**Cierre** (2026-12-31)

- Corrección de Frontend Terminal en `8c08dde`, rama `fix/web-doble-toque`: mira cómo empezó el toque
  (`pointerdown`), que en Safari sí dice "dedo". Este registro entra a `main` después de ese PR.
- Vuelto a probar en WebKit, al comprar y al cerrar, con pausas de 0, 60, 120, 180 y 250 ms entre los dos
  toques. Con la corrección, 10 de 10 dejan ver el aviso. Sin ella, 0 de 10. Siempre sale una sola orden.
- Falta verlo en un iPhone de verdad: eso es del piloto.

## DEF-015: si la conexión se muere sin avisar, la app sigue diciendo "En vivo" con el precio quieto

- **Severidad**: Alta (Gerente, QA15, 2026-12-31). Se compra mirando un precio viejo, y la compra no aparece en
  Posiciones ni en el saldo: invita a comprar otra vez.
- **Lo halló**: QA, el 2026-12-31, al simular dos pasos de la misión: pasar de Wi-Fi a datos y volver de la
  pantalla bloqueada.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/lib/ws/market-socket.ts:90` y `account-socket.ts:87`, con `main` en `1f01b4c`. Con
  45 s sin mensajes, la web pide cerrar la conexión y espera el aviso del navegador (`onclose`) para
  reconectar. En una red muerta ese aviso tarda o no llega. Tampoco hay límite para una conexión nueva que
  no contesta, como en DEF-008.

**Pasos**

1. Entrar a la app a través de un proxy TCP local.
2. Dejar mudas las conexiones abiertas, sin cerrarlas. Las nuevas funcionan.
3. Comprar 1.000 USD, y medir cuánto tarda la app en decir "Reconectando…".
4. Aparte: cortar las conexiones y no contestar las nuevas durante 3 s.

**Resultado esperado**: en menos de un minuto la app nota el silencio y se reconecta sola.

**Resultado real**

| Caso                                                                   | Chromium       | WebKit (Safari)   |
| ---------------------------------------------------------------------- | -------------- | ----------------- |
| Conexión muda: cuánto sigue "En vivo" con el precio quieto             | de 108 a 118 s | más de 10 minutos |
| Lo mismo, al volver de 2 minutos con la pantalla bloqueada             | 117 s          | sin medir         |
| Conexión nueva sin respuesta: cuánto sigue "Reconectando…", ya con red | 238 s          | más de 289 s      |

- En WebKit no volvió sola en ninguno de los dos casos: el tiempo es el que duró la prueba.
- En ese rato "Comprar" sigue activo. La orden se ejecuta y sale "Compra ejecutada", pero el saldo, el
  patrimonio y Posiciones no cambian hasta que la app se reconecta.
- Con un corte limpio funciona bien: "Reconectando…" a los 0,3 s, y de vuelta a los 2,1 s.

**Lo que falta saber**: es una simulación. Un teléfono puede notarlo antes. Hay informes públicos de los dos
casos en iPhone: Safari sin aviso de cierre en iOS 15 y 16, corregido hacia la versión 17.3
([247943](https://bugs.webkit.org/show_bug.cgi?id=247943)), y conexiones nuevas que no abren al volver a la
app en iOS 26.3 ([308073](https://bugs.webkit.org/show_bug.cgi?id=308073), abierto) [SIN VERIFICAR POR QA].

**Evidencia**: `tests/e2e/connection.spec.ts`, dos casos `DEF-015`. Simulan la red y adelantan el reloj un
minuto.

**Para cerrarlo**: no esperar el aviso del navegador después del silencio, ponerle límite a una conexión que
no abre (market-data usa 10 s) y revisar la conexión al volver a la página. Quien lo corrija borra las dos
líneas `test.fail(…)` (D-21).

**Cierre** (2027-01-01)

- Corrección de Frontend Terminal en `31aa804`, rama `fix/web-conexion-muda`. Cada 5 s mira la conexión; con
  20 s sin mensajes la cambia por otra, sin esperar el aviso del navegador. También cambia la que no abre en
  10 s, y pregunta al volver a la página, al recuperar la red y después de cada orden.
- Vuelto a probar con el mismo proxy y el reloj de verdad. El tiempo más alto de los dos tamaños:

| Caso                                                       | Chromium | WebKit (Safari) |
| ---------------------------------------------------------- | -------- | --------------- |
| Conexión muda: de vuelta, con el precio en movimiento      | 23,7 s   | 24,0 s          |
| Lo mismo, al volver de 2 minutos con la pantalla bloqueada | 0,4 s    | 0,6 s           |
| Conexión nueva sin respuesta durante 3 s: de vuelta        | 11,3 s   | 11,3 s          |
| Comprar con la conexión muda: cuándo sale la posición      | 5,3 s    | 5,4 s           |

- Con la red sana no hay avisos falsos: más de 3 minutos con la misma conexión en WebKit, y 90 s en Chromium.
- La pantalla bloqueada es una simulación: la página oculta y con los relojes detenidos. Falta verlo en un iPhone
  de verdad: eso es del piloto.

## DEF-016: el punto de los miles se lee como decimal: "50.000" compra 50 USD

- **Severidad**: Media (propuesta de QA). La ventana de confirmación dice 50,00 USD, así que se puede notar a
  tiempo. Pero la app misma escribe los miles con punto: "1.000" en el botón y "100.000,00 USD" en el saldo.
- **Lo halló**: QA, el 2026-12-31.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/features/order-ticket/order-math.ts:29` (`sanitizeAmount`), con `main` en `1f01b4c`.
  El primer punto o coma se toma siempre como decimal. `order-math.test.ts:7` lo fija así.

**Pasos**

1. En el monto del ticket, escribir `50.000`.
2. Tocar "Comprar".

**Resultado esperado**: una compra de 50.000 USD.

**Resultado real**

| Se escribe | La app entiende                                                                   |
| ---------- | --------------------------------------------------------------------------------- |
| `50.000`   | 50,00 USD                                                                         |
| `2.500,50` | 2,50 USD                                                                          |
| `10.000`   | 10,00 USD: "El monto mínimo por orden es 10,00 USD.", y los dos botones se apagan |

`2500`, `2500,50`, `2500.50`, `$2500` y `2 500` se entienden bien.

**Evidencia**: `tests/e2e/ticket.spec.ts`, caso `DEF-016`.

**Para cerrarlo**: el monto tiene como mucho dos decimales, así que un punto o una coma con tres cifras detrás
solo puede separar miles. Quien lo corrija borra la línea `test.fail(…)` (D-21).

**Cierre** (2027-01-01)

- Corrección de Frontend Terminal en `96478ce`, rama `fix/web-miles`: un punto o una coma con tres cifras detrás
  separa miles. El campo conserva lo que se escribió.
- Vuelto a probar con los ocho montos de arriba y siete más, como `50,000`, `2,500.50` y `$ 50.000,00`, escritos
  tecla por tecla y pegados: la confirmación dice siempre el monto correcto. `50.000` compró 50.000 USD.

## DEF-017: antes de la hora y después del cierre, la app dice que el símbolo no está disponible

- **Severidad**: Media (propuesta de QA). Le pasa a todo el que entra antes de tiempo, con cualquier símbolo:
  parece que la app está dañada.
- **Lo halló**: QA, el 2026-12-31.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/i18n/es/terminal.ts:200`, con `main` en `1f01b4c`. El motor rechaza con
  `market_closed` por dos motivos (`docs/engine-rules.md` §5, filas 1 y 2), y el texto solo habla de uno. El
  contrato no trae la hora de inicio ni la de cierre: la web no puede avisar antes.

**Pasos**

1. Entrar a una competencia que empieza en 30 minutos, y comprar cualquier símbolo.
2. Repetir en una competencia que ya terminó.

**Resultado esperado**: la app dice que la competencia todavía no empieza, o que ya terminó.

**Resultado real**: todo se ve abierto y "Comprar" está activo. La orden se rechaza con "Este símbolo no está
disponible para operar ahora."

**Evidencia**: `tests/e2e/ticket.spec.ts`, caso `DEF-017`.

**Para cerrarlo**: basta un texto que sirva para los dos motivos. Avisar antes de comprar, con la hora, pide un
dato nuevo en el contrato: lo decide el Gerente. Quien lo corrija borra la línea `test.fail(…)` (D-21).

**Cierre** (2027-01-02)

- Corrección de Frontend Terminal en `0407339`, rama `fix/web-fuera-de-horario`. El aviso dice ahora "No se puede
  operar ahora: la competencia no ha empezado o ya terminó, o este símbolo está en pausa."
- Vuelto a probar con una compra antes de la hora: el aviso sale completo en la pantalla y el historial dice lo
  mismo. Sin la corrección, ese caso falla.
- Después del cierre no se probó aparte: el servidor responde con el mismo motivo (`docs/engine-rules.md` §5,
  fila 2), y la web muestra el mismo texto.

## DEF-018: pegar el mensaje completo de la invitación da "Ese código no es válido"

- **Severidad**: Media (Gerente, 2027-01-01). Es el primer paso de todos, y el aviso no dice qué hacer. A los 10
  intentos fallidos en 15 minutos, ese equipo tiene que esperar.
- **Lo halló**: QA, el 2026-12-31.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/features/auth/login-screen.tsx:31`, con `main` en `66b918f`. La web manda el texto
  tal como llega. Además, el campo tiene `maxLength={64}` (línea 87): de un mensaje largo solo queda el comienzo, y el
  código puede no alcanzar a entrar.

**Pasos**

1. Copiar entero el mensaje que trae el código.
2. Pegarlo en "Código de inscripción" y tocar "Entrar".

**Resultado esperado**: entra. En el mensaje hay un solo texto con la forma `XXXXX-XXXXX`.

**Resultado real**: "Ese código no es válido. Revísalo e intenta de nuevo."

**Evidencia**: `tests/e2e/flow.spec.ts`, caso `DEF-018`. Pega un mensaje con el código después de la letra 64.

**Para cerrarlo**: sacar el código del texto pegado antes de que el campo lo corte. Si no trae uno solo, decir
"Pega solo el código". Quien lo corrija borra la línea `test.fail(…)` (D-21).

**Mientras tanto**: en el piloto y el simulacro, el código va solo, en un mensaje aparte (QA17).

**Cierre** (2027-01-01)

- Corrección de Frontend Terminal en `f422431`, rama `feat/web-pegar-mensaje`: del texto pegado toma el único
  `XXXXX-XXXXX`. Si no hay uno solo, dice "Pega solo el código. Tiene esta forma: XXXXX-XXXXX.".
- Vuelto a probar con 13 textos: el código solo, mensajes largos, con saltos de línea, copiado de WhatsApp con la
  hora, en negrita, en minúsculas y con raya larga. Con todos entra al primer intento.
- Sin código, con dos distintos o con uno cortado, sale el aviso y no se gasta ningún intento de los 10.

## DEF-019: "Atrás" desde Ranking saca de la app, y recargar vuelve siempre a BTCUSD en 1m

- **Severidad**: Media (Gerente, 2027-01-01). No se pierde nada de la cuenta. Pero en el celular "Atrás" es la forma
  normal de volver, y al recargar el ticket queda en otro símbolo sin avisar.
- **Lo halló**: QA, el 2026-12-31.
- **Responsable de corregir**: Agente Frontend Terminal. La temporalidad está en `chart-store.ts`, de Gráficas.
- **Dónde**: con `main` en `66b918f`. `apps/web/src/stores/ui-store.ts:58` cambia de sección sin dejarla en el
  historial del navegador. El símbolo (`ui-store.ts:57`) y la temporalidad (`chart-store.ts:177`) no se guardan.

**Pasos**

1. En celular, entrar con el código, tocar "Ranking" y presionar "Atrás".
2. Aparte, en los dos tamaños: elegir AAPL y 5m, y recargar.

**Resultado esperado**: el paso 1 vuelve a la terminal. En el 2 siguen AAPL y 5m.

**Resultado real**: el paso 1 sale de la app, a lo que había antes en el navegador. El 2 vuelve a BTCUSD en 1m,
con el ticket en BTCUSD.

**Evidencia**: `tests/e2e/terminal.spec.ts`, dos casos `DEF-019`; el de "Atrás", solo en celular.

**Para cerrarlo**: quien corrija cada parte borra la línea `test.fail(…)` de su caso (D-21).

**Cierre** (2027-01-02)

- Corrección de Frontend Terminal en `cde323c`, rama `feat/web-atras-y-recargar`. En celular, "Atrás" vuelve a la
  terminal desde otra sección o desde la gráfica ampliada. El símbolo y la temporalidad quedan guardados en el
  navegador.
- Vuelto a probar "Atrás" en celular con 12 recorridos. Desde Ranking, Mercados y Cuenta vuelve a la terminal,
  también después de varias secciones, de toques muy rápidos o de "Adelante". Desde la terminal sale de la app, como
  antes. Después de salir de la cuenta, no la vuelve a mostrar.
- Vuelto a probar la recarga en los dos tamaños: siguen AAPL y 5m, o XAUUSD y 1d, también en el ticket. Si lo guardado
  está dañado, el símbolo ya no existe o el navegador no deja guardar, abre en BTCUSD y 1m.
- Sin la corrección fallan 11 casos en celular y 2 en escritorio.

## DEF-020: Posiciones no muestra cómo vender una parte: solo ofrece cerrar todo

- **Severidad**: Media (Gerente, 2027-01-01). Vender una parte es el paso 2 de la misión, y quien no lo encuentra
  cierra todo.
- **Lo halló**: QA, el 2026-12-31.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/features/positions/positions-view.tsx:132`, con `main` en `66b918f`: el único botón
  de la fila cierra todo.

**Pasos**

1. Comprar 1.000 USD de BTCUSD y abrir "Posiciones".
2. Buscar cómo vender solo la mitad.

**Resultado esperado**: desde la posición se llega a vender una parte.

**Resultado real**: el único botón vende todo. Para vender una parte hay que volver a "Operar", escribir un
monto en dólares y tocar "Vender", y nada lo dice.

**Evidencia**: a mano y, desde el 2027-01-01, `tests/e2e/ticket.spec.ts`, caso `DEF-020` con `test.fail`.

**Para cerrarlo** (G18, Gerente, 2027-01-01): en la franja de "Cerrar", 25 %, 50 %, 75 % y "Todo", que es el que
abre marcado. Son los botones `position-part-25`, `-50`, `-75` y `-100`. Una parte de menos de 10 USD la rechaza
el servidor (D-01), y "Todo" no: conviene avisarlo antes de confirmar. Quien lo corrija borra la línea
`test.fail(…)` (D-21).

## DEF-021: al cerrar una posición, el aviso no dice si se ganó o se perdió

- **Severidad**: Baja (Gerente, 2027-01-01). Los números son correctos. Falta el que la persona espera.
- **Lo halló**: QA, el 2026-12-31.
- **Responsable de corregir**: Agente Frontend Terminal.
- **Dónde**: `apps/web/src/features/positions/close-result.ts:33`, con `main` en `66b918f`: el aviso usa el texto de
  cualquier venta (`ticket.sold`, en `result-view.ts:85`).

**Pasos**

1. Comprar 1.000 USD de BTCUSD, abrir "Posiciones" y cerrar.
2. Leer el aviso.

**Resultado esperado**: el aviso dice cuánto se ganó o se perdió, por ejemplo "Perdiste 1,84 USD".

**Resultado real**: "Posición cerrada", con la cantidad, el precio y lo que se recibió. El historial marca
"Cierre", pero tampoco dice el resultado.

**Evidencia**: `tests/e2e/ticket.spec.ts`, caso `DEF-021` con `test.fail`. Compara el aviso con el P&L realizado de
`GET /account`, en una cuenta con una sola compra y un solo cierre.

**Para cerrarlo**: el contrato no trae el resultado de cada cierre, pero la web lo puede calcular: lo que recibió
menos lo que costó. Quien lo corrija borra la línea `test.fail(…)` (D-21).
