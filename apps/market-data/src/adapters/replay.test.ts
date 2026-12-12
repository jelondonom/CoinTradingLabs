import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { SYMBOLS, type Tick } from '@coin/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeBookTicker } from '../normalizer/binance.js';
import { FUTURES_MESSAGES, SPOT_MESSAGES } from '../normalizer/binance.fixtures.js';
import type { FeedStatus } from './feed-adapter.js';
import { DEFAULT_REPLAY_FILE, ReplayFeedAdapter, parseRecording } from './replay.js';

const T0 = 1_800_000_000_000;

const line = (t: number, m: 'spot' | 'futures', d: string) => JSON.stringify({ t, m, d });

/** BTCUSD a los 100 ms, XAUUSD a los 600 y ETHUSD a los 1300. */
const RECORDING = [
  line(100, 'spot', SPOT_MESSAGES[0]),
  line(600, 'futures', FUTURES_MESSAGES[0]),
  line(1300, 'spot', SPOT_MESSAGES[1]),
].join('\n');

function setup(content: string | Buffer, file = 'grabacion.jsonl') {
  const ticks: Tick[] = [];
  const statuses: FeedStatus[] = [];
  const infos: string[] = [];
  const warns: Array<{ message: string; details: object }> = [];
  const feed = new ReplayFeedAdapter({
    file,
    readFile: async () => (typeof content === 'string' ? Buffer.from(content) : content),
    logger: {
      info: (_details, message) => infos.push(message),
      warn: (details, message) => warns.push({ message, details }),
    },
  });
  const handlers = {
    onTick: (tick: Tick) => ticks.push(tick),
    onStatus: (status: FeedStatus) => statuses.push(status),
  };
  return { feed, handlers, ticks, statuses, infos, warns };
}

