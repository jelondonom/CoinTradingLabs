import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { normalizeBookTicker } from '../normalizer/binance.js';
import type { FeedLogger } from './binance.js';
import type { FeedAdapter, FeedHandlers } from './feed-adapter.js';

/**
 * Grabación incluida: 10 minutos reales de los 31 símbolos, grabados con
 * `src/tools/record-binance.ts`. Misma ruta desde `src/` y desde `dist/`.
 */
export const DEFAULT_REPLAY_FILE = fileURLToPath(
  new URL('../../recordings/binance-2026-12-12.jsonl.gz', import.meta.url),
);

/** Una línea de la grabación: desfase en ms desde el inicio, mercado y mensaje crudo. */
const recordedLineSchema = z.object({
  t: z.number().int().nonnegative(),
  m: z.enum(['spot', 'futures']),
  d: z.string(),
});
export type RecordedLine = z.infer<typeof recordedLineSchema>;

export type ReplayFeedOptions = {
  /** Ruta de la grabación, `.jsonl` o `.jsonl.gz`. */
  file: string;
  logger?: FeedLogger;
  /** Inyectables para tests. */
  readFile?: (file: string) => Promise<Buffer>;
  now?: () => number;
};

/** Se registra el primer mensaje rechazado y luego uno de cada tantos, como en `binance.ts`. */
const REJECT_LOG_EVERY = 1_000;
/** Pausa mínima entre el último mensaje de una vuelta y el primero de la siguiente. */
const MIN_LAP_GAP_MS = 1_000;
const silentLogger: FeedLogger = { info: () => undefined, warn: () => undefined };

/** Lee la grabación. Las líneas que no cumplen el formato se cuentan y se saltan. */
export function parseRecording(content: string): { lines: RecordedLine[]; invalid: number } {
  const lines: RecordedLine[] = [];
  let invalid = 0;
  for (const raw of content.split('\n')) {
    if (raw.trim() === '') continue;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      invalid += 1;
      continue;
    }
    const parsed = recordedLineSchema.safeParse(json);
    if (parsed.success) lines.push(parsed.data);
    else invalid += 1;
  }
  // El ritmo depende del orden: se reproduce por desfase aunque el archivo venga desordenado.
  lines.sort((a, b) => a.t - b.t);
  return { lines, invalid };
}

/**
 * Feed de repetición (paso 5): mensajes reales de Binance grabados, reproducidos con sus tiempos
 * y pasados por el mismo normalizador que el feed real. `ts` es la hora de reproducción
 * (lección 5). Al terminar el archivo vuelve a empezar y registra la vuelta (Gerente, P1); entre
 * el final y el inicio hay un salto de precio. NO son precios actuales: `simulated` es `true` y
 * está bloqueado en producción salvo orden del Gerente (`env.ts`, P3).
 */
export class ReplayFeedAdapter implements FeedAdapter {
  readonly name = 'replay';
  readonly simulated = true;

  private readonly file: string;
  private readonly logger: FeedLogger;
  private readonly readFile: (file: string) => Promise<Buffer>;
  private readonly now: () => number;
  private handlers: FeedHandlers | undefined;
  private lines: RecordedLine[] = [];
  private index = 0;
  private lapStartedAt = 0;
  private lap = 1;
  private rejected = 0;
  private timer: NodeJS.Timeout | undefined;
  /** Sube con cada `stop`: un `start` que todavía leía el archivo ya no arranca. */
  private generation = 0;

  constructor(options: ReplayFeedOptions) {
    this.file = options.file;
    this.logger = options.logger ?? silentLogger;
    this.readFile = options.readFile ?? ((file) => readFile(file));
    this.now = options.now ?? Date.now;
  }

  async start(handlers: FeedHandlers): Promise<void> {
    if (this.handlers) throw new Error('El feed de repetición ya está iniciado.');
    const generation = this.generation;
    const buffer = await this.readFile(this.file);
    if (generation !== this.generation) return; // `stop` llegó mientras se leía el archivo.
    const content = (this.file.endsWith('.gz') ? gunzipSync(buffer) : buffer).toString('utf8');
    const { lines, invalid } = parseRecording(content);
    if (lines.length === 0) throw new Error(`La grabación ${this.file} no tiene mensajes válidos.`);
    if (invalid > 0) {
      this.logger.warn({ file: this.file, invalid }, 'replay: líneas inválidas en la grabación');
    }
    this.lines = lines;
    this.handlers = handlers;
    this.index = 0;
    this.lap = 1;
    this.lapStartedAt = this.now();
    const lastOffset = lines.at(-1)?.t ?? 0;
    this.logger.info(
      { file: this.file, messages: lines.length, durationMs: lastOffset },
      'replay: grabación cargada',
    );
    handlers.onStatus('connected');
    this.schedule();
  }

  stop(): Promise<void> {
    this.generation += 1;
    if (!this.handlers) return Promise.resolve();
    const { onStatus } = this.handlers;
    this.handlers = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
    onStatus('disconnected');
    return Promise.resolve();
  }

  /** Programa el siguiente mensaje según su desfase desde el inicio de la vuelta. */
  private schedule(): void {
    const next = this.lines[this.index];
    if (!next) return;
    const delayMs = Math.max(0, this.lapStartedAt + next.t - this.now());
    this.timer = setTimeout(() => this.emitDue(), delayMs);
  }

  /** Emite todo lo que ya tocaba (un timer puede llegar tarde) y programa lo siguiente. */
  private emitDue(): void {
    const handlers = this.handlers;
    if (!handlers) return;
    const now = this.now();
    for (
      let line = this.lines[this.index];
      line && this.lapStartedAt + line.t <= now;
      line = this.lines[this.index]
    ) {
      this.index += 1;
      this.emit(handlers, line, now);
      if (this.index >= this.lines.length) {
        this.logger.info({ lap: this.lap, messages: this.lines.length }, 'replay: vuelta completa');
        this.lap += 1;
        this.index = 0;
        // La vuelta nueva empieza después de una pausa: sin ráfaga de sus primeros mensajes y sin
        // repetir en el mismo milisegundo una grabación de desfase 0.
        this.lapStartedAt = now + Math.max(0, MIN_LAP_GAP_MS - (this.lines[0]?.t ?? 0));
        break;
      }
    }
    this.schedule();
  }

  private emit(handlers: FeedHandlers, line: RecordedLine, now: number): void {
    const result = normalizeBookTicker(line.m, line.d, now);
    if (result.ok) {
      handlers.onTick(result.tick);
      return;
    }
    this.rejected += 1;
    if (this.rejected % REJECT_LOG_EVERY === 1) {
      this.logger.warn(
        { market: line.m, reason: result.reason, rejected: this.rejected },
        'replay: mensaje descartado por no cumplir el contrato',
      );
    }
  }
}
