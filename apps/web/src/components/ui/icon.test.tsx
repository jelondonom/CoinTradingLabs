import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ICONS, type IconName } from '../../assets/icons.js';
import { Icon } from './icon.js';

const NAMES = Object.keys(ICONS) as IconName[];

describe('Icon', () => {
  it('es solo dibujo, con el color del texto y el tamaño pedido', () => {
    const html = renderToStaticMarkup(<Icon name="eye" size={22} className="text-muted" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain(`d="${ICONS.eye}"`);
    expect(html).toMatch(/class="[^"]*\bstroke-current\b[^"]*\bsize-5\.5 text-muted"/);
  });

  it('mide 18 px si nadie dice otra cosa', () => {
    expect(renderToStaticMarkup(<Icon name="eye" />)).toContain('size-4.5');
  });

  it('no hay dos que se vean iguales', () => {
    const drawn = NAMES.map((name) => renderToStaticMarkup(<Icon name={name} />));
    expect(new Set(drawn).size).toBe(NAMES.length);
  });

  it('solo la estrella llena va rellena, con la silueta de la vacía', () => {
    const isFilled = (name: IconName) =>
      renderToStaticMarkup(<Icon name={name} />).includes('fill-current');
    expect(NAMES.filter(isFilled)).toEqual(['star-filled']);
    expect(ICONS['star-filled']).toBe(ICONS.star);
  });
});

describe('ICONS', () => {
  it('cada trazo se puede dibujar', () => {
    for (const [name, path] of Object.entries(ICONS)) {
      expect(path, name).toMatch(/^M[\d\s.MmLlHhVvCcSsAaZz-]+$/);
    }
  });
});
