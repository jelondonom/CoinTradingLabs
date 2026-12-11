import { symbolSchema, type InstrumentSymbol } from '@coin/shared';

export type TradableRow = { symbol: string; tradable: boolean };

/** Lee `instruments`. Única lectura fuera de `candles` permitida a market-data (D-05, M3). */
export type TradableSource = () => Promise<readonly TradableRow[]>;

/** Lo único que market-data consulta de `instruments` (`apps/api/prisma/README.md`). */
export const SELECT_TRADABLE = 'SELECT symbol, tradable FROM instruments';

export function pgTradableSource(db: {
  query: (sql: string) => Promise<{ rows: TradableRow[] }>;
}): TradableSource {
  return async () => (await db.query(SELECT_TRADABLE)).rows;
}

export type TradableReaderOptions = {
  read: TradableSource;
  /** Se llama solo cuando un símbolo cambia de operable a no operable o al revés. */
  onChange: (symbol: InstrumentSymbol, enabled: boolean) => void;
  logger: {
    error: (details: object, message: string) => void;
    info: (details: object, message: string) => void;
  };
  intervalMs?: number;
};

/**
 * Lleva qué instrumentos están habilitados (`instruments.tradable`, M3). Lee cada 30 s. Si la
 * lectura falla, conserva la última lista y lo registra una vez al caer y otra al volver. Antes de
 * la primera lectura buena, y para un símbolo que no está en la tabla, el instrumento es operable.
 */
export class TradableReader {
  private readonly enabled = new Map<InstrumentSymbol, boolean>();
  private readonly options: TradableReaderOptions;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | undefined;
  private reading: Promise<void> | undefined;
  private failing = false;

  constructor(options: TradableReaderOptions) {
    this.options = options;
    this.intervalMs = options.intervalMs ?? 30_000;
  }

  /** Lee ya y luego cada `intervalMs`. Devuelve la primera lectura, que nunca lanza. */
  start(): Promise<void> {
    this.timer ??= setInterval(() => void this.refresh(), this.intervalMs);
    return this.refresh();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  isEnabled(symbol: InstrumentSymbol): boolean {
    return this.enabled.get(symbol) ?? true;
  }

  /** Una lectura. Si ya hay una en curso (base lenta), no abre otra: espera esa. */
  refresh(): Promise<void> {
    this.reading ??= this.readOnce().finally(() => {
      this.reading = undefined;
    });
    return this.reading;
  }

  private async readOnce(): Promise<void> {
    let rows: readonly TradableRow[];
    try {
      rows = await this.options.read();
    } catch (error) {
      if (!this.failing) {
        this.failing = true;
        this.options.logger.error(
          { err: error },
          'no se pudo leer instruments.tradable: se conserva la última lista',
        );
      }
      return;
    }
    if (this.failing) {
      this.failing = false;
      this.options.logger.info({}, 'vuelve la lectura de instruments.tradable');
    }
    for (const row of rows) {
      const parsed = symbolSchema.safeParse(row.symbol);
      // Un símbolo fuera del catálogo de `@coin/shared` no se reparte: se ignora.
      if (!parsed.success) continue;
      const symbol = parsed.data;
      const wasEnabled = this.isEnabled(symbol);
      this.enabled.set(symbol, row.tradable);
      if (wasEnabled === row.tradable) continue;
      this.options.logger.info(
        { symbol, tradable: row.tradable },
        row.tradable ? 'instrumento habilitado' : 'instrumento deshabilitado',
      );
      this.options.onChange(symbol, row.tradable);
    }
  }
}
