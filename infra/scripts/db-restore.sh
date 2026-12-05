#!/usr/bin/env bash
# Restaura un respaldo en la base de producción (P6, ADR-0006). BORRA la base actual.
#
#   db-restore.sh <archivo.dump> --yes
#
# 1. Respaldo de seguridad de la base actual (motivo pre-restore).
# 2. Para `api` y `market-data`.
# 3. Recrea la base vacía y restaura el archivo.
# 4. Reconcilia (docs/engine-rules.md §9): en cada cuenta, `balance` es la suma de
#    `ledger_entries.amount` y no es negativo. Si falla, sale con error y deja la API apagada.
# 5. Si pasa, arranca `market-data` y `api` y revisa la salud.
#
# Necesita la compose de producción levantada al menos con `postgres` (en un servidor nuevo:
# primero deploy.sh, que crea la base vacía, y después este script).

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

file="${1:-}"
[ -n "$file" ] && [ -f "$file" ] || die "uso: db-restore.sh <archivo.dump> --yes"
[ "${2:-}" = --yes ] || die "esto borra la base actual; repite el comando con --yes al final"
lock_or_die

pg="$(container_of postgres)"
[ -n "$pg" ] || die "el contenedor de postgres no está corriendo"
docker exec -i "$pg" pg_restore --list <"$file" >/dev/null || die "$file no es un respaldo válido"

log "1/5 respaldo de seguridad de la base actual"
safety="$("$(dirname "$0")/db-backup.sh" pre-restore)"

log "2/5 parando api y market-data"
# También los ya parados (por ejemplo, tras una restauración fallida): al final se arrancan.
apps=()
for service in api market-data; do
  while IFS= read -r id; do
    [ -n "$id" ] || continue
    docker stop "$id" >/dev/null
    apps+=("$id")
  done <<<"$(container_of "$service" --all)"
done

# Si algo falla de aquí en adelante, la API queda apagada y la base puede estar a medias.
broken() {
  log "ERROR: $1. api y market-data quedan apagados."
  log "para volver a la base de antes: $0 $safety --yes"
  exit 1
}

# Variables POSTGRES_* del contenedor, no del shell.
# shellcheck disable=SC2016
psql_in() { docker exec -i "$pg" sh -c 'psql -X -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }

log "3/5 recreando la base y restaurando $file"
# shellcheck disable=SC2016
docker exec "$pg" sh -c \
  'dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"' ||
  broken "no se pudo recrear la base"
# shellcheck disable=SC2016
docker exec -i "$pg" sh -c \
  'pg_restore --no-owner --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <"$file" ||
  broken "pg_restore falló y la base quedó a medias"

log "4/5 reconciliando saldos con el libro contable"
summary="$(psql_in <<'SQL'
SELECT (SELECT count(*) FROM accounts) || ' cuentas, ' ||
       (SELECT count(*) FROM ledger_entries) || ' asientos';
SQL
)"
log "restaurado: $summary"
bad="$(psql_in <<'SQL'
SELECT a.id || ' balance=' || a.balance || ' suma=' || coalesce(l.total, 0)
FROM accounts a
LEFT JOIN (SELECT account_id, sum(amount) AS total FROM ledger_entries GROUP BY account_id) l
  ON l.account_id = a.id
WHERE a.balance <> coalesce(l.total, 0) OR a.balance < 0
ORDER BY a.id
LIMIT 20;
SQL
)"
if [ -n "$bad" ]; then
  printf '%s\n' "$bad" >&2
  broken "reconciliación fallida: hay cuentas cuyo saldo no cuadra (arriba, máximo 20)"
fi
log "reconciliación ok: todas las cuentas cuadran"

log "5/5 arrancando market-data y api"
if [ "${#apps[@]}" -gt 0 ]; then
  docker start "${apps[@]}" >/dev/null
  check_health || die "la salud no responde ok después de restaurar"
else
  log "api y market-data no estaban corriendo: levántalos con deploy.sh o rollback.sh"
fi
log "restauración terminada"
