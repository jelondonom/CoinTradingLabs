import { CANDLE_INTERVAL_MS, type CandleInterval, type InstrumentSymbol } from '@coin/shared';
import { roundTo } from '../normalizer/binance.js';
import { DERIVED_INTERVALS, periodStart, type DerivedInterval } from './derive.js';

const MINUTE_MS = CANDLE_INTERVAL_MS['1m'];
const DAY_MS = CANDLE_INTERVAL_MS['1d'];
/** Decimales de la columna `volume` (`DECIMAL(28,8)`). */
const VOLUME_DECIMALS = 8;

/** Vela mayor cuyo volumen no se pudo sumar entero: hay que pedírselo a Binance. */
export type VolumePeriod = {
  symbol: InstrumentSymbol;
  interval: DerivedInterval;
  openTime: number;
};

type Minute = { volume: number; final: boolean };
/**
 * Suma de los minutos de un período y cuántos de ellos ya cerraron. `confirmed` es el total que dio
 * Binance para el período terminado: manda sobre la suma.
 */
type Period = { sum: number; finals: number; confirmed?: number };
/**
 * Volumen que Binance dio para el período entero cuando faltaban minutos aquí: `base` es lo de
 * antes de `fromMinute` y `tail` lo que se ha ido sumando desde ahí.
 */
type Seed = { openTime: number; fromMinute: number; base: number; tail: number };

type Book = {
  minutes: Map<number, Minute>;
  periods: Map<string, Period>;
  seeds: Map<DerivedInterval, Seed>;
  /** Último día visto, para soltar lo que ya no se puede volver a usar. */
  day: number;
};

const periodKey = (interval: DerivedInterval, openTime: number) => `${interval}|${openTime}`;

/**
 * Volumen de Binance por minuto. El de las velas mayores es la suma de sus minutos, así que todas
 * salen de la misma fuente que el OHLC (D-28). Guarda ayer y hoy.
 */
export class VolumeLedger {
  private readonly books = new Map<InstrumentSymbol, Book>();

  /**
   * Volumen de un minuto. Mientras está en curso solo puede crecer; el del cierre (`final`) manda y
   * ya no lo cambia ninguno en curso.
   */
  record(symbol: InstrumentSymbol, openTime: number, volume: number, final: boolean): void {
    const book = this.book(symbol);
    const previous = book.minutes.get(openTime);
    if (previous?.final && !final) return;
    const next = final ? volume : Math.max(previous?.volume ?? 0, volume);
    const delta = next - (previous?.volume ?? 0);
    const newFinal = final && !previous?.final ? 1 : 0;
    book.minutes.set(openTime, { volume: next, final: final || (previous?.final ?? false) });

    for (const interval of DERIVED_INTERVALS) {
      const start = periodStart(interval, openTime);
      const key = periodKey(interval, start);
      const period = book.periods.get(key) ?? { sum: 0, finals: 0 };
      period.sum += delta;
      period.finals += newFinal;
      book.periods.set(key, period);
      const seed = book.seeds.get(interval);
      if (seed?.openTime === start && openTime >= seed.fromMinute) seed.tail += delta;
    }
    this.prune(book, openTime);
  }

  /**
   * Volumen que Binance da para un período en curso, con el que se cuenta si aquí faltan minutos
   * de antes (un reinicio a media tarde no tiene desde las 00:00 los de la vela diaria).
   */
  seed(
    symbol: InstrumentSymbol,
    interval: DerivedInterval,
    openTime: number,
    volume: number,
    now: number,
  ): void {
    const book = this.book(symbol);
    const end = openTime + CANDLE_INTERVAL_MS[interval];
    const fromMinute = Math.max(openTime, periodStart('1m', now));
    let missing = false;
    for (let time = openTime; time < fromMinute && !missing; time += MINUTE_MS) {
      missing = !book.minutes.get(time)?.final;
    }
    if (!missing) {
      book.seeds.delete(interval);
      return;
    }
    let tail = 0;
    for (const [time, minute] of book.minutes) {
      if (time >= fromMinute && time < end) tail += minute.volume;
    }
    const base = Math.max(0, volume - (book.minutes.get(fromMinute)?.volume ?? 0));
    book.seeds.set(interval, { openTime, fromMinute, base, tail });
  }

  /** Volumen que Binance da para un período ya terminado al que aquí le faltaban minutos. */
  confirm(
    symbol: InstrumentSymbol,
    interval: DerivedInterval,
    openTime: number,
    volume: number,
  ): void {
    const { periods } = this.book(symbol);
    const key = periodKey(interval, openTime);
    periods.set(key, { ...(periods.get(key) ?? { sum: 0, finals: 0 }), confirmed: volume });
  }

  volume(symbol: InstrumentSymbol, interval: CandleInterval, openTime: number): number {
    const book = this.books.get(symbol);
    if (!book) return 0;
    if (interval === '1m') return book.minutes.get(openTime)?.volume ?? 0;
    const period = book.periods.get(periodKey(interval, openTime));
    if (period?.confirmed !== undefined) return period.confirmed;
    const seed = book.seeds.get(interval);
    const total =
      seed?.openTime === openTime && !this.complete(symbol, interval, openTime)
        ? seed.base + seed.tail
        : (period?.sum ?? 0);
    return Math.max(0, roundTo(total, VOLUME_DECIMALS));
  }

  /** ¿Dio Binance volumen de ese minuto sin haber dado todavía su cierre? */
  awaitingFinal(symbol: InstrumentSymbol, openTime: number): boolean {
    return this.books.get(symbol)?.minutes.get(openTime)?.final === false;
  }

  /** ¿Ya cerraron aquí todos los minutos del período? */
  complete(symbol: InstrumentSymbol, interval: DerivedInterval, openTime: number): boolean {
    const period = this.books.get(symbol)?.periods.get(periodKey(interval, openTime));
    return period?.finals === CANDLE_INTERVAL_MS[interval] / MINUTE_MS;
  }

  private book(symbol: InstrumentSymbol): Book {
    let book = this.books.get(symbol);
    if (!book) {
      book = { minutes: new Map(), periods: new Map(), seeds: new Map(), day: 0 };
      this.books.set(symbol, book);
    }
    return book;
  }

  /** Al empezar un día, borra lo anterior a ayer. */
  private prune(book: Book, openTime: number): void {
    const day = periodStart('1d', openTime);
    if (day <= book.day) return;
    book.day = day;
    const cutoff = day - DAY_MS;
    for (const time of book.minutes.keys()) if (time < cutoff) book.minutes.delete(time);
    for (const key of book.periods.keys()) {
      if (Number(key.slice(key.indexOf('|') + 1)) < cutoff) book.periods.delete(key);
    }
  }
}
