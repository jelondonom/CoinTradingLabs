import { describe, expect, it } from 'vitest';
import {
  API_ERROR_CODES,
  API_ERROR_HTTP_STATUS,
  CANDLES_DEFAULT_LIMIT,
  CANDLE_INTERVALS,
  CANDLE_INTERVAL_MS,
  CONTRACT_VERSION,
  DEFAULT_STALE_AFTER_MS,
  INITIAL_BALANCE_USD,
  INSTRUMENTS,
  LEADERBOARD_PATH,
  LEADERBOARD_TOP_N,
  LEVERAGE,
  MARKET_SUMMARY_MAX_CLOSES,
  MARKET_SUMMARY_PATH,
  MAX_TICK_FUTURE_MS,
  MIN_ORDER_USD,
  ORDERS_DEFAULT_LIMIT,
  ORDERS_MAX_LIMIT,
  ORDERS_PATH,
  ORDER_REJECT_REASONS,
  POSITIONS_PATH,
  POSITION_PROTECTION_ROUTE,
  SYMBOLS,
  accountClientMessageSchema,
  accountResponseSchema,
  accountSchema,
  accountServerMessageSchema,
  apiErrorSchema,
  candleSchema,
  candlesQuerySchema,
  candlesResponseSchema,
  closePositionPath,
  closePositionRequestSchema,
  getInstrument,
  instrumentSchema,
  leaderboardQuerySchema,
  leaderboardResponseSchema,
  loginRequestSchema,
  loginResponseSchema,
  marketClientMessageSchema,
  marketServerMessageSchema,
  marketSummaryResponseSchema,
  orderSchema,
  ordersQuerySchema,
  ordersResponseSchema,
  parseWsMessage,
  placeOrderRequestSchema,
  positionProtectionPath,
  positionProtectionRequestSchema,
  positionSchema,
  positionsResponseSchema,
  staleAfterMs,
  tickSchema,
} from './index.js';

const id = '3f1c9a52-6f0e-4c58-9d55-0d6a1b2c3d4e';
const now = 1_800_000_000_000;

const account = {
  id,
  currency: 'USD',
  initialBalance: INITIAL_BALANCE_USD,
  balance: INITIAL_BALANCE_USD,
  equity: INITIAL_BALANCE_USD,
  leverage: LEVERAGE,
  createdAt: now,
  updatedAt: now,
};

const accountView = { ...account, realizedPnl: 0, unrealizedPnl: 0 };

const order = {
  id,
  accountId: id,
  clientOrderId: id,
  symbol: 'BTCUSD',
  side: 'buy',
  type: 'market',
  quantity: 0.5,
  amountUsd: null,
  status: 'filled',
  filledPrice: 60_000,
  rejectReason: null,
  trigger: null,
  triggerPrice: null,
  createdAt: now,
  filledAt: now,
};

const position = {
  id,
  accountId: id,
  symbol: 'BTCUSD',
  side: 'long',
  quantity: 0.5,
  avgEntryPrice: 60_000,
  marketPrice: 61_000,
  unrealizedPnl: 500,
  realizedPnl: 0,
  stopLoss: null,
  takeProfit: null,
  openedAt: now,
  updatedAt: now,
};

describe('supuestos V0', () => {
  it('saldo inicial de 100.000 USD y apalancamiento 1:1', () => {
    expect(INITIAL_BALANCE_USD).toBe(100_000);
    expect(LEVERAGE).toBe(1);
  });

  it('catálogo de 31 símbolos sin repetir, cada uno con un instrumento válido', () => {
    expect(SYMBOLS).toHaveLength(31);
    expect(new Set(SYMBOLS).size).toBe(31);
    expect(INSTRUMENTS.map((i) => i.symbol)).toEqual([...SYMBOLS]);
    for (const instrument of INSTRUMENTS) {
      expect(instrumentSchema.safeParse(instrument).success).toBe(true);
    }
  });

  it('reparto por clase: 10 cripto, 14 acciones y ETF, 6 materias primas y 1 forex', () => {
    const count = (assetClass: string) =>
      INSTRUMENTS.filter((i) => i.assetClass === assetClass).length;
    expect(count('crypto')).toBe(10);
    expect(count('stock')).toBe(14);
    expect(count('commodity')).toBe(6);
    expect(count('forex')).toBe(1);
  });

  it('EURUSD cotiza con 4 decimales y la cantidad mínima sigue a quantityPrecision', () => {
    expect(getInstrument('EURUSD').pricePrecision).toBe(4);
    expect(getInstrument('BTCUSD').minQuantity).toBe(0.00001);
    expect(getInstrument('XRPUSD').minQuantity).toBe(1);
  });
});

