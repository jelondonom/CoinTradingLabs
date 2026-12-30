#!/usr/bin/env bash
# Funciones comunes de los scripts de operación (P6, ADR-0006). Los demás scripts la cargan con
# `source`; no se ejecuta sola.
#
# Rutas del servidor (se pueden cambiar con variables para probar en local):
#   $COIN_ROOT/repo/        clon del repositorio (COIN_REPO)
#   $COIN_ROOT/releases/    código de cada commit desplegado (git archive)
#   $COIN_ROOT/env/coin.env archivo de secretos (COIN_ENV_FILE), permisos 600
#   $COIN_ROOT/backups/     respaldos de la base
#   $COIN_ROOT/state/       commit actual, anterior e historial
#   $COIN_ROOT/bin/         estos scripts, copiados del último despliegue (para cron)

set -euo pipefail

COIN_ROOT="${COIN_ROOT:-/srv/coin}"
COIN_REPO="${COIN_REPO:-$COIN_ROOT/repo}"
COIN_ENV_FILE="${COIN_ENV_FILE:-$COIN_ROOT/env/coin.env}"
COIN_BACKUP_KEEP="${COIN_BACKUP_KEEP:-72}"
# Las usan los scripts que cargan este archivo.
# shellcheck disable=SC2034
RELEASES_DIR="$COIN_ROOT/releases"
# shellcheck disable=SC2034
BACKUP_DIR="$COIN_ROOT/backups"
STATE_DIR="$COIN_ROOT/state"
BIN_DIR="$COIN_ROOT/bin"
COMPOSE_PROJECT=coin-prod
export COIN_ENV_FILE
# Git Bash (prueba local en Windows) no debe convertir rutas como /tmp dentro de los comandos.
export MSYS_NO_PATHCONV=1

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() {
  log "ERROR: $*"
  exit 1
}

# Limpieza al salir, por cualquier motivo: at_exit "<comando>".
_cleanup=()
_run_cleanup() {
  local command
  for command in "${_cleanup[@]}"; do eval "$command" || true; done
}
trap _run_cleanup EXIT
at_exit() { _cleanup+=("$1"); }

# Candado común: un solo script de operación a la vez (el cron de respaldos no debe correr en medio
# de una restauración). Los scripts que llama el que tiene el candado lo heredan
# (COIN_LOCK_HELD). Devuelve 1 si otro proceso vivo lo tiene.
LOCK_DIR="$COIN_ROOT/.lock"
take_lock() {
  local pid
  [ "${COIN_LOCK_HELD:-}" = 1 ] && return 0
  mkdir -p "$COIN_ROOT"
  if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    pid="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
    # Sin pid: otro proceso lo acaba de crear. Con pid vivo: está ocupado.
    if [ -z "$pid" ] || kill -0 "$pid" 2>/dev/null; then return 1; fi
    log "aviso: el candado era del proceso $pid, que ya no existe; lo tomo"
    rm -f "$LOCK_DIR/pid"
    rmdir "$LOCK_DIR" 2>/dev/null || true
    mkdir "$LOCK_DIR" 2>/dev/null || return 1
  fi
  printf '%s\n' "$$" >"$LOCK_DIR/pid"
  export COIN_LOCK_HELD=1
  at_exit "rm -f $(printf '%q' "$LOCK_DIR/pid"); rmdir $(printf '%q' "$LOCK_DIR")"
}
# `true` si otro proceso vivo tiene el candado (un deploy, un rollback o una restauración).
lock_busy() {
  local pid
  [ -d "$LOCK_DIR" ] || return 1
  pid="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
  [ -z "$pid" ] || kill -0 "$pid" 2>/dev/null
}
lock_or_die() {
  take_lock || die "otro script de operación está corriendo (candado $LOCK_DIR, pid $(cat "$LOCK_DIR/pid" 2>/dev/null || echo ?))"
}

is_git_bash() { case "$(uname -s)" in MINGW* | MSYS*) return 0 ;; *) return 1 ;; esac }

