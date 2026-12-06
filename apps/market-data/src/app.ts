import {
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
import { MemoryCandleStore } from './candles/memory-candle-store.js';
import { registerCandlesRoute } from './gateway/candles-route.js';
import { symbolStatus } from './gateway/stale-tracker.js';
import type { HistoryTarget } from './history/backfill.js';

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

export type MarketDataApp = HistoryTarget & {
  server: FastifyInstance;
  /** Envía el tick, y la vela que le corresponde, a los clientes suscritos al símbolo. */
  publishTick: (tick: Tick) => void;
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
  /** Último tick enviado de cada símbolo: llega a quien se suscribe después (D-28). */
  const lastTicks = new Map<InstrumentSymbol, Tick>();
  const candles = new CandleAggregator();
  const candleStore = options.candleStore ?? new MemoryCandleStore();
  let lastTickAt = 0;

  await server.register(websocket);
  registerCandlesRoute(server, {
    store: candleStore,
    currentCandle: (symbol, interval) => candles.currentCandle(symbol, interval),
  });

  server.get('/health', async () => {
    const checks: HealthResponse['checks'] = {
      feed: lastTickAt > 0 && Date.now() - lastTickAt < 10_000 ? 'up' : 'down',
    };
    let degraded = false;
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

    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
  });

  function publishTick(tick: Tick): void {
    lastTickAt = Date.now();
    lastTicks.set(tick.symbol, tick);
    const tickPayload = JSON.stringify({ type: 'tick', data: tick } satisfies MarketServerMessage);
    const candlePayloads = new Map<CandleInterval, string>();
    const { candles: currentCandles, closed: closedCandles } = candles.update(tick);
    for (const candle of currentCandles) {
      candlePayloads.set(
        candle.interval,
        JSON.stringify({ type: 'candle', data: candle } satisfies MarketServerMessage),
      );
    }
    if (closedCandles.length > 0) {
      // Se llama en el acto para guardar en orden: una vela cerrada en vivo no debe pisar
      // después al historial de Binance del mismo minuto. Si el almacén falla (también si lanza
      // sin devolver la promesa), se registra y el servicio sigue repartiendo precios.
      const logFailure = (error: unknown) =>
        server.log.error({ err: error, candles: closedCandles }, 'no se pudieron guardar velas');
      try {
        candleStore.addClosed(closedCandles).catch(logFailure);
      } catch (error) {
        logFailure(error);
      }
    }

    for (const [socket, subscription] of clients) {
      if (socket.readyState !== socket.OPEN || !subscription.symbols.has(tick.symbol)) continue;
      socket.send(tickPayload);
      if (!subscription.candleInterval || !wantsCandles(subscription, tick.symbol)) continue;
      const candlePayload = candlePayloads.get(subscription.candleInterval);
      if (candlePayload) socket.send(candlePayload);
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
    publishStatus,
    clientCount: () => clients.size,
    applyHistory,
    lastClosedOpenTime,
  };
}
