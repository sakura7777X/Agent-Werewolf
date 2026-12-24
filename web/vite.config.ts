import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: dir('.'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@shared': dir('../src'), '@': dir('./src') } },
  build: { outDir: dir('./dist'), emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
