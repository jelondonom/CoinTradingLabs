/** Espera máxima por un lugar en la fila de órdenes (DEF-006, Gerente, 2026-12-12). */
export const ORDER_SLOT_MAX_WAIT_MS = 10_000;

/** Conexiones del pool que quedan fuera de la fila: login, `GET /account`, listas y WS. */
export const POOL_RESERVED_CONNECTIONS = 4;

/** Lugares de la fila para un pool de `poolMax` conexiones: siempre al menos uno. */
export function orderSlotsFor(poolMax: number): number {
  return Math.max(1, poolMax - POOL_RESERVED_CONNECTIONS);
}

/** La orden esperó su lugar más de `ORDER_SLOT_MAX_WAIT_MS`: no se guardó nada. */
export class OrderSlotTimeoutError extends Error {
  constructor(waitedMs: number) {
    super(`La orden esperó ${waitedMs} ms un lugar en la fila de órdenes y no se ejecutó.`);
    this.name = 'OrderSlotTimeoutError';
  }
}

type Waiter = { grant: () => void };

/**
 * Fila de órdenes del proceso (DEF-006). Cada orden ocupa una conexión del pool durante toda su
 * transacción; con muchas cuentas a la vez, el pool se agota y Prisma no inicia la transacción a
 * tiempo (P2028 → 500). La fila deja correr como máximo `max` transacciones de orden a la vez y
 * pone las demás en espera, en orden de llegada, en vez de dejarlas fallar.
 *
 * Ninguna orden espera sin límite: si no consigue lugar en `maxWaitMs`, sale de la fila con
 * `OrderSlotTimeoutError`. La ruta responde 500 `internal`, no se guarda nada y el cliente puede
 * reintentar con el mismo `clientOrderId` sin riesgo de duplicar la orden.
 */
export class OrderSlots {
  private active = 0;
  private readonly waiting: Waiter[] = [];

  constructor(
    readonly max: number,
    private readonly maxWaitMs: number = ORDER_SLOT_MAX_WAIT_MS,
  ) {
    if (!Number.isInteger(max) || max < 1) throw new Error('La fila necesita al menos un lugar.');
  }

  /** Corre `task` cuando hay lugar y libera el lugar al terminar, salga bien o mal. */
  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  /** Órdenes esperando lugar; para los tests y el log. */
  get waitingCount(): number {
    return this.waiting.length;
  }

  private acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const startedAt = Date.now();
      const waiter: Waiter = {
        grant: () => {
          clearTimeout(timer);
          resolve();
        },
      };
      const timer = setTimeout(() => {
        const index = this.waiting.indexOf(waiter);
        if (index !== -1) this.waiting.splice(index, 1);
        reject(new OrderSlotTimeoutError(Date.now() - startedAt));
      }, this.maxWaitMs);
      this.waiting.push(waiter);
    });
  }

  private release(): void {
    // El lugar pasa directo al primero que espera: `active` no cambia.
    const next = this.waiting.shift();
    if (next) next.grant();
    else this.active -= 1;
  }
}
