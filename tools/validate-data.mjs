import { readJson, validateDirectory, validateServices, validateBindings, inspectBootstrap } from './data-core.mjs';

import { validateIllustration, illustrationReleaseAudit } from './illustration-core.mjs';

const data = await readJson('data/floors.json');
const errors = [...validateDirectory(data), ...validateServices(data, await readJson('data/admin-services.json'))];
if (errors.length) throw new Error(errors.join('\n'));
const illustrations = {
  bajia: await readJson('data/illustration.json'),
  erping: await readJson('data/illustration-erping.json'),
};
const illustrationErrors = Object.entries(illustrations).flatMap(([campus, art]) =>
  validateIllustration(data, art, campus).map(e => `${campus}：${e}`),
);
if (illustrationErrors.length) throw new Error(illustrationErrors.join('\n'));
console.log('PASS：名錄與兩校區插畫資料引用有效；熱區只是插畫上的位置，不作地理定位。');
if (!process.argv.includes('--release')) process.exit(0);

// 正式發布閘門（ADR-047，純 2D）：兩校區都要定稿底圖、每個熱區與地標經人工確認、每棟建築都有熱區。
const names = { bajia: '八甲', erping: '二坪山' };
let ready = true;
for (const [campus, art] of Object.entries(illustrations)) {
  const audit = illustrationReleaseAudit(data, art, campus);
  ready &&= audit.ready;
  console.log(
    `${audit.ready ? 'PASS' : 'BLOCK'}：${names[campus]}——底圖${audit.final ? '定稿' : '仍為概念稿'}；` +
      `熱區與地標已確認 ${audit.confirmed}／${audit.hotspots}；` +
      (audit.missingBuildings.length ? `缺熱區的建築：${audit.missingBuildings.join('、')}` : '每棟建築都有熱區'),
  );
}

// 舊 OSM 幾何綁定：只檢查格式並列出現況，純 2D 網站不使用，不阻擋發布。
const crs = await readJson('data/crs.json');
const bindings = await readJson('data/bindings.json');
const legacyErrors = validateBindings(data, bindings, crs);
if (legacyErrors.length) throw new Error(legacyErrors.join('\n'));
const { audit } = await inspectBootstrap(data, crs, bindings);
console.log(
  `參考（不阻擋）：舊 OSM 綁定 ${audit.bindings.confirmed} 核實／${audit.bindings.provisional} 暫定，` +
    `${audit.unboundDirectoryRefs.length} 個八甲 ref 無核實綁定；純 2D 網站不使用這些幾何。`,
);

if (!ready) {
  console.error('BLOCK：正式發布條件未達成；GitHub Pages 只作預覽。');
  process.exitCode = 1;
}
