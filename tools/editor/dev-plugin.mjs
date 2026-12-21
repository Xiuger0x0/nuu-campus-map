import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRepository, MANUAL_EDITABLE } from './repository.mjs';

const defaultRoot = fileURLToPath(new URL('../../', import.meta.url));
const editorDir = fileURLToPath(new URL('.', import.meta.url));
const editorIndexPath = fileURLToPath(new URL('./index.html', import.meta.url));
const editorMainFsUrl = '/@fs/' + fileURLToPath(new URL('./src/main.tsx', import.meta.url)).replace(/\\/g, '/').replace(/^\/+/, '');

const SAFE_REF = /^(BJ|EP)-[A-Za-z0-9-]{1,60}$/;
const normalizeHost = value => String(value ?? '').trim().toLowerCase().replace(/:(80|443)$/, '');

function isAllowedRequest(req, strictHost) {
  const host = req.headers?.host;
  if (!host) return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  if (strictHost) {
    if (host !== strictHost) return false;
    if (req.headers.origin && req.headers.origin !== `http://${strictHost}`) return false;
    return true;
  }
  if (req.headers.origin) {
    try {
      const originHost = normalizeHost(new URL(req.headers.origin).host);
      const reqHost = normalizeHost(host);
      const forwardedHost = normalizeHost(String(req.headers['x-forwarded-host'] ?? '').split(',')[0]);
      if (originHost !== reqHost && (!forwardedHost || originHost !== forwardedHost)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * 本機維護工作台 middleware（僅開發伺服器使用，不包含於正式 build）。
 * - 處理 `/__editor/*` API（插畫定位、照片上傳與預覽、草稿檢查、儲存與還原）
 * - 若設定 `mountPath`（例如 `/admin`），同時掛載工作台頁面與 `/editor` 轉址
 */
export function createEditorMiddleware(options = {}) {
  const root = options.root ?? defaultRoot;
  const strictHost = options.strictHost ?? null;
  const mountPath = options.mountPath ? options.mountPath.replace(/\/+$/, '') : null;
  const aliasPaths = options.aliasPaths ?? (mountPath === '/admin' ? ['/editor'] : []);
  const token = options.token ?? randomBytes(32).toString('hex');
  const transformHtml = options.transformHtml ?? (async (_url, html) => html);

  // 工作台只能寫插畫定位與照片清單；其他正本由 AI／資料流程更新
  const repository = options.repository ?? createRepository(root, {
    editable: MANUAL_EDITABLE,
    afterSave: () => promisify(execFile)(process.execPath, ['tools/prepare-data.mjs'], { cwd: root, windowsHide: true }),
  });

  let initialized = null;
  const ensureReady = () => (initialized ??= repository.initialize());

  async function middleware(req, res, next) {
    const rawUrl = req.url ?? '/';
    const [pathname, search = ''] = rawUrl.split('?');

    // 可選：別名路徑（如 /editor → /admin）導向主要後台路徑
    if (mountPath && req.method === 'GET' && aliasPaths.some(alias => pathname === alias || pathname === `${alias}/`)) {
      res.statusCode = 302;
      res.setHeader('Location', `${mountPath}${search ? `?${search}` : ''}`);
      res.setHeader('Cache-Control', 'no-store');
      return res.end();
    }

    // 可選：在前台開發伺服器掛載工作台入口頁（例：/admin）
    if (mountPath && req.method === 'GET' && (pathname === mountPath || pathname === `${mountPath}/`)) {
      try {
        await ensureReady();
        const template = await readFile(editorIndexPath, 'utf8');
        const rewritten = template.replace(
          'src="/src/main.tsx"',
          `src="${editorMainFsUrl}"`,
        );
        const html = await transformHtml(rawUrl, rewritten);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(html);
      } catch (error) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.end(error instanceof Error ? error.message : '無法載入本機工作台。');
      }
    }

    if (!pathname?.startsWith('/__editor/')) return next();

    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };

    // 限同源操作與本次啟動 token；拒絕 cross-site 與任意路徑寫入。
    if (!isAllowedRequest(req, strictHost)) {
      return send(403, { error: '只接受本機維護工具的同源操作。' });
    }

    try {
      await ensureReady();
      if (req.method === 'GET' && pathname === '/__editor/illustration-image') {
        // ?campus=erping 取二坪山插畫，其餘為八甲
        const snap = await repository.snapshot();
        const illustration = new URL(rawUrl, 'http://local').searchParams.get('campus') === 'erping' ? snap.illustrationErping : snap.illustration;
        if (!/^assets\/[a-z0-9-]+\.(png|webp)$/.test(illustration?.image ?? '')) return send(404, { error: '找不到插畫。' });
        const image = await readFile(new URL('../../app/public/' + illustration.image, import.meta.url));
        res.setHeader('Content-Type', illustration.image.endsWith('.png') ? 'image/png' : 'image/webp');
        return res.end(image);
      }
      // 照片縮圖：只讀 app/public/assets/photos/ 底下的圖檔
      if (req.method === 'GET' && pathname === '/__editor/photo') {
        const image = new URL(rawUrl, 'http://local').searchParams.get('path') ?? '';
        if (!/^assets\/photos\/[a-z0-9-]+\.(webp|jpg|jpeg|png)$/.test(image)) return send(404, { error: '照片路徑不合法。' });
        const data = await readFile(new URL('../../app/public/' + image, import.meta.url)).catch(() => null);
        if (!data) return send(404, { error: '找不到照片檔。' });
        res.setHeader('Content-Type', image.endsWith('.png') ? 'image/png' : image.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(data);
      }
      if (req.method === 'GET' && pathname === '/__editor/snapshot') return send(200, { ...await repository.snapshot(), token });
      if (req.method === 'GET' && pathname === '/__editor/geometry') return send(200, await repository.geometry());
      if (req.method !== 'POST' || req.headers['x-editor-token'] !== token || !req.headers['content-type']?.startsWith('application/json')) {
        return send(403, { error: '維護工作階段失效，請重新開啟工具。' });
      }
      let text = '';
      // 照片上傳以 base64 傳入，上限放寬到約 6 MB（圖檔本身 4 MB 內）
      const limit = pathname === '/__editor/photo-upload' ? 6_000_000 : 2_000_000;
      for await (const chunk of req) {
        text += chunk;
        if (Buffer.byteLength(text) > limit) throw new Error(`資料超過 ${Math.round(limit / 1e6)} MB 上限。`);
      }
      const body = JSON.parse(text);
      if (pathname === '/__editor/photo-upload') {
        // 圖檔直接存進 app/public/assets/photos/，檔名＝地點代碼＋時間，不覆蓋既有檔案；照片清單的登記仍走草稿→檢查→儲存
        // 允許既有 ref 與符合嚴格白名單格式的新建草稿設施 ref（存檔時仍由 validatePhotos 驗證 ref 存在）
        const snap = await repository.snapshot();
        const refs = new Set([...snap.directory.buildings, ...snap.directory.sections, ...snap.directory.facilities].map(row => row.ref));
        if (typeof body.ref !== 'string' || (!refs.has(body.ref) && !SAFE_REF.test(body.ref))) throw new Error('地點代碼格式不合法。');
        const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(body.dataUrl ?? '');
        if (!m) throw new Error('只接受 JPG、PNG 或 WebP 圖檔。');
        const data = Buffer.from(m[2], 'base64');
        if (data.length > 4_000_000) throw new Error('圖檔超過 4 MB，請先縮小（建議寬 800px 以內）。');
        const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
        const image = `assets/photos/${body.ref.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-${stamp}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
        const target = new URL('../../app/public/' + image, import.meta.url);
        if (await access(target).then(() => true, () => false)) throw new Error('同名檔案已存在，請稍後再試。');
        await mkdir(new URL('../../app/public/assets/photos/', import.meta.url), { recursive: true });
        await writeFile(target, data);
        return send(200, { image });
      }
      if (pathname === '/__editor/review') return send(200, await repository.review(body));
      if (pathname === '/__editor/save') return send(200, await repository.save(body));
      if (pathname === '/__editor/history') return send(200, await repository.historyDraft(body.id));
      return send(404, { error: '沒有此操作。' });
    } catch (error) {
      send(error.status ?? 400, { error: error.message });
    }
  }

  return { middleware, ensureReady, token, editorDir };
}

/** Vite 開發專用外掛（apply: 'serve'，絕不進入 vite build 或 vite preview）。 */
export function localEditorPlugin(options = {}) {
  return {
    name: 'local-data-maintenance',
    apply: 'serve',
    async configureServer(server) {
      const { middleware, ensureReady } = createEditorMiddleware({
        ...options,
        transformHtml: (url, html) => server.transformIndexHtml(url, html),
      });
      await ensureReady();
      server.middlewares.use(middleware);
    },
  };
}
