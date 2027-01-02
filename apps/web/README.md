# @coin/web

Aplicación React de COIN Trading Labs. La comparten tres agentes: **Diseño UI**,
**Gráficas + Indicadores** y **Frontend Terminal**.

Qué carpeta es de quién, y qué cambios piden aviso, está en `docs/web/propiedad.md` (D-39). Si un
agente necesita un cambio en lo de otro, lo pide por el Gerente; no lo edita directamente.

## Carpetas

| Carpeta                      | Contenido                                                                   |
| ---------------------------- | --------------------------------------------------------------------------- |
| `src/features/chart/`        | Gráfica, temporalidades, indicadores y dibujos.                             |
| `src/features/symbols/`      | Seguimiento: categorías, búsqueda, favoritos y datos de 24 h.               |
| `src/features/order-ticket/` | Ticket por monto, con su confirmación y su resultado.                       |
| `src/features/positions/`    | Posiciones, órdenes e historial.                                            |
| `src/features/leaderboard/`  | Ranking en vivo y puesto propio.                                            |
| `src/features/account/`      | Cifras de la cuenta: en la barra superior y, en celular, en "Cuenta".       |
| `src/features/onboarding/`   | Recorrido guiado y glosario.                                                |
| `src/features/auth/`         | Ingreso.                                                                    |
| `src/components/`            | Componentes de interfaz reutilizables.                                      |
| `src/lib/indicators/`        | Cálculo de indicadores: funciones puras con tests.                          |
| `src/lib/drawings/`          | Cálculo y guardado de los dibujos: funciones puras con tests.               |
| `src/lib/api/`               | Cliente REST del contrato v2 (`/api` y `/market`), tipado por los esquemas. |
| `src/lib/ws/`                | Clientes WebSocket de mercado y de cuenta, con reconexión.                  |
| `src/stores/`                | Estado global; el de la gráfica, en `chart-store.ts`.                       |
| `src/i18n/`                  | Textos de la interfaz: un archivo por dueño en `es/`; español primero.      |
| `src/testing/`               | Ayudas que solo usan los tests.                                             |
| `docs/web/bocetos/` (raíz)   | Bocetos de pantallas que esperan o tienen aprobación.                       |

## Comandos

- `pnpm --filter @coin/web dev`: arranca la app en local.
- `pnpm --filter @coin/web test`: ejecuta los tests.
- `pnpm --filter @coin/web build`: compila para producción.
- `pnpm --filter @coin/web preview`: sirve el build para revisión.

## Proxy local

`dev` (5173) y `preview` (4173) reenvían `/api` y `/ws/account` a la API, y `/market` y
`/ws/market` a market-data (`dev-proxy.ts`). Los puertos salen de `API_PORT` y `MARKET_DATA_PORT`,
las mismas variables que leen los servidores; sin ellas valen 3000 y 3001.

- Se leen del entorno del proceso y del `.env` de la raíz. El entorno del proceso gana: así
  Playwright fija sus puertos aunque exista un `.env`.
- Un valor que no sea un entero de 1 a 65535 detiene Vite con un mensaje que nombra la variable.
- Con `preview` en el E2E, la API también necesita `http://localhost:4173` en
  `API_ALLOWED_ORIGINS`.

## Reglas propias

- Se diseña primero para 360 px de ancho y luego se escala.
- Se entra en oscuro, sin mirar el tema del sistema operativo. El botón de tema guarda la elección en
  `localStorage` (`coin.theme`); al volver, `index.html` la pone en `<html data-theme>` antes de pintar.
- Los favoritos de Seguimiento se guardan solo en el navegador, en `localStorage` (`coin.favorites`): no
  son de la cuenta (G14). El símbolo y la temporalidad elegidos, igual (`coin.symbol` y `coin.interval`).
- En celular, "Atrás" vuelve a la terminal desde otra sección o desde la gráfica ampliada, en vez de salir
  de la app (`lib/use-back-to-terminal.ts`).
- El cliente muestra saldo, P&L y ranking tal como los envía el servidor; no los calcula.
- El cambio de 24 h sí lo calcula la web, para que se mueva con cada precio: el último precio contra
  `open24h` de `GET /market/summary` (ADR-0007). Si falta uno de los dos sale una raya, nunca un 0.
- Lo que el servidor no empuja se pide una vez por minuto, con hasta 5 s al azar para que no pidan todas
  las pantallas a la vez (`lib/refresh-each-minute.ts`): el resumen de 24 h, y el ranking mientras se vea
  el puesto propio.
- En escritorio, la columna derecha lleva el ticket abajo y, encima, una pestaña por cada entrada de
  `SIDE_PANELS` (`app.tsx`). Se puede ocultar para agrandar la gráfica, pero no se guarda: la página
  siempre abre con el ticket a la vista.
- También en escritorio, el panel de abajo se pliega con su botón y queda solo la fila de pestañas; una
  pestaña lo abre. Un cierre que falla abre el panel: su aviso no puede quedar escondido.
- El botón de ampliar deja más lugar a la gráfica (`chartExpanded`, en `ui-store.ts`): en celular, toda la
  pantalla; en escritorio, el lugar del panel de abajo y de la columna derecha. Lo que se oculta sigue en
  el DOM. "Operar" la reduce y lleva al ticket. Ni esto ni el panel plegado se guardan, por lo mismo.
- En celular, la gráfica mide al menos 96 px de alto (`min-h-24`, en `app.tsx`): con menos, el logo de
  TradingView sale cortado. Si no cabe todo, la terminal se desliza. En Posiciones y en Historial, la
  gráfica y la lista se reparten el alto 11 a 14.
- Una orden market nunca envía precio.
- En Posiciones, "Todo" cierra con `POST /positions/:id/close` y no tiene mínimo (D-31). Una parte es una
  venta por monto, `POST /orders`, con el mínimo de cualquier orden; el historial no la marca "Cierre".
- La atribución a TradingView de Lightweight Charts no se quita: ni el logo de la gráfica ni el aviso
  (`app.chartNotice`), que va con el origen del precio en `components/page-notices.tsx`: en escritorio, en
  la línea de abajo; en celular, al final de la terminal.
- El build deja en `/licencias.txt` la licencia de cada librería que entra en los JS (`licenses.ts`). Lo
  ajeno que llegue por CSS o como archivo, por ejemplo una letra, no sale ahí: su licencia se agrega a
  mano.
- Los `data-testid` siguen `docs/qa/data-testid.md`, la lista de QA:
  - cada nombre existe una sola vez en el DOM;
  - los estados van en `data-state`;
  - los números van en `data-value`, escritos con `String(n)` y sin redondeo.
- El plan de trabajo de V0.1 está en `docs/web/plan-v0.1.md`.
