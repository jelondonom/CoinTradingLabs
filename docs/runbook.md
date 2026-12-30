# Runbook de operación (borrador)

Cómo operar COIN Trading Labs en un servidor con Docker: staging y producción. Las decisiones
están en ADR-0006 y los scripts en `infra/scripts/`. Borrador de P7: QA lo prueba en el simulacro
de staging (P9).

Reglas que no cambian:

- A producción solo llega un commit de `main` con el CI en verde y con el OK del Gerente.
- Los secretos viven en `/srv/coin/env/coin.env` y `/srv/coin/env/alert.env` (permisos 600),
  nunca en el repo ni en un chat. El Gerente guarda una copia fuera del servidor (gestor de
  contraseñas).
- El canal de alertas es **solo del equipo que opera la plataforma**, nunca de los participantes
  (sección 9).
- Todos los comandos se corren en el servidor, con un usuario del grupo `docker`.
- Cada caso sigue el mismo orden: **síntoma → qué revisar → qué hacer → cómo saber que quedó
  bien**.

## 1. Comandos de todos los días

| Para qué                     | Comando                                         |
| ---------------------------- | ----------------------------------------------- |
| Estado de los contenedores   | `/srv/coin/bin/compose.sh ps`                   |
| Salud, como la ve un usuario | `curl -s https://<dominio>/api/health`          |
|                              | `curl -s https://<dominio>/market/health`       |
| Logs de un servicio          | `/srv/coin/bin/compose.sh logs --since 15m api` |
| Qué commit está desplegado   | `cat /srv/coin/state/current`                   |
| Historial de despliegues     | `cat /srv/coin/state/history.log`               |
| Respaldos                    | `ls -lh /srv/coin/backups/`                     |
| Espacio en disco             | `df -h /` y `docker system df`                  |
| Alertas de hoy               | `journalctl -t coin-alert --since today`        |
| Probar el canal de alertas   | `/srv/coin/bin/alert-check.sh --test`           |

`compose.sh` es `docker compose` con la versión desplegada: acepta lo mismo (`ps`, `logs`, `up`,
`restart`, `exec`). **Ojo:** `restart` no vuelve a leer `coin.env`. Después de cambiar una variable
hay que recrear el servicio: `compose.sh up -d --no-deps --wait <servicio>`.

Salud correcta: `"status":"ok"`. Si algo falla, el estado es `"degraded"` y `checks` dice qué.
La API revisa `postgres` y `redis`; market-data, `redis`, `database` y sus dos feeds de precios de
Binance: `feed_spot` y `feed_futures`. `feed` solo cae si caen los dos (caso 5.2).

## 2. Preparar un servidor

Una sola vez por servidor (staging y producción, un subdominio cada uno, D-32).

1. Docker con el plugin de Compose. Firewall: solo 22 (SSH), 80 y 443 (TCP y UDP).
2. El DNS del subdominio apunta al servidor **antes** del primer despliegue: Caddy pide el
   certificado solo y lo necesita. Antes del evento, TTL de 300 segundos (sirve en el caso 5.4).
3. Carpetas y clon:

   ```sh
   sudo mkdir -p /srv/coin/{env,backups,private}
   sudo chown -R "$USER" /srv/coin && chmod 700 /srv/coin/env /srv/coin/backups /srv/coin/private
   git clone https://github.com/jelondonom/CoinTradingLabs.git /srv/coin/repo
   ```

