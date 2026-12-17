#!/usr/bin/env bash
# Copia diaria de un respaldo fuera del servidor, cifrada (P6.1, decisiones C1 a C3 del Gerente).
#
#   db-offsite.sh
#
# 1. Toma el respaldo más reciente de $COIN_ROOT/backups (`coin-*.dump`, ya completo) y lo comprueba
#    con `pg_restore --list`.
# 2. Lo cifra con la llave PÚBLICA gpg del Gerente, directo desde su archivo (`--recipient-file`).
#    Nunca usa una llave privada: si el archivo de la llave trae una, se niega. Sin la llave privada del Gerente y su
#    frase, la copia no se puede abrir.
# 3. Lo sube con un PUT a la URL pre-autenticada de solo escritura del Object Storage, como
#    <respaldo>.gpg. La URL no aparece en `ps` ni en el log.
# Sale con 1 si falla gpg, la subida o `pg_restore --list`. Si el respaldo más reciente ya se subió,
# no hace nada.
#
# Configuración en $COIN_ROOT/env/offsite.env (COIN_OFFSITE_ENV_FILE), permisos 600; nunca en el repo:
#   COIN_OFFSITE_URL=https://objectstorage.<región>.oraclecloud.com/p/<…>/n/<…>/b/<bucket>/o/
#   COIN_OFFSITE_PUBLIC_KEY=/srv/coin/env/offsite-publica.asc   (por defecto)
#   COIN_OFFSITE_MAX_MB=450                                      (por defecto)
#
# Cron del servidor (lo instala el Gerente; ver docs/runbook.md §4), media hora después del respaldo:
#   30 3 * * * /srv/coin/bin/db-offsite.sh 2>&1 | logger -t coin-offsite

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

OFFSITE_ENV_FILE="${COIN_OFFSITE_ENV_FILE:-$COIN_ROOT/env/offsite.env}"

# Una sola copia a la vez (el cron y una manual).
mkdir -p "$STATE_DIR"
if command -v flock >/dev/null; then
  exec 9>"$STATE_DIR/offsite.lock"
  flock -n 9 || {
    log "otra copia fuera del servidor está corriendo: no hago nada"
    exit 0
  }
fi

# --- Configuración ---
[ -f "$OFFSITE_ENV_FILE" ] || die "no existe $OFFSITE_ENV_FILE (ver runbook §4)"
if ! is_git_bash; then
  mode="$(stat -c '%a' "$OFFSITE_ENV_FILE")"
  [ "$mode" = 600 ] || die "$OFFSITE_ENV_FILE tiene permisos $mode; deben ser 600 (chmod 600)"
fi
url="$(file_value "$OFFSITE_ENV_FILE" COIN_OFFSITE_URL)"
key="$(file_value "$OFFSITE_ENV_FILE" COIN_OFFSITE_PUBLIC_KEY)"
key="${key:-$COIN_ROOT/env/offsite-publica.asc}"
max_mb="$(file_value "$OFFSITE_ENV_FILE" COIN_OFFSITE_MAX_MB)"
max_mb="${max_mb:-450}"
[[ "$max_mb" =~ ^[1-9][0-9]{0,5}$ ]] || die "COIN_OFFSITE_MAX_MB no es un número de MB"
# Solo el Object Storage de Oracle, para que un error de copia no mande el respaldo a otro lado.
# http://127.0.0.1 o localhost: solo para probar en local.
oci_url='^https://objectstorage\.[a-z0-9-]+\.oraclecloud\.com/p/[^/"[:space:]]+/n/[^/"[:space:]]+/b/[^/"[:space:]]+/o/$'
local_url='^http://(127\.0\.0\.1|localhost):[0-9]+/[^"[:space:]]*/o/$'
[[ "$url" =~ $oci_url || "$url" =~ $local_url ]] ||
  die "COIN_OFFSITE_URL falta o no es una URL pre-autenticada de un bucket (termina en /o/)"
[ -f "$key" ] || die "no existe la llave pública $key"
command -v gpg >/dev/null || die "falta gpg (sudo apt-get install gnupg)"

