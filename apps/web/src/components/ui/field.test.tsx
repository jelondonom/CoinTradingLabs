import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field } from './field.js';

/** El valor de un atributo en la primera etiqueta `tag`. */
const attribute = (html: string, tag: string, name: string) =>
  new RegExp(`<${tag}\\b[^>]*? ${name}="([^"]*)"`).exec(html)?.[1];

describe('Field', () => {
  it('su nombre queda unido al campo, a la vista o solo para el lector de pantalla', () => {
    const shown = renderToStaticMarkup(<Field label="Monto" data-testid="amount" />);
    expect(attribute(shown, 'label', 'for')).toBe(attribute(shown, 'input', 'id'));
    expect(attribute(shown, 'input', 'data-testid')).toBe('amount');
    expect(attribute(shown, 'label', 'class')).not.toContain('sr-only');

    const hidden = renderToStaticMarkup(<Field label="Buscar símbolo" hideLabel icon="search" />);
    expect(attribute(hidden, 'label', 'for')).toBe(attribute(hidden, 'input', 'id'));
    expect(attribute(hidden, 'label', 'class')).toBe('sr-only');
  });

  it('la ayuda describe al campo', () => {
    const html = renderToStaticMarkup(<Field label="Monto" help="≈ 0,04933 BTCUSD" />);
    expect(html).toContain('≈ 0,04933 BTCUSD');
    expect(attribute(html, 'input', 'aria-describedby')).toBe(attribute(html, 'p', 'id'));
    expect(html).not.toContain('aria-invalid');
  });

  it('el error se anuncia y describe al campo', () => {
    const html = renderToStaticMarkup(<Field label="Monto" error="Tu saldo no alcanza." />);
    expect(html).toContain('Tu saldo no alcanza.');
    expect(attribute(html, 'p', 'role')).toBe('alert');
    expect(attribute(html, 'input', 'aria-describedby')).toBe(attribute(html, 'p', 'id'));
    expect(attribute(html, 'input', 'aria-invalid')).toBe('true');
  });

  it('con ayuda y error a la vez, solo se ve el error', () => {
    const html = renderToStaticMarkup(<Field label="Monto" help="Ayuda" error="Error" />);
    expect(html).toContain('Error');
    expect(html).not.toContain('Ayuda');
  });

  it('la unidad también se lee: no es igual 5.000 USD que 5.000 BTC', () => {
    const html = renderToStaticMarkup(<Field label="Monto" unit="USD" error="Error" />);
    const described = attribute(html, 'input', 'aria-describedby')!.split(' ');
    expect(described).toEqual([attribute(html, 'span', 'id'), attribute(html, 'p', 'id')]);
    expect(html).toMatch(/<span id="[^"]*"[^>]*>USD<\/span>/);
  });

  it('sin ayuda ni error no apunta a nada', () => {
    expect(renderToStaticMarkup(<Field label="Monto" />)).not.toContain('aria-describedby');
  });

  it('en celular la letra mide 16 px: con menos, el iPhone hace zoom al tocar el campo', () => {
    for (const inputMode of ['decimal', 'text'] as const) {
      const html = renderToStaticMarkup(<Field label="Monto" inputMode={inputMode} />);
      expect(attribute(html, 'input', 'class')).toMatch(/(^| )text-base( |$)/);
    }
  });
});
