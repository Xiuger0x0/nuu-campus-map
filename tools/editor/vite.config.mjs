import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRepository, MANUAL_EDITABLE } from './repository.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const token = randomBytes(32).toString('hex');
const origin = 'http://127.0.0.1:5174';
// 工作台只能寫插畫定位與照片清單；其他正本由 AI／資料流程更新
const repository = createRepository(root, {
  editable: MANUAL_EDITABLE,
  afterSave: () => promisify(execFile)(process.execPath, ['tools/prepare-data.mjs'], { cwd: root, windowsHide: true }),
});
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,
  server: { host: '127.0.0.1', port: 5174, strictPort: true, cors: false },
  plugins: [
    {
      name: 'local-data-maintenance',
      async configureServer(server) {
        await repository.initialize();
        server.middlewares.use(async (req, res, next) => {
          const path = req.url?.split('?')[0];
          if (!path?.startsWith('/__editor/')) return next();
          const send = (status, body) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(body));
          };
          // 限固定 loopback Host、同源請求與本次啟動 token；不接受任意路徑寫入。
          if (
            req.headers.host !== '127.0.0.1:5174' ||
            (req.headers.origin && req.headers.origin !== origin) ||
            req.headers['sec-fetch-site'] === 'cross-site'
          )
            return send(403, { error: '只接受本機維護工具的同源操作。' });
          try {
            if (req.method === 'GET' && path === '/__editor/illustration-image') {
              // ?campus=erping 取二坪山插畫，其餘為八甲
              const snap = await repository.snapshot();
              const illustration =
                new URL(req.url, 'http://local').searchParams.get('campus') === 'erping'
                  ? snap.illustrationErping
                  : snap.illustration;
              if (!/^assets\/[a-z0-9-]+\.(png|webp)$/.test(illustration?.image ?? ''))
                return send(404, { error: '找不到插畫。' });
              const image = await readFile(new URL('../../app/public/' + illustration.image, import.meta.url));
              res.setHeader('Content-Type', illustration.image.endsWith('.png') ? 'image/png' : 'image/webp');
              return res.end(image);
            }
            // 照片縮圖：只讀 app/public/assets/photos/ 底下的圖檔
            if (req.method === 'GET' && path === '/__editor/photo') {
              const image = new URL(req.url, 'http://local').searchParams.get('path') ?? '';
              if (!/^assets\/photos\/[a-z0-9-]+\.(webp|jpg|jpeg|png)$/.test(image))
                return send(404, { error: '照片路徑不合法。' });
              const data = await readFile(new URL('../../app/public/' + image, import.meta.url)).catch(() => null);
              if (!data) return send(404, { error: '找不到照片檔。' });
              res.setHeader(
                'Content-Type',
                image.endsWith('.png') ? 'image/png' : image.endsWith('.webp') ? 'image/webp' : 'image/jpeg',
              );
              res.setHeader('Cache-Control', 'no-store');
              return res.end(data);
            }
            if (req.method === 'GET' && path === '/__editor/snapshot')
              return send(200, { ...(await repository.snapshot()), token });
            if (req.method === 'GET' && path === '/__editor/geometry') return send(200, await repository.geometry());
            if (
              req.method !== 'POST' ||
              req.headers['x-editor-token'] !== token ||
              !req.headers['content-type']?.startsWith('application/json')
            )
              return send(403, { error: '維護工作階段失效，請重新開啟工具。' });
            let text = '';
            // 照片上傳以 base64 傳入，上限放寬到約 6 MB（圖檔本身 4 MB 內）
            const limit = path === '/__editor/photo-upload' ? 6_000_000 : 2_000_000;
            for await (const chunk of req) {
              text += chunk;
              if (Buffer.byteLength(text) > limit) throw new Error(`資料超過 ${Math.round(limit / 1e6)} MB 上限。`);
            }
            const body = JSON.parse(text);
            if (path === '/__editor/photo-upload') {
              // 圖檔直接存進 app/public/assets/photos/，檔名＝地點代碼＋時間，不覆蓋既有檔案；照片清單的登記仍走草稿→檢查→儲存
              const snap = await repository.snapshot();
              const refs = new Set(
                [...snap.directory.buildings, ...snap.directory.sections, ...snap.directory.facilities].map(
                  row => row.ref,
                ),
              );
              if (typeof body.ref !== 'string' || !refs.has(body.ref)) throw new Error('地點代碼不存在。');
              const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(body.dataUrl ?? '');
              if (!m) throw new Error('只接受 JPG、PNG 或 WebP 圖檔。');
              const data = Buffer.from(m[2], 'base64');
              if (data.length > 4_000_000) throw new Error('圖檔超過 4 MB，請先縮小（建議寬 800px 以內）。');
              const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
              const image = `assets/photos/${body.ref.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-${stamp}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
              const target = new URL('../../app/public/' + image, import.meta.url);
              if (
                await access(target).then(
                  () => true,
                  () => false,
                )
              )
                throw new Error('同名檔案已存在，請稍後再試。');
              await mkdir(new URL('../../app/public/assets/photos/', import.meta.url), { recursive: true });
              await writeFile(target, data);
              return send(200, { image });
            }
            if (path === '/__editor/review') return send(200, await repository.review(body));
            if (path === '/__editor/save') return send(200, await repository.save(body));
            if (path === '/__editor/history') return send(200, await repository.historyDraft(body.id));
            return send(404, { error: '沒有此操作。' });
          } catch (error) {
            send(error.status ?? 400, { error: error.message });
          }
        });
      },
      // 這是本機工具，不提供可發布的 build。
      buildStart() {
        if (this.meta.watchMode === false && process.argv.includes('build'))
          throw new Error('維護工具只支援 pnpm run data:edit，不可發布。');
      },
    },
  ],
});
