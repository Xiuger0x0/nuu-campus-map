import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { localEditorPlugin } from './dev-plugin.mjs';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,
  server: { host: '127.0.0.1', port: 5174, strictPort: true, cors: false },
  plugins: [
    localEditorPlugin({ strictHost: '127.0.0.1:5174' }),
    {
      name: 'local-data-maintenance-build-guard',
      // 這是本機工具，不提供可發布的 build。
      buildStart() {
        if (this.meta.watchMode === false && process.argv.includes('build')) {
          throw new Error('維護工具只支援 pnpm run data:edit，不可發布。');
        }
      },
    },
  ],
});
