import { useId, useRef, useState } from 'react';
import { Button } from '../../components/ui/button.js';
import { Dialog } from '../../components/ui/dialog.js';
import { Toolbar } from '../../components/ui/toolbar.js';
import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';
import { DRAWING_TOOLS, type DrawingTool } from '../../lib/drawings/drawing.js';
import { MAX_DRAWINGS } from '../../lib/drawings/saved-drawings.js';
import { DESKTOP_QUERY, useMediaQuery } from '../../lib/use-media-query.js';
import { useChartStore } from '../../stores/chart-store.js';
import { useDrawings } from './use-drawings.js';

const TOOLS = Object.keys(DRAWING_TOOLS) as DrawingTool[];

/** Pregunta antes de borrarlos todos: no se pueden recuperar (G13). */
function ClearDrawings({ onClose }: { onClose: () => void }) {
  const { symbol, drawings } = useDrawings();
  const clearDrawings = useChartStore((state) => state.clearDrawings);
  const confirm = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  const count = drawings.length;

  return (
    <Dialog
      title={t('drawings.clearTitle', { symbol })}
      aria-describedby={noteId}
      initialFocus={confirm}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t('objects.cancel')}</Button>
          <Button
            ref={confirm}
            variant="brand"
            data-testid="drawings-clear-confirm"
            onClick={() => {
              clearDrawings(symbol);
              onClose();
            }}
          >
            {t('drawings.confirm')}
          </Button>
        </>
      }
    >
      <p id={noteId}>{count === 1 ? t('drawings.clearOne') : t('drawings.clearMany', { count })}</p>
    </Dialog>
  );
}

type DrawingToolbarProps = {
  /** Pone un dibujo en el centro de la gráfica. Devuelve si pudo. */
  onInsert: (tool: DrawingTool) => boolean;
};

/**
 * La barra de dibujo: en escritorio, a la izquierda de la gráfica, y en celular, debajo. La papelera borra el
 * dibujo elegido, y la escoba, todos los del símbolo.
 */
export function DrawingToolbar({ onInsert }: DrawingToolbarProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const { symbol, drawings, selected } = useDrawings();
  const drawingTool = useChartStore((state) => state.drawingTool);
  const setDrawingTool = useChartStore((state) => state.setDrawingTool);
  const removeDrawing = useChartStore((state) => state.removeDrawing);
  const [clearing, setClearing] = useState(false);
  const isFull = drawings.length === MAX_DRAWINGS;

  return (
    <>
      <Toolbar
        variant={isDesktop ? 'vertical' : 'horizontal'}
        label={t('drawings.toolbar')}
        data-testid="drawings-toolbar"
        className={cx('border-line', isDesktop ? 'border-r' : 'border-t')}
        groups={[
          [
            {
              icon: 'cursor',
              label: t('drawings.cursor'),
              'aria-pressed': drawingTool === null,
              'data-testid': 'drawing-tool-cursor',
              onClick: () => setDrawingTool(null),
            },
            ...TOOLS.map((tool) => {
              const name = t(`drawings.tool.${tool}`);
              return {
                icon: tool,
                label: isFull ? t('drawings.full', { name, max: MAX_DRAWINGS }) : name,
                disabled: isFull,
                'aria-pressed': tool === drawingTool,
                'data-testid': `drawing-tool-${tool}`,
                onClick: ({ detail }: { detail: number }) => {
                  // Con el teclado no hay con qué marcar las puntas: sale en el centro, ya terminado.
                  if (detail === 0 && onInsert(tool)) return;
                  setDrawingTool(tool);
                },
              };
            }),
          ],
          [
            {
              icon: 'trash',
              label: t('drawings.delete'),
              disabled: !selected,
              'data-testid': 'drawing-delete',
              onClick: () => selected && removeDrawing(symbol, selected.id),
            },
            {
              icon: 'broom',
              label: t('drawings.clear'),
              disabled: drawings.length === 0,
              'data-testid': 'drawings-clear',
              onClick: () => setClearing(true),
            },
          ],
        ]}
      />
      {clearing && <ClearDrawings onClose={() => setClearing(false)} />}
    </>
  );
}