describe('tick', () => {
  it('acepta un tick válido', () => {
    const tick = { symbol: 'EURUSD', bid: 1.085, ask: 1.0851, last: 1.08505, ts: now };
    expect(tickSchema.parse(tick)).toEqual(tick);
  });

  it('rechaza ask menor que bid y símbolos fuera del catálogo', () => {
    expect(
      tickSchema.safeParse({ symbol: 'EURUSD', bid: 1.2, ask: 1.1, last: 1.15, ts: now }).success,
    ).toBe(false);
    expect(tickSchema.safeParse({ symbol: 'JPM', bid: 1, ask: 1, last: 1, ts: now }).success).toBe(
      false,
    );
  });
});

describe('candle', () => {
  const candle = {
    symbol: 'AAPL',
    interval: '1m',
    openTime: now,
    open: 200,
    high: 201,
    low: 199,
    close: 200.5,
    volume: 0,
  };

  it('acepta una vela coherente', () => {
    expect(candleSchema.safeParse(candle).success).toBe(true);
  });

  it('rechaza high por debajo del cierre', () => {
    expect(candleSchema.safeParse({ ...candle, high: 200.2 }).success).toBe(false);
  });
});

describe('account, order y position', () => {
  it('aceptan los ejemplos de referencia', () => {
    expect(accountSchema.safeParse(account).success).toBe(true);
    expect(orderSchema.safeParse(order).success).toBe(true);
    expect(orderSchema.safeParse({ ...order, clientOrderId: null }).success).toBe(true);
    expect(positionSchema.safeParse(position).success).toBe(true);
  });

  it('la cuenta solo admite apalancamiento 1:1', () => {
    expect(accountSchema.safeParse({ ...account, leverage: 10 }).success).toBe(false);
  });

  it('solo se pueden crear órdenes market con cantidad positiva', () => {
    const request = {
      symbol: 'NVDA',
      side: 'sell',
      type: 'market',
      quantity: 3,
      clientOrderId: id,
    };
    expect(placeOrderRequestSchema.safeParse(request).success).toBe(true);
    expect(placeOrderRequestSchema.safeParse({ ...request, type: 'limit' }).success).toBe(false);
    expect(placeOrderRequestSchema.safeParse({ ...request, quantity: 0 }).success).toBe(false);
    expect(placeOrderRequestSchema.safeParse({ ...request, side: 'hold' }).success).toBe(false);
  });
});

describe('mensajes WebSocket', () => {
  it('mercado: subscribe exige al menos un símbolo', () => {
    expect(
      marketClientMessageSchema.safeParse({ type: 'subscribe', symbols: ['BTCUSD'] }).success,
    ).toBe(true);
    expect(marketClientMessageSchema.safeParse({ type: 'subscribe', symbols: [] }).success).toBe(
      false,
    );
  });

  it('mercado: discrimina por type', () => {
    const tick = { symbol: 'XAUUSD', bid: 2400, ask: 2400.5, last: 2400.25, ts: now };
    const parsed = marketServerMessageSchema.parse({ type: 'tick', data: tick });
    expect(parsed.type).toBe('tick');
    expect(marketServerMessageSchema.safeParse({ type: 'trade', data: tick }).success).toBe(false);
  });

  it('mercado: status avisa si el precio está desactualizado y si se puede operar', () => {
    const status = {
      type: 'status',
      data: { symbol: 'NGASUSD', stale: true, marketOpen: false, ts: now },
    };
    expect(marketServerMessageSchema.parse(status)).toEqual(status);
    // v2: marketOpen es obligatorio (D-05).
    expect(
      marketServerMessageSchema.safeParse({
        type: 'status',
        data: { symbol: 'NGASUSD', stale: true, ts: now },
      }).success,
    ).toBe(false);
  });

  it('cuenta: snapshot con la vista de la cuenta, posiciones y órdenes', () => {
    const snapshot = {
      type: 'account.snapshot',
      account: accountView,
      positions: [position],
      orders: [order],
    };
    expect(accountServerMessageSchema.safeParse(snapshot).success).toBe(true);
    // v2: el snapshot lleva la vista con P&L, no la cuenta sola.
    expect(accountServerMessageSchema.safeParse({ ...snapshot, account }).success).toBe(false);
  });

  it('cuenta: eventos de orden ejecutada, rechazada, posición y saldo', () => {
    const rejected = {
      ...order,
      status: 'rejected',
      filledPrice: null,
      filledAt: null,
      rejectReason: 'stale_price',
    };
    const messages = [
      { type: 'order.filled', data: order },
      { type: 'order.rejected', data: rejected },
      { type: 'position.update', data: position },
      { type: 'position.closed', positionId: id },
      { type: 'account.update', data: accountView },
    ];
    for (const message of messages) {
      expect(accountServerMessageSchema.parse(message)).toEqual(message);
    }
    expect(
      accountServerMessageSchema.safeParse({ type: 'order.update', data: order }).success,
    ).toBe(false);
  });

  it('cuenta: sin mensaje auth, la sesión va en la cookie (D-04)', () => {
    expect(accountClientMessageSchema.safeParse({ type: 'ping' }).success).toBe(true);
    expect(accountClientMessageSchema.safeParse({ type: 'auth', token: 'x' }).success).toBe(false);
  });

  it('parseWsMessage devuelve null con JSON inválido o fuera de contrato', () => {
    expect(parseWsMessage(marketClientMessageSchema, 'no es json')).toBeNull();
    expect(parseWsMessage(marketClientMessageSchema, '{"type":"otro"}')).toBeNull();
    expect(parseWsMessage(marketClientMessageSchema, '{"type":"ping"}')).toEqual({ type: 'ping' });
  });
});

