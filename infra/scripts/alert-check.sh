#!/usr/bin/env bash
# Alertas del servidor (D-32, ADR-0006, docs/runbook.md §9). Corre por cron cada minuto:
#
#   * * * * * /srv/coin/bin/alert-check.sh 2>&1 | logger -t coin-alert
#   alert-check.sh --test       manda un mensaje de prueba al canal
#
# Revisa tres cosas:
# 1. en los logs de `api`: el aviso de login del 50 % del techo de fallos de una IP y la foto del
#    ranking vencida (más de 15 min tarde; la decisión es del Gerente);
# 2. los feeds de precios, spot y futuros por separado (checks `feed…` de `/market/health`);
# 3. la salud de `api` y `market-data` por Caddy (`degraded` o sin respuesta).
# Avisa al pasar de bien a mal y al recuperarse; mientras siga mal, un recordatorio cada
# $COIN_ALERT_REMIND_SECONDS (900). Durante un deploy, un rollback o una restauración no revisa la
# salud: esas caídas son esperadas.
#
# El canal es SOLO del equipo que opera la plataforma, nunca de los participantes: los avisos dan
# pistas a quien quiera hacer trampa (Gerente, 2026-12-06).
#
# Webhook en $COIN_ROOT/env/alert.env (permisos 600), que solo lee este script (la API no lo
# recibe):
#   COIN_ALERT_WEBHOOK_URL=https://…
#   COIN_ALERT_WEBHOOK_BODY={"chat_id":"<id>","text":"%s"}     opcional; %s es el mensaje
# El cuerpo por defecto, {"text":"%s","content":"%s"}, sirve para Slack (text) y Discord
# (content); Telegram necesita su chat_id en el cuerpo. Sin URL, los avisos solo van al log.

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

COIN_ALERT_ENV_FILE="${COIN_ALERT_ENV_FILE:-$COIN_ROOT/env/alert.env}"
COIN_ALERT_REMIND_SECONDS="${COIN_ALERT_REMIND_SECONDS:-900}"
ALERT_DIR="$STATE_DIR/alerts"
DEFAULT_BODY='{"text":"%s","content":"%s"}'
LOGIN_PATTERN='pasó del 50 % de su techo'
# Campo fijo que la API pone en el error de una foto del ranking vencida (tarea 9 del Backend).
RANKING_PATTERN='"alert":"leaderboard_snapshot_expired"'
# Un feed está en "down" hasta su primer tick: recién arrancado no es una caída.
FEED_GRACE_SECONDS=60

domain="$(env_value COIN_DOMAIN)"
[ -n "$domain" ] || die "falta COIN_DOMAIN en $COIN_ENV_FILE"
prefix="[COIN $domain]"
insecure=()
# Solo en local: el certificado de localhost es de la CA interna de Caddy.
if [ "$domain" = localhost ]; then insecure=(--insecure); fi
failed=0
umask 077
mkdir -p "$ALERT_DIR"

if [ -f "$COIN_ALERT_ENV_FILE" ] && ! is_git_bash; then
  mode="$(stat -c '%a' "$COIN_ALERT_ENV_FILE")"
  [ "$mode" = 600 ] || log "aviso: $COIN_ALERT_ENV_FILE tiene permisos $mode; deben ser 600"
fi

# Quita lo que rompería el JSON del cuerpo: comillas, barras invertidas y caracteres de control.
json_safe() {
  local text="${1//[\"\\]/}"
  printf '%s' "$text" | tr -d '\000-\037'
}

# Cambia cada %s de la plantilla por el mensaje. Sin ${var//…}: en bash 5.2 el reemplazo trata
# `&` como especial.
render() {
  local template="$1" message="$2" out=""
  while [[ "$template" == *'%s'* ]]; do
    out+="${template%%'%s'*}$message"
    template="${template#*'%s'}"
  done
  printf '%s' "$out$template"
}

