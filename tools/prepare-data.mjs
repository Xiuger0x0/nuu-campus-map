import { mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { readJson, validateDirectory, validateServices } from './data-core.mjs';
import { validateIllustration } from './illustration-core.mjs';
import { validateNamesEn, applyNamesEn, unitNamesEn } from './names-en-core.mjs';
import { validatePhotos } from './photos-core.mjs';
import { validateTimetable } from './timetable-core.mjs';
import { validateClassrooms } from './classrooms-core.mjs';

const data = await readJson('data/floors.json');
const services = await readJson('data/admin-services.json');
const illustration = await readJson('data/illustration.json');
const classicIllustration = await readJson('data/illustration-classic.json');
const namesEn = await readJson('data/names-en.json');
const photos = await readJson('data/photos.json');
const timetable = await readJson('data/bus-timetable.json');
const erpingTimetable = await readJson('data/bus-timetable-erping.json');
const classrooms = await readJson('data/classrooms.json');
// 二坪山插畫（ADR-043）：底圖到位前可以沒有，網站二坪地圖模式會停用
const erpingIllustration = existsSync(new URL('../data/illustration-erping.json', import.meta.url)) ? await readJson('data/illustration-erping.json') : null;
const errors = [...validateDirectory(data), ...validateServices(data, services), ...validateIllustration(data, illustration), ...validateIllustration(data, classicIllustration), ...validateNamesEn(data, namesEn), ...validatePhotos(data, photos, new URL('../app/public/', import.meta.url)), ...validateTimetable(data, timetable), ...validateTimetable(data, erpingTimetable, 'erping'), ...validateClassrooms(data, classrooms),
  ...(erpingIllustration ? validateIllustration(data, erpingIllustration, 'erping') : [])];
if (errors.length) throw new Error(errors.join('\n'));
const output = new URL('../app/public/data/', import.meta.url);
await mkdir(output, { recursive: true });
// 僅白名單公開資料；不把 bootstrap 原始 XML、文件或 OSM 編輯者資訊複製至網站。
// 八甲與二坪山（ADR-043）都輸出；前端依校區篩選。
const publishedDirectory = { ...data, campuses: { bajia: data.campuses.bajia, erping: data.campuses.erping },
  buildings: applyNamesEn(data.buildings, namesEn),
  sections: applyNamesEn(data.sections, namesEn),
  facilities: applyNamesEn(data.facilities, namesEn),
  // 單位英文名（英文介面的樓層清單用）
  unitNamesEn: unitNamesEn(namesEn),
};
await writeFile(new URL('floors.json', output), JSON.stringify(publishedDirectory, null, 2) + '\n');

const publishedRefs = new Set([...publishedDirectory.buildings, ...publishedDirectory.sections].map(row => row.ref));
await writeFile(new URL('admin-services.json', output), JSON.stringify({ ...services, services: services.services.filter(row => publishedRefs.has(row.ref)) }, null, 2) + '\n');
await writeFile(new URL('illustration.json', output), JSON.stringify(illustration, null, 2) + '\n');
if (erpingIllustration) await writeFile(new URL('illustration-erping.json', output), JSON.stringify(erpingIllustration, null, 2) + '\n');
else await rm(new URL('illustration-erping.json', output), { force: true });
await writeFile(new URL('photos.json', output), JSON.stringify(photos, null, 2) + '\n');
await writeFile(new URL('bus-timetable.json', output), JSON.stringify(timetable, null, 2) + '\n');
await writeFile(new URL('bus-timetable-erping.json', output), JSON.stringify(erpingTimetable, null, 2) + '\n');
// 舊 OSM 衍生資料只留於本機歷史正本，不進新網站。
for (const stale of ['reference-map.json', 'crs.json']) await rm(new URL(stale, output), { force: true });
// 清除舊版衍生場景；2D 資料準備不再生成模型。
await rm(new URL('scene-preview.json', output), { force: true });
console.log('八甲與二坪山名錄資料已備妥；本次不讀取或生成 OSM 幾何。');
