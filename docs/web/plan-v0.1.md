# Plan del Agente Frontend — V0.1

Actualizado: 2026-12-12 · `main` revisado en `794d6e9` · Resumen en `docs/agents/frontend-ux.md`
(PARTE C).

Fuentes:

- `docs/decisiones-gerente.md` (D-01 a D-32);
- `docs/checklist-v0.md`;
- `docs/qa/data-testid.md`;
- ADR-0004 (contrato v2) y ADR-0005 (contrato 2.1);
- las respuestas de los agentes (tabla al final).

Si este plan choca con `decisiones-gerente.md`, manda `decisiones-gerente.md`.

## Reglas de trabajo para cada tarea

- **Rama y carpeta:** rama `<tipo>/<tarea>` desde `origin/main`, en la carpeta
  `C:\dev\ctl-frontend-<tarea>`. Al fusionar se borran la rama y la carpeta (G4, AGENTS.md).
- **Flujo:**
  1. Boceto en `docs/web/bocetos/`, si hay pantalla nueva, y espera del OK.
  2. `/plan` y OK del Gerente.
  3. Código.
  4. `pnpm test` y `pnpm lint` en la raíz.
  5. Revisión en 360 px y en escritorio.
  6. `/code-review`.
  7. Si todo sale en verde, push sin pedir otro OK.
  8. Entregar en el chat la URL de comparación, el título y el cuerpo del PR con la plantilla. El
     merge lo hace el Gerente.
- **Commits:** separados por tipo: limpieza, estructura, funcionalidad, docs y arreglos de la
  revisión.
- **Checklist:** las casillas de `docs/checklist-v0.md` se marcan en el mismo PR, solo con evidencia
  que se vea en pantalla o en la API real.
- **URLs y build:** URLs relativas (`/api`, `/market`, `/ws/*`) y build estático en `apps/web/dist`.
  Ninguna ruta de pantalla empieza por `/api/`, `/market/` ni `/ws/` (A2).
- **`data-testid`:** la fuente única es `docs/qa/data-testid.md`. Un nombre o un valor de `data-state`
  nuevo se propone al Gerente, que avisa a QA.
- **Dinero:** todo monto visible lleva la moneda escrita, `10,00 USD`, y sale de `formatMoney`.
- **Decisiones entre agentes:** pasan por el Gerente, en un mensaje G<n> con contexto, opciones,
  recomendación y qué bloquea. Nunca se piden cosas directamente a otro agente.

## Hecho (F1–F4)

| #   | Tarea                                                                     | PR  | Merge     | Casillas                                    |
| --- | ------------------------------------------------------------------------- | --- | --------- | ------------------------------------------- |
| F1  | D-15 sin cambiar `vite`, archivos borrados, `data-testid`, una sola copia | #28 | `982e407` | `vite` actualizado; `data-testid` acordados |
| F2  | Cliente de API tipado (`apps/web/src/lib/api/`)                           | #31 | `de42884` | —                                           |
| F3  | Mensajes de error en español; `formatMoney` con `USD`                     | #33 | `1b76839` | — (la base de la casilla de errores)        |
| F4  | `/ingreso`, sesión en el cliente, Salir, ticket sin sesión                | #37 | `4923f3e` | Errores del servidor en español claro       |
| P1  | `checkSession`: cualquier 2xx de `GET /account` es sesión                 | #51 | `72adb17` | Pantalla de ingreso por código (D-04)       |
| P2  | F9: bundle en `index`, `chart` y `react`, ningún chunk mayor a 500 kB     | #53 | `ac9e9ff` | Bundle dividido                             |
| P6  | Estado del símbolo: `marketOpen`, no disponible y sin conexión (D-29)     | #56 | `62004eb` | — (sin marcar hasta M3)                     |
| P6  | Historial de velas por REST y `candleSymbols` solo del símbolo de gráfica | #59 | `0c3b3b1` | Historial de velas (con Binance, PR #58)    |

Detalle técnico de lo hecho:

- **F2:** `ApiResult` con cinco fallas: `api`, `http`, `network` (`offline` o `timeout`, de 15 s),
  `invalid_response` y `aborted`.
  - El tipo de `data` sale del esquema de `@coin/shared`.
  - `onUnauthorized` se dispara una sola vez, y solo para las peticiones de la sesión actual.
- **F3:**
  - `API_ERROR_MESSAGE` es un `Record<ApiErrorCode, MessageKey>`, exhaustivo para `API_ERROR_CODES`.
  - `formatWait` redondea hacia arriba.
  - `errorCodeAttribute` sigue la D-22: el código crudo del servidor, `network`, `http` o
    `invalid_response`.
- **F4:**
  - `checkSession()` al arrancar: solo un 401 es "sin sesión". Sin red queda en `unknown` y reintenta
    con espera de 2 s a 30 s y con el evento `online`.
  - La elección de invitado vive en `sessionStorage`.
  - La regla de redirección está en `redirectFor()`, en `features/auth/session-redirect.ts`.

## Plan de ejecución (orden aprobado por el Gerente el 2026-11-27)

Una sesión es una tarea de plan a PR.

### P1. Arreglo de `checkSession` y verificación de la cookie (D-04) — hecho (2026-12-03)

- **Resultado:** un `invalid_response` con status 2xx abre la sesión con `authenticate(null)` y corta
  los reintentos; `accountId` llega validado con P3. Verificado contra la API real en 360×740 y
  1280×800: login 200 con `coin_session` `HttpOnly; SameSite=Strict; Path=/` (sin `Secure` en
  localhost) e invisible para `document.cookie`; al recargar `GET /api/account` responde 200 y la
  sesión sigue; Salir responde 204, vuelve a `/ingreso` y al recargar `GET /api/account` da 401.