4. `/srv/coin/env/coin.env`, con `chmod 600`. Mínimo:

   ```sh
   COIN_DOMAIN=<nombre completo del host, por ejemplo trading.ejemplo.com>
   POSTGRES_USER=coin
   POSTGRES_DB=coin
   POSTGRES_PASSWORD=<openssl rand -hex 32>
   AUTH_TOKEN_SECRET=<openssl rand -hex 32>
   FEED=live
   LOG_LEVEL=info
   ```

   - `COIN_DOMAIN`: el nombre completo del host, sin `https://` ni barra. De él salen el certificado
     y `API_ALLOWED_ORIGINS`.
   - `POSTGRES_PASSWORD`: 24 caracteres o más, solo letras y números (va dentro de `DATABASE_URL`).
   - `API_ALLOWED_ORIGINS` no va aquí: la compose la arma como `https://$COIN_DOMAIN`, y lo que
     fija la compose gana sobre `coin.env`. Es obligatoria en producción: sin ella la API no
     arranca (caso 5.1).
   - Los límites de login (`RATE_LIMIT_LOGIN_*`) tienen buenos valores por defecto (D-23); solo se
     escriben aquí para el plan B (sección 6).

5. Primer despliegue (sección 3). Después, los scripts quedan en `/srv/coin/bin/`.
6. Cron de respaldos (sección 4).
7. Alertas: `alert.env` y su cron (sección 9).

## 3. Desplegar y volver atrás

### 3.1 Desplegar

```sh
/srv/coin/bin/deploy.sh <commit de main>      # la primera vez: /srv/coin/repo/infra/scripts/deploy.sh
```

Hace, en orden: revisa `coin.env` → build de las imágenes del commit → respaldo `pre-deploy` →
migraciones → semilla de producción (los 31 instrumentos; no crea cuentas) → arranque → salud por
Caddy. Al final escribe `desplegado <commit> en N s`.

- **Si la salud falla** (la API no está en `ok` o market-data no responde), vuelve solo al commit
  anterior y termina con `el despliegue de X falló; sigue Y`. La plataforma sigue arriba con la
  versión anterior: revisar los logs del commit fallido sin prisa.
- **Si market-data sigue `degraded` después de un minuto**, no vuelve atrás: escribe un `AVISO` con
  lo que está caído y sigue. `rollback.sh` y `db-restore.sh` hacen lo mismo.
  - `feed_spot` o `feed_futures`: es de Binance, no del commit. Caso 5.2.
  - `redis` o `database`: puede ser el commit. Revisar los logs de market-data y, si es eso, volver
    atrás (3.2).
- **Si el commit trae una migración no compatible** (ADR-0006) y la salud falla, no vuelve solo.
  Muestra dos pasos; se hacen en ese orden:

  ```sh
  /srv/coin/bin/rollback.sh --force
  /srv/coin/bin/db-restore.sh /srv/coin/backups/coin-<fecha>-pre-deploy-<commit>.dump --yes
  ```

  Lo que se operó entre el respaldo y la restauración se pierde: son pocos minutos.

- **Si las migraciones fallan**, los contenedores siguen en la versión anterior. Revisar el error y
  avisar al Backend por el Gerente. **Siempre** restaurar después el `pre-deploy` con
  `db-restore.sh`, aunque la base parezca bien: Prisma deja la migración marcada como fallida y
  todo deploy siguiente se detiene (error P3009) hasta que se restaura o el Backend la resuelve.
- **Si la semilla falla** (`la semilla de X falló`), los contenedores siguen en la versión anterior
  y las migraciones ya quedaron: el código anterior funciona sobre la base migrada (ADR-0006).
  Revisar el error y avisar al Backend por el Gerente.
- **Después de cada deploy, la prueba de humo** (a mano; `deploy.sh` no la corre):

  ```sh
  /srv/coin/bin/smoke-staging.sh            # BTCUSD; otro símbolo: smoke-staging.sh EURUSD
  ```

  Revisa como un participante: HTTPS y que el certificado no venza en 14 días, `/api/health`,
  `/market/health` con los feeds arriba, el WebSocket de mercado y un precio fresco. Escribe una
  línea `ok` o `FALLA` por revisión y termina con `todo ok`, o con `ERROR` y código 1.
  - Si falla el certificado o HTTPS: los logs de Caddy (`compose.sh logs --since 1h caddy`).
  - Si falla `/api/health` o `/market/health`: casos 5.1 a 5.3.
  - Si solo falla el precio fresco: caso 5.2 (feed). El deploy no se deshace solo por esto; se
    vuelve atrás (3.2) solo si el commit nuevo es la causa.

