import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '../../testing/fake-dom.js';
import { Tooltip, type TooltipSide } from './tooltip.js';

afterEach(() => vi.unstubAllGlobals());

type Options = { left?: number; top?: number; side?: TooltipSide };

/** Un botón de 32 px, con su esquina en `left` y `top`, en una pantalla de 1000 × 800. */
async function setup({ left = 100, top = 100, side }: Options = {}) {
  const page = await mount(
    <Tooltip text="Ajustes" side={side}>
      <button type="button" data-testid="settings" />
    </Tooltip>,
  );
  const button = page.byTestId('settings')!;
  const wrapper = button.parentNode!;
  let focusVisible = true;
  Object.assign(document, { documentElement: { clientWidth: 1000, clientHeight: 800 } });
  Object.assign(wrapper, { firstElementChild: button });
  Object.assign(button, {
    getBoundingClientRect: () => ({ left, top, right: left + 32, bottom: top + 32, height: 32 }),
    matches: () => focusVisible,
  });
  const send = (type: string, details: object = {}) => {
    const event = Object.defineProperty(new Event(type), 'target', { value: button });
    return act(async () => button.ownerDocument.root.dispatchEvent(Object.assign(event, details)));
  };
  return {
    text: page.text,
    place: () => wrapper.childNodes[1]?.style,
    hover: (pointerType = 'mouse') => send('pointerover', { pointerType }),
    leave: () => send('pointerout'),
    press: () => send('pointerdown'),
    focus: (visible: boolean) => {
      focusVisible = visible;
      return send('focusin');
    },
    unfocus: () => send('focusout'),
    key: (key: string) =>
      act(async () => document.dispatchEvent(Object.assign(new Event('keydown'), { key }))),
    moveTo: async (next: number) => {
      top = next;
      await act(async () => document.dispatchEvent(new Event('scroll')));
    },
  };
}

describe('Tooltip', () => {
  it('sale al pasar el cursor, y se va al salir, al pulsar o con Esc', async () => {
    const tooltip = await setup();
    expect(tooltip.text()).toBe('');
    for (const close of [tooltip.leave, tooltip.press, () => tooltip.key('Escape')]) {
      await tooltip.hover();
      expect(tooltip.text()).toBe('Ajustes');
      await tooltip.key('a');
      expect(tooltip.text()).toBe('Ajustes');
      await close();
      expect(tooltip.text()).toBe('');
    }
  });

  it('con el dedo no sale: taparía lo que se acaba de tocar', async () => {
    const tooltip = await setup();
    await tooltip.hover('touch');
    await tooltip.focus(false);
    expect(tooltip.text()).toBe('');
  });

  it('sale al llegar con el teclado y se va al seguir', async () => {
    const tooltip = await setup();
    await tooltip.focus(true);
    expect(tooltip.text()).toBe('Ajustes');
    await tooltip.unfocus();
    expect(tooltip.text()).toBe('');
  });

  it.each<[string, Options, object]>([
    ['debajo', {}, { left: '100px', top: '132px' }],
    ['encima, si abajo no cabe', { top: 760 }, { left: '100px', bottom: '40px' }],
    ['hacia la izquierda, a la derecha de la pantalla', { left: 960 }, { right: '8px' }],
    ['al lado derecho', { side: 'right' }, { left: '132px', top: '116px', translate: '0 -50%' }],
    ['al lado izquierdo', { left: 960, side: 'left' }, { right: '40px', top: '116px' }],
  ])('va %s', async (_where, options, place) => {
    const tooltip = await setup(options);
    await tooltip.hover();
    expect(tooltip.place()).toMatchObject(place);
  });

  it('sigue a su botón si la página se desplaza', async () => {
    const tooltip = await setup({ top: 300 });
    await tooltip.focus(true);
    await tooltip.moveTo(200);
    expect(tooltip.place()).toMatchObject({ top: '232px' });
  });
});
