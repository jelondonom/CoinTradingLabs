/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * Reglas de pantalla que se miden dentro de la página, sin capturas. Cada una devuelve la lista de
 * problemas, con el nombre del elemento: vacía es que pasa.
 *
 * Lo que no ven: el canvas de la gráfica y el texto sobre una imagen o un degradado. Eso queda para
 * las capturas (`docs/infra/plan-v1.0.md`, V2).
 */
import type { Locator, Page } from '@playwright/test';

type FocusStop = { name: string; problems: string[] };

type ScreenRules = {
  /** Lleva al final las animaciones en marcha. Va antes de medir: a mitad de camino nada es definitivo. */
  settled: () => Promise<void>;
  /** Lo que se sale de los lados de la pantalla. */
  overflow: () => string[];
  /** Texto con menos contraste que el mínimo AA de WCAG: 4,5:1, o 3:1 si es grande. */
  lowContrast: () => Promise<string[]>;
  /** Lo mismo para el texto de ejemplo de los campos vacíos, que WCAG también cuenta. */
  lowContrastPlaceholders: () => Promise<string[]>;
  /** Controles con menos de `min` px de ancho o de alto. */
  smallTargets: (min: number) => string[];
  /** De nueve puntos del elemento, cuántos están dentro de la pantalla y sin nada encima. */
  visiblePoints: (el: Element) => number;
  /** Olvida las paradas de Tab ya vistas. */
  startWalk: () => void;
  /**
   * La parada de Tab actual: `outside` si el foco salió de la página, `first` si volvió a la primera
   * del recorrido y `repeated` si volvió a otra: el foco da vueltas sin salir de una parte.
   */
  focusStop: () => Promise<FocusStop | 'outside' | 'first' | 'repeated'>;
};

declare global {
  interface Window {
    screenRules: ScreenRules;
  }
}