- `otro script de operación está corriendo`: hay un deploy, un rollback o una restauración en
  curso. Esperar a que termine.

### 3.2 Volver atrás (rollback)

```sh
/srv/coin/bin/rollback.sh
```

Vuelve al commit anterior en segundos (10 s en la prueba local): usa las imágenes que ya están en
el servidor y no toca la base. Si el commit actual trae una migración no compatible, se niega y
dice qué hacer (los dos pasos de 3.1).

**Listo:** `rollback a <commit> en N s` y la salud en `ok`.

### 3.3 Congelamiento de código

Desde la **fecha del evento − 7 días** (la fecha la confirma el Gerente) solo se despliegan arreglos
urgentes, con el OK del Gerente y el ciclo completo: CI en verde, staging primero, `deploy.sh` y la
salud revisada. Antes de cada despliegue en esa semana, un respaldo manual:
`/srv/coin/bin/db-backup.sh manual`.

## 4. Respaldos

- **Automáticos:** `db-backup.sh` deja `coin-<fecha UTC>-<motivo>.dump` en `/srv/coin/backups/` y
  guarda los 72 más recientes. El `pre-deploy` más reciente no cuenta.
- **Manual:** `/srv/coin/bin/db-backup.sh manual`.
- **Fuera del servidor:** una copia diaria al Object Storage del proveedor, 35 días (llega con P9,
  plan en `docs/infra/plan-v0.1.md`, P6.1). Va cifrada con la llave pública gpg del Gerente: es la única
  que está en el servidor, y cifra pero no abre. La llave privada y su frase están solo con el
  Gerente (gestor de contraseñas y una USB fuera de línea), nunca en el servidor, el repo ni un
  chat. **Sin la llave privada del Gerente y su frase, la copia no se puede restaurar.**

Cron del servidor (`crontab -e`). Lo instala el Gerente; **una sola de las dos líneas** a la vez:

```cron
# Operación normal: cada hora.
0 * * * * /srv/coin/bin/db-backup.sh hourly 2>&1 | logger -t coin-backup
# Los 2 días del congreso: cada 15 minutos (cambiar la línea de arriba por esta).
*/15 * * * * /srv/coin/bin/db-backup.sh hourly 2>&1 | logger -t coin-backup
```

Con 72 respaldos cada 15 minutos quedan 18 horas en el servidor; la copia diaria cubre el resto.
Si el cron coincide con un deploy o una restauración, se salta ese turno y lo dice en el log.
La salida va al log del sistema (`logger`), que se rota solo: `journalctl -t coin-backup --since today`.

**Listo:** `ls -lh /srv/coin/backups/` muestra un archivo nuevo en cada turno y `journalctl -t coin-backup` no tiene
`ERROR`.

### 4.1 Restaurar un respaldo

```sh
/srv/coin/bin/db-restore.sh /srv/coin/backups/<archivo>.dump --yes
```

Toma un respaldo de seguridad (`pre-restore`), para la API y market-data, recrea la base, restaura
y **reconcilia**: en cada cuenta, el saldo debe ser la suma del libro contable y no ser negativo
(`docs/engine-rules.md` §9).

- **Listo:** `reconciliación ok` y `restauración terminada`, con la salud en `ok`.
- **Si la reconciliación falla:** lista las cuentas que no cuadran, deja la API apagada y dice cómo
  volver a la base de antes con el respaldo `pre-restore`. No arrancar la API a mano: avisar al
  Gerente y a QA.

### 4.2 Copia fuera del servidor (P6.1)

