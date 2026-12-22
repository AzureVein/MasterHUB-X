import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  clearScreen: false,
  server: {
    strictPort: true,
    host: '127.0.0.1',
    port: 1420,
    watch: {
      // Cargo writes and locks generated DLLs inside the workspace target folder.
      // Vite must not watch Rust build artifacts.
      ignored: ['**/target/**', '**/src-tauri/target/**'],
    },
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: { target: ['es2022', 'chrome100', 'safari15'] },
});
