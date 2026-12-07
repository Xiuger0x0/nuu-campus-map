// 本機開發用的 TDX 轉送：金鑰只留在本機（根目錄 .env.local，已被 .gitignore 排除），不送進前端。
// 網站沒有部署；正式上線時須改由伺服器端提供同樣的 /api/bus-live，否則前端自動退回只顯示表定時間。
import { readFileSync, existsSync } from 'node:fs';

const TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const ETA_URL = route =>
  `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity/${encodeURIComponent(route)}?%24format=JSON`;
// 只轉送校內的站：八甲校區1、八甲校區2，以及二坪山的「聯合大學」站（ADR-043）
const CAMPUS_STOP = /^(八甲校區|聯合大學$)/;
const CACHE_MS = 20_000;

function readEnv(envFile) {
  const env = { TDX_CLIENT_ID: process.env.TDX_CLIENT_ID, TDX_CLIENT_SECRET: process.env.TDX_CLIENT_SECRET };
  if ((!env.TDX_CLIENT_ID || !env.TDX_CLIENT_SECRET) && existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(TDX_CLIENT_ID|TDX_CLIENT_SECRET)\s*=\s*"?([^"\s]+)"?\s*$/.exec(line);
      if (m) env[m[1]] ??= m[2];
    }
  }
  return env.TDX_CLIENT_ID && env.TDX_CLIENT_SECRET ? env : null;
}

/** 把 TDX 的預估到站資料整理成前端需要的最小欄位 */
export function simplifyEta(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter(r => CAMPUS_STOP.test(r?.StopName?.Zh_tw ?? ''))
    .map(r => ({
      stop: r.StopName.Zh_tw,
      stopUID: r.StopUID ?? null,
      sequence: r.StopSequence ?? null,
      direction: r.Direction ?? null,
      subRoute: r.SubRouteName?.Zh_tw ?? null,
      plate: r.PlateNumb && r.PlateNumb !== '-1' ? r.PlateNumb : null,
      etaSeconds: typeof r.EstimateTime === 'number' ? r.EstimateTime : null,
      status: typeof r.StopStatus === 'number' ? r.StopStatus : null,
      nextBusTime: r.NextBusTime ?? null,
      updated: r.SrcUpdateTime ?? r.UpdateTime ?? null,
    }))
    .sort((a, b) => (a.direction ?? 9) - (b.direction ?? 9) || (a.sequence ?? 0) - (b.sequence ?? 0));
}

export function tdxProxy({ envFile = new URL('../.env.local', import.meta.url) } = {}) {
  let token = null,
    tokenUntil = 0;
  const cache = new Map();
  async function getToken(env) {
    if (token && Date.now() < tokenUntil) return token;
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: env.TDX_CLIENT_ID,
        client_secret: env.TDX_CLIENT_SECRET,
      }),
    });
    if (!res.ok) throw new Error('token ' + res.status);
    const json = await res.json();
    token = json.access_token;
    tokenUntil = Date.now() + Math.max(60, (json.expires_in ?? 3600) - 120) * 1000;
    return token;
  }
  return {
    name: 'nuu-tdx-proxy',
    configureServer(server) {
      server.middlewares.use('/api/bus-live', async (req, res) => {
        const send = (status, body) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(body));
        };
        const route = new URL(req.url ?? '', 'http://local').searchParams.get('route') ?? '5815';
        if (!/^\d{3,5}$/.test(route)) return send(400, { ok: false, reason: 'bad-route' });
        const env = readEnv(envFile);
        if (!env) return send(200, { ok: false, reason: 'no-key' });
        const hit = cache.get(route);
        if (hit && Date.now() - hit.at < CACHE_MS) return send(200, hit.body);
        try {
          const r = await fetch(ETA_URL(route), {
            headers: { authorization: `Bearer ${await getToken(env)}`, 'accept-encoding': 'gzip' },
          });
          if (r.status === 401) token = null;
          if (!r.ok) return send(200, { ok: false, reason: 'tdx-' + r.status });
          const body = {
            ok: true,
            route,
            source: 'TDX 運輸資料流通服務',
            fetchedAt: new Date().toISOString(),
            stops: simplifyEta(await r.json()),
          };
          cache.set(route, { at: Date.now(), body });
          send(200, body);
        } catch (error) {
          send(200, { ok: false, reason: 'tdx-unreachable' });
          server.config.logger.warn(`[tdx] ${error.message}`);
        }
      });
    },
  };
}
