import { defineConfig } from 'vite';

const dresserPort = Number(process.env.LEVELDRESSER_PORT || 4400);

export default defineConfig({
  base: './',
  server: {
    port: 5174,
    open: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${dresserPort}`,
        changeOrigin: true,
      },
      '/ws': {
        target: `ws://127.0.0.1:${dresserPort}`,
        ws: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
        },
      },
    },
  },
});
