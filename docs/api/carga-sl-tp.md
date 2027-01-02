# Carga de stop loss y take profit

Responsable: Agente Backend. Es la prueba 10 de [`docs/qa/plan-staging.md`](../qa/plan-staging.md). **Solo se
corre en staging,** del 18 al 20 de enero de 2027, con QA (Gerente, 2027-01-02). Las reglas que comprueba
están en [`docs/engine-rules.md`](../engine-rules.md), §13.

Para que SL/TP entre al simulacro tiene que pasar antes del **20 de enero** (SL4). Se corre el
**18 de enero** (Gerente, 2027-01-02): si algo falla, queda tiempo para corregirlo.

## Qué hace

`apps/api/src/testing/protection-load.ts` entra con todas las cuentas y abre el WS de cada una. Cada cuenta
compra 1.000 USD del mismo símbolo y pone las mismas dos líneas: el stop loss un poco por debajo del precio
y el take profit un poco por encima. Como los precios de staging son los del mercado, no hay que moverlos:
el primer cruce, hacia cualquier lado, dispara las 450 a la vez.

## Pasa si

- cada cuenta tiene **una sola venta**, automática y por toda su posición;
- cada saldo es el esperado **al centavo**;
- cada WS recibió `position.closed`;
- y `verify-balances.sql` cuadra (paso 3).

El tiempo se anota, pero no tiene límite aprobado.

## Cómo se corre

Con las 450 cuentas de la prueba 1 y su archivo de códigos. Sin `pnpm dev` ni Docker.

1. En PowerShell, desde la raíz del repo, con `main` al día:

   ```powershell
   pnpm.cmd install --frozen-lockfile
   pnpm.cmd build:shared
   pnpm.cmd --filter @coin/api load:protection --host cointradinglabs-staging.duckdns.org --codes "$env:USERPROFILE\carga.codes.csv"
   ```

   Dice `Pasa.` o qué cuentas fallan, y sale con 1 si algo no pasa. Nunca muestra un código.

2. El tiempo entre el precio que cruzó y cada venta está en la base. Lo corre el Arquitecto en el servidor,
   con la hora de `Primera venta` y el símbolo de la corrida:

   ```sh
   /srv/coin/bin/compose.sh exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
   SELECT count(*) AS ventas, count(DISTINCT f.tick_ts) AS precios,
          min(f.created_at - f.tick_ts) AS primera, max(f.created_at - f.tick_ts) AS ultima
   FROM fills f JOIN orders o ON o.id = f.order_id
   WHERE o.trigger IS NOT NULL AND o.symbol = 'ETHUSD' AND o.created_at >= '2027-01-18T15:00:00Z';
   SQL
   ```

3. El libro, con `verify-balances.sql`, como en [`tests/load/README.md`](../../tests/load/README.md).

Se corre dos veces. Después de una que terminó bien no hay que limpiar nada.

| Opción       | Por defecto | Para qué                                                                                                                             |
| ------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `--symbol`   | `ETHUSD`    | Ninguna cuenta puede tener ya una posición en él. La ráfaga de órdenes deja posiciones en BTCUSD                                     |
| `--distance` | `0.1`       | Distancia de cada línea al precio, en por ciento. Más, si el precio llega mientras se ponen las líneas; menos, si tarda en cruzarlas |
| `--wait`     | `30`        | Minutos que espera el cruce                                                                                                          |

Si la corrida se detiene, cierra lo que dejó abierto y dice si quedó algo. Si la cortas con Ctrl+C no alcanza a
cerrar: las líneas siguen puestas y se disparan solas. Espera a que pase o usa otro `--symbol`.

## Estado

El CI corre el script con 5 cuentas contra la API real y Postgres, con precios de prueba
(`protection-load.integration.test.ts`), y sus casos de fallo contra una API de mentira
(`protection-load.test.ts`). Falta la corrida con las 450 cuentas en staging.
