# Opciones de hosting (D-06)

Fecha de consulta: 2026-12-03 · Autor: Agente Arquitecto + DevOps · Decide: el Gerente.

Precios en USD al mes, sin impuestos, leídos en la página oficial de cada proveedor en la fecha de
arriba. Las cuentas usan 730 horas por mes. Lo que no se pudo confirmar en una fuente oficial dice
[SIN VERIFICAR].

## Resumen y recomendación

| #   | Proveedor y región                    | Latencia\* | 2 vCPU / 4 GB | 4 vCPU / 8 GB | 2 meses, staging + producción (4/8 + 4/8) |
| --- | ------------------------------------- | ---------- | ------------- | ------------- | ----------------------------------------- |
| 1   | Oracle Cloud, Bogotá (Ampere A1, Arm) | 29 ms      | 23,23         | 42,21         | 168,84 (94,84 con el nivel gratuito)      |
| 1b  | Oracle Cloud, Bogotá (AMD E5, x86)    | 29 ms      | 31,99         | 59,73         | 238,92                                    |
| 2   | Vultr, Ciudad de México (Regular)     | 111 ms     | 20,00         | 40,00         | 160,00                                    |
| 3   | Hetzner, Helsinki (CPX, compartida)   | 207 ms     | 18,40         | 33,01         | 132,05                                    |
| —   | AWS Lightsail, São Paulo (descartada) | 160 ms     | 24,00         | 84,00         | 336,00                                    |

\* Mejor de 5 conexiones TCP desde la conexión del Gerente el 2026-12-03 (ver "Latencia"). Es una
referencia, no una medida del servidor.

**Recomiendo la opción 1, Oracle Cloud en Bogotá con Ampere A1**, por tres razones:

1. Es la única región en Colombia: 29 ms contra 111 ms o más. Para 450 personas en el Wi-Fi del
   evento, cada orden y cada tick llegan antes.
2. Es la más barata de las cercanas. Además, el nivel gratuito de Oracle descuenta horas de A1 a
   toda cuenta, también a las de pago (ver opción 1).
3. Incluye 10 TB al mes de salida de datos gratis, y el precio es el mismo en todas sus regiones.

Si Oracle falla en la prueba de Binance del primer paso de P9, o no deja crear la máquina en
Bogotá, la alternativa es la **opción 2, Vultr en Ciudad de México**: es la más simple de operar y
la siguiente en latencia.

Sobre el tamaño: QA dirá con la prueba de carga si basta 2/4. Mi propuesta es empezar staging en
2/4 y decidir producción con esa prueba. Con Oracle y Vultr se cambia el tamaño sin reinstalar
[SIN VERIFICAR: cambio de forma en caliente; se comprueba en P9].

## Salida a Binance

- Binance bloquea EE. UU. (D-06); por eso ninguna opción está en EE. UU.
- No pude leer la lista oficial de países restringidos: la página de términos
  (`https://www.binance.com/en/terms`) no mostró su contenido en el navegador, y las guías de la
  API (spot y futuros USDⓈ-M) no listan países ni el código 451. El estado de Colombia, México,
  Finlandia y Brasil queda [SIN VERIFICAR].
- Por eso la prueba real es el **primer paso de P9** (aprobado por el Gerente el 2026-12-03): una
  máquina por horas en la región elegida corre estos comandos antes de contratar el plan mensual.
  Comprueba los dos WebSocket del feed (hosts de `.env.example`) y los dos REST de velas que
  market-data pide al arrancar (paso 2 de Datos, aviso del Gerente del 2026-12-05).

```sh
curl -s -o /dev/null -w 'spot klines %{http_code}\n' 'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1'
curl -s -o /dev/null -w 'futuros klines %{http_code}\n' 'https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1m&limit=1'
for u in wss://stream.binance.com:9443/ws/btcusdt@bookTicker 'wss://fstream.binance.com/public/stream?streams=btcusdt@bookTicker'; do
  docker run --rm node:24-alpine node -e "const w=new WebSocket(process.argv[1]);w.onmessage=e=>{console.log('ok',process.argv[1].split('/')[2]);process.exit(0)};w.onerror=()=>{console.log('error',process.argv[1]);process.exit(1)};setTimeout(()=>{console.log('timeout',process.argv[1]);process.exit(1)},10000)" "$u"
done
```

