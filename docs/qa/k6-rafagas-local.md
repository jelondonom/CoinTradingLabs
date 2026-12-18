# k6: ráfagas de órdenes y de login en local — V0.1

- Responsable: Agente QA + Seguridad. Medido el 2026-12-12 entre las 01:24 y las 01:35 (hora
  local), en la ventana que dio el Gerente, con el código de `main` en `6a6e282`.
- Escenarios: [`tests/load/login-burst.js`](../../tests/load/login-burst.js) y
  [`tests/load/orders-burst.js`](../../tests/load/orders-burst.js). Cómo se corren y cómo se limpia:
  [`tests/load/README.md`](../../tests/load/README.md).
- Entorno propio: la API de `main` con `tsx src/index.ts` (sin compilar), en el puerto 3100,
  `LOG_LEVEL=warn`, con la base `coin_qa_load` y Redis `/7`. Límites por defecto de D-13 y D-23.
  Tick fijo de BTCUSD (60.000,00 / 60.010,00) cada segundo, sin market-data ni proveedores.
  450 cuentas sintéticas ("QA carga NNN").
- Equipo: AMD Ryzen 7 260 (16 hilos) con 15 GB de RAM y Windows 11; Postgres 17 y Redis en Docker.
  k6 v2.4.0. **k6, la API, Postgres y Redis corren en la misma máquina.**
- Al terminar se corrió `cleanup-load.ts`: la base `coin_qa_load`, Redis `/7` y el archivo de
  códigos quedaron borrados.

## Resultado

| Criterio (`plan.md` §9, paso 4)                       | Resultado                                                                                                                   |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Ningún código válido recibe 429 en la ráfaga de login | **Pasa**: 450/450 entran, 0 con 429                                                                                         |
| 0 órdenes duplicadas                                  | **Pasa**: 9.100 órdenes = 9.100 respuestas 201                                                                              |
| 429 solo al pasar de 30 por minuto                    | **Pasa** en la corrida 1: 0 con 429 bajo el límite; 10/10 cuentas sobre el límite con exactamente 30 aceptadas y 10 con 429 |
| p95 de `POST /orders` menor a 200 ms                  | **No pasa**: 1,99 s con 450 cuentas (DEF-005)                                                                               |

La casilla local de D-30 queda **sin marcar** hasta que el p95 cumpla.

## Ráfaga de apertura del login

450 participantes entran desde una IP en 60 s; 79 de ellos (14,9 %) primero mandan un código
inventado, cada uno con su propia cookie `coin_device`.

| Métrica                             | Valor                                     |
| ----------------------------------- | ----------------------------------------- |
| Códigos válidos con 200 y cookie    | 450/450 (100 %)                           |
| Códigos válidos con 429             | 0                                         |
| Códigos inventados con 401 (no 429) | 79/79                                     |
| Login válido, p95                   | 14,3 ms (mediana 10,5 ms, máximo 30,5 ms) |

## Ráfagas de órdenes

`steady`: 440 cuentas mandan 20 órdenes cada una, una cada 2,5 a 3,5 s (70 % compras por monto de
100 a 2.000 USD y 30 % ventas de 0,001 BTC). El 10 % se reenvía en seguida con el mismo
`clientOrderId`. `over_limit`: 10 cuentas mandan 40 órdenes seguidas al empezar un minuto.

| Corrida                       | Peticiones | Por segundo | p95                                      | p90      | Mediana  | Máximo   |
| ----------------------------- | ---------- | ----------- | ---------------------------------------- | -------- | -------- | -------- |
| 1. 450 cuentas                | 10.556     | 114,2       | 1.998 ms                                 | 1.921 ms | 976 ms   | 2.216 ms |
| 2. 150 cuentas                | 3.638      | 53,6        | 293 ms                                   | 219 ms   | 37 ms    | 594 ms   |
| 3. 50 cuentas                 | 1.332      | 20,3        | 241 ms                                   | 193 ms   | 38 ms    | 415 ms   |
| 4. 450 cuentas, por escenario | 10.510     | 105,9       | `steady` 2.190 ms; `over_limit` 1.820 ms | 2.040 ms | 1.550 ms | 3.030 ms |

