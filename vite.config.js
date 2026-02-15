import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        'blackhole-v1': resolve(__dirname, 'blackhole-v1.html'),
        'blackhole-v2': resolve(__dirname, 'blackhole-v2.html'),
        'rubiks-cube': resolve(__dirname, 'rubiks-cube.html'),
      },
    },
  },
});
