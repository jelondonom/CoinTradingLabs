# Evidencia: reconexión con Binance y historial sin huecos (paso 6)

Prueba del jueves 2026-12-17, de 14:41 a 16:00 (hora de Colombia), con la bolsa de EE. UU. abierta.
Plan aprobado por el Gerente ese día. Todas las horas son de Colombia.

## Resultado

- Tras dos cortes de 2 minutos, el feed volvió solo y los 31 símbolos quedaron con precio vigente.
- El historial quedó sin huecos: **0 velas faltantes y 0 repetidas** en 1m, 5m y 1h, en
  `GET /candles` y en la tabla `candles`.
- **El corte fue con un proxy local, no apagando la red.** La prueba con corte real de red queda
  para staging; su casilla sigue abierta.
- Apareció un defecto que no afectó este resultado (ver "Defecto encontrado").

## Cómo se hizo

- market-data compilado de `main` (`apps/market-data` igual a `e0859c8`), `FEED=live`, puerto 3011
  y base propia `coin_md_test_live`.
- Un proxy local recibe todo el tráfico a Binance (WebSocket y REST), con `NODE_USE_ENV_PROXY` y
  `HTTPS_PROXY`. No se cambió código ni las URL de Binance.
- Redis apuntaba a un puerto cerrado para no mezclar precios con otros agentes. Por eso `/health`
  respondió `degraded`, con `feed` y `database` en `up`.
- El relleno del arranque terminó con 186 series, 0 fallidas y 79 887 velas, en 19,5 s.
- Un cliente del WebSocket de market-data anotó cada `status` y cada hueco de más de 5 s entre
  ticks. Después de cada corte y al final se compararon las velas de la API, la tabla y las
  klines de Binance. El proxy y los scripts no están en el repo (Gerente, P2).

| Corte | Horario       | Qué hace el proxy                                                   |
| ----- | ------------- | ------------------------------------------------------------------- |
| A     | 15:09 a 15:11 | Cierra las conexiones y rechaza las nuevas                          |
| B     | 15:24 a 15:26 | Deja las conexiones abiertas pero mudas; las nuevas no reciben nada |

Los dos cruzan un cambio de vela de 5 minutos.

## Qué se vio

| Comprobación                                                       | Corte A           | Corte B                 |
| ------------------------------------------------------------------ | ----------------- | ----------------------- |
| Detección de la caída                                              | Al instante       | 32,2 s (`sin mensajes`) |
| `stale: true` en 29 símbolos (umbral de 30 s), tras su último tick | 29,8–30,8 s       | 30,0–30,7 s             |
| `stale: true` en EURUSD y NGASUSD (umbral de 60 s)                 | 60,4–60,6 s       | 60,4–60,5 s             |
| Spot y futuros reconectados, tras abrir el proxy                   | 13,8 s            | 3,8 s                   |
| `stale: false` en los 31 símbolos, tras abrir                      | 9,1–17,5 s        | 3,8–7,4 s               |
| Relleno del historial                                              | 3,0 s, 0 fallidas | 2,3 s, 0 fallidas       |

Reintentos del mercado spot en el corte A (`delayMs` del log): 600, 1302, 3983, 6313, 14330,
25019, 21787, 29184 y 25718. Crece el tope, hasta 30 s; la espera es al azar entre la mitad del tope
y el tope, y por eso a veces baja.

### Velas de los 31 símbolos

Se revisó desde las 12:41 en 1m, 12:40 en 5m y 12:00 en 1h, hasta las 16:00. Las anteriores a las
14:41 vienen del historial del arranque; las demás, de los ticks en vivo y del relleno.

| Intervalo | Velas en la API | Velas en la tabla | Faltan | Repetidas |
| --------- | --------------- | ----------------- | ------ | --------- |
| 1m        | 6169            | 6138              | 0      | 0         |
| 5m        | 1240            | 1240              | 0      | 0         |
| 1h        | 124             | 124               | 0      | 0         |

- En 1m la tabla se revisó hasta un minuto antes que la API (31 velas menos): la última vela
  podía estar todavía en camino a la base.
- Las 124 velas de 1m que quedaron enteras dentro de los cortes (4 minutos × 31 símbolos) son
  iguales a las de Binance: las trajo el historial.
- Las velas armadas en vivo difieren de Binance un 0,47 % como mucho (NVDA, 15:49) y menos de
  0,19 % en el 99 % de las de 1m y 5m. Las que cruzan un corte, como mucho 0,08 % en 1m y 5m, y
  0,31 % en 1h.
- Una diferencia pequeña es normal: en vivo usamos el punto medio entre compra y venta, con 4 ticks
  por segundo como mucho, y Binance usa el precio de cada operación. Que eso explique también las
  12 más grandes (0,31 % a 0,47 %), todas entre las 15:45 y el cierre de la bolsa, queda
  [SIN VERIFICAR].

