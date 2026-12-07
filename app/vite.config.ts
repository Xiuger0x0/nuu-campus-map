import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import optimizeLocales from '@react-aria/optimize-locales-plugin';
import tailwindcss from '@tailwindcss/vite';
// @ts-expect-error 本機工具為 .mjs，無型別宣告
import { tdxProxy } from '../tools/tdx-proxy.mjs';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  // 5815 即時動態：只在本機開發伺服器轉送 TDX，金鑰留在根目錄 .env.local
  // React Aria 內建約 30 種語言的提示字串；只留介面有的繁中與英文
  plugins: [tdxProxy(), tailwindcss(), optimizeLocales.vite({ locales: ['zh-TW', 'en-US'] })],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { host: '127.0.0.1', port: 4517, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
});
