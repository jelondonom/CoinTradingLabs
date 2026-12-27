# tests/load/

Escenarios de k6 del Agente QA. **Solo corren contra staging o en local.** Nunca contra
producción ni contra terceros: el escenario se niega a arrancar con otra URL.

k6 es un binario aparte, no una dependencia de npm: <https://grafana.com/docs/k6/latest/set-up/install-k6/>.

| Escenario          | Qué mide                                                                                                             | Estado                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ws-market-500.js` | 500 conexiones a `/ws/market` durante 2 horas, con reconexión                                                        | En local, pasa (2026-11-22, 15 min): [`docs/qa/k6-ws-local.md`](../../docs/qa/k6-ws-local.md). Falta staging |
| `login-burst.js`   | Ráfaga de apertura del login: todas las cuentas desde una IP en 60 s, 15 % con un código inventado antes             | Corrido en local (2026-12-12): pasa; [`k6-rafagas-local.md`](../../docs/qa/k6-rafagas-local.md)              |
| `orders-burst.js`  | Ráfagas de `POST /orders`: 20 órdenes por cuenta en un minuto con reintentos, y 10 cuentas que pasan el límite de 30 | En local pasa con el arreglo de DEF-005 (2026-12-18): p95 de 14,4 ms; falta staging                          |
| `screen-reads.js`  | Lo que pide cada PC sin operar: 1.000 velas al entrar y al cambiar de gráfica, y ranking y resumen cada minuto       | Falta staging. En local pasó sin el resumen: [`k6-lecturas-local.md`](../../docs/qa/k6-lecturas-local.md)    |

Prueba corta en local, con `pnpm dev` arriba:

```bash
k6 run -e WS_URL=ws://localhost:3001/ws/market -e VUS=50 -e RAMP_S=10 -e HOLD_S=60 tests/load/ws-market-500.js
```

Corrida local de 500 conexiones, como la del reporte (unos 17 min):

```bash
k6 run --summary-export k6-500.json -e WS_URL=ws://localhost:3001/ws/market -e VUS=500 -e RAMP_S=120 -e HOLD_S=900 tests/load/ws-market-500.js
```

Corrida completa del criterio Go/No-Go, contra staging:

```bash
k6 run -e WS_URL=wss://staging.<dominio>/ws/market tests/load/ws-market-500.js
```

## Ráfagas de órdenes y de login en local (paso 4, D-30)

Corren contra una API propia de QA, en el puerto 3100, con la base `coin_qa_load` y Redis `/7`: no
tocan la base ni el Redis del Backend, pero sí cargan el mismo servidor. **Antes de correr, pide
la ventana al Gerente** (2026-12-12).

| Script             | Qué hace                                                                                                                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setup-load.ts`    | Recrea `coin_qa_load` con las migraciones, abre una competencia y crea 450 cuentas sintéticas ("QA carga NNN"). Sus códigos van a `coin-qa-load.codes.csv`, ignorado por git (G6: los códigos van en `*.codes.csv`, nunca en `*.cuentas.csv`). |
| `tick-feeder.ts`   | Publica cada segundo un tick fijo de BTCUSD (60.000,00 / 60.010,00) en Redis `/7`. Sin market-data ni proveedores.                                                                                                                             |
| `verify-orders.ts` | Después de `orders-burst.js`: órdenes en la base = respuestas 201 de k6, un fill por orden ejecutada, libro igual al saldo sin `balance_after` negativo y una posición abierta por símbolo con la cantidad neta de sus fills.                  |
| `cleanup-load.ts`  | Borra `coin_qa_load`, vacía Redis `/7` y borra el archivo de códigos.                                                                                                                                                                          |

Pasos, en PowerShell y desde la raíz del repo, con `pnpm infra:up` arriba:

1. Preparar: `pnpm --filter @coin/api exec tsx ../../tests/load/setup-load.ts`
2. En otra terminal, el tick fijo: `pnpm --filter @coin/api exec tsx ../../tests/load/tick-feeder.ts`
3. En otra terminal, la API de QA:
   `$env:DATABASE_URL='postgresql://coin:coin@localhost:5432/coin_qa_load'; $env:REDIS_URL='redis://localhost:6379/7'; $env:API_PORT='3100'; $env:LOG_LEVEL='warn'; pnpm --filter @coin/api exec tsx src/index.ts`
4. Login: `k6 run --summary-export $env:TEMP/login-burst.json -e API_URL=http://localhost:3100 tests/load/login-burst.js`
5. Órdenes: `k6 run --summary-export $env:TEMP/orders-burst.json -e API_URL=http://localhost:3100 tests/load/orders-burst.js`
6. Base: `pnpm --filter @coin/api exec tsx ../../tests/load/verify-orders.ts $env:TEMP/orders-burst.json`
7. **Limpieza obligatoria** (Gerente, 2026-12-12): parar la API y el tick, y correr
   `pnpm --filter @coin/api exec tsx ../../tests/load/cleanup-load.ts`. Borra la base
   `coin_qa_load`, Redis `/7` y `coin-qa-load.codes.csv`.

## Velas, ranking y resumen de mercado en local

`screen-reads.js` usa la misma API de QA y el mismo tick de los pasos 1 a 3, y un market-data propio en
el puerto 3101: `candles-server.ts` guarda en `coin_qa_load` 1.000 velas inventadas de cada símbolo y
temporalidad (186.000) y sirve las velas y el resumen con las rutas y el almacén de verdad, sin Binance.
Con `pnpm dev` no sirve: el feed simulado no tiene historial. También **pide la ventana al Gerente**.

1. Pasos 1 a 3 de arriba. Mejor después del paso 5: con posiciones abiertas, el ranking cuesta más.
2. En otra terminal, las velas: `pnpm --filter @coin/market-data exec tsx ../../tests/load/candles-server.ts`
3. Lecturas (unos 6 min): `k6 run --summary-export $env:TEMP/screen-reads.json -e API_URL=http://localhost:3100 -e MARKET_URL=http://localhost:3101 tests/load/screen-reads.js`
4. La limpieza del paso 7, parando también el servidor de velas.

Con 450 PC son unas 15 respuestas de velas por segundo, de unos 145 kB cada una (unos 2 MB/s), 7 de
ranking y 7 del resumen, de unos 30 kB. El límite de 200 ms (p95) es el mismo de las órdenes. En staging,
con `-e MIN_CANDLES=1`: un símbolo nuevo no tiene 1.000 velas de un día ni 24 h de resumen.

## Resúmenes y reporte

Los resúmenes de k6 van fuera del repo (`$env:TEMP`). El reporte de las ráfagas, con los
números, está en `docs/qa/k6-rafagas-local.md`, y el de velas y ranking, en
`docs/qa/k6-lecturas-local.md`.
