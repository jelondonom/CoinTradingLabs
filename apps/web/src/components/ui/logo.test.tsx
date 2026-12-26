import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Logo, LogoMark } from './logo.js';

describe('Logo', () => {
  it('se lee "COIN", y completo suma "Trading Labs" como texto', () => {
    const word = renderToStaticMarkup(<Logo className="h-7.5" />);
    expect(word).toMatch(/^<svg[^>]*role="img" aria-label="COIN"/);
    expect(word).not.toContain('Trading Labs');
    expect(renderToStaticMarkup(<Logo full className="h-8.5" />)).toContain('</svg>Trading Labs');
  });

  it('solo la C es naranja, en el logo y en el símbolo', () => {
    for (const drawing of [<Logo className="h-5" />, <LogoMark className="h-4" />]) {
      const colors = renderToStaticMarkup(drawing).match(/(?:stroke|fill)-(?:brand|text)/g)!;
      expect(colors[0]).toBe('stroke-brand');
      expect(colors.slice(1)).not.toContain('stroke-brand');
    }
  });

  it('el símbolo también tiene nombre', () => {
    expect(renderToStaticMarkup(<LogoMark className="h-4" />)).toContain('aria-label="COIN"');
  });
});
