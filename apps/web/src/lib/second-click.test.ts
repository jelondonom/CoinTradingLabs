import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ignoreSecondClick } from './second-click.js';

let page: EventTarget;

/** Un evento `after` ms después del cambio. Devuelve si la página lo recibe. */
function send(type: string, after: number, pointerType: string, detail = 0): boolean {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, {
    detail: { value: detail },
    pointerType: { value: pointerType },
    timeStamp: { value: performance.now() + after },
  });
  page.dispatchEvent(event);
  return !event.defaultPrevented;
}

const click = (detail: number, after: number, pointerType = 'mouse') =>
  send('click', after, pointerType, detail);
const press = (after: number, pointerType: string) => send('pointerdown', after, pointerType);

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

it('en Safari, el clic de un dedo dice `mouse`: decide cómo empezó', () => {
  press(100, 'touch');
  expect(click(1, 180)).toBe(false);
  press(600, 'touch');
  expect(click(1, 680)).toBe(true);
});

it('el plazo va hasta que el dedo baja, aunque se demore en levantarlo', () => {
  press(250, 'touch');
  expect(click(1, 450, 'touch')).toBe(false);
});

it('el lápiz de una tableta cuenta como un dedo', () => {
  press(100, 'pen');
  expect(click(1, 180)).toBe(false);
});

it('con ratón, un clic nuevo cuenta aunque sea rápido', () => {
  press(100, 'mouse');
  expect(click(1, 180)).toBe(true);
});

it('si el dedo bajó solo para mover la lista, Enter cuenta', () => {
  press(100, 'touch');
  expect(click(0, 200, '')).toBe(true);
});

it('Enter y espacio (`detail` 0) siempre cuentan', () => {
  expect(click(0, 10, '')).toBe(true);
});
