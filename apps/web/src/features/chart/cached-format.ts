/** Textos que se recuerdan: sobran para los números de un eje y las etiquetas de sus líneas. */
const SIZE = 100;

/**
 * Recuerda los textos que ya dio `format`. En cada cuadro la librería pide los mismos números
 * varias veces, y escribirlos con `Intl` es de lo que más tarda al desplazar la gráfica.
 */
export function cachedFormat(format: (value: number) => string): (value: number) => string {
  const texts = new Map<number, string>();
  return (value) => {
    const known = texts.get(value);
    if (known !== undefined) return known;
    if (texts.size === SIZE) texts.clear();
    const text = format(value);
    texts.set(value, text);
    return text;
  };
}
