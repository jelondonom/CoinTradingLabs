import { useRef, useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Field } from '../../components/ui/field.js';
import { Icon } from '../../components/ui/icon.js';
import { Menu, MenuOption } from '../../components/ui/menu.js';
import { Notice } from '../../components/ui/notice.js';
import { t } from '../../i18n/index.js';
import { INDICATORS, type IndicatorId } from '../../lib/indicators/catalog.js';
import { DESKTOP_QUERY, useMediaQuery } from '../../lib/use-media-query.js';
import { MAX_INDICATORS, useChartStore } from '../../stores/chart-store.js';

/** `id` del botón que abre el menú: recibe el foco cuando se quita un indicador. */
export const INDICATORS_BUTTON_ID = 'indicators-button';

const IDS = Object.keys(INDICATORS) as IndicatorId[];

/** Sin tildes ni mayúsculas: "movil" encuentra "Media móvil". */
const simplify = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** El botón "Indicadores" y su menú, que agrega uno a la gráfica. */
export function IndicatorsMenu() {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const indicators = useChartStore((state) => state.indicators);
  const addIndicator = useChartStore((state) => state.addIndicator);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const button = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const found = IDS.filter((id) =>
    simplify(`${t(`indicators.name.${id}`)} ${t(`indicators.about.${id}`)}`).includes(
      simplify(query),
    ),
  );
  /** Por qué no se puede agregar. */
  const obstacle = (id: IndicatorId) => {
    if (indicators.length >= MAX_INDICATORS) return t('indicators.full', { max: MAX_INDICATORS });
    // En celular no hay paneles: quedaría puesto sin verse.
    return isDesktop || INDICATORS[id].place === 'price' ? undefined : t('indicators.wideOnly');
  };

  return (
    <>
      <Button
        ref={button}
        id={INDICATORS_BUTTON_ID}
        variant="plain"
        aria-label={t('indicators.title')}
        aria-expanded={open}
        data-testid="indicators-open"
        onClick={() => setOpen(true)}
      >
        <Icon name="indicators" />
        <span className="max-lg:hidden">{t('indicators.title')}</span>
      </Button>
      {open && (
        <Menu
          label={t('indicators.title')}
          anchor={button}
          data-testid="indicators-menu"
          onClose={close}
          search={
            <Field
              label={t('indicators.search')}
              hideLabel
              type="search"
              icon="search"
              placeholder={t('indicators.search')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          }
        >
          {found.map((id) => {
            const isPlaced = indicators.some((indicator) => indicator.id === id);
            const reason = obstacle(id);
            return (
              <MenuOption
                key={id}
                data-testid={`indicators-option-${id}`}
                description={t(`indicators.about.${id}`)}
                detail={reason ?? (isPlaced ? t('indicators.placed') : undefined)}
                aria-pressed={isPlaced}
                disabled={reason !== undefined}
                onClick={() => {
                  addIndicator(id);
                  close();
                }}
              >
                {t(`indicators.name.${id}`)}
              </MenuOption>
            );
          })}
          {found.length === 0 && (
            <Notice variant="empty">{t('indicators.notFound', { query: query.trim() })}</Notice>
          )}
        </Menu>
      )}
    </>
  );
}
