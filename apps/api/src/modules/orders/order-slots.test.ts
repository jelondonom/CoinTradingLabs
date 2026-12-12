import { describe, expect, it, vi } from 'vitest';
import { OrderSlotTimeoutError, OrderSlots, orderSlotsFor } from './order-slots.js';

/** Promesa que el test resuelve a mano. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('OrderSlots (DEF-006)', () => {
  it('deja correr como máximo `max` a la vez y atiende a los demás en orden de llegada', async () => {
    const slots = new OrderSlots(2);
    const started: number[] = [];
    const gates = Array.from({ length: 5 }, deferred);
    const runs = gates.map((gate, index) =>
      slots.run(async () => {
        started.push(index);
        await gate.promise;
      }),
    );

    await Promise.resolve();
    expect(started).toEqual([0, 1]);
    expect(slots.waitingCount).toBe(3);

    gates[1]?.resolve();
    await vi.waitFor(() => expect(started).toEqual([0, 1, 2]));
    gates[0]?.resolve();
    await vi.waitFor(() => expect(started).toEqual([0, 1, 2, 3]));
    for (const gate of gates) gate.resolve();
    await Promise.all(runs);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(slots.waitingCount).toBe(0);
  });

  it('libera el lugar aunque la tarea falle', async () => {
    const slots = new OrderSlots(1);
    await expect(slots.run(() => Promise.reject(new Error('falla')))).rejects.toThrow('falla');
    await expect(slots.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });

  it('ninguna orden espera sin límite: al vencer la espera sale con OrderSlotTimeoutError', async () => {
    vi.useFakeTimers();
    try {
      const slots = new OrderSlots(1, 10_000);
      const busy = deferred();
      const first = slots.run(() => busy.promise);
      const second = slots.run(() => Promise.resolve('nunca'));
      const settled = expect(second).rejects.toBeInstanceOf(OrderSlotTimeoutError);

      await vi.advanceTimersByTimeAsync(9_999);
      expect(slots.waitingCount).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      await settled;
      expect(slots.waitingCount).toBe(0);

      // El que salió por tiempo no se lleva el lugar: el siguiente entra en cuanto se libera.
      busy.resolve();
      await first;
      await expect(slots.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reserva 4 conexiones del pool y siempre deja al menos un lugar', () => {
    expect(orderSlotsFor(20)).toBe(16);
    expect(orderSlotsFor(10)).toBe(6);
    expect(orderSlotsFor(2)).toBe(1);
    expect(() => new OrderSlots(0)).toThrow();
  });
});
