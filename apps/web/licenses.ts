import type { Plugin } from 'vite';

export const LICENSES_FILE = 'licencias.txt';

/**
 * Su paquete de npm no trae la licencia, y Vite escribiría solo el nombre. Copiada el 2026-12-24 de
 * https://github.com/tradingview/fancy-canvas/blob/master/LICENSE
 */
const FANCY_CANVAS_LICENSE = `Copyright (c) 2019 TradingView, Inc

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/**
 * Deja en `/licencias.txt` el texto de la licencia de cada librería que entra en los JS: MIT y Apache
 * piden entregarlo junto con el código. Lo junta Vite, así que una librería nueva entra sola.
 */
export function licenses(): Plugin {
  return {
    name: 'coin:licenses',
    config: () => ({ build: { license: { fileName: LICENSES_FILE } } }),
    generateBundle: {
      // Después de que Vite escriba el archivo.
      order: 'post',
      handler(_options, bundle) {
        const file = bundle[LICENSES_FILE];
        if (file?.type !== 'asset') return;
        file.source = String(file.source).replace(
          /^## fancy-canvas - .*$/m,
          (title) => `${title}\n\n${FANCY_CANVAS_LICENSE}`,
        );
      },
    },
  };
}
