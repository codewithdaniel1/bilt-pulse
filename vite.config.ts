import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// Builds into public/ with the exact file names server.mjs already serves
// (/, /app.js, /style.css, /coffee.jpg, /fonts/*): one script, one stylesheet, no extra routes.
export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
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
