import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// En desarrollo Vite hace de proxy, igual que Caddy en staging y producción:
// el navegador siempre habla con un solo origen.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      // REST de market-data (velas). Contrato v2, ADR-0004.
      '^/market/': {
        target: 'http://localhost:3001',
        rewrite: (path) => path.replace(/^\/market/, ''),
      },
      '/ws/account': { target: 'ws://localhost:3000', ws: true },
      '/ws/market': { target: 'ws://localhost:3001', ws: true },
    },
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