# Valor de una variable de un archivo KEY=valor, sin ejecutarlo (`source` correría su contenido):
# file_value <archivo> <variable>. Vacío si el archivo o la variable no existen.
file_value() {
  local value
  [ -f "$1" ] || return 0
  value="$(sed -n "s/^$2=//p" "$1" | tail -n 1 | tr -d '\r')"
  value="${value#\"}"
  value="${value%\"}"
  value="${value#\'}"
  value="${value%\'}"
  printf '%s' "$value"
}

# Valor de una variable del archivo de secretos.
env_value() { file_value "$COIN_ENV_FILE" "$1"; }

# Revisa el archivo de secretos antes de desplegar.
check_env_file() {
  [ -f "$COIN_ENV_FILE" ] || die "no existe el archivo de secretos $COIN_ENV_FILE"
  if is_git_bash; then
    log "aviso: Git Bash no tiene permisos POSIX; se omite la revisión de permisos 600"
  else
    local mode
    mode="$(stat -c '%a' "$COIN_ENV_FILE")"
    [ "$mode" = 600 ] || die "$COIN_ENV_FILE tiene permisos $mode; deben ser 600 (chmod 600)"
  fi
  [[ "$(env_value COIN_DOMAIN)" =~ ^[A-Za-z0-9.-]+$ ]] || die "COIN_DOMAIN falta o no es un dominio"
  [[ "$(env_value POSTGRES_USER)" =~ ^[A-Za-z0-9_]+$ ]] || die "POSTGRES_USER falta o no es válido"
  [[ "$(env_value POSTGRES_DB)" =~ ^[A-Za-z0-9_]+$ ]] || die "POSTGRES_DB falta o no es válido"
  # Va dentro de DATABASE_URL sin codificar (ADR-0006).
  [[ "$(env_value POSTGRES_PASSWORD)" =~ ^[A-Za-z0-9]{24,}$ ]] ||
    die "POSTGRES_PASSWORD debe tener al menos 24 caracteres, solo letras y números"
  local secret
  secret="$(env_value AUTH_TOKEN_SECRET)"
  [ "${#secret}" -ge 32 ] || die "AUTH_TOKEN_SECRET debe tener al menos 32 caracteres"
}

# docker compose con la compose y las imágenes de un release: compose_in <dir-del-release> args…
compose_in() {
  local release="$1"
  shift
  COIN_IMAGE_TAG="$(basename "$release")" docker compose --env-file "$COIN_ENV_FILE" \
    -f "$release/infra/compose.prod.yml" "$@"
}

# Id del contenedor de un servicio de la compose de producción, o vacío si no corre.
# container_of <servicio> --all: también si está parado (puede haber varios, uno por línea).
container_of() {
  local all=()
  if [ "${2:-}" = --all ]; then all=(--all); fi
  docker ps -q "${all[@]}" --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" \
    --filter "label=com.docker.compose.service=$1"
}

# Nombres de los checks en "down" de una respuesta de /health, uno por línea.
down_checks() { grep -oE '"[^"]+":"down"' <<<"$1" | cut -d '"' -f 2 || true; }

# Salud por Caddy, como la ve un participante. --resolve: funciona antes de cambiar el DNS.
# Falla si la API no está en "ok" o si market-data no responde. Si market-data sigue "degraded" al
# terminar la espera, por ejemplo por un feed de precios caído, avisa y pasa (Gerente, 2026-12-30).
check_health() {
  local domain path body attempt
  local insecure=()
  domain="$(env_value COIN_DOMAIN)"
  # Solo en local: el certificado de localhost es de la CA interna de Caddy.
  if [ "$domain" = localhost ]; then insecure=(--insecure); fi
  for path in /api/health /market/health; do
    attempt=0
    until body="$(curl -fsS --max-time 5 "${insecure[@]}" --resolve "$domain:443:127.0.0.1" \
      "https://$domain$path" 2>/dev/null)" && [[ "$body" == *'"status":"ok"'* ]]; do
      attempt=$((attempt + 1))
      if [ "$attempt" -ge "${COIN_HEALTH_ATTEMPTS:-20}" ]; then
        if [ "$path" = /market/health ] && [[ "$body" == *'"status":"degraded"'* ]]; then
          log "AVISO: market-data quedó degradado (caído: $(down_checks "$body" | paste -sd ,)). Sigo; runbook §5.2."
          continue 2
        fi
        log "salud: $path no responde ok"
        return 1
      fi
      sleep 3
    done
    log "salud: $path ok"
  done
}

