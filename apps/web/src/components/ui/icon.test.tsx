import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ICONS } from '../../assets/icons.js';
import { Icon } from './icon.js';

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
});

describe('ICONS', () => {
  it('cada trazo se puede dibujar', () => {
    for (const [name, path] of Object.entries(ICONS)) {
      expect(path, name).toMatch(/^M[\d\s.MmLlHhVvCcSsAaZz-]+$/);
    }
  });

  it('no hay dos íconos con el mismo dibujo', () => {
    expect(new Set(Object.values(ICONS)).size).toBe(Object.keys(ICONS).length);
  });
});
