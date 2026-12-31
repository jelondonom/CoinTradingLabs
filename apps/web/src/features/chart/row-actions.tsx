import { useState, type ReactNode } from 'react';
import { IconButton } from '../../components/ui/button.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { focusById } from '../../lib/focus.js';
import { ignoreSecondClick } from '../../lib/second-click.js';

type RowActionsProps = {
  /** De qué son: "EMA 20", "Soporte". */
  name: string;
  hidden: boolean;
  /** Con qué empiezan sus `data-testid`: la leyenda y el árbol de objetos no los pueden repetir. */
  prefix: 'indicator' | 'object';
  /** Con qué terminan: `ema-1`, `drawing-2`. */
  id: string;
  /** `id` de lo que recibe el foco al quitarlo, porque la X se va con él. */
  focusOnRemove: string;
  onToggle: () => void;
  onRemove: () => void;
  /** La ventana de sus ajustes. Sin ella no hay engranaje. */
  settings?: (close: () => void) => ReactNode;
  className?: string;
};

/** El ojo, el engranaje y la X de algo que está en la gráfica. */
export function RowActions({
  name,
  hidden,
  prefix,
  id,
  focusOnRemove,
  onToggle,
  onRemove,
  settings,
  className,
}: RowActionsProps) {
  const [adjusting, setAdjusting] = useState(false);

  return (
    <span className={cx('flex flex-none', className)}>
      <IconButton
        size="row"
        icon={hidden ? 'eye-off' : 'eye'}
        label={t('objects.show', { name })}
        aria-pressed={!hidden}
        data-testid={`${prefix}-toggle-${id}`}
        onClick={onToggle}
      />
      {settings && (
        <IconButton
          size="row"
          icon="settings"
          label={t('objects.settings', { name })}
          aria-expanded={adjusting}
          data-testid={`${prefix}-settings-${id}`}
          onClick={() => setAdjusting(true)}
        />
      )}
      <IconButton
        size="row"
        icon="close"
        label={t('objects.remove', { name })}
        data-testid={`${prefix}-remove-${id}`}
        onClick={() => {
          // La X del siguiente sube a este lugar: el segundo clic de un doble clic la tocaría.
          ignoreSecondClick();
          focusById(focusOnRemove);
          onRemove();
        }}
      />
      {adjusting && settings?.(() => setAdjusting(false))}
    </span>
  );
}
