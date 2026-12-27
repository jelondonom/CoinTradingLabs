import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Tab, Tabs } from './tabs.js';

const html = renderToStaticMarkup(
  <Tabs label="Panel">
    <Tab aria-pressed>Operar</Tab>
    <Tab aria-pressed={false} data-testid="tab-positions">
      Posiciones 4
    </Tab>
    <Tab aria-pressed={false} disabled>
      Historial
    </Tab>
  </Tabs>,
);
const tabs = html.match(/<button.*?<\/button>/g)!;

describe('Tabs', () => {
  it('el grupo tiene nombre, y cada pestaña dice si es la elegida', () => {
    expect(html).toMatch(/^<div role="group" aria-label="Panel"/);
    expect(tabs.map((tab) => /aria-pressed="(\w+)"/.exec(tab)?.[1])).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(tabs[2]).toContain('disabled=""');
  });

  it('a cada pestaña se llega con Tab, también si no es la elegida', () => {
    expect(html).not.toContain('tabindex');
  });

  it('aparta el ancho de la negrita sin que el nombre se lea dos veces', () => {
    expect(tabs[1]).toContain('data-text="Posiciones 4"');
    expect(tabs[1]!.replace(/<[^>]*>/g, '')).toBe('Posiciones 4');
  });
});
