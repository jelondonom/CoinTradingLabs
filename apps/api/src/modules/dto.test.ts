import { ORDER_REJECT_REASONS } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { Prisma, type Order as OrderRow } from '../generated/prisma/client.js';
import { toOrderDto } from './dto.js';

const NOW = 1_800_000_000_000;

function rejectedOrder(rejectReason: OrderRow['rejectReason']): OrderRow {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    accountId: '00000000-0000-4000-8000-000000000002',
    clientOrderId: '00000000-0000-4000-8000-000000000003',
    symbol: 'BTCUSD',
    side: 'buy',
    type: 'market',
    quantity: new Prisma.Decimal('0.1'),
    amountUsd: null,
    status: 'rejected',
    rejectReason,
    filledPrice: null,
    trigger: null,
    triggerPrice: null,
    createdAt: new Date(NOW),
    filledAt: null,
  };
}

describe('toOrderDto', () => {
  it('el motivo de rechazo sale tal cual, incluido stale_price (contrato v2)', () => {
    for (const reason of ORDER_REJECT_REASONS) {
      expect(toOrderDto(rejectedOrder(reason)).rejectReason).toBe(reason);
    }
    expect(toOrderDto(rejectedOrder(null)).rejectReason).toBeNull();
  });

  it('amountUsd sale como número en una orden por monto y null en una por cantidad (D-09)', () => {
    expect(toOrderDto(rejectedOrder('no_price')).amountUsd).toBeNull();
    const byAmount = {
      ...rejectedOrder('no_price'),
      quantity: new Prisma.Decimal('0'),
      amountUsd: new Prisma.Decimal('1234.56'),
    };
    expect(toOrderDto(byAmount)).toMatchObject({ quantity: 0, amountUsd: 1234.56 });
  });

  it('un cierre automático dice qué línea lo disparó y a qué precio estaba (D-42)', () => {
    expect(toOrderDto(rejectedOrder(null))).toMatchObject({ trigger: null, triggerPrice: null });
    const stopped: OrderRow = {
      ...rejectedOrder(null),
      side: 'sell',
      trigger: 'stop_loss',
      triggerPrice: new Prisma.Decimal('58000.50000000'),
    };
    expect(toOrderDto(stopped)).toMatchObject({ trigger: 'stop_loss', triggerPrice: 58000.5 });
  });
});
