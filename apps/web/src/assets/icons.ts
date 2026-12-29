/**
 * Íconos propios: el trazo de cada uno, en una cuadrícula de 20 × 20. Los dibuja
 * `components/ui/icon.tsx`, con línea de 1,5 y puntas rectas; solo `star-filled` va relleno. Para qué
 * es cada uno está en `docs/web/design/identidad-v1.md`.
 */

/** Un círculo, como parte de un trazo. */
const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

const EYE = `M1.5 10C3.8 6.2 6.6 4.4 10 4.4S16.2 6.2 18.5 10C16.2 13.8 13.4 15.6 10 15.6S3.8 13.8 1.5 10Z${circle(10, 10, 2.6)}`;
const PANEL = 'M2.5 3.5h15v13h-15zM12.5 3.5v13';
const STAR =
  'M10 3.4 12.1 7.8 16.8 8.4 13.3 11.7 14.2 16.4 10 14.1 5.8 16.4 6.7 11.7 3.2 8.4 7.9 7.8Z';

export const ICONS = {
  // Leyenda y paneles de la gráfica
  eye: EYE,
  'eye-off': `${EYE}M3.6 17.2 16.4 2.8`,
  settings: `${circle(10, 10, 5.4)}${circle(10, 10, 1.9)}M15.4 10H18M13.82 13.82l1.84 1.84M10 15.4V18M6.18 13.82l-1.84 1.84M4.6 10H2M6.18 6.18 4.34 4.34M10 4.6V2M13.82 6.18l1.84-1.84`,
  close: 'M4.8 4.8 15.2 15.2M15.2 4.8 4.8 15.2',
  expand: 'M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5',
  shrink: 'M8 3v5H3M17 8h-5V3M12 17v-5h5M3 12h5v5',
  indicators: 'M1.8 13.6c3 0 3.2-8.2 6-8.2s3 7.4 5.6 7.4c2.2 0 2.6-3 4.8-3',
  candles: 'M6 2v3.5M6 13v4M14 3v4M14 14.5V18M3.7 5.5h4.6V13H3.7zM11.7 7h4.6v7.5h-4.6z',

  // Barra lateral y navegación
  watchlist: 'M2.5 5H9M2.5 10h4.5M2.5 15H9M10.5 13.2l2.3-4 2 2.4L18 5.4',
  objects: 'M4 2.5v12.2h5.5M4 7.2h5.5M10.5 4.7h7v5h-7zM10.5 12.2h7v5h-7z',
  ranking: 'M2.7 17v-5.5h4.8M7.5 17V4.2h5V17M12.5 9h4.8v8M1.2 17h17.6',
  account: `${circle(10, 6.4, 3.4)}M3 17.4c.5-3.9 3.2-5.8 7-5.8s6.5 1.9 7 5.8`,
  'panel-hide': `${PANEL}M6 7.2 8.8 10 6 12.8`,
  'panel-show': `${PANEL}M8.8 7.2 6 10l2.8 2.8`,

  // Favorito en la lista de símbolos: la misma silueta, para que no se mueva al marcarlo
  star: STAR,
  'star-filled': STAR,

  // Dibujo: `trend`, `horizontal`, `rectangle` y `fibonacci` se llaman como en `docs/qa/data-testid.md`.
  // `trash` borra el dibujo elegido; `broom`, todos los de la gráfica.
  cursor: 'M10 2.2v5.3M10 12.5v5.3M2.2 10h5.3M12.5 10h5.3',
  trend: `M4.2 15.8 15.8 4.2${circle(3.2, 16.8, 1.5)}${circle(16.8, 3.2, 1.5)}`,
  horizontal: `M1.5 10h6.3M12.2 10h6.3${circle(10, 10, 2.2)}`,
  rectangle: `M5.4 4.8h10.8v8.7M14.6 15.2H3.8V6.5${circle(3.8, 4.8, 1.6)}${circle(16.2, 15.2, 1.6)}`,
  fibonacci: `M2 3.6h12.4M2 8h16M2 11.8h16M5.6 16.4H18${circle(16, 3.6, 1.6)}${circle(4, 16.4, 1.6)}`,
  lock: 'M4.2 9h11.6v8.2H4.2zM6.8 9V6.2a3.2 3.2 0 0 1 6.4 0V9',
  trash: 'M2.8 5.4h14.4M7.6 5.4V2.8h4.8v2.6M4.9 5.4l.8 11.8h8.6l.8-11.8',
  broom: 'M18 2 11.7 8.3M9 5.6l5.4 5.4L10.9 18 2 9.1ZM5 12l2.4-2.4M8 15l2.4-2.4',

  // Generales
  search: `${circle(8.6, 8.6, 5.4)}M12.6 12.6 17.6 17.6`,
  'chevron-down': 'M4.8 7.4 10 12.6l5.2-5.2',
  plus: 'M10 3.8v12.4M3.8 10h12.4',
  sun: `${circle(10, 10, 3.4)}M15.6 10h2.6M13.96 13.96l1.84 1.84M10 15.6v2.6M6.04 13.96 4.2 15.8M4.4 10H1.8M6.04 6.04 4.2 4.2M10 4.4V1.8M13.96 6.04 15.8 4.2`,
  moon: 'M16.8 12.3A7.2 7.2 0 1 1 8 3.2a5.8 5.8 0 0 0 8.8 9.1Z',
  warning: 'M10 2.8 18.2 17H1.8ZM10 7.8v4.6M10 13.8v1.6',
  info: `${circle(10, 10, 7.6)}M10 9v5M10 5.9v1.6`,
  check: 'M3.4 10.4 8 15 16.6 5.6',
} satisfies Record<string, string>;

export type IconName = keyof typeof ICONS;
