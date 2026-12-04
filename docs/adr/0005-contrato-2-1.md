# ADR-0005: Contrato 2.1

- Estado: aceptada
- Fecha: 2026-12-02
- Decisiones del Gerente: D-25, D-26 y el plan P4 aprobado el 2026-12-02

## Contexto

Para cerrar V0.1 faltaban en `packages/shared` el ranking, la lista de órdenes (el historial) y la
de posiciones. El Frontend pidió además poder recibir velas solo del símbolo de la gráfica.

## Decisión

**Solo agrega.** Esquemas y campos opcionales nuevos; nada existente cambia. `CONTRACT_VERSION`
sigue en 2.

**Ranking (D-25), `leaderboard.ts`.** `GET /leaderboard?cutoff=live|two_day|thirty_day`; sin
`cutoff`, o vacío, es `live`. Exige sesión (401 sin cookie). Responde
`{ cutoff, asOf, rows, me }`:

- `rows`: top 50 (`LEADERBOARD_TOP_N`), con puestos seguidos desde 1. Cada fila: `rank`,
  `displayName`, `returnPct`, `equity` (nunca negativa) e `isMe`, que va solo en la fila propia.
- `me`: la fila propia, siempre, esté o no en `rows` (la fila fija `ranking-me` de
  `docs/qa/data-testid.md`). `null` solo si la cuenta no tiene puesto en ese corte. Si está en el
  top, es igual a su fila de `rows` (mismo `displayName`, `returnPct` y `equity`; aclaración P4.1).
- `returnPct`: porcentaje con 4 decimales, truncado hacia abajo, es decir hacia −∞ y en contra
  del participante como D-01: 5,12349 % viaja como `5.1234` y −5,12341 % como `-5.1235`.
- Desempate, que calcula el Backend: mayor `returnPct`; luego menos órdenes ejecutadas (solo
  fills); luego la hora más temprana del último fill (sin fills, la creación de la cuenta).
- `asOf`: momento de la foto (`two_day`, `thirty_day`) o del cálculo (`live`). Una foto que todavía
  no existe responde 404 `not_found`. Las fechas de los cortes viven en la competencia, no aquí.

**Historial (D-26), `order.ts`.** `GET /orders?limit&cursor`: órdenes de la cuenta, de la más
nueva a la más antigua. `limit` 50 por defecto y 100 como máximo. Responde
`{ orders, nextCursor }`; `nextCursor` es opaco (lo arma el Backend, hasta 256 caracteres) y es
`null` en la última página. Se eligió un cursor y no un desplazamiento porque las órdenes nuevas no
deben correr las páginas.

**Posiciones, `position.ts`.** `GET /positions` responde `{ positions }`, solo las abiertas. Es lo
mismo que trae `GET /account`, para quien no necesita la cuenta.

**`candleSymbols` (D-26), `ws-market.ts`.** Campo opcional de `subscribe`: velas solo de esos
símbolos. Exige `candleInterval` y cada símbolo debe estar en `symbols`. Cada `subscribe` con
`candleInterval` fija de qué símbolos llegan velas: solo los de `candleSymbols` o, sin él, todos
los suscritos en cada momento, como en v2. `unsubscribe` quita el símbolo también de
`candleSymbols`; si la lista queda vacía, no llegan velas hasta otro `subscribe` con
`candleInterval` (no vuelve a "todos"; aclaración P4.1, pregunta A11.1 de Datos).

## Consecuencias

- Ninguna app deja de compilar: los campos nuevos son opcionales y los esquemas, nuevos.
- Backend: `GET /leaderboard` (tarea 9), `GET /orders` y `GET /positions` (tarea 6).
- Datos de Mercado: honrar `candleSymbols`. Mientras no lo haga, el cliente recibe velas de todos
  sus símbolos, que es lo de hoy.
- Frontend: ranking (P8) e historial con estos esquemas; `candleSymbols` cuando Datos lo honre.
- QA: el ranking en `audit:leaderboard` (D-19) y las propiedades del desempate de D-25.
