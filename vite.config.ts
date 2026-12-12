import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// The map prototype builds independently of the track demo served from public/.
export default defineConfig({
  root: 'web',
  base: './',
  plugins: [react(), tailwindcss()],
  // City tiles ship inside app.js; JSON.parse on a string loads far faster than a 2 MB object literal.
  json: { stringify: true },
  resolve: { alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) } },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      input: {
        prototype: fileURLToPath(new URL('./web/index.html', import.meta.url)),
        neighborhood: fileURLToPath(new URL('./web/neighborhood/index.html', import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
  },
});
