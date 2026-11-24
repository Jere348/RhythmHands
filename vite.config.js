import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist-renderer',
    assetsDir: 'bundle',
    emptyOutDir: true,
    target: 'esnext',
  },
});
