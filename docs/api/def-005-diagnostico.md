# DEF-005: diagnóstico del p95 de `POST /orders`

- Responsable: Agente Backend. Medido el 2026-12-13, de 09:40 a 09:55 (hora de Colombia), por
  orden del Gerente (corrido antes de la ventana de la tarde). Código de `main` en `046c24e`.
- Solo diagnóstico: no cambia código de producción. Los scripts de medición vivieron fuera del
  repo y se cargaron solo en el proceso medido (P3 A).

## Resumen

**Causa probable: el proceso de la API se queda sin CPU.** Su hilo principal pasa más de la mitad
del tiempo dentro de Prisma, armando e interpretando las unas 11 consultas de cada orden. Con unas
135 órdenes por segundo en esta máquina ya no le queda tiempo libre: las órdenes hacen fila en el
proceso y el p95 sube a 1–2,7 s. No es el pool de conexiones, ni bloqueos de Postgres, ni Redis.

## Cómo se midió

- La misma ráfaga de QA (`tests/load/orders-burst.js` y `tick-feeder.ts`, sin cambios) contra la
  API compilada (`node dist/index.js`), con la base `coin_api_test` y Redis `/8` (P1 A).
- 450 cuentas (y 150 para comparar); `DATABASE_POOL_MAX` en 10, 20 y 40; dos rondas de cada una.
- Dentro del proceso (P3 A): espera por conexión del pool, duración de cada consulta y de cada
  transacción (`BEGIN` a `COMMIT`), latencia de cada comando de Redis, CPU del proceso, retraso
  del event loop y un perfil de CPU de 30 s.
- Fuera: `pg_stat_activity` y bloqueos cada 200 ms, CPU de los contenedores e ida y vuelta en
  reposo.
- Equipo: el mismo de QA (Ryzen 7 260, Windows 11, Postgres y Redis en Docker, k6 en la misma
  máquina). Ningún otro stack corría.

## Resultados

| Corrida              | p95 orden | Mediana  | Tx/s | Tx p50 | Consulta p50 | Espera pool p95 | CPU API |
| -------------------- | --------- | -------- | ---- | ------ | ------------ | --------------- | ------- |
| 450 cuentas, pool 10 | 1.046 ms  | 66 ms    | 134  | 30 ms  | 2,6 ms       | 0,1 ms          | 90 %    |
| 450 cuentas, pool 10 | 1.902 ms  | 1.098 ms | 107  | 50 ms  | 4,5 ms       | 0,4 ms          | 102 %   |
| 450 cuentas, pool 20 | 1.031 ms  | 91 ms    | 136  | 66 ms  | 5,8 ms       | 1,0 ms          | 94 %    |
| 450 cuentas, pool 20 | 2.682 ms  | 1.221 ms | 100  | 145 ms | 13,8 ms      | 2,0 ms          | 99 %    |
| 450 cuentas, pool 40 | 523 ms    | 93 ms    | 138  | 108 ms | 9,7 ms       | 3,8 ms          | 95 %    |
| 450 cuentas, pool 40 | 1.996 ms  | 370 ms   | 125  | 210 ms | 19,9 ms      | 3,6 ms          | 100 %   |
| 150 cuentas, pool 20 | 377 ms    | 30 ms    | 49   | 62 ms  | 4,6 ms       | 3,0 ms          | 51 %    |
| 150 cuentas, pool 20 | 534 ms    | 32 ms    | 48   | 72 ms  | 4,8 ms       | 3,3 ms          | 51 %    |

"CPU API" es el promedio del proceso en los segundos con órdenes (100 % = un núcleo). En las 8
corridas: 0 respuestas inesperadas, 9.100 órdenes en la base con 450 cuentas (las mismas de QA) y
0 bloqueos de fila. La segunda ronda salió más lenta en todo; la máquina no es estable, pero el
patrón es el mismo en las dos.

## Evidencia de la causa

1. **El pool no espera.** La espera por conexión tiene p95 de 0,1 a 3,8 ms y nunca más de 5
   órdenes esperan a la vez. Con pool 10 el p95 es igual o mejor que con 20 o 40.
2. **Postgres no está ocupado ni bloqueado.** En `pg_stat_activity`, las conexiones están
   `idle in transaction` del 36 % al 66 % del tiempo y `active` menos del 5 %: Postgres espera al
   proceso entre una consulta y la siguiente. 0 bloqueos de fila en todas las corridas.
3. **Todo lo que pasa por el proceso se alarga a la vez.** En reposo, una consulta mínima tarda
   1,4 ms y un `GET` de Redis 1,2 ms. Con carga, las consultas pasan a 2,6–20 ms y los comandos de
   Redis a 2–14 ms, aunque Redis usa 5 % de CPU y Postgres 50–65 %. Es la espera del event loop,
   no de los servidores.
4. **El proceso está sin tiempo libre.** CPU del proceso de 90 a 102 % de promedio, con picos de
   175 %. El rendimiento se queda en 100–138 transacciones por segundo con cualquier pool: el
   techo es el proceso. Son unos 7 ms de CPU por orden.
