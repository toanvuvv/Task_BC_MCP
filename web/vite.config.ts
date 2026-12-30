import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const api = `http://127.0.0.1:${process.env.PORT ?? 4600}`;
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: { port: 5180, proxy: { '/api': api, '/mcp': api } },
});