# Manda un aviso. Devuelve 1 si el webhook falla: el estado no se guarda y se reintenta en la
# próxima vuelta. La URL nunca va al log (puede llevar un token).
send() {
  local message="$prefix $1" url template body_file
  url="$(file_value "$COIN_ALERT_ENV_FILE" COIN_ALERT_WEBHOOK_URL)"
  if [ -z "$url" ]; then
    log "sin webhook configurado: $message"
    return 0
  fi
  template="$(file_value "$COIN_ALERT_ENV_FILE" COIN_ALERT_WEBHOOK_BODY)"
  body_file="$(mktemp "$ALERT_DIR/.body.XXXXXX")"
  render "${template:-$DEFAULT_BODY}" "$(json_safe "$message")" >"$body_file"
  # La URL va por la entrada (-K) y el cuerpo en un archivo: así el token no aparece en `ps`, y
  # el curl de Windows (prueba local) no rompe los caracteres que no son ASCII.
  if printf 'url = "%s"\n' "$url" | curl -K - -sS -f --max-time 10 -o /dev/null \
    -H 'Content-Type: application/json' --data-binary @"$body_file"; then
    rm -f "$body_file"
    log "aviso enviado: $message"
  else
    rm -f "$body_file"
    log "ERROR: el webhook no aceptó el aviso: $message"
    failed=1
    return 1
  fi
}

# Número entero guardado en un archivo de estado, o 0.
read_number() {
  local value
  value="$(cat "$1" 2>/dev/null || true)"
  if [[ "$value" =~ ^[0-9]+$ ]]; then printf '%s' "$value"; else printf 0; fi
}

if [ "${1:-}" = --test ]; then
  send "mensaje de prueba de alert-check.sh: el canal funciona" || exit 1
  exit 0