- Corrida 1: 9.100 órdenes creadas, 906 reintentos que devolvieron la misma orden (0 distintas), 0
  respuestas inesperadas. `verify-orders.ts` sobre la base: 9.100 órdenes = respuestas 201; 8.881
  fills = órdenes ejecutadas, ninguno sin orden; en las 450 cuentas el libro es igual al saldo y
  ningún `balance_after` es negativo; ninguna cuenta con dos posiciones abiertas del mismo símbolo y
  cada posición igual a la cantidad neta de sus fills.
- Corridas 2 y 3: solo para ver dónde se rompe la latencia. Usan las primeras 150 y 50 cuentas.
- Corrida 4: la misma de la 1 con la latencia separada por escenario. La latencia alta viene del uso
  normal (`steady`), no solo de la ráfaga sobre el límite. En esta corrida 126 órdenes de `steady`
  recibieron 429: sus cuentas (las primeras 50) ya habían mandado órdenes en ese mismo minuto en la
  corrida 3, que terminó segundos antes. Es un efecto de correr una tras otra, no del límite
  [SIN VERIFICAR por cuenta: la base ya se borró].

## Lectura

- La API se satura entre 105 y 115 peticiones por segundo en este equipo. Por encima, las
  peticiones esperan en cola y la mediana pasa de 37 ms a 1 s.
- Con 50 cuentas (20 por segundo) el p95 tampoco baja de 200 ms (241 ms): lo empuja la ráfaga de las
  10 cuentas que mandan 40 órdenes en el mismo segundo.
- La medición no es la de producción: API sin compilar (`tsx`), Windows, Docker y k6 en la misma
  máquina. El número que cuenta para el Go/No-Go es el de staging (paso 5). Pero 450 participantes
  operando a la vez es el escenario del evento, y aquí no cumple: queda como DEF-005.
- La carga de `steady` es intensa a propósito: 20 órdenes por minuto por cuenta, dos tercios del
  límite de D-13, en las 440 cuentas a la vez. Un participante real manda muchas menos; cuántas por
  minuto en el pico del evento es una pregunta para el Gerente.

## Repetición con la API compilada (2026-12-12, 02:09 a 02:11)

Segunda ventana del Gerente (D2), para ver si `tsx` explicaba el retraso. Misma ráfaga de 450
cuentas, con `pnpm --filter @coin/api build` y `node dist/index.js` (`NODE_ENV=development`), sobre
una base `coin_qa_load` nueva. Al terminar: API y tick parados, `cleanup-load.ts` corrido y `dist`
borrado.

| Métrica                                     | `tsx` (corrida 1) | Compilada                    |
| ------------------------------------------- | ----------------- | ---------------------------- |
| Peticiones por segundo                      | 114,2             | 84,9                         |
| p95 de `POST /orders`                       | 1.998 ms          | 3.710 ms (`steady` 3.720 ms) |
| Mediana                                     | 976 ms            | 2.550 ms                     |
| Respuestas inesperadas                      | 0                 | **508 (500 `internal`)**     |
| Cuentas sobre el límite con 30 y 10 exactos | 10/10             | 0/10                         |
| Reintentos con otra orden                   | 0                 | 0                            |

- Las 508 respuestas inesperadas son 500. El log de la API tiene 508 líneas `error no controlado`
  con `Transaction API error: Unable to start a transaction in the given time.` de Prisma: la
  transacción de la orden no consiguió empezar a tiempo. Esas órdenes no se guardaron: DEF-006.
- Las 10 cuentas sobre el límite no dieron 30 y 10 porque algunas de sus 30 peticiones permitidas
  terminaron en 500. El límite contó bien; falló la orden.
- La base cuadra igual: 8.692 órdenes = respuestas 201, un fill por orden ejecutada, libro igual al
  saldo, sin saldos negativos ni posiciones duplicadas.
