import type { LeaderboardRow } from '@coin/shared';
import { formatQuantity } from '../../lib/format.js';

export type ReturnDecimals = 2 | 4;

/** Espacio que no se parte: el signo de porcentaje nunca queda solo en otra línea. */
const NO_BREAK_SPACE = '\u00a0';

/**
 * El retorno en unidades enteras del último decimal mostrado, truncado hacia abajo (hacia −∞), como
 * D-25: nunca se redondea. El servidor lo manda con 4 decimales exactos, así que se pasa primero a
 * diezmilésimas enteras y se trunca sin errores de coma flotante (1,13 no se vuelve 1,12).
 */
export function truncatedReturn(returnPct: number, decimals: ReturnDecimals): number {
  const tenThousandths = Math.round(returnPct * 10_000);
  return decimals === 4 ? tenThousandths : Math.floor(tenThousandths / 100);
}

/**
 * Retorno con flecha y signo, nunca solo color: `▲` y `+4,82 %`, `▼` y `−0,83 %`, o `0,00 %` sin
 * flecha. La flecha va aparte para marcarla `aria-hidden`: el signo ya lo dice.
 */
export function formatReturn(
  returnPct: number,
  decimals: ReturnDecimals = 2,
): { arrow: string; value: string; tone: string } {
  const units = truncatedReturn(returnPct, decimals);
  const digits = formatQuantity(Math.abs(units) / (decimals === 4 ? 10_000 : 100), decimals);
  const value = `${digits}${NO_BREAK_SPACE}%`;
  if (units > 0) return { arrow: '▲', value: `+${value}`, tone: 'text-up' };
  if (units < 0) return { arrow: '▼', value: `−${value}`, tone: 'text-down' };
  return { arrow: '', value, tone: 'text-muted' };
}

/**
 * Decimales de cada fila, en el orden del servidor: 2 por defecto, y 4 en las filas que coinciden a
 * 2 decimales con una vecina, para que se entienda por qué una va antes que otra (Gerente,
 * 2026-12-13).
 */
export function returnDecimals(
  rows: readonly Pick<LeaderboardRow, 'returnPct'>[],
): ReturnDecimals[] {
  const shown = rows.map((row) => truncatedReturn(row.returnPct, 2));
  return shown.map((value, index) =>
    shown[index - 1] === value || shown[index + 1] === value ? 4 : 2,
  );
}

/** "Tu puesto" usa los mismos decimales que su fila del top; fuera del top, 2. */
export function meDecimals(
  rows: readonly Pick<LeaderboardRow, 'rank'>[],
  decimals: readonly ReturnDecimals[],
  meRank: number,
): ReturnDecimals {
  const index = rows.findIndex((row) => row.rank === meRank);
  return index === -1 ? 2 : (decimals[index] ?? 2);
}
