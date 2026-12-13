#!/usr/bin/env bash
# Prueba de humo después de un despliegue (P9). Se corre a mano justo después de `deploy.sh`
# (runbook §3.1); deploy.sh no la llama: una falla de Binance no debe deshacer un deploy bueno.
#
#   smoke-staging.sh [símbolo]     símbolo: BTCUSD por defecto
#
# Revisa, como un participante, contra el COIN_DOMAIN de coin.env:
# 1. HTTPS: el certificado vale para el dominio y no vence en menos de 14 días.
# 2. /api/health con "status":"ok" y /market/health con "feed":"up".
# 3. El WebSocket de mercado por Caddy: suscribe el símbolo y recibe `subscribed` y su `status`.
# 4. Un precio fresco: `status` con stale:false y un tick con `ts` dentro de staleAfterMs(símbolo) y
#    no más de MAX_TICK_FUTURE_MS en el futuro (las reglas se importan de @coin/shared).
# Imprime una línea por revisión y sale con 1 si alguna falla. No toca nada ni toma el candado.
#
# El WebSocket corre con el Node de la imagen de la API que está corriendo, en la red de la compose
# y hacia la IP de Caddy: así no hace falta instalar nada en el servidor.

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

symbol="${1:-BTCUSD}"
[[ "$symbol" =~ ^[A-Z0-9]{2,20}$ ]] || die "símbolo inválido: $symbol"
CERT_MIN_DAYS=14
WS_TIMEOUT_S=20

domain="$(env_value COIN_DOMAIN)"
[[ "$domain" =~ ^[A-Za-z0-9.-]+$ ]] || die "COIN_DOMAIN falta o no es un dominio en $COIN_ENV_FILE"
failures=0
pass() { log "ok: $*"; }
fail() {
  log "FALLA: $*"
  failures=$((failures + 1))
}

# Solo en local: el certificado de localhost es de la CA interna de Caddy y dura 12 horas.
insecure=()
if [ "$domain" = localhost ]; then insecure=(--insecure); fi

# 1. HTTPS, con la página de entrada (la sirve Caddy: no depende de la API). --resolve: por Caddy en
# este servidor, como check_health de deploy.sh.
if curl -fsS --max-time 10 "${insecure[@]}" --resolve "$domain:443:127.0.0.1" -o /dev/null \
  "https://$domain/" 2>/dev/null; then
  pass "HTTPS con certificado válido para $domain"
else
  fail "HTTPS: https://$domain no responde o el certificado no vale"
fi
if [ "$domain" = localhost ]; then
  log "omitido: vencimiento del certificado (localhost usa la CA interna de Caddy)"
elif ! command -v openssl >/dev/null; then
  fail "vencimiento del certificado: falta openssl"
else
  cert="$(openssl s_client -connect 127.0.0.1:443 -servername "$domain" </dev/null 2>/dev/null |
    openssl x509 2>/dev/null || true)"
  if [ -z "$cert" ]; then
    fail "vencimiento del certificado: Caddy no entregó un certificado para $domain"
  elif openssl x509 -noout -checkend $((CERT_MIN_DAYS * 86400)) <<<"$cert" >/dev/null; then
    pass "el certificado no vence en $CERT_MIN_DAYS días"
  else
    fail "el certificado vence en menos de $CERT_MIN_DAYS días (Caddy debió renovarlo a los 30)"
  fi
fi

# 2. Salud.
health() {
  curl -fsS --max-time 10 "${insecure[@]}" --resolve "$domain:443:127.0.0.1" \
    "https://$domain$1" 2>/dev/null || true
}
body="$(health /api/health)"
if [[ "$body" == *'"status":"ok"'* ]]; then
  pass "/api/health ok"
else
  fail "/api/health: ${body:-sin respuesta}"
fi
body="$(health /market/health)"
if [[ "$body" == *'"status":"ok"'* && "$body" == *'"feed":"up"'* ]]; then
  pass "/market/health ok, feed up"
else
  fail "/market/health: ${body:-sin respuesta}"
fi

# 3 y 4. WebSocket y precio fresco, con la imagen de la API del commit desplegado (no hace falta
# que la API esté corriendo).
tag="$(cat "$STATE_DIR/current" 2>/dev/null || true)"
image="coin-api:$tag"
# Con Docker caído, `container_of` falla: que quede como FALLA y no corte el script (set -e).
caddy="$(container_of caddy 2>/dev/null | head -n 1 || true)"
if [ -z "$tag" ] || ! docker image inspect "$image" >/dev/null 2>&1; then
  fail "WebSocket: no encuentro la imagen de la API del commit desplegado (${tag:-sin deploy}) o Docker no responde"
