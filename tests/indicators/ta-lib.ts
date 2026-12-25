/**
 * Lee los valores de referencia de TA-Lib 0.8.4 (`fixtures/ta-lib-0.8.4/`, copia exacta de los
 * publicados). Los nueve archivos traen la misma serie: IBM, 252 velas diarias de 1999.
 */
import { readFileSync } from 'node:fs';
import type { Candle } from '@coin/shared';

/** La vela del contrato, sin símbolo ni temporalidad: IBM no es un símbolo nuestro. */
export type ReferenceCandle = Omit<Candle, 'symbol' | 'interval'>;

/** Un valor por vela; `null` mientras faltan velas para calcularlo. */
export type Line = (number | null)[];

export type TaLibFile =
  'adx' | 'bbands' | 'ema' | 'macd' | 'minus_di' | 'plus_di' | 'rsi' | 'sma' | 'sqzmom';

export type TaLibReference = {
  candles: ReferenceCandle[];
  /** Una columna de resultados, como `outReal`. */
  output: (column: string) => Line;
};

export function readTaLib(file: TaLibFile): TaLibReference {
  const url = new URL(`./fixtures/ta-lib-0.8.4/${file}.csv`, import.meta.url);
  const [header = '', ...lines] = readFileSync(url, 'utf8')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'));
  const columns = header.split(',');
  const rows = lines.map((line) => line.split(','));
  const cell = (row: string[], column: string): string => {
    const text = row[columns.indexOf(column)];
    if (text === undefined) throw new Error(`${file}.csv: falta la columna ${column}`);
    return text;
  };
  return {
    candles: rows.map((row) => ({
      openTime: Date.parse(cell(row, 'date')),
      open: Number(cell(row, 'open')),
      high: Number(cell(row, 'high')),
      low: Number(cell(row, 'low')),
      close: Number(cell(row, 'close')),
      volume: Number(cell(row, 'volume')),
    })),
    output: (column) =>
      rows.map((row) => {
        const text = cell(row, column);
        return text === '' ? null : Number(text);
      }),
  };
}