`db-offsite.sh` toma el respaldo más reciente, lo comprueba con `pg_restore --list`, lo cifra con
la **llave pública** gpg del Gerente y lo sube al Object Storage como `<respaldo>.dump.gpg`. Sale con
1 (y `ERROR` en el log) si falla gpg, la subida o `pg_restore --list`. El bucket guarda cada copia
35 días.

- **Configuración**, solo en el servidor (nunca en el repo):
  - `/srv/coin/env/offsite.env` (permisos 600): `COIN_OFFSITE_URL=` con la URL pre-autenticada de
    solo escritura, que termina en `/o/`. Opcionales: `COIN_OFFSITE_PUBLIC_KEY` y
    `COIN_OFFSITE_MAX_MB` (450).
  - `/srv/coin/env/offsite-publica.asc`: la llave pública del Gerente (guía P9, F.5). Si el
    archivo trae una llave privada, el script se niega.
  - `gpg` en el servidor: `sudo apt-get install gnupg` si falta.
- **Cron** (`crontab -e`), media hora después del respaldo de las 3:

  ```cron
  30 3 * * * /srv/coin/bin/db-offsite.sh 2>&1 | logger -t coin-offsite
  ```

- **Listo:** `journalctl -t coin-offsite --since today` dice `copia fuera del servidor: <archivo>
(… bytes), cifrada para la llave <huella>`, y la huella es la del Gerente (guía P9, F.4).
- **Si falla:** el log dice qué paso. `la llave venció`: el Gerente crea una llave nueva (guía P9,
  F) y se cambia `offsite-publica.asc`. `más que COIN_OFFSITE_MAX_MB`: avisar al Gerente; los 20 GB
  gratis no alcanzan para 35 copias de ese tamaño.
- **Restaurar una copia** (solo con el Gerente):
  1. El Gerente baja el `.dump.gpg` desde la consola de Oracle y lo abre en su PC (pide la frase):

     ```powershell
     gpg --output coin-<fecha>.dump --decrypt coin-<fecha>.dump.gpg
     ```

  2. El `.dump` descifrado (nunca la llave) se copia a `/srv/coin/backups/` por SSH, con permisos
     600, y se restaura como en 4.1.

  **Sin la llave privada del Gerente y su frase, la copia no se puede restaurar.**

## 5. Incidentes

### 5.1 La API no arranca

- **Síntoma:** `compose.sh ps` muestra `api` reiniciándose o `unhealthy`; `/api/health` da 502.
- **Revisar primero:** `compose.sh logs --since 10m api`. El error más probable es
  `En producción API_ALLOWED_ORIGINS es obligatoria` o `debe ser una lista de orígenes`.
- **Qué hacer:** la compose arma `API_ALLOWED_ORIGINS` desde `COIN_DOMAIN`. Revisar `COIN_DOMAIN`
  en `coin.env`: solo el subdominio, sin `https://`, sin barra y sin espacios. Después,
  `compose.sh up -d --no-deps --wait api`.
- Otros errores de arranque, en `Variables de entorno inválidas: …`: `AUTH_TOKEN_SECRET` (32 o
  más), `DATABASE_URL` (la contraseña con caracteres especiales la rompe).
- **Listo:** `/api/health` en `ok`.

### 5.2 Caída del feed de precios

- **Síntoma:** `/market/health` da `"degraded"` y dice cuál cayó: `feed_spot` (las criptomonedas y
  EURUSD) o `feed_futures` (acciones, metales y energía). En la web, esos símbolos se ven obsoletos
  (`stale`) y el motor rechaza sus órdenes con `stale_price`.
- **Revisar:** `compose.sh logs --since 10m market-data` (desconexiones de Binance) y la salida a
  Binance desde el servidor con los comandos de la prueba de `docs/hosting-opciones.md`.
