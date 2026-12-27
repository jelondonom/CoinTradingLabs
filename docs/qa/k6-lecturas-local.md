# k6: velas y ranking en local — V1.0

- Responsable: Agente QA + Seguridad. Medido el 2026-12-26 entre las 22:01 y las 22:11 (hora local), en
  la ventana que dio el Gerente (QA8), con el código de `main` en `1a2b120`.
- Escenarios: [`tests/load/orders-burst.js`](../../tests/load/orders-burst.js) y después
  [`tests/load/screen-reads.js`](../../tests/load/screen-reads.js), en ese orden para medir el ranking
  con posiciones abiertas. Cómo se corren y cómo se limpia:
  [`tests/load/README.md`](../../tests/load/README.md).
- Entorno propio: API compilada (`node dist/index.js`, `NODE_ENV=development`, `LOG_LEVEL=warn`) en el
  puerto 3100 y las velas de `candles-server.ts`, con `tsx`, en el 3101. Base `coin_qa_load` nueva, Redis
  `/7`, 450 cuentas sintéticas, tick fijo de BTCUSD y 186.000 velas inventadas. Sin proveedores.
- Equipo: AMD Ryzen 7 260 (16 hilos) con 15,3 GB de RAM y Windows 11; Postgres 17 y Redis en Docker.
  k6 v2.4.0. **Todo corre en la misma máquina.**
- **El equipo no estaba libre.** Otros programas abiertos usaban cerca del 18 % del CPU y buena parte de
  la memoria: durante las lecturas quedaron libres entre 194 y 750 MB.
- Al terminar: servidores parados, `cleanup-load.ts` corrido, `dist` borrado y Docker apagado.

## Resultado

| Criterio                              | Resultado                                             |
| ------------------------------------- | ----------------------------------------------------- |
| p95 de `GET /candles` bajo 200 ms     | **Pasa**: 10,0 ms                                     |
| p95 de `GET /leaderboard` bajo 200 ms | **Pasa**: 4,9 ms                                      |
| Ninguna respuesta distinta de 200     | **Pasa**: 0 de 8.303 (450 son los ingresos)           |
| Ninguna respuesta incompleta          | **Pasa**: 0. Las 5.232 de velas traen 1.000, en orden |
| p95 de `POST /orders` bajo 200 ms     | **Pasa**: 67,7 ms                                     |

## Velas y ranking

450 PC entran repartidos en 60 s y se quedan 5 min. Cada uno pide 1.000 velas al entrar y cada 30 s en
promedio, al cambiar de símbolo o de temporalidad, y el ranking una vez por minuto.

| Métrica     | Velas                        | Ranking |
| ----------- | ---------------------------- | ------- |
| Respuestas  | 5.232                        | 2.621   |
| Por segundo | 14,5                         | 7,3     |
| p95         | 10,0 ms                      | 4,9 ms  |
| p90         | 8,4 ms                       | 4,3 ms  |
| Mediana     | 6,4 ms                       | 2,2 ms  |
| Máximo      | 55,0 ms                      | 60,1 ms |
| Tamaño      | 143 kB, unos 2 MB/s en total | —       |

- CPU en los últimos 150 s: el servidor de velas usó 13,5 s (8,8 % de un núcleo) y la API, 2,1 s (1,4 %).
- El ranking se calculó con 450 posiciones abiertas. La API guarda el resultado 5 s, así que casi todas
  las respuestas salen de ahí.
- El log de la API no tiene ninguna línea y el de velas, ningún aviso.

## Órdenes

La misma ráfaga de [`k6-rafagas-local.md`](k6-rafagas-local.md), una corrida.

| Métrica                                     | 2026-12-18 (dos corridas) | 2026-12-26 |
| ------------------------------------------- | ------------------------- | ---------- |
| Peticiones por segundo                      | 156,4 y 157,7             | 156,6      |
| p95 de `POST /orders`                       | 14,4 y 16,9 ms            | 67,7 ms    |
| p95 de `steady`                             | 12,6 y 14,3 ms            | 65,4 ms    |
| p95 de `over_limit`                         | 27,4 y 29,5 ms            | 80,0 ms    |
| Mediana                                     | 10,0 y 10,5 ms            | 18,9 ms    |
| Máximo                                      | 56,6 y 61,6 ms            | 271,7 ms   |
| Respuestas inesperadas                      | 0                         | 0          |
| Cuentas sobre el límite con 30 y 10 exactos | 10/10                     | 10/10      |
| Reintentos con otra orden                   | 0                         | 0 de 903   |

`verify-orders.ts`: todo cuadra. 9.100 órdenes = respuestas 201; 8.886 fills = órdenes ejecutadas; libro
igual al saldo en las 450 cuentas, sin saldos negativos ni posiciones duplicadas.

## Lectura

- **En local, pasa.** El p95 de las velas es 20 veces menor que el límite y el del ranking, 40 veces.
- **Las órdenes tardaron más que el 2026-12-18, y no por el código.** Desde entonces no cambiaron
  `apps/api`, `pnpm-lock.yaml` ni el guion, y lo que cambió en `packages/shared` no toca a BTCUSD. Queda
  el equipo, con otros programas abiertos [SIN VERIFICAR cuánto pesa].
- **Es una sola corrida.** QA mide dos veces y con la máquina libre, y hoy no fue así. Otros programas
  solo pueden sumar espera: el "pasa" vale, pero estos números no sirven para comparar versiones.

## Lo que esta prueba no mide

- **El resumen de mercado.** Desde el PR #164 cada PC también pide `GET /market/summary` una vez por minuto,
  y en esta corrida no estaba. El servidor guarda la respuesta 10 s, así que debería costar poco
  [SIN VERIFICAR]. El escenario lo pide desde el 2026-12-27 (QA9).
- **La compresión.** En staging la hace Caddy; aquí las velas viajan sin comprimir.
- **Todo a la vez.** Órdenes, lecturas y WebSocket se midieron por separado, y el servidor de velas no
  recibía precios en vivo.
- **La red.** El número que cuenta para el Go/No-Go es el de staging.
