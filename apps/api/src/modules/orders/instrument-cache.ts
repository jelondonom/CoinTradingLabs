import type { Db } from '../../db/prisma.js';
import type { Instrument } from '../../generated/prisma/client.js';

/** Cada cuánto se vuelve a leer el catálogo (P3, Gerente, 2026-12-12; coherente con M3 de Datos). */
export const INSTRUMENT_CACHE_TTL_MS = 30_000;

/**
 * Catálogo de instrumentos en memoria (DEF-006). Son unas 30 filas que casi nunca cambian: leerlas
 * en cada orden ocupa una consulta de la transacción. Se recargan todas juntas cuando pasan
 * `INSTRUMENT_CACHE_TTL_MS`, así que un cambio de `tradable` tarda como máximo eso en aplicarse.
 * Si varias órdenes piden la recarga a la vez, se hace una sola lectura.
 */
export class InstrumentCache {
  private bySymbol = new Map<string, Instrument>();
  private loadedAt = Number.NEGATIVE_INFINITY;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
    private readonly ttlMs: number = INSTRUMENT_CACHE_TTL_MS,
  ) {}

  async get(symbol: string): Promise<Instrument | undefined> {
    if (this.now() - this.loadedAt >= this.ttlMs) await this.refresh();
    return this.bySymbol.get(symbol);
  }

  private refresh(): Promise<void> {
    this.loading ??= (async () => {
      try {
        const rows = await this.db.instrument.findMany();
        this.bySymbol = new Map(rows.map((row) => [row.symbol, row]));
        this.loadedAt = this.now();
      } finally {
        this.loading = null;
      }
    })();
    return this.loading;
  }
}
