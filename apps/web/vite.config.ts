import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base by default so the built app, its workers, and the service
  // worker work from any subpath (e.g. https://host/pilottune/) without a
  // rewrite. Set VITE_BASE_URL=/PilotTune/ to force an absolute project-site
  // base; both resolve correctly for root and subpath hosting.
  base: process.env.VITE_BASE_URL ?? './',
  plugins: [vue()],
  build: {
    target: 'es2022',
  },
});
