import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { aSummary } from '../../testing/a-summary.js';
import { Sparkline, sparklinePath } from './sparkline.js';

describe('sparklinePath', () => {
  it('va de lado a lado, con el precio más alto arriba y el más bajo abajo', () => {
    expect(sparklinePath([10, 30, 20])).toBe('M0.0 23.0L36.0 1.0L72.0 12.0');
  });

  it('si el precio no cambió, va por el medio', () => {
    expect(sparklinePath([5, 5])).toBe('M0.0 12.0L72.0 12.0');
  });
});

describe('Sparkline', () => {
  it('empieza en la apertura de hace 24 h', () => {
    const summary = aSummary({ open24h: 100, closes: [110, 90] });
    expect(renderToStaticMarkup(<Sparkline summary={summary} />)).toContain(
      `d="${sparklinePath([100, 110, 90])}"`,
    );
  });

  it('sin datos aparta su lugar y no dibuja nada', () => {
    const html = renderToStaticMarkup(<Sparkline summary={undefined} />);
    expect(html).toContain('width="72"');
    expect(html).not.toContain('<path');
  });
});
