import {
  CANDLE_INTERVAL_MS,
  WS_MARKET_PATH,
  marketClientMessageSchema,
  parseWsMessage,
  type Candle,
  type CandleInterval,
  type HealthResponse,
  type InstrumentSymbol,
  type MarketServerMessage,
  type SymbolStatus,
  type Tick,
} from '@coin/shared';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { CandleAggregator } from './candle-aggregator.js';
import type { CandleStore } from './candles/candle-store.js';
import { periodStart } from './candles/derive.js';
import { MemoryCandleStore } from './candles/memory-candle-store.js';
import { VolumeConfirmer, type FetchCandle } from './candles/volume-confirmer.js';
import { registerCandlesRoute } from './gateway/candles-route.js';
import { symbolStatus } from './gateway/stale-tracker.js';
import { registerSummaryRoute } from './gateway/summary-route.js';
import type { HistoryTarget } from './history/backfill.js';
import { BINANCE_SOURCES, type BinanceMarket } from './normalizer/symbol-map.js';

type Subscription = {
  symbols: Set<InstrumentSymbol>;
  candleInterval?: CandleInterval;
  /**
   * Símbolos con velas (contrato 2.1). Sin valor: todos los suscritos, también los que se sumen
   * después. Vacía: ninguno, hasta otro `subscribe` con `candleInterval` (A11.1).
   */
  candleSymbols?: Set<InstrumentSymbol>;
};

function wantsCandles(subscription: Subscription, symbol: InstrumentSymbol): boolean {
  return subscription.candleSymbols?.has(symbol) ?? true;
}

const MINUTE_MS = CANDLE_INTERVAL_MS['1m'];
/**
 * Cuánto se retiene como máximo la vela de un período nuevo mientras llega el cierre de la
 * anterior. Binance lo manda en unos 0,5 s (3 s en el peor caso medido). Los precios no esperan.
 */
const HOLD_NEW_CANDLE_MS = 3_000;
/** Si un feed pasa este tiempo sin ningún precio, `/health` lo da por caído. */
const FEED_SILENCE_MS = 10_000;
/**
 * Cada cuánto se manda un `ping` del protocolo a los clientes del WS. Quien no contestó el anterior
 * se corta: sin red no avisa, y el servidor le acumularía en memoria todo lo que no puede enviar.
 */
const PING_EVERY_MS = 30_000;

export type MarketDataApp = HistoryTarget & {
  server: FastifyInstance;
  /** Envía el tick, y la vela que le corresponde, a los clientes suscritos al símbolo. */
  publishTick: (tick: Tick) => void;
  /**
   * Vela de 1m de la fuente: su volumen y, al cerrar el minuto (`final`), las velas terminadas con
   * el volumen completo, que se guardan y se envían.
   */
  publishKline: (kline: Candle, final: boolean) => void;
  /** Guarda el estado del símbolo y lo envía a los clientes suscritos a él. */
  publishStatus: (status: SymbolStatus) => void;
  clientCount: () => number;
};

export type MarketDataAppOptions = {
  logLevel?: string;
  /** Chequeos extra para `/health`. Si alguno falla, el servicio se reporta `degraded`. */
  checks?: Record<string, () => Promise<boolean>>;
  /** Dónde se guardan las velas terminadas. Por defecto, en memoria. */
  candleStore?: CandleStore;
  /** Pide a la fuente una vela terminada, para completar su volumen (`VolumeConfirmer`). */
  fetchCandle?: FetchCandle;
  confirmDelayMs?: number;
};

