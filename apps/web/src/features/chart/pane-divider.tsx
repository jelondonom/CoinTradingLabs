import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { t } from '../../i18n/index.js';

/** Lo que se mueve con cada flecha, en píxeles. */
const STEP = 8;

/**
 * Hacia dónde va el divisor con cada tecla, en píxeles. Inicio deja el panel en su mínimo, y Fin, en
 * su máximo.
 */
const KEYS: Readonly<Record<string, number>> = {
  ArrowUp: -STEP,
  ArrowDown: STEP,
  Home: Infinity,
  End: -Infinity,
};

/**
 * Dice que el gesto es del divisor. Con `touch-none` no basta: si el dedo se levanta con impulso, Chrome
 * se queda con el toque siguiente, para frenar un desplazamiento que no existe.
 */
const claimGesture = (divider: HTMLElement | null) => {
  divider?.addEventListener('touchmove', (event) => event.preventDefault(), { passive: false });
};

type PaneDividerProps = {
  /** El panel de abajo, que es el que cambia de alto. */
  pane: number;
  name: string;
  /** Su alto, en % de los paneles. */
  share: number;
  /** Los píxeles que deja libres a la izquierda, si ahí está el logo de TradingView. */
  left?: number;
  /** `delta` son los píxeles que lleva hacia abajo. `done`, que ya se soltó. */
  onMove: (delta: number, done: boolean) => void;
};

/**
 * El divisor de arriba de un panel: se arrastra con el ratón o con el dedo, y con el teclado se mueve
 * con las flechas. Se ve de 9 px; con el dedo, la zona que lo agarra mide 44.
 */
export function PaneDivider({ pane, name, share, left, onMove }: PaneDividerProps) {
  const drag = useRef<{ from: number; delta: number }>(null);

  const start = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { from: event.clientY, delta: 0 };
  };
  const move = (event: PointerEvent) => {
    if (!drag.current) return;
    drag.current.delta = event.clientY - drag.current.from;
    onMove(drag.current.delta, false);
  };
  const end = () => {
    if (!drag.current) return;
    onMove(drag.current.delta, true);
    drag.current = null;
  };
  const press = (event: KeyboardEvent) => {
    const delta = KEYS[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    onMove(delta, true);
  };

  return (
    // Ocupa el píxel que la librería deja entre dos paneles; lo demás va por encima.
    <div className="relative z-10 h-px flex-none">
      <div
        ref={claimGesture}
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={t('chart.divider', { name })}
        aria-valuenow={Math.round(share)}
        title={t('chart.dividerHint')}
        data-testid={`pane-divider-${pane}`}
        onPointerDown={start}
        onPointerMove={move}
        onLostPointerCapture={end}
        onKeyDown={press}
        style={{ left }}
        className="group pointer-events-auto absolute inset-x-0 top-1/2 flex h-[0.5625rem] -translate-y-1/2 cursor-row-resize touch-none items-center focus-visible:-outline-offset-2! pointer-coarse:h-11"
      >
        <span className="flex h-[0.5625rem] flex-1 items-center justify-center border-y border-line bg-bg group-hover:bg-raised">
          <span className="h-0.5 w-8 bg-control" />
        </span>
      </div>
    </div>
  );
}
