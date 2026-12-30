# P9 — Guía del Gerente: Oracle Cloud y prueba de salida a Binance

Fecha: 2026-12-10 · Corregida: 2026-12-29 · Autor: Agente Arquitecto + DevOps · La sigue: el dueño,
del 4 al 6 de enero de 2027.

Lo que haces con tus manos antes de que el Arquitecto prepare staging, del 7 al 14 de enero (V5 de
`docs/infra/plan-v1.0.md`). Decisiones:

- **D-34:** Oracle, con una máquina Ampere A1.
- **D-35:** Telegram se deja para junio de 2027.
- **D-36:** solo el nivel gratuito (**Free Tier**), con la cuenta que ya existe y en su región de
  origen. No hay plan B de pago.

| Parte   | Qué                                         | Cuándo                                         |
| ------- | ------------------------------------------- | ---------------------------------------------- |
| A, B, C | Aviso de 1 USD, máquina y prueba de Binance | Del 4 al 6 de enero                            |
| E       | Puertos, IP y dominio                       | Del 4 al 6 de enero, si la C pasa              |
| G       | Dejarme entrar: la llave en `ssh-agent`     | G.1, una vez. G.2, cada día que yo trabaje ahí |
| F       | Llaves gpg para la copia externa            | Cuando yo te avise; no hace falta en enero     |
| D       | Telegram                                    | En junio de 2027                               |

Los nombres de botones y menús salen de la documentación oficial de Oracle
(<https://docs.oracle.com/en-us/iaas/Content/Compute/Tasks/launchinginstance.htm>, consultada el
2026-12-10). La consola los puede mostrar en otro orden. Si algo se ve distinto, anótalo: esta guía
se corrige con lo que veas.

Reglas:

- **Nada de "Upgrade" ni "Pay As You Go":** la cuenta se queda en Free Tier (D-36).
- **Lo secreto nunca va a un chat ni al repo:** la llave privada SSH, su frase de paso y, en junio,
  el token del bot. Van a tu gestor de contraseñas.
- Para encontrar una página de la consola, lo más fácil es escribir su nombre en la **barra de
  búsqueda** de arriba (por ejemplo, `Budgets` o `Instances`).

Tiempo estimado: unos 45 minutos, y 5 más para la parte G. Costo esperado: 0 USD.

## Límites del Free Tier que importan

Fuente: <https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm>.

- **Ampere A1:** 2 OCPU y 12 GB de memoria **en total**, sumando todas las máquinas de la cuenta.
  Staging con 2 OCPU usa todas las OCPU gratis: no queda espacio para otra máquina de producción.
  Cómo se resuelve producción lo decide el Gerente.
- **Disco:** 200 GB en total, sumando los discos de todas las máquinas.
- **Solo en la región de origen** de la cuenta.
- **Máquinas quietas:** Oracle puede recuperar una máquina gratis que pase 7 días por debajo del
  20 % de uso de CPU, red y memoria. Un staging sin uso puede caer ahí. Si pasa, se vuelve a crear
  con esta guía y `deploy.sh`.
- **"Out of capacity":** Oracle no tiene máquinas A1 libres en ese momento. Hay que esperar e
  intentar otra vez.

## A. Presupuesto con aviso de 1 USD

Si algo empieza a cobrar, te llega un correo.

1. En la barra de búsqueda, escribe `Budgets` y entra.
2. Pulsa **Create Budget**.
3. Llena así:
   - **Budget Scope:** Compartment.
   - **Name:** `coin-aviso-1usd`.
   - **Target Compartment:** la raíz de la cuenta (lleva el nombre de la cuenta).
   - **Schedule:** Monthly.
   - **Budget Amount:** `1`.
4. En **Budget Alert Rule (optional)**:
   - **Threshold Metric:** Actual Spend.
   - **Threshold Type:** Percentage of Budget.
   - **Threshold %:** `100`.
   - **Email Recipients:** tu correo.
5. Pulsa **Create**.

**Listo:** el presupuesto aparece en la lista de Budgets.

**Región de origen:** debe ser **Colombia Central (Bogota)**, `sa-bogota-1`. Es la que muestra la
consola arriba a la derecha al entrar, y aparece en los detalles de la cuenta (busca
`Tenancy details`). Si ves otra, avísame antes de seguir. En **Estados Unidos**, por ejemplo, Binance
está bloqueado (D-06) y la prueba de la parte C seguramente falla.

## B. Crear la máquina (será staging si la prueba pasa)

### B.1 Llave SSH, en tu PC

