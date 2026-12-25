import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { devPorts, devProxy } from './dev-proxy.js';
import { licenses } from './licenses.js';

// Mismo `.env` de la raíz que leen la API y market-data (`--env-file-if-exists=../../.env`).
const rootEnvFile = fileURLToPath(new URL('../../.env', import.meta.url));
const rootEnv = existsSync(rootEnvFile) ? parseEnv(readFileSync(rootEnvFile, 'utf8')) : {};

// En desarrollo Vite hace de proxy, igual que Caddy en staging y producción:
// el navegador siempre habla con un solo origen. `vite preview` usa el mismo proxy.
export default defineConfig({
  plugins: [react(), tailwindcss(), licenses()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: devProxy(devPorts(process.env, rootEnv)),
  },
  // Ningún chunk mayor a 500 kB (F9): la gráfica y React van aparte. Cambian poco entre
  // despliegues, así que el navegador los reutiliza de la caché.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'chart', test: /[\\/]node_modules[\\/](lightweight-charts|fancy-canvas)[\\/]/ },
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
});
