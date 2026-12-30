# ADR-0008: Contrato 2.3

- Estado: aceptada
- Fecha: 2026-12-29
- Decisión del Gerente: D-42 y el plan del Backend aprobado el 2026-12-29

## Contexto

La V1.0 suma un stop loss y un take profit por posición. Backend, Gráficas, Frontend Terminal y QA
necesitan la misma forma para poner las líneas, dibujarlas y reconocer un cierre automático.

## Decisión

**Solo agrega.** `CONTRACT_VERSION` sigue en 2 (ADR-0002). No hay un tipo de orden nuevo: la línea
vive en la posición y, al dispararse, el servidor crea una venta `market` por toda la posición.

**`PUT /positions/:id/protection`.** Cuerpo `{ stopLoss, takeProfit }`: los dos son obligatorios,
precio o `null`, y siempre viaja el estado completo. `null` quita esa línea. Repetir la petición
deja el mismo resultado; por eso no lleva `clientOrderId`. Responde 200 con la posición.

| Caso                                                                                                     | Respuesta                               |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Línea ya cruzada, stop loss que no queda por debajo del take profit o más decimales que `pricePrecision` | 422 `invalid_protection` (código nuevo) |
| Poner o mover una línea sin precio vigente                                                               | 422 `no_price` o `stale_price`          |
| Posición ajena o ya cerrada (D-27)                                                                       | 404 `not_found`                         |
| Falta un campo, o no es un precio ni `null`                                                              | 400 `validation_error`                  |

Quitar una línea siempre se puede, también sin precio. `invalid_protection` no entra en
`ORDER_REJECT_REASONS`: no rechaza una orden.

**Posición.** `stopLoss` y `takeProfit`: precio o `null`.

**Orden.** `trigger` (`stop_loss`, `take_profit` o `null`) y `triggerPrice` (el precio de la línea,
o `null`). El precio de ejecución sigue en `filledPrice`: es el `bid` del tick que cruzó la línea y,
con un salto, no coincide con ella. Un cierre automático lleva `clientOrderId` en `null`.

**WebSocket de cuenta.** Sin mensajes nuevos. Cambiar una línea envía `position.update`; un disparo
envía lo mismo que un cierre manual.

## Consecuencias

- Si un campo nuevo no viene, vale `null`. La web y la API se pueden desplegar en cualquier orden.
- Los tipos `Position` y `Order` ahora exigen los campos, y la web no compila sin un texto para cada
  código de error. Para no romper `main`, el PR trae solo ese arreglo mínimo en `api` y `web`, como
  en ADR-0004; cada dueño pone lo definitivo.
- Backend: migración, ruta y disparo. Hasta entonces la ruta responde 404 y las líneas son `null`.
- Gráficas y Frontend Terminal: líneas, confirmación y campo de precio. El cliente de API de la web
  hoy solo envía `GET` y `POST`.
- QA: un cierre automático se reconoce por `trigger`, también en las señales S1 a S4.
- Nada cambia en Caddy: `/api/*` ya llega a `api` con cualquier método.