/** Corre en el navegador: Playwright la copia como texto, así que no puede usar nada de afuera. */
function defineRules(): void {
  type Rgb = readonly [number, number, number];
  type Rgba = readonly [number, number, number, number];
  const WHITE: Rgb = [255, 255, 255];
  const knownColors = new Map<string, Rgba>();
  let visited = new WeakSet<Element>();
  let firstStop: Element | null = null;

  const nameOf = (el: Element): string => {
    // Un campo no tiene texto propio: su nombre es el de su etiqueta.
    const named = (el as HTMLInputElement).labels?.[0] ?? el;
    const label = el.getAttribute('aria-label') ?? named.textContent?.trim().slice(0, 40);
    return el.getAttribute('data-testid') ?? `${el.tagName.toLowerCase()} «${label}»`;
  };

  /** Con tamaño, sin ocultar y sin el recorte de `sr-only`, que solo es para lectores de pantalla. */
  const isSeen = (el: Element): boolean => {
    const { width, height } = el.getBoundingClientRect();
    if (width < 2 || height < 2) return false;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (getComputedStyle(node).clipPath === 'inset(50%)') return false;
    }
    return true;
  };

  /** Transiciones y `@keyframes`, menos lo que no termina nunca (un indicador de carga) o está en pausa. */
  const settled = async (): Promise<void> => {
    const ending = document
      .getAnimations()
      .filter(
        (item) =>
          item.playState === 'running' && Number.isFinite(item.effect?.getComputedTiming().endTime),
      );
    // Sin esperarlas: el nombre de un botón de ícono tarda medio segundo en salir, y hay decenas.
    for (const item of ending) item.finish();
    await Promise.allSettled(ending.map((item) => item.finished));
  };

  /**
   * Safari lleva la pantalla hasta el control enfocado un instante después de darle el foco. Si en un
   * segundo no se ve, deja de esperar y lo dice la regla.
   */
  const scrolledIntoView = async (el: Element): Promise<void> => {
    const limit = performance.now() + 1_000;
    while (performance.now() < limit) {
      const { left, top, width, height } = el.getBoundingClientRect();
      if (el.contains(document.elementFromPoint(left + width / 2, top + height / 2))) return;
      await new Promise(requestAnimationFrame);
    }
  };

  /** Cualquier color de CSS (`#hex`, `oklch`, `color-mix`…), como lo pinta el navegador. */
  const rgba = (color: string): Rgba => {
    const known = knownColors.get(color);
    if (known) return known;
    const context = document.createElement('canvas').getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data as unknown as Rgba;
    const parsed: Rgba = [r, g, b, a / 255];
    knownColors.set(color, parsed);
    return parsed;
  };

  /** `top` con opacidad `alpha` sobre `under`. */
  const mix = (top: Rgb | Rgba, alpha: number, under: Rgb): Rgb => [
    top[0] * alpha + under[0] * (1 - alpha),
    top[1] * alpha + under[1] * (1 - alpha),
    top[2] * alpha + under[2] * (1 - alpha),
  ];

  /** `color` pintado dentro de `el`, y el fondo que le queda detrás, con la opacidad de cada capa. */
  const painted = (el: Element, color: string): { ink: Rgb; under: Rgb } => {
    const layers: CSSStyleDeclaration[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      layers.unshift(getComputedStyle(node));
    }
    const paint = (depth: number, behind: Rgb, ink: Rgba | null): Rgb => {
      const layer = layers[depth];
      if (!layer) return ink ? mix(ink, ink[3], behind) : behind;
      const background = rgba(layer.backgroundColor);
      const inside = paint(depth + 1, mix(background, background[3], behind), ink);
      return mix(inside, Number(layer.opacity), behind);
    };
    return { ink: paint(0, WHITE, rgba(color)), under: paint(0, WHITE, null) };
  };

  const luminance = (color: Rgb): number => {
    const linear = (channel: number) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
  };

  const contrastIn = (el: Element, color: string): number => {
    const { ink, under } = painted(el, color);
    const a = luminance(ink);
    const b = luminance(under);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };

  /** Contraste de un texto de `el`, si no llega al mínimo de su tamaño. */
  const lowRatio = (el: Element, color: string): string | null => {
    const { fontSize, fontWeight } = getComputedStyle(el);
    const size = parseFloat(fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700);
    const ratio = contrastIn(el, color);
    return ratio < (large ? 3 : 4.5) ? ratio.toFixed(2) : null;
  };

  /** Pinta algo propio: un fondo, un texto o un dibujo. Un contenedor transparente no tapa nada. */
  const paints = (el: Element): boolean =>
    isSeen(el) &&
    (el.matches('canvas, img, svg') ||
      rgba(getComputedStyle(el).backgroundColor)[3] > 0 ||
      [...el.childNodes].some((child) => child instanceof Text && child.data.trim() !== ''));

  /**
   * Si `el` se ve en ese punto de la pantalla: no lo tapa nada que reciba el ratón, ni nada que pinte
   * encima sin recibirlo, como la leyenda de la gráfica.
   */
  const isSeenAt = (el: Element, x: number, y: number): boolean => {
    if (!el.contains(document.elementFromPoint(x, y))) return false;
    // Lo que no recibe el ratón tampoco sale en `elementsFromPoint`: por un momento, todo lo recibe.
    const style = document.createElement('style');
    style.textContent = '* { pointer-events: auto !important }';
    document.head.append(style);
    const stack = document.elementsFromPoint(x, y);
    style.remove();
    const own = stack.findIndex((hit) => el.contains(hit));
    return !stack.slice(0, own).some(paints);
  };

  /** Un control desactivado no tiene mínimo de contraste en WCAG. */
  const UNMEASURED = ':disabled, [aria-disabled="true"], script, style, option';
  const fields = (): Element[] =>
    [...document.querySelectorAll('input, select, textarea')].filter(
      (field) => !field.matches(UNMEASURED) && isSeen(field),
    );

  window.screenRules = {
    settled,

    overflow() {
      const { clientWidth, scrollWidth } = document.documentElement;
      const problems: string[] = [];
      if (scrollWidth > clientWidth) problems.push(`la página mide ${scrollWidth} px de ancho`);
      for (const el of document.querySelectorAll('body *')) {
        const { left, right } = el.getBoundingClientRect();
        if (left >= -0.5 && right <= clientWidth + 0.5) continue;
        // Lo que está dentro de una fila hecha para deslizarse de lado sí puede salirse. Se busca
        // la clase: `overflow-y: auto` también deja `overflow-x` en `auto`, sin quererlo.
        if (!isSeen(el) || el.parentElement?.closest('[class*="overflow-x-auto"]')) continue;
        problems.push(`${nameOf(el)} va de ${Math.round(left)} a ${Math.round(right)} px`);
      }
      return problems;
    },

    async lowContrast() {
      await settled();
      const problems = new Set<string>();
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode.textContent?.trim();
        const el = texts.currentNode.parentElement;
        if (!text || !el || el.closest(UNMEASURED) || !isSeen(el)) continue;
        const ratio = lowRatio(el, getComputedStyle(el).color);
        if (ratio) problems.add(`«${text.slice(0, 40)}»: ${ratio}`);
      }
      // Lo que se escribe o se elige en un campo no es un nodo de texto.
      for (const field of fields()) {
        const ratio = lowRatio(field, getComputedStyle(field).color);
        if (ratio) problems.add(`${nameOf(field)}: ${ratio}`);
      }
      return [...problems];
    },

    async lowContrastPlaceholders() {
      await settled();
      return fields().flatMap((field) => {
        if (!field.matches(':placeholder-shown')) return [];
        const ratio = lowRatio(field, getComputedStyle(field, '::placeholder').color);
        return ratio ? [`ejemplo de ${nameOf(field)}: ${ratio}`] : [];
      });
    },

    smallTargets(min) {
      const problems: string[] = [];
      const controls = 'a[href], button, input, select, textarea, [role="button"]';
      for (const el of document.querySelectorAll(controls)) {
        // El tamaño del logo de TradingView lo pone la librería, y no se toca (A7, 2026-12-17).
        if (!isSeen(el) || el.matches('a[href*="tradingview.com"]')) continue;
        const { width, height } = el.getBoundingClientRect();
        if (width >= min - 0.5 && height >= min - 0.5) continue;
        problems.push(`${nameOf(el)} mide ${Math.round(width)}×${Math.round(height)} px`);
      }
      return problems;
    },

    visiblePoints(el) {
      const { left, top, width, height } = el.getBoundingClientRect();
      const spread = [0.1, 0.5, 0.9];
      const points = spread.flatMap((x) =>
        spread.map((y) => isSeenAt(el, left + width * x, top + height * y)),
      );
      return points.filter(Boolean).length;
    },

    startWalk() {
      visited = new WeakSet();
      firstStop = null;
    },

    async focusStop() {
      const el = document.activeElement;
      if (!el || el === document.body) return 'outside';
      if (visited.has(el)) return el === firstStop ? 'first' : 'repeated';
      visited.add(el);
      firstStop ??= el;
      await settled();
      await scrolledIntoView(el);

      const problems: string[] = [];
      const { outlineStyle, outlineWidth, outlineColor, outlineOffset } = getComputedStyle(el);
      if (outlineStyle === 'none' || parseFloat(outlineWidth) < 2) {
        problems.push('sin anillo de foco');
      } else {
        // Se compara con lo que lo rodea: el fondo de afuera, o el del control si va por dentro.
        const around = parseFloat(outlineOffset) < 0 ? el : (el.parentElement ?? el);
        const ratio = contrastIn(around, outlineColor);
        if (ratio < 3) problems.push(`anillo de foco con contraste ${ratio.toFixed(2)}`);
      }
      const { left, top, width, height } = el.getBoundingClientRect();
      const isUncovered = isSeenAt(el, left + width / 2, top + height / 2);
      if (!isUncovered) problems.push('tapado o fuera de la pantalla');
      return { name: nameOf(el), problems };
    },
  };
}

