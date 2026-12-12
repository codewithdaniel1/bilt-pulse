import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// The map prototype builds independently of the track demo served from public/.
export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
  // City tiles ship inside app.js; JSON.parse on a string loads far faster than a 2 MB object literal.
  json: { stringify: true },
  resolve: { alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) } },
  build: {
    outDir: 'dist',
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
  },
});
