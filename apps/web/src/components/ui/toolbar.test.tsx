import { act, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '../../testing/fake-dom.js';
import { Toolbar } from './toolbar.js';

afterEach(() => vi.unstubAllGlobals());

type Groups = ComponentProps<typeof Toolbar>['groups'];

const TOOLS: Groups = [
  [
    { id: 'cursor', icon: 'cursor', label: 'Cursor' },
    { id: 'trend', icon: 'trend', label: 'Línea de tendencia', 'aria-pressed': true },
  ],
  [{ id: 'trash', icon: 'trash', label: 'Borrar los dibujos' }],
];

async function setup(groups: Groups, variant: 'rail' | 'vertical' | 'horizontal' = 'vertical') {
  const bar = (next: Groups) => (
    <Toolbar variant={variant} label="Dibujo" data-testid="bar" groups={next} />
  );
  const page = await mount(bar(groups));
  const root = page.byTestId('bar')!;
  const browser = root.ownerDocument;
  const button = (id: string) => root.all().find((node) => node.attributes.get('id') === id)!;

  const send = async (type: string, target: typeof root, details: object = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), details);
    Object.defineProperty(event, 'target', { value: target });
    await act(async () => browser.root.dispatchEvent(event));
    return event;
  };
  /** Da el foco como el navegador: primero cambia y después avisa. */
  const focus = (target: typeof root) => {
    target.focus();
    return send('focusin', Object.assign(target, { matches: () => false }));
  };

  return {
    root,
    button,
    render: (next: Groups) => page.render(bar(next)),
    focusedId: page.focusedId,
    focus: (id: string) => focus(button(id)),
    click: (id: string) => send('click', button(id)),
    /** Los botones a los que se llega con Tab. */
    stops: () =>
      root
        .all()
        .filter((node) => node.attributes.get('tabindex') === '0')
        .map((node) => node.attributes.get('id')),
    /** Pulsa una tecla en el botón con el foco. Devuelve si la barra la usó. */
    async key(key: string, modifiers: object = {}) {
      const before = browser.activeElement!;
      const event = await send('keydown', before, { key, ...modifiers });
      if (browser.activeElement !== before) await focus(browser.activeElement!);
      return event.defaultPrevented;
    },
  };
}

describe('Toolbar', () => {
  it.each([
    ['rail', 'vertical'],
    ['vertical', 'vertical'],
    ['horizontal', 'horizontal'],
  ] as const)('%s dice su nombre y su orientación', async (variant, orientation) => {
    const { root } = await setup(TOOLS, variant);
    expect(root.attributes.get('role')).toBe('toolbar');
    expect(root.attributes.get('aria-label')).toBe('Dibujo');
    expect(root.attributes.get('aria-orientation')).toBe(orientation);
  });

  it('Tab entra una sola vez: al elegido o, si no hay, al primero', async () => {
    expect((await setup(TOOLS)).stops()).toEqual(['trend']);
    vi.unstubAllGlobals();
    const none = TOOLS.map((group) => group.map((item) => ({ ...item, 'aria-pressed': false })));
    expect((await setup(none)).stops()).toEqual(['cursor']);
  });

  it('con las flechas, Inicio y Fin se llega a todos, y Tab vuelve al último', async () => {
    const bar = await setup(TOOLS);
    await bar.focus('trend');
    for (const [key, id] of [
      ['ArrowDown', 'trash'],
      ['ArrowDown', 'cursor'],
      ['ArrowUp', 'trash'],
      ['ArrowLeft', 'trend'],
      ['ArrowRight', 'trash'],
      ['Home', 'cursor'],
      ['End', 'trash'],
    ] as const) {
      expect(await bar.key(key), key).toBe(true);
      expect(bar.focusedId(), key).toBe(id);
      expect(bar.stops(), key).toEqual([id]);
    }
  });

  it('deja pasar las demás teclas y los atajos del navegador', async () => {
    const bar = await setup(TOOLS);
    await bar.focus('trend');
    expect(await bar.key('Tab')).toBe(false);
    expect(await bar.key('Enter')).toBe(false);
    expect(await bar.key('ArrowLeft', { altKey: true })).toBe(false);
    expect(await bar.key('End', { ctrlKey: true })).toBe(false);
    expect(await bar.key('ArrowUp', { metaKey: true })).toBe(false);
    expect(bar.focusedId()).toBe('trend');
  });

  it('el que se apaga al usarlo conserva el foco, y no se pierde ninguna flecha', async () => {
    const onClick = vi.fn();
    const withTrash = (disabled: boolean): Groups => [
      TOOLS[0]!,
      [{ id: 'trash', icon: 'trash', label: 'Borrar los dibujos', disabled, onClick }],
    ];
    const bar = await setup(withTrash(false));
    await bar.focus('trash');
    await bar.click('trash');
    await bar.render(withTrash(true));
    await bar.click('trash');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(bar.button('trash').attributes.has('disabled')).toBe(false);
    await bar.key('ArrowUp');
    await bar.key('ArrowDown');
    expect(bar.focusedId()).toBe('trash');
  });

  it('un botón que cambia de nombre sigue siendo el mismo', async () => {
    const withToggle = (label: string): Groups => [[{ id: 'toggle', icon: 'panel-hide', label }]];
    const bar = await setup(withToggle('Ocultar el panel'));
    const before = bar.button('toggle');
    await bar.render(withToggle('Mostrar el panel'));
    expect(bar.button('toggle')).toBe(before);
    expect(before.attributes.get('aria-label')).toBe('Mostrar el panel');
  });

  it('si se quitan botones, Tab todavía entra', async () => {
    const bar = await setup(TOOLS);
    await bar.focus('trash');
    await bar.render([TOOLS[0]!]);
    expect(bar.stops()).toEqual(['trend']);
  });
});
