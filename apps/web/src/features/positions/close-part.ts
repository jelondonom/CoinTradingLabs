import { MIN_ORDER_USD, getInstrument, type Position } from '@coin/shared';
import { centsDown, centsUp } from '../order-ticket/order-math.js';

/** Cuánto de la posición se vende, en % (G18). Con 100 se cierra. */
export const CLOSE_PARTS = [25, 50, 75, 100] as const;
export type ClosePart = (typeof CLOSE_PARTS)[number];

/** Cuánto puede subir el precio, mientras llega la venta, sin que se venda menos de lo que se vio. */
const PRICE_MARGIN = 0.001;

export type PricedSale = {
  quantity: number;
  /** Lo que se recibiría al `bid`, con el centavo como el motor (D-01). */
  proceeds: number;
  /** El monto, en centavos, con el que el servidor vende esa cantidad (D-09). */
  amountUsd: number;
  /** El servidor la rechazaría. Cerrar toda la posición se puede siempre (D-31). */
  belowMinimum: boolean;
};

/** Sin precio solo se sabe la cantidad. */
export type PartSale =
  PricedSale | { quantity: number; proceeds: null; amountUsd: null; belowMinimum: false };

/** La venta de una parte de la posición, con la cantidad redondeada hacia abajo. */
export function partSale(position: Position, part: ClosePart, bid: number | undefined): PartSale {
  const unitsPerAsset = 10 ** getInstrument(position.symbol).quantityPrecision;
  // En unidades enteras: con decimales, la mitad de 0,58 daría 0,28.
  const units = Math.floor((Math.round(position.quantity * unitsPerAsset) * part) / 100);
  const quantity = units / unitsPerAsset;
  if (bid === undefined || bid <= 0) {
    return { quantity, proceeds: null, amountUsd: null, belowMinimum: false };
  }
  const proceeds = centsDown(quantity * bid);
  // El servidor divide el monto por su precio y redondea hacia abajo. Con el monto justo, si el precio sube
  // un poco, vendería una unidad menos, que en el oro son más de 40 USD. Con más de media, podría vender de más.
  const margin = Math.min(units * PRICE_MARGIN, 0.5) / unitsPerAsset;
  return {
    quantity,
    proceeds,
    amountUsd: centsUp((quantity + margin) * bid),
    belowMinimum: part !== 100 && proceeds < MIN_ORDER_USD,
  };
}