export async function buildApp(options: MarketDataAppOptions = {}): Promise<MarketDataApp> {
  const startedAt = Date.now();
  const statuses = new Map<InstrumentSymbol, SymbolStatus>();
  /** Sin estado publicado todavía no hay precio: el símbolo se informa como desactualizado. */
  const statusOf = (symbol: InstrumentSymbol): SymbolStatus =>
    statuses.get(symbol) ?? symbolStatus(symbol, true, startedAt);
  const server = Fastify({
    logger: options.logLevel ? { level: options.logLevel } : false,
  });
  const clients = new Map<WebSocket, Subscription>();
  /** Clientes que todavía no contestan el último `ping`. El `pong` lo manda el navegador solo. */
  const awaitingPong = new WeakSet<WebSocket>();
  /** Último tick enviado de cada símbolo: llega a quien se suscribe después (D-28). */
  const lastTicks = new Map<InstrumentSymbol, Tick>();
  const candles = new CandleAggregator();
  /** `openTime` de la vela más nueva enviada de cada símbolo e intervalo: la web ignora las anteriores. */
  const sentCandles = new Map<string, number>();
  const candleStore = options.candleStore ?? new MemoryCandleStore();
  /** Cuándo llegó el último precio de cada mercado de Binance; 0 si todavía ninguno. */
  const lastTickAt: Record<BinanceMarket, number> = { spot: 0, futures: 0 };
  const confirmer = options.fetchCandle
    ? new VolumeConfirmer({
        fetchCandle: options.fetchCandle,
        store: candleStore,
        onVolume: (period, volume) => candles.confirmVolume(period, volume),
        warn: (details, message) => server.log.warn(details, message),
        ...(options.confirmDelayMs === undefined ? {} : { delayMs: options.confirmDelayMs }),
      })
    : undefined;
  server.addHook('onClose', async () => confirmer?.stop());

  await server.register(websocket);
  const candleSources = {
    store: candleStore,
    currentCandle: (symbol: InstrumentSymbol, interval: CandleInterval) =>
      candles.currentCandle(symbol, interval),
  };
  registerCandlesRoute(server, candleSources);
  registerSummaryRoute(server, candleSources);

  server.get('/health', async () => {
    const now = Date.now();
    const alive = (market: BinanceMarket) =>
      lastTickAt[market] > 0 && now - lastTickAt[market] < FEED_SILENCE_MS;
    const spot = alive('spot');
    const futures = alive('futures');
    // `feed` solo cae si no llega ningún precio (lo leen la alerta y la prueba de staging);
    // `feed_spot` y `feed_futures` dicen cuál falla y degradan el servicio.
    const checks: HealthResponse['checks'] = {
      feed: spot || futures ? 'up' : 'down',
      feed_spot: spot ? 'up' : 'down',
      feed_futures: futures ? 'up' : 'down',
    };
    let degraded = !spot || !futures;
    for (const [name, check] of Object.entries(options.checks ?? {})) {
      const up = await check().catch(() => false);
      checks[name] = up ? 'up' : 'down';
      if (!up) degraded = true;
    }
    const body: HealthResponse = {
      status: degraded ? 'degraded' : 'ok',
      service: 'market-data',
      uptimeSeconds: Math.round(process.uptime()),
      checks,
    };
    return body;
  });

  server.get(WS_MARKET_PATH, { websocket: true }, (socket) => {
    const subscription: Subscription = { symbols: new Set() };
    clients.set(socket, subscription);
    const send = (message: MarketServerMessage) => socket.send(JSON.stringify(message));

    socket.on('message', (raw) => {
      const message = parseWsMessage(marketClientMessageSchema, raw.toString());
      if (!message) {
        send({ type: 'error', code: 'invalid_message', message: 'Mensaje fuera de contrato.' });
        return;
      }
      switch (message.type) {
        case 'ping':
          send({ type: 'pong', ts: Date.now() });
          return;
        case 'subscribe':
          for (const symbol of message.symbols) subscription.symbols.add(symbol);
          // Un `subscribe` con intervalo fija de qué símbolos llegan velas; sin él, no las toca.
          if (message.candleInterval) {
            subscription.candleInterval = message.candleInterval;
            subscription.candleSymbols = message.candleSymbols && new Set(message.candleSymbols);
          }
          break;
        case 'unsubscribe':
          for (const symbol of message.symbols) {
            subscription.symbols.delete(symbol);
            subscription.candleSymbols?.delete(symbol);
          }
          break;
      }
      send({ type: 'subscribed', symbols: [...subscription.symbols] });
      if (message.type === 'subscribe') {
        for (const symbol of new Set(message.symbols)) {
          send({ type: 'status', data: statusOf(symbol) });
          // También si está obsoleto: es un precio real y el `status` anterior ya lo marca.
          const lastTick = lastTicks.get(symbol);
          if (lastTick) send({ type: 'tick', data: lastTick });
        }
      }
    });

    socket.on('pong', () => awaitingPong.delete(socket));
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
  });

  const pingTimer = setInterval(() => {
    let cut = 0;
    for (const socket of clients.keys()) {
      if (awaitingPong.has(socket)) {
        // Sin cierre en dos pasos, que un cliente sin red no contestaría: suelta ya la cola.
        socket.terminate();
        cut += 1;
      } else {
        awaitingPong.add(socket);
        socket.ping();
      }
    }
    if (cut > 0) server.log.info({ cut }, 'ws de mercado: cortados por no contestar el ping');
  }, PING_EVERY_MS);
  server.addHook('onClose', async () => clearInterval(pingTimer));

  const candlePayload = (candle: Candle) =>
    JSON.stringify({ type: 'candle', data: candle } satisfies MarketServerMessage);

  /**
   * Se llama en el acto para guardar en orden: una vela cerrada en vivo no debe pisar después al
   * historial de Binance del mismo minuto. Si el almacén falla (también si lanza sin devolver la
   * promesa), se registra y el servicio sigue repartiendo precios.
   */
  function storeClosed(closed: Candle[]): void {
    if (closed.length === 0) return;
    const logFailure = (error: unknown) =>
      server.log.error({ err: error, candles: closed }, 'no se pudieron guardar velas');
    try {
      candleStore.addClosed(closed).catch(logFailure);
    } catch (error) {
      logFailure(error);
    }
  }

  function publishTick(tick: Tick): void {
    lastTickAt[BINANCE_SOURCES[tick.symbol].market] = Date.now();
    lastTicks.set(tick.symbol, tick);
    const tickPayload = JSON.stringify({ type: 'tick', data: tick } satisfies MarketServerMessage);
    const candlePayloads = new Map<CandleInterval, string>();
    const { candles: currentCandles, closed: closedCandles } = candles.update(tick);
    storeClosed(closedCandles);
    // La web no corrige velas anteriores a la última que recibió: la de un período nuevo espera el
    // cierre de la anterior, que trae su volumen completo.
    const awaiting = candles.awaitingFinal(tick.symbol);
    const holding =
      awaiting !== undefined && tick.ts - (awaiting + MINUTE_MS) < HOLD_NEW_CANDLE_MS
        ? awaiting
        : undefined;
    for (const candle of currentCandles) {
      const { symbol, interval, openTime } = candle;
      if (
        holding !== undefined &&
        periodStart(interval, holding) !== periodStart(interval, holding + MINUTE_MS)
      ) {
        continue;
      }
      candlePayloads.set(interval, candlePayload(candle));
      sentCandles.set(`${symbol}|${interval}`, openTime);
    }

    for (const [socket, subscription] of clients) {
      if (socket.readyState !== socket.OPEN || !subscription.symbols.has(tick.symbol)) continue;
      socket.send(tickPayload);
      const interval = subscription.candleInterval;
      if (!interval || !wantsCandles(subscription, tick.symbol)) continue;
      const payload = candlePayloads.get(interval);
      if (payload) socket.send(payload);
    }
  }

  function publishKline(kline: Candle, final: boolean): void {
    const { closed, incomplete } = candles.applyKline(kline, final);
    storeClosed(closed);
    confirmer?.add(incomplete);
    if (!final) return;

    // A cada suscrito, la versión final de su vela y, si ya hay una más nueva (retenida), esa. Si la
    // más nueva ya salió (el cierre tardó más que la espera), la anterior no se envía.
    const { symbol, openTime } = kline;
    const payloads = new Map<CandleInterval, string[]>();
    for (const [socket, subscription] of clients) {
      if (socket.readyState !== socket.OPEN || !subscription.symbols.has(symbol)) continue;
      const interval = subscription.candleInterval;
      if (!interval || !wantsCandles(subscription, symbol)) continue;
      let messages = payloads.get(interval);
      if (!messages) {
        const done = candles.candleAt(symbol, interval, periodStart(interval, openTime));
        const current = candles.currentCandle(symbol, interval);
        const key = `${symbol}|${interval}`;
        const fresh: Candle[] = [];
        if (done && done.openTime >= (sentCandles.get(key) ?? 0)) {
          fresh.push(done);
          if (current && current.openTime > done.openTime) fresh.push(current);
        }
        const newest = fresh.at(-1);
        if (newest) sentCandles.set(key, newest.openTime);
        messages = fresh.map(candlePayload);
        payloads.set(interval, messages);
      }
      for (const message of messages) socket.send(message);
    }
  }

  function publishStatus(status: SymbolStatus): void {
    statuses.set(status.symbol, status);
    const payload = JSON.stringify({ type: 'status', data: status } satisfies MarketServerMessage);
    for (const [socket, subscription] of clients) {
      if (socket.readyState !== socket.OPEN || !subscription.symbols.has(status.symbol)) continue;
      socket.send(payload);
    }
  }

  /**
   * Historial de Binance (paso 2): velas terminadas al almacén y la vela en curso al agregador. Las
   * de 1m también se suman a las velas mayores (paso 3); las mayores que eso termina o completa van
   * al almacén en la misma escritura. Lo del agregador pasa en el acto, antes de cualquier tick.
   */
  async function applyHistory(closed: readonly Candle[], current: Candle | undefined) {
    // Las velas mayores que llegan directo de Binance mandan sobre las derivadas.
    candles.acceptClosed(closed);
    const derivedClosed = [
      ...candles.foldHistory(closed),
      ...(current ? candles.seed(current) : []),
    ];
    const toStore = [...closed, ...derivedClosed];
    if (toStore.length > 0) await candleStore.addClosed(toStore);
  }

  async function lastClosedOpenTime(symbol: InstrumentSymbol, interval: CandleInterval) {
    const [last] = await candleStore.query({ symbol, interval, limit: 1 });
    return last?.openTime;
  }

  return {
    server,
    publishTick,
    publishKline,
    publishStatus,
    clientCount: () => clients.size,
    applyHistory,
    lastClosedOpenTime,
  };
}