fi
[ $# -eq 0 ] || die "uso: alert-check.sh [--test]"

# Una vuelta a la vez: si la anterior sigue (Docker colgado), esta se salta y no repite avisos.
if command -v flock >/dev/null; then
  exec 9>"$ALERT_DIR/.run"
  flock -n 9 || {
    log "la vuelta anterior sigue corriendo: salto esta"
    exit 0
  }
fi

# Campo `time` de pino (ms) y otro campo, de texto o número, de una línea JSON del log.
log_time() { sed -n 's/.*"time":\([0-9]*\).*/\1/p' <<<"$1"; }
log_field() { sed -n "s/.*\"$2\":\"\{0,1\}\([^\",}]*\).*/\1/p" <<<"$1"; }

# Deja en `found` las líneas de <logs> con <patrón> posteriores a la última avisada (archivo de
# estado <estado>, en ms), y en `newest` el `time` mayor.
scan_logs() {
  local logs="$1" pattern="$2" state="$3" last line t
  found=()
  last="$(read_number "$ALERT_DIR/$state")"
  newest="$last"
  while IFS= read -r line; do
    t="$(log_time "$line")"
    if [ -z "$t" ] || [ "$t" -le "$last" ]; then continue; fi
    found+=("$line")
    if [ "$t" -gt "$newest" ]; then newest="$t"; fi
  done < <(grep -F "$pattern" <<<"$logs" || true)
}

# Manda <mensaje> y guarda en <estado> hasta dónde se avisó. Devuelve 1 si el webhook falla.
send_and_mark() {
  send "$2" || return 1
  printf '%s\n' "$newest" >"$ALERT_DIR/$1"
}

# 1. Avisos en los logs de la API: login de una IP al 50 % de su techo y foto del ranking vencida
# (más de 15 min tarde: no se toma sin orden del Gerente). Se leen desde la última vuelta que
# terminó bien (un minuto antes, máximo una hora), así un aviso que no salió se reintenta; solo
# cuentan las líneas posteriores a la última avisada de cada tipo (campo `time` de pino, en ms).
check_api_logs() {
  local api checked since now logs line ip list ok=1 newest
  local found=() items=()
  # Si Docker no responde, la salud por Caddy sigue y avisa; aquí solo queda en el log.
  if ! api="$(container_of api 2>&1)"; then
    log "ERROR: docker no responde: $api"
    failed=1
    return 0
  fi
  # Con dos contenedores (la API se está recreando), el más nuevo: `docker ps` lo pone primero.
  api="$(head -n 1 <<<"$api")"
  [ -n "$api" ] || return 0
  now="$(date +%s)"
  checked="$(read_number "$ALERT_DIR/api-logs-checked")"
  since=$((checked > 0 ? checked - 60 : now - 600))
  if [ "$since" -lt $((now - 3600)) ]; then since=$((now - 3600)); fi
  if ! logs="$(timeout 20 docker logs --since "$since" "$api" 2>&1)"; then
    log "ERROR: no pude leer los logs de la API"
    failed=1
    return 0
  fi

  scan_logs "$logs" "$LOGIN_PATTERN" login-last-ms
  if [ "${#found[@]}" -gt 0 ]; then
    items=()
    for line in "${found[@]}"; do
      ip="$(log_field "$line" ip)"
      items+=("${ip:-?}")
    done
    send_and_mark login-last-ms \
      "ALERTA login: IP al 50 % del techo de fallos: ${items[*]}. Runbook §6.2 (plan B)." || ok=0
  fi

  scan_logs "$logs" "$RANKING_PATTERN" ranking-last-ms
  if [ "${#found[@]}" -gt 0 ]; then
    items=()
    for line in "${found[@]}"; do
      items+=("corte $(log_field "$line" cutoff) ($(log_field "$line" cutoffAt)), $(log_field "$line" lateMinutes) min tarde")
    done
    list="$(printf '%s; ' "${items[@]}")"
    send_and_mark ranking-last-ms \
      "ALERTA ranking: foto vencida, no se tomó: ${list%; }. Decide el Gerente. Runbook §5.5." ||
      ok=0
  fi

  if [ "$ok" = 1 ]; then printf '%s\n' "$now" >"$ALERT_DIR/api-logs-checked"; fi
}

# Cuerpo de una salud por Caddy, o vacío si no responde. Sin -f: la API responde 503 si está
# degradada, y ese cuerpo también sirve.
fetch_health() {
  curl -sS --max-time 5 "${insecure[@]}" --resolve "$domain:443:127.0.0.1" \
    "https://$domain$1" 2>/dev/null || true
}

api_state() {
  local body
  body="$(fetch_health /api/health)"
  if [[ "$body" == *'"status":"ok"'* ]]; then
    echo ok
  elif [[ "$body" == *'"status":"degraded"'* ]]; then
    echo "API degradada (caído: $(down_checks "$body" | paste -sd ,)). Runbook §5.1 y §5.3."
  else
    echo "la API no responde por Caddy. Runbook §5.1."
  fi
}

# Los feeds van aparte de los demás checks: dice cuál cayó, y no cuentan en el primer minuto.
market_state() {
  local body uptime down feeds others problems=()
  body="$(fetch_health /market/health)"
  if [[ "$body" != *'"status":'* ]]; then
    echo "market-data no responde por Caddy. Runbook §5.2."
    return 0
  fi
  uptime="$(sed -n 's/.*"uptimeSeconds":\([0-9]*\).*/\1/p' <<<"$body")"
  down="$(down_checks "$body")"
  if grep -q '^feed' <<<"$down" && [ "${uptime:-0}" -ge "$FEED_GRACE_SECONDS" ]; then
    # `feed_spot` y `feed_futures` son "spot" y "futuros"; `feed` solo no dice cuál.
    feeds="$(sed -n 's/^feed_futures$/futuros/p; s/^feed_//p' <<<"$down" | paste -sd ,)"
    problems+=("feed de precios caído${feeds:+: $feeds}")
  fi
  others="$(sed '/^feed/d' <<<"$down" | paste -sd ,)"
  if [ -n "$others" ]; then problems+=("market-data degradado (caído: $others)"); fi
  if [ "${#problems[@]}" -eq 0 ]; then
    echo ok
  elif [ "${#problems[@]}" -eq 1 ]; then
    echo "${problems[0]}. Runbook §5.2."
  else
    echo "${problems[0]}; ${problems[1]}. Runbook §5.2."
  fi
}

# Avisa si el estado de <clave> cambió, o si sigue mal y ya toca el recordatorio.
# Archivo de estado: línea 1, el estado; línea 2, cuándo se avisó (segundos).
track() {
  local state="$2" file="$ALERT_DIR/$1" old=ok sent=0 now
  now="$(date +%s)"
  if [ -f "$file" ]; then
    old="$(sed -n 1p "$file")"
    sent="$(sed -n 2p "$file")"
    [[ "$sent" =~ ^[0-9]+$ ]] || sent=0
  fi
  if [ "$state" = "$old" ]; then
    [ "$state" != ok ] || return 0
    [ $((now - sent)) -ge "$COIN_ALERT_REMIND_SECONDS" ] || return 0
    send "SIGUE: $state" || return 0
  elif [ "$state" = ok ]; then
    send "recuperado: $old" || return 0
  else
    send "ALERTA: $state" || return 0
  fi
  printf '%s\n%s\n' "$state" "$now" >"$file"
}

check_api_logs
if lock_busy; then
  log "operación en curso (deploy, rollback o restauración): no reviso la salud"
else
  track api "$(api_state)"
  track market "$(market_state)"
fi
exit "$failed"
