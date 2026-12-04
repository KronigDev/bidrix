import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = process.env.BIDRIX_DEV_SERVER ?? 'http://127.0.0.1:8080';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Keine Sourcemaps im Produktions-Build: der Server liefert dist/ vollständig aus, Maps wären öffentlich und
  // verdreifachten das Image. Debuggen über `pnpm dev` (Vite liefert dort Maps) oder lokal `vite build --sourcemap`.
  build: {
    sourcemap: false,
    assetsDir: 'assets',
    target: 'es2023',
    rolldownOptions: {
      output: {
        // Stabile Vendor-Chunks: ändern sich selten und bleiben im Browser-Cache, wenn sich nur App-Code ändert.
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/u },
            { name: 'vendor-router', test: /node_modules[\\/]react-router[\\/]/u },
            {
              name: 'vendor-ui',
              test: /node_modules[\\/](@radix-ui|radix-ui|@tanstack|i18next|react-i18next)[\\/]/u,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: server, changeOrigin: false },
      '/socket.io': { target: server, ws: true, changeOrigin: false },
    },
  },
});
