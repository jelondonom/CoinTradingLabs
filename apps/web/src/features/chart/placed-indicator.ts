import { t } from '../../i18n/index.js';
import { INDICATORS, type IndicatorId } from '../../lib/indicators/catalog.js';
import { PRICE_PANE, type ChartIndicator, type SoloPane } from '../../stores/chart-store.js';

/** Un indicador con su lugar en la gráfica. */
export type PlacedIndicator = ChartIndicator &
  Readonly<{
    /** `<id>-<n>`: `n` cuenta los del mismo tipo, desde 1. Sale en los `data-testid`. */
    key: string;
    /** 0 es sobre el precio. Desde 1, su propio panel. */
    pane: number;
  }>;

/** Le da a cada indicador su número y su panel. Sin `withPanes`, solo los que van sobre el precio. */
export function placeIndicators(
  indicators: readonly ChartIndicator[],
  withPanes: boolean,
): PlacedIndicator[] {
  const counts = new Map<IndicatorId, number>();
  const placed: PlacedIndicator[] = [];
  let panes = 0;
  for (const indicator of indicators) {
    const { id } = indicator;
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    const ownPane = INDICATORS[id].place === 'pane';
    if (ownPane && !withPanes) continue;
    if (ownPane) panes += 1;
    placed.push({ ...indicator, key: `${id}-${count}`, pane: ownPane ? panes : 0 });
  }
  return placed;
}

/** El número del panel ampliado, o `null` si se ven todos. En celular no hay más que el del precio. */
export function findSoloPane(
  indicators: readonly PlacedIndicator[],
  soloPane: SoloPane | null,
): number | null {
  if (soloPane === PRICE_PANE) return 0;
  return indicators.find(({ color, pane }) => pane > 0 && color === soloPane)?.pane ?? null;
}

/** Sus números, en el orden en que los declara el indicador. */
export function paramValues({ id, params }: ChartIndicator): number[] {
  return Object.keys(INDICATORS[id].params).map((name) => params[name]!);
}

/** Un número de un indicador, con coma: `1,5`. */
export const formatParam = (value: number) => String(value).replace('.', ',');

/** Nombre con sus números: `EMA 20`, `Squeeze 20 2 1,5`. */
export function indicatorName(indicator: ChartIndicator): string {
  const numbers = paramValues(indicator).map(formatParam);
  return [t(`indicators.name.${indicator.id}`), ...numbers].join(' ');
}
