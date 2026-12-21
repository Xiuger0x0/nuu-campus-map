import { existsSync } from 'node:fs';
import { readJson, validateDirectory, validateServices, validateBindings, inspectBootstrap } from './data-core.mjs';
import { validateIllustration } from './illustration-core.mjs';
import { validateNamesEn } from './names-en-core.mjs';
import { validatePhotos } from './photos-core.mjs';
import { validateClassrooms } from './classrooms-core.mjs';

const data = await readJson('data/floors.json');
const errors = [
  ...validateDirectory(data),
  ...validateServices(data, await readJson('data/admin-services.json')),
  ...validateNamesEn(data, await readJson('data/names-en.json')),
  ...validatePhotos(data, await readJson('data/photos.json'), new URL('../app/public/', import.meta.url)),
  ...validateClassrooms(data, await readJson('data/classrooms.json')),
];
if (errors.length) throw new Error(errors.join('\n'));
const illustrationErrors = [
  ...validateIllustration(data, await readJson('data/illustration.json'), 'bajia'),
  ...(existsSync(new URL('../data/illustration-erping.json', import.meta.url))
    ? validateIllustration(data, await readJson('data/illustration-erping.json'), 'erping')
    : []),
];
if (illustrationErrors.length) throw new Error(illustrationErrors.join('\n'));
console.log('PASS：雙校區名錄、英文名、照片與插畫草稿資料引用有效；熱區不作地理定位。');
if (!process.argv.includes('--release')) process.exit(0);
const crs = await readJson('data/crs.json');
const bindings = await readJson('data/bindings.json');
const legacyErrors = validateBindings(data, bindings, crs);
if (legacyErrors.length) throw new Error(legacyErrors.join('\n'));
const { audit } = await inspectBootstrap(data, crs, bindings);
console.log('PASS：名錄 ref 唯一、校區一致、欄位合法；OSM 建物封閉且節點齊全；本地綁定/座標結構合法。');
console.log(`綁定：${audit.bindings.confirmed} 核實／${audit.bindings.provisional} 暫定；座標：${audit.points.confirmed} 核實／${audit.points.total} 已設。`);
console.log(`PENDING：${audit.unboundDirectoryRefs.length} 個八甲名錄 ref 尚無已核實綁定/座標；cutover ${audit.readyForCutover ? '就緒' : '未通過'}。`);
if (process.argv.includes('--release') && !audit.readyForCutover) {
  console.error('BLOCK：正式圖釘/發布資料驗收未通過，不可視為已完成 cutover。');
  process.exitCode = 1;
}

// 概念插畫與草稿熱區不可通過正式發布驗收。
if (process.argv.includes('--release')) { console.error('BLOCK：插畫及熱區尚未核實；舊幾何綁定／總樓層缺口亦保留。'); process.exitCode = 1; }
