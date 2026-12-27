import type { IndicatorId } from '../../lib/indicators/catalog.js';
import { formatPrice } from '../../lib/format.js';
import type { ChartIndicator } from '../../stores/chart-store.js';
import { cachedFormat } from './cached-format.js';
import type { ChartToken } from './chart-colors.js';

/** Las líneas que no llevan el color de su indicador. */
const LINE_COLORS: Readonly<Record<string, ChartToken>> = {
  'macd-signal': 'chart-6',
  'adx-plusDi': 'up',
  'adx-minusDi': 'down',
};

/** Las que se dibujan con barras verdes o rojas, y su transparencia: `bf` es 75 % y `80`, 50 %. */
const BARS: Readonly<Record<string, string>> = {
  'macd-histogram': 'bf',
  'squeeze-momentum': 'bf',
  'volume-value': '80',
};

/** Transparencia de las barras de `line`, o nada si es una línea. */
export function barOpacity(id: IndicatorId, line: string): string | undefined {
  return BARS[`${id}-${line}`];
}

/** Variable con el color de `line`. En las barras, el del indicador: ellas van en verde o rojo. */
export function lineToken({ id, color }: ChartIndicator, line: string): ChartToken {
  return LINE_COLORS[`${id}-${line}`] ?? `chart-${color}`;
}

/** Con menos de cero, el signo es `−`, como en el resto de la interfaz. */
function formatDecimal(value: number, decimals: number): string {
  const digits = formatPrice(Math.abs(value), decimals);
  // El signo sale del valor ya redondeado: −0,004 se escribe 0,00.
  return value < 0 && /[1-9]/.test(digits) ? `−${digits}` : digits;
}

const volumeFormatter = new Intl.NumberFormat('es-CO', { maximumSignificantDigits: 3 });
const VOLUME_UNITS = [
  [1e9, ' mil M'],
  [1e6, ' M'],
  [1e3, ' mil'],
  [0, ''],
] as const;

/** Volumen en tres cifras: `0,00123`, `12,3`, `1,23 mil`, `45,6 M`. */
function formatVolume(value: number): string {
  // Se redondea antes de elegir la unidad: 999.999 es 1 M, no 1.000 mil.
  const rounded = Number(value.toPrecision(3));
  const [size, unit] = VOLUME_UNITS.find(([from]) => Math.abs(rounded) >= from)!;
  return volumeFormatter.format(rounded / (size || 1)).replace('-', '−') + unit;
}

/** Cómo se escriben los valores de un indicador, y el cambio más pequeño que se nota. */
export function valueFormat(
  id: IndicatorId,
  pricePrecision: number,
): { minMove: number; formatter: (value: number) => string } {
  if (id === 'volume') return { minMove: 1e-5, formatter: cachedFormat(formatVolume) };
  // RSI y ADX van de 0 a 100. Los demás se miden en la misma unidad que el precio.
  const decimals = id === 'rsi' || id === 'adx' ? 2 : pricePrecision;
  const formatter = cachedFormat((value) => formatDecimal(value, decimals));
  return { minMove: 1 / 10 ** decimals, formatter };
}