En PowerShell:

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\coin-oracle -C coin-oracle
Get-Content $HOME\.ssh\coin-oracle.pub
```

- `ssh-keygen` pide una **frase de paso**: ponla y guárdala en el gestor.
- El segundo comando muestra una línea que empieza con `ssh-ed25519`: es la **llave pública**, la
  que sí se puede compartir. Cópiala.
- El archivo `coin-oracle` (sin `.pub`) es la llave privada y nunca sale de tu PC.

### B.2 La máquina

1. En la barra de búsqueda, escribe `Instances` y entra. Pulsa **Create instance**.
2. **Basic Information:**
   - Nombre: `coin-staging`.
   - Imagen: pulsa **Change image** → **Ubuntu** → **Canonical Ubuntu 24.04** → **Select image**.
   - Forma: pulsa **Change shape** → **Virtual machine** → **Ampere** → **VM.Standard.A1.Flex**.
     **Number of OCPUs:** `2`. **Amount of memory (GB):** `4`. Pulsa **Select shape**.
3. **Security:** déjalo como viene.
4. **Networking:**
   - **Create new virtual cloud network** (con su subred nueva), con los nombres que proponga.
   - Revisa que esté marcado **Automatically assign public IPv4 address**.
   - **Add SSH Keys:** elige **Paste public keys** y pega la línea `ssh-ed25519 …`.
5. **Storage:** déjalo como viene (unos 50 GB).
6. **Review:** pulsa **Create**.
7. Cuando el estado diga **Running**, pulsa el nombre de la máquina y copia la **dirección IP
   pública**. Si no tiene IP pública, avísame: la red quedó privada.

### B.3 Entrar al servidor

En PowerShell. La primera vez pregunta si confías en el servidor: escribe `yes`.

```powershell
ssh -i $HOME\.ssh\coin-oracle ubuntu@<IP pública>
```

**Listo:** ves un prompt como `ubuntu@coin-staging:~$`.

## C. Prueba de salida a Binance (en el servidor)

Comprueba los tres WebSocket del feed (spot, precios de futuros por `/public` y velas de futuros por
`/market`) y los dos REST de velas que market-data pide al arrancar (ver
`docs/hosting-opciones.md`). Pega esto en la sesión SSH:

```sh
sudo apt-get update && sudo apt-get install -y docker.io
curl -s -o /dev/null -w 'spot klines %{http_code}\n' 'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1'
curl -s -o /dev/null -w 'futuros klines %{http_code}\n' 'https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1m&limit=1'
for u in wss://stream.binance.com:9443/ws/btcusdt@bookTicker 'wss://fstream.binance.com/public/stream?streams=btcusdt@bookTicker' 'wss://fstream.binance.com/market/stream?streams=btcusdt@kline_1m'; do
  sudo docker run --rm node:24-alpine node -e "const w=new WebSocket(process.argv[1]);w.onmessage=e=>{console.log('ok',process.argv[1].split('/')[2]);process.exit(0)};w.onerror=()=>{console.log('error',process.argv[1]);process.exit(1)};setTimeout(()=>{console.log('timeout',process.argv[1]);process.exit(1)},10000)" "$u"
