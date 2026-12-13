# Scripts de operación (D-20)

Tres comandos para preparar y operar la competencia. Se prueban solo con datos ficticios
(`fixtures/asistentes.ejemplo.csv`). Las fechas reales y la lista de asistentes siguen pendientes
(D-37, G3c).

| Comando              | Archivo                 | Para qué                                                      |
| -------------------- | ----------------------- | ------------------------------------------------------------- |
| `competition:create` | `create-competition.ts` | Crea la competencia o corrige sus fechas antes del inicio.    |
| `accounts:import`    | `import-accounts.ts`    | Crea las cuentas desde la lista de asistentes, todo o nada.   |
| `ranking:snapshot`   | `snapshot-cutoff.ts`    | Foto vencida de un corte, solo con orden escrita del Gerente. |

## Cómo se corren

- **Local:** `pnpm --filter @coin/api <comando> …` (con `tsx`; lee `DATABASE_URL` del `.env`).
  Las rutas relativas se toman desde la carpeta donde se escribe el comando.
- **Producción:** los scripts se compilan a `dist/scripts/` y corren dentro del contenedor de la
  API, con el usuario de quien los corre para que los archivos de salida sean suyos (S3):

```sh
/srv/coin/bin/compose.sh run --rm --user "$(id -u):$(id -g)" \
  -v /srv/coin/private:/private api node dist/scripts/<script>.js …
```

El script sale con código 1 y un mensaje claro si algo falla. Nunca deja nada a medias.

## `competition:create`

```sh
pnpm --filter @coin/api competition:create --name "<nombre>" \
  --starts-at 2027-10-25T08:00:00-05:00 \
  --two-day-cutoff-at 2027-10-27T08:00:00-05:00 \
  --ends-at 2027-11-24T08:00:00-05:00
```

(Fechas de ejemplo, no las reales.)

- Toda fecha es ISO 8601 **con zona horaria** (`-05:00` o `Z`). Una fecha sin zona se rechaza.
- `--ends-at` es el fin y el corte de los 30 días. Debe cumplirse inicio < corte del día 2 <= fin.
- Saldo inicial: `INITIAL_BALANCE_USD` de `@coin/shared`. Apalancamiento 1.
- Corregir: `--update <id>` con los campos que cambian. Solo antes del inicio (S2): cambiar un
  corte en marcha cambiaría los premios.

## `accounts:import`

```sh
pnpm --filter @coin/api accounts:import <entrada.csv> <salida.codes.csv> \
  [--competition <id>] [--dry-run] [--append]
```

- **Entrada:** CSV UTF-8 (con o sin BOM), cabecera `fullName,displayName` o
  `fullName,displayName,email`. `fullName` de 1 a 120 caracteres, `displayName` de 1 a 60, email
  válido si viene.
  - Un email repetido es error.
  - Un `displayName` repetido se permite (G4b).
  - Un `fullName` repetido es solo un aviso.
  - Con cualquier error, dice la línea y no crea nada.
- **Salida**, en la misma carpeta, con permisos `0600`:
  - `<nombre>.codes.csv` con `fullName,displayName,code[,email]`, para imprimir y repartir;
  - `<nombre>.cuentas.csv` con `accountId,fullName,displayName[,email]`, sin códigos, para
    verificar ganadores.
- **Reglas de los archivos:**
  - el de salida tiene que terminar en `.codes.csv`;
  - nunca se sobrescribe un archivo;
  - nunca se escribe dentro de una copia del repositorio;
  - los códigos no salen por consola ni al log, solo un resumen.
- **Base:** se guardan solo `displayName` y el hash del código. `fullName` y `email` nunca (G4a).
- **Todo o nada:**
  1. escribe los dos archivos con nombre temporal;
  2. crea todas las cuentas en una sola transacción (saldo inicial, `initial_deposit` en el libro
     contable y auditoría);
  3. les pone su nombre final.

  Si algo falla antes, borra los temporales y no queda ninguna cuenta.

- **Competencia:** `--competition` hace falta si hay más de una.
  - Si la competencia ya tiene cuentas, se niega.
  - `--append` agrega inscripciones tardías con archivos de salida nuevos.
- **`--dry-run`:** valida todo y no escribe nada.
- **Después de repartir:** borrar con `shred` los tres archivos, como dice el runbook §8.
- **Si el proceso se corta** (Ctrl+C, falta de memoria) pueden quedar `*.codes.csv.tmp-…` y
  `*.cuentas.csv.tmp-…` con códigos. Si la base no tiene las cuentas, se borran con `shred -u`;
  si las tiene, se les quita el final `.tmp-…`.

## `ranking:snapshot`

```sh
pnpm --filter @coin/api ranking:snapshot --competition <id> --cutoff two_day \
  --order "<orden del Gerente, por escrito>"
```

- Solo cuando el respaldo no tomó la foto (más de 15 min tarde, alerta
  `leaderboard_snapshot_expired`) y el Gerente lo ordena por escrito.
- Usa saldo y posiciones de la hora del corte y los precios del momento en que se corre.
- Guarda en `audit_log` la fila `leaderboard.snapshot` con `source: 'manual'` y la orden.
- Se niega si la foto ya existe o si el corte todavía no llega. Ver `docs/engine-rules.md` §11.