# Lee un migration.sql por la entrada e imprime por qué no es compatible hacia atrás, o nada.
# Revisa sentencia por sentencia, sin comentarios. Lo que toca tablas creadas en la misma migración
# no cuenta: el código anterior no las usa. Ante la duda, marca: así solo se pierde la vuelta
# automática, nunca se vuelve a un código que no puede escribir en la base.
migration_incompatibility() {
  awk '
    { sub(/--.*/, ""); sql = sql " " $0 }
    function table_after(s, re,    t) {
      if (!match(s, re)) return ""
      t = substr(s, RSTART, RLENGTH); sub(/.* /, "", t); return t
    }
    END {
      n = split(toupper(sql), st, ";")
      for (i = 1; i <= n; i++) {
        gsub(/[[:space:]]+/, " ", st[i]); sub(/^ /, "", st[i])
        if (st[i] ~ /^CREATE TABLE /) {
          t = st[i]; sub(/^CREATE TABLE (IF NOT EXISTS )?/, "", t); sub(/[ (].*/, "", t)
          created[t] = 1
        }
      }
      for (i = 1; i <= n; i++) {
        s = st[i]
        altered = table_after(s, "^ALTER TABLE (ONLY )?(IF EXISTS )?[^ ]+")
        indexed = table_after(s, " ON (ONLY )?[^ (]+")
        if (s ~ /DROP (TABLE|COLUMN|TYPE) /) { print "borra una tabla, columna o tipo"; exit }
        if (s ~ /RENAME (COLUMN |TO |VALUE )/ && s !~ /^ALTER INDEX /) { print "renombra"; exit }
        if (s ~ /ALTER COLUMN [^ ]+ (SET DATA )?TYPE /) { print "cambia un tipo"; exit }
        if (s ~ /SET NOT NULL/) { print "SET NOT NULL"; exit }
        if (s ~ /ALTER COLUMN [^ ]+ DROP DEFAULT/) { print "quita un DEFAULT"; exit }
        m = split(s, parts, /ADD COLUMN /)
        for (j = 2; j <= m; j++) {
          if (parts[j] ~ /NOT NULL/ && parts[j] !~ /DEFAULT/) { print "columna NOT NULL sin DEFAULT"; exit }
        }
        if (s ~ /^CREATE UNIQUE INDEX / && !(indexed in created)) { print "índice único en tabla existente"; exit }
        if (s ~ /ADD CONSTRAINT [^ ]+ (UNIQUE|CHECK)/ && !(altered in created)) { print "restricción UNIQUE o CHECK en tabla existente"; exit }
      }
    }'
}

# Migraciones nuevas de <release-nuevo> que no son compatibles hacia atrás con <release-viejo>
# (ADR-0006). Imprime "nombre (motivo)" por línea. El marcador `-- coin:incompatible` también cuenta.
incompatible_migrations() {
  local old="$1" new="$2" dir name reason
  for dir in "$new"/apps/api/prisma/migrations/*/; do
    name="$(basename "$dir")"
    [ -f "$dir/migration.sql" ] || continue
    [ -d "$old/apps/api/prisma/migrations/$name" ] && continue
    if grep -qi 'coin:incompatible' "$dir/migration.sql"; then
      reason="marcada coin:incompatible"
    else
      reason="$(migration_incompatibility <"$dir/migration.sql")"
    fi
    [ -z "$reason" ] || printf '%s (%s)\n' "$name" "$reason"
  done
}

# Copia los scripts de un release a $BIN_DIR sin pisar el archivo que está corriendo: cada archivo
# se reemplaza con `mv`, que cambia el archivo entero de una vez.
install_scripts() {
  local src="$1/infra/scripts" tmp f
  [ -d "$src" ] || return 0
  mkdir -p "$BIN_DIR"
  tmp="$(mktemp -d "$COIN_ROOT/.bin.XXXXXX")"
  cp -R "$src/." "$tmp/"
  chmod +x "$tmp"/*.sh
  for f in "$tmp"/*; do mv -f "$f" "$BIN_DIR/"; done
  rmdir "$tmp"
}

record() {
  mkdir -p "$STATE_DIR"
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$STATE_DIR/history.log"
}
