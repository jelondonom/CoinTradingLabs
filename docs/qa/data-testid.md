# Lista de `data-testid` — V0.1 y V1.0

- Estado: **cerrada con el Frontend** el 2026-11-21. Incluye su lista de 16 nombres (Q1) con los 23
  que sumó QA y sus cuatro reglas, los tamaños de pantalla (Q2), sus cinco ajustes (Q3 a Q7) y sus
  tres precisiones (Q8 a Q10), aceptados por QA. El 2026-11-24 se sumaron `login-guest`,
  `ticket-login` y el estado `no-session` de `ticket-status` (tarea F4 del Frontend, aviso del
  Gerente del 2026-11-23), y la regla 5 tomó D-22: son 42 nombres. El 2026-12-03 se sumaron los
  valores de D-29 (`below-minimum` y `sending` en `ticket-status`, `stale` sin conexión), el
  ranking del contrato 2.1 (`isMe` y `me`), el estado `no-rank` de `ranking-me` (G1 del Gerente) y
  `tab-ranking`, propuesto por QA hasta que el Frontend lo aplique. El 2026-12-11, con la tarea F6
  del Frontend (aviso del Gerente del 2026-12-10), `ticket-status` sumó `unavailable` y quitó
  `engine-off`, y se sumaron `position-confirm` y `position-cancel`. El 2026-12-12, con la tarea F7
  del Frontend (aviso del Gerente), se sumó `position-result`, y F7 aplica `history-row`. El 2026-12-13, con la P8 del Frontend (PR #100), se
  sumaron `ranking-cutoff-<corte>` y `ranking-empty`, y `tab-ranking` quedó aplicado. Es la lista que aplica
  `apps/web` y la que usan las pruebas de `tests/e2e/`.
- **V1.0 (interfaz):** el Gerente aprobó el 2026-12-23 los 13 nombres de [Gráfica de la
  V1.0](#gráfica-de-la-v10) y el cambio de la regla 6. El 2026-12-26 aprobó 26 más: 15 de
  [paneles, leyenda y objetos](#paneles-leyenda-y-objetos-de-la-v10) y 11 de la
  [terminal](#terminal-de-la-v10). Cada dueño los aplica con su pieza. Los 48 nombres de V0.1 siguen
  igual; el rediseño no los cambia. El 2026-12-31 aprobó 9 más: 7 de Gráficas para los dibujos,
  `indicator-options-<id>-<n>`, también de Gráficas, y `panel-toggle`, de Frontend. El 2027-01-01 aprobó
  `position-part-<parte>`, de Frontend (G18). En total son 97.
- QA mantiene esta lista; la aplica el dueño de cada pantalla (`docs/web/propiedad.md`). Un nombre, un
  atributo o un valor de `data-state` no se cambia ni se borra sin avisar al Gerente, para que QA
  actualice este archivo.
- Cuándo llegan a la web: los nombres de lo que ya existe, en la tarea F1 del Frontend; el resto, en
  la tarea de cada pantalla.
- Documentos hermanos: [`plan.md`](plan.md) (riesgo R14), [`plan-v1.0.md`](plan-v1.0.md) y
  `docs/checklist-v0.md` (flujo completo).

## Reglas

1. El nombre es `<pantalla>-<elemento>`. En listas, `<pantalla>-row-<clave>`.
2. El símbolo va tal cual está en `SYMBOLS` de `@coin/shared`, en mayúsculas: `symbol-row-BTCUSD`.
   Los intervalos, tal cual `CANDLE_INTERVALS`: `chart-interval-5m`. Así las pruebas arman los
   nombres desde el contrato.
3. Los estados van en `data-state`, con los valores de las tablas de abajo. Nunca solo en el texto:
   el texto cambia con el idioma (`i18n`).
4. Los números llevan `data-value` con el número crudo que mandó el servidor, escrito con
   `String(n)`: sin redondeo, sin separador de miles, sin moneda y con `-` para los negativos (por
   ejemplo `100000`, `99987.65`, `-12.5`). Las pruebas lo leen con `Number()`, nunca como texto. El
   saldo y el P&L realizado salen tal cual del servidor y se comparan exactos con `GET /account`. La
   equity, el P&L no realizado y el P&L de cada posición los recalcula el cliente con cada tick
   (ADR-0004): se comparan con el feed simulado con semilla o con una tolerancia.
5. `data-error-code` lleva el código exacto que mandó el servidor, aunque no esté en el contrato
   (un cuerpo inválido llega como `validation_error`, 400). Sin ese código, el cliente pone uno
   propio, que no es de la API (D-22):
   - `http`: hubo respuesta, pero sin el código del contrato (por ejemplo, un 502 en HTML del
     proxy);
   - `invalid_response`: una respuesta 2xx que no cumple el contrato v2;
   - `network`: no hubo respuesta;
   - una petición cancelada no lleva el atributo.

   Va en `ticket-result`, en `position-result`, en `login-error` y en `history-row` rechazada. En el ingreso, un código
   inválido llega como `unauthorized` (401) y demasiados intentos como `rate_limited` (429).

6. Cada `data-testid` existe **una sola vez en la página, o una vez dentro de cada `chart-cell-<n>`**
   (V1.0). Con una sola gráfica es lo mismo que antes. El Frontend quita en F1 las copias dobles de
   hoy: la cabecera del símbolo (un botón para celular y un texto para escritorio, en `app.tsx`) y
   las pestañas de posiciones e historial (en `app.tsx` y en `positions-panel.tsx`). Los elementos
   de una vista cerrada siguen en el DOM, ocultos: las pruebas abren la vista antes de usarlos.
7. Los botones que ya marcan su estado con `aria-pressed` o `aria-current` lo conservan: las pruebas
   los leen.

## Nombres por pantalla

La columna "Propuso" dice de quién vino el nombre: de la lista del Frontend (Q1), de QA o de las
propuestas de seguimiento del Frontend (Q6, Q7).

### Ingreso

| `data-testid`  | Qué es                                                                                | Atributos         | Propuso                         |
| -------------- | ------------------------------------------------------------------------------------- | ----------------- | ------------------------------- |
| `login-code`   | Campo del código                                                                      | —                 | Frontend                        |
| `login-submit` | Botón "Entrar"                                                                        | —                 | Frontend                        |
| `login-error`  | Mensaje de error del ingreso                                                          | `data-error-code` | Frontend (el atributo es de QA) |
| `login-guest`  | "Ver el mercado sin ingresar": entra como invitado; la elección dura solo esa pestaña | —                 | Frontend (F4)                   |

### Cabecera

| `data-testid`   | Qué es                                    | Atributos    | Propuso |
| --------------- | ----------------------------------------- | ------------ | ------- |
| `header-symbol` | Símbolo elegido; en celular abre la lista | —            | QA      |
| `header-price`  | Precio del símbolo elegido                | `data-value` | QA      |

### Navegación

`nav-*` existe solo en celular (360 px). Las pestañas del panel tienen una sola copia
(`apps/web/src/components/panel-tabs.tsx`): en celular, `tab-trade`, `tab-positions` y
`tab-history`, bajo la gráfica; en escritorio, `tab-positions` y `tab-history`, arriba del panel
inferior. `tab-ranking` va en la barra derecha de escritorio (D-41, #173).

| `data-testid`                                               | Qué es                                       | Atributos                          | Propuso                         |
| ----------------------------------------------------------- | -------------------------------------------- | ---------------------------------- | ------------------------------- |
| `nav-terminal`, `nav-markets`, `nav-ranking`, `nav-account` | Botones de la barra inferior                 | `aria-current="page"` en el activo | QA                              |
| `tab-trade`, `tab-positions`, `tab-history`                 | Pestañas del panel                           | `aria-pressed`                     | QA                              |
| `tab-ranking`                                               | Pestaña "Ranking", solo en escritorio (D-41) | `aria-pressed`                     | QA (aplicada en la P8, PR #100) |

### Símbolos

| `data-testid`             | Qué es                    | Atributos                                                | Propuso                          |
| ------------------------- | ------------------------- | -------------------------------------------------------- | -------------------------------- |
| `symbols-search`          | Buscador de la lista      | —                                                        | QA                               |
| `symbol-row-<símbolo>`    | Fila de un símbolo        | —                                                        | Frontend                         |
| `symbol-price-<símbolo>`  | Precio en la fila         | `data-value`                                             | QA                               |
| `symbol-status-<símbolo>` | Estado del símbolo (D-05) | `data-state`: `live`, `stale`, `no-price`, `unavailable` | Frontend (`data-state` es de QA) |

### Gráfica

| `data-testid`                | Qué es                                                     | Atributos                                                                                                  | Propuso                      |
| ---------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `chart`                      | Contenedor de la gráfica                                   | `data-state`: `building`, `ready` (`ready` = al menos 2 velas); `data-interval` con la temporalidad activa | QA (atributos: Frontend, Q6) |
| `chart-interval-<intervalo>` | Botón de temporalidad: `1m`, `5m`, `15m`, `1h`, `4h`, `1d` | `aria-pressed`                                                                                             | Frontend                     |

### Gráfica de la V1.0

Aprobados por el Gerente el 2026-12-23. Los propuso QA. Ya están en la web (#167 y #180), menos
`layout-<id>`, `chart-cell-<n>` y los de dibujo. Seis de los de dibujo los pidió Gráficas y se aprobaron el
2026-12-31: `drawing-tool-cursor`, `drawings-lock`, `drawings-clear-confirm`, `drawing-name`,
`drawing-price-<n>` y `drawing-settings-apply`.

| `data-testid`                      | Qué es                                                                 | Atributos                                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `chart-type`                       | Selector de velas, línea o área: ya existe, sin nombre                 | —                                                                                         |
| `layout-<id>`                      | Botón de cuántas gráficas se ven: `1`, `2`, `4`                        | `aria-pressed`                                                                            |
| `chart-cell-<n>`                   | Una gráfica con todo lo suyo                                           | `data-symbol`, `data-interval`, `data-active`: `true` en la activa, `false` en las demás  |
| `indicators-open`                  | Botón que abre el selector de indicadores                              | `aria-expanded`                                                                           |
| `indicators-menu`                  | El selector abierto                                                    | —                                                                                         |
| `indicators-option-<id>`           | Un indicador del selector                                              | `aria-pressed`: `true` si la gráfica activa tiene al menos uno                            |
| `indicator-<id>-<n>`               | Un indicador puesto en la gráfica                                      | `data-state`: `ready`, `insufficient`; `data-params`; `data-pane` (`0` = sobre el precio) |
| `indicator-value-<id>-<n>-<serie>` | El valor escrito de una de sus líneas                                  | `data-value`; en Squeeze, también `data-squeeze`: `on`, `off`, `none`                     |
| `indicator-remove-<id>-<n>`        | Botón que lo quita                                                     | —                                                                                         |
| `drawings-toolbar`                 | Barra de dibujo                                                        | —                                                                                         |
| `drawing-tool-<herramienta>`       | Una herramienta                                                        | `aria-pressed`                                                                            |
| `drawing-tool-cursor`              | El cursor: ninguna herramienta puesta                                  | `aria-pressed`: `true` si no hay herramienta puesta                                       |
| `drawings-lock`                    | Candado: con él puesto, los dibujos no se mueven                       | `aria-pressed`: `true` si está puesto                                                     |
| `drawing-delete`                   | Botón que borra el dibujo elegido                                      | —                                                                                         |
| `drawings-clear`                   | Botón que borra todos los dibujos de la gráfica activa; pregunta antes | —                                                                                         |
| `drawings-clear-confirm`           | Botón de esa ventana que confirma el borrado                           | —                                                                                         |
| `drawing-name`                     | Campo del nombre, en el engranaje de un dibujo                         | —                                                                                         |
| `drawing-price-<n>`                | Campo del precio exacto de la punta `<n>`, en el engranaje             | —                                                                                         |
| `drawing-settings-apply`           | Botón que aplica el nombre y los precios                               | —                                                                                         |

`chart` suma `data-drawings`, con la cantidad de dibujos de esa gráfica: una prueba no puede leer lo que
hay dentro del canvas. Para empezar con dibujos hechos, una prueba los guarda en `coin.drawings`
(`localStorage`), una lista por símbolo y con la hora en milisegundos UTC:
`{"BTCUSD":[{"id":1,"tool":"horizontal","points":[{"time":1798700400000,"price":51000}]}]}`. El formato lo
fija `apps/web/src/lib/drawings/`.

- **`<id>` de un indicador:** `sma`, `ema`, `bollinger`, `rsi`, `macd`, `adx`, `squeeze` o `volume`.
- **`<n>`** empieza en 1. En un indicador cuenta los de su mismo tipo dentro de su gráfica: con dos EMA
  hay `indicator-ema-1` e `indicator-ema-2`. `chart-cell-1` existe siempre, también en celular, donde
  solo hay una gráfica.
- **`<herramienta>`:** `trend` (línea de tendencia), `horizontal`, `rectangle` o `fibonacci`.
- **`<n>` de `drawing-price-<n>`** es la punta, desde 1. La horizontal solo tiene `drawing-price-1`.
- **`<serie>`** es el nombre de la línea en el código, tal cual:

| Indicador              | `<serie>`                     |
| ---------------------- | ----------------------------- |
| SMA, EMA, RSI, Volumen | `value`                       |
| Bollinger              | `upper`, `middle`, `lower`    |
| MACD                   | `macd`, `signal`, `histogram` |
| ADX                    | `adx`, `plusDi`, `minusDi`    |
| Squeeze Momentum       | `momentum`                    |

- **`data-params`:** los números del indicador, en el orden en que los declara su código, separados por
  coma y sin espacios. Bollinger 20/2 es `20,2`; MACD, `12,26,9`.
- **`data-state="insufficient"`:** faltan velas y la última todavía no tiene valor. En ese caso
  `indicator-value-…` no lleva `data-value`: nunca un 0 ni un `NaN`.
- **`data-value`** es el valor de la última vela, o el de la vela señalada si el cursor está sobre la
  gráfica. Lo calcula la web: va sin redondear y se compara con tolerancia.
- **`data-squeeze`:** `on` si Bollinger cabe dentro de Keltner (hay compresión), `off` si es más ancho y
  `none` si miden lo mismo, por ejemplo con el precio quieto.
- **Barras:** el selector de indicadores, la barra de dibujo, `chart-type` y `chart-interval-<intervalo>`
  van una vez para toda la página o una vez por gráfica, según el boceto. La regla 6 permite las dos.

### Paneles, leyenda y objetos de la V1.0

Aprobados por el Gerente el 2026-12-26 (QA7). Los propuso QA y los aplica Gráficas + Indicadores.
`objects-add` e `indicator-options-<id>-<n>` los pidió Gráficas y se aprobaron el 2026-12-31. Ya están en la web
(#167, #180, #192 y #199), menos los de dibujo.
`<p>` es el número del panel, el mismo de `data-pane`; `<id>` y `<n>`, los de `indicator-<id>-<n>`.

| `data-testid`                                             | Qué es                                                               | Atributos                             |
| --------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------- |
| `pane-divider-<p>`                                        | Divisor de arriba del panel `<p>`, desde 1                           | `aria-valuenow`: alto del panel, en % |
| `pane-maximize-<p>`                                       | Ampliar un panel                                                     | `aria-pressed`: `true` si está solo   |
| `indicators-legend`                                       | "Indicadores N": pliega la lista de la leyenda                       | `aria-expanded`                       |
| `indicator-options-<id>-<n>`                              | En celular, el nombre de un indicador con panel: abre sus botones    | `aria-expanded`                       |
| `indicator-toggle-<id>-<n>`                               | Ojo de un indicador                                                  | `aria-pressed`: `true` si se ve       |
| `indicator-settings-<id>-<n>`                             | Engranaje de un indicador                                            | `aria-expanded`                       |
| `indicator-param-<parámetro>`                             | Campo de un parámetro, con su nombre en el código: `period`, `fast`… | —                                     |
| `indicator-settings-apply`                                | Botón que aplica los parámetros, si lo hay                           | —                                     |
| `objects-open`                                            | Botón "Indicadores y dibujos", que abre los objetos en celular       | `aria-expanded`                       |
| `objects-tree`                                            | El árbol de objetos                                                  | —                                     |
| `objects-add`                                             | Botón "Agregar indicador" del árbol; abre `indicators-menu`          | `aria-expanded`                       |
| `object-<id>-<n>`                                         | Fila de un indicador en el árbol                                     | `data-pane`                           |
| `object-drawing-<n>`                                      | Fila de un dibujo en el árbol                                        | `data-pane`                           |
| `object-toggle-<id>-<n>`, `object-toggle-drawing-<n>`     | Ojo de esa fila                                                      | `aria-pressed`, como en la leyenda    |
| `object-settings-<id>-<n>`, `object-settings-drawing-<n>` | Engranaje de esa fila                                                | `aria-expanded`, como en la leyenda   |
| `object-remove-<id>-<n>`, `object-remove-drawing-<n>`     | X de esa fila                                                        | —                                     |
| `object-chart-type`                                       | Selector de velas, línea o área del árbol                            | —                                     |

- El árbol tiene sus propios nombres porque repite botones de la leyenda (regla 6).
- Ocultar no es quitar: `indicator-<id>-<n>` sigue en la leyenda. El ojo del árbol y el de la leyenda
  dicen siempre lo mismo.

### Terminal de la V1.0

Aprobados por el Gerente el 2026-12-26, y `panel-toggle`, el 2026-12-31. Los propuso y los aplica Frontend
Terminal, según [el boceto](../web/bocetos/terminal-v2.html); los atributos siguen las reglas 3, 4 y 7. Ya
están todos en la web (#153, #164, #173, #177, #191, #192 y #197).

| `data-testid`               | Qué es                                                        | Atributos                                      |
| --------------------------- | ------------------------------------------------------------- | ---------------------------------------------- |
| `theme-toggle`              | Botón de tema                                                 | `data-state`: el tema puesto, `dark` o `light` |
| `header-change`             | Cambio de 24 h del símbolo elegido                            | `data-value`: el cambio en %                   |
| `symbol-change-<símbolo>`   | Cambio de 24 h en la fila                                     | `data-value`: el cambio en %                   |
| `symbol-favorite-<símbolo>` | Estrella de la fila                                           | `aria-pressed`: `true` si es favorito          |
| `account-rank`              | Puesto propio en el ranking en vivo                           | `data-value`: el puesto                        |
| `account-unrealized-pnl`    | Resultado abierto de la cuenta                                | `data-value`                                   |
| `tab-watchlist`             | Pestaña "Seguimiento" de la barra derecha, solo en escritorio | `aria-pressed`                                 |
| `tab-objects`               | Pestaña "Objetos" de la barra derecha, solo en escritorio     | `aria-pressed`                                 |
| `sidebar-toggle`            | Botón que oculta y muestra la barra derecha                   | `aria-expanded`: `true` si se ve               |
| `chart-expand`              | Ampliar la gráfica entera                                     | `aria-pressed`: `true` si está ampliada        |
| `panel-toggle`              | Pliega el panel de abajo, solo en escritorio                  | `aria-expanded`: `true` si se ve               |
| `ticket-open`               | "Operar": trae el ticket cuando no está a la vista            | —                                              |

- **Tema:** el elegido se guarda en `coin.theme` (`localStorage`) y se pone en el `data-theme` de `<html>`.
  Sin elección es `dark`; el tema del sistema operativo no cuenta.
- **Cambio de 24 h:** lo calcula la web con el precio en vivo y `open24h` de `GET /market/summary`
  (ADR-0007). Va sin redondear y se compara con tolerancia: `0.85` es 0,85 %.
- **Sin dato no hay `data-value`**, nunca un 0: el cambio sin precio o sin `open24h`, y el puesto sin
  respuesta del ranking o con `me = null`. Si el símbolo no tiene precios al día, un aviso puede ocupar el
  lugar de `header-change`.
- **`account-rank`** sale de `me.rank` del ranking en vivo. Dice lo mismo que `ranking-me` solo con el
  corte `live`: en los otros, `ranking-me` muestra el puesto de la foto. El texto `#<puesto>` sigue solo
  en `ranking-me`.
- **`chart-expand`** es el único nombre del botón "Ampliar la gráfica". `chart-maximize`, que venía en
  QA7, era para el mismo botón y no se usa: un elemento lleva un solo nombre.
- **Cambian de lugar, con el mismo nombre:** en celular, `logout` pasa a "Cuenta" y `theme-toggle`, a la
  barra de arriba.

### Ticket

| `data-testid`          | Qué es                                            | Atributos                                                                                          | Propuso                                                                                         |
| ---------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `ticket-amount`        | Campo del monto en USD                            | —                                                                                                  | Frontend                                                                                        |
| `ticket-quick-<monto>` | Botón de monto rápido: hoy `100`, `1000`, `5000`  | `aria-pressed`                                                                                     | QA                                                                                              |
| `ticket-estimate`      | Cantidad estimada                                 | `data-value`                                                                                       | QA                                                                                              |
| `ticket-status`        | Por qué el ticket está o no habilitado            | `data-state`: `ready`, `offline`, `stale`, `unavailable`, `no-session`, `below-minimum`, `sending` | QA (`no-session`: Frontend, F4; `below-minimum` y `sending`: D-29; `unavailable`: Frontend, F6) |
| `ticket-buy`           | Botón "Comprar"                                   | —                                                                                                  | Frontend                                                                                        |
| `ticket-sell`          | Botón "Vender"                                    | —                                                                                                  | Frontend (Q6)                                                                                   |
| `ticket-confirm`       | Botón "Confirmar" de la ventana de confirmación   | —                                                                                                  | Frontend                                                                                        |
| `ticket-cancel`        | Botón "Cancelar" de la ventana de confirmación    | —                                                                                                  | QA                                                                                              |
| `ticket-result`        | Mensaje de resultado de la orden                  | `data-state`: `success`, `error`; `data-error-code`                                                | Frontend (los atributos son de QA)                                                              |
| `ticket-login`         | Enlace "Ingresar" del ticket cuando no hay sesión | —                                                                                                  | Frontend (F4)                                                                                   |

`no-session` (F4): el visitante entró como invitado con `login-guest`. Los botones de orden quedan
deshabilitados con el motivo escrito y `ticket-login` lleva a `/ingreso`.

`below-minimum` (D-29): el monto estimado no llega a `MIN_ORDER_USD`; ver "Monto menor al mínimo"
más abajo. `sending` (D-29): la orden salió y todavía no llega la respuesta.

`unavailable` (F6): el ticket no deja operar el símbolo elegido. `engine-off` sale con F6 (aviso
del Gerente, 2026-12-10). Revisado contra `main` el 2026-12-12 (PR #73): `ticketStatus` devuelve
`unavailable` cuando el símbolo no se puede operar y ya no tiene `engine-off`. `position-confirm`,
`position-cancel` y `position-result` llegan con F7.

### Cuenta

| `data-testid`          | Qué es        | Atributos    | Propuso  |
| ---------------------- | ------------- | ------------ | -------- |
| `account-balance`      | Saldo         | `data-value` | Frontend |
| `account-equity`       | Equity        | `data-value` | Frontend |
| `account-realized-pnl` | P&L realizado | `data-value` | QA       |

### Posiciones

| `data-testid`              | Qué es                                                 | Atributos                                | Propuso        |
| -------------------------- | ------------------------------------------------------ | ---------------------------------------- | -------------- |
| `position-row-<símbolo>`   | Fila de una posición abierta                           | —                                        | Frontend       |
| `position-pnl-<símbolo>`   | P&L de esa posición                                    | `data-value`                             | Frontend       |
| `position-close-<símbolo>` | Botón "Cerrar" de esa posición                         | —                                        | Frontend       |
| `position-confirm`         | Botón "Confirmar" de la ventana que confirma el cierre | —                                        | Frontend (F7)  |
| `position-cancel`          | Botón "Cancelar" de esa ventana                        | —                                        | Frontend (F7)  |
| `position-part-<parte>`    | Cuánto se vende al confirmar: `25`, `50`, `75` o `100` | `aria-pressed`: `true` en la elegida     | Frontend (G18) |
| `position-result`          | Mensaje de resultado del cierre                        | `data-state`; `data-error-code` si falla | Frontend (F7)  |
| `positions-empty`          | Mensaje de "sin posiciones"                            | —                                        | QA             |

`position-result` (F7): el resultado de `POST /positions/:id/close` (D-31), como `ticket-result`
para una orden. Revisado contra `main` el 2026-12-12 (PR #81): `data-state` es `success` o `error`,
igual que `ticket-result`, y `data-error-code` lleva el código crudo cuando falla. El E2E lo lee en el
paso 5.

`position-part-<parte>` (G18, Gerente, 2027-01-01): el porcentaje de la posición, en la franja de "Cerrar". Al
abrir está marcado `position-part-100`, que es "Todo", y siempre hay uno solo marcado. Llega con la corrección de
DEF-020.

### Historial

| `data-testid` | Qué es                                      | Atributos                                                                            | Propuso |
| ------------- | ------------------------------------------- | ------------------------------------------------------------------------------------ | ------- |
| `history-row` | Una fila por orden, la más reciente primero | `data-order-id`; `data-state`: `filled`, `rejected`; `data-error-code` si se rechazó | QA      |

F7 aplica `history-row` con `data-order-id`, `data-state` y, en una fila rechazada, `data-error-code`
con el `rejectReason` tal cual. Revisado contra `main` el 2026-12-12 (PR #81); el E2E lo lee en el
caso del monto mínimo.

`data-order-id` lleva `Order.id`, el UUID que asigna el servidor (Q8): siempre existe, mientras que
`clientOrderId` puede venir `null` en órdenes anteriores al contrato v2. El historial solo muestra
órdenes guardadas; un rechazo sin orden guardada (422, por ejemplo una cantidad que no cabe en la
base) no aparece en el historial: se ve en `ticket-result`.

### Ranking

| `data-testid`            | Qué es                                                                      | Atributos                                                                           | Propuso                                             |
| ------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------- |
| `ranking-row-<puesto>`   | Fila del ranking (`ranking-row-1`)                                          | `data-me="true"` si la fila trae `isMe`                                             | QA (atributo: Frontend, Q7)                         |
| `ranking-me`             | Fila aparte, fija, con el puesto del usuario ("Tu puesto")                  | `data-state="no-rank"` si `me` es `null`                                            | QA (forma: Frontend, Q7; `no-rank`: G1 del Gerente) |
| `ranking-cutoff-<corte>` | Botón del corte: `live`, `two_day`, `thirty_day` (los nombres del contrato) | `aria-pressed`                                                                      | Frontend (P8)                                       |
| `ranking-empty`          | Caja sin lista                                                              | `data-state`: `not-taken` (404, foto aún no tomada), `empty` (lista vacía), `error` | Frontend (P8)                                       |

Una fila no puede tener dos `data-testid`: por eso la del usuario dentro de la tabla se marca con
`data-me="true"` y `ranking-me` es una fila aparte.

Los datos salen de `GET /leaderboard` (contrato 2.1, `leaderboardResponseSchema`):

- `ranking-row-<puesto>` es cada fila de `rows` (el top 50), con `<puesto>` igual a `rank`;
  `data-me="true"` sale de `isMe`.
- `ranking-me` sale de `me`, esté o no en el top. Si `me` está en el top, el contrato exige que sea
  igual a su fila de `rows` (P4.1).
- Con `me = null` (la cuenta no tiene puesto en ese corte), `ranking-me` sigue en el DOM con
  `data-state="no-rank"` y un texto que lo dice (G1 del Gerente, 2026-12-03). Con puesto, no lleva
  `data-state`.
- Sin foto del corte (404), no hay lista ni `ranking-me`: sale `ranking-empty` con
  `data-state="not-taken"` (B1 del Gerente, 2026-12-13). No choca con Q7: `no-rank` es para una lista
  que existe y no trae a la cuenta (`me = null`); B1 es para cuando no hay lista. Revisado contra
  `main` el 2026-12-13 (PR #100) y probado en el paso 7 del E2E.

### Conexión y sesión

| `data-testid`       | Qué es                                                 | Atributos                                          | Propuso                          |
| ------------------- | ------------------------------------------------------ | -------------------------------------------------- | -------------------------------- |
| `connection-status` | Pastilla de conexión                                   | `data-state`: `connecting`, `live`, `reconnecting` | Frontend (`data-state` es de QA) |
| `connection-banner` | Aviso de reconexión; solo existe mientras se reconecta | —                                                  | QA                               |
| `logout`            | Botón "Salir" (pruebas de sesión, fase 2)              | —                                                  | QA                               |

Los valores de `connection-status` son exactamente los de `ConnectionStatus` en
`apps/web/src/stores/market-store.ts`.

## Flujo completo: guía del E2E

El flujo del checklist, paso a paso, con los nombres que usa cada uno. En celular, la prueba cambia
de vista con `nav-*` y `tab-*` antes de cada paso.

| Paso                                             | Qué hace la prueba                                                                                                   | Nombres                                                                                                                                |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Entrar con el código                          | Escribe el código y entra. Si falla, lee el motivo                                                                   | `login-code`, `login-submit`, `login-error`                                                                                            |
| 2. Ver la gráfica con historial y precio en vivo | Elige el símbolo, espera la gráfica lista y la conexión en vivo, cambia de temporalidad y ve que el precio cambia    | `header-symbol` o `symbols-search`, `symbol-row-<símbolo>`, `chart`, `chart-interval-<intervalo>`, `connection-status`, `header-price` |
| 3. Comprar por monto                             | Pone el monto, compara la estimación, confirma y lee el resultado. Caso de error: menos de 10 USD da `below_minimum` | `ticket-amount` o `ticket-quick-<monto>`, `ticket-estimate`, `ticket-status`, `ticket-buy`, `ticket-confirm`, `ticket-result`          |
| 4. Ver la posición con P&L vivo                  | Encuentra la posición y ve cambiar su P&L                                                                            | `position-row-<símbolo>`, `position-pnl-<símbolo>`                                                                                     |
| 5. Cerrar                                        | Cierra la posición y ve que desaparece y que queda en el historial                                                   | `position-close-<símbolo>`, `position-confirm`, `position-result`, `positions-empty`, `history-row`                                    |
| 6. Saldo y P&L realizado                         | Compara saldo, equity y P&L realizado con `GET /account`                                                             | `account-balance`, `account-equity`, `account-realized-pnl`                                                                            |
| 7. Aparecer en el ranking                        | Abre el ranking (`nav-ranking` en celular, `tab-ranking` en escritorio) y encuentra su fila                          | `ranking-me`, `ranking-row-<puesto>` con `data-me="true"`                                                                              |

La venta parcial (`ticket-sell`) es un caso aparte del flujo (`docs/qa/plan.md` §4.4). También el
invitado: entra con `login-guest`, ve la gráfica y el precio en vivo, encuentra `ticket-status` con
`data-state="no-session"` y los botones de orden deshabilitados, y con `ticket-login` llega al
ingreso.

**Monto menor al mínimo (Q9).** Lo decide la tarea F6 del Frontend:

- Si el ticket bloquea en el cliente una compra que no llega a 10 USD (`MIN_ORDER_USD` de
  `@coin/shared`, sin copias), la prueba lee `ticket-status` con `data-state="below-minimum"` y el
  botón deshabilitado. El rechazo del servidor se prueba entonces directo contra la API.
- El bloqueo conviene calcularlo con el monto estimado, no con el monto escrito: el servidor redondea
  la cantidad hacia abajo (D-09), así que 10 USD de BTCUSD a 60.010 compran 0,00016 BTC, que cuestan
  9,61 USD, y el servidor responde `below_minimum`.
- Como el precio puede moverse entre la estimación y la orden, la prueba conserva siempre el caso del
  servidor: `ticket-result` con `data-error-code="below_minimum"`.

**Si el feed cae (Q10).** Son dos casos distintos:

| Caso                                   | Qué pasa                                                  | Qué lee la prueba                                                                                                                                                                                                                                                                     |
| -------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Se cae el WebSocket de mercado      | El navegador pierde la conexión y reintenta               | `connection-status` con `data-state="reconnecting"`, `connection-banner` visible y `ticket-status` con `data-state="offline"`. Sin conexión, `symbol-status-<símbolo>` pasa a `stale` cuando su último tick supera `staleAfterMs(symbol)` (D-29); antes de eso puede seguir en `live` |
| B. El proveedor deja de mandar precios | La conexión sigue viva y llega `status` con `stale: true` | `symbol-status-<símbolo>` y `ticket-status` con `data-state="stale"`; sin `connection-banner`                                                                                                                                                                                         |

## Tamaños de pantalla

| Proyecto de Playwright | Tamaño   | Detalle                                           |
| ---------------------- | -------- | ------------------------------------------------- |
| Celular                | 360×740  | Chromium, pantalla táctil (`hasTouch`)            |
| Escritorio             | 1280×800 | Chromium                                          |
| Celular                | 375×667  | WebKit, el motor de Safari, como un iPhone (QA13) |
| Escritorio             | 1280×800 | WebKit, como una Mac (QA13)                       |

Los de Chromium los acordó el Frontend (Q2) y coinciden con el checklist: "El flujo funciona en celular
(360 px) y en escritorio". Los de WebKit van en un trabajo aparte del CI. El ingreso funciona igual, porque
en `http://localhost` la cookie no es `Secure` (ADR-0004).

Si las pruebas corren contra `vite preview` (puerto 4173), `API_ALLOWED_ORIGINS` de la API tiene que
incluir ese origen.