/** Deja las reglas listas en cada página que se abra. Va antes del primer `goto`. */
export async function installScreenRules(page: Page): Promise<void> {
  await page.addInitScript(defineRules);
}

/** Más que las paradas de la pantalla más cargada (unas 60). */
const MAX_STOPS = 200;

/**
 * Recorre la página con Tab hasta volver a la primera parada. El foco se ve si el control tiene un
 * `outline` de 2 px con contraste de 3:1 y nada lo tapa. Un `box-shadow` no cuenta: el modo de alto
 * contraste de Windows lo borra.
 */
export async function walkFocus(page: Page): Promise<{ stops: string[]; problems: string[] }> {
  const stops: string[] = [];
  const problems: string[] = [];
  let laps = 0;
  await page.evaluate(() => window.screenRules.startWalk());
  while (stops.length < MAX_STOPS) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => window.screenRules.focusStop());
    if (stop === 'first') return { stops, problems };
    if (stop === 'repeated') {
      return { stops, problems: [...problems, `el foco da vueltas después de ${stops.at(-1)}`] };
    }
    if (stop === 'outside') {
      // Al pasar la última parada, el foco sale y vuelve a entrar por la primera.
      laps += 1;
      if (laps > 1) return { stops, problems };
      continue;
    }
    stops.push(stop.name);
    problems.push(...stop.problems.map((problem) => `${stop.name}: ${problem}`));
  }
  return { stops, problems: [...problems, `el foco no volvió al inicio en ${MAX_STOPS} paradas`] };
}

/** De nueve puntos del elemento, cuántos están dentro de la pantalla y sin nada encima. */
export function visiblePoints(locator: Locator): Promise<number> {
  return locator.evaluate((el) => window.screenRules.visiblePoints(el));
}
