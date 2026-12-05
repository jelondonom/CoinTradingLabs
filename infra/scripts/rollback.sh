#!/usr/bin/env bash
# Vuelve al commit desplegado antes del actual (P6, ADR-0006). Meta: menos de 5 minutos.
#
#   rollback.sh [--force]
#
# Usa las imágenes y la compose que ya están en el servidor, sin build, y no toca la base: las
# migraciones deben ser compatibles hacia atrás. Si el commit actual trae una migración que no lo
# parece, se detiene; restaura primero el respaldo pre-deploy (db-restore.sh) y repite con --force.

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

force="${1:-}"
[ -z "$force" ] || [ "$force" = --force ] || die "uso: rollback.sh [--force]"
lock_or_die
started=$SECONDS

current="$(cat "$STATE_DIR/current" 2>/dev/null || true)"
previous="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"
[ -n "$previous" ] || die "no hay un despliegue anterior registrado en $STATE_DIR/previous"
release="$RELEASES_DIR/$previous"
[ -d "$release" ] || die "no está el código de $previous en $release; usa deploy.sh $previous"
for image in coin-caddy coin-api coin-market-data; do
  docker image inspect "$image:$previous" >/dev/null 2>&1 ||
    die "falta la imagen $image:$previous; usa deploy.sh $previous"
done

if [ -n "$current" ] && [ -z "$force" ]; then
  incompatible="$(incompatible_migrations "$release" "$RELEASES_DIR/$current")"
  if [ -n "$incompatible" ]; then
    log "la migración ($incompatible) de $current no es compatible hacia atrás"
    log "repite con --force y después restaura el respaldo pre-deploy-$current con db-restore.sh"
    exit 1
  fi
fi

log "volviendo de ${current:-?} a $previous"
healthy=true
compose_in "$release" up -d --wait --no-build --remove-orphans || healthy=false
# Ya corren las imágenes de $previous: el estado lo dice aunque la salud falle.
printf '%s\n' "$previous" >"$STATE_DIR/current"
printf '%s\n' "$current" >"$STATE_DIR/previous"
record "rollback a $previous (antes $current)"
# Los scripts de $BIN_DIR no se cambian: los del commit anterior pueden ser más viejos.
if [ "$healthy" = true ] && check_health; then
  log "rollback a $previous en $((SECONDS - started)) s"
  exit 0
fi
if [ -n "$force" ]; then
  die "la salud de $previous no responde ok: si vienes de una migración no compatible, sigue con db-restore.sh y el respaldo pre-deploy-$current"
fi
die "la salud de $previous no responde ok"
