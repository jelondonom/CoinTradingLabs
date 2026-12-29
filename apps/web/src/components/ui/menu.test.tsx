import { act, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_QUERY } from '../../lib/use-media-query.js';
import { mountWithDialogs } from './fake-dialog.js';
import { Menu, MenuOption } from './menu.js';

afterEach(() => vi.unstubAllGlobals());

type Options = { left?: number; top?: number; media?: string[] };

/**
 * Un menú con buscador y dos opciones, la segunda apagada. Su botón mide 100 × 30, con la esquina en
 * `left` y `top`, en una pantalla de 1000 × 800.
 */
async function setup({ left = 100, top = 100, media }: Options = {}) {
  const onChoose = vi.fn();
  function Screen({ open }: { open: boolean }) {
    const button = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button type="button" ref={button} data-testid="opener" />
        {open && (
          <Menu
            label="Indicadores"
            data-testid="menu"
            anchor={button}
            search={<input data-testid="search" />}
            onClose={vi.fn()}
          >
            <MenuOption data-testid="sma" aria-pressed onClick={onChoose}>
              SMA
            </MenuOption>
            <MenuOption data-testid="rsi" disabled detail="Máximo 3" onClick={onChoose}>
              RSI
            </MenuOption>
          </Menu>
        )}
      </>
    );
  }
  const page = await mountWithDialogs(<Screen open={false} />, media);
  Object.assign(document, { documentElement: { clientWidth: 1000, clientHeight: 800 } });
  Object.assign(page.byTestId('opener')!, {
    getBoundingClientRect: () => ({ left, top, right: left + 100, bottom: top + 30 }),
  });
  await page.render(<Screen open />);
  return {
    ...page,
    onChoose,
    sma: page.byTestId('sma')!,
    rsi: page.byTestId('rsi')!,
    place: () => page.byTestId('menu')!.style,
    /** Pulsa una tecla donde está el foco. Devuelve si el menú se la deja al navegador. */
    key: (key: string) => page.send('keydown', page.byTestId(page.focusedTestId()!)!, { key }),
    moveTo: async (next: number) => {
      top = next;
      await act(async () => document.dispatchEvent(new Event('scroll')));
    },
  };
}

describe('Menu', () => {
  it('↓ y ↑ pasan por el buscador y las opciones, también las apagadas, y dan la vuelta', async () => {
    const page = await setup();
    expect(page.focusedTestId()).toBe('search');
    for (const [key, testId] of [
      ['ArrowDown', 'sma'],
      ['ArrowDown', 'rsi'],
      ['ArrowDown', 'search'],
      ['ArrowUp', 'rsi'],
    ] as const) {
      expect(await page.key(key)).toBe(false);
      expect(page.focusedTestId()).toBe(testId);
    }
    // Las demás son del buscador.
    for (const key of ['ArrowLeft', 'Home', 'a']) {
      expect(await page.key(key)).toBe(true);
      expect(page.focusedTestId()).toBe('rsi');
    }
  });

  it.each<[string, Options, object]>([
    ['debajo de su botón', {}, { left: '100px', top: '136px', maxHeight: '658px' }],
    ['encima, si ahí cabe más', { top: 700 }, { bottom: '106px', maxHeight: '688px' }],
    ['hacia la izquierda, a la derecha de la pantalla', { left: 880 }, { right: '20px' }],
  ])('en escritorio sale %s', async (_where, options, place) => {
    const page = await setup({ ...options, media: [DESKTOP_QUERY] });
    expect(page.place()).toMatchObject(place);
  });

  it('sigue a su botón si la página se desplaza', async () => {
    const page = await setup({ media: [DESKTOP_QUERY] });
    await page.moveTo(50);
    expect(page.place()).toMatchObject({ top: '86px' });
  });

  it('en celular no se pega al botón: es una hoja', async () => {
    const page = await setup();
    expect(page.place()).toEqual({});
  });
});

describe('MenuOption', () => {
  it('dice si está elegida', async () => {
    const { sma, rsi } = await setup();
    expect(sma.attributes.get('aria-pressed')).toBe('true');
    expect(rsi.attributes.has('aria-pressed')).toBe(false);
  });

  it('apagada no hace nada, pero conserva el foco para que se lea por qué', async () => {
    const { sma, rsi, onChoose, send } = await setup();
    await send('click', rsi);
    expect(onChoose).not.toHaveBeenCalled();
    expect(rsi.textContent).toContain('Máximo 3');
    expect(rsi.attributes.get('aria-disabled')).toBe('true');
    expect(rsi.attributes.has('disabled')).toBe(false);
    await send('click', sma);
    expect(onChoose).toHaveBeenCalledTimes(1);
  });
});
