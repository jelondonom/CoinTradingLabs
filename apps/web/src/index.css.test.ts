import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const [, dark = '', light = ''] = /\n:root \{(.*?)@variant light-theme \{(.*?)\n {2}\}/s.exec(css)!;

const readTokens = (block: string) =>
  new Map([...block.matchAll(/(--[\w-]+): (.+);/g)].map(([, name, value]) => [name!, value!]));
const THEMES = { oscuro: readTokens(dark), claro: readTokens(light) };

const BACKGROUNDS = ['--bg', '--surface', '--raised'];
const CHART_LINES = [1, 2, 3, 4, 5, 6].map((n) => `--chart-${n}`);
/** Colores, fondos sobre los que van y contraste mínimo: 4,5 el texto; 3 lo demás (WCAG 2.2, AA). */
const RULES: [colors: string[], backgrounds: string[], min: number][] = [
  [['--text', '--muted', '--up', '--down', '--brand-text', '--warn-text'], BACKGROUNDS, 4.5],
  [['--warn-text'], ['--warn-bg'], 4.5],
  [['--on-brand'], ['--brand'], 4.5],
  [['--brand', '--accent', '--control'], BACKGROUNDS, 3],
  [CHART_LINES, ['--surface'], 3],
];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, other: string): number {
  const [a, b] = [luminance(one), luminance(other)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe.each(Object.entries(THEMES))('tokens del tema %s', (_theme, tokens) => {
  it('cada color se lee o se distingue sobre sus fondos', () => {
    const low = RULES.flatMap(([colors, backgrounds, min]) =>
      colors.flatMap((color) =>
        backgrounds.flatMap((background) => {
          const ratio = contrast(tokens.get(color)!, tokens.get(background)!);
          return ratio >= min
            ? []
            : [`${color} sobre ${background}: ${ratio.toFixed(2)} de ${min}`];
        }),
      ),
    );
    expect(low).toEqual([]);
  });

  it('a los colores de la gráfica se les puede agregar la transparencia al final', () => {
    for (const name of ['--up', '--down', '--accent', '--muted', '--line', ...CHART_LINES]) {
      expect(tokens.get(name), name).toMatch(/^#[\da-f]{6}$/);
      // `#3355ff` no sirve: el build lo acorta a `#35f`, y `#35f` + `55` no es un color.
      expect(tokens.get(name), name).not.toMatch(/^#(.)\1(.)\2(.)\3$/);
    }
  });
});

it('los dos temas definen los mismos tokens, y cada uno tiene su clase', () => {
  const names = [...THEMES.oscuro.keys()];
  expect([...THEMES.claro.keys()]).toEqual(names);
  for (const name of names) expect(css).toContain(`--color-${name.slice(2)}: var(${name});`);
});
