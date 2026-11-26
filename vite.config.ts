import { defineConfig } from 'vite';

export default defineConfig(({ command, mode }) => ({
  base: './',
  define: {
    // Dev tuning panel: always on for `npm run dev`, and for builds made with
    // `--mode devtools` (npm run build:dev). Normal builds compile it out.
    __DEV_PANEL__: JSON.stringify(command === 'serve' || mode === 'devtools'),
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
  server: {
    host: true,
  },
}));