- **Qué hacer:**
  1. Si Binance responde desde el servidor: `compose.sh restart market-data`.
  2. Si Binance no responde (`451`, `403` o `timeout`): es la red del proveedor o un bloqueo. Avisar
     al Gerente. Mientras tanto la plataforma no ejecuta órdenes de esos símbolos, y así debe ser: con
     precios viejos no se opera.
  3. Precios simulados (`FEED=mock` con `ALLOW_MOCK_FEED_IN_PRODUCTION=true`) **solo con orden
     explícita del Gerente**: cambian los resultados de la competencia.
- **Listo:** `/market/health` en `"ok"` y los símbolos vuelven a moverse en la web.

### 5.3 Caída de la base

- **Síntoma:** `/api/health` da `"status":"degraded"` con `"postgres":"down"`; login y órdenes
  fallan.
- **Revisar:** `compose.sh ps postgres`, `compose.sh logs --since 10m postgres` y `df -h /` (un
  disco lleno es la causa más común).
- **Qué hacer:**
  1. Disco lleno: liberar espacio (sección 7) y `compose.sh up -d postgres`.
  2. El contenedor se cayó: `compose.sh up -d postgres`.
  3. Datos dañados: restaurar el respaldo más reciente (4.1). Se pierde lo operado desde ese
     respaldo (hasta 15 minutos en el congreso): avisar al Gerente antes.
- **Listo:** `"postgres":"up"` y `"status":"ok"`.

### 5.4 Caída del servidor

- **Síntoma:** nada responde y el proveedor confirma que el servidor no vuelve.
- **Qué hacer:**
  1. Servidor nuevo en la misma región y preparado como en la sección 2, con el `coin.env` de la
     copia del Gerente.
  2. Desplegar el mismo commit que estaba, con la ruta del clon (en un servidor nuevo todavía no
     existe `/srv/coin/bin/`): `/srv/coin/repo/infra/scripts/deploy.sh <commit>` (el commit lo
     dice el último PR fusionado).
  3. Traer a `/srv/coin/backups/` el respaldo más reciente del Object Storage y restaurarlo (4.1).
     **Hasta P9 no hay copia fuera del servidor:** si el servidor se pierde antes de eso, se pierden
     los datos. Mientras tanto, el Gerente decide si baja a mano el respaldo más reciente, por
     ejemplo una vez al día: `scp <usuario>@<servidor>:/srv/coin/backups/<archivo>.dump .`
  4. Cambiar el registro DNS a la IP nueva (con TTL de 300 s, unos 5 minutos). Caddy pide el
     certificado solo cuando el DNS ya apunta al servidor.
- **Listo:** la salud en `ok` por el dominio y `reconciliación ok`.

### 5.5 Foto del ranking vencida

- **Síntoma:** llega `ALERTA ranking: foto vencida, no se tomó: corte <corte> (<hora>), <N> min
tarde`, o en `compose.sh logs api` aparece `ranking: foto de corte vencida, no se toma sin orden
del Gerente` (campo `"alert":"leaderboard_snapshot_expired"`, con `cutoff`, `cutoffAt` y
  `lateMinutes`).
- **Qué pasó:** la API toma la foto de cada corte del ranking (`two_day` y `thirty_day`) en el
  instante del corte. Si a esa hora no pudo, la toma al volver, pero solo hasta 15 minutos
  después. Más tarde ya no la toma: los precios ya no son los del corte y una foto no se puede
  borrar. La API repite este error cada vez que arranca, mientras el corte siga sin foto.
- **Revisar** (solo mirar, sin cambiar nada):
  1. Si la API o la base estaban caídas a la hora del corte: `compose.sh ps`, los avisos de ese
     rato en `journalctl -t coin-alert --since "<fecha y hora del corte>"`, y los deploys,
     rollbacks o restauraciones en `cat /srv/coin/state/history.log`.
  2. Los errores del ranking cerca de esa hora:
     `compose.sh logs --since 24h api | grep -E 'ranking: no se pud|foto de corte vencida'`.
  3. La hora del servidor: `timedatectl` debe decir `System clock synchronized: yes`.