describe('contrato v2', () => {
  it('CONTRACT_VERSION = 2', () => {
    expect(CONTRACT_VERSION).toBe(2);
  });

  it('login por código: request y response sin token en el cuerpo', () => {
    expect(loginRequestSchema.parse({ code: ' ABCD-1234 ' })).toEqual({ code: 'ABCD-1234' });
    expect(loginRequestSchema.safeParse({ code: 'ab' }).success).toBe(false);
    expect(loginRequestSchema.safeParse({}).success).toBe(false);
    const response = { accountId: id, expiresAt: now };
    expect(loginResponseSchema.parse({ ...response, token: 'secreto' })).toEqual(response);
  });

  it('accountView: saldo, equity y P&L realizado y no realizado', () => {
    const view = { ...account, equity: 100_500, realizedPnl: 200, unrealizedPnl: 300 };
    expect(accountResponseSchema.safeParse({ account: view, positions: [position] }).success).toBe(
      true,
    );
    expect(accountResponseSchema.safeParse({ account, positions: [] }).success).toBe(false);
  });

  describe('orden market por cantidad o por monto', () => {
    const base = { symbol: 'BTCUSD', side: 'buy', type: 'market', clientOrderId: id };

    it('acepta exactamente uno de quantity o amountUsd', () => {
      expect(placeOrderRequestSchema.safeParse({ ...base, quantity: 0.01 }).success).toBe(true);
      expect(placeOrderRequestSchema.safeParse({ ...base, amountUsd: 250 }).success).toBe(true);
      expect(
        placeOrderRequestSchema.safeParse({ ...base, quantity: 0.01, amountUsd: 250 }).success,
      ).toBe(false);
      expect(placeOrderRequestSchema.safeParse(base).success).toBe(false);
      expect(placeOrderRequestSchema.safeParse({ ...base, amountUsd: 0 }).success).toBe(false);
    });

    it('clientOrderId es obligatorio y es un UUID', () => {
      const withoutId = { symbol: 'BTCUSD', side: 'buy', type: 'market', quantity: 1 };
      expect(placeOrderRequestSchema.safeParse(withoutId).success).toBe(false);
      expect(
        placeOrderRequestSchema.safeParse({ ...base, quantity: 1, clientOrderId: 'abc' }).success,
      ).toBe(false);
    });

    it('la orden guarda el monto pedido y admite cantidad 0 solo para rechazos por monto', () => {
      expect(orderSchema.parse(order).amountUsd).toBeNull();
      const rejected = {
        ...order,
        quantity: 0,
        amountUsd: 0.3,
        status: 'rejected',
        filledPrice: null,
        filledAt: null,
        rejectReason: 'below_minimum',
      };
      expect(orderSchema.parse(rejected)).toEqual(rejected);
      expect(orderSchema.safeParse({ ...order, quantity: -1 }).success).toBe(false);
    });

    it('el mínimo de 10 USD lo aplica el servidor con below_minimum, no el esquema', () => {
      expect(MIN_ORDER_USD).toBe(10);
      expect(placeOrderRequestSchema.safeParse({ ...base, amountUsd: 5 }).success).toBe(true);
      expect(ORDER_REJECT_REASONS).toContain('below_minimum');
      expect(ORDER_REJECT_REASONS).toContain('stale_price');
    });
  });

  it('cierre de posición: ruta y cuerpo con clientOrderId', () => {
    expect(closePositionPath(id)).toBe(`/positions/${id}/close`);
    expect(closePositionRequestSchema.safeParse({ clientOrderId: id }).success).toBe(true);
    expect(closePositionRequestSchema.safeParse({}).success).toBe(false);
  });

  describe('apiError', () => {
    const required = [
      'market_closed',
      'stale_price',
      'no_price',
      'insufficient_funds',
      'below_minimum',
      'validation_error',
      'unauthorized',
      'rate_limited',
    ];

    it('incluye los códigos mínimos y todos los motivos de rechazo, sin repetir', () => {
      for (const code of [...required, ...ORDER_REJECT_REASONS]) {
        expect(API_ERROR_CODES).toContain(code);
      }
      expect(new Set(API_ERROR_CODES).size).toBe(API_ERROR_CODES.length);
    });

    it('forma { error: { code, message } } con código estable', () => {
      const body = { error: { code: 'stale_price', message: 'Precio desactualizado.' } };
      expect(apiErrorSchema.parse(body)).toEqual(body);
      expect(apiErrorSchema.safeParse({ error: { code: 'otro', message: '' } }).success).toBe(
        false,
      );
      expect(apiErrorSchema.safeParse({ code: 'stale_price', message: '' }).success).toBe(false);
    });

    it('cada código tiene estado HTTP', () => {
      for (const code of API_ERROR_CODES) {
        expect(API_ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      }
      expect(API_ERROR_HTTP_STATUS.validation_error).toBe(400);
      expect(API_ERROR_HTTP_STATUS.unauthorized).toBe(401);
      expect(API_ERROR_HTTP_STATUS.rate_limited).toBe(429);
      expect(API_ERROR_HTTP_STATUS.below_minimum).toBe(422);
    });
  });

  describe('velas REST', () => {
    it('intervalos con 4h, cada uno múltiplo del anterior', () => {
      expect(CANDLE_INTERVALS).toEqual(['1m', '5m', '15m', '1h', '4h', '1d']);
      expect(CANDLE_INTERVAL_MS['4h']).toBe(4 * 3_600_000);
      for (let i = 1; i < CANDLE_INTERVALS.length; i++) {
        const previous = CANDLE_INTERVAL_MS[CANDLE_INTERVALS[i - 1]!];
        expect(CANDLE_INTERVAL_MS[CANDLE_INTERVALS[i]!] % previous).toBe(0);
      }
    });

    it('convierte la query string y aplica el límite por defecto', () => {
      expect(
        candlesQuerySchema.parse({ symbol: 'BTCUSD', interval: '4h', from: '1000', to: '2000' }),
      ).toEqual({
        symbol: 'BTCUSD',
        interval: '4h',
        from: 1000,
        to: 2000,
        limit: CANDLES_DEFAULT_LIMIT,
      });
      expect(candlesQuerySchema.parse({ symbol: 'BTCUSD', interval: '1m', limit: '10' })).toEqual({
        symbol: 'BTCUSD',
        interval: '1m',
        limit: 10,
      });
    });

    it('rechaza límites fuera de rango, from > to e intervalos desconocidos', () => {
      const query = { symbol: 'BTCUSD', interval: '1m' };
      expect(candlesQuerySchema.safeParse({ ...query, limit: '0' }).success).toBe(false);
      expect(candlesQuerySchema.safeParse({ ...query, limit: '1001' }).success).toBe(false);
      expect(candlesQuerySchema.safeParse({ ...query, from: '2000', to: '1000' }).success).toBe(
        false,
      );
      expect(candlesQuerySchema.safeParse({ ...query, from: 'ayer' }).success).toBe(false);
      expect(candlesQuerySchema.safeParse({ ...query, interval: '2h' }).success).toBe(false);
    });

    it('un from, to o limit vacío cuenta como no enviado', () => {
      expect(
        candlesQuerySchema.parse({ symbol: 'BTCUSD', interval: '1m', from: '', to: '' }),
      ).toEqual({ symbol: 'BTCUSD', interval: '1m', limit: CANDLES_DEFAULT_LIMIT });
      expect(candlesQuerySchema.parse({ symbol: 'BTCUSD', interval: '1m', limit: '' })).toEqual({
        symbol: 'BTCUSD',
        interval: '1m',
        limit: CANDLES_DEFAULT_LIMIT,
      });
      expect(
        candlesQuerySchema.parse({ symbol: 'BTCUSD', interval: '1m', from: ' ', limit: ' ' }),
      ).toEqual({ symbol: 'BTCUSD', interval: '1m', limit: CANDLES_DEFAULT_LIMIT });
      // Sin limit, también el valor por defecto; un limit no numérico sigue siendo inválido.
      expect(candlesQuerySchema.parse({ symbol: 'BTCUSD', interval: '1m' }).limit).toBe(
        CANDLES_DEFAULT_LIMIT,
      );
      expect(
        candlesQuerySchema.safeParse({ symbol: 'BTCUSD', interval: '1m', limit: 'diez' }).success,
      ).toBe(false);
    });

    it('respuesta con símbolo, intervalo y velas', () => {
      const candle = {
        symbol: 'BTCUSD',
        interval: '1h',
        openTime: now,
        open: 1,
        high: 2,
        low: 1,
        close: 2,
        volume: 3,
      };
      const response = { symbol: 'BTCUSD', interval: '1h', candles: [candle] };
      expect(candlesResponseSchema.parse(response)).toEqual(response);
    });
  });

  it('staleAfterMs(symbol) es la única fuente del umbral obsoleto (D-11)', () => {
    expect(staleAfterMs('BTCUSD')).toBe(DEFAULT_STALE_AFTER_MS);
    expect(staleAfterMs('EURUSD')).toBe(60_000);
    expect(staleAfterMs('NGASUSD')).toBe(60_000);
    for (const symbol of SYMBOLS) expect(staleAfterMs(symbol)).toBeGreaterThan(0);
    expect(MAX_TICK_FUTURE_MS).toBe(2_000);
  });
});

describe('contrato 2.1', () => {
  it('solo agrega: CONTRACT_VERSION sigue en 2', () => {
    expect(CONTRACT_VERSION).toBe(2);
  });

  describe('ranking (D-25)', () => {
    const row = (rank: number, isMe = false) => ({
      rank,
      displayName: `Participante ${rank}`,
      returnPct: 5.1234 - rank,
      equity: 105_000,
      isMe,
    });

    it('ruta y top 50', () => {
      expect(LEADERBOARD_PATH).toBe('/leaderboard');
      expect(LEADERBOARD_TOP_N).toBe(50);
    });

    it('cutoff es live por defecto, también vacío o en blanco', () => {
      expect(leaderboardQuerySchema.parse({})).toEqual({ cutoff: 'live' });
      expect(leaderboardQuerySchema.parse({ cutoff: '' })).toEqual({ cutoff: 'live' });
      expect(leaderboardQuerySchema.parse({ cutoff: '  ' })).toEqual({ cutoff: 'live' });
      expect(leaderboardQuerySchema.parse({ cutoff: 'two_day' })).toEqual({ cutoff: 'two_day' });
      expect(leaderboardQuerySchema.parse({ cutoff: 'thirty_day' })).toEqual({
        cutoff: 'thirty_day',
      });
      expect(leaderboardQuerySchema.safeParse({ cutoff: 'final' }).success).toBe(false);
    });

    it('acepta el top con la fila propia dentro y me con el mismo puesto', () => {
      const response = {
        cutoff: 'live',
        asOf: now,
        rows: [row(1), row(2, true)],
        me: row(2, true),
      };
      expect(leaderboardResponseSchema.parse(response)).toEqual(response);
    });

    it('acepta la fila propia fuera del top, y me null sin puesto', () => {
      const rows = Array.from({ length: LEADERBOARD_TOP_N }, (_, i) => row(i + 1));
      expect(
        leaderboardResponseSchema.safeParse({
          cutoff: 'two_day',
          asOf: now,
          rows,
          me: row(73, true),
        }).success,
      ).toBe(true);
      expect(
        leaderboardResponseSchema.safeParse({ cutoff: 'thirty_day', asOf: now, rows: [], me: null })
          .success,
      ).toBe(true);
    });

    it('retorno negativo hasta −100 %', () => {
      const ok = { ...row(1), returnPct: -12.5 };
      const bad = { ...row(1), returnPct: -100.0001 };
      expect(
        leaderboardResponseSchema.safeParse({ cutoff: 'live', asOf: now, rows: [ok], me: null })
          .success,
      ).toBe(true);
      expect(
        leaderboardResponseSchema.safeParse({ cutoff: 'live', asOf: now, rows: [bad], me: null })
          .success,
      ).toBe(false);
    });

    it('rechaza más de 50 filas, dos filas propias, me distinto de la fila propia y me sin isMe', () => {
      const parse = (rows: unknown[], me: unknown) =>
        leaderboardResponseSchema.safeParse({ cutoff: 'live', asOf: now, rows, me }).success;
      const tooMany = Array.from({ length: LEADERBOARD_TOP_N + 1 }, (_, i) => row(i + 1));
      expect(parse(tooMany, null)).toBe(false);
      expect(parse([row(1, true), row(2, true)], row(1, true))).toBe(false);
      expect(parse([row(1), row(2, true)], row(9, true))).toBe(false);
      expect(parse([row(1), row(2, true)], null)).toBe(false);
      expect(parse([row(1)], row(7))).toBe(false);
    });

    it('rechaza puestos que no van seguidos desde 1 y la fila propia del top sin isMe', () => {
      const parse = (rows: unknown[], me: unknown) =>
        leaderboardResponseSchema.safeParse({ cutoff: 'live', asOf: now, rows, me }).success;
      expect(parse([row(1), row(3)], null)).toBe(false);
      expect(parse([row(1), row(1)], null)).toBe(false);
      expect(parse([row(2)], null)).toBe(false);
      expect(parse([row(1), row(2)], row(2, true))).toBe(false);
    });

    it('me dentro del top es igual a su fila de rows', () => {
      const parse = (me: unknown) =>
        leaderboardResponseSchema.safeParse({
          cutoff: 'live',
          asOf: now,
          rows: [row(1), row(2, true)],
          me,
        }).success;
      expect(parse(row(2, true))).toBe(true);
      expect(parse({ ...row(2, true), displayName: 'Otro nombre' })).toBe(false);
      expect(parse({ ...row(2, true), returnPct: 9.9999 })).toBe(false);
      expect(parse({ ...row(2, true), equity: 99_000 })).toBe(false);
    });

    it('rechaza equity negativa', () => {
      expect(
        leaderboardResponseSchema.safeParse({
          cutoff: 'live',
          asOf: now,
          rows: [{ ...row(1), equity: -0.01 }],
          me: null,
        }).success,
      ).toBe(false);
    });

    it('rechaza puesto 0, displayName vacío y cutoff desconocido', () => {
      const parse = (r: unknown, cutoff = 'live') =>
        leaderboardResponseSchema.safeParse({ cutoff, asOf: now, rows: [r], me: null }).success;
      expect(parse({ ...row(1), rank: 0 })).toBe(false);
      expect(parse({ ...row(1), displayName: '' })).toBe(false);
      expect(parse(row(1), 'final')).toBe(false);
    });
  });

  describe('listas de órdenes y posiciones (D-26)', () => {
    it('GET /orders y GET /positions', () => {
      expect(ORDERS_PATH).toBe('/orders');
      expect(POSITIONS_PATH).toBe('/positions');
    });

    it('limit por defecto 50, también vacío; máximo 100', () => {
      expect(ordersQuerySchema.parse({})).toEqual({ limit: ORDERS_DEFAULT_LIMIT });
      expect(ordersQuerySchema.parse({ limit: '', cursor: ' ' })).toEqual({
        limit: ORDERS_DEFAULT_LIMIT,
      });
      expect(ordersQuerySchema.parse({ limit: '100', cursor: 'abc' })).toEqual({
        limit: ORDERS_MAX_LIMIT,
        cursor: 'abc',
      });
      expect(ordersQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
      expect(ordersQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
      expect(ordersQuerySchema.safeParse({ limit: '2.5' }).success).toBe(false);
      expect(ordersQuerySchema.safeParse({ cursor: 'x'.repeat(257) }).success).toBe(false);
    });

    it('respuesta paginada con nextCursor o null', () => {
      const page = { orders: [order], nextCursor: 'c2' };
      expect(ordersResponseSchema.parse(page)).toEqual(page);
      expect(ordersResponseSchema.safeParse({ orders: [], nextCursor: null }).success).toBe(true);
      expect(ordersResponseSchema.safeParse({ orders: [], nextCursor: '' }).success).toBe(false);
      expect(
        ordersResponseSchema.safeParse({
          orders: Array.from({ length: ORDERS_MAX_LIMIT + 1 }, () => order),
          nextCursor: null,
        }).success,
      ).toBe(false);
    });

    it('posiciones abiertas', () => {
      expect(positionsResponseSchema.parse({ positions: [position] })).toEqual({
        positions: [position],
      });
      expect(positionsResponseSchema.safeParse({}).success).toBe(false);
    });
  });

  describe('candleSymbols en subscribe (D-26)', () => {
    const parse = (message: unknown) => marketClientMessageSchema.safeParse(message).success;

    it('velas solo de algunos símbolos suscritos', () => {
      expect(
        parse({
          type: 'subscribe',
          symbols: ['BTCUSD', 'ETHUSD'],
          candleInterval: '1m',
          candleSymbols: ['ETHUSD'],
        }),
      ).toBe(true);
    });

    it('sin candleSymbols todo sigue como en v2', () => {
      expect(parse({ type: 'subscribe', symbols: ['BTCUSD'], candleInterval: '5m' })).toBe(true);
      expect(parse({ type: 'subscribe', symbols: ['BTCUSD'] })).toBe(true);
    });

    it('rechaza candleSymbols sin candleInterval, vacío o fuera de symbols', () => {
      expect(parse({ type: 'subscribe', symbols: ['BTCUSD'], candleSymbols: ['BTCUSD'] })).toBe(
        false,
      );
      expect(
        parse({ type: 'subscribe', symbols: ['BTCUSD'], candleInterval: '1m', candleSymbols: [] }),
      ).toBe(false);
      expect(
        parse({
          type: 'subscribe',
          symbols: ['BTCUSD'],
          candleInterval: '1m',
          candleSymbols: ['ETHUSD'],
        }),
      ).toBe(false);
    });
  });
});

describe('contrato 2.2', () => {
  it('solo agrega: CONTRACT_VERSION sigue en 2', () => {
    expect(CONTRACT_VERSION).toBe(2);
  });

  describe('resumen de 24 h (GET /market/summary)', () => {
    const summary = {
      symbol: 'BTCUSD',
      open24h: 60_000,
      high24h: 61_500,
      low24h: 59_800,
      volumeUsd24h: 1_250_000.5,
      closes: [60_100, 59_900, 61_200],
    };
    const parse = (...symbols: unknown[]) =>
      marketSummaryResponseSchema.safeParse({ ts: now, symbols }).success;

    it('ruta interna y tope de cierres: 24 h en velas de 15 min y la vela en curso', () => {
      expect(MARKET_SUMMARY_PATH).toBe('/summary');
      expect(MARKET_SUMMARY_MAX_CLOSES).toBe(97);
      expect(MARKET_SUMMARY_MAX_CLOSES).toBe(
        CANDLE_INTERVAL_MS['1d'] / CANDLE_INTERVAL_MS['15m'] + 1,
      );
    });

    it('acepta los 31 símbolos con todos sus cierres', () => {
      const closes = Array.from({ length: MARKET_SUMMARY_MAX_CLOSES }, (_, i) => 60_000 + i);
      const response = {
        ts: now,
        symbols: SYMBOLS.map((symbol) => ({ ...summary, symbol, closes })),
      };
      expect(marketSummaryResponseSchema.parse(response)).toEqual(response);
    });

    it('un símbolo sin velas no viene: la lista puede ser parcial o vacía, closes no', () => {
      expect(parse(summary)).toBe(true);
      expect(parse()).toBe(true);
      expect(parse({ ...summary, closes: [] })).toBe(false);
    });

    it('acepta un solo cierre, un precio que no se movió y volumen 0', () => {
      const flat = { open24h: 1.1, high24h: 1.1, low24h: 1.1, volumeUsd24h: 0, closes: [1.1] };
      expect(parse({ symbol: 'EURUSD', ...flat })).toBe(true);
    });

    it('rechaza más de 97 cierres', () => {
      const closes = Array.from({ length: MARKET_SUMMARY_MAX_CLOSES + 1 }, () => 60_000);
      expect(parse({ ...summary, closes })).toBe(false);
    });

    it('rechaza un símbolo repetido o fuera del catálogo', () => {
      expect(parse(summary, { ...summary, symbol: 'ETHUSD' })).toBe(true);
      expect(parse(summary, summary)).toBe(false);
      expect(parse({ ...summary, symbol: 'JPM' })).toBe(false);
    });

    it('rechaza una apertura o un cierre fuera del máximo y el mínimo', () => {
      expect(parse({ ...summary, open24h: 61_500.01 })).toBe(false);
      expect(parse({ ...summary, open24h: 59_799.99 })).toBe(false);
      expect(parse({ ...summary, closes: [60_100, 61_500.01] })).toBe(false);
      expect(parse({ ...summary, closes: [59_799.99, 60_100] })).toBe(false);
      expect(parse({ ...summary, closes: [61_500, 59_800] })).toBe(true);
    });

    it('rechaza precio 0, volumen negativo y campos que faltan', () => {
      expect(parse({ ...summary, low24h: 0 })).toBe(false);
      expect(parse({ ...summary, volumeUsd24h: -0.01 })).toBe(false);
      for (const field of Object.keys(summary)) {
        expect(parse({ ...summary, [field]: undefined }), field).toBe(false);
      }
      expect(marketSummaryResponseSchema.safeParse({ symbols: [summary] }).success).toBe(false);
      expect(marketSummaryResponseSchema.safeParse({ ts: now }).success).toBe(false);
    });
  });
});

describe('contrato 2.3', () => {
  it('solo agrega: CONTRACT_VERSION sigue en 2', () => {
    expect(CONTRACT_VERSION).toBe(2);
  });

  describe('stop loss y take profit (D-42)', () => {
    const protect = (body: unknown) => positionProtectionRequestSchema.safeParse(body).success;
    const stopped = {
      ...order,
      side: 'sell',
      clientOrderId: null,
      // Un salto de precio: la venta sale al `bid` del tick, por debajo de la línea.
      filledPrice: 57_950,
      trigger: 'stop_loss',
      triggerPrice: 58_000,
    };

    it('una respuesta sin los campos nuevos sigue valiendo y sale en null', () => {
      // Al pasar por JSON, lo que está en undefined no viaja: así responde una API anterior.
      const old = (value: object, fields: object): unknown =>
        JSON.parse(JSON.stringify({ ...value, ...fields }));
      const oldPosition = old(position, { stopLoss: undefined, takeProfit: undefined });
      const oldOrder = old(order, { trigger: undefined, triggerPrice: undefined });
      expect(oldPosition).not.toHaveProperty('stopLoss');
      expect(oldOrder).not.toHaveProperty('trigger');
      expect(positionSchema.parse(oldPosition)).toEqual(position);
      expect(orderSchema.parse(oldOrder)).toEqual(order);
    });

    it('la posición lleva una línea, las dos o ninguna; nunca en 0 ni negativa', () => {
      for (const lines of [
        { stopLoss: 58_000, takeProfit: 65_000 },
        { stopLoss: 58_000, takeProfit: null },
        { stopLoss: null, takeProfit: 65_000 },
      ]) {
        expect(positionSchema.parse({ ...position, ...lines })).toEqual({ ...position, ...lines });
      }
      expect(positionSchema.safeParse({ ...position, stopLoss: 0 }).success).toBe(false);
      expect(positionSchema.safeParse({ ...position, takeProfit: -1 }).success).toBe(false);
    });

    it('la función de ruta arma la misma que registra el servidor', () => {
      expect(positionProtectionPath(id)).toBe(`/positions/${id}/protection`);
      expect(positionProtectionPath(id)).toBe(POSITION_PROTECTION_ROUTE.replace(':id', id));
      expect(positionProtectionPath('a/b')).toBe('/positions/a%2Fb/protection');
    });

    it('el cuerpo lleva siempre las dos líneas: precio, o null para quitarla', () => {
      expect(protect({ stopLoss: 58_000, takeProfit: 65_000 })).toBe(true);
      expect(protect({ stopLoss: 58_000, takeProfit: null })).toBe(true);
      expect(protect({ stopLoss: null, takeProfit: null })).toBe(true);
      expect(protect({ stopLoss: 58_000 })).toBe(false);
      expect(protect({ takeProfit: 65_000 })).toBe(false);
      expect(protect({})).toBe(false);
      for (const bad of [0, -1, Number.NaN, Infinity, '58000', '', true]) {
        expect(protect({ stopLoss: bad, takeProfit: null }), String(bad)).toBe(false);
        expect(protect({ stopLoss: null, takeProfit: bad }), String(bad)).toBe(false);
      }
    });

    it('el esquema no compara las líneas: eso es invalid_protection, del servidor', () => {
      expect(protect({ stopLoss: 65_000, takeProfit: 58_000 })).toBe(true);
      expect(protect({ stopLoss: 58_000.123456, takeProfit: null })).toBe(true);
    });

    it('invalid_protection es un 422 de la API, no un motivo de rechazo de orden', () => {
      const body = { error: { code: 'invalid_protection', message: 'La línea ya está cruzada.' } };
      expect(apiErrorSchema.parse(body)).toEqual(body);
      expect(API_ERROR_HTTP_STATUS.invalid_protection).toBe(422);
      expect(ORDER_REJECT_REASONS).not.toContain('invalid_protection');
    });

    it('un cierre automático dice qué línea lo disparó y no lleva clientOrderId', () => {
      expect(orderSchema.parse(stopped)).toEqual(stopped);
      const taken = { ...stopped, trigger: 'take_profit', triggerPrice: 57_900 };
      expect(orderSchema.parse(taken)).toEqual(taken);
      expect(orderSchema.safeParse({ ...stopped, trigger: 'trailing_stop' }).success).toBe(false);
      expect(orderSchema.safeParse({ ...stopped, triggerPrice: 0 }).success).toBe(false);
    });

    it('el cliente no puede hacer pasar su orden por un cierre automático', () => {
      const request = { symbol: 'BTCUSD', side: 'sell', type: 'market', quantity: 0.5 };
      const parsed = placeOrderRequestSchema.parse({
        ...request,
        clientOrderId: id,
        trigger: 'stop_loss',
        triggerPrice: 58_000,
      });
      expect(parsed).toEqual({ ...request, clientOrderId: id });
    });

    it('WS de cuenta: los mensajes de siempre llevan las líneas y el disparo', () => {
      const guarded = { ...position, stopLoss: 58_000, takeProfit: 65_000 };
      const messages = [
        { type: 'position.update', data: guarded },
        { type: 'order.filled', data: stopped },
        {
          type: 'account.snapshot',
          account: accountView,
          positions: [guarded],
          orders: [stopped],
        },
      ];
      for (const message of messages) {
        expect(accountServerMessageSchema.parse(message)).toEqual(message);
      }
    });
  });
});
