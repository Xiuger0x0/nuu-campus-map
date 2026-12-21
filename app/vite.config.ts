import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
// @ts-expect-error 本機工具為 .mjs，無型別宣告
import { tdxProxy } from '../tools/tdx-proxy.mjs';
// @ts-expect-error 本機工作台外掛為 .mjs，僅開發伺服器啟用
import { localEditorPlugin } from '../tools/editor/dev-plugin.mjs';

const workspaceRoot = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ command }) => ({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  // 依 Vite command（serve / build）靜態決定，不受 shell NODE_ENV 影響，確保 build 必定移除後台入口
  define: {
    __LOCAL_ADMIN_ENABLED__: JSON.stringify(command === 'serve'),
  },
  // 5815 即時動態轉送與 /admin 維護工作台皆僅於本機 dev server 啟用，不進入 build / preview
  plugins: [tdxProxy(), localEditorPlugin({ mountPath: '/admin' })],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { host: '127.0.0.1', port: 4517, strictPort: true, fs: { allow: [workspaceRoot] } },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
}));