done
```

**Pasa** si salen estas 5 líneas (la última, dos veces: precios y velas de futuros):

```text
spot klines 200
futuros klines 200
ok stream.binance.com:9443
ok fstream.binance.com
ok fstream.binance.com
```

Si pasa, la máquina queda como staging (P9-1) y el Arquitecto sigue con P9.

**No pasa** si sale `451`, `403`, `error` o `timeout` en cualquiera de las cinco líneas. En ese
caso:

1. Mándame las 5 líneas tal cual.
2. Borra la máquina: lista de **Instances** → menú de tres puntos de `coin-staging` →
   **Terminate**. Marca **Permanently delete the attached boot volume** y pulsa **Terminate
   Instance**. Sin esa casilla, Oracle guarda el disco.
3. No hay plan B de pago (D-36): el Gerente decide cómo seguir.

## D. Telegram: bot, grupo y chat_id (junio de 2027)

Pospuesto hasta junio de 2027 (D-35). Mientras tanto, `alert-check.sh` deja los avisos solo en el
log del servidor (runbook §9). Los pasos quedan aquí para ese momento:

1. En Telegram, abre **@BotFather** (el que tiene la insignia de verificado) y envía `/newbot`.
   - Nombre visible: `COIN Alertas`.
   - Usuario: uno que termine en `bot`, por ejemplo `coin_alertas_2027_bot`.
   - BotFather te da un **token** como `123456789:AA…`. Va al gestor, nunca a un chat.
2. Crea un **grupo nuevo** solo con el equipo que opera la plataforma, **nunca con participantes**
   (runbook §9). Agrega el bot.
3. En BotFather: `/setjoingroups`, eliges el bot y pones **Disable**. Así nadie más puede meterlo
   en otro grupo.
4. En el grupo, escribe `/start@<usuario_del_bot>`. Con la privacidad que trae por defecto, el bot
   solo recibe en grupos los comandos dirigidos a él.
5. En el servidor, saca el **chat_id**. El primer comando espera a que pegues el token y pulses
   Enter, sin mostrarlo ni dejarlo en el historial:

   ```sh
   read -rs T
   curl -s "https://api.telegram.org/bot$T/getUpdates" | grep -o '"chat":{"id":-[0-9]*' | sort -u
   ```

   El número negativo (por ejemplo `-1001234567890`) es el chat_id. Si sale vacío, vuelve a
   escribir el `/start@…` en el grupo y repite.

6. El token y el chat_id van a `/srv/coin/env/alert.env`, como dice el runbook §9. Después,
   `alert-check.sh --test`.
7. Si el grupo cambia (por ejemplo, se vuelve supergrupo), el chat_id puede cambiar. El `--test`
   lo detecta; se repite el paso 5.

## E. Red y dominio de staging (después de la prueba de Binance)

Se hace en este orden: E.1, E.2 y E.3. Al terminar, sigue la parte G y me mandas lo de la última
sección. El 7 de enero empiezo yo por SSH, solo con tu OK. El firewall dentro del servidor lo abro yo.

Nombres tomados de la documentación oficial de Oracle, consultada el 2026-12-12:
<https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/update-securitylist.htm> y
<https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/reserved-public-ip-assign.htm>. Los
marcados [SIN VERIFICAR] no salen ahí con ese nombre exacto.

### E.1 Abrir los puertos 80 y 443 (Security List)

Son las reglas de Oracle que dejan entrar tráfico a la máquina. Hoy solo entra SSH (puerto 22).
Caddy necesita el 80 para sacar el certificado y el 443 para la página.

1. En la barra de búsqueda, escribe `Virtual cloud networks` y entra. Arriba a la izquierda, elige
   el compartimento donde está `coin-staging`.
2. Pulsa la red que se creó con la máquina en B.2 (es la única, si no creaste otra).
3. Abre la pestaña **Security** y, ahí, **Security Lists** (en la consola antigua: **Resources** →
   **Security Lists**). Pulsa **Default Security List for …**.
4. Abre la pestaña **Security rules** y pulsa **Add Ingress Rules**.
5. Llena la primera regla y, con **+ Another Ingress Rule**, las otras dos:

   | Origen (Source CIDR) | Protocolo (IP Protocol) | Puerto de destino | Descripción  |
   | -------------------- | ----------------------- | ----------------- | ------------ |
   | `0.0.0.0/0`          | TCP                     | `80`              | `HTTP Caddy` |
   | `0.0.0.0/0`          | TCP                     | `443`             | `HTTPS`      |
   | `0.0.0.0/0`          | UDP                     | `443`             | `HTTP/3`     |
   - Un puerto por regla: el campo no acepta `80,443`.
   - **Stateless** sin marcar (como viene). El puerto de origen (Source Port Range), vacío.

6. Pulsa **Add Ingress Rules** abajo.
7. **No toques la regla del 22** y no abras ningún otro puerto: la base (5432), Redis (6379) y las
   apps nunca salen a internet.

**Listo:** en **Security rules** se ven las reglas del 22, 80 y 443 (TCP) y 443 (UDP).

### E.2 La IP pública: ¿fija o no?

Hay dos tipos. La **efímera** dura lo que dura la máquina: sigue igual si la apagas y la prendes,
pero se pierde si la máquina se borra. La **reservada** es fija hasta que tú la borres y se puede
pasar a otra máquina.

1. En la barra de búsqueda, escribe `Instances` y pulsa `coin-staging`.
2. Pestaña **Networking** → **Attached VNICs** → pulsa la VNIC → pestaña **IP administration**. Ahí
   se ve la IP pública y si es efímera o reservada [SIN VERIFICAR: el nombre de la columna].
3. Si es **efímera**, intenta volverla reservada. La IP cambia, así que hazlo antes de E.3:
   1. En esa fila, **⋮ (Actions)** → **Edit** → **Public IP type**: **No public IP** → **Update**.
      Oracle no deja asignar una reservada mientras haya otra IP pública en la VNIC.
   2. Otra vez **⋮ (Actions)** → **Edit** → **Public IP type**: **Reserved public IP** → **Create
      new Reserved IP Address**. **Public IP Name:** `coin-staging-ip`. **Create in
      Compartment:** el de la máquina. Pulsa **Update**.
   3. Copia la IP nueva. Con ella entras por SSH desde ahora; una sesión SSH abierta con la IP
      vieja se corta. La primera vez, SSH vuelve a preguntar si confías: escribe `yes`.
4. **Si la consola marca un costo, pide salir del Free Tier o da error, detente:** deja la IP
   efímera y anótalo. La documentación del Free Tier no dice si incluye la IP reservada. Con la
   IP efímera sirve igual; el runbook dirá cómo cambiar DuckDNS si algún día cambia.

**Listo:** tienes la IP pública y sabes si es reservada o efímera.

### E.3 El dominio en DuckDNS

1. Entra a <https://www.duckdns.org> e inicia sesión con una de las cuentas que ofrece (Google,
   GitHub, Twitter o reddit). Usa una cuenta tuya con verificación en dos pasos.
2. Escribe `cointradinglabs-staging` en el campo del subdominio y pulsa **add domain**
   [SIN VERIFICAR: el nombre del botón].
3. En la fila de `cointradinglabs-staging`, pon la IP pública de E.2 en la casilla de la IP y pulsa
   **update ip** [SIN VERIFICAR: el nombre del botón].
4. El **token** de DuckDNS aparece en esa misma página. Guárdalo en tu gestor de contraseñas: no
   me lo mandes ni lo pegues en un chat. Solo hace falta si la IP cambia.
5. Comprueba desde PowerShell, en tu PC (puede tardar unos minutos en responder):

   ```powershell
   nslookup cointradinglabs-staging.duckdns.org
   ```

**Listo:** `nslookup` responde con la IP pública de E.2.

## F. Llaves gpg para la copia fuera del servidor (C1 a C3)

Cuándo: cuando el Arquitecto te avise, antes de activar la copia diaria (P6.1). Unos 20 minutos, en
tu PC, en PowerShell.

Para qué: el servidor cifra cada noche la copia con tu **llave pública**. Solo tu **llave
privada**, con su frase, la abre. **La llave privada y su frase nunca van a un chat, al repo ni al
servidor.** Si las pierdes, ninguna copia se puede restaurar.

Se usan los comandos `gpg` que instala Gpg4win: son más exactos que los botones de Kleopatra, cuya
documentación oficial no está al día. Los comandos se probaron con GnuPG 2.4 el 2026-12-13.

### F.1 Instalar Gpg4win

1. Entra a <https://www.gpg4win.org>, pulsa **Download** y baja el instalador
   (`gpg4win-<versión>.exe`; el 2026-12-13 era la 5.1.2). La donación es opcional.
2. Comprueba que el archivo es el original. En PowerShell:

   ```powershell
   Get-FileHash $HOME\Downloads\gpg4win-5.1.2.exe -Algorithm SHA256
   ```

   El resultado debe ser igual al SHA-256 de esa versión en
   <https://www.gpg4win.org/package-integrity.html>. Si no es igual, no lo instales y avísame.

3. Instálalo con las opciones que trae.
4. Abre una PowerShell **nueva** y revisa que responde el `gpg` de Gpg4win (la ruta debe tener
   `GnuPG`):

   ```powershell
   (Get-Command gpg).Source
   ```

**Listo:** sale una ruta como `C:\Program Files\GnuPG\bin\gpg.exe`.

### F.2 La frase

En tu gestor de contraseñas, crea una entrada `COIN respaldos gpg` y genera ahí una frase larga
(por ejemplo, 6 palabras al azar o 24 caracteres). Sin esa frase la llave privada no sirve.

### F.3 Crear el par de llaves

```powershell
gpg --quick-generate-key "COIN respaldos" future-default default 2028-12-31
```

Se abre una ventana que pide la frase dos veces: pégala desde el gestor. La llave vence el
2028-12-31: después de esa fecha el servidor ya no puede cifrar con ella y la copia diaria falla y
avisa, pero las copias viejas se siguen abriendo.

**Listo:** al final sale `revocation certificate stored as '…\openpgp-revocs.d\<huella>.rev'`.

### F.4 La huella

```powershell
gpg --list-keys "COIN respaldos"
```

La línea de 40 letras y números bajo `pub` es la **huella**. Cópiala en la entrada del gestor. No es
secreta: mándamela; la comparo con la que escribe el servidor en cada copia.

### F.5 Exportar la llave pública

```powershell
gpg --armor --output $HOME\Desktop\coin-respaldos-publica.asc --export "COIN respaldos"
```

`coin-respaldos-publica.asc` no es secreto. Avísame cuando esté y yo la copio al servidor por SSH.

### F.6 Respaldar la llave privada (gestor + USB)

1. Exporta la privada. Pide la frase:

   ```powershell
   gpg --armor --output $HOME\Desktop\coin-respaldos-PRIVADA.asc --export-secret-keys "COIN respaldos"
   ```

2. Guarda en la entrada `COIN respaldos gpg` del gestor, como adjuntos (o pegando su texto en una
   nota segura si tu gestor no acepta adjuntos):
   - `coin-respaldos-PRIVADA.asc`;
   - el certificado de revocación, `$env:APPDATA\gnupg\openpgp-revocs.d\<huella>.rev`. Sirve para
     anular la llave si se filtra.
3. Copia esos dos archivos a una **USB** solo para esto, márcala y guárdala lejos del PC.
4. Borra la copia del escritorio (no pasa por la papelera):

   ```powershell
   Remove-Item $HOME\Desktop\coin-respaldos-PRIVADA.asc
   ```

La llave privada sigue también dentro de Gpg4win, en tu PC: ahí es donde abrirás las copias.

### F.7 Prueba: cifrar y abrir

```powershell
"prueba" | Out-File $HOME\Desktop\prueba.txt
gpg --recipient "COIN respaldos" --output $HOME\Desktop\prueba.txt.gpg --encrypt $HOME\Desktop\prueba.txt
gpg --output $HOME\Desktop\prueba-abierta.txt --decrypt $HOME\Desktop\prueba.txt.gpg
```

El último comando pide la frase. **Listo:** `prueba-abierta.txt` dice `prueba`. Después borra los
tres archivos de prueba.

## G. Dejarme entrar: la llave en `ssh-agent`

Los comandos del servidor los corro yo desde tu PC (S1 de `docs/infra/plan-v0.1.md`). Tu llave tiene una
frase de paso que yo nunca veo: la escribes tú, y Windows guarda la llave abierta en su programa
`ssh-agent`. Sin este paso no puedo entrar.

Los comandos para habilitarlo y cargar la llave son de la documentación oficial de Microsoft, consultada el
2026-12-29:
<https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_keymanagement>.
Cambia `Automatic` por `Manual`, para que el programa solo corra los días en que hace falta.

### G.1 Una sola vez: habilitar `ssh-agent`

Windows lo trae deshabilitado. Busca **PowerShell** en el menú de inicio, ábrelo con **Ejecutar como
administrador** y pega:

```powershell
Set-Service ssh-agent -StartupType Manual
```

Cierra esa ventana. Todo lo demás va en una PowerShell normal.

### G.2 Cada día que yo trabaje en el servidor

1. Carga la llave. Te pide la frase de paso:

   ```powershell
   Start-Service ssh-agent
   ssh-add $HOME\.ssh\coin-oracle
   ```

   **Listo:** sale `Identity added: …`.

2. Comprueba que entras **sin** que te pida la frase. Si pregunta si confías en el servidor, escribe
   `yes`. Sal con `exit`:

   ```powershell
   ssh ubuntu@<IP pública>
   ```

3. Escríbeme tu OK en el chat y deja el PC prendido, sin suspender, hasta que te avise.
4. Cuando te avise, quita la llave:

   ```powershell
   ssh-add -d $HOME\.ssh\coin-oracle
   ```

   **Listo:** sale `Identity removed: …`. Quítala cada día: mientras está cargada, cualquier programa
   abierto con tu usuario puede entrar al servidor sin la frase.

## Qué mandarle al Arquitecto

- La región de origen de la cuenta, si no es `sa-bogota-1`.
- Las 5 líneas de la prueba de Binance.
- Después de E: la IP pública, si quedó reservada o efímera, y que `nslookup` ya da esa IP.
- Después de G: que `ssh ubuntu@<IP pública>` entra sin pedir la frase.
- Después de F: la huella de la llave y que `coin-respaldos-publica.asc` está en tu escritorio.
- Lo que en la consola se vio distinto a esta guía.
- Nada secreto: ni la llave privada, ni frases de paso, ni tokens (tampoco el de DuckDNS), ni
  el archivo `coin-respaldos-PRIVADA.asc`.
