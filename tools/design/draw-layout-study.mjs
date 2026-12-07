import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { XMLValidator } from 'fast-xml-parser';

// 比例檢查底稿：幾何來自既有資料流程，不手繪/猜測座標，不加入樓高或量體。
const input = new URL('../../app/public/data/reference-map.json', import.meta.url);
const raw = fs.readFileSync(input);
const map = JSON.parse(raw);
const esc = v => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const center = f => {
  const xs = f.points.map(p => p[0]),
    ys = f.points.map(p => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const focusFeatures = map.features.filter(
  f => f.kind === 'building' || (f.kind === 'water' && f.shape === 'polygon') || f.kind === 'leisure',
);
const coords = focusFeatures.flatMap(f => f.points);
const frame = [
  Math.min(...coords.map(p => p[0])) - 70,
  Math.min(...coords.map(p => p[1])) - 65,
  Math.max(...coords.map(p => p[0])) + 75,
  Math.max(...coords.map(p => p[1])) + 65,
];
const matrices = { plan: [1, 0, 0, 1], oblique: [1, 0.1, -0.2, 1.12] };
const transform = (p, m) => [m[0] * p[0] + m[2] * p[1], m[1] * p[0] + m[3] * p[1]];
for (const m of Object.values(matrices)) {
  const det = m[0] * m[3] - m[1] * m[2];
  assert.ok(det > 0);
  // 全部頂點可逆：全區同一變換，不作逐棟位移；保留線段連接與多邊形拓樸。
  for (const p of map.features.flatMap(f => f.points)) {
    const [x, y] = transform(p, m);
    assert.ok(Math.abs((m[3] * x - m[2] * y) / det - p[0]) < 1e-8);
    assert.ok(Math.abs((-m[1] * x + m[0] * y) / det - p[1]) < 1e-8);
  }
}
const landmarkIds = [
  'way/501394399',
  'way/760918366',
  'way/760918368',
  'way/1557507775',
  'way/1557507776',
  'way/501394403',
  'way/1557507774',
  'way/760918360',
  'way/1431455384',
  'way/1431455385',
  'way/760918362',
  'way/501394408',
  'way/760918363',
  'way/501394411',
  'way/1557566318',
  'way/1557566314',
  'way/1557566316',
  'way/1557566312',
];
const marks = landmarkIds.map((id, i) => {
  const f = map.features.find(f => f.id === id);
  assert.ok(f, id);
  return { number: i + 1, id, name: f.name, ref: f.ref ?? null, status: f.refStatus ?? 'unbound', point: center(f) };
});
const order = { boundary: 0, water: 1, leisure: 2, parking: 3, road: 4, building: 5 };
let out = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1680" viewBox="0 0 1800 1680"><rect width="1800" height="1680" fill="#f6f7f3"/><g font-family="Microsoft JhengHei, Noto Sans TC, sans-serif" fill="#253d35"><text x="48" y="57" font-size="32" font-weight="700">八甲校區｜位置與比例草稿 01</text><text x="48" y="92" font-size="18" fill="#65766c">先核對占地、間距與道路關係；尚未繪製建築立面、樓高或坡地。</text>`;
function panel(x, y, width, height, m, label) {
  const corners = [
    [frame[0], frame[1]],
    [frame[2], frame[1]],
    [frame[2], frame[3]],
    [frame[0], frame[3]],
  ].map(p => transform(p, m));
  const minX = Math.min(...corners.map(p => p[0])),
    minY = Math.min(...corners.map(p => p[1]));
  const worldW = Math.max(...corners.map(p => p[0])) - minX,
    worldH = Math.max(...corners.map(p => p[1])) - minY;
  const scale = Math.min((width - 50) / worldW, (height - 100) / worldH);
  const ox = x + (width - worldW * scale) / 2 - minX * scale,
    oy = y + 60 + (height - 80 - worldH * scale) / 2 - minY * scale;
  const project = p => {
    const q = transform(p, m);
    return [q[0] * scale + ox, q[1] * scale + oy];
  };
  const pts = ps =>
    ps
      .map(p =>
        project(p)
          .map(v => v.toFixed(2))
          .join(','),
      )
      .join(' ');
  out += `<defs><clipPath id="clip-${label}"><rect x="${x + 1}" y="${y + 50}" width="${width - 2}" height="${height - 51}" rx="12"/></clipPath></defs><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="14" fill="#fff" stroke="#ccd6cc"/><text x="${x + 20}" y="${y + 33}" font-size="20" font-weight="700">${label === 'plan' ? 'A｜原比例平面・北向上' : 'B｜傾斜＋縱深拉長・同一幾何'}</text><g clip-path="url(#clip-${label})">`;
  // 100m 地面格網跟著同一變換，不加立體表現。
  for (let xx = Math.ceil(frame[0] / 100) * 100; xx <= frame[2]; xx += 100)
    out += `<polyline points="${pts([
      [xx, frame[1]],
      [xx, frame[3]],
    ])}" fill="none" stroke="#e9eee7" stroke-width="1"/>`;
  for (let yy = Math.ceil(frame[1] / 100) * 100; yy <= frame[3]; yy += 100)
    out += `<polyline points="${pts([
      [frame[0], yy],
      [frame[2], yy],
    ])}" fill="none" stroke="#e9eee7" stroke-width="1"/>`;
  for (const f of [...map.features].sort((a, b) => order[a.kind] - order[b.kind])) {
    if (f.kind === 'boundary') continue;
    const fill = { building: '#dedbd1', water: '#c5dde0', leisure: '#dce5cb', parking: '#ebebe5', road: 'none' }[
      f.kind
    ];
    const stroke =
      f.kind === 'road' ? '#c6cec5' : f.kind === 'water' ? '#81aeb8' : f.kind === 'building' ? '#72796d' : '#b4c29e';
    out += `<${f.shape === 'line' ? 'polyline' : 'polygon'} points="${pts(f.points)}" fill="${f.shape === 'line' ? 'none' : fill}" stroke="${stroke}" stroke-width="${f.kind === 'road' ? (label === 'plan' ? 2 : 3) : f.kind === 'building' ? 1.5 : 1.2}" stroke-linejoin="round" ${f.refStatus === 'provisional' ? 'stroke-dasharray="5 3"' : ''}><title>${esc(f.name || f.id)}${f.ref ? ' / ' + esc(f.ref) : ''}</title></${f.shape === 'line' ? 'polyline' : 'polygon'}>`;
  }
  for (const mark of marks) {
    const [px, py] = project(mark.point);
    const r = label === 'plan' ? 9 : 12;
    out += `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${r}" fill="${mark.ref ? '#396855' : '#64767c'}" stroke="white" stroke-width="1.4"/><text x="${px.toFixed(2)}" y="${(py + 4).toFixed(2)}" text-anchor="middle" font-size="${label === 'plan' ? 10 : 12}" font-weight="700" fill="white">${mark.number}</text>`;
  }
  const north = project([frame[2] - 45, frame[1] + 90]);
  out += `<path d="M ${north[0]} ${north[1] + 35} l ${m[2] * -40 * scale} ${m[3] * -40 * scale}" stroke="#396855" stroke-width="3"/><text x="${north[0] - 6}" y="${north[1] - 17}" font-size="15" font-weight="700">N</text>`;
  if (label === 'plan')
    out += `<path d="M ${x + 28} ${y + height - 28} h ${100 * scale}" stroke="#344c40" stroke-width="4"/><text x="${x + 28}" y="${y + height - 40}" font-size="13">100 m（來源平面）</text>`;
  out += '</g>';
  return { scale, ox, oy, matrix: m };
}
const a = panel(48, 130, 550, 680, matrices.plan, 'plan');
const b = panel(628, 130, 1124, 1380, matrices.oblique, 'oblique');
out += `<text x="50" y="860" font-size="21" font-weight="700">核對索引</text><text x="50" y="888" font-size="14" fill="#65766c">編號僅供本張草稿比對，不是新 ref 或正式標籤。</text>`;
marks.forEach((mark, i) => {
  const yy = 925 + i * 28;
  out += `<text x="54" y="${yy}" font-size="16" fill="${mark.ref ? '#315f4d' : '#61717a'}">${String(mark.number).padStart(2, '0')}　${esc(mark.name || mark.id)}${mark.ref ? '　＊' : ''}</text>`;
});
out += `<text x="48" y="1472" font-size="14" fill="#65766c">＊ 現有暫定 ref 綁定；其餘名稱來自 OSM，未推定名錄對應。</text><text x="48" y="1548" font-size="17">右圖是全區一致的平面仿射構圖，非精確比例尺；沒有逐棟搬動、放大或縮小。</text><text x="48" y="1580" font-size="17">格網對應來源平面的 100 m 間隔；整體位置仍以左圖與來源幾何核對，非測量成果。</text><text x="48" y="1621" font-size="15" fill="#65766c">© OpenStreetMap contributors｜凍結 bootstrap 衍生資料・2026-10-19 草稿・未核實位置不可作導航。</text></g></svg>`;
assert.equal(XMLValidator.validate(out), true);
const output = new URL('../../docs/design/layout-study-01.svg', import.meta.url);
fs.writeFileSync(output, out);
fs.writeFileSync(
  new URL('../../docs/design/layout-study-01.json', import.meta.url),
  JSON.stringify(
    {
      source: 'app/public/data/reference-map.json',
      sha256: crypto.createHash('sha256').update(raw).digest('hex'),
      sourceCRS: 'EPSG:3826 campus offset; north=-Z',
      frame,
      matrices,
      panels: { plan: a, oblique: b },
      markers: marks,
      notes: [
        'All source feature points transformed globally, invertibility checked to 1e-8 m.',
        'No per-building relocation, no generated elevation or geometry binding.',
        'Right panel is anisotropic composition, not a distance-measurement map.',
      ],
    },
    null,
    2,
  ) + '\n',
);
console.log('PASS：原始頂點皆可逆（誤差 < 1e-8m），未逐棟位移；SVG 結構合法。已輸出 ' + output.pathname);