5. **Perfil de CPU** (30 s con 450 cuentas): 38 % en `@prisma/client` (JavaScript), 16,5 % en su
   compilador de consultas (WebAssembly), 6 % en `pg` y `pg-protocol`, 1,2 % en `place-order.js` y
   solo 5 % en reposo. Cada orden hace unas 11 consultas, contando `BEGIN` y `COMMIT`.

Con 450 cuentas la ráfaga manda de 110 a 150 peticiones por segundo (según k6), justo en el techo
del proceso: la fila crece en cada pico y el p95 llega a 1–2,7 s. Con 150 cuentas el proceso está al 51 % y la mediana baja
a 30 ms, pero los picos de la ráfaga dejan el p95 en 380–530 ms.

## Arreglos posibles

| #   | Arreglo                                                                                                                                                  | Qué se espera                                                                         | Costo                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Menos consultas por orden** con Prisma: leer cuenta, posición e instrumento en una consulta, y escribir libro y auditoría juntos. De unas 11 a unas 6. | CPU por orden y viajes a la base casi a la mitad; techo cerca del doble.              | 1 sesión. Riesgo medio: toca el camino del dinero; QA vuelve a correr sus propiedades y la carga. Sin contrato ni migración.                                                          |
| 2   | **El camino caliente de la orden en SQL directo con `pg`**, dentro de la misma transacción, sin Prisma (el resto de la API sigue con Prisma).            | Quita casi toda la CPU de Prisma en la orden (más de la mitad); techo de 2 a 3 veces. | 2 sesiones. Riesgo medio-alto: dos formas de hablar con la base y SQL escrito a mano en el motor. Mismos tests y propiedades de QA. Sin contrato ni migración.                        |
| 3   | **Más de un proceso de API.**                                                                                                                            | Escala con los núcleos del servidor.                                                  | Alto: hoy hay un solo proceso (A2); la fila por cuenta y los eventos del WS viven en memoria. Pide ADR del Arquitecto, Redis para eventos y fila por cuenta compartida. No para V0.1. |

**Recomendación:** primero medir en staging (paso 5), que no cuesta código: el servidor de D-34 y
Linux pueden subir el techo, pero un p95 menor a 200 ms con 450 cuentas pide que el proceso no pase
de unos 70 % de ocupación. Si staging no cumple, el arreglo 1, y el 2 solo si el 1 no basta.
`DATABASE_POOL_MAX` no se toca: subirlo no ayuda.

## Límites de esta medición

- Una sola máquina, con Windows y Docker: la ida y vuelta a Postgres es más lenta que en Linux.
- Los scripts de medición usan cerca del 2 % de la CPU del proceso (1 % más durante el perfil).
- Variación grande entre rondas iguales (p95 de 1,0 a 2,7 s con pool 20).
- Al terminar: Redis `/8` vacío y códigos y resúmenes de k6 borrados; no quedan fuera del repo.

## Arreglo 1: antes y después (2026-12-17)

El Gerente aprobó el arreglo 1. La orden se escribe en una sola sentencia y la vista de la cuenta
sale de una sola consulta (`docs/api/plan-v0.1.md`, "DEF-005, arreglo 1").

Ocho corridas de 14:40 a 14:52, alternando `main` (`e0859c8`) y la rama (`f67630f`): la misma
ráfaga de QA, 450 cuentas, pool 20, el mismo equipo. "Con WS" es con los 450 WS de cuenta abiertos,
como en el evento; el diagnóstico no midió ese caso.

| Corrida   | p95 `main` | p95 rama | Consultas por orden | CPU por orden    | CPU API     |
| --------- | ---------- | -------- | ------------------- | ---------------- | ----------- |
| Sin WS, 1 | 1.293 ms   | 31 ms    | 10,6 → 6,0          | 7,6 ms → 3,4 ms  | 97 % → 49 % |
| Sin WS, 2 | 195 ms     | 23 ms    | 10,8 → 6,0          | 6,1 ms → 2,5 ms  | 87 % → 37 % |
| Con WS, 1 | 5.020 ms   | 28 ms    | 18,9 → 7,0          | 10,8 ms → 3,1 ms | 98 % → 45 % |
| Con WS, 2 | 527 ms     | 25 ms    | 19,0 → 7,0          | 7,5 ms → 3,0 ms  | 98 % → 43 % |

- En las 8: 9.100 órdenes en la base, 0 respuestas inesperadas, 0 repetidas con otra orden y 0
  cuentas con el saldo distinto a su libro.
- El p95 baja mucho más que la CPU porque el proceso deja de estar lleno: ya no se forma fila.
- `main` cambia mucho entre rondas (la segunda sin WS queda en 195 ms); la rama, no. Durante las
  corridas había otra medición liviana en la misma máquina.
- Falta medir en staging (D-34): otro procesador y Linux. El arreglo 2 no hizo falta aquí.
