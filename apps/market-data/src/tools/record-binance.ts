/**
 * Graba mensajes `bookTicker` reales de Binance para el feed de repetición (paso 5).
 *
 *   pnpm --filter @coin/market-data record:binance -- --minutes 10 --out recordings/x.jsonl.gz
 *
 * Una línea por mensaje: `{"t": ms desde el inicio, "m": "spot" | "futures", "d": mensaje crudo}`.
 * Guarda como mucho `--per-second` mensajes por símbolo y segundo (4 por defecto, lo mismo que
 * reciben los clientes), solo los que pasan el normalizador. Sin llave de API. Falla si algún
 * símbolo queda sin mensajes. No se compila para producción (`tsconfig.build.json`).
 */
import { createWriteStream } from 'node:fs';
import { parseArgs } from 'node:util';
import { createGzip } from 'node:zlib';
import { SYMBOLS, type InstrumentSymbol } from '@coin/shared';
import { normalizeBookTicker } from '../normalizer/binance.js';
import {
  BINANCE_MARKETS,
  PRICE_STREAM_PATH,
  bookTickerStream,
  symbolsOf,
} from '../normalizer/symbol-map.js';

const { values } = parseArgs({
  options: {
    minutes: { type: 'string', default: '10' },
    out: { type: 'string' },
    'per-second': { type: 'string', default: '4' },
    'spot-url': { type: 'string', default: 'wss://stream.binance.com:9443' },
    'futures-url': { type: 'string', default: 'wss://fstream.binance.com' },
  },
});
const minutes = Number(values.minutes);
const perSecond = Number(values['per-second']);
if (!values.out || !(minutes > 0) || !(perSecond > 0)) {
  console.error('Uso: record-binance --minutes 10 --out recordings/archivo.jsonl.gz');
  process.exit(2);
}
const minGapMs = 1000 / perSecond;
const baseUrls = { spot: values['spot-url'], futures: values['futures-url'] };

const gzip = createGzip();
const finished = new Promise<void>((resolve, reject) => {
  const file = createWriteStream(values.out as string);
  file.on('finish', resolve);
  file.on('error', reject);
  gzip.pipe(file);
});

const start = Date.now();
let ending = false;
const lastKept = new Map<InstrumentSymbol, number>();
const counts = new Map<InstrumentSymbol, number>(SYMBOLS.map((symbol) => [symbol, 0]));
let rejected = 0;

const sockets = BINANCE_MARKETS.map((market) => {
  const streams = symbolsOf(market, SYMBOLS).map(bookTickerStream).join('/');
  const base = baseUrls[market].replace(/\/+$/, '');
  const socket = new WebSocket(`${base}${PRICE_STREAM_PATH[market]}?streams=${streams}`);
  socket.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return;
    const now = Date.now();
    const result = normalizeBookTicker(market, data, now);
    if (!result.ok) {
      rejected += 1;
      return;
    }
    const { symbol } = result.tick;
    if (now - (lastKept.get(symbol) ?? -Infinity) < minGapMs) return;
    lastKept.set(symbol, now);
    counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
    gzip.write(`${JSON.stringify({ t: now - start, m: market, d: data })}\n`);
  });
  socket.addEventListener('error', () => console.error(`error en el WebSocket de ${market}`));
  // Una conexión caída deja un hueco en la grabación: no se entrega como si estuviera completa.
  socket.addEventListener('close', () => {
    if (ending) return;
    console.error(`se cerró el WebSocket de ${market} antes de tiempo: grabación descartada`);
    process.exit(1);
  });
  return socket;
});

await new Promise((resolve) => setTimeout(resolve, minutes * 60_000));
ending = true;
for (const socket of sockets) socket.close();
gzip.end();
await finished;

const missing = [...counts].filter(([, count]) => count === 0).map(([symbol]) => symbol);
const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
console.log(
  JSON.stringify({ out: values.out, minutes, total, rejected, counts: Object.fromEntries(counts) }),
);
if (missing.length > 0) {
  console.error(`Símbolos sin mensajes: ${missing.join(', ')}`);
  process.exit(1);
}
