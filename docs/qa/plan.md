# Plan de pruebas de COIN Trading Labs

- Responsable: Agente QA + Seguridad. Reporta al Gerente General.
- Versión: 1, del 2026-11-16. Escrito sobre la rama `feat/api-engine-v0` (commit `9dc48f8`).
  Actualizado el 2026-11-18 con el cierre de DEF-001 y DEF-002, y el 2026-12-03 con el cierre de
  R17 (PR #40) y las decisiones D-23 a D-32.
- Documentos hermanos: [`defectos.md`](defectos.md) y
  [`reglamento-anti-trampa.md`](reglamento-anti-trampa.md).

## 1. Objetivo

Garantizar tres cosas antes del congreso: que la plataforma aguante la carga, que los números
sean correctos y que el ranking sea justo. El evento dura dos días y no hay segunda oportunidad.

## 2. Estado de lo que se puede probar hoy

| Módulo                         | Estado                                                    | ¿Se puede probar? |
| ------------------------------ | --------------------------------------------------------- | ----------------- |
| Motor puro (`engine/`)         | Implementado en `feat/api-engine-v0`, sin integrar        | Sí                |
| API REST (login, órdenes)      | Implementada en la misma rama                             | Sí, con Postgres  |
| WebSocket de cuenta            | Solo responde `ping`                                      | No                |
| WebSocket de mercado           | Implementado, con feed simulado y de Binance              | Sí, en local      |
| Escritura del último tick      | Sin definir entre Datos de Mercado y Backend (`last:{…}`) | No                |
| Ranking                        | Solo existe la tabla `leaderboard_snapshots`              | No                |
| Web                            | Terminal con gráficas, sin órdenes                        | Parcial           |
| Staging, respaldos, despliegue | No existen                                                | No                |

## 3. Riesgos, de mayor a menor

Prioridad = impacto × probabilidad. P0 bloquea el Go; P1 se cierra antes del simulacro (V1.0); P2 antes
del congreso.

| N.º | Riesgo                                                                                                                 | Prioridad | Cómo se prueba                        | Estado                                                                                                                                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Dinero creado o perdido por redondeo                                                                                   | P0        | Propiedades sobre el motor            | DEF-001 cerrado (D-01)                                                                                                                                                                        |
| R2  | El saldo no coincide con el libro contable                                                                             | P0        | Propiedades; SQL sobre Postgres       | Motor en verde; base pendiente                                                                                                                                                                |
| R3  | El ranking mostrado no coincide con el reconstruido                                                                    | P0        | `pnpm audit:leaderboard`              | Sin diferencias en local (2026-12-13, `tests/audit/`); falta correrla en staging y en el evento (paso 5)                                                                                      |
| R4  | Órdenes ejecutadas a un precio obsoleto o que nadie publicó                                                            | P0        | Propiedades; resiliencia del feed     | DEF-002 cerrado; feed pendiente                                                                                                                                                               |
| R5  | Una cuenta lee o modifica datos de otra                                                                                | P0        | `tests/security/`                     | Cubierto en REST, el WS de cuenta (paso 2) y `GET /leaderboard` (2026-12-13: solo los campos del contrato, sin ids ni códigos, sin cruzar competencias); DEF-007 (Baja) cerrado el 2026-12-17 |
| R6  | Órdenes duplicadas por reintentos o concurrencia                                                                       | P0        | Integración con Postgres; ráfagas k6  | Pendiente                                                                                                                                                                                     |
| R7  | Caída o degradación con 500 usuarios                                                                                   | P0        | k6: WebSocket y ráfagas de órdenes    | WS local y ráfagas de órdenes locales pasan (p95 de 14,4 ms, 2026-12-18); falta staging                                                                                                       |
| R8  | Multicuentas y cuentas coordinadas                                                                                     | P0        | Señales en `tests/audit/`; reglamento | Señales S1–S4 en `tests/audit/`, verificadas en local (2026-12-18) con umbrales provisionales; reglamento en borrador                                                                         |
| R17 | Bloqueo masivo del login por IP compartida (wifi del evento o proxy mal configurado)                                   | P0        | `tests/security/`; ráfaga en staging  | Cerrado en local (D-23, PR #40): 5 casos en verde como `it`; falta la ráfaga en staging (paso 5)                                                                                              |
| R9  | Límite de peticiones en login y órdenes que no frena el abuso                                                          | P1        | `tests/security/`; k6                 | Límite en `main` (PR #17); números de D-13 validados (Gerente, 2026-11-25)                                                                                                                    |
| R10 | Caída del feed: la pantalla y el motor se contradicen                                                                  | P1        | Resiliencia con feed simulado         | E2E de Q10 en verde en local (2026-12-18): WS caído y proveedor sin precios; falta el corte real en staging                                                                                   |
| R11 | Pérdida de datos al reiniciar la API o restaurar la base                                                               | P1        | Simulacro de restauración             | Sin respaldos todavía                                                                                                                                                                         |
| R12 | Sesión robada o compartida: token de 7 días sin revocación                                                             | P1        | `tests/security/`                     | Riesgo residual parcial, aceptado para V0.1 (D-24); vencimiento, firma, revocación y logout con el WS abierto probados (paso 2)                                                               |
| R13 | Explotar el gap al abrir la ventana de la competencia                                                                  | P1        | Propiedades con reloj controlado      | Parcial (R2 de las propiedades)                                                                                                                                                               |
| R14 | Flujo completo roto en móvil                                                                                           | P1        | Playwright con emulación de móvil     | Los 7 pasos en verde, en el CI y en local (paso 6); caída del feed (Q10) en verde en local                                                                                                    |
| R15 | Dependencias vulnerables                                                                                               | P2        | `pnpm audit`                          | 0 críticas, 0 altas, 0 moderadas y 1 baja, solo dev (2026-12-12, con el override de D-30, PR #84)                                                                                             |
| R16 | Cabeceras, CORS y TLS mal configurados                                                                                 | P2        | OWASP ZAP contra staging              | Sin staging                                                                                                                                                                                   |
| R18 | El WS de cuenta no limita sockets por cuenta: una cuenta puede abrir muchos y gastar memoria y conexiones del servidor | P2        | Sin prueba en V0.1                    | Riesgo aceptado para V0.1, prioridad baja (Gerente, 2026-12-04)                                                                                                                               |

### Riesgos vistos al leer el código, todavía sin probar

Son hipótesis. Ninguna es un defecto hasta que un test la confirme.

- `clientOrderId` era opcional: un reintento sin él duplicaba la orden. El contrato v2, ya en
  `main`, lo vuelve obligatorio; QA lo prueba contra la API en T3.
- El WebSocket de mercado es público y no limita conexiones ni suscripciones por cliente.
- `GET /account` valora con el último tick aunque sea obsoleto, sin avisarlo en la respuesta.
- Con D-09 (orden por monto), un monto que no alcanza una unidad deja una orden rechazada con
  `quantity = 0`, como permite el contrato v2. La columna tenía `CHECK quantity > 0`, que daría el
  mismo 500 que DEF-003. El PR #71 relaja ese `CHECK` (migración `20261206000000_order_amount`:
  cantidad 0 solo en una orden por monto rechazada) y trae sus propios casos de integración. QA
  todavía no lo probó contra la API [SIN VERIFICAR por QA].

Descartado al revisar el código: dos posiciones abiertas del mismo símbolo en una cuenta. Las
impide el índice único parcial `positions_open_account_symbol_key` sobre (`account_id`, `symbol`)
con `closed_at IS NULL` (`apps/api/prisma/migrations/20261116000000_init/migration.sql`), además
del bloqueo de la fila.

## 4. Pruebas por módulo

### 4.1 Motor de trading (Agente Backend)

- **Propiedades** (`tests/properties/`, hechas): 16 propiedades con `fast-check` sobre el motor
  real, con semilla fija, y 6 casos de regresión de DEF-001 y DEF-002. El monto mínimo, los
  umbrales de precio obsoleto por símbolo, la tolerancia de tick futuro y los motivos de rechazo
  vienen de `@coin/shared`, sin copias. Cubren las invariantes 1 a 5 de `docs/engine-rules.md`,
  precio de ejecución, redondeo en contra del participante y mínimo de 10 USD (D-01), ticks del
  futuro (D-11), orden de los rechazos y valoración.
- **Orden por monto** (`tests/properties/amount-order.test.ts`, hecha, D-09): 7 propiedades sobre
  `executeAmountOrder` (PR #71), con la cantidad esperada de un oráculo con enteros
  (`amountUnits`): una compra nunca gasta más que `amountUsd` redondeado al centavo hacia arriba;
  a precio fijo, ninguna secuencia por monto sube el equity; cantidad = `floor(amountUsd / precio)`
  a `quantityPrecision`, al `ask` en compras y al `bid` en ventas; el resultado coincide con la
  tabla de §5 usando esa cantidad; cantidad calculada 0 → `invalid_quantity` (antes que
  `below_minimum`); bajo 10 USD → `below_minimum`, salvo vender toda la posición; venta por más
  que la posición → `insufficient_position`, sin recortar.
- **Idempotencia y concurrencia** (hecha, paso 3): la invariante 6 vive en `place-order.ts` y
  necesita Postgres. `tests/security/orders-concurrency.integration.test.ts`: mismo
  `clientOrderId` en paralelo desde dos instancias, entre cuentas, rechazado y con otro cuerpo;
  ráfagas de compras y ventas en dos instancias.
- **Reconciliación en base** (pendiente): consultas SQL en `tests/audit/` que comparan
  `ledger_entries` con `accounts.balance`, y `fills` con `positions`.

### 4.2 API y seguridad (Agente Backend)

- Autorización: un token nunca accede a otra cuenta; token vencido, alterado o firmado con otro
  secreto se rechaza.
- **Sesión robada o compartida (R12).** Desde la tarea 4 del Backend (PR #40), cerrar sesión revoca
  la cookie (lista negra en Redis). El Gerente aceptó lo que queda como riesgo residual parcial de
  V0.1 (D-24):
  - un token robado sigue sirviendo hasta 7 días si su dueño no cierra sesión;
  - un login nuevo no revoca los tokens anteriores;
  - con Redis caído, una cookie revocada vuelve a pasar (G2).

  Las pruebas de sesión ajena, vencida, alterada y revocada siguen en la fase 2.

- Entradas (hechas para el contrato v2, `tests/security/`): propiedades con fast-check sobre los
  esquemas de login, orden, cierre y consulta de velas. Cubren números manipulados (negativos,
  cero, `NaN`, infinitos, texto), campos que fija el servidor (precio, cuenta, estado), símbolos
  falsos, UUID inválidos, contaminación de prototipos y límites de la consulta de velas. La API
  real rechaza con 400, sin tocar la base, lo que el contrato rechaza en `POST /orders`. Hallazgos
  (los dos cerrados): DEF-003 y DEF-004. `POST /positions/:id/close` y `GET /candles` todavía no
  existen: se probaron solo contra el esquema.
- Observación sin riesgo: la consulta de velas convierte `limit=0x10` en 16, `1e3` en 1000 y
  `" 7 "` en 7, siempre dentro de 1–1000. Un `from`, `to` o `limit` vacío o en blanco cuenta como no
  enviado, y `limit` usa 500 (`CANDLES_DEFAULT_LIMIT`), según la decisión del Arquitecto del
  2026-11-21, que entró con el PR #26. Lo cubre V4 en `payloads-v2.test.ts`. El mismo caso contra
  la API llega cuando Datos de Mercado publique `GET /candles`.
- Abuso: fuerza bruta de códigos de inscripción, ráfagas de órdenes, rutas de administración.
- **Login con IP compartida (R17, D-13, D-23).** Antes del PR #40 el límite contaba 100 fallos por
  IP cada 15 minutos y, agotado, esa IP recibía 429 aunque el código fuera válido. En el wifi del
  evento, cientos de asistentes salen por una sola IP pública: los errores de tipeo de todos juntos
  podían bloquear el ingreso de todos a la vez. Detrás de Caddy, si falta `API_TRUST_PROXY`, todas
  las peticiones llegan con la IP de Caddy y el techo por IP se comparte entre todos.
  - **Decisión del Gerente (2026-11-24)**, con la tarea 4 del Backend:
    - límite por dispositivo con la cookie `coin_device` (`httpOnly`, `Secure`, `SameSite=Lax`): 10
      fallos cada 15 minutos;
    - techo por IP de 2.000 fallos cada 15 minutos;
    - con el techo agotado, un dispositivo que ya entró con un código válido sigue entrando, pero
      sigue sujeto a sus 10 fallos;
    - QA valida los números iniciales (D-13): validados por el Gerente el 2026-11-25;
    - el Arquitecto pone `API_TRUST_PROXY` detrás de Caddy.
  - **Ajustes del Gerente (2026-11-25):**
    - tope de G-A: una cuenta marca como conocidos como máximo 5 dispositivos en 30 días. El sexto
      entra normalmente, pero no queda conocido y no salta el techo. No se expulsa al más antiguo:
      rotar dispositivos anularía el tope;
    - `coin_device` dura 90 días (G-C) y se informa en §10 del reglamento;
    - con una cookie de sesión válida, la cabecera `Authorization` se ignora; solo un Bearer sin
      cookie da 401;
    - G-B: plan B para subir el techo por IP por variable el día del evento, y una alerta cuando
      el techo de una IP pase del 50 %. Los dos van en el runbook del Arquitecto. No hay ingreso
      antes del evento: los códigos se entregan en la entrada (G3b).
  - **Automático** (`tests/security/login-device.integration.test.ts`, con Postgres): cinco
    casos, escritos con `it.fails` y volteados a `it` por el PR #40 (D-21), más un caso de control:
    1. un dispositivo con 10 fallos se bloquea; otro de la misma IP sigue entrando;
    2. con 150 fallos repartidos entre 30 dispositivos de una IP, un código válido no recibe 429;
    3. con el techo de la IP agotado, un dispositivo conocido entra y uno nuevo no;
    4. un dispositivo conocido con 10 fallos sí se bloquea;
    5. con 5 dispositivos conocidos en una cuenta, el sexto entra, pero con el techo agotado recibe
       429 (G-A).

    QA leyó el diff del PR #40 (`87dad59`): solo volteó esas líneas. R17 queda cerrado en local.
    La API pone `coin_device` en la respuesta de `POST /auth/login` cuando el navegador no la trae.

  - **Señal del 50 % (G-B, D-23):** `routes.ts:74` escribe un `warn` con la IP cuando una IP pasa
    del 50 % de su techo de fallos, uno por IP y por ventana. La prueba a nivel de ruta es del
    Backend (D-27). La alerta sobre ese `warn` y el plan B para subir el techo son del runbook del
    Arquitecto; QA los mide en la ráfaga hostil de staging.

  - **Staging** (fase 2):
    - por el proxy, el `request.ip` del log es la IP del cliente, no la de Caddy;
    - ráfaga de apertura: 450 logins desde una sola IP, con entre 10 % y 20 % de errores de tipeo
      y sus reintentos. Criterio de Go: ningún código válido recibe 429;
    - ráfaga de apertura con un script hostil: los mismos 450 logins y, desde la misma IP, un
      script que cambia de cookie en cada intento hasta agotar el techo. Se espera que la alerta
      del 50 % salte antes del bloqueo y que, con el plan B del runbook, los dispositivos nuevos
      vuelvan a entrar. Criterio de Go (Gerente, 2026-11-25): como máximo 5 minutos desde la
      alerta del 50 % hasta que los dispositivos nuevos vuelven a entrar.
- Escaneo base con OWASP ZAP y `pnpm audit`, solo contra staging.

### 4.3 Datos de mercado (Agente Datos de Mercado)

- Carga: `tests/load/ws-market-500.js`, 500 conexiones durante 2 horas.
- Resiliencia: caída y regreso del proveedor; el estado `stale` llega a los clientes y el motor
  deja de ejecutar en el mismo umbral.
- Contrato: todo mensaje cumple `marketServerMessageSchema`.

### 4.4 Web (Agente Frontend)

- Playwright en escritorio y móvil: ingreso, compra, venta, reconexión y precio obsoleto.
- Los números en pantalla coinciden con `GET /account`.

### 4.5 Ranking

- **Hecho en local (2026-12-13, plan aprobado por el Gerente):** `tests/audit/reconstruct-ranking.ts`
  reconstruye el ranking desde `ledger_entries` y `fills`, con SQL propio y aritmética entera, sin
  el código del Backend. `tests/audit/leaderboard-audit.integration.test.ts` lo compara con
  `GET /leaderboard` en vivo (60 cuentas, `me` dentro y fuera del top 50, empates de D-25) y con la
  foto del día 2 tomada con `snapshot-cutoff.ts` (en la base y en la ruta; lo ejecutado después del
  corte no entra, la foto no cambia y no se toma dos veces). Sin diferencias. Prueba de romper:
  - retorno sin truncar: rojo en A y B;
  - desempate de fills invertido: rojo en A y B;
  - foto sin el filtro de hora de los fills: rojo en B.
- **R5 en `GET /leaderboard` (2026-12-13):** `tests/security/leaderboard-exposure.integration.test.ts`.
  En vivo y en la foto, solo los campos del contrato; ningún `accountId`, `userId`, código, hash del
  código ni id de competencia en el cuerpo o en las cabeceras; `isMe` y `me` solo de la cookie; sin
  cruzar competencias; 401 sin cookie y 400 con un corte inválido. Prueba de romper: `accountId` en
  las filas da rojo. DEF-007 (`Cache-Control`) se reportó con `it.fails`; el PR #109 lo corrigió y
  pasó a `it`.
- `pnpm audit:leaderboard`, de solo lectura, corre la misma reconstrucción contra staging y el
  evento (paso 5, P1 del Gerente), con los precios de cada foto en `audit_log` (D-19).
- Se corre antes de cada premiación. Cualquier diferencia bloquea la premiación.

### 4.6 Operación (Agente Arquitecto)

- Restauración de un respaldo en un servidor limpio, con reconciliación posterior.
- Reinicio de la API en plena operación: no se pierden ni se duplican órdenes.

## 5. Criterios Go/No-Go

| Criterio                                                                                           | Estado            |
| -------------------------------------------------------------------------------------------------- | ----------------- |
| 500 usuarios simulados 2 horas sin errores                                                         | Local 15 min: sí  |
| Confirmación de orden en menos de 200 ms (p95) con carga                                           | Sin probar        |
| Cero defectos Críticos o Altos abiertos                                                            | Sí, al 2026-11-18 |
| Restauración de respaldo verificada                                                                | Sin probar        |
| Recuperación tras caída del feed verificada                                                        | Sin probar        |
| Auditoría del ranking sin diferencias                                                              | Sin probar        |
| Ráfaga de apertura (450 logins desde una IP, 10–20 % de errores): ningún código válido recibe 429  | Sin probar        |
| Ráfaga hostil: de la alerta del 50 % al reingreso de dispositivos nuevos en 5 min o menos (plan B) | Sin probar        |

El simulacro con usuarios reales ya no es criterio de V0.1: pasa al Go/No-Go de V1.0 (Gerente,
2026-12-17).

## 6. Lo que QA necesita de cada agente

Al 2026-12-02. QA no le pide nada directamente a otro agente: cada fila llega al Gerente en un
mensaje `G<n>` y el Gerente la asigna.

| De               | Qué                                                                                                                                                                                                                                                                                     | Para         |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Arquitecto       | Hecho (PR #84, 2026-12-12): override de `cross-spawn` ≥ 7.1.1 (D-30; versión fijada por el Gerente el 2026-12-05, G3 de QA): cierra la crítica y las dos altas (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh y GHSA-w3gc-668g-rf8f, vía `eslint` y `prisma`, solo dev); cubre las dos rutas | R15          |
| Arquitecto       | `typescript-eslint` y `eslint` con `minimatch` ≥ 11.0.10: las dos moderadas ya se cerraron con el PR #84 (11.0.9); queda la baja GHSA-3924-r96c-gp9w, desde el 2026-12-14 (D-30)                                                                                                        | R15          |
| Arquitecto       | Con 0 altas y 0 críticas, agregar `pnpm audit --audit-level high` al CI                                                                                                                                                                                                                 | R15          |
| Arquitecto       | Entorno de staging con datos sintéticos, k6 disponible y respaldos (depende de D-06)                                                                                                                                                                                                    | R7, R11, R16 |
| Arquitecto       | `API_TRUST_PROXY` con la IP o la subred de Caddy en staging y producción                                                                                                                                                                                                                | R17          |
| Arquitecto       | Runbook: alerta sobre el `warn` del 50 % del techo por IP y plan B para subir el techo por variable (G-B)                                                                                                                                                                               | R17          |
| Backend          | Tareas 8 y 9: cierre (8) y ranking (9); las 5 y 7 ya están en `main` (PR #71 para la 7); `GET /leaderboard` del contrato 2.1                                                                                                                                                            | R3, R14      |
| Datos de Mercado | `GET /candles` en `apps/market-data` (QA repite V1–V4 contra la ruta)                                                                                                                                                                                                                   | R4           |
| Datos de Mercado | Escritura de `last:{symbol}` en Redis y umbral de obsolescencia en una sola fuente                                                                                                                                                                                                      | R4, R10      |
| Frontend         | P3 a P8 de `docs/web/plan-v0.1.md` (F5 a F8, integración real y ranking) con los `data-testid` de `docs/qa/data-testid.md`; pestaña "Ranking" en escritorio (D-29)                                                                                                                      | R14          |

Resueltos: Postgres y Redis en el CI, que además falla si un test queda omitido (PR #14); límite
de peticiones en login y órdenes (PR #17); división del ítem de `tests/security/` del checklist
(respuesta del Arquitecto del 2026-11-21, aplicada por QA); DEF-003 corregido por el Backend en el
PR #21 y cerrado por QA; umbral de precio obsoleto por símbolo (`staleAfterMs(symbol)`) y
`MAX_TICK_FUTURE_MS` del contrato en la API y el motor (PR #23); alerta alta de `effect`, cerrada
con el override del PR #30; `limit=` vacío en `GET /candles` usa 500 (PR #26); `stale_price`
hacia afuera y DEF-004 corregidos por el Backend en el PR #34 (Tarea 3), y DEF-004 cerrado por
QA; sesión por cookie, logout, límite de login por dispositivo con techo por IP, tope de G-A,
`coin_device` de 90 días y el `warn` del 50 % (G-B), en el PR #40 (tarea 4), que volteó los 5
`it.fails` de R17; `GET /account` v2 con `accountResponseSchema` (PR #48, tarea 6); contrato 2.1
con ranking, historial y posiciones (PR #46); WS de cuenta (PR #62, tarea 5); `GET /orders` con
cursor y `GET /positions` (PR #67). Falta una prueba de la API que confirme el umbral por
símbolo: las propiedades no lo ven, porque el arnés ya le da al motor el umbral de cada símbolo.

## 7. Decisiones del Gerente

Las ya tomadas están en `docs/decisiones-gerente.md` (por ejemplo D-01 para el redondeo y D-19
para la aprobación del ranking). Siguen abiertas:

1. Sanciones y proceso de descargos del reglamento.
2. Cómo se verifica una persona por cuenta.
3. Fecha y participantes del simulacro general, al menos dos semanas antes del congreso. Es de V1.0
   (Gerente, 2026-12-17) y no frena V0.1.

Resuelto: la excepción de cierre total por menos de 10 USD quedó en D-31.

## 8. Reglas de trabajo de QA

- Los tests son deterministas: feed simulado, reloj controlado y semilla fija.
- Carga y escaneos corren solo en staging. Nunca en producción ni contra terceros.
- No se usan datos personales reales de asistentes.
- QA no modifica código de producto. Demuestra cada defecto con un test que falla.

## 9. Plan de ejecución hasta cerrar la sección de QA del checklist V0.1

Orden aprobado por el Gerente el 2026-11-27:

1. fase 2 en local (pasos 1 a 4);
2. con staging (D-06), el paso 5;
3. el E2E cuando exista el flujo completo (paso 6);
4. al final, Go/No-Go (paso 7). El simulacro pasó a V1.0 (Gerente, 2026-12-17).

Cada paso sigue el flujo de `docs/agents/qa-seguridad.md`: plan, OK del Gerente, implementar,
`pnpm infra:up`, `pnpm test` (0 omitidos), `pnpm lint`, `/code-review` y PR. Una casilla del
checklist se marca solo con su evidencia, en el mismo PR.

### Paso 1 — Cierre de R17 y puesta al día (hecho: PR #64)

- **Objetivo:** dejar el estado de QA alineado con la tarea 4 (PR #40).
- **Archivos:**
  - `docs/qa/plan.md`: R17 cerrado en §3, R12 sin cambios y la señal de G-B en §4.2;
  - `tests/security/api-harness.ts` y `tests/security/README.md`: `sessionHeaders` manda solo la
    cookie `coin_session`;
  - `docs/qa/audit-v0.1.md` y la casilla de audit del checklist.
- **Depende de:** nada. La casilla de audit queda desmarcada hasta el override de D-30.
- **Tests:** A1, DEF-003 y R17 siguen en verde solo con la cookie.
- **Verificación:** `pnpm --filter @coin/qa test` con 52 o más pasando y 0 omitidos;
  `pnpm audit --json` citado con fecha y commit.

### Paso 2 — Sesión: cuenta ajena, vencida o alterada (hecho: PR #69)

- **Objetivo:** la casilla "`tests/security/`: cuenta ajena y sesión vencida o alterada" (R5 y
  R12).
- **Archivo:** `tests/security/session.integration.test.ts`, con su base `coin_qa_session`.
- **Depende de:** nada para los casos HTTP; el login por cookie está en `main` desde el PR #40.
  Los casos del WS de cuenta, de la tarea 5 del Backend en `main` (Gerente, 2026-12-04).
- **Casos:**
  - `GET /account`, `GET /orders` (también con un cursor de B), `GET /positions` y `POST /orders`
    con la cookie de A nunca leen ni mueven la cuenta B (aviso del Gerente: las listas ya existen);
  - sin cookie, token vencido (borde: `expiresAt` igual a `NOW`), contenido cambiado (datos de B
    con la firma de A) y firmado con otro secreto → 401;
  - cookie revocada después de `POST /auth/logout` (204) → 401;
  - solo Bearer, sin cookie → 401;
  - control: cookie válida → 200;
  - WS de cuenta (`/ws/account`, con la tarea 5): cierre 4401 sin cookie, con cookie vencida, con
    cookie revocada, con otro secreto, solo Bearer y después de `POST /auth/logout` con el WS
    abierto; 403 sin cabecera `Origin` o con uno ajeno; el socket de A no recibe los eventos de B;
    control: cookie válida y `Origin` permitido → `account.snapshot`.
- **Fuera de este paso (G2 del Gerente, 2026-12-03):** el 401 sin cookie de `GET /leaderboard`
  espera a que exista la ruta (tarea 9). Una ruta que falta no es un defecto.
- **Nota:** la lista negra usa el `CounterStore` de `TradingRateLimits`, así que el arnés en
  memoria sirve sin Redis.
- **Verificación (2026-12-06):** 17 casos en verde, corriendo solo este archivo. Se rompió una
  regla a la vez en la API, sin subir nada, y cada una puso en rojo al menos un caso: vencimiento
  (en el token y en el temporizador del WS, que lo comprueba aparte), firma, lista negra, Bearer
  aceptado, `GET /orders` sin filtro de cuenta, WS sin `Origin`, eventos a todas las cuentas y
  logout sin cerrar los WS.

### Paso 2b — Propiedades de la orden por monto (prioridad del Gerente, 2026-12-06)

- **Objetivo:** las propiedades de D-09 (tarea 7 del Backend) en `tests/properties/`, sin base.
- **Archivos:** `tests/properties/amount-order.test.ts`; en `engine-harness.ts`, el oráculo
  `amountUnits`, `amountCeilCents`, `applyAmount` y `amountArb`.
- **Cambio sobre el plan aprobado:** el plan pedía `it.fails` (D-21), pero el PR #71 del Backend
  ya estaba en `main` cuando empezó el trabajo (`385d7a4`, 2026-12-08). Con el motor cumpliendo,
  un `it.fails` haría fallar el CI, así que las propiedades van con `it`. La forma final es un
  helper aparte, `executeAmountOrder` (opción B de G4), no `executeMarketOrder` con `amountUsd`.
- **Verificación (2026-12-08):** 7 propiedades en verde (semilla `20270101`, 500 corridas). Se
  rompió una regla a la vez en el motor, sin subir nada, y cada propiedad se puso en rojo al menos
  una vez: cantidad redondeada hacia arriba (P1, P3, P3b, P4a, P4b, P5), compra al `bid` (P1, P3,
  P3b, P4b), venta recortada a la posición (P3, P3b, P4b, P5), cantidad 0 como `below_minimum`
  (P3b, P4a), compra redondeada a la mitad en vez de al techo (P2), venta redondeada al techo en vez de al piso (P2) y sin mínimo de 10 USD (P3b,
  P4b).

### Paso 3 — Idempotencia y concurrencia con Postgres (hecho: rama `test/qa-paso3-concurrencia`)

- **Objetivo:** la casilla "Idempotencia y concurrencia probadas con Postgres" (R6 e invariante 6
  de `docs/engine-rules.md`).
- **Archivo:** `tests/security/orders-concurrency.integration.test.ts`, con su base
  `coin_qa_concurrency`.
- **Depende de:** nada.
- **Casos:**
  - el mismo `clientOrderId` en serie responde 200 con la orden original;
  - 20 peticiones en paralelo con el mismo `clientOrderId` dejan 1 orden, 1 fill y un solo débito;
  - lo mismo desde dos instancias de `buildApp` sobre la misma base;
  - órdenes distintas en paralelo en una cuenta: el saldo cuadra con `ledger_entries`.
- **Verificación:** consultas de conteo en la base y el caso de control.
- **Hecho (rama `test/qa-paso3-concurrencia`, 2026-12-10):** casos C1 a C7 en
  `tests/security/orders-concurrency.integration.test.ts` (base `coin_qa_concurrency`), con dos
  `buildApp` y dos clientes de Prisma. En verde 4 corridas seguidas, solo este archivo. Prueba de
  romper, una regla a la vez y sin subir nada: sin `FOR UPDATE` (C6, C7), sin repetición tras
  `isUniqueViolation` (C1, C2, C3), repetición sin `accountId` (C3) y repetición con 201 (C1, C2,
  C4, C5). Riesgo bajo aceptado (Gerente, 2026-12-10): el mismo `clientOrderId` con otro cuerpo
  devuelve la orden original sin avisar (C5).

### Paso 4 — k6 de ráfagas en local (hecho el 2026-12-18)

- **Objetivo:** la casilla "k6 de ráfagas contra `POST /orders`" y la parte local de D-13.
- **Archivos:**
  - `tests/load/orders-burst.js`;
  - `tests/load/login-burst.js` (450 logins desde una IP, con entre 10 % y 20 % de errores);
  - `tests/load/setup-load.ts` crea 450 cuentas sintéticas en la base propia `coin_qa_load`, con
    los códigos en `coin-qa-load.codes.csv` (ignorado por git; G6: los códigos nunca van en
    `*.cuentas.csv`); `tick-feeder.ts` publica un tick fijo en Redis `/7`;
  - `verify-orders.ts` revisa la base después de la ráfaga, y `cleanup-load.ts` borra la base, Redis
    `/7` y el archivo de códigos al terminar (Gerente, 2026-12-12);
  - `docs/qa/k6-rafagas-local.md` y `tests/load/README.md`.
- **Depende de:** nada. D-30 dividió la casilla en local y staging.
- **Criterios:**
  - p95 de confirmación de orden menor a 200 ms;
  - 0 órdenes duplicadas;
  - 429 solo al pasar de 30 por minuto;
  - ningún código válido recibe 429 en la ráfaga de login.
- **Corrida:** sobre el mismo servidor de Postgres y Redis que usa el Backend. QA pide la ventana
  al Gerente antes de correr (P1, 2026-12-12).
- **Corrida (2026-12-12, ventana del Gerente):** login, duplicados y límite de 30 por minuto pasan;
  el p95 de `POST /orders` no: 1,99 s con 450 cuentas (DEF-005). Detalle en
  `docs/qa/k6-rafagas-local.md`. La casilla local queda sin marcar. Base, Redis `/7` y códigos
  borrados al terminar.
- **Repetición con la API compilada (2026-12-12):** no mejora (p95 de 3,71 s) y aparece DEF-006: 508
  órdenes (4,8 %) responden 500 porque Prisma no inicia la transacción a tiempo.
- **Pausa (Gerente, 2026-12-12):** QA no corre carga mientras el Backend mide y corrige DEF-006
  (`fix/api-pool-ordenes`). Con ese PR fusionado, QA repite `orders-burst.js` y cierra DEF-006 si
  no hay 500. DEF-005 se confirma en staging (paso 5).
- **DEF-006 cerrado (2026-12-12):** con el PR #83, 0 respuestas 500 en la misma ráfaga; el p95
  sigue en 2,56 s (DEF-005, staging).
- **Con el arreglo de DEF-005 (2026-12-18, pedido del Gerente):** PR #116 en `main` (`3ec5b4b`). Dos
  corridas de 450 cuentas: p95 de 14,4 y 16,9 ms, 0 respuestas inesperadas, límite y login como
  antes, base que cuadra; propiedades 29/29. Casilla local marcada. DEF-005 queda por confirmar en
  staging (paso 5).

### Paso 5 — Corridas en staging (espera D-06; 1 a 2 sesiones)

- **Objetivo:** las casillas de staging y los criterios de §5.
- **Corridas:**
  - `ws-market-500.js` con 500 conexiones durante 2 h;
  - ráfagas de órdenes;
  - ráfaga de apertura normal y hostil, con la meta de 5 minutos;
  - OWASP ZAP base.
- **Depende de:**
  - Arquitecto: staging (P9 de `docs/infra/plan-v0.1.md`, con `API_TRUST_PROXY`) y el runbook
    con la alerta del 50 % y el plan B (P7);
  - Gerente: la fecha de D-06.
- **Entregable:** `docs/qa/k6-staging.md`, con las cifras del JSON de k6 (`--summary-export`).

### Paso 6 — E2E con Playwright (hecho)

- **Objetivo:** la casilla "E2E con Playwright del flujo completo, en móvil y escritorio".
- **Archivos:** `tests/e2e/`, siguiendo la guía de `docs/qa/data-testid.md`: los 7 pasos y el caso
  del invitado; en Chromium, a 360×740 y 1280×800.
- **Depende de:**
  - Backend: tareas 5 a 9;
  - Frontend: P3 a P8 de `docs/web/plan-v0.1.md` (F5 a F8, integración real en P7 y ranking en
    P8), y el ranking en escritorio para correr el paso 7 a 1280×800 (G6);
  - Gerente: G3, para instalar `@playwright/test`.

- **Hecho (2026-12-12, plan aprobado por el Gerente):** `tests/e2e/` con los pasos 1 a 6 del flujo,
  el código inválido, el invitado, el monto mínimo (Q9) y la venta parcial, a 360×740 y 1280×800.
  - Entorno propio: base `coin_qa_e2e`, Redis `/8` y puertos 3100, 3101 y 5273. Se borra al
    terminar. Sin aviso (P3).
  - 10 de 10 en verde en dos corridas seguidas.
  - Prueba de romper, con cambios locales en `apps/web` que no se subieron:
    - `position-confirm` con otro nombre: rojo en el paso 5;
    - P&L realizado con 1 de más: rojo en el paso 6;
    - `history-row` sin `data-error-code`: rojo en el caso del mínimo.
  - Depende de que el proxy de Vite lea los puertos de variables de entorno (P1: lo hace el
    Frontend). Se probó con ese mismo cambio, hecho en local.
  - Caída del feed (Q10): ver más abajo.
- **Caída del feed, Q10 (2026-12-18, ventana del Gerente):** `tests/e2e/feed-down.q10.ts` con
  `pnpm e2e:q10` (plan aprobado el 2026-12-13). Casos A (market-data detenido de verdad y vuelto a
  levantar) y B (grabación con 50 s sin precios), en móvil y escritorio: 4 de 4 en verde en 3,2 min
  sobre `main` en `388d876`, y los puertos 3100, 3101 y 5273 libres al terminar.
  - Prueba de romper, con cambios locales en `apps/web` que no se subieron: sin obsoleto por
    desconexión, sin `connection-banner` o sin reconexión dan rojo en A; sin el obsoleto del
    servidor, rojo en B.
  - Una falla forzada a mitad del caso A deja el 3101 libre, sin procesos, PID ni base sobrantes.
  - No corre en el CI. Falta el corte real de red en staging (criterio 5).
- **En el CI (2026-12-17):** el Gerente cambió su P2 del 2026-12-12 ("no en el CI"). El trabajo "E2E
  (Playwright)" corre en cada PR y en `main` (Arquitecto, PR #113; detalle en P8.1 de
  `docs/infra/plan-v0.1.md`). Primera corrida en `main`: verde en `7333e4c`, con los 10 casos.
- **Paso 7 del flujo (2026-12-13, P8 del Frontend en `main`, PR #100):** ranking en vivo (la fila con
  `data-me`, "Tu puesto" y `me` de `GET /leaderboard` coinciden) y los cortes `two_day` y
  `thirty_day` sin foto (404, `ranking-empty` con `not-taken` y sin `ranking-me`, B1).
  - 10 de 10 en verde en tres corridas seguidas sobre `main` en `046c24e`, ya sin cambios locales:
    el proxy lee los puertos (P1, `apps/web/dev-proxy.ts`).
  - Prueba de romper: sin `data-me` en las filas, rojo en el paso 7; `empty` en vez de `not-taken`,
    rojo en el 7b; "Tu puesto" con el puesto + 1, rojo en el paso 7; la web apuntando a la API del puerto 3000, el `globalSetup` se detiene.
  - La guarda del proxy ahora compara `/health` a través de la web con el del E2E, en vez de leer el
    archivo de Vite.
  - Desde el PR #91, con `FEED=mock` market-data no lee velas de Postgres: el `globalSetup` espera 2
    velas de 1 minuto del feed simulado y el cambio a 5m se prueba con la temporalidad elegida. Entre
    el PR #91 y este PR, el E2E de `main` fallaba en el paso 2.

### Paso 7 — Go/No-Go (al final; 1 sesión)

- **Objetivo:** la casilla "Reporte Go/No-Go de V0.1".
- **Entregable:** `docs/qa/go-no-go-v0.1.md`, con cada criterio de §5 y su evidencia.
- **Depende de:** los pasos 1 a 6. El simulacro (G4) ya no cuenta: pasó a V1.0 (Gerente, 2026-12-17).
- **Borrador (2026-12-12, pedido del Gerente):** `docs/qa/go-no-go-v0.1.md`, con lo medido y lo que
  falta. Veredicto provisional: No-Go hasta staging.

**Total estimado: 7,5 a 8,5 sesiones.** Los pasos 1 a 4 (3,5 sesiones) se pueden hacer ya.
