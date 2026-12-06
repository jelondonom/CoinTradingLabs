import type { OrdersQuery, OrdersResponse } from '@coin/shared';
import { validationError } from '../../errors/app-error.js';
import type { TradingDeps } from '../deps.js';
import { toOrderDto } from '../dto.js';
import { decodeOrderCursor, encodeOrderCursor } from './order-cursor.js';

/**
 * `GET /orders` (contrato 2.1, A9): órdenes de la cuenta, de la más nueva a la más antigua, por
 * páginas de `query.limit`. Siempre filtra por la cuenta de la sesión: un cursor de otra cuenta solo
 * marca una posición y no deja ver nada ajeno.
 */
export async function listOrders(
  deps: Pick<TradingDeps, 'db'>,
  accountId: string,
  query: OrdersQuery,
): Promise<OrdersResponse> {
  const cursor = query.cursor === undefined ? null : decodeOrderCursor(query.cursor);
  if (query.cursor !== undefined && !cursor) {
    throw validationError('El cursor no es válido: usa el `nextCursor` de la respuesta anterior.');
  }

  // Una de más para saber si hay página siguiente sin otra consulta.
  const rows = await deps.db.order.findMany({
    where: {
      accountId,
      ...(cursor && {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      }),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
  });

  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    orders: page.map(toOrderDto),
    nextCursor:
      rows.length > query.limit && last
        ? encodeOrderCursor({ createdAt: last.createdAt, id: last.id })
        : null,
  };
}
