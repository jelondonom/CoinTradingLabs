import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Notice } from './notice.js';

describe('Notice', () => {
  it.each([
    ['loading', 'role="status"'],
    ['error', 'role="alert"'],
  ] as const)('%s avisa al lector de pantalla', (variant, role) => {
    const html = renderToStaticMarkup(<Notice variant={variant}>Texto</Notice>);
    expect(html).toContain(role);
  });

  it('un vacío no avisa: es contenido', () => {
    expect(renderToStaticMarkup(<Notice variant="empty">Texto</Notice>)).not.toContain('role=');
  });

  it('un error no es solo color: lleva ícono, texto y qué hacer', () => {
    const html = renderToStaticMarkup(
      <Notice variant="error" action={<button type="button">Reintentar</button>}>
        No se pudo cargar.
      </Notice>,
    );
    expect(html).toContain('<svg');
    expect(html.replace(/<[^>]*>/g, ' ')).toMatch(/No se pudo cargar\.\s+Reintentar/);
  });
});