describe('ReplayFeedAdapter (paso 5)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it('reproduce en orden y con el ritmo grabado; ts es la hora de reproducción', async () => {
    const { feed, handlers, ticks, statuses } = setup(RECORDING);
    await feed.start(handlers);
    expect(statuses).toEqual(['connected']);

    await vi.advanceTimersByTimeAsync(99);
    expect(ticks).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(ticks.map((t) => t.symbol)).toEqual(['BTCUSD']);
    await vi.advanceTimersByTimeAsync(499);
    expect(ticks).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ticks.map((t) => t.symbol)).toEqual(['BTCUSD', 'XAUUSD']);
    await vi.advanceTimersByTimeAsync(700);
    expect(ticks.map((t) => [t.symbol, t.ts])).toEqual([
      ['BTCUSD', T0 + 100],
      ['XAUUSD', T0 + 600],
      ['ETHUSD', T0 + 1300],
    ]);
    // Mismo resultado que el normalizador del feed real.
    const expected = normalizeBookTicker('spot', SPOT_MESSAGES[0], T0 + 100);
    expect(expected.ok && expected.tick).toEqual(ticks[0]);
    await feed.stop();
  });

  it('al terminar vuelve a empezar y registra cada vuelta (P1)', async () => {
    const { feed, handlers, ticks, infos } = setup(RECORDING);
    await feed.start(handlers);
    await vi.advanceTimersByTimeAsync(1300);
    expect(ticks).toHaveLength(3);
    expect(infos.filter((m) => m === 'replay: vuelta completa')).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(ticks).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1300);
    expect(ticks.map((t) => t.symbol)).toEqual([
      'BTCUSD',
      'XAUUSD',
      'ETHUSD',
      'BTCUSD',
      'XAUUSD',
      'ETHUSD',
    ]);
    // Entre vueltas hay al menos 1 s: el primer mensaje de la vuelta 2 llega 1 s después del último.
    expect(ticks[3]?.ts).toBe(T0 + 2300);
    expect(infos.filter((m) => m === 'replay: vuelta completa')).toHaveLength(2);
    await feed.stop();
  });

  it('descarta líneas y mensajes que no cumplen el contrato y lo registra', async () => {
    const content = [
      'no es json',
      JSON.stringify({ t: 10, m: 'otro', d: SPOT_MESSAGES[0] }),
      line(20, 'spot', '{"stream":"x","data":{}}'),
      line(30, 'spot', SPOT_MESSAGES[2]),
    ].join('\n');
    const { feed, handlers, ticks, warns } = setup(content);
    await feed.start(handlers);
    await vi.advanceTimersByTimeAsync(30);
    expect(ticks.map((t) => t.symbol)).toEqual(['EURUSD']);
    expect(warns.map((w) => w.message)).toEqual([
      'replay: líneas inválidas en la grabación',
      'replay: mensaje descartado por no cumplir el contrato',
    ]);
    expect(warns[0]?.details).toMatchObject({ invalid: 2 });
    await feed.stop();
  });

  it('stop a mitad de la reproducción no emite más y avisa la desconexión', async () => {
    const { feed, handlers, ticks, statuses } = setup(RECORDING);
    await feed.start(handlers);
    await vi.advanceTimersByTimeAsync(700);
    await feed.stop();
    await feed.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ticks).toHaveLength(2);
    expect(statuses).toEqual(['connected', 'disconnected']);
  });

  it('lee grabaciones comprimidas y rechaza una sin mensajes válidos', async () => {
    const gz = setup(gzipSync(RECORDING), 'grabacion.jsonl.gz');
    await gz.feed.start(gz.handlers);
    await vi.advanceTimersByTimeAsync(1300);
    expect(gz.ticks).toHaveLength(3);
    await gz.feed.stop();

    const empty = setup('\n\n');
    await expect(empty.feed.start(empty.handlers)).rejects.toThrow('no tiene mensajes válidos');
    expect(empty.statuses).toEqual([]);
  });

  it('una grabación de desfase 0 no se repite en el mismo milisegundo', async () => {
    const { feed, handlers, ticks } = setup(line(0, 'spot', SPOT_MESSAGES[0]));
    await feed.start(handlers);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ticks.length).toBeLessThanOrEqual(6);
    await feed.stop();
  });

  it('un stop mientras se lee el archivo impide que arranque', async () => {
    let release: (buffer: Buffer) => void = () => {};
    const ticks: Tick[] = [];
    const statuses: FeedStatus[] = [];
    const feed = new ReplayFeedAdapter({
      file: 'grabacion.jsonl',
      readFile: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    });
    const starting = feed.start({
      onTick: (tick) => ticks.push(tick),
      onStatus: (status) => statuses.push(status),
    });
    await feed.stop();
    release(Buffer.from(RECORDING));
    await starting;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ticks).toEqual([]);
    expect(statuses).toEqual([]);
  });

  it('no se puede iniciar dos veces', async () => {
    const { feed, handlers } = setup(RECORDING);
    await feed.start(handlers);
    await expect(feed.start(handlers)).rejects.toThrow('ya está iniciado');
    await feed.stop();
  });
});

describe('grabación incluida (recordings/)', () => {
  it('dura al menos 10 minutos, cubre los 31 símbolos y todos sus mensajes pasan el normalizador', () => {
    const { lines, invalid } = parseRecording(
      (DEFAULT_REPLAY_FILE.endsWith('.gz')
        ? gunzipSync(readFileSync(DEFAULT_REPLAY_FILE))
        : readFileSync(DEFAULT_REPLAY_FILE)
      ).toString('utf8'),
    );
    expect(invalid).toBe(0);
    expect(lines.at(-1)?.t).toBeGreaterThanOrEqual(9.5 * 60_000);
    const symbols = new Set<string>();
    for (const recorded of lines) {
      const result = normalizeBookTicker(recorded.m, recorded.d, T0);
      expect(result.ok).toBe(true);
      if (result.ok) symbols.add(result.tick.symbol);
    }
    expect([...symbols].sort()).toEqual([...SYMBOLS].sort());
  });
});
