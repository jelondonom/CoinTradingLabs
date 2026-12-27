import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './button.js';
import { Dialog } from './dialog.js';
import { mountWithDialogs } from './fake-dialog.js';

afterEach(() => vi.unstubAllGlobals());

const dialog = (error?: string) => (
  <Dialog
    title="¿Quitar los dibujos?"
    data-testid="dialog"
    error={error}
    actions={<Button>Quitar</Button>}
    onClose={vi.fn()}
  >
    Hay 3 dibujos.
  </Dialog>
);

describe('Dialog', () => {
  it('se desplaza el contenido y, si no caben el error y los botones, la ventana entera', async () => {
    const page = await mountWithDialogs(dialog('No se pudieron quitar.'));
    const whole = page.byTestId('dialog')!;
    const parts = whole.childNodes;
    expect(parts.map((part) => part.textContent)).toEqual([
      '¿Quitar los dibujos?',
      'Hay 3 dibujos.',
      'No se pudieron quitar.',
      'Quitar',
    ]);
    const scrolls = (part: typeof whole) =>
      part.attributes.get('class')!.includes('overflow-y-auto');
    expect(parts.map(scrolls)).toEqual([false, true, false, false]);
    expect(scrolls(whole)).toBe(true);
  });

  it('el lector de pantalla lee el error apenas sale', async () => {
    const page = await mountWithDialogs(dialog());
    const alert = () =>
      page
        .byTestId('dialog')!
        .all()
        .find((node) => node.attributes.get('role') === 'alert');
    expect(alert()).toBeUndefined();
    await page.render(dialog('No se pudieron quitar.'));
    expect(alert()?.textContent).toBe('No se pudieron quitar.');
  });
});
