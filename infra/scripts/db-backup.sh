#!/usr/bin/env bash
# Respaldo de la base de producción (P6, ADR-0006).
#
#   db-backup.sh [motivo]     motivo: hourly, manual (por defecto), pre-deploy-<commit>…
#
# Escribe $COIN_ROOT/backups/coin-<fecha UTC>-<motivo>.dump (pg_dump -Fc, permisos 600), lo
# comprueba con `pg_restore --list` e imprime su ruta. Rotación: guarda los $COIN_BACKUP_KEEP (72)
# más recientes; el pre-deploy más reciente no cuenta hasta el siguiente despliegue. Redis no se
# respalda: guarda precios y límites, que se regeneran solos.
#
# Cron del servidor (lo instala el Gerente; ver docs/runbook.md):
#   0 * * * *    /srv/coin/bin/db-backup.sh hourly >> /srv/coin/backups/cron.log 2>&1
#   */15 * * * * /srv/coin/bin/db-backup.sh hourly >> /srv/coin/backups/cron.log 2>&1  (congreso)

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

reason="${1:-manual}"
[[ "$reason" =~ ^[a-z0-9-]{1,40}$ ]] || die "motivo inválido: $reason (minúsculas, números y -)"

# Si corre un despliegue o una restauración, este respaldo sobra (o saldría a medias): se omite.
if ! take_lock; then
  log "otro script de operación está corriendo: no respaldo ahora"
  exit 0
fi

pg="$(container_of postgres)"
[ -n "$pg" ] || die "el contenedor de postgres no está corriendo"

umask 077
mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/coin-$(date -u +%Y%m%dT%H%M%SZ)-$reason.dump"
[ -e "$file" ] && die "ya existe $file"
tmp="$file.partial"
at_exit "rm -f $(printf '%q' "$tmp")"

# Las variables POSTGRES_* son las del contenedor: no hace falta leer el archivo de secretos.
# shellcheck disable=SC2016
docker exec "$pg" sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >"$tmp"
docker exec -i "$pg" pg_restore --list <"$tmp" >/dev/null || die "el respaldo no se puede leer"
mv "$tmp" "$file"
chmod 600 "$file"
log "respaldo: $file ($(wc -c <"$file" | tr -d ' ') bytes)"

# Rotación. Los nombres empiezan por la fecha, así que el orden alfabético es el cronológico.
latest_pre_deploy="$(find "$BACKUP_DIR" -maxdepth 1 -name 'coin-*-pre-deploy-*.dump' | sort | tail -n 1)"
find "$BACKUP_DIR" -maxdepth 1 -name 'coin-*.dump' | sort -r |
  { grep -vxF "${latest_pre_deploy:-/nada}" || true; } |
  tail -n "+$((COIN_BACKUP_KEEP + 1))" |
  while IFS= read -r old; do
    rm -f "$old"
    log "rotación: borrado $old"
  done

printf '%s\n' "$file"
