import { describe, expect, it, vi } from 'vitest';
import { focusFirst } from './focus.js';

const control = (disabled?: boolean) => ({ disabled, focus: vi.fn() });

describe('focusFirst: el foco no se pierde', () => {
  it('va al primero que lo puede recibir', () => {
    const first = control(false);
    const second = control(false);
    expect(focusFirst(first, second)).toBe(true);
    expect(first.focus).toHaveBeenCalledOnce();
    expect(second.focus).not.toHaveBeenCalled();
  });

  it('salta los desactivados y los que ya no están en la página', () => {
    const disabled = control(true);
    const fallback = control();
    expect(focusFirst(null, undefined, disabled, fallback)).toBe(true);
    expect(disabled.focus).not.toHaveBeenCalled();
    expect(fallback.focus).toHaveBeenCalledOnce();
  });

  it('sin ninguno disponible no hace nada', () => {
    expect(focusFirst(null, control(true))).toBe(false);
  });
});
