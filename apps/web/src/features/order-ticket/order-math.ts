import { MIN_ORDER_USD } from '@coin/shared';
import { estimateQuantity } from './estimate-quantity.js';

/** Margen para que un producto como 0,1 × 3 no cruce el centavo por el redondeo binario. */
const EPSILON = 1e-9;

/** Redondea hacia arriba al centavo, como el `notional` de una compra (D-01). */
export function centsUp(value: number): number {
  return Math.ceil(value * 100 - EPSILON) / 100;
}

/** Redondea hacia abajo al centavo, como el `notional` de una venta (D-01). */
export function centsDown(value: number): number {
  return Math.floor(value * 100 + EPSILON) / 100;
}

/**
 * Redondea al centavo más cercano, con la mitad hacia arriba, como `roundMoney` del motor: el
 * valor de mercado de una posición (`engine/valuation.ts`).
 */
export function centsNearest(value: number): number {
  return Math.round(value * 100 + (value >= 0 ? EPSILON : -EPSILON)) / 100;
}

/**
 * Lo que el usuario escribe en el monto: solo dígitos y un separador decimal (punto o coma), con
 * hasta 2 decimales. Así el monto que se envía siempre está en centavos (T1 de engine-rules §6).
 */
export function sanitizeAmount(text: string): string {
  const cleaned = text.replace(/,/g, '.').replace(/[^\d.]/g, '');
  const [whole = '', ...rest] = cleaned.split('.');
  if (rest.length === 0) return whole;
  return `${whole}.${rest.join('').slice(0, 2)}`;
}

/** Monto escrito como número en centavos, o `null` si no hay un monto positivo. */
export function parseAmount(text: string): number | null {
  const value = Number(sanitizeAmount(text));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

export type OrderEstimate = {
  /** Cantidad redondeada hacia abajo a `quantityPrecision` (D-09), o `null` si no alcanza. */
  quantity: number | null;
  /** `cantidad × ask` con el centavo hacia arriba: lo que costaría una compra ahora. */
  cost: number | null;
  /** Monto por debajo de `MIN_ORDER_USD` (Q9), sin monto o sin cantidad. Bloquea el ticket. */
  belowMinimum: boolean;
};

/**
 * Estimación de la orden con el `ask`, como la calcula el servidor en una compra (engine-rules §6).
 * Solo informa: la cantidad y el precio reales los fija el servidor al ejecutar.
 */
export function estimateOrder(
  amount: number | null,
  ask: number | undefined,
  quantityPrecision: number,
): OrderEstimate {
  const quantity = amount === null ? null : estimateQuantity(amount, ask, quantityPrecision);
  const cost = quantity === null || ask === undefined ? null : centsUp(quantity * ask);
  return { quantity, cost, belowMinimum: cost === null || cost < MIN_ORDER_USD };
}