## Defecto encontrado: un intento de conexión puede quedar colgado 5 minutos

En el corte B, market-data registró un solo reintento. El intento quedó en curso hasta que el proxy
abrió, sin que `adapters/binance.ts` lo cancelara. El proxy sí vio conexiones nuevas cada 10 s, que
es cuando él cerraba la anterior: las repetía Node por dentro, sin avisar a market-data. Los 3,8 s
que tardó en volver dependen de eso.

Se midió aparte con un servidor local que acepta la conexión y nunca contesta: `new WebSocket`
(Node 24.22.1) tardó **306 s** en fallar. El vigilante de silencio solo revisa conexiones ya
abiertas. Si la red o Binance quedan así al reconectar, ese mercado puede seguir sin precios unos
5 minutos más; sus símbolos salen `stale: true`, así que no se opera con precios viejos.

No se corrige aquí: va en un plan aparte (regla del Gerente, 2026-12-12).

## G5: ¿30 s es poco para las acciones quietas?

Tiempo sin precio por símbolo, sin contar los cortes ni el minuto siguiente. "Veces" es cuántos
huecos pasan del umbral y "%" qué parte del tiempo suman por encima de él. Hoy solo LLY llegó a
`stale: true` fuera de los cortes, 2 veces: el hueco de XPTUSD terminó antes de la revisión.

| Símbolo  | Abierta: hueco mayor | Abierta: más de 30 s | Cerrada: hueco mayor | Cerrada con 30 s | Cerrada con 60 s |
| -------- | -------------------- | -------------------- | -------------------- | ---------------- | ---------------- |
| NFLX     | 28,5 s               | 0                    | 430 s                | 56 veces, 20,5 % | 12 veces, 11,0 % |
| LLY      | 31,7 s               | 2 veces, 0,1 %       | 267 s                | 78 veces, 27,5 % | 32 veces, 12,0 % |
| EURUSD   | 25,0 s               | 0                    | 148 s                | (umbral de 60 s) | 21 veces, 6,9 %  |
| XPTUSD   | 30,1 s               | 1 vez, 0,0 %         | 102 s                | 18 veces, 4,0 %  | 5 veces, 1,0 %   |
| AMZN     | 6,5 s                | 0                    | 70 s                 | 25 veces, 2,4 %  | 1 vez, 0,1 %     |
| MSFT     | 9,4 s                | 0                    | 70 s                 | 30 veces, 4,4 %  | 4 veces, 0,2 %   |
| AVGO     | 5 s o menos          | 0                    | 61 s                 | 10 veces, 1,1 %  | 1 vez, 0,0 %     |
| ORCL     | 5 s o menos          | 0                    | 55 s                 | 33 veces, 3,0 %  | 0                |
| AMD      | 5 s o menos          | 0                    | 45 s                 | 4 veces, 0,3 %   | 0                |
| BRENTUSD | 5,3 s                | 0                    | 40 s                 | 1 vez, 0,1 %     | 0                |

- **Abierta:** jueves 2026-12-17, 14:41 a 16:00, 73,2 minutos útiles.
- **Cerrada:** noche del sábado 2026-12-12, 23:10 a 01:58, 168,2 minutos, con precisión de 1 s.
  Ese día GOOGL, SPY, META, AAPL y ADAUSD también pasaron de 30 s una o dos veces, hasta 35 s.

**Qué significa:** con la bolsa abierta, 30 s alcanza. El problema aparece con la bolsa cerrada, y
los 31 símbolos operan 24/7 (D-05): NFLX y LLY salen cerrados más de una quinta parte del tiempo
aunque el feed funcione.

**Propuesta:** subir de 30 s a 60 s el umbral de NFLX, LLY, XPTUSD, AMZN, MSFT, AVGO y ORCL. Es
el valor que ya tienen EURUSD y NGASUSD.

- **A favor:** los cierres falsos del sábado bajan de 250 a 55, y hoy habrían sido 0.
- **Costo:** si el feed se cae, esos símbolos tardan 60 s en cerrarse, en vez de 30 s.
- **No lo arregla todo:** NFLX y LLY seguirían cerrados cerca del 11 % y el 12 % de una noche como
  esa, y EURUSD, que ya tiene 60 s, el 7 %. Un umbral mayor deja operar más tiempo con un precio
  viejo si la caída es real.
- **Quién decide:** el Gerente con el Arquitecto; el valor vive en
  `packages/shared/src/price-freshness.ts` (D-11).

## Límites de esta prueba

- El proxy no reproduce la caída de la tarjeta de red ni del DNS: queda para staging.
- En el corte B, el proxy cierra los intentos nuevos a los 10 s; una red real puede comportarse
  distinto.
- G5 sale de 73 minutos de un día y de una sola noche de sábado. No hay datos de una noche entre
  semana.
