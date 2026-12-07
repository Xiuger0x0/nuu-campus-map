import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { pathToFileURL } from 'node:url';

// 一次性、明確列舉的遷移：只有使用者確認的 A1 同棟三區；不以名稱或代碼猜其他群組。
export function normalizeDirectoryV2(data) {
  if (data.schemaVersion === 2) return structuredClone(data);
  const sectionRefs = ['BJ-A1a', 'BJ-A1b', 'BJ-A1c'];
  const sections = sectionRefs.map(ref => {
    const entry = data.buildings.find(b => b.ref === ref);
    if (!entry) throw new Error(`缺少遷移來源 ${ref}`);
    return {
      ...entry,
      kind: 'building_section',
      name: null,
      buildingRef: 'BJ-A1',
      sectionCode: { 'BJ-A1a': 'a', 'BJ-A1b': 'b', 'BJ-A1c': 'c' }[ref],
    };
  });
  if (data.buildings.some(b => b.ref === 'BJ-A1')) throw new Error('父建築 ref 已存在，請先複核。');
  const buildings = data.buildings
    .filter(b => !sectionRefs.includes(b.ref))
    .map(b => ({
      ...b,
      kind: 'building',
      name: b.name.endsWith(` ${b.code}`) ? b.name.slice(0, -(b.code.length + 1)) : b.name,
    }));
  buildings.unshift({
    ref: 'BJ-A1',
    campus: 'bajia',
    code: 'A1',
    name: '理工學院一館',
    kind: 'building',
    cat: 'teaching',
    floors: [],
    keywords: [],
  });
  // 以下位置明載於啟動包，只做結構化，不新增座標或靠房號推算樓層。
  const confirmedLocations = {
    'BJ-STORE-1': { environment: 'indoor', buildingRef: 'BJ-A1', sectionRef: 'BJ-A1a', floor: '1F' },
    'BJ-HEALTH-1': { environment: 'indoor', buildingRef: 'BJ-A1', sectionRef: 'BJ-A1a', floor: '3F' },
    'BJ-NURSE-1': { environment: 'indoor', buildingRef: 'BJ-A1', floor: '7F', roomCode: 'A1-711' },
    'BJ-ATM-A1c': { environment: 'indoor', buildingRef: 'BJ-A1', sectionRef: 'BJ-A1c', floor: '1F' },
  };
  const normalized = {
    ...data,
    schemaVersion: 2,
    meta: {
      ...data.meta,
      version: 'directory-v2',
      normalizedDate: '2026-09-16',
      normalizationNote: 'A1 同棟三區依使用者確認；其他名錄的實體棟別待複核。',
    },
    buildings,
    sections,
    facilities: data.facilities.map(f => ({ ...f, location: confirmedLocations[f.ref] ?? { environment: 'unknown' } })),
  };
  return normalized;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = new URL('../data/floors.json', import.meta.url);
  const source = await readFile(path, 'utf8');
  const data = JSON.parse(source);
  if (data.schemaVersion === 2) {
    console.log('資料已為 v2，不重複遷移。');
  } else {
    const normalized = normalizeDirectoryV2(data);
    // 不覆蓋既有歷史快照；驗證後才更新單一事實來源。
    const { validateDirectory } = await import('./data-core.mjs');
    const errors = validateDirectory(normalized);
    if (errors.length) throw new Error(errors.join('\n'));
    await copyFile(path, new URL('../data/bootstrap/floors-v1.json', import.meta.url), constants.COPYFILE_EXCL);
    await writeFile(path, JSON.stringify(normalized, null, 2) + '\n');
    console.log('已遷移 A1 父建築與三分區，保留舊 ref、來源代碼與全部樓層明細。');
  }
}
