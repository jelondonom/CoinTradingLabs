import { INSTRUMENTS, MIN_ORDER_USD, getInstrument, type InstrumentSymbol } from '@coin/shared';
import { describe, expect, it } from 'vitest';
import { CLOSE_PARTS, partSale } from './close-part.js';
import { aaplPosition, btcPosition } from './test-data.js';

const BID = 43_371.4;

/** La cantidad que calcula el motor (D-09): redondear hacia abajo(monto / bid), con enteros. */
function soldByServer(amountUsd: number, bid: number, symbol: InstrumentSymbol) {
  const { quantityPrecision, pricePrecision } = getInstrument(symbol);
  const cents = BigInt(Math.round(amountUsd * 100));
  const points = BigInt(Math.round(bid * 10 ** pricePrecision));
  const units = (cents * BigInt(10 ** (quantityPrecision + pricePrecision))) / (points * 100n);
  return Number(units) / 10 ** quantityPrecision;
}

describe('partSale', () => {
  it('todo: la cantidad completa, y recibe redondear hacia abajo(cantidad × bid)', () => {
    // 0,02334 × 43.371,40 = 1.012,288… → 1.012,28
    expect(partSale(btcPosition(), 100, BID)).toMatchObject({
      quantity: 0.02334,
      proceeds: 1012.28,
    });
  });

  it.each([
    [25, 0.00583, 252.85],
    [50, 0.01167, 506.14],
    [75, 0.0175, 758.99],
  ] as const)('el %d %% vende %d y recibe %d USD', (part, quantity, proceeds) => {
    expect(partSale(btcPosition(), part, BID)).toMatchObject({ quantity, proceeds });
  });

  it('la mitad de 0,58 es 0,29: la cuenta no pierde una unidad por los decimales', () => {
    expect(partSale(aaplPosition({ quantity: 0.58 }), 50, 344.88).quantity).toBe(0.29);
  });

  it('al mismo precio, el servidor vende esa misma cantidad', () => {
    for (const { symbol, quantityPrecision, pricePrecision } of INSTRUMENTS) {
      const unitsPerAsset = 10 ** quantityPrecision;
      for (let n = 1; n <= 200; n++) {
        // Como con los precios de verdad, la unidad más pequeña vale más de un centavo.
        const bid = Number(((0.02 + n * 0.0137) * unitsPerAsset).toFixed(pricePrecision));
        const quantity = Number(((n * 997.31) / bid).toFixed(quantityPrecision));
        for (const part of CLOSE_PARTS) {
          const sale = partSale(btcPosition({ symbol, quantity }), part, bid);
          expect(soldByServer(sale.amountUsd!, bid, symbol)).toBe(sale.quantity);
        }
      }
    }
  });

  // En la posición pequeña de oro, con el monto justo no alcanzaría ni una unidad y la venta se rechazaría.
  it.each([
    ['XAUUSD', 0.46, 4307.44, 0.23],
    ['XAUUSD', 0.02, 4307.44, 0.01],
    ['BNBUSD', 1.76, 565.88, 0.88],
  ] as const)(
    'si el precio se mueve 0,09 %% al enviar, la mitad de %s (%d) no cambia',
    (symbol, quantity, bid, half) => {
      const sale = partSale(btcPosition({ symbol, quantity }), 50, bid);
      expect(sale.quantity).toBe(half);
      for (const now of [bid * 1.0009, bid * 0.9991]) {
        expect(soldByServer(sale.amountUsd!, now, symbol)).toBe(half);
      }
      // Historial muestra este monto: no se aleja de lo que la pantalla dijo que recibiría.
      expect(sale.amountUsd! - sale.proceeds!).toBeLessThan(sale.proceeds! * 0.001 + 0.02);
    },
  );

  it('el mínimo bloquea una parte, nunca el cierre (D-31)', () => {
    // 0,0004 × 43.371,40 = 17,34: la mitad no llega a 10 USD y tres cuartos sí.
    const small = btcPosition({ quantity: 0.0004 });
    const blocked = CLOSE_PARTS.filter((part) => partSale(small, part, BID).belowMinimum);
    expect(blocked).toEqual([25, 50]);
    const tiny = partSale(btcPosition({ quantity: 0.0001 }), 100, BID);
    expect(tiny.proceeds).toBeLessThan(MIN_ORDER_USD);
    expect(tiny.belowMinimum).toBe(false);
  });

  it('de una posición de una sola unidad no hay parte que vender', () => {
    expect(partSale(btcPosition({ quantity: 0.00001 }), 50, BID)).toMatchObject({
      quantity: 0,
      belowMinimum: true,
    });
  });

  it.each([undefined, 0])('con el bid en %s no estima', (bid) => {
    expect(partSale(btcPosition(), 50, bid)).toEqual({
      quantity: 0.01167,
      proceeds: null,
      amountUsd: null,
      belowMinimum: false,
    });
  });
});
