import { getInstrument, type InstrumentSymbol } from '@coin/shared';
import { t } from '../../i18n/index.js';

/**
 * De dónde sale el precio del símbolo (D-33), al final de la terminal: cripto y EURUSD salen del mercado spot de Binance;
 * acciones, ETF y materias primas, de contratos perpetuos que siguen al activo real. Siempre empieza
 * con "Dinero ficticio de práctica." (Gerente, 2026-12-10).
 */
export function priceSourceNote(symbol: InstrumentSymbol): string {
  const { assetClass } = getInstrument(symbol);
  const source =
    assetClass === 'crypto' || assetClass === 'forex'
      ? t('ticket.sourceSpot')
      : t(assetClass === 'stock' ? 'ticket.sourcePerpStock' : 'ticket.sourcePerpCommodity', {
          symbol,
        });
  return `${t('ticket.practice')} ${source}`;
}