# --- Respaldo más reciente ---
# Los nombres empiezan por la fecha UTC: el orden alfabético es el cronológico. Los `.partial` de un
# respaldo en curso no cuentan.
source_file="$(find "$BACKUP_DIR" -maxdepth 1 -name 'coin-*.dump' 2>/dev/null | sort | tail -n 1)"
[ -n "$source_file" ] || die "no hay respaldos en $BACKUP_DIR"
name="$(basename "$source_file").gpg"
if [ "$(cat "$STATE_DIR/offsite-last" 2>/dev/null || true)" = "$name" ]; then
  log "copia fuera del servidor: $name ya se subió; no hay un respaldo más nuevo"
  exit 0
fi

pg="$(container_of postgres 2>/dev/null | head -n 1 || true)"
[ -n "$pg" ] || die "el contenedor de postgres no está corriendo: no puedo comprobar el respaldo"
docker exec -i "$pg" pg_restore --list <"$source_file" >/dev/null ||
  die "pg_restore --list: $source_file no se puede leer"

# --- Cifrado, solo con la llave pública ---
umask 077
work="$(mktemp -d "$COIN_ROOT/.offsite.XXXXXX")"
at_exit "rm -rf $(printf '%q' "$work")"
mkdir "$work/gnupg"
# --no-autostart: cifrar con la llave pública no necesita el agente de gpg, y así no queda ningún
# proceso suelto.
gpg_tmp() { gpg --batch --quiet --no-tty --no-autostart --homedir "$work/gnupg" "$@"; }

private_key_refused="$key trae una llave PRIVADA: en el servidor solo va la pública. Bórrala y avisa al Gerente"
if grep -q 'PRIVATE KEY BLOCK' "$key"; then die "$private_key_refused"; fi
key_info="$(gpg_tmp --with-colons --show-keys "$key" 2>/dev/null)" ||
  die "gpg no pudo leer la llave $key"
if grep -qE '^(sec|ssb):' <<<"$key_info"; then die "$private_key_refused"; fi
[ "$(grep -c '^pub:' <<<"$key_info")" = 1 ] || die "$key debe traer exactamente una llave pública"
fingerprint="$(awk -F: '$1 == "fpr" { print $10; exit }' <<<"$key_info")"

encrypted="$work/$name"
# `pg_dump -Fc` ya viene comprimido. `--recipient-file`: cifra con el archivo de la llave, sin
# importarla en ningún llavero.
gpg_tmp --compress-algo none --recipient-file "$key" --output "$encrypted" --encrypt "$source_file" ||
  die "gpg no pudo cifrar (¿la llave venció o no sirve para cifrar?)"
# Comprueba que quedó cifrado para esa llave: sin la privada, gpg solo puede leer los destinatarios.
recipients="$(gpg_tmp --list-packets "$encrypted" 2>&1 || true)"
encryption_keys="$(awk -F: '$1 == "sub" || $1 == "pub" { print $5 }' <<<"$key_info")"
recipient_keys="$(grep -oE 'keyid [0-9A-F]{16}' <<<"$recipients" | awk '{ print $2 }' || true)"
grep -qxF "$encryption_keys" <<<"$recipient_keys" ||
  die "gpg: la copia cifrada no es para la llave $fingerprint"

size="$(wc -c <"$encrypted" | tr -d ' ')"
if [ "$size" -gt $((max_mb * 1024 * 1024)) ]; then
  die "la copia cifrada pesa $size bytes, más que COIN_OFFSITE_MAX_MB ($max_mb MB): no la subo"
fi

# --- Subida ---
upload_file="$encrypted"
# Solo en la prueba local: el curl de Git Bash es de Windows y no entiende rutas /c/….
if is_git_bash; then upload_file="$(cygpath -m "$encrypted")"; fi
# La URL va por la entrada (-K -), no por argumentos: no aparece en `ps`. curl no la escribe en sus
# errores.
if ! printf 'url = "%s%s"\n' "$url" "$name" |
  curl -fsS --max-time 1800 --retry 3 -K - -X PUT -H 'Content-Type: application/octet-stream' \
    --upload-file "$upload_file" -o /dev/null; then
  die "la subida de $name falló"
fi
printf '%s\n' "$name" >"$STATE_DIR/offsite-last"
record "copia fuera del servidor $name"
log "copia fuera del servidor: $name ($size bytes), cifrada para la llave $fingerprint"
