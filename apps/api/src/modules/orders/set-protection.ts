import {
  staleAfterMs,
  symbolSchema,
  type Position,
  type PositionProtectionRequest,
} from '@coin/shared';
import {
  checkProtection,
  dec,
  type EngineTick,
  type InvalidProtection,
  type ProtectionResult,
} from '../../engine/index.js';
import { protectionRefused, type AppError } from '../../errors/app-error.js';
import type { Tx } from '../../db/prisma.js';
import type { TradingDeps } from '../deps.js';
import { getAccountView } from '../accounts/get-account.js';
import {
  TX_MAX_WAIT_MS,
  TX_TIMEOUT_MS,
  positionNotFound,
  type OrderDeps,
  type OrderEventsLogger,
} from './place-order.js';
import type { SavedLines } from './protection-watcher.js';

export type SetProtectionInput = PositionProtectionRequest & { positionId: string };

const INVALID_MESSAGE: Record<InvalidProtection, string> = {
  bad_price: 'El precio de la línea no es válido o tiene más decimales que los del símbolo.',
  wrong_order: 'El stop loss debe quedar por debajo del take profit.',
  already_crossed:
    'El precio ya cruzó esa línea: el stop loss va por debajo del precio de venta y el take profit, por encima.',
};

function refusal(result: Extract<ProtectionResult, { status: 'rejected' }>): AppError {
  if (result.reason === 'invalid_protection') {
    return protectionRefused(result.reason, INVALID_MESSAGE[result.detail]);
  }
  return protectionRefused(
    result.reason,
    result.reason === 'no_price'
      ? 'No hay precio de este símbolo: no se puede poner ni mover la línea.'
      : 'El precio de este símbolo no está al día: no se puede poner ni mover la línea.',
  );
}

/**
 * Fija el stop loss y el take profit de una posición abierta (D-42) y devuelve la posición.
 *
 * Usa las mismas barreras que una orden: la cola de la cuenta y el bloqueo de su fila. Así un cambio
 * de línea y un cierre de la misma posición nunca se mezclan. Repetir las mismas líneas no escribe
 * nada.
 */
export function setProtection(
  deps: OrderDeps & Pick<TradingDeps, 'protections'>,
  accountId: string,
  input: SetProtectionInput,
  log?: OrderEventsLogger,
): Promise<Position> {
  return deps.queue.run(accountId, async () => {
    const { positionId } = input;
    const found = await deps.db.position.findFirst({
      where: { id: positionId, accountId, closedAt: null },
      select: { symbol: true },
    });
    if (!found) throw positionNotFound();
    const symbol = symbolSchema.parse(found.symbol);

    const transact = async (): Promise<SavedLines | null> => {
      // Con lugar en la fila: la línea se compara con el precio de este momento (DEF-006).
      const tick = await deps.ticks.getLastTick(symbol);
      const now = deps.now();
      return deps.db.$transaction(
        (tx) => saveInTransaction(tx, { ...input, accountId, tick, now }),
        { maxWait: TX_MAX_WAIT_MS, timeout: TX_TIMEOUT_MS },
      );
    };
    const saved = await (deps.orderSlots ? deps.orderSlots.run(transact) : transact());
    // Apenas se guardan, antes de cualquier otra lectura: si algo falla después, ya se vigilan.
    if (saved) deps.protections?.update(saved);

    const view = await getAccountView(deps, accountId);
    const position = view.positions.find((item) => item.id === positionId);
    // Solo si otro proceso la cerró después de guardar las líneas.
    if (!position) throw positionNotFound();
    if (saved) {
      // Las líneas ya están guardadas: si publicar falla, la petición no falla.
      try {
        deps.events?.publish(accountId, [{ type: 'position.update', data: position }]);
      } catch (error) {
        log?.error({ err: error, positionId }, 'no se pudo publicar el cambio de stop loss');
      }
    }
    return position;
  });
}

/** Revisa y guarda las líneas, y las devuelve. `null` si ya eran esas. */
async function saveInTransaction(
  tx: Tx,
  input: SetProtectionInput & { accountId: string; tick: EngineTick | null; now: number },
): Promise<SavedLines | null> {
  const { accountId, positionId, tick, now } = input;
  // Primero la cuenta, como en una orden: con el mismo orden de bloqueos no hay abrazo mortal.
  const [account] = await tx.$queryRaw<{ userId: string; competitionId: string }[]>`
    SELECT "user_id" AS "userId", "competition_id" AS "competitionId"
    FROM "accounts" WHERE "id" = ${accountId}::uuid FOR UPDATE`;
  const position = await tx.position.findFirst({
    where: { id: positionId, accountId, closedAt: null },
    include: { instrument: { select: { pricePrecision: true } } },
  });
  if (!account || !position) throw positionNotFound();

  const current = {
    stopLoss: position.stopLoss?.toFixed() ?? null,
    takeProfit: position.takeProfit?.toFixed() ?? null,
  };
  const symbol = symbolSchema.parse(position.symbol);
  const result = checkProtection({
    now,
    tick,
    staleAfterMs: staleAfterMs(symbol),
    pricePrecision: position.instrument.pricePrecision,
    current,
    next: { stopLoss: input.stopLoss, takeProfit: input.takeProfit },
  });
  if (result.status === 'rejected') throw refusal(result);
  if (!result.changed) return null;

  const lines = {
    stopLoss: result.stopLoss?.toFixed() ?? null,
    takeProfit: result.takeProfit?.toFixed() ?? null,
  };
  const at = new Date(now);
  await tx.position.update({ where: { id: positionId }, data: { ...lines, updatedAt: at } });
  await tx.auditLog.create({
    data: {
      accountId,
      actor: account.userId,
      action: 'position.protection_set',
      entityType: 'position',
      entityId: positionId,
      payload: {
        symbol: position.symbol,
        before: current,
        after: lines,
        // El precio contra el que se revisó; quitar una línea se puede sin él.
        tick: tick && { bid: dec(tick.bid).toFixed(), ask: dec(tick.ask).toFixed(), ts: tick.ts },
        createdAt: now,
      },
      createdAt: at,
    },
  });
  return {
    positionId,
    accountId,
    competitionId: account.competitionId,
    symbol,
    ...lines,
    checkedAt: tick?.ts ?? null,
  };
}
