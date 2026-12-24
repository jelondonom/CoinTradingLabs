import type { Candle } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BinanceHttpError } from '../history/binance-klines.js';
import { MemoryCandleStore } from './memory-candle-store.js';
import { VolumeConfirmer, type FetchCandle } from './volume-confirmer.js';
import type { VolumePeriod } from './volume-ledger.js';

const openTime = Date.UTC(2026, 11, 5);
const period: VolumePeriod = { symbol: 'BTCUSD', interval: '1d', openTime };
const stored: Candle = {
  symbol: 'BTCUSD',
  interval: '1d',
  openTime,
  open: 100,
  high: 120,
  low: 90,
  close: 110,
  volume: 5,
};

async function setup(fetchCandle: FetchCandle, saved: Candle[] = [stored]) {
  const store = new MemoryCandleStore();
  await store.addClosed(saved);
  const warnings: object[] = [];
  const confirmed: number[] = [];
  const confirmer = new VolumeConfirmer({
    fetchCandle,
    store,
    onVolume: (_period, volume) => confirmed.push(volume),
    warn: (details) => warnings.push(details),
    delayMs: 1_000,
  });
  const volumes = async () =>
    (await store.query({ symbol: 'BTCUSD', interval: '1d', limit: 10 })).map((c) => c);
  return { confirmer, warnings, volumes, confirmed };
}

describe('VolumeConfirmer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('tras la espera guarda el volumen de Binance y deja el OHLC', async () => {
    const binance = { ...stored, open: 1, high: 2, low: 0.5, close: 1.5, volume: 9_000 };
    const fetchCandle = vi.fn(() => Promise.resolve(binance));
    const { confirmer, volumes } = await setup(fetchCandle);

    confirmer.add([period]);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchCandle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(fetchCandle).toHaveBeenCalledWith(period);
    expect(await volumes()).toEqual([{ ...stored, volume: 9_000 }]);
  });

  it('si Binance no la tiene, no cambia nada', async () => {
    const { confirmer, volumes, warnings } = await setup(() => Promise.resolve(undefined));
    confirmer.add([period]);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(await volumes()).toEqual([stored]);
    expect(warnings).toEqual([]);
  });

  it('si el pedido falla, lo registra y sigue con los demás', async () => {
    const fetchCandle = vi
      .fn<FetchCandle>()
      .mockRejectedValueOnce(new Error('sin red'))
      .mockResolvedValue({ ...stored, volume: 7 });
    const { confirmer, volumes, warnings } = await setup(fetchCandle);

    confirmer.add([period, period]);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(warnings).toHaveLength(1);
    expect(await volumes()).toEqual([{ ...stored, volume: 7 }]);
  });

  it('si la vela aún no está guardada, entrega el volumen para cuando lo esté', async () => {
    const { confirmer, volumes, confirmed } = await setup(
      () => Promise.resolve({ ...stored, volume: 9_000 }),
      [],
    );
    confirmer.add([period]);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(confirmed).toEqual([9_000]);
    expect(await volumes()).toEqual([]);
  });

  it('tras un 429 no pide nada más hasta que pase la pausa, y reintenta', async () => {
    const fetchCandle = vi
      .fn<FetchCandle>()
      .mockRejectedValueOnce(new BinanceHttpError(429, 30_000, 'límite'))
      .mockResolvedValue({ ...stored, volume: 7 });
    const { confirmer, volumes } = await setup(fetchCandle);

    confirmer.add([period, period]);
    await vi.advanceTimersByTimeAsync(30_999);
    expect(fetchCandle).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(fetchCandle).toHaveBeenCalledTimes(3);
    expect(await volumes()).toEqual([{ ...stored, volume: 7 }]);
  });

  it('stop cancela lo pendiente', async () => {
    const fetchCandle = vi.fn(() => Promise.resolve(undefined));
    const { confirmer } = await setup(fetchCandle);
    confirmer.add([period]);
    confirmer.stop();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(fetchCandle).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
