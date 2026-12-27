# Propiedad de la web — V1.0

Fecha: 2026-12-23 · Decisión: D-39 · Custodia este archivo: Arquitecto.

Cada archivo tiene un solo dueño, y solo el dueño lo edita. Si necesitas un cambio en lo de otro, lo
pides por el Gerente. Los tests son del dueño del archivo que prueban. Una carpeta que aún no existe
la crea su dueño en su primer PR.

## Mapa

Las rutas sin prefijo están en `apps/web/src/`. Lo que no aparece aquí es de Frontend Terminal.

| Dueño                  | Rutas                                                                            |
| ---------------------- | -------------------------------------------------------------------------------- |
| Diseño UI              | `index.css` (tokens), `components/ui/`, `assets/`, `i18n/es/ui.ts`               |
| Diseño UI              | `docs/web/design/`, `docs/web/bocetos/`                                          |
| Gráficas + Indicadores | `features/chart/`, `lib/indicators/`, `lib/drawings/`, `lib/ws/candle-buffer.ts` |
| Gráficas + Indicadores | `stores/chart-store.ts`, `i18n/es/chart.ts`                                      |
| Frontend Terminal      | Todo lo demás de `apps/web/` y de `docs/web/`                                    |
| Arquitecto             | `docs/web/propiedad.md`                                                          |

De Frontend Terminal son, entre otros:

- `app.tsx`: monta los componentes de los otros dos.
- Los archivos sueltos de `components/` (diálogo, pestañas, conexión): llevan textos y lógica de la
  terminal. Lo de `components/ui/` es de Diseño UI.
- `lib/ws/market-feed.ts`: alimenta toda la app, no solo la gráfica.
- `stores/ui-store.ts`: incluye el símbolo activo, que usan todos.
- `i18n/index.ts` (`t()`) e `i18n/es/terminal.ts`.

## Cambios que exigen aviso al Gerente

Otro agente depende de estos nombres. Antes de renombrarlos, quitarlos o cambiar cómo funcionan, el
dueño avisa al Gerente y espera su OK.

| Qué                                                       | Dueño             | Quién depende |
| --------------------------------------------------------- | ----------------- | ------------- |
| `candleBuffer` y `setChartSubscription` (`market-feed`)   | Frontend Terminal | Gráficas      |
| Nombres `--up`, `--down`, `--accent`, `--muted`, `--line` | Diseño UI         | Gráficas      |
| Nombres `--text`, `--raised`, `--surface`                 | Diseño UI         | Gráficas      |
| Nombres `--chart-1` a `--chart-6`                         | Diseño UI         | Gráficas      |

La gráfica lee esos 14 tokens por su nombre (`features/chart/chart-colors.ts`). Cambiar su valor
no exige aviso; cambiar su nombre, sí.

## Textos

- Cada dueño escribe en su archivo de `i18n/es/`. Todos los componentes usan el mismo `t()`.
- Una clave vive en un solo archivo: si se repite, falla `i18n/index.test.ts`.