- **Riesgo aceptado:** el 2xx no se valida (decisión del Gerente). Un portal cautivo no puede
  responder 200 en el origen con HTTPS (queda `network`), y `/api` nunca devuelve `index.html` (A2).

Plan original:

- **Objetivo:** que, después de un ingreso real, al recargar la página la sesión siga. El login por
  cookie del Backend ya está en `main` (PR #40, `b1abd56`). Hoy `GET /account` responde una
  `Account` v1 sin `realizedPnl` ni `unrealizedPnl`. El cliente lo rechaza como `invalid_response`,
  y la sesión queda en `unknown` con el aviso de reintento.
- **Cambio:** en `checkSession` (`apps/web/src/features/auth/session.ts`), cualquier 2xx de
  `GET /account` cuenta como sesión válida. Eso incluye un `invalid_response` con `status` 2xx. Los
  datos de la cuenta esperan a P3.
- **Depende de:** nada (decisión del Gerente del 2026-11-27).
- **Tests:** en `session.test.ts`, "un 200 fuera de contrato también es sesión".
- **Verificación:** en el navegador, con la API real:
  1. ingresar con `DEMO1-AAAAA`;
  2. ver la cookie `coin_session` en las herramientas del navegador (es `httpOnly`, así que
     `document.cookie` no la ve);
  3. recargar y seguir dentro;
  4. Salir: el servidor responde 204, se vuelve a `/ingreso`, y al recargar sigue sin sesión.

  Luego marcar "Pantalla de ingreso por código (D-04)".

- **Estimado:** 0,5 sesión.

### P2. F9: dividir el bundle — hecho (2026-12-04)

- **Resultado:** `build.rolldownOptions.output.codeSplitting.groups` con `chart`
  (`lightweight-charts` y `fancy-canvas`) y `react` (`react`, `react-dom` y `scheduler`). Antes, un
  chunk de 524,88 kB; después, `index` 134,68 kB, `chart` 170,28 kB, `react` 218,74 kB y
  `rolldown-runtime` 0,59 kB, sin el aviso de Vite. El total en gzip no cambia (164,24 kB): se gana
  caché entre despliegues si Caddy sirve `/assets/*` con caché larga. Verificado con `vite preview`
  y market-data real en 360×740 y 1280×800.

Plan original:

- **Objetivo:** ningún chunk mayor a 500 kB. Hoy hay uno solo de 523,42 kB.
- **Archivos:** `apps/web/vite.config.ts` y, si conviene, `React.lazy` para `LoginScreen` o para la
  gráfica.
- **Cómo:** separar `lightweight-charts` y `react-dom` con
  `build.rolldownOptions.output.codeSplitting`, como sugiere el aviso de Vite 8 [SIN VERIFICAR: es
  una sugerencia; nadie la probó todavía en el repo]. Sin dependencias nuevas.
- **Depende de:** nada.
- **Verificación:** la salida de `pnpm --filter @coin/web build` sin el aviso de 500 kB, y la app igual
  en 360 px y en escritorio. Marca "Bundle dividido".
- **Estimado:** 0,5 sesión.

### P3. F5: saldo, equity y WS de cuenta — hecho (2026-12-06)

- **Objetivo:**
  - `src/lib/ws/account-socket.ts`: reconexión como `market-socket.ts`, más `account-store`.
  - La barra superior muestra el saldo, la equity y el P&L realizado del servidor
    (`account-balance`, `account-equity`, `account-realized-pnl`, con `data-value`).
- **Reglas:**
  - Un cierre 4401, o un `error` con `unauthorized`, lleva a `/ingreso`.
  - Un 403 en el handshake (por `Origin`) es un problema de conexión, no de sesión (B2).
  - Salir cierra el WS.
- **Depende de:**
  - Backend, tarea 6: `GET /account` que responda `accountResponseSchema`.
  - Backend, tarea 5: `/ws/account` con `account.snapshot` y `account.update`. Hoy responde
    `not_implemented`.
- **Entregable:** casilla "Saldo y equity visibles".
- **Tests:** el socket con uno falso (como `market-socket.test.ts`) y el store.
- **Estimado:** 1 sesión.
- **Resultado (2026-12-06, con el PR #62 en `main`):**
  - `account-socket.ts` (ping, silencio y reconexión como el de mercado; 4401 o `unauthorized`
    detienen y vencen la sesión), `account-store.ts` (solo guarda lo del servidor) y
    `account-feed.ts` (abre con sesión y cierra al salir o al vencer).
  - `GET /account` llena la barra hasta que llega el `account.snapshot`; desde ahí manda el WS.
  - Escritorio: Disponible, Patrimonio y P&L realizado en la barra. 360 px: solo Patrimonio en la
    barra; Disponible y P&L realizado en la pestaña "Cuenta" (`nav-account`). Invitado y sin sesión
    siguen con "Saldo inicial 100.000,00 USD".
  - Patrimonio solo con valores del servidor (el recálculo con el `bid` va en P5). Mientras el WS
    reconecta, las cifras se atenúan y dicen "actualizando" al lector de pantalla.
  - Salir cierra el WS antes de llamar a la API: el 4401 del servidor no se lee como vencimiento.
  - Verificado contra la API real en 360×740 y 1280×800: igual a `GET /account`, cambia en vivo con
    órdenes de prueba, se atenúa con la API caída y vuelve con un snapshot nuevo; un logout desde
    fuera cierra con 4401 y lleva a `/ingreso` con "Tu sesión terminó".

### P4. F6: ticket por monto — hecho (2026-12-11)

- **Objetivo:** `POST /api/orders` con `amountUsd` y confirmación, y el resultado en
  `ticket-result`, con `data-state` y `data-error-code`.
- **Reglas:**
  - `clientOrderId` sale de `crypto.randomUUID()`. **Un reintento tras un tiempo agotado reutiliza el
    mismo `clientOrderId`**: el Backend devuelve 200 y no crea una orden doble.
  - Sin reintentos automáticos: cada intento gasta cupo (30 por minuto y 1.000 por día, B3).
  - Bloqueo en el cliente con el costo estimado contra `MIN_ORDER_USD` (Q9): cantidad redondeada
    hacia abajo a `quantityPrecision`, por el `ask`, con el centavo hacia arriba. Nunca se bloquea la
    venta que cierra toda la posición.
- **Diseño aprobado (2026-12-05):** `docs/web/bocetos/ticket-posiciones-v1.html`.
  - Confirmación en hoja inferior en móvil y en la misma columna del ticket en escritorio.
  - Aviso (no bloqueo) si el costo estimado supera lo disponible; decide `insufficient_funds`.
  - "Vender" desactivado con su motivo sin posición en el símbolo; vender todo va por "Cerrar".
  - Pie según el símbolo (D-33, P2 del 2026-12-10), siempre con "Dinero ficticio de práctica.".
  - Un solo aviso a QA: `ticket-status` (`ready`, `below-minimum`, `sending`, `unavailable`, sin
    `engine-off`) y `position-confirm`/`position-cancel` de P5.
- **Depende de:** Backend, tarea 7 (`amountUsd`, D-09). Hoy la API no lo acepta. Se programa
  cuando esté en `main`; el Gerente avisa con el número de PR.
- **Entregable:** casilla del ticket. Los valores nuevos de `ticket-status` (`below-minimum`,
  `sending`, `ready`…) se proponen al Gerente.
- **Estimado:** 1 sesión.
- **Resultado (2026-12-11, con la tarea 7 en `main`, PR #71):**
  - `order-sender.ts`: el `clientOrderId` se guarda mientras no se sabe si la orden llegó (sin
    respuesta, error sin el cuerpo del contrato, respuesta inválida o 5xx). Reenviar la misma orden
    (símbolo, lado y monto) usa el mismo id; otra orden, o la misma tras una respuesta segura,
    lleva uno nuevo (P1). Nunca dos envíos a la vez.
  - `ticket-status`: `ready`, `sending`, `offline`, `no-session`, `stale` (también sin ningún
    precio), `unavailable` y `below-minimum`. Ya no hay `engine-off`. Sesión sin comprobar =
    `offline`.
  - Confirmación: hoja modal en 360 px (Esc, "Cancelar" o tocar fuera cierran; Tab no sale) y la
    columna del ticket en escritorio, con precio y estimación vivos. Mientras está abierta en
    escritorio no hay `ticket-status`. Enter sostenido no confirma.
  - `ticket-result`: ejecutada (cantidad, precio y lo gastado o recibido con el centavo del motor),
    rechazada (motivo y código crudo), 422, 429 con la espera y "No supimos si la orden llegó"
    con "Reintentar". Un éxito se borra a los 6 s; un error, al cambiar algo.
  - Verificado contra la API real en 360×740 y 1280×800: compra de 1.000 USD igual a la orden del
    servidor y al saldo; 10 USD da `below-minimum` (costo estimado 9,53 USD); venta mayor que la
    posición da `insufficient_position`; con la API apagada, `data-error-code="http"` y
    "Reintentar" tras encenderla manda el mismo `clientOrderId` y queda una sola orden.

### P5. F7: posiciones con P&L vivo y Cerrar — hecho (2026-12-12)

- **Objetivo:**
  - Filas `position-row-<SÍMBOLO>` y `position-pnl-<SÍMBOLO>`, con el P&L recalculado con el `bid`
    entre ejecuciones (ADR-0004), solo para mostrar.
  - Botón `position-close-<SÍMBOLO>` con confirmación; el mínimo nunca lo bloquea.
  - Historial `history-row`, con `data-order-id` igual a `Order.id`.
- **Diseño aprobado (2026-12-05):** mismo boceto. Tarjetas en móvil y tabla en el panel inferior
  de escritorio; cierre con confirmación (hoja en móvil, pequeña junto a "Cerrar" en escritorio),
  con `position-confirm` y `position-cancel`; historial con "Ver más" (`nextCursor`).
- **Depende de:**
  - Backend, tarea 8: `POST /positions/:id/close` (`closePositionRequestSchema` y `orderSchema`).
  - `GET /positions` y `GET /orders` (con cursor) para cargar al entrar: en `main` (PR #67).
  - Backend, tarea 5: `position.update` y `position.closed`.
- **Entregable:** casilla de posiciones.
- **Estimado:** 1 sesión.
- **Gerente, 2026-12-12:** plan aprobado. P1 A: Patrimonio y "Resultado abierto" se recalculan con
  el precio entre eventos y el servidor los reemplaza en cada `account.update`. P2 A:
  `position-result`. P3 A: el historial dice "Venta"; marcar las ventas de cierre queda para V0.2.
- **Resultado (2026-12-12, con la tarea 8 en `main`, PR #76):**
  - `valuation.ts`: el cálculo del motor (engine-rules §7) con el `bid` vivo. Lo pagado se despeja de
    `marketPrice` y `unrealizedPnl` del servidor; sin tick, valen los del servidor. Patrimonio =
    saldo del servidor + Σ valor de mercado; "Resultado abierto" = suma exacta de las filas.
  - Cierre: confirmación en hoja (360 px) o pequeña junto a "Cerrar" (escritorio), con el bid, lo
    que se recibe (centavo hacia abajo) y el resultado aprox. Nunca la bloquea el mínimo (D-31); sí
    la conexión, la sesión o el precio. Mismo envío seguro de F6 con la posición como clave.
    `position-result` con `data-state` y `data-error-code`; un 404 dice "Esa posición ya no está
    abierta" (D-27).
  - Historial: `GET /api/orders` al abrir la pestaña, "Ver más" con `nextCursor` y las órdenes del
    WS guardadas desde el ingreso (sin hueco aunque sean más de 50).
  - La confirmación del ticket y la del cierre comparten `components/confirm-dialog.tsx`.
  - Verificado contra la API real en 360×740 y 1280×800: filas, total y Patrimonio iguales a
    `GET /account` al centavo; el P&L se mueve con los ticks; cierre de ETHUSD con el saldo +49,90 USD
    igual a "recibiste"; "Ver más" de 50 a 53 sin repetidas y en el orden del servidor; con la API
    apagada, "No supimos si el cierre llegó" y "Reintentar" manda el mismo `clientOrderId` (una
    sola venta); sin conexión al mercado, "Cerrar posición" bloqueado con el motivo.

### P6. F8: estado del símbolo e historial de velas — hecho (estado 2026-12-04, velas 2026-12-05, casilla del estado 2026-12-12)

- **Resultado del estado (G9):** `symbolState` decide, en orden, `no-price`, `stale` del servidor,
  `unavailable` (`marketOpen: false` sin estar obsoleto) y `stale` sin conexión cuando el último
  tick supera `staleAfterMs(symbol)`. La hora de llegada es la del reloj del cliente, y un reloj de
  1 s corre solo sin conexión. El aviso va en su propia línea, debajo del nombre: al lado dejaba el
  símbolo en 4 px en la barra de escritorio (244 px). Verificado con market-data real, en 360×740 y
  1280×800: al apagarlo, a los 33 s hay 29 en `stale` y EURUSD y NGASUSD siguen en `live` (umbral de
  60 s); a los 61 s, los 31 en `stale`; al prenderlo, `live` en 6 a 9 s.
- **Casilla "Estado del símbolo": marcada (2026-12-12),** con M3 en `main` (PR #74). Con
  market-data real (`FEED=live`) y `UPDATE instruments SET tradable = false` en AAPL, en la base
  local, en 360×740 y 1280×800:
  - AAPL pasa a `unavailable` ("No disponible") en la lista en menos de 40 s, y el ticket queda
    en `unavailable` con Comprar y Vender desactivados;
  - a la vez, otros símbolos salen en `no-price` (NFLX y EURUSD sin tick desde el arranque) o en
    `stale` ("Sin datos recientes", MSFT); el resto, `live`;
  - con `tradable = true`, AAPL vuelve a `live` y el ticket a `ready` a los 11,7 s;
  - sin scroll horizontal ni `data-testid` repetidos.
- **Resultado de las velas (2026-12-05):**
  - Al abrir la gráfica o cambiar símbolo o temporalidad, `GET /market/candles` (500 velas). Lo
    que llegó en vivo mientras tanto se conserva; si falla, la gráfica sigue solo en vivo.
  - `subscribe` con `candleSymbols: [símbolo de la gráfica]`; los ticks siguen de los 31.
  - Al reconectar el WebSocket, el historial se pide otra vez tras 0 a 3 s al azar (Gerente).
  - Cambiar solo el tipo (velas, línea, área) no lo vuelve a pedir.
  - Verificado con market-data local en 360×740 y 1280×800: al recargar, 1m y 5m salen `ready`
    con el historial; 1h sigue `building` (una sola vela desde el arranque); la reconexión pide
    otra vez a ~1 s.
- **Casilla "Historial de velas": marcada (2026-12-05).** Con el historial de Binance (PR #58,
  `FEED=live`), 1m, 5m y 1h salen `ready` con 500 velas desde la carga, en 360×740 y 1280×800.
- **Queda para P4:** `ticket-status` con `unavailable`, junto con `ready`, `below-minimum` y
  `sending`, en un solo aviso a QA (Gerente, 2026-12-04).

Plan original:

- **Objetivo:**
  - `symbol-status` con `marketOpen`, más "no disponible" y "sin conexión", que no se queda en `live`
    (Q10).
  - Historial desde `GET /market/candles`, con respaldo en vivo si no responde.
  - Las seis temporalidades habilitadas (G3 revisada).
  - Sin conexión, `stale` si el último tick supera `staleAfterMs(symbol)` (D-29).
  - `candleSymbols` (contrato 2.1) solo cuando el Gerente confirme A11 y exista
    `GET /market/candles`; hasta entonces no se envía y las velas se guardan por `candle.symbol`
    (A14).
- **Depende de:**
  - Datos de Mercado: `GET /candles` (`candlesQuerySchema` y `candlesResponseSchema`; hoy no existe)
    y el historial de Binance de su tarea 4.
  - "No disponible" real: `status` con `marketOpen: false` y `stale: false` desde
    `instruments.tradable` (M3).
- **Entregable:** las casillas "Estado del símbolo" e "Historial de velas", con 1m, 5m y 1h
  verificadas.
- **Estimado:** 1 sesión.

### P7. Integración real y apoyo al E2E de QA — hecho (2026-12-12; 4G medido el 2026-12-13)

- Probar el flujo completo del checklist contra la API y market-data reales, en 360×740 y
  1280×800.
- Si el E2E corre contra `vite preview` (puerto 4173), `API_ALLOWED_ORIGINS` debe incluir ese
  origen (B2).
- Medir con la red lenta del navegador (4G) cuánto tardan en verse la lista y el ticket. Si pasa de
  3 s, proponer `React.lazy` para la gráfica con esa medición como evidencia (Gerente, 2026-12-04).
- **Estimado:** 1 sesión.
- **Resultado (2026-12-12, con F7 en la rama del PR #81 y `FEED=live`):**
  - Flujo completo con clics reales, cuenta de prueba del seed, sin fallas:
    - 1280×800: entrar desde "Salir"; gráfica con historial; 500 USD de SOLUSD; P&L de −0,09 a
      +0,08 con el precio; cerrar con la confirmación junto a "Cerrar".
    - 360×740: 100 USD de LINKUSD con el monto rápido; cerrar con la hoja; historial.
    - Saldo, P&L realizado y Patrimonio iguales a `GET /account` al centavo; lo cobrado y lo
      realizado coinciden con la confirmación. Sin scroll horizontal ni `data-testid` repetidos.
  - `vite preview` (4173): funciona con la sesión y los dos WS si la API arranca con
    `API_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:4173` (B2, para el E2E de QA).
  - Red 4G: el navegador del agente no limita la red, así que es un cálculo y no una medición.
    Con "Slow 4G" de Chrome (150 ms, 1,6 Mbps) y los tamaños en gzip (178 kB de JS y CSS, 12 kB de
    velas, 6 kB del primer mensaje de precios), lista y ticket en unos 2,4 s, sin contar la
    ejecución del JS en un celular lento. No se propone `React.lazy`. Falta confirmarlo con
    DevTools en un Chrome real.
  - **Medición 4G (2026-12-13), Chrome 159 real** (Playwright con `channel: 'chrome'`):
    - Cómo: 360×740 (`isMobile`), sin caché y con la sesión ya iniciada. Red limitada por CDP
      con los valores de DevTools: Fast 4G (165 ms, 9 Mbps × 0,9) y Slow 4G (562,5 ms,
      1,6 Mbps × 0,9).
    - Contra `vite preview` y el `build`, que comprimen con gzip como Caddy en producción.
      API y market-data reales (`FEED=live`). Se bajan 248 kB.
    - Tres corridas por perfil; se da la mediana, contada desde que empieza la navegación:

      | Perfil           | Ticket | Precio | Gráfica lista | Confirmar → resultado |
      | ---------------- | -----: | -----: | ------------: | --------------------: |
      | Fast 4G          | 0,64 s | 0,90 s |        0,93 s |                0,33 s |
      | Slow 4G          | 2,28 s | 3,04 s |        3,36 s |                0,82 s |
      | Slow 4G + CPU 4× | 2,63 s | 3,40 s |        3,72 s |                0,86 s |

    - "Gráfica lista" es `chart` con `data-state="ready"`. La orden es de 100 USD: las 9 dieron
      `ticket-result` `success`. Entre tocar "Comprar" y ver "Confirmar" pasan unos 20 ms; con
      CPU 4×, unos 55 ms.
    - El ticket se ve antes de 3 s incluso con Slow 4G y CPU 4×: no se propone `React.lazy`.
      En celular la lista de símbolos está en "Mercados" y no se ve al cargar. Con Slow 4G la
      gráfica pasa de 3 s (3,4 s), pero `React.lazy` la retrasaría más.
    - Límites: no se comprobó si Chrome limita también el WebSocket de precios. El ingreso con
      código no se midió: se entra con la sesión ya iniciada.
  - Mejora para V0.2: una orden rechazada por el mínimo con 10,00 USD pedidos dice "El monto
    mínimo por orden es 10,00 USD"; confunde, porque lo que cuesta quedó por debajo de 10.

### P8. Ranking — hecho (2026-12-13)

- **Depende de:**
  - Arquitecto: `packages/shared/src/leaderboard.ts` (A1). Ya está en `main` (PR #46, ADR-0005).
  - Backend: el endpoint del ranking (su tarea 9).
- Pestaña "Ranking" en el panel inferior de escritorio (D-29). Pantalla nueva: boceto antes.
- `leaderboardResponseSchema` (A12): `me` para `ranking-me`, `isMe` para `data-me="true"`,
  `returnPct` ya en porcentaje (sin ×100). Un 404 en `two_day` o `thirty_day` es "todavía no hay
  ranking de ese corte", no un error.
- `live` cada 30 s, solo con la vista abierta y la pestaña visible (propuesta; no gasta límites de
  D-13 según el Arquitecto). La decide el Gerente con el Backend.
- Sin datos simulados (G1).
- `ranking-row-<puesto>`, con `data-me="true"` en la fila del usuario, y `ranking-me` como fila
  aparte (Q7).
- **Estimado:** 1 sesión.
- **Respuestas del Gerente (2026-12-12 y 2026-12-13):** un 404 se vuelve a pedir al reabrir, como
  mucho una vez por minuto; testids nuevos `ranking-cutoff-<corte>` (`aria-pressed`) y
  `ranking-empty` (`data-state` `not-taken`, `empty` o `error`); el puesto en la barra de escritorio
  queda para V0.2. Boceto `docs/web/bocetos/ranking-v1.html` aprobado con B1 A (sin foto no hay
  "Tu puesto"), B2 A (2 decimales truncados; 4 del servidor en las filas que coinciden a 2 con una
  vecina) y B3 A (lo último del corte con "Actualizando…" mientras llega lo nuevo).
- **Resultado (2026-12-13, `FEED=live`, cuenta de prueba del seed):**
  - 1280×800: pestaña "Ranking" con el selector a la derecha; las 3 filas y "Tu puesto #3" iguales a
    `GET /api/leaderboard?cutoff=live`, mi fila con "Tú" y `data-me="true"`. Los dos empatados en 0
    muestran 4 decimales (B2).
  - "Día 2" y "Final" responden 404: texto claro con "Ver en vivo", sin "Tu puesto"; reabrir antes
    de un minuto no vuelve a pedir.
  - `live`: un pedido a los 31 s con la vista abierta; ninguno en 40 s con otra pestaña del panel ni
    con la página oculta; al reabrir y al volver a verse, un pedido enseguida.
  - 360×740: sección "Ranking" de la barra con la fila fija de "Tu puesto"; sin pestaña
    `tab-ranking`. En los dos anchos, sin scroll horizontal ni `data-testid` repetidos.
  - Sin sesión: "Ingresa para ver el ranking." y ningún pedido a `/api/leaderboard`.
  - **Foto real (2026-12-13), con orden escrita del Gerente:**
    - Competencia aparte "Prueba de fotos (Frontend)" en la base local de desarrollo: corte del
      día 2 a las 04:55 y fin a las 05:00 (COT).
    - 4 cuentas de prueba importadas con `accounts:import`; sus códigos solo en la carpeta temporal.
      Compraron BTCUSD, ETHUSD y SOLUSD a las 04:29; una no operó.
    - La API estuvo apagada durante los cortes; el respaldo los dio por vencidos
      (`leaderboard_snapshot_expired`). Después, `ranking:snapshot` tomó las dos fotos (4 cuentas)
      y dejó en `audit_log` las filas `source: 'manual'` con la orden.
    - 1280×800 y 360×740, con una de esas cuentas: en "Día 2" y "Final", las 4 filas y "Tu puesto #4"
      son iguales a `GET /api/leaderboard`.
      - "Tomado 04:55" y "Tomado 05:00" salen de `asOf`.
      - Retornos truncados hacia abajo (D-25): −0,1808 se muestra −0,19 % y −0,038, −0,04 %.
      - Sin scroll horizontal ni `data-testid` repetidos.
    - En escritorio el panel es bajo: la fila propia (4.ª) queda bajo "Tu puesto" hasta desplazar
      el panel. No es un defecto: "Tu puesto" la muestra siempre.
    - **Para borrarla:** la competencia, las cuentas y las fotos quedan en la base local, y no hay
      script que las borre. Se van con `docker compose -f infra/docker-compose.yml down -v`, que
      borra toda la base local.

### Revisión de accesibilidad (2026-12-13) — informe; los arreglos van en la sección siguiente

- **Alcance:** ingreso, ticket, cerrar posición y ranking.
  - Primero, revisión del código: etiquetas, roles, foco, orden de tabulación y colores del tema.
  - Después, con la app corriendo contra la API real (`FEED=live`) y la cuenta de prueba del seed:
    - uso solo con teclado (Tab, Shift+Tab, Enter, Esc) a 1280×800 y a 360×740;
    - contraste medido en pantalla, en claro y en oscuro;
    - toques a 360 px.
  - Sin lector de pantalla real (NVDA o VoiceOver): lo que se anuncia se deduce de los roles.
- **Severidad:**
  - Alta: impide completar el flujo.
  - Media: lo hace mucho más difícil a alguien.
  - Baja: molesta o se aleja de la buena práctica.
- **Resultado:** ningún hallazgo Alto. Todo el flujo se completa solo con teclado en los dos anchos.
- **Contraste:** WCAG 2.x. Texto: 4,5:1. Bordes y foco: 3:1.

| ID  | Severidad | Hallazgo                                                                                                                                                                                                                                           | Cómo se vio                          | Dónde                                              |
| --- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------- |
| A1  | Media     | En escritorio no hay enlace para saltar al ticket. El monto es la parada 47 de Tab: antes van Salir, el buscador, 5 filtros, 31 símbolos, 6 temporalidades, el tipo de gráfica y el logo de TradingView (WCAG 2.4.1).                              | Teclado, 1280×800                    | `app.tsx`                                          |
| A10 | Media     | Tras cerrar una posición, el foco pasa al resultado. A los 6 s el resultado se borra y el foco cae al `body`: el siguiente Tab vuelve a "Salir", a unas 57 paradas de donde estaba (WCAG 2.4.3).                                                   | Teclado, 1280×800                    | `positions-view.tsx`                               |
| A2  | Media     | El borde del buscador de símbolos mide 1,42:1 contra la tarjeta, y su fondo 1,09:1: casi no se ve como campo. `--line` da 1,29–1,42:1 en los dos temas (pide 3:1; WCAG 1.4.11).                                                                    | Medido en pantalla y calculado       | `symbol-list.tsx`, `index.css`                     |
| A3  | Media     | Mientras el WS de cuenta reconecta, las cifras se atenúan al 60 %. La etiqueta y el P&L bajan a 2,6–2,9:1 en claro y a 3,0–4,3:1 en oscuro (pide 4,5:1).                                                                                           | Calculado; no se forzó la reconexión | `account-figures.tsx` (`opacity-60`)               |
| A5  | Baja      | Toques de menos de 44 px a 360 px: temporalidades de 40×44 (15m, 43×44); "Salir" de 35×44; "Ingresar" del ticket sin sesión de 44×16, con letra de 12 px; logo de TradingView de 35×19. Lo demás mide 44 px o más, incluido todo el ingreso.       | Medido, 360×740                      | `chart-toolbar.tsx`, `app.tsx`, `order-ticket.tsx` |
| A7  | Baja      | El logo de TradingView es un enlace enfocable (la parada 46) dentro de la gráfica `role="img"`. Su nombre viene solo de `title`, en inglés ("Charting by TradingView"), y abre otra pestaña. La atribución no se quita; se trata de cómo se marca. | Teclado y DOM                        | `price-chart.tsx`                                  |
| A11 | Baja      | "Ver en vivo" (ranking, corte aún no tomado) funciona, pero el botón desaparece y el foco cae al `body`.                                                                                                                                           | Teclado, 1280×800                    | `ranking-view.tsx`                                 |
| A4  | Baja      | Botones con borde `--line` (1,42:1): montos sin elegir, Cancelar, Reintentar, tipo de gráfica y cortes del ranking. Su texto sí se lee, así que se identifican.                                                                                    | Calculado                            | Varios                                             |
| A6  | Baja      | `ticket-status` no es región viva: un cambio de estado (bajo el mínimo, sin conexión) no se anuncia. Sin sesión, Comprar está desactivado, sale del orden de Tab y no se puede enfocar para oír el motivo.                                         | Código y teclado                     | `order-ticket.tsx`                                 |
| A8  | Baja      | La terminal no tiene `h1`; solo "Ranking" y "Cuenta" llevan `h2`. Moverse por encabezados no sirve.                                                                                                                                                | Código                               | `app.tsx`                                          |

- **Descartado:** A9. El campo del monto lleva `outline-none`, pero el anillo de `:focus-visible` sí
  se ve.
- **Lo que está bien (probado en la app):**
  - Ingreso:
    - orden de Tab: código, Entrar, invitado;
    - un código corto muestra el error con `role="alert"`, `aria-invalid` y `aria-describedby`, y
      el foco se queda en el campo.
  - Ticket: con monto rápido, Comprar, Enter y Enter, la orden se ejecuta.
    - La confirmación abre con el foco en "Confirmar".
    - Esc la cierra y el foco vuelve a "Comprar".
    - El resultado se anuncia con `role="status"`.
  - Cerrar posición: con Enter y Enter se cierra; el foco pasa al resultado (luego ver A10).
  - Ranking: pestaña y cortes con Enter, con `aria-pressed` al día.
  - A 360 px, la hoja de confirmación encierra el foco (Tab y Shift+Tab solo van entre Cancelar y
    Confirmar) y lleva `aria-modal="true"`.
  - Anillo de foco visible en todas las paradas.
  - Contraste medido en pantalla, en claro y en oscuro: ningún texto por debajo de AA en la
    terminal, en posiciones (con el P&L rojo) ni en el ranking (con la fila propia).
  - Del código: `lang="es"`, zoom permitido, flechas con `aria-hidden` y signo en el texto,
    `PriceMove` dice "sube" o "baja", y `aria-current` en el símbolo y en la barra inferior.
- **Contraste calculado de los colores del tema:** todos los textos pasan AA en claro y en oscuro.
  - Verde del P&L sobre la tarjeta: 5,43:1 (claro) y 9,81:1 (oscuro).
  - Rojo: 5,62:1 y 6,18:1.
  - Sobre la fila propia del ranking: 4,62:1 el verde y 4,79:1 el rojo, en claro.
  - Comprar (texto sobre verde): 5,43:1 y 9,81:1.
  - Foco (`--accent`): 5,6:1 o más.
  - En claro, el verde y el rojo tienen casi la misma luminosidad (1,04:1). Alguien con daltonismo
    los distingue solo por la flecha y el signo, que están siempre.
- **Datos de prueba:** 2 compras de 100 USD y el cierre de la posición de BTCUSD, en la cuenta
  `DEMO1` de la base local.

### Arreglos de accesibilidad (aprobados por el Gerente el 2026-12-17)

PR de `fix/web-accesibilidad`. Ningún `data-testid` cambió. A7 queda fuera: el logo de TradingView
no se toca.

| ID     | Qué quedó                                                                                                                                                                                  | Comprobado en la app                                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| A1     | "Saltar al ticket", primera parada de Tab en escritorio; solo se ve con el foco.                                                                                                           | El monto queda a 3 pulsaciones (eran 47).                                                                                              |
| A2, A4 | Color `--control` para bordes de campos y botones; los separadores siguen con `--line`.                                                                                                    | Buscador en claro: 3,83:1 contra la tarjeta y 3,51:1 contra el campo. Calculado: 3,26:1 o más sobre los tres fondos, en los dos temas. |
| A3     | Al reconectar, `◌` antes de la etiqueta (P1 A); las cifras no se atenúan.                                                                                                                  | Etiqueta a 6,36:1 en claro. Se simuló el estado, no se cortó el WS.                                                                    |
| A5     | Temporalidades, "Salir" e "Ingresar" del ticket a 44×44 o más.                                                                                                                             | A 360 px, el único menor es el logo de TradingView. La barra y las temporalidades caben en una línea, también con "Reconectando…".     |
| A6     | Región viva oculta a la vista, aparte de `ticket-status`: dice el estado, sin cifras.                                                                                                      | El texto cambia al perder la conexión y al volver. Sin lector de pantalla real.                                                        |
| A8     | El nombre de la app es `h1`; un `h2` por sección, oculto a la vista salvo en el ranking de celular.                                                                                        | Test en los dos anchos.                                                                                                                |
| A10    | A los 6 s, si el foco sigue en el resultado del cierre, pasa a la pestaña "Posiciones" (P2 A).                                                                                             | 1280×800 y 360×740.                                                                                                                    |
| A11    | "Ver en vivo" deja el foco en el corte "En vivo".                                                                                                                                          | 1280×800.                                                                                                                              |
| A12    | "Reintentar" perdía el foco en los cuatro sitios (P3 A). Ahora va a: el botón de la orden (ticket), "Cerrar" o el resultado (cierre), la pestaña (historial) y el corte elegido (ranking). | Reproducido antes del arreglo; después, con otra falla y con éxito, 1280×800.                                                          |
| A13    | "Ver más" del historial, que hace de "Reintentar" si la página falla, también lo perdía, y en la última página.                                                                            | 1280×800.                                                                                                                              |

### P9. Cierre de la siguiente sesión

`docs/agents/frontend-ux.md` v1.3, según `docs/agents/PROTOCOLO/frontend-ux.md`.

## Decisiones pendientes del Gerente

Ninguna. G5, G6 y G7 quedaron respondidas por D-29 (tabla de abajo). El siguiente mensaje libre es
el G8.

## Decisiones y respuestas registradas

| ID       | De         | Respuesta                                                                                                                     | Aplica en  |
| -------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------- |
| G1       | Gerente    | El ranking es la última tarea de V0.1, sin datos simulados                                                                    | P8         |
| G2       | Gerente    | D-15 cerrado sin cambiar `vite`, con la salida de `pnpm audit` en el PR                                                       | F1         |
| G3       | Gerente    | Revisada: las seis temporalidades quedan habilitadas                                                                          | P6         |
| G4       | Gerente    | Carpeta `ctl-frontend-<tarea>`, que se borra tras la fusión                                                                   | Todas      |
| A1       | Arquitecto | El contrato del ranking irá en `leaderboard.ts`, sin subir `CONTRACT_VERSION`                                                 | P8         |
| A2       | Arquitecto | Caddy y Vite devuelven `index.html` fuera de `/api`, `/market` y `/ws`                                                        | F4         |
| A3       | Arquitecto | Para un contrato 2.1: `candleSymbols`, cambio del día y ranking                                                               | —          |
| M1–M3    | Datos      | `GET /candles` por hacer; `status` siempre por símbolo; "no disponible" desde `tradable`                                      | P6         |
| B1–B4    | Backend    | Orden de entregas; `API_ALLOWED_ORIGINS`; `Retry-After` en segundos; sesión vencida = 401 y 4401                              | P1–P5      |
| Q1–Q10   | QA         | Lista de `data-testid` y reglas en `docs/qa/data-testid.md`                                                                   | Todas      |
| Q11/D-22 | Gerente    | `data-error-code` `http` e `invalid_response`                                                                                 | F3, P4     |
| F3       | Gerente    | Montos con la moneda escrita, `10,00 USD`                                                                                     | Todas      |
| F4       | Gerente    | Mirar sí, operar no; sin red no es "sin sesión"; invitado en `sessionStorage`; `no-session`, `login-guest` y `ticket-login`   | F4         |
| 11-27    | Gerente    | Orden: P1 y P2 ya; P3 con la tarea 6; P4 a P6 según llegue cada pieza; ranking al final                                       | P1–P8      |
| G5–G7    | Gerente    | D-29: pestaña "Ranking" en escritorio; `ticket-status` `ready`, `below-minimum` y `sending`; sin conexión, `stale`            | P4, P6, P8 |
| A12–A14  | Arquitecto | Contrato 2.1: ranking (`me`, `isMe`, `returnPct` en %), historial con `nextCursor` opaco, `candleSymbols` después de A11      | P5, P6, P8 |
| G8       | Gerente    | P2 ahora; P3 cuando la tarea 5 esté en `main` (el Gerente avisa con el número de PR)                                          | P2, P3     |
| G9       | Gerente    | Estado de P6 ahora; "no disponible" probado con mensajes y casilla sin marcar hasta M3; ignorar avisos de P3 sin número de PR | P3, P6     |
| 12-04    | Gerente    | P2 aprobado: solo dividir; `React.lazy` para la gráfica solo si P7 mide más de 3 s en 4G                                      | P2, P7     |
| 12-05b   | Gerente    | Bocetos F6 y F7 aprobados (P1–P6); cada pantalla se programa con su endpoint en `main`                                        | P4, P5     |
| 12-05    | Gerente    | Velas de P6: historial otra vez al reconectar, tras 0 a 3 s al azar; casilla solo con historial visible                       | P6         |
| 12-10    | Gerente    | F6 aprobado: el monto queda tras ejecutar (id nuevo); pie según el símbolo (D-33); el Gerente avisa a QA                      | P4, P5     |
| 12-06    | Gerente    | P3 aprobado: en 360 px solo Patrimonio en la barra; Patrimonio sin recálculo hasta P5; invitado con "Saldo inicial"           | P3, P5     |
| 12-12    | Gerente    | P7: recorrer el flujo completo contra la API real en 360 px y escritorio, con capturas; fallas como defectos                  | P7         |
| 12-12    | Gerente    | F7 aprobado: Patrimonio y total con el precio vivo; `position-result`; historial dice "Venta"                                 | P5         |
| 12-11    | Gerente    | M3 y tarea 8 en `main`: verificar "no disponible" con datos reales y marcar la casilla; luego F7                              | P5, P6     |
| 12-03    | Gerente    | P1 aprobado; revisión con el navegador integrado; sin `pnpm test` en la raíz para cambios solo de web (lo corre el CI)        | P1         |
