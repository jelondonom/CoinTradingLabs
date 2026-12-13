#!/usr/bin/env bash
# Despliega un commit en el servidor (P6, ADR-0006).
#
#   deploy.sh <commit>
#
# 1. Revisa el archivo de secretos (permisos 600, POSTGRES_PASSWORD, AUTH_TOKEN_SECRET…).
# 2. Copia el código del commit a $COIN_ROOT/releases/<commit> y construye sus imágenes.
# 3. Respaldo previo (motivo pre-deploy-<commit>), si ya hay base, justo antes de migrar.
# 4. Migra (`run --rm migrate`), carga la semilla de producción (los instrumentos del contrato; se
#    puede repetir y no crea cuentas) y levanta todo (`up -d --wait`).
# 5. Revisa la salud por Caddy y guarda el commit actual y el anterior.
#
# Si la salud falla, vuelve solo a las imágenes del commit anterior. Las migraciones deben ser
# compatibles hacia atrás (ADR-0006): si una migración nueva no lo parece, el script se detiene
# sin revertir y dice cómo restaurar el respaldo previo.
#
# Primera vez en un servidor nuevo: /srv/coin/repo/infra/scripts/deploy.sh <commit>. Después,
# /srv/coin/bin/deploy.sh <commit>.

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

[ $# -eq 1 ] || die "uso: deploy.sh <commit>"
lock_or_die
started=$SECONDS

log "1/5 revisando $COIN_ENV_FILE"
check_env_file

git -C "$COIN_REPO" fetch --quiet origin || log "aviso: git fetch falló; uso lo que ya tiene el clon"
sha="$(git -C "$COIN_REPO" rev-parse --verify --quiet "$1^{commit}")" || die "no encuentro el commit $1"
tag="${sha:0:12}"
release="$RELEASES_DIR/$tag"
previous="$(cat "$STATE_DIR/current" 2>/dev/null || true)"
[ "$previous" != "$tag" ] || die "$tag ya está desplegado"

log "2/5 código de $tag y build de sus imágenes"
if [ ! -d "$release" ]; then
  mkdir -p "$RELEASES_DIR"
  rm -rf "$release.partial"
  mkdir "$release.partial"
  git -C "$COIN_REPO" archive "$sha" | tar -x -C "$release.partial"
  mv "$release.partial" "$release"
fi
compose_in "$release" --profile migrate build

# Después del build y justo antes de migrar: lo que se opere durante el build queda en el respaldo.
backup=""
if [ -n "$(container_of postgres)" ]; then
  log "3/5 respaldo previo"
  backup="$("$(dirname "$0")/db-backup.sh" "pre-deploy-$tag")"
else
  log "3/5 sin base corriendo (primer despliegue): no hay nada que respaldar"
fi

incompatible=""
if [ -n "$previous" ]; then
  incompatible="$(incompatible_migrations "$RELEASES_DIR/$previous" "$release")"
  [ -z "$incompatible" ] || log "aviso: migraciones que no parecen compatibles hacia atrás: $incompatible"
fi

restore_hint() {
  if [ -n "$backup" ]; then
    log "para restaurar la base de antes del despliegue: $BIN_DIR/db-restore.sh $backup --yes"
  fi
}

save_state() {
  mkdir -p "$STATE_DIR"
  [ -z "$previous" ] || printf '%s\n' "$previous" >"$STATE_DIR/previous"
  printf '%s\n' "$tag" >"$STATE_DIR/current"
}

# Sin la salud de este commit: revierte a las imágenes anteriores o se detiene.
fail() {
  log "ERROR: $1"
  if [ -z "$previous" ]; then
    die "primer despliegue fallido: no hay versión anterior a la que volver"
  fi
  if [ -n "$incompatible" ]; then
    # Corren las imágenes de este commit: el estado lo dice, para que rollback.sh vuelva bien.
    save_state
    record "deploy $tag fallido, sin revertir: migración no compatible: $incompatible"
    log "no se revierte solo: migración no compatible hacia atrás: $incompatible"
    log "para volver a $previous, en este orden:"
    log "  1. $BIN_DIR/rollback.sh --force"
    log "  2. $BIN_DIR/db-restore.sh ${backup:-<respaldo pre-deploy>} --yes"
    exit 1
  fi
  log "revirtiendo a $previous"
  if compose_in "$RELEASES_DIR/$previous" up -d --wait --no-build --remove-orphans && check_health; then
    record "deploy $tag fallido; revertido a $previous"
    die "el despliegue de $tag falló; sigue $previous"
  fi
  restore_hint
  die "el despliegue de $tag falló y la vuelta a $previous tampoco respondió"
}

log "4/5 migraciones y arranque"
if ! compose_in "$release" --profile migrate run --rm -e PRISMA_HIDE_UPDATE_MESSAGE=1 migrate; then
  log "ERROR: las migraciones de $tag fallaron; los contenedores siguen en ${previous:-ninguno}"
  restore_hint
  exit 1
fi
# Con la imagen nueva de la API, antes de que market-data lea los instrumentos. En producción no
# crea la competencia ni las cuentas de prueba (apps/api/src/db/seed.ts).
if ! compose_in "$release" run --rm --no-deps api node dist/db/seed.js; then
  die "la semilla de $tag falló; los contenedores siguen en ${previous:-ninguno}"
fi
compose_in "$release" up -d --wait --remove-orphans || fail "los contenedores de $tag no quedaron sanos"

log "5/5 salud"
check_health || fail "la salud de $tag no responde ok"

save_state
record "deploy $tag (antes ${previous:-ninguno})"
install_scripts "$release"
log "desplegado $tag en $((SECONDS - started)) s (anterior: ${previous:-ninguno})"
