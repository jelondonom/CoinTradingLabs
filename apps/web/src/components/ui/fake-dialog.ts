import { act, type ReactNode } from 'react';
import { mount } from '../../testing/fake-dom.js';

type Page = Awaited<ReturnType<typeof mount>>;
type FakeNode = NonNullable<ReturnType<Page['byTestId']>>;

/**
 * Como `mount`, y además sabe abrir un `Dialog` o un `Menu`: sirve para probarlos a ellos y a las
 * pantallas que los usan. En `media` van las media queries que se cumplen: sin ninguna, es un celular.
 */
export async function mountWithDialogs(element: ReactNode, media: readonly string[] = []) {
  const page = await mount(null);
  const openers = new Map<FakeNode, FakeNode | null>();
  Object.assign(Object.getPrototypeOf(document.createElement('dialog')) as object, {
    showModal(this: FakeNode) {
      openers.set(this, this.ownerDocument.activeElement);
      Object.assign(this, { open: true });
    },
    close(this: FakeNode) {
      Object.assign(this, { open: false });
      openers.get(this)?.focus();
    },
    /** Solo entiende nombres de etiquetas: `input, button`. */
    querySelectorAll(this: FakeNode, tags: string) {
      return this.all().filter((node) => tags.toUpperCase().split(', ').includes(node.tagName));
    },
  });
  const nothing = () => undefined;
  const listeners = { addEventListener: nothing, removeEventListener: nothing };
  Object.assign(window, {
    ...listeners,
    matchMedia: (query: string) => ({ ...listeners, matches: media.includes(query) }),
  });
  await page.render(element);

  return {
    ...page,
    /** Manda un evento como el navegador. Devuelve si nadie lo canceló. */
    async send(type: string, target: FakeNode, details: object = {}) {
      const event = Object.assign(new Event(type, { cancelable: true }), details);
      Object.defineProperty(event, 'target', { value: target });
      // Estos dos se escuchan en el propio `<dialog>`; lo demás, en la raíz de React.
      const isOwn = type === 'cancel' || type === 'close';
      const listener = isOwn ? target : target.ownerDocument.root;
      await act(async () => listener.dispatchEvent(event));
      return !event.defaultPrevented;
    },
  };
}
