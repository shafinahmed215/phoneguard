import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      './libsodium.mjs': path.resolve(__dirname, 'node_modules/libsodium-wrappers/node_modules/libsodium/dist/modules-esm/libsodium.mjs')
    }
  },
  // libsodium-wrappers' ESM build imports a sibling './libsodium.mjs' that esbuild's
  // dep-optimizer cannot resolve (aliases don't apply to relative ids there).
  // Excluding it lets Vite's own resolver + the alias above handle it at runtime.
  optimizeDeps: {
    exclude: ['libsodium-wrappers', 'libsodium']
  },
  server: {
    port: 3000,
    proxy: {
      '/v1': {
        target: 'http://localhost:4000',
        changeOrigin: true
      },
      '/socket.io': {
        target: 'http://localhost:4000',
        ws: true
      }
    }
  }
});
