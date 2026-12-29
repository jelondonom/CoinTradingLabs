const LOCALE = 'es-CO';
const decimalFormatters = new Map<number, Intl.NumberFormat>();

function decimalFormatter(decimals: number): Intl.NumberFormat {
  let formatter = decimalFormatters.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: 'always',
    });
    decimalFormatters.set(decimals, formatter);
  }
  return formatter;
}

/** Precio con los decimales del instrumento. Sin dato devuelve una raya. */
export function formatPrice(value: number | undefined, decimals: number): string {
  return value === undefined ? '—' : decimalFormatter(decimals).format(value);
}

/** Moneda de la plataforma (`currency: 'USD'` en el contrato). */
export const CURRENCY = 'USD';

/** Espacio que no se parte: la moneda nunca queda sola en otra línea. */
const NO_BREAK_SPACE = ' ';

/**
 * Monto en dólares, siempre con la moneda escrita: `100.000,00 USD`. En Colombia "$" se lee como
 * pesos, así que nunca se usa solo. Es la única función que convierte números en dinero: saldo,
 * ticket, posiciones y errores salen de aquí.
 */
export function formatMoney(value: number, decimals: 0 | 2 = 2): string {
  const digits = decimalFormatter(decimals).format(Math.abs(value));
  // El signo sale del valor ya redondeado: −0,004 se muestra como 0,00, no como −0,00.
  const sign = value < 0 && /[1-9]/.test(digits) ? '−' : '';
  return `${sign}${digits}${NO_BREAK_SPACE}${CURRENCY}`;
}

/**
 * Un monto grande y aproximado, en millones: `14.210 M USD`. Por debajo de 10 millones lleva un decimal, y
 * por debajo de 1 va completo.
 */
export function formatMillions(value: number): string {
  if (value < 1_000_000) return formatMoney(value, 0);
  const millions = value / 1_000_000;
  const digits = decimalFormatter(millions < 10 ? 1 : 0).format(millions);
  return `${digits}${NO_BREAK_SPACE}M${NO_BREAK_SPACE}${CURRENCY}`;
}

/** Resultado con flecha y signo, nunca solo color: `▲ +12,50 USD`, `▼ −8,20 USD`. En cero, gris. */
export function formatPnl(value: number): { text: string; arrow: string; tone: string } {
  const text = formatMoney(value);
  if (text.startsWith('−')) return { text, arrow: '▼', tone: 'text-down' };
  if (/[1-9]/.test(text)) return { text: `+${text}`, arrow: '▲', tone: 'text-up' };
  return { text, arrow: '', tone: 'text-muted' };
}

/** Variación en %, con signo y dos decimales: `+1,27 %`, `−0,59 %`. */
export function formatPercent(value: number): string {
  const digits = decimalFormatter(2).format(Math.abs(value));
  const sign = /[1-9]/.test(digits) ? (value < 0 ? '−' : '+') : '';
  return `${sign}${digits}${NO_BREAK_SPACE}%`;
}

/** El mismo resultado en una sola cadena: `▲ +12,50 USD`. */
export function formatPnlText(value: number): string {
  const { text, arrow } = formatPnl(value);
  return arrow ? `${arrow} ${text}` : text;
}

/**
 * Cambio de un precio en %, con flecha y signo, nunca solo color: `▲ +0,85 %`, `▼ −1,18 %`. Sin cambio,
 * `0,00 %` en gris y sin flecha. Sin dato, una raya.
 */
export function formatChange(value: number | undefined): {
  text: string;
  arrow: string;
  tone: string;
} {
  const text = value === undefined ? '—' : formatPercent(value);
  if (text.startsWith('−')) return { text, arrow: '▼', tone: 'text-down' };
  if (text.startsWith('+')) return { text, arrow: '▲', tone: 'text-up' };
  return { text, arrow: '', tone: 'text-muted' };
}

export function formatQuantity(value: number, decimals: number): string {
  return decimalFormatter(decimals).format(value);
}

const timeFormatter = new Intl.DateTimeFormat(LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const dayFormatter = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });

/**
 * Hora de una orden o una posición, en la hora local del navegador: `14:31` si es de hoy y
 * `12 dic. 14:31` si es de otro día.
 */
export function formatTime(ms: number, now: number = Date.now()): string {
  const date = new Date(ms);
  const time = timeFormatter.format(date);
  return date.toDateString() === new Date(now).toDateString()
    ? time
    : `${dayFormatter.format(date)}${NO_BREAK_SPACE}${time}`;
}
