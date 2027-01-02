import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountWithDialogs } from './fake-dialog.js';
import { Modal } from './modal.js';

afterEach(() => vi.unstubAllGlobals());

type Options = { withInitialFocus?: boolean; media?: string[] };

/** Una ventana recién abierta desde un botón, dentro de una fila que también escucha. */
async function setup({ withInitialFocus, media }: Options = {}) {
  const onClose = vi.fn();
  const onRow = vi.fn();
  function Row({ open }: { open: boolean }) {
    const apply = useRef<HTMLButtonElement>(null);
    return (
      <div onPointerDown={onRow} onClick={onRow} onKeyDown={onRow}>
        <button type="button" data-testid="opener" />
        {open && (
          <Modal
            variant="dialog"
            title="Ajustes"
            data-testid="modal"
            initialFocus={withInitialFocus ? apply : undefined}
            onClose={onClose}
          >
            <button type="button" ref={apply} data-testid="apply" />
          </Modal>
        )}
      </div>
    );
  }
  const page = await mountWithDialogs(<Row open={false} />, media);
  const opener = page.byTestId('opener')!;
  opener.focus();
  await page.render(<Row open />);
  return {
    ...page,
    onClose,
    onRow,
    opener,
    modal: page.byTestId('modal')!,
    apply: page.byTestId('apply')!,
    remove: () => page.render(<Row open={false} />),
  };
}

describe('Modal', () => {
  it('se llama como su título', async () => {
    const { modal } = await setup();
    const title = modal.all().find((node) => node.tagName === 'H2')!;
    expect(title.textContent).toBe('Ajustes');
    expect(modal.attributes.get('aria-labelledby')).toBe(title.attributes.get('id'));
  });

  it('el foco entra a donde se le pide o, si no, a la ventana, y al cerrar vuelve al botón', async () => {
    expect((await setup()).focusedTestId()).toBe('modal');
    vi.unstubAllGlobals();

    const page = await setup({ withInitialFocus: true });
    expect(page.focusedTestId()).toBe('apply');
    await page.remove();
    expect(page.focusedTestId()).toBe('opener');
  });

  it('con el dedo, el foco entra a la ventana: un campo sacaría el teclado', async () => {
    const page = await setup({ withInitialFocus: true, media: ['(pointer: coarse)'] });
    expect(page.focusedTestId()).toBe('modal');
  });

  it('Esc y la X avisan, y la quita quien la puso', async () => {
    const { modal, byLabel, onClose, send } = await setup();
    // Cancelado, el navegador no la cierra por su cuenta.
    expect(await send('cancel', modal)).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    await send('click', byLabel('Cerrar')!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('si el navegador la cierra por su cuenta, se vuelve a abrir hasta que la quiten', async () => {
    const { modal, focusedTestId, remove, send } = await setup();
    // Lo que hacen Chrome y Safari al segundo Esc seguido.
    (modal as unknown as HTMLDialogElement).close();
    expect(focusedTestId()).toBe('opener');
    await send('close', modal);
    expect(focusedTestId()).toBe('modal');

    await remove();
    await send('close', modal);
    expect(focusedTestId()).toBe('opener');
  });

  it('un toque afuera avisa, pero no si se seleccionaba un texto y se soltó afuera', async () => {
    const { modal, apply, onClose, send } = await setup();
    // Lo de afuera le llega a la ventana misma, no a algo de adentro.
    for (const [pressed, released, times] of [
      [apply, apply, 0],
      [apply, modal, 0],
      [modal, modal, 1],
      [modal, apply, 1],
    ] as const) {
      await send('pointerdown', pressed);
      await send('click', released);
      expect(onClose).toHaveBeenCalledTimes(times);
    }
  });

  it('Enter hundido en el botón que la abrió no pulsa nada de adentro', async () => {
    const { apply, send } = await setup();
    expect(await send('keydown', apply, { key: 'Enter', repeat: true })).toBe(false);
    expect(await send('keydown', apply, { key: 'Enter', repeat: false })).toBe(true);
    expect(await send('keydown', apply, { key: 'ArrowDown', repeat: true })).toBe(true);
  });

  it('el segundo clic de un doble clic no cuenta, ni al abrir ni al cerrar', async () => {
    const page = await setup();
    /** Devuelve si la página lo recibe. */
    const click = (detail: number) => {
      const event = new Event('click', { cancelable: true });
      return document.dispatchEvent(Object.defineProperty(event, 'detail', { value: detail }));
    };
    expect(click(2)).toBe(false);
    expect(click(1)).toBe(true);
    expect(click(2)).toBe(true);
    await page.remove();
    expect(click(2)).toBe(false);
  });

  it('lo que pasa adentro no le llega a la fila donde está', async () => {
    const { opener, apply, onRow, send } = await setup();
    const press = async (target: typeof apply) => {
      await send('pointerdown', target);
      await send('click', target);
      await send('keydown', target, { key: 'a' });
    };
    await press(apply);
    expect(onRow).not.toHaveBeenCalled();
    await press(opener);
    expect(onRow).toHaveBeenCalledTimes(3);
  });
});