Resultado bueno: `spot klines 200`, `futuros klines 200`, `ok stream.binance.com:9443` y
`ok fstream.binance.com`. Un `451`, un `403`, un `error` o un `timeout` en cualquiera de los cuatro
quieren decir que esa región no sirve. Desde la conexión local del Gerente, el 2026-12-05, los
cuatro dieron bien (el de futuros, con la dirección de entonces, sin `/public`).

## Opción 1 — Oracle Cloud Infrastructure, Bogotá

- **Región:** "Colombia Central (Bogota)", `sa-bogota-1`, 1 dominio de disponibilidad.
  Fuente: <https://docs.oracle.com/en-us/iaas/Content/General/Concepts/regions.htm>.
- **Precios** (<https://www.oracle.com/cloud/price-list/>). En Ampere, 1 OCPU = 1 vCPU; en AMD,
  1 OCPU = 2 vCPU.
  - Ampere A1: 0,01 por OCPU-hora y 0,0015 por GB-hora de memoria.
  - AMD E5: 0,03 por OCPU-hora y 0,002 por GB-hora de memoria.
  - Disco (Block Volume): 0,0255 por GB-mes más 0,017 por GB-mes de rendimiento balanceado. Con
    100 GB son 4,25 al mes, incluidos en la tabla.
  - Object Storage, para respaldos fuera del servidor: 0,0255 por GB-mes.
  - Salida de datos desde Sudamérica: los primeros 10 TB al mes gratis; después, 0,025 por GB.
  - "OCI provides consistent pricing in every region" (<https://www.oracle.com/cloud/pricing/>).
- **Cuentas por mes:**
  - A1 2/4: 2 × 0,01 × 730 + 4 × 0,0015 × 730 + 4,25 = 23,23.
  - A1 4/8: 4 × 0,01 × 730 + 8 × 0,0015 × 730 + 4,25 = 42,21.
  - E5 2/4 (1 OCPU): 0,03 × 730 + 4 × 0,002 × 730 + 4,25 = 31,99.
  - E5 4/8 (2 OCPU): 2 × 0,03 × 730 + 8 × 0,002 × 730 + 4,25 = 59,73.
- **Nivel gratuito** (<https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm>
  y <https://www.oracle.com/cloud/free/>):
  - "All tenancies get the first 1,500 OCPU hours and 9,000 GB hours per month for free" en
    A1. Equivale a 2 OCPU y 12 GB todo el mes, y se descuenta también en cuentas de pago.
  - 200 GB de disco y 10 TB de salida al mes.
  - Staging y producción en A1 4/8 durante 2 meses: 8 OCPU × 730 = 5.840 horas, menos 1.500
    gratis, da 43,40; la memoria es 16 × 730 = 11.680, menos 9.000 gratis, da 4,02; los dos
    discos de 100 GB entran en los 200 gratis. Total: 47,42 al mes, 94,84 en 2 meses. Si los
    200 GB gratis no incluyen el rendimiento balanceado, se suman hasta 3,40 al mes
    [SIN VERIFICAR].
  - Un staging de 2/4 en A1 sale gratis.
  - **Límites:**
    - Solo vale en la "home region" de la cuenta, que se elige al registrarse. La página dice
      "Exact regions available for Free Tier may differ during signup process": que Bogotá
      aparezca como opción queda [SIN VERIFICAR].
    - Puede faltar capacidad de A1 ("out of host capacity").
    - Oracle puede reclamar una instancia Always Free inactiva (CPU, red y memoria por debajo del
      20 % durante 7 días). Si eso aplica a cuentas de pago queda [SIN VERIFICAR]; un staging
      quieto podría caer ahí.
  - US$300 de crédito por 30 días "in select countries" [SIN VERIFICAR para Colombia].
- **Arm:** Node 24, `postgres:17-alpine`, `redis:8-alpine` y Caddy tienen imágenes arm64. Que
  Prisma 7 y el build del monorepo corran en arm64 queda [SIN VERIFICAR] hasta P5. Si falla, se
  usa E5 (opción 1b) en la misma región.
- **Respaldos:** volúmenes con 5 respaldos gratis; los `pg_dump` de P6 van a Object Storage
  (20 GB gratis).
- **Contras:** la consola es la más compleja de las cuatro, y el registro pide tarjeta.

## Opción 2 — Vultr, Ciudad de México

- **Región:** "Mexico City - Mexico". En Latinoamérica también tiene São Paulo y Santiago; no tiene
  Colombia. Fuente: <https://www.vultr.com/features/datacenter-locations/>.
- **Precios** (<https://www.vultr.com/pricing/>):
  - Cloud Compute, Regular Performance: 2 vCPU / 4 GB / 80 GB / 3 TB a 20,00; 4 vCPU / 8 GB /
    160 GB / 4 TB a 40,00.
  - High Performance (AMD o Intel): 2 / 4 / 100 GB / 5 TB a 24,00; 4 / 8 / 180 GB / 6 TB a 48,00.
  - Respaldos automáticos: +20 % del plan. Snapshots: 0,05 por GB-mes. Exceso de tráfico: 0,01
    por GB.
  - Vultr advierte que "certain global data center locations may have different per hour and per
    month pricing" y que el precio real por región está en el panel. El precio exacto en Ciudad
    de México queda [SIN VERIFICAR].
- **2 meses, staging + producción:** 2/4 + 2/4 = 80,00; 4/8 + 4/8 = 160,00 (con respaldos, ×1,2).
- **A favor:** precio fijo, consola simple y x86 sin sorpresas.

## Opción 3 — Hetzner, Helsinki o Núremberg

- **Región:** zona `eu-central` (Falkenstein, Núremberg, Helsinki). No tiene Latinoamérica.
  Fuente: <https://docs.hetzner.com/cloud/general/locations/>.
- **Precios** (<https://www.hetzner.com/cloud/regular-performance/>), en EUR sin IVA, convertidos
  con la tasa del BCE del 2026-12-03 (1 EUR = 1,0827 USD):
  - CPX22, 2 vCPU / 4 GB / 80 GB: Helsinki 16,99 EUR (18,40 USD); Núremberg 19,99 EUR (21,64 USD).
  - CPX32, 4 vCPU / 8 GB / 160 GB: Helsinki 30,49 EUR (33,01 USD); Núremberg 35,99 EUR (38,97
    USD).
  - 20 TB de tráfico incluido. Snapshots: 0,0143 EUR por GB-mes.
- **Ojo:** el 2026-12-03 la página mostraba "This product is currently unavailable" en CPX22,
  CPX32, CCX13 y CCX23 desde esta conexión. Si eso es por región del visitante o falta de stock
  queda [SIN VERIFICAR].
- **Contras:** la mayor latencia (188 a 207 ms) y los datos de los participantes fuera de
  América.

## Descartada — AWS Lightsail, São Paulo

- Región `sa-east-1`. Fuente:
  <https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html>.
- Precios (<https://aws.amazon.com/lightsail/pricing/>): 2 vCPU / 4 GB a 24,00; 2 vCPU / 8 GB a
  44,00; 4 vCPU / 8 GB solo en Compute Optimized a 84,00.
- La página de precios dice que los planes en São Paulo "include half the data transfer
  allowances".
- Se descarta porque el tamaño de 4/8 cuesta el doble que en Vultr, con más latencia.

## Latencia

Mejor tiempo de conexión TCP de 5 intentos, medido el 2026-12-03 desde la conexión del Gerente con
`curl -w '%{time_connect}'` a un host público de cada región:

| Host                                           | Región                 | ms  |
| ---------------------------------------------- | ---------------------- | --- |
| `objectstorage.sa-bogota-1.oraclecloud.com`    | Oracle Bogotá          | 29  |
| `mex-mx-ping.vultr.com`                        | Vultr Ciudad de México | 111 |
| `objectstorage.mx-queretaro-1.oraclecloud.com` | Oracle Querétaro       | 121 |
| `objectstorage.sa-saopaulo-1.oraclecloud.com`  | Oracle São Paulo       | 153 |
| `ec2.sa-east-1.amazonaws.com`                  | AWS São Paulo          | 160 |
| `fsn1-speed.hetzner.com`                       | Hetzner Falkenstein    | 188 |
| `hel1-speed.hetzner.com`                       | Hetzner Helsinki       | 207 |
| `scl-cl-ping.vultr.com`                        | Vultr Santiago         | 214 |
| `sao-br-ping.vultr.com`                        | Vultr São Paulo        | 261 |

## Lo que decide el Gerente

- **D-06:** proveedor, región y tamaño inicial. Recomiendo la opción 1 (Oracle Bogotá, A1), con
  staging en 2/4 y producción según la prueba de carga de QA.
- **Quién crea la cuenta:** la crea el Gerente, con tarjeta, y configura el acceso SSH (P9).
- Después de elegir, el primer paso de P9 es la prueba de Binance de arriba, antes del plan
  mensual.
