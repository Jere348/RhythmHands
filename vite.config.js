import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import Icons from 'unplugin-icons/vite';

export default defineConfig({
  plugins: [svelte(), Icons({ compiler: 'svelte' })],
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist-renderer',
    assetsDir: 'bundle',
    emptyOutDir: true,
    target: 'esnext',
  },
  worker: { format: 'iife' },
});