- Compilar no mejoró nada: la versión compilada fue más lenta que con `tsx`. QA no sabe por qué
  difieren las dos corridas (pudo influir la carga del equipo en ese momento) [SIN VERIFICAR]. Lo
  que sí se repite es la saturación por encima de unas 85 a 115 peticiones por segundo.

## Con el arreglo de DEF-006 (2026-12-12, 12:13 a 12:15)

`main` en `794d6e9` (PR #83), API compilada con `DATABASE_POOL_MAX` por defecto (20). Misma ráfaga
de 450 cuentas sobre una base nueva. Al terminar: API y tick parados, `cleanup-load.ts` corrido y
`dist` borrado.

| Métrica                                     | Compilada, antes | Compilada, con PR #83 |
| ------------------------------------------- | ---------------- | --------------------- |
| Peticiones por segundo                      | 84,9             | 112,4                 |
| p95 de `POST /orders`                       | 3.710 ms         | 2.560 ms              |
| Mediana                                     | 2.550 ms         | 1.080 ms              |
| Respuestas inesperadas (500)                | 508              | **0**                 |
| Cuentas sobre el límite con 30 y 10 exactos | 0/10             | 10/10                 |
| Reintentos con otra orden                   | 0                | 0                     |

- El log de la API no tiene ninguna línea de error. `verify-orders.ts`: todo cuadra (9.100 órdenes
  = respuestas 201; 8.939 fills = órdenes ejecutadas).
- DEF-006 se cierra. El p95 sigue sin cumplir los 200 ms: DEF-005, para staging.

## Con el arreglo de DEF-005 (2026-12-18, 04:48 a 04:53)

Pedido del Gerente del 2026-12-18. `main` en `3ec5b4b`, con el PR #116 (una orden hace 6 consultas en
vez de 11). Misma ráfaga de 450 cuentas, API compilada (`node dist/index.js`,
`NODE_ENV=development`, `DATABASE_POOL_MAX` por defecto), en el mismo equipo. Dos corridas, cada una
sobre una base `coin_qa_load` nueva. Al terminar: API y tick parados, `cleanup-load.ts` corrido y
`dist` borrado.

| Métrica                                     | Con PR #83 (2026-12-12) | Corrida 1 | Corrida 2 |
| ------------------------------------------- | ----------------------- | --------- | --------- |
| Peticiones por segundo                      | 112,4                   | 156,4     | 157,7     |
| p95 de `POST /orders`                       | 2.560 ms                | 14,4 ms   | 16,9 ms   |
| p95 de `steady`                             | —                       | 12,6 ms   | 14,3 ms   |
| p95 de `over_limit`                         | —                       | 27,4 ms   | 29,5 ms   |
| Mediana                                     | 1.080 ms                | 10,0 ms   | 10,5 ms   |
| Máximo                                      | —                       | 56,6 ms   | 61,6 ms   |
| Respuestas inesperadas                      | 0                       | 0         | 0         |
| Cuentas sobre el límite con 30 y 10 exactos | 10/10                   | 10/10     | 10/10     |
| Reintentos con otra orden                   | 0                       | 0 de 856  | 0 de 913  |

- Login en las mismas corridas: 450/450 válidos sin 429; los códigos inventados (72 y 58) con 401;
  p95 de 8,4 y 9,9 ms.
- `verify-orders.ts`, en las dos: 9.100 órdenes = respuestas 201; 8.891 fills = órdenes ejecutadas,
  ninguno sin orden; libro igual al saldo en las 450 cuentas, sin `balance_after` negativo; ninguna
  posición duplicada ni distinta de sus fills. El log de la API no tiene ninguna línea.
- Los 200 ms se cumplen con margen: el p95 es unas 12 veces menor. El Backend midió de 23 a 31 ms
  [SIN VERIFICAR POR QA cómo midió]; aquí sale menos, en el mismo orden.
- **La casilla local de D-30 se marca.** DEF-005 queda por confirmar en staging (paso 5): la medición
  local sigue sin ser la de producción (Windows, Docker y k6 en la misma máquina).
