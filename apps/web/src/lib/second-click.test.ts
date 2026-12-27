import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ignoreSecondClick } from './second-click.js';

let page: EventTarget;

/** Un clic `after` ms después del cambio. Devuelve si la página lo recibe. */
function click(detail: number, after: number, pointerType = 'mouse'): boolean {
  const event = new Event('click', { cancelable: true });
  Object.defineProperties(event, {
    detail: { value: detail },
    pointerType: { value: pointerType },
    timeStamp: { value: performance.now() + after },
  });
  page.dispatchEvent(event);
  return !event.defaultPrevented;
}

beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal('document', page);
  ignoreSecondClick();
});

afterEach(() => vi.unstubAllGlobals());

it('con ratón, el segundo y el tercer clic seguidos no cuentan', () => {
  expect(click(2, 150)).toBe(false);
  expect(click(3, 300)).toBe(false);
});

it('un clic nuevo cuenta, y desde ahí la página ya no vigila', () => {
  expect(click(1, 150)).toBe(true);
  expect(click(2, 300)).toBe(true);
});

it('con el dedo decide el tiempo: `detail` puede quedarse en 1', () => {
  expect(click(1, 150, 'touch')).toBe(false);
  expect(click(1, 600, 'touch')).toBe(true);
});

it('Enter y espacio (`detail` 0) siempre cuentan', () => {
  expect(click(0, 10, '')).toBe(true);
});
