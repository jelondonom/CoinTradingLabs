# tests/e2e/

E2E con Playwright del flujo del participante (paso 6 de QA, D-30). **Corre en el CI** en cada PR y en
`main` (Gerente, 2026-12-17; reemplaza la decisión del 2026-12-12), y también en local. Chromium, a
360×740 (`mobile`) y 1280×800 (`desktop`), con los nombres de `docs/qa/data-testid.md`.

## Qué prueba

| Archivo                | Casos                                                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `flow.spec.ts`         | Los 7 pasos del flujo: entrar, gráfica y precio en vivo, comprar por monto, P&L vivo, cerrar, cuadrar con `GET /account` y ranking |
|                        | Un código que no existe da `login-error` con `unauthorized`                                                                        |
|                        | Pegar el mensaje completo de la invitación también entra (DEF-018)                                                                 |
| `ticket.spec.ts`       | Monto bajo el mínimo: bloqueado en el ticket, rechazado por el servidor (`below_minimum`) y visible en el historial                |
|                        | Venta parcial: la posición queda abierta y más pequeña                                                                             |
|                        | Cancelar una compra o un cierre no envía nada; los montos rápidos escriben el monto                                                |
|                        | Invitado: gráfica y precio en vivo, `no-session`, botones deshabilitados y `ticket-login` lleva al ingreso                         |
|                        | Doble toque en "Confirmar", "50.000" en el monto y comprar antes de la hora (DEF-014, DEF-016 y DEF-017)                           |
|                        | Desde la posición se vende una parte, y lo demás sigue abierto (DEF-020)                                                           |
|                        | Al cerrar, el aviso dice cuánto se ganó o se perdió (DEF-021)                                                                      |
| `connection.spec.ts`   | Una conexión que se muere sin avisar, o una nueva que no contesta: la web cambia a otra en un minuto (DEF-015)                     |
| `symbols.spec.ts`      | Buscar y elegir otro símbolo: la cabecera, la gráfica, el ticket y la orden pasan a él                                             |
| `terminal.spec.ts`     | Barra derecha: cambia de pestaña, se oculta, y "Operar" trae el ticket con el foco del teclado                                     |
|                        | Cambio de 24 h: el precio contra `open24h`, en la cabecera y en las 31 filas; sin resumen no hay número                            |
|                        | Favoritos: suben, siguen al recargar y marcar no cambia el símbolo elegido                                                         |
|                        | "Atrás" desde Ranking vuelve a la terminal, y al recargar siguen el símbolo y la temporalidad (DEF-019)                            |
|                        | El puesto es el de la fila propia del ranking, y el resultado abierto, el de la posición                                           |
| `indicators.spec.ts`   | Los ocho indicadores dicen el número de las fórmulas de control; con el cursor sobre la gráfica, el de esa vela (en tres de ellos) |
|                        | El divisor cambia el alto de los paneles, con teclado y con ratón, y sigue al recargar                                             |
| `screen-rules.spec.ts` | Ancho, contraste, tamaño para tocar, foco, Esc y logo de TradingView en cada pantalla (ver "Reglas de pantalla")                   |
|                        | Lo mismo en la gráfica con indicadores puestos                                                                                     |
|                        | Tema: abre en oscuro, el botón lo cambia, la elección sigue al recargar y el tema del sistema no cuenta                            |
|                        | La muestra de componentes de Diseño UI (`components/ui/muestra.html`), con las mismas reglas: también lo que aún no está en la web |
|                        | Los cinco defectos ya corregidos, DEF-009 a DEF-013, para que no vuelvan (`docs/qa/defectos.md`)                                   |

La caída del feed (Q10) va aparte, en `feed-down.q10.ts` (ver "Caída del feed").

- **Cómo encuentran las pruebas cada elemento:** con los `data-testid` de
  [`docs/qa/data-testid.md`](../../docs/qa/data-testid.md): reglas, nombres por pantalla y el flujo
  paso a paso. El alcance está en `docs/qa/plan.md` (riesgo R14 y paso 6).
- **Tamaños de pantalla:** los dos en Chromium; el celular es táctil. El Arquitecto suma al CI un trabajo
  aparte con WebKit, el motor de Safari: un iPhone de 375×667 y una Mac de 1280×800 (QA13).
- **Velas fijas:** el feed simulado no tiene historial. Las pruebas que necesitan una gráfica llena usan
  `reference-chart.ts`: 120 velas siempre iguales, sin las que llegan en vivo.

## Reglas de pantalla

Lo que ningún cambio de diseño puede romper. `screen-rules.spec.ts` abre cada pantalla en los dos
tamaños y en los dos temas, y mide dentro de la página, sin capturas (`screen-rules.ts`):

| Regla             | Qué exige                                                                          |
| ----------------- | ---------------------------------------------------------------------------------- |
| Ancho             | Nada se sale de los lados. Una fila `overflow-x-auto` sí puede deslizarse          |
| Contraste         | 4,5:1 entre el texto y su fondo, o 3:1 si es grande (WCAG 2.2, AA)                 |
| Tamaño para tocar | 44×44 px en celular, menos el logo de TradingView, que lo mide la librería         |
| A la vista        | El logo de TradingView de cada gráfica y "Comprar": enteros y sin nada encima      |
| Foco              | En cada parada de Tab, un `outline` de 2 px con contraste de 3:1 y sin nada encima |
| Teclado           | Tab llega a los controles principales; Esc cancela y el foco vuelve a su botón     |

