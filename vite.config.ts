import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Keep the full-city overview out of the startup bundle, using the map asset route.
const cityOverviewModule = async () => `export default JSON.parse(${JSON.stringify(await readFile(new URL('./web/src/data/city/overview.json', import.meta.url), 'utf8'))});`;
const cityOverviewPlugin = {
  name: 'city-overview-module',
  configureServer(server: import('vite').ViteDevServer) {
    server.middlewares.use((request, response, next) => {
      if (request.url?.split('?')[0] !== '/maps/assets/nyc-overview.js') return next();
      void cityOverviewModule().then((source) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(source);
      }).catch(next);
    });
  },
  async writeBundle() {
    await mkdir(new URL('./web/dist/assets/', import.meta.url), { recursive: true });
    await writeFile(new URL('./web/dist/assets/nyc-overview.js', import.meta.url), await cityOverviewModule());
  },
};

// Builds into public/ with the exact file names server.mjs already serves
// (/, /app.js, /style.css, /coffee.jpg, /fonts/*): one script, one stylesheet, no extra routes.
export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss(), cityOverviewPlugin],
  // City tiles ship inside app.js; JSON.parse on a string loads far faster than a 2 MB object literal.
  json: { stringify: true },
  resolve: { alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) } },
  build: {
    outDir: '../public',
    emptyOutDir: false, // overwrite in place: the server keeps serving while a build runs
    modulePreload: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      output: {
        entryFileNames: 'app.js',
        codeSplitting: false,
        assetFileNames: (asset) => (asset.names?.[0]?.endsWith('.css') ? 'style.css' : '[name][extname]'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:45454', changeOrigin: true, headers: { origin: 'http://localhost:45454' } },
      '/callback': { target: 'http://localhost:45454', changeOrigin: true },
    },
  },
});
