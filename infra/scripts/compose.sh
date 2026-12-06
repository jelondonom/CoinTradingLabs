#!/usr/bin/env bash
# `docker compose` con la versión desplegada (P7, docs/runbook.md): la compose y las imágenes del
# commit de $COIN_ROOT/state/current, con el archivo de secretos. Para operar en una línea:
#
#   compose.sh ps
#   compose.sh logs --since 15m api
#   compose.sh up -d --no-deps --wait api     recrea solo la API (vuelve a leer coin.env)
#   compose.sh restart market-data            reinicia sin releer coin.env
#
# No toma el candado de los otros scripts: sirve para mirar y para el plan B en pleno evento.

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

[ $# -gt 0 ] || die "uso: compose.sh <argumentos de docker compose>"
current="$(cat "$STATE_DIR/current" 2>/dev/null || true)"
[ -n "$current" ] || die "no hay un despliegue registrado en $STATE_DIR/current"
[ -d "$RELEASES_DIR/$current" ] || die "no está el código de $current en $RELEASES_DIR"

compose_in "$RELEASES_DIR/$current" "$@"