- **Qué hacer:** nada sobre la foto. No se toma a mano ni se escribe en la base. Se avisa al
  Gerente con el corte, la hora, los minutos de atraso y lo que salió en la revisión. **La decisión
  es del Gerente.**
- **Listo:** el Gerente decidió y la decisión quedó en `docs/decisiones-gerente.md`.

## 6. Login en el evento: alerta del 50 % y plan B

El Wi-Fi del evento saca a cientos de asistentes por una sola IP. La API cuenta los fallos de
login por dispositivo (cookie `coin_device`, 10 cada 15 minutos) y por IP (techo de 2.000 cada 15
minutos, D-23). Con el techo agotado, un dispositivo nuevo de esa IP recibe 429.

### 6.1 La alerta

Cuando una IP pasa del 50 % de su techo, la API escribe una vez por IP y por ventana un `warn` con
el texto `login: la IP pasó del 50 % de su techo de fallos` y el campo `ip`.

`alert-check.sh` la manda al canal del equipo en el minuto siguiente, con la IP (sección 9).

Si el canal falla (`journalctl -t coin-alert` muestra `ERROR`) o no está configurado, durante la
apertura del evento se deja abierta una terminal con:

```sh
/srv/coin/bin/compose.sh logs -f --since 15m api | grep --line-buffered '50 % de su techo'
```

Después de recrear la API (plan B), de un deploy o de un rollback, cerrar ese comando y abrirlo
otra vez: sigue al contenedor que existía cuando empezó.

Cada aviso (o línea) es una alerta: avisar al Gerente y decidir el plan B. La meta de QA es de
5 minutos o menos desde la alerta hasta que los dispositivos nuevos vuelven a entrar.

### 6.2 Plan B: subir el techo

1. Subir el techo en `coin.env` (aquí, al doble). El comando cambia la línea si existe, o la agrega:

   ```sh
   f=/srv/coin/env/coin.env; v=4000
   grep -q '^RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN=' "$f" \
     && sed -i "s/^RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN=.*/RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN=$v/" "$f" \
     || echo "RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN=$v" >> "$f"
   ```

