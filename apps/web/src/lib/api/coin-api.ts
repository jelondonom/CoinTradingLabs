import {
  ACCOUNT_PATH,
  CANDLES_PATH,
  LEADERBOARD_PATH,
  LOGIN_PATH,
  LOGOUT_PATH,
  MARKET_SUMMARY_PATH,
  ORDERS_PATH,
  accountResponseSchema,
  candlesResponseSchema,
  closePositionPath,
  leaderboardResponseSchema,
  loginResponseSchema,
  marketSummaryResponseSchema,
  orderSchema,
  ordersResponseSchema,
  positionProtectionPath,
  positionSchema,
  type CandleInterval,
  type ClosePositionRequest,
  type InstrumentSymbol,
  type LeaderboardCutoff,
  type PlaceOrderRequest,
  type PositionProtectionRequest,
} from '@coin/shared';
import type { ApiClient } from './api-client.js';

/** Parámetros de `GET /market/candles` (contrato v2). `from` y `to` en ms UTC, incluidos. */
export type CandlesRequest = {
  symbol: InstrumentSymbol;
  interval: CandleInterval;
  from?: number;
  to?: number;
  limit?: number;
};

/**
 * Las llamadas del contrato v2. Las rutas y los esquemas vienen de `@coin/shared`, sin copias.
 * Una orden o un cierre que vuelve a enviarse usa el mismo `clientOrderId`: así el Backend
 * devuelve la orden original (200) en vez de crear otra.
 */
export function createCoinApi(client: ApiClient) {
  return {
    /** `POST /api/auth/login`. Un 401 aquí es "código inválido", no sesión vencida (B4). */
    async login(code: string, signal?: AbortSignal) {
      const result = await client.request({
        service: 'api',
        path: LOGIN_PATH,
        method: 'POST',
        body: { code },
        schema: loginResponseSchema,
        sessionRequired: false,
        signal,
      });
      // Sesión nueva: un 401 posterior vuelve a avisar.
      if (result.ok) client.clearUnauthorized();
      return result;
    },

    /** `POST /api/auth/logout`: 204 y el servidor borra la cookie. */
    logout(signal?: AbortSignal) {
      return client.request({ service: 'api', path: LOGOUT_PATH, method: 'POST', signal });
    },

    /** `GET /api/account`: la cuenta (`accountView`) y las posiciones abiertas. */
    getAccount(signal?: AbortSignal) {
      return client.request({
        service: 'api',
        path: ACCOUNT_PATH,
        schema: accountResponseSchema,
        signal,
      });
    },

    /** `POST /api/orders`: 201 si la orden es nueva, 200 si repite un `clientOrderId`. */
    placeOrder(order: PlaceOrderRequest, signal?: AbortSignal) {
      return client.request({
        service: 'api',
        path: ORDERS_PATH,
        method: 'POST',
        body: order,
        schema: orderSchema,
        signal,
      });
    },

    /**
     * `GET /api/orders`: el historial, de la más nueva a la más antigua (D-26). Para la página
     * siguiente se manda el `nextCursor` de la anterior, tal cual.
     */
    listOrders({ cursor, limit }: { cursor?: string; limit?: number } = {}, signal?: AbortSignal) {
      return client.request({
        service: 'api',
        path: ORDERS_PATH,
        query: { cursor, limit },
        schema: ordersResponseSchema,
        signal,
      });
    },

    /** `POST /api/positions/:id/close`: vende la posición completa y responde la orden. */
    closePosition(positionId: string, body: ClosePositionRequest, signal?: AbortSignal) {
      return client.request({
        service: 'api',
        path: closePositionPath(positionId),
        method: 'POST',
        body,
        schema: orderSchema,
        signal,
      });
    },

    /**
     * `PUT /api/positions/:id/protection` (D-42): pone el stop loss y el take profit, y responde la posición.
     * Van siempre los dos: `null` quita esa línea. Repetir la petición deja lo mismo.
     */
    setProtection(positionId: string, body: PositionProtectionRequest, signal?: AbortSignal) {
      return client.request({
        service: 'api',
        path: positionProtectionPath(positionId),
        method: 'PUT',
        body,
        schema: positionSchema,
        signal,
      });
    },

    /**
     * `GET /api/leaderboard?cutoff=…` (D-25): el top 50 y la fila propia, en el orden del servidor.
     * Un corte que todavía no se ha tomado responde 404 `not_found`.
     */
    getLeaderboard(cutoff: LeaderboardCutoff, signal?: AbortSignal) {
      return client.request({
        service: 'api',
        path: LEADERBOARD_PATH,
        query: { cutoff },
        schema: leaderboardResponseSchema,
        signal,
      });
    },

    /** `GET /market/candles`: velas ascendentes por `openTime`. market-data no usa sesión. */
    getCandles({ symbol, interval, from, to, limit }: CandlesRequest, signal?: AbortSignal) {
      return client.request({
        service: 'market',
        path: CANDLES_PATH,
        query: { symbol, interval, from, to, limit },
        schema: candlesResponseSchema,
        signal,
      });
    },

    /** `GET /market/summary` (contrato 2.2): las últimas 24 h de todos los símbolos, sin sesión. */
    getMarketSummary(signal?: AbortSignal) {
      return client.request({
        service: 'market',
        path: MARKET_SUMMARY_PATH,
        schema: marketSummaryResponseSchema,
        signal,
      });
    },
  };
}

export type CoinApi = ReturnType<typeof createCoinApi>;
