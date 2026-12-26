# Indicadores: definición y valores de referencia

- Responsable: Agente QA + Seguridad. Decisión: D-40. Fecha: 2026-12-25.
- Para: Gráficas + Indicadores, que programa los indicadores de `apps/web`.

Dos programas pueden calcular el mismo indicador con reglas apenas distintas: los dos parecen
correctos y dan números diferentes. Aquí queda una sola regla por indicador y los valores contra los
que se compara.

## Fuente

[TA-Lib 0.8.4](https://github.com/TA-Lib/ta-lib/tree/v0.8.4/website/src/.vuepress/public/functions),
con licencia BSD de 3 cláusulas. Son nueve archivos CSV en `tests/indicators/fixtures/ta-lib-0.8.4/`,
copiados sin cambios y con su `LICENSE`. Todos traen la misma serie de entrada, IBM, 252 velas diarias
del 1999-01-04 al 1999-12-31, y los resultados de un indicador.

QA programó cada indicador aparte, desde su definición y sin código de terceros
(`tests/indicators/control.ts`). Coincide con los 3.169 valores publicados: 2.955 números, con una
diferencia máxima de 5,4e-13, y 214 estados de Squeeze.

## Definiciones

N es el período. Las velas se cuentan desde 1. Antes de la primera vela con valor va `null`, nunca 0
ni `NaN`.

| Indicador        | Parámetros  | Cómo se calcula                                                                                         | Primera vela con valor            |
| ---------------- | ----------- | ------------------------------------------------------------------------------------------------------- | --------------------------------- |
| SMA              | 30          | Promedio simple de los últimos N cierres.                                                               | N = 30                            |
| EMA              | 30          | Empieza con la SMA de los primeros N cierres. Después avanza 2/(N + 1) de la distancia hasta el cierre. | N = 30                            |
| Bollinger        | 20, 2       | SMA más y menos 2 desviaciones. La desviación se divide entre N, no entre N − 1.                        | N = 20                            |
| RSI              | 14          | 100 × subidas / (subidas + bajadas), con suavizado de Wilder que empieza con los primeros N cambios.    | N + 1 = 15                        |
| MACD             | 12, 26, 9   | EMA rápida menos EMA lenta. La señal es la EMA 9 de esa línea y el histograma, la línea menos la señal. | lenta + señal − 1 = 34            |
| ADX              | 14          | Ver abajo.                                                                                              | N + 1 = 15 los DI; 2N = 28 el ADX |
| Squeeze Momentum | 20, 2 y 1,5 | Ver abajo.                                                                                              | 2N − 1 = 39                       |
| Volumen          | —           | No se calcula: es el de la vela.                                                                        | 1                                 |

**MACD.** Las dos EMA empiezan en la misma vela, la 26. La rápida arranca ahí con el promedio de los 12
cierres que terminan en esa vela, no con los 12 primeros de la serie. Las tres líneas se publican desde
que hay señal. Si la rápida viene más larga que la lenta, se intercambian
([MACD](https://github.com/TA-Lib/ta-lib/blob/v0.8.4/src/ta_func/ta_MACD.c)).

**ADX.** En cada vela, desde la segunda:

- Hacia arriba cuenta lo que el máximo supera al anterior; hacia abajo, lo que el mínimo baja del
  anterior. Solo vale el mayor de los dos. Si empatan, ninguno.
- El rango verdadero incluye el salto desde el cierre anterior.
- Las tres cosas se suman con el suavizado de Wilder: empieza con la suma de los primeros N − 1
  movimientos, y cada vela nueva descuenta 1/N y agrega lo suyo.
- +DI = 100 × arriba / rango, −DI = 100 × abajo / rango y DX = 100 × |+DI − −DI| / (+DI + −DI). El ADX
  empieza con el promedio de los primeros N valores de DX y sigue con el suavizado de Wilder.

**Squeeze Momentum** da dos cosas:

- **Momentum.** En cada vela se mide la distancia entre el cierre y el centro del canal. El centro es
  el promedio entre la SMA 20 y el punto medio entre el máximo y el mínimo de 20 velas. El valor es la
  recta de mínimos cuadrados de las últimas 20 distancias, leída en la última vela.
- **Compresión.** Hay compresión si Bollinger 20/2 cabe dentro de Keltner 20/1,5, sin tocarlo.
  Keltner usa el promedio simple del rango verdadero.

**Valores del 1999-12-31**, para una revisión rápida:

| Indicador        | Valor                                                        | Archivo                                  |
| ---------------- | ------------------------------------------------------------ | ---------------------------------------- |
| SMA              | 108,42366667                                                 | `sma.csv`                                |
| EMA              | 107,85795477                                                 | `ema.csv`                                |
| Bollinger        | 116,59999171 (arriba), 110,57 (media) y 104,54000829 (abajo) | `bbands.csv`                             |
| RSI              | 49,63210207                                                  | `rsi.csv`                                |
| MACD             | 0,90400930, señal 1,40459423 e histograma −0,50058493        | `macd.csv`                               |
| ADX              | 15,52605835, con +DI 20,99955114 y −DI 21,19882336           | `adx.csv`, `plus_di.csv`, `minus_di.csv` |
| Squeeze Momentum | −5,85727143, sin compresión                                  | `sqzmom.csv`                             |

**Si el precio no se mueve nada, ni dentro de la vela:** SMA y EMA iguales al precio, bandas sin ancho,
RSI en 50, MACD, +DI, −DI, ADX y momentum en 0, y sin compresión. Sale del código de TA-Lib 0.8.4
([RSI](https://github.com/TA-Lib/ta-lib/blob/v0.8.4/src/ta_func/ta_RSI.c),
[ADX](https://github.com/TA-Lib/ta-lib/blob/v0.8.4/src/ta_func/ta_ADX.c),
[Squeeze](https://github.com/TA-Lib/ta-lib/blob/v0.8.4/src/ta_func/ta_SQZMOM.c)): los CSV no traen
ese caso.

## Variantes que no son la oficial

También circulan y también parecen correctas. Esta es su diferencia máxima con TA-Lib en la misma serie:

| Variante                                        | Diferencia máxima                   |
| ----------------------------------------------- | ----------------------------------- |
| EMA que empieza con el primer cierre            | 1,49                                |
| Bollinger con la desviación entre N − 1         | 0,52                                |
| MACD con cada EMA desde su propia primera vela  | 0,21 en la línea y 0,45 en la señal |
| ADX que empieza con 14 movimientos en vez de 13 | 0,45                                |
| Squeeze con Bollinger 1,5 en vez de 2           | Otro estado en 29 de 214 velas      |

La última es un error conocido del
[Squeeze original de LazyBear](https://www.tradingview.com/script/nqQ1DT5a-Squeeze-Momentum-Indicator-LazyBear/)
(2014). Su autor avisa en la página que lo corrigió, pero el código visible todavía lo trae. Esa página
no declara licencia: el indicador se programa desde la fórmula de arriba y no se copia su código.

## Volumen

Una vela grande suma lo mismo que sus minutos. QA lo comprobó en Binance, el 2026-12-01 de 00:00 a
04:00 UTC: las velas de 1 minuto suman igual que las de 5m, 1h y 4h en BTCUSDT (5.387,646) y en el
contrato de futuros AAPLUSDT (33.663,96). El volumen de una acción es el de su contrato en Binance, no
el de la bolsa.

## Cómo compararse

Las rutas son para un test en `apps/web/src/lib/indicators/`.

**Leer los valores.** Trae las 252 velas y cada columna de resultados, con `null` al principio. La vela es
la del contrato (`Candle`), sin `symbol` ni `interval`:

```ts
import { expectLines } from '../../../../../tests/indicators/checks.js';
import { readTaLib } from '../../../../../tests/indicators/ta-lib.js';

const { candles, output } = readTaLib('rsi');
expectLines({ rsi: miRsi(candles, 14) }, { rsi: output('outReal') });
```

`expectLines` compara vela por vela y, si algo no coincide, dice en cuál.

**Correr las mismas pruebas que QA.** Cada función recibe un nombre y quién calcula:

```ts
import { checkRsi } from '../../../../../tests/indicators/checks.js';

checkRsi('web', (candles, { period }) => ({ rsi: miRsi(candles, period) }));
```

| Función          | Parámetros                   | Líneas que devuelve                                   |
| ---------------- | ---------------------------- | ----------------------------------------------------- |
| `checkSma`       | `period`                     | `sma`                                                 |
| `checkEma`       | `period`                     | `ema`                                                 |
| `checkBollinger` | `period`, `width`            | `upper`, `middle`, `lower`                            |
| `checkRsi`       | `period`                     | `rsi`                                                 |
| `checkMacd`      | `fast`, `slow`, `signal`     | `macd`, `signal`, `histogram`                         |
| `checkAdx`       | `period`                     | `adx`, `plusDi`, `minusDi`                            |
| `checkSqueeze`   | `period`, `bands`, `channel` | `momentum` y `on` (1 en compresión, 0 sin compresión) |

Cada línea tiene un valor por vela. Lo que revisan:

- un ejemplo corto hecho a mano;
- los valores de TA-Lib, con tolerancia de 1e-8;
- una subida o bajada pareja, con precios de hasta 100.000 y períodos de 2 a 40: ahí el resultado
  exacto sale con lápiz y papel;
- los límites: SMA y EMA dentro del rango de los cierres, la media entre sus dos bandas, y RSI, ADX y
  los DI entre 0 y 100;
- `null` al principio y después siempre un número, también con pocas velas;
- una vela nueva no cambia los valores anteriores;
- con precios mil veces más altos o más bajos, el dibujo es el mismo.

**Estado.** QA corre estas pruebas contra las funciones de `apps/web` en `tests/indicators/web.test.ts`, y
agrega cada indicador cuando entra a `main`. SMA, EMA, Bollinger, RSI y MACD coinciden con TA-Lib en sus
2.040 valores (2026-12-26). Faltan ADX, Squeeze y Volumen.

Ahí se revisa además lo que solo hace la web:

- la vela en curso da lo mismo que al cerrarse, y sus precios de paso no dejan rastro;
- con el historial recortado, SMA y Bollinger dan lo mismo que con la serie completa. EMA, RSI y MACD
  quedan vacíos hasta que su arranque pesa menos del 0,1 %, y lo que se ve del RSI y del MACD se aparta de
  la serie completa menos del 1 % de la altura del panel.

## Límites

- TA-Lib publica un solo juego de parámetros por indicador. Los demás se comprueban con el ejemplo a
  mano y la subida pareja.
- Estos valores valen para la serie completa. Con el historial recortado, EMA, RSI, MACD y ADX dependen
  de la vela en que empiezan y se acercan de a poco a los de la serie completa.
- En el MACD, el 0,1 % cuenta el arranque de las dos EMA, no el de la señal. Con medias cortas y una señal
  larga (2, 3 y 50), el de la señal todavía pesa 2,4 % cuando las líneas aparecen. No se nota: en 300 series
  al azar y 12 juegos de parámetros, la diferencia con la serie completa quedó por debajo del 0,3 % de la
  altura del panel en 95 de cada 100, y en la peor fue de 1,1 %.
- De la compresión se revisa si la hay o no, no el momento en que se libera.
