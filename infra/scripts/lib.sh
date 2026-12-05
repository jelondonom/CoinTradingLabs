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

is_git_bash() { case "$(uname -s)" in MINGW* | MSYS*) return 0 ;; *) return 1 ;; esac }

# Valor de una variable del archivo de secretos, sin ejecutarlo (`source` correría su contenido).
env_value() {
  local value
  value="$(sed -n "s/^$1=//p" "$COIN_ENV_FILE" | tail -n 1 | tr -d '\r')"
  value="${value#\"}"
  value="${value%\"}"
  value="${value#\'}"
  value="${value%\'}"
  printf '%s' "$value"
}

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
# container_of <servicio> --all: también si está parado.
container_of() {
  local all=()
  if [ "${2:-}" = --all ]; then all=(--all); fi
  docker ps -q "${all[@]}" --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" \
    --filter "label=com.docker.compose.service=$1"
}

# Salud por Caddy, como la ve un participante. --resolve: funciona antes de cambiar el DNS.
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
        log "salud: $path no responde ok"
        return 1
      fi
      sleep 3
    done
    log "salud: $path ok"
  done
}

# Migraciones nuevas de <release-nuevo> que no son compatibles hacia atrás con <release-viejo>
# (ADR-0006). Imprime sus nombres. Patrón conservador: ante la duda, no se revierte solo.
incompatible_migrations() {
  local old="$1" new="$2" dir name
  for dir in "$new"/apps/api/prisma/migrations/*/; do
    name="$(basename "$dir")"
    [ -f "$dir/migration.sql" ] || continue
    [ -d "$old/apps/api/prisma/migrations/$name" ] && continue
    if grep -qiE 'DROP[[:space:]]+(TABLE|COLUMN|TYPE)|RENAME|ALTER[[:space:]]+COLUMN[^;]*[[:space:]]TYPE[[:space:]]|SET[[:space:]]+NOT[[:space:]]+NULL|coin:incompatible' \
      "$dir/migration.sql"; then
      printf '%s\n' "$name"
    fi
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