elif [ -z "$caddy" ]; then
  fail "WebSocket: no corre el contenedor de Caddy"
else
  # Red de la compose e IP de Caddy en ella: una línea "<red> <ip>".
  read -r network caddy_ip < <(docker inspect \
    -f '{{range $name, $net := .NetworkSettings.Networks}}{{$name}} {{$net.IPAddress}}{{"\n"}}{{end}}' \
    "$caddy" 2>/dev/null | head -n 1) || true
  tls_env=()
  if [ "$domain" = localhost ]; then tls_env=(-e NODE_TLS_REJECT_UNAUTHORIZED=0); fi
  # El script de Node imprime "ok: …" o "FALLA: …" por línea y sale con 1 si algo falló.
  if ! ws_out="$(timeout $((WS_TIMEOUT_S + 30)) docker run --rm --network "$network" \
    --add-host "$domain:$caddy_ip" "${tls_env[@]}" -e NODE_NO_WARNINGS=1 \
    -e SMOKE_DOMAIN="$domain" -e SMOKE_SYMBOL="$symbol" -e SMOKE_TIMEOUT_MS=$((WS_TIMEOUT_S * 1000)) \
    "$image" node --input-type=module -e "$(
      cat <<'NODE'
import { MAX_TICK_FUTURE_MS, WS_MARKET_PATH, staleAfterMs, symbolSchema } from '@coin/shared';

const { SMOKE_DOMAIN: domain, SMOKE_SYMBOL: symbol, SMOKE_TIMEOUT_MS } = process.env;
const lines = [];
let subscribed = false;
let stale;
let lastAgeMs;
let fresh = false;

function finish(reason) {
  lines.push(subscribed ? `ok: WebSocket ${WS_MARKET_PATH} suscrito a ${symbol}` : `FALLA: WebSocket ${WS_MARKET_PATH}: ${reason ?? 'sin subscribed'}`);
  if (stale === false && fresh) {
    lines.push(`ok: precio fresco de ${symbol} (tick de hace ${lastAgeMs} ms)`);
  } else if (stale === undefined) {
    lines.push(`FALLA: sin status de ${symbol}`);
  } else if (stale) {
    lines.push(`FALLA: ${symbol} con stale:true`);
  } else {
    const age = lastAgeMs === undefined ? 'ningún tick' : `el último de hace ${lastAgeMs} ms`;
    lines.push(`FALLA: sin tick fresco de ${symbol} (máximo ${staleAfterMs(symbol)} ms; ${age})`);
  }
  console.log(lines.join('\n'));
  process.exit(lines.some((line) => line.startsWith('FALLA')) ? 1 : 0);
}

if (!symbolSchema.safeParse(symbol).success) {
  console.log(`FALLA: ${symbol} no es un símbolo del contrato`);
  process.exit(1);
}
const ws = new WebSocket(`wss://${domain}${WS_MARKET_PATH}`);
const timer = setTimeout(() => finish('se acabó el tiempo'), Number(SMOKE_TIMEOUT_MS));
ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'subscribe', symbols: [symbol] })));
ws.addEventListener('error', (event) => finish(`sin conexión (${event.message || event.error?.message || 'error'})`));
ws.addEventListener('close', (event) => finish(`cerrado (${event.code})`));
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (message.type === 'error') finish(`el servidor respondió ${message.code}`);
  if (message.type === 'subscribed' && message.symbols.includes(symbol)) subscribed = true;
  if (message.type === 'status' && message.data.symbol === symbol) stale = message.data.stale;
  if (message.type === 'tick' && message.data.symbol === symbol) {
    lastAgeMs = Date.now() - message.data.ts;
    fresh = lastAgeMs <= staleAfterMs(symbol) && -lastAgeMs <= MAX_TICK_FUTURE_MS;
  }
  if (subscribed && stale === false && fresh) {
    clearTimeout(timer);
    finish();
  }
});
NODE
    )" 2>&1)"; then
    [ -n "$ws_out" ] || ws_out="FALLA: WebSocket: no se pudo correr la prueba"
  fi
  while IFS= read -r line; do
    case "$line" in
      ok:*) pass "${line#ok: }" ;;
      FALLA:*) fail "${line#FALLA: }" ;;
      *) fail "WebSocket: $line" ;;
    esac
  done <<<"$ws_out"
fi

if [ "$failures" -gt 0 ]; then die "smoke de $domain: $failures revisión(es) fallaron"; fi
log "smoke de $domain: todo ok"