- Un fallo dice la pantalla, el tema, el elemento y cuánto midió.
- El tema se pone como lo hace la web al abrir: `coin.theme` en el almacenamiento del navegador y
  `data-theme` en `<html>`. Si la página no cambia de tema, la prueba falla.
- Las animaciones se llevan a su final antes de medir.
- No ven el canvas de la gráfica ni el texto sobre una imagen o un degradado. Eso queda para las capturas
  (V2 de `docs/infra/plan-v1.0.md`).

## En el CI

Es el trabajo "E2E (Playwright)" de `.github/workflows/ci.yml` (Arquitecto, PR #113), con un solo
worker y sin reintentos. Si falla, la corrida guarda 7 días el archivo `e2e-trazas`; se abre así:

```bash
pnpm --filter @coin/qa exec playwright show-trace <ruta de trace.zip>
```

El repo es público y cualquiera puede ver las trazas: las pruebas solo usan cuentas sintéticas. Será
obligatorio para fusionar después de 10 corridas seguidas sin fallos falsos (P8.1 de
`docs/infra/plan-v0.1.md`).

## En Safari (WebKit)

El trabajo "E2E en Safari (WebKit)" del CI corre estos mismos casos con el motor de los iPhone, en uno de
375×667 y en una Mac de 1280×800. Su configuración es `playwright.webkit.config.ts`, del Arquitecto. Al
principio informa sin bloquear; bloquea después de 10 corridas seguidas en verde (Gerente, 2026-12-29).

Al escribir un caso, tres diferencias con Chromium:

- **Safari no le da el foco a un botón al tocarlo.** Un paso de teclado empieza con el teclado:
  `press('Enter')`, no `click()`.
- **La pantalla llega al control enfocado un instante después.** Las reglas de foco lo esperan, hasta un
  segundo.
- **Tab no siempre pasa por los enlaces.** Una parada obligatoria es un botón o un campo.

No es el Safari exacto de un iPhone: eso lo muestra el piloto, con teléfonos de verdad.

En local, baja WebKit una vez y corre su configuración, nunca a la vez que la de Chromium (usan los mismos
puertos y la misma base):

```bash
pnpm --filter @coin/qa exec playwright install webkit
pnpm --filter @coin/qa exec playwright test -c e2e/playwright.webkit.config.ts
```

## Cómo correrlo en local

Una vez por máquina, baja Chromium (unos 150 MB, fuera del repo):

```bash
pnpm --filter @coin/qa exec playwright install chromium
```

Con Postgres y Redis arriba (`pnpm infra:up`):

```bash
pnpm --filter @coin/qa e2e
```

El `globalSetup` arma un entorno propio y lo borra al terminar, aunque una prueba falle:

1. `prepare-e2e.ts`: base `coin_qa_e2e`, una competencia abierta y otra que empieza mañana, una cuenta
   sintética por proyecto y por caso ("QA E2E mobile-flow", sin datos personales) y Redis `/8` vacío.
   Los códigos van a `coin-qa-e2e.codes.csv`, ignorado por git (G6).
2. La API en el puerto 3100, market-data en el 3101 con `FEED=mock` y semilla fija, y la web con
   Vite en el 5273. No choca con `pnpm dev` (3000, 3001 y 5173). Con el feed simulado no hay
   historial de velas (PR #91): el arranque espera hasta tener 2 velas de 1 minuto, hasta un
   minuto y algo.
3. `cleanup-e2e.ts`: borra la base, vacía Redis `/8` y borra los códigos.

Si una corrida se corta a la fuerza, limpia a mano:

```bash
pnpm --filter @coin/api exec tsx ../../tests/e2e/cleanup-e2e.ts
```

**Guarda:** el proxy de Vite (`apps/web/dev-proxy.ts`) lee los puertos de `API_PORT` y
`MARKET_DATA_PORT` (P1, PR del Frontend). Antes de correr las pruebas, el `globalSetup` pide
`/api/health` y `/market/health` a través de la web y comprueba que responden los servidores del
E2E y no los de `pnpm dev`; si no, se detiene.

## Caída del feed (Q10)

`feed-down.q10.ts`, con su propia configuración (P3 del Gerente, 2026-12-13). No corre en el CI ni
con `pnpm e2e`: cada prueba detiene y vuelve a levantar market-data.

| Caso | Qué hace                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | Para market-data de verdad: `connection-banner`, `reconnecting`, ticket `offline` y el símbolo `stale` al pasar su umbral. Lo vuelve a levantar: todo `live` sin recargar |
| B    | market-data sigue vivo con `FEED=replay` y `fixtures/q10-hueco.jsonl` (BTCUSDT 3 s y 50 s de silencio): el símbolo y el ticket `stale` sin aviso de conexión, y vuelven   |

```bash
pnpm --filter @coin/qa e2e:q10
```

- Usa los mismos puertos, base y Redis que `pnpm e2e`: nunca a la vez.
- `q10-setup.ts` arranca la API y la web, sin market-data, y se detiene si el proxy llega a otro
  market-data (el de `pnpm dev`).
- Al terminar o fallar, cada prueba para market-data y espera a que el 3101 quede libre
  (`afterEach`). Si el proceso de la prueba muere, el `globalTeardown` lo para con el PID de
  `coin-qa-e2e-q10-market-data.pid`, en la carpeta temporal.
- El hueco de 50 s tiene que ser mayor que `staleAfterMs('BTCUSD')` (hoy 30 s).

Las trazas y capturas de una prueba que falla quedan en la carpeta temporal del sistema
(`coin-qa-e2e-results`, y `coin-qa-e2e-q10-results` para Q10), fuera del repo.