2. Recrear solo la API (con `restart` no lee el valor nuevo):

   ```sh
   /srv/coin/bin/compose.sh up -d --no-deps --wait api
   ```

   La API se va unos segundos y se cortan las conexiones de la cuenta. La web reconecta sola el
   WebSocket de la cuenta (PR #68); si a alguien no se le actualiza el panel, que recargue la
   página.

3. Comprobar el valor y la salud:

   ```sh
   /srv/coin/bin/compose.sh exec api printenv RATE_LIMIT_LOGIN_FAILURES_PER_15_MIN
   curl -s https://<dominio>/api/health
   ```

- **Listo:** un dispositivo nuevo desde el Wi-Fi del evento vuelve a entrar con un código válido.
  Los fallos ya contados siguen en Redis: el techo nuevo cuenta desde ahí.
- Después del evento, volver al valor por defecto: borrar la línea de `coin.env` y recrear la API.

## 7. Limpieza de disco

- Imágenes viejas: `docker image ls 'coin-*'`. Se pueden borrar las etiquetas que no sean
  `/srv/coin/state/current` ni `/srv/coin/state/previous`, que el rollback necesita:
  `docker image rm coin-api:<commit> coin-api-migrate:<commit> coin-market-data:<commit> coin-caddy:<commit>`.
- Caché de build: `docker builder prune -f`.
- Releases viejos: `/srv/coin/releases/<commit>`, salvo el actual y el anterior.
- Nunca `docker system prune --volumes`: borra la base.

## 8. Borrados de reparto (G6 del Backend, D-20)

Los dos los hace el Gerente, en `/srv/coin/private/`:

1. Al terminar de repartir los códigos en la entrada: `asistentes.codes.csv`.
2. Después del premio de los 30 días y de su auditoría (D-19): `asistentes.cuentas.csv` y
   `asistentes.csv`.

```sh
shred -u /srv/coin/private/asistentes.codes.csv     # paso 1
shred -u /srv/coin/private/asistentes.cuentas.csv /srv/coin/private/asistentes.csv   # paso 2
ls -la /srv/coin/private/
```

**Listo:** `ls` ya no los muestra. En discos SSD o de nube, `shred` no garantiza borrar los bloques;
por eso esos archivos nunca salen de `/srv/coin/private/` ni van a los respaldos.

## 9. Alertas automáticas (D-32)

`alert-check.sh` corre cada minuto y avisa por un webhook:

| Alerta                    | Cuándo                                                 | Caso          |
| ------------------------- | ------------------------------------------------------ | ------------- |
| `ALERTA login`            | una IP pasa del 50 % de su techo de fallos (con la IP) | 6             |
| `ALERTA ranking`          | la foto de un corte no se tomó: más de 15 min tarde    | 5.5           |
| `feed de precios caído`   | cayó spot, futuros o los dos (dice cuál)               | 5.2           |
| `API degradada`           | `/api/health` con `"degraded"` (dice qué check cayó)   | 5.1, 5.3      |
| `… no responde por Caddy` | la API o market-data no contestan (o Caddy está caído) | 5.1, 5.2, 5.4 |

- Avisa al pasar de bien a mal (`ALERTA`) y al volver (`recuperado`). Mientras siga mal, repite
  cada 15 minutos (`SIGUE`).
- No revisa la salud mientras corre un deploy, un rollback o una restauración: esas caídas son
  esperadas. Los avisos de login y del ranking sí salen. En los primeros 60 segundos de market-data tampoco
  avisa de los feeds: cada uno dice `"down"` hasta su primer precio.
- Si el webhook falla, lo reintenta en el minuto siguiente y escribe `ERROR` en el log.
- **El canal es solo del equipo que opera la plataforma, nunca de los participantes:** la IP al
  50 % del techo o el feed caído darían pistas a quien quiera hacer trampa.

**Instalar** (una vez por servidor, después del primer despliegue):

1. `/srv/coin/env/alert.env`, con `chmod 600`. Lo lee solo `alert-check.sh`: la API no lo recibe.
   Lleva **una sola** de estas dos formas, según el canal.

   Slack o Discord: basta la URL del webhook (el cuerpo por defecto lleva `text` y `content`).

   ```sh
   COIN_ALERT_WEBHOOK_URL=<URL del webhook>
   ```

   Telegram: la URL del bot y un cuerpo con el chat del grupo; `%s` es el mensaje.

   ```sh
   COIN_ALERT_WEBHOOK_URL=https://api.telegram.org/bot<token>/sendMessage
   COIN_ALERT_WEBHOOK_BODY={"chat_id":"<id del grupo>","text":"%s"}
   ```

2. Probar el canal: `/srv/coin/bin/alert-check.sh --test`. Debe llegar
   `[COIN <dominio>] mensaje de prueba…`.
3. Cron (`crontab -e`, junto al de respaldos):

   ```cron
   * * * * * /srv/coin/bin/alert-check.sh 2>&1 | logger -t coin-alert
   ```

**Listo:** el mensaje de prueba llegó y `journalctl -t coin-alert --since today` no tiene `ERROR`.
Sin `alert.env` el script solo escribe los avisos en el log (`sin webhook configurado`).

## 10. Pendiente para las próximas versiones del runbook

- Canal de alertas real (probablemente un grupo de Telegram del equipo): lo confirma el Gerente;
  después, `--test` con ese canal.
- Copia diaria de respaldos al Object Storage y su restauración (P6.1): el Gerente la baja y la
  descifra en su PC con su llave privada; el `.dump` descifrado pasa al servidor y se restaura con
  `db-restore.sh`. Sin esa llave y su frase, la copia no sirve.
- Comandos probados en staging, con el dominio real (P9), y el simulacro de QA.
