#!/usr/bin/env bash
# Alertas del servidor (D-32, ADR-0006, docs/runbook.md §9). Corre por cron cada minuto:
#
#   * * * * * /srv/coin/bin/alert-check.sh 2>&1 | logger -t coin-alert
#   alert-check.sh --test       manda un mensaje de prueba al canal
#
# Revisa tres cosas:
# 1. el aviso de login del 50 % del techo de fallos de una IP (logs de `api`);
# 2. el feed de precios (`/market/health` con "feed":"down");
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
  local message="$prefix $1" url template body
  url="$(file_value "$COIN_ALERT_ENV_FILE" COIN_ALERT_WEBHOOK_URL)"
  if [ -z "$url" ]; then
    log "sin webhook configurado: $message"
    return 0
  fi
  template="$(file_value "$COIN_ALERT_ENV_FILE" COIN_ALERT_WEBHOOK_BODY)"
  body="$(render "${template:-$DEFAULT_BODY}" "$(json_safe "$message")")"
  # El cuerpo va por la entrada: como argumento, el curl de Windows (prueba local) rompe los
  # caracteres que no son ASCII.
  if printf '%s' "$body" | curl -sS -f --max-time 10 -o /dev/null \
    -H 'Content-Type: application/json' --data-binary @- "$url"; then
    log "aviso enviado: $message"
  else
    log "ERROR: el webhook no aceptó el aviso: $message"
    failed=1
    return 1
  fi
}

if [ "${1:-}" = --test ]; then
  send "mensaje de prueba de alert-check.sh: el canal funciona" || exit 1
  exit 0
fi
[ $# -eq 0 ] || die "uso: alert-check.sh [--test]"

# 1. Avisos de login del 50 %. Se leen los últimos 10 minutos (por si una vuelta falló) y solo
# cuentan las líneas posteriores a la última avisada (campo `time` de pino, en ms).
check_login() {
  local api last newest lines line t ip
  local ips=()
  api="$(container_of api)"
  [ -n "$api" ] || return 0
  last="$(cat "$ALERT_DIR/login-last-ms" 2>/dev/null || echo 0)"
  newest="$last"
  lines="$(docker logs --since 10m "$api" 2>&1 | grep -F "$LOGIN_PATTERN" || true)"
  while IFS= read -r line; do
    t="$(sed -n 's/.*"time":\([0-9]*\).*/\1/p' <<<"$line")"
    if [ -z "$t" ] || [ "$t" -le "$last" ]; then continue; fi
    ip="$(sed -n 's/.*"ip":"\([^"]*\)".*/\1/p' <<<"$line")"
    ips+=("${ip:-?}")
    if [ "$t" -gt "$newest" ]; then newest="$t"; fi
  done <<<"$lines"
  [ "${#ips[@]}" -gt 0 ] || return 0
  if send "ALERTA login: IP al 50 % del techo de fallos: ${ips[*]}. Runbook §6.2 (plan B)."; then
    printf '%s\n' "$newest" >"$ALERT_DIR/login-last-ms"
  fi
}

# Cuerpo de una salud por Caddy, o vacío si no responde. Sin -f: la API responde 503 si está
# degradada, y ese cuerpo también sirve.
fetch_health() {
  curl -sS --max-time 5 "${insecure[@]}" --resolve "$domain:443:127.0.0.1" \
    "https://$domain$1" 2>/dev/null || true
}

# Nombres de los checks en "down", separados por coma.
down_checks() {
  grep -o '"[a-z_]*":"down"' <<<"$1" | sed 's/^"\([a-z_]*\)".*/\1/' | tr '\n' ',' | sed 's/,$//'
}

api_state() {
  local body
  body="$(fetch_health /api/health)"
  if [[ "$body" == *'"status":"ok"'* ]]; then
    echo ok
  elif [[ "$body" == *'"status":"degraded"'* ]]; then
    echo "API degradada (caído: $(down_checks "$body")). Runbook §5.1 y §5.3."
  else
    echo "la API no responde por Caddy. Runbook §5.1."
  fi
}

# El feed caído no cambia el `status` de market-data: se mira aparte.
market_state() {
  local body problems=()
  body="$(fetch_health /market/health)"
  if [[ "$body" != *'"status":'* ]]; then
    echo "market-data no responde por Caddy. Runbook §5.2."
    return 0
  fi
  if [[ "$body" == *'"feed":"down"'* ]]; then problems+=("feed de precios caído"); fi
  if [[ "$body" == *'"status":"degraded"'* ]]; then
    # El feed ya va aparte: no se repite en la lista.
    problems+=("market-data degradado (caído: $(down_checks "${body//'"feed":"down"'/}"))")
  fi
  if [ "${#problems[@]}" -eq 0 ]; then
    echo ok
  else
    local IFS=';'
    echo "${problems[*]}. Runbook §5.2."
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
  fi
  if [ "$state" = "$old" ]; then
    [ "$state" != ok ] || return 0
    [ $((now - ${sent:-0})) -ge "$COIN_ALERT_REMIND_SECONDS" ] || return 0
    send "SIGUE: $state" || return 0
  elif [ "$state" = ok ]; then
    send "recuperado: $old" || return 0
  else
    send "ALERTA: $state" || return 0
  fi
  printf '%s\n%s\n' "$state" "$now" >"$file"
}

check_login
if lock_busy; then
  log "operación en curso (deploy, rollback o restauración): no reviso la salud"
else
  track api "$(api_state)"
  track market "$(market_state)"
fi
exit "$failed"
