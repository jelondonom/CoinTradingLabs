import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MINUTE_MS, SPREAD_MS, refreshEachMinute } from './refresh-each-minute.js';

const START = 1_800_000_000_000;
let requestedAt: number | null;
const load = vi.fn(() => {
  requestedAt = Date.now();
});
const start = () => refreshEachMinute({ load, requestedAt: () => requestedAt });
const pass = (ms: number) => vi.advanceTimersByTime(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.spyOn(Math, 'random').mockReturnValue(1);
  requestedAt = null;
  load.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('refreshEachMinute', () => {
  it('pide enseguida y después cada minuto, más hasta 5 s al azar', () => {
    start();
    expect(load).toHaveBeenCalledTimes(1);
    pass(MINUTE_MS + SPREAD_MS - 1);
    expect(load).toHaveBeenCalledTimes(1);
    pass(1);
    expect(load).toHaveBeenCalledTimes(2);
    vi.mocked(Math.random).mockReturnValue(0);
    pass(MINUTE_MS + SPREAD_MS);
    expect(load).toHaveBeenCalledTimes(3);
    pass(MINUTE_MS);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('si el último pedido tiene menos de un minuto, espera lo que falta', () => {
    requestedAt = START - 45_000;
    start();
    expect(load).not.toHaveBeenCalled();
    pass(15_000 + SPREAD_MS - 1);
    expect(load).not.toHaveBeenCalled();
    pass(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('si otra parte de la página pide cada 30 s, no pide', () => {
    start();
    for (let turn = 0; turn < 20; turn += 1) {
      pass(30_000);
      requestedAt = Date.now();
    }
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('`soon` pide otra vez en 5 s o menos, y el minuto empieza de nuevo', () => {
    const refresh = start();
    pass(20_000);
    refresh.soon();
    pass(SPREAD_MS);
    expect(load).toHaveBeenCalledTimes(2);
    pass(MINUTE_MS + SPREAD_MS - 1);
    expect(load).toHaveBeenCalledTimes(2);
    pass(1);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('`stop` cancela lo que venía', () => {
    const refresh = start();
    refresh.soon();
    refresh.stop();
    pass(10 * MINUTE_MS);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('si el reloj del equipo se atrasa, pide en vez de esperar horas', () => {
    requestedAt = START + 3_600_000;
    start();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
