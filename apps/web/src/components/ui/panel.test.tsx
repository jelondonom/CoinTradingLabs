import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '../../testing/fake-dom.js';
import { Panel } from './panel.js';

afterEach(() => vi.unstubAllGlobals());

describe('Panel', () => {
  it.each([false, true])('se llama como su título (oculto: %s)', (hideTitle) => {
    const html = renderToStaticMarkup(
      <Panel title="Ranking" hideTitle={hideTitle}>
        Filas
      </Panel>,
    );
    const [, id, className] = /<h2 id="([^"]+)" class="([^"]+)">Ranking<\/h2>/.exec(html)!;
    expect(html).toContain(`<section aria-labelledby="${id}"`);
    expect(className === 'sr-only').toBe(hideTitle);
    expect(html.includes('<header')).toBe(!hideTitle);
  });

  it('solo se desplaza el contenido: título, pestañas y pie siguen a la vista', async () => {
    const page = await mount(
      <Panel data-testid="panel" title="Ranking" actions="14:32" tabs="En vivo" footer="Tu puesto">
        Filas
      </Panel>,
    );
    const parts = page.byTestId('panel')!.childNodes;
    expect(parts.map((part) => part.textContent)).toEqual([
      'Ranking14:32',
      'En vivo',
      'Filas',
      'Tu puesto',
    ]);
    const scrolls = parts.map((part) => part.attributes.get('class')!.includes('overflow-y-auto'));
    expect(scrolls).toEqual([false, false, true, false]);
  });

  it('sin botones adentro, el contenido recibe el foco y dice qué es', () => {
    const body = (focusable: boolean) =>
      renderToStaticMarkup(
        <Panel title="Ranking" focusable={focusable}>
          Filas
        </Panel>,
      ).match(/<div [^>]*>Filas/)![0];
    expect(body(true)).toMatch(/tabindex="0" role="group" aria-labelledby="[^"]+"/);
    expect(body(false)).not.toMatch(/tabindex|role/);
  });
});
