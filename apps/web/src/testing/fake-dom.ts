import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';

/** Lo mínimo de un nodo que usa `react-dom/client` para crear, mover y quitar elementos. */
class FakeNode extends EventTarget {
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;

  constructor(
    readonly ownerDocument: FakeDocument,
    readonly tagName: string,
    readonly namespaceURI: string,
    public nodeValue = '',
  ) {
    super();
  }

  get nodeType(): number {
    return this.tagName === '#text' ? 3 : 1;
  }
  get nodeName(): string {
    return this.tagName;
  }
  /** Las opciones de un `<select>`. */
  get options(): FakeNode[] {
    return this.childNodes;
  }
  get disabled(): boolean {
    return this.attributes.has('disabled');
  }
  get textContent(): string {
    return this.nodeValue + this.childNodes.map((child) => child.textContent).join('');
  }
  set textContent(text: string) {
    this.childNodes = text === '' ? [] : [this.ownerDocument.createTextNode(text)];
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  appendChild(node: FakeNode): FakeNode {
    return this.insertBefore(node, null);
  }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.parentNode?.removeChild(node);
    this.childNodes.splice(
      before ? this.childNodes.indexOf(before) : this.childNodes.length,
      0,
      node,
    );
    node.parentNode = this;
    return node;
  }
  removeChild(node: FakeNode): FakeNode {
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
    node.parentNode = null;
    return node;
  }
  focus(): void {
    this.ownerDocument.activeElement = this;
  }
  /** Aquí nada se desliza: el test puede espiar si se pidió. */
  scrollIntoView(): void {}
  /** Este nodo y todos los que tiene adentro. */
  all(): FakeNode[] {
    return [this, ...this.childNodes.flatMap((child) => child.all())];
  }
  contains(node: FakeNode | null): boolean {
    return node !== null && this.all().includes(node);
  }
}

class FakeDocument extends EventTarget {
  readonly nodeType = 9;
  readonly visibilityState = 'visible';
  activeElement: FakeNode | null = null;
  readonly root = this.createElement('div');

  createElement(tag: string): FakeNode {
    return this.createElementNS('http://www.w3.org/1999/xhtml', tag.toUpperCase());
  }
  createElementNS(namespace: string, tag: string): FakeNode {
    return new FakeNode(this, tag, namespace);
  }
  createTextNode(text: string): FakeNode {
    return new FakeNode(this, '#text', '', text);
  }
  getElementById(id: string): FakeNode | undefined {
    return this.root.all().find((node) => node.attributes.get('id') === id);
  }
}

/**
 * Dibuja `element` con el React del navegador, en Node y sin dependencias nuevas. Sirve para lo que
 * `renderToStaticMarkup` no puede: efectos, errores y cambios de estado. No calcula estilos ni
 * medidas: eso lo prueba el E2E. Quien lo usa llama a `vi.unstubAllGlobals()` al terminar.
 */
export async function mount(element: ReactNode) {
  const page = new FakeDocument();
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(page.root as unknown as Element, { onCaughtError: () => undefined });
  const render = (next: ReactNode) => act(async () => root.render(next));
  await render(element);
  const withAttribute = (name: string, value: string) =>
    page.root.all().find((node) => node.attributes.get(name) === value);
  const click = (target: FakeNode | undefined, name: string) => {
    if (!target) throw new Error(`No hay nada que pulsar en "${name}"`);
    const event = Object.defineProperty(new Event('click'), 'target', { value: target });
    return act(async () => page.root.dispatchEvent(event));
  };

  return {
    render,
    text: () => page.root.textContent,
    /** Todos los `data-testid`, en orden. */
    testIds: () => page.root.all().flatMap((node) => node.attributes.get('data-testid') ?? []),
    byTestId: (testId: string) => withAttribute('data-testid', testId),
    byLabel: (label: string) => withAttribute('aria-label', label),
    /** Si está en la página y a la vista: ni él ni nada de lo que lo contiene está oculto. */
    visible: (testId: string) => {
      let node = withAttribute('data-testid', testId) ?? null;
      if (!node) return false;
      for (; node; node = node.parentNode) {
        const classes = node.attributes.get('class')?.split(' ') ?? [];
        if (node.attributes.has('hidden') || classes.includes('hidden')) return false;
      }
      return true;
    },
    focusedId: () => page.activeElement?.attributes.get('id'),
    focusedTestId: () => page.activeElement?.attributes.get('data-testid'),
    /** Pulsa el botón o el enlace que dice `label`, a la vista o para el lector de pantalla. */
    press: (label: string) =>
      click(
        page.root
          .all()
          .find((node) => ['BUTTON', 'A'].includes(node.tagName) && node.textContent === label) ??
          withAttribute('aria-label', label),
        label,
      ),
    /** Pulsa el elemento con ese `data-testid`. */
    pressTestId: (testId: string) => click(withAttribute('data-testid', testId), testId),
    unmount: () => act(async () => root.unmount()),
  };
}
