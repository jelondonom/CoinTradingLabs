import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '../../testing/fake-dom.js';
import { Button, IconButton } from './button.js';

afterEach(() => vi.unstubAllGlobals());

type Page = Awaited<ReturnType<typeof mount>>;

/** Devuelve si el navegador puede seguir con lo suyo: enviar el formulario. */
async function click(button: NonNullable<ReturnType<Page['byTestId']>>) {
  const event = new Event('click', { cancelable: true });
  Object.defineProperty(event, 'target', { value: button });
  await act(async () => button.ownerDocument.root.dispatchEvent(event));
  return !event.defaultPrevented;
}

describe('Button', () => {
  it('solo envía un formulario si se le pide', () => {
    expect(renderToStaticMarkup(<Button>Cancelar</Button>)).toContain('type="button"');
    expect(renderToStaticMarkup(<Button type="submit">Entrar</Button>)).toContain('type="submit"');
  });

  it('cargando dice qué hace, conserva el foco y no acepta otro toque', async () => {
    const onClick = vi.fn();
    const buy = (loading: boolean) => (
      <Button data-testid="buy" loading={loading} loadingText="Enviando" onClick={onClick}>
        Comprar
      </Button>
    );
    const page = await mount(buy(false));
    const button = page.byTestId('buy')!;

    // El ancho del verbo ya está apartado, pero el botón todavía se llama solo “Comprar”.
    expect(button.attributes.get('data-loading-text')).toBe('Enviando');
    expect(button.textContent).toBe('Comprar');
    expect(await click(button)).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);

    await page.render(buy(true));
    expect(button.textContent).toContain('Enviando');
    // Con `disabled`, el navegador le quitaría el foco.
    expect(button.attributes.get('aria-disabled')).toBe('true');
    expect(button.attributes.has('disabled')).toBe(false);
    expect(await click(button)).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);

    await page.render(buy(false));
    expect(button.attributes.has('aria-disabled')).toBe(false);
    await click(button);
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('mientras carga, su contenido no se ve ni se lee', () => {
    const html = renderToStaticMarkup(
      <Button loading loadingText="Enviando" detail="101.352,40">
        Comprar
      </Button>,
    );
    expect(html).toMatch(/<span class="[^"]*\binvisible\b[^"]*"><span[^>]*>Comprar<\/span>/);
  });
});

describe('IconButton', () => {
  it('tiene nombre aunque solo se vea el ícono', () => {
    const html = renderToStaticMarkup(<IconButton icon="settings" label="Ajustes de SMA 20" />);
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-label="Ajustes de SMA 20"');
    expect(html.replace(/<[^>]*>/g, '')).toBe('');
  });

  it('deshabilitado no hace nada, pero conserva el foco', async () => {
    const onClick = vi.fn();
    const trash = (disabled: boolean) => (
      <IconButton
        icon="trash"
        label="Borrar"
        data-testid="trash"
        disabled={disabled}
        onClick={onClick}
      />
    );
    const page = await mount(trash(true));
    const button = page.byTestId('trash')!;
    expect(await click(button)).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
    // Con `disabled`, el navegador le quitaría el foco.
    expect(button.attributes.get('aria-disabled')).toBe('true');
    expect(button.attributes.has('disabled')).toBe(false);

    await page.render(trash(false));
    expect(await click(button)).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.attributes.has('aria-disabled')).toBe(false);
  });
});
