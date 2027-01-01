# Plan de QA — V1.0, interfaz

Fecha: 2026-12-25 · Dueño: Agente QA + Seguridad · Fase: interfaz (D-38, D-39). Aprobado por el Gerente
el 2026-12-23.

**Objetivo:** que el rediseño no rompa lo que ya funciona, que los indicadores den el número correcto y
que un cambio visual no buscado se vea en el PR.

## Pasos

| Paso | Qué                                                                   | Depende de                     | Estado                               |
| ---- | --------------------------------------------------------------------- | ------------------------------ | ------------------------------------ |
| 1    | E2E de los nombres sin prueba, cambio de símbolo y reglas de pantalla | Nada                           | Hecho (#133)                         |
| 2    | Este plan y los 13 nombres de la V1.0                                 | Nada                           | Hecho (#142)                         |
| 3    | Valores de TA-Lib 0.8.4 y fórmulas de control (D-40)                  | Nada                           | Hecho (#143)                         |
| 4    | Comparar los indicadores de la web con los de control                 | Paso 3 y cada PR de Gráficas   | Hecho: los ocho, también en pantalla |
| 5    | Capturas en `tests/visual/`                                           | Que el Arquitecto active su V2 | Pendiente                            |

## Lo que el rediseño no puede romper

- **Los 48 nombres de V0.1**, con sus atributos y valores: están en [`data-testid.md`](data-testid.md).
- **Dos textos y una ruta** que lee el E2E: `BTCUSD` dentro de `header-symbol`, `#<puesto>` solo dentro
  de `ranking-me`, y `/ingreso`.
- **`chart-interval-5m` a un toque** a 360 px. Si las temporalidades pasan a un menú, QA agrega ese paso
  antes de que entre el cambio.
- **Las reglas de pantalla**, que ya corren en el CI: ancho, contraste, tamaño para tocar, foco, Esc,
  "Comprar" a la vista y logo de TradingView visible (`tests/e2e/README.md`).

## Paso 4 — Indicadores

Después de cada PR de indicadores, QA corre contra las funciones de la web las mismas pruebas que pasan
sus fórmulas de control, y las deja en el CI (`tests/indicators/web.test.ts`). Revisa además que la vela
en curso dé lo mismo que al cerrarse y que el historial recortado no muestre valores falsos.

En pantalla, `tests/e2e/indicators.spec.ts` compara cada `indicator-value-…` con la fórmula de control en la
última vela y, en tres indicadores, también en la vela que señala el cursor. Usa velas fijas, porque el
feed simulado del E2E no tiene historial.

El volumen no se calcula: se comprueba que una vela grande sume lo mismo que sus minutos.

## Varias gráficas y dibujos

Las pruebas se escriben cuando llegue cada pieza. Por ahora todas las gráficas usan la misma
temporalidad.

| Qué               | Qué se comprueba                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Gráfica activa    | **La gráfica activa, la cabecera y el ticket siempre tienen el mismo símbolo.** Si no, alguien compra lo que no quería         |
| Cambio de gráfica | Siempre hay una sola con `data-active="true"`. Cambiar de gráfica con el ticket abierto no cambia una orden ya en confirmación |
| Temporalidad      | Al cambiarla, cambian todas                                                                                                    |
| Indicadores       | Se ponen, se quitan, se repiten con otros parámetros y siguen ahí al recargar                                                  |
| Dibujos           | `data-drawings` sube al dibujar, baja al borrar y queda en 0 al borrar todos                                                   |
| Celular           | Una sola gráfica y ningún `layout-<id>`                                                                                        |
| Teclado           | El selector de indicadores y la barra de dibujo se usan sin ratón                                                              |

## Stop loss y take profit

Entran en la V1.0 (D-42), con el plan del Backend aprobado el 2026-12-29. Cada posición tiene como máximo un
stop loss (SL) y un take profit (TP), y al dispararse venden toda la posición.

| Qué                       | Qué se comprueba                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Precio contra línea       | El SL se dispara si el `bid` es igual o menor que la línea; el TP, si es igual o mayor. Vende al `bid` que cruzó, no al precio de la línea                  |
| Poner y mover una línea   | Se rechaza una línea ya cruzada, un SL que no queda por debajo del TP, un precio viejo y una posición ajena. Quitarla siempre se puede                      |
| Cierre manual a la vez    | Una sola venta. Gana el primero, y el cierre manual que llega tarde recibe 404 (D-27)                                                                       |
| Compra o venta de parte   | La línea sigue en la posición                                                                                                                               |
| Corte de precios          | Con un precio viejo no se dispara y la línea queda. Al volver, cuenta el precio nuevo                                                                       |
| Reinicio de la API        | Las líneas se cargan otra vez y se comparan con el precio del momento                                                                                       |
| Libro y ranking           | Es una venta normal en el libro, el saldo sigue siendo su suma y cuenta como orden en el desempate (D-25)                                                   |
| Carga                     | 450 disparos juntos: una venta por cuenta y saldos exactos. En local y en staging                                                                           |
| En pantalla, PC y celular | Arrastrar la línea pide confirmación al soltar, y cancelar la devuelve a su lugar. El precio también se puede escribir. En celular, con la gráfica ampliada |

- **Orden:** las propiedades de QA entran antes que el PR del disparo del Backend, con `it.fails` en lo que el
  motor todavía no cumple.
- **Escritas el 2026-12-31**, menos la carga en staging y la pantalla: `tests/properties/protection.test.ts`,
  `tests/security/` y [`tests/protection/`](../../tests/protection/README.md). El disparo queda con `it.fails`.
- **Señales de multicuentas (S1 a S4):** si el precio cruza una línea popular, muchas cuentas venden en el
  mismo segundo sin ponerse de acuerdo. Las cuatro señales miran solo las órdenes que envió una persona; los
  cierres automáticos, que se reconocen por `trigger`, se cuentan aparte. El cambio entra cuando la base
  guarde ese dato.

## Paso 5 — Capturas

Es la V2 de [`docs/infra/plan-v1.0.md`](../infra/plan-v1.0.md), con dos ajustes aprobados por el Gerente:

- **10 capturas más**, que se suman a las 20: menú de indicadores (4), gráfica con Bollinger, RSI y un
  dibujo (4), y cuatro gráficas en escritorio (2).
- **Umbral de color de 0,02.** El de Playwright es 0,2, y con él estos cambios pasan sin verse:

| Cambio de color                      | Con 0,2         | Con 0,02        |
| ------------------------------------ | --------------- | --------------- |
| Ninguno                              | En verde        | En verde        |
| Verde `#0b7a3e` → `#0b8a45`          | No lo ve        | Lo ve en 4 de 4 |
| Gris del texto `#566070` → `#6b7585` | No lo ve        | Lo ve en 4 de 4 |
| Fondo `#f4f5f7` → `#fff7ed`          | No lo ve        | Lo ve en 2 de 4 |
| Verde → naranja `#c2410c`            | Lo ve en 4 de 4 | Lo ve en 4 de 4 |

Medido en local el 2026-12-23, en cuatro capturas. Se confirma en la imagen Docker del CI, de donde salen
las capturas base.

## Reglas para Diseño UI y Gráficas

- Nada encima del logo de TradingView. La librería lo pone en el último panel: con un panel de 30 px de
  alto se tapa en parte, así que el último va más alto.
- Con cuatro gráficas hay cuatro logos, y se ven los cuatro.
- El texto blanco sobre naranja no se lee: da 2,80 sobre `#f97316` y 3,56 sobre `#ea580c`, y hacen falta 4,5.
- El naranja y el rojo de pérdida se parecen en claridad: nunca van juntos sin signo, texto o ícono.

## Decisiones del Gerente (2026-12-23)

| N.º | Decisión                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------- |
| QA1 | Las fórmulas oficiales son las de TA-Lib 0.8.4 (D-40)                                                      |
| QA2 | Los nueve CSV van en el repo, con su licencia BSD al lado                                                  |
| QA3 | Los 13 nombres y la regla de "único dentro de su gráfica"                                                  |
| QA4 | La misma temporalidad en todas las gráficas, por ahora                                                     |
| QA5 | Umbral de 0,02 y 10 capturas más, cuando el Arquitecto active la revisión visual                           |
| QA6 | La web muestra el aviso de licencia de la gráfica. Hecho por Frontend Terminal (#136), en `/licencias.txt` |

## Pendientes

- **Pruebas de los nombres nuevos.** Los que ya están en la web tienen prueba (`tests/e2e/README.md`). Los
  demás se prueban cuando entre su pieza ([`data-testid.md`](data-testid.md)).
- **Tema claro y oscuro.** Lo elige la persona con un botón (#153). Las capturas, como las reglas de
  pantalla, lo ponen con `coin.theme`.
- **Rendimiento.** Gráficas mide su meta en celular: 50 fps con tres indicadores. QA la cita, no la mide.
- **Carga.** Velas y ranking pasan en local con 450 PC ([`k6-lecturas-local.md`](k6-lecturas-local.md)).
  Falta staging, ya con el resumen de mercado: [`plan-staging.md`](plan-staging.md), del 18 al 20 de enero.
- **Personas de verdad.** Piloto el 23 de enero y simulacro el 30: [`plan-simulacro.md`](plan-simulacro.md).
