import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the built app, its workers, and the service worker work
  // from any subpath (e.g. https://host/pilottune/) without a rewrite.
  base: './',
  plugins: [vue()],
  build: {
    target: 'es2022',
  },
});
