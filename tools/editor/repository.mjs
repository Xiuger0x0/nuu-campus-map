import { readFile, writeFile, mkdir, rename, unlink, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { validateDirectory, validateServices, validateBindings, inspectBootstrap } from '../data-core.mjs';

import { validateIllustration } from '../illustration-core.mjs';
import { validateNamesEn } from '../names-en-core.mjs';
import { validatePhotos } from '../photos-core.mjs';
import { validateTimetable } from '../timetable-core.mjs';
import { validateClassrooms } from '../classrooms-core.mjs';

export { validateClassrooms };

// illustrationErping：二坪山插畫定位（ADR-043），與八甲 illustration 一樣只能改定位點
// 2026-11-23 起也維護：英文名稱、實景照片清單、兩校區班車時刻、教室代碼（皆為選填檔，缺檔時不顯示對應功能）
const files = { directory: 'floors.json', services: 'admin-services.json', bindings: 'bindings.json', illustration: 'illustration.json', illustrationErping: 'illustration-erping.json',
  namesEn: 'names-en.json', photos: 'photos.json', timetable: 'bus-timetable.json', timetableErping: 'bus-timetable-erping.json', classrooms: 'classrooms.json' };
const OPTIONAL = new Set(['illustration', 'illustrationErping', 'namesEn', 'photos', 'timetable', 'timetableErping', 'classrooms']);
const TIMETABLES = [['timetable', 'bajia', '八甲'], ['timetableErping', 'erping', '二坪山']];
const EXTRA = ['namesEn', 'photos', 'timetable', 'timetableErping', 'classrooms'];
// 2026-11-23 起工作台以唯讀檢視為主，2026-12 擴充開放設施（含停車場）新增／編修／刪除；
// 建築、分區、業務詞、英文名稱、班車時刻、教室代碼仍由 AI／資料流程更新。createRepository 以 editable 限制可寫範圍。
export const MANUAL_EDITABLE = ['directory.facilities', 'illustration', 'illustrationErping', 'photos'];
const SAFE_REF = /^(BJ|EP)-[A-Za-z0-9-]+$/;
const isSafeHttpUrl = value => {
  try { const parsed = new URL(value); return parsed.protocol === 'http:' || parsed.protocol === 'https:'; }
  catch { return false; }
};
// 鍵順序無關的穩定序列化：避免屬性排列差異誤判為變更或誤擋儲存
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(item => (item === undefined ? null : canonicalize(item)));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}
export const stableEqual = (a, b) => JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
const fileLabels = { directory: '名錄（建築、分區、設施）', services: '業務搜尋詞', bindings: 'OSM 幾何綁定', namesEn: '英文名稱', timetable: '八甲班車時刻', timetableErping: '二坪山班車時刻', classrooms: '教室代碼' };
const ILLUSTRATIONS = [['illustration', 'bajia', ''], ['illustrationErping', 'erping', '二坪山']];
// bindings.json 為疊加正本；不存在時以空疊加為基準，直到第一次寫入才建立檔案。
const DEFAULT_BINDINGS = JSON.stringify({ schemaVersion: 1, bindings: [], points: [] }, null, 2) + '\n';
const hash = text => createHash('sha256').update(text).digest('hex');
export function validateBundle(bundle, crs) {
  try {
    const errors = validateDirectory(bundle.directory);
    for (const facility of bundle.directory?.facilities ?? []) {
      if (typeof facility.ref !== 'string' || !SAFE_REF.test(facility.ref)) errors.push(`設施識別碼格式不合法（僅限英數與連字號）：${facility.ref}`);
      if (facility.source !== undefined && facility.source !== '' && (typeof facility.source !== 'string' || !isSafeHttpUrl(facility.source))) {
        errors.push(`設施資料來源須為 http:// 或 https:// 網址：${facility.ref}`);
      }
    }
    if (errors.length) return errors;
    const serviceErrors = validateServices(bundle.directory, bundle.services);
    if (serviceErrors.length) return serviceErrors;
    return bundle.bindings === undefined ? [] : validateBindings(bundle.directory, bundle.bindings, crs);
  } catch { return ['資料結構不完整，無法儲存。']; }
}

// 以穩定鍵對齊記錄；差異只包含真的有變更的欄位，不受 JSON 排版與屬性順序影響。
export function diffBundle(before, after) {
  const changes = [];
  for (const collection of ['buildings', 'sections', 'facilities']) {
    const left = new Map(before.directory[collection].map(row => [row.ref, row]));
    const right = new Map(after.directory[collection].map(row => [row.ref, row]));
    for (const ref of new Set([...left.keys(), ...right.keys()])) {
      const a = left.get(ref), b = right.get(ref);
      if (!a || !b) { changes.push({ ref, field: !a ? '新增記錄' : '移除記錄', before: a ?? null, after: b ?? null }); continue; }
      for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!stableEqual(a[field], b[field])) changes.push({ ref, field, before: a[field] ?? null, after: b[field] ?? null });
      }
    }
  }
  if (!stableEqual(before.services, after.services)) changes.push({ ref: '業務搜尋', field: 'services', before: before.services.services, after: after.services.services });
  // 幾何綁定以 osmId 對齊、座標以 ref+用途對齊；缺 bindings 時視為空疊加。
  const beforeB = before.bindings ?? { bindings: [], points: [] }, afterB = after.bindings ?? { bindings: [], points: [] };
  const bLeft = new Map((beforeB.bindings ?? []).map(row => [row.osmId, row])), bRight = new Map((afterB.bindings ?? []).map(row => [row.osmId, row]));
  for (const osmId of new Set([...bLeft.keys(), ...bRight.keys()])) {
    const a = bLeft.get(osmId), b = bRight.get(osmId);
    if (!stableEqual(a, b)) changes.push({ ref: `綁定 ${osmId}`, field: '幾何綁定', before: a ?? null, after: b ?? null });
  }
  const pKey = row => `${row.ref}/${row.purpose}`;
  const pLeft = new Map((beforeB.points ?? []).map(row => [pKey(row), row])), pRight = new Map((afterB.points ?? []).map(row => [pKey(row), row]));
  for (const key of new Set([...pLeft.keys(), ...pRight.keys()])) {
    const a = pLeft.get(key), b = pRight.get(key);
    if (!stableEqual(a, b)) changes.push({ ref: `座標 ${key}`, field: '服務點座標', before: a ?? null, after: b ?? null });
  }
  for (const [key, , prefix] of ILLUSTRATIONS) {
    const oldAnchors = before[key]?.anchors ?? [];
    const newAnchors = after[key]?.anchors ?? oldAnchors;
    for (const ref of new Set([...oldAnchors, ...newAnchors].map(anchor => anchor.ref))) {
      const a = oldAnchors.find(anchor => anchor.ref === ref);
      const b = newAnchors.find(anchor => anchor.ref === ref);
      if (!stableEqual(a, b)) changes.push({ ref, field: `${prefix}插畫氣泡定位`, before: a ?? null, after: b ?? null });
    }
    const oldMarks = before[key]?.landmarks ?? [], newMarks = after[key]?.landmarks ?? oldMarks;
    for (const mark of newMarks) {
      const old = oldMarks.find(row => row.id === mark.id);
      if (old && (old.x !== mark.x || old.y !== mark.y)) changes.push({ ref: `地標 ${mark.name}`, field: `${prefix}插畫地標定位`, before: { x: old.x, y: old.y }, after: { x: mark.x, y: mark.y } });
      if (old && (old.name !== mark.name || (old.nameEn ?? '') !== (mark.nameEn ?? ''))) changes.push({ ref: `地標 ${old.name}`, field: `${prefix}地標名稱`, before: { name: old.name, nameEn: old.nameEn ?? '' }, after: { name: mark.name, nameEn: mark.nameEn ?? '' } });
    }
  }
  // 英文名稱、照片：以 ref 對齊
  for (const [key, list, field] of [['namesEn', 'names', '英文名稱'], ['photos', 'photos', '實景照片']]) {
    const left = new Map((before[key]?.[list] ?? []).map(row => [row.ref, row])), right = new Map((after[key]?.[list] ?? before[key]?.[list] ?? []).map(row => [row.ref, row]));
    for (const ref of new Set([...left.keys(), ...right.keys()])) {
      const a = left.get(ref), b = right.get(ref);
      if (!stableEqual(a, b)) changes.push({ ref, field, before: a ?? null, after: b ?? null });
    }
  }
  // 班車時刻：版本資訊逐欄、班次以「時間＋班別＋目的地」對齊
  for (const [key, , name] of TIMETABLES) {
    const a = before[key], b = after[key];
    if (!a || !b || stableEqual(a, b)) continue;
    for (const field of ['title', 'term', 'version', 'source', 'sourceFile', 'sourceUpdated', 'transcribed', 'notes']) {
      if (!stableEqual(a[field], b[field])) changes.push({ ref: `${name}班車時刻`, field, before: a[field] ?? null, after: b[field] ?? null });
    }
    // 同一時間同一班別出現多次時以序號區分；改目的地或經由視為「班次內容」變更
    const keyed = list => { const seen = new Map(); return new Map(list.map(d => { const k = `${d.time} ${d.kind}`; const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return [`${k} #${n}`, d]; })); };
    const left = keyed(a.departures), right = keyed(b.departures);
    for (const k of new Set([...left.keys(), ...right.keys()])) {
      const x = left.get(k), y = right.get(k);
      // 差異以班別名稱呈現（不是內部代碼）
      const show = (table, d) => d ? { time: d.time, line: table.kinds[d.kind]?.name ?? d.kind, to: d.to, ...(d.via ? { via: d.via } : {}), ...(d.note ? { note: d.note } : {}) } : null;
      if (!stableEqual(x, y)) changes.push({ ref: `${name}班車時刻`, field: x && y ? '班次內容' : x ? '刪除班次' : '新增班次', before: show(a, x), after: show(b, y) });
    }
  }
  // 教室代碼：依建築代碼
  if (before.classrooms && after.classrooms && !stableEqual(before.classrooms, after.classrooms)) {
    if (!stableEqual(before.classrooms.courseList, after.classrooms.courseList)) changes.push({ ref: '教室代碼', field: '開課表來源', before: before.classrooms.courseList, after: after.classrooms.courseList });
    for (const code of new Set([...Object.keys(before.classrooms.rooms), ...Object.keys(after.classrooms.rooms)])) {
      const x = before.classrooms.rooms[code], y = after.classrooms.rooms[code];
      if (!stableEqual(x, y)) changes.push({ ref: `教室 ${code}`, field: '教室代碼', before: x ?? null, after: y ?? null });
    }
  }
  return changes;
}

export function createRepository(root, { afterSave = async () => {}, beforeWrite = async () => {}, editable = 'all' } = {}) {
  const historyDir = join(root, '.local', 'data-editor');
  const pendingPath = join(historyDir, 'pending.json');
  let queue = Promise.resolve();
  const exclusive = action => { const task = queue.then(action); queue = task.catch(() => {}); return task; };
  const crsPromise = readFile(join(root, 'data', 'crs.json'), 'utf8').then(text => JSON.parse(text)).catch(() => null);
  const readClassicIllustration = () => readFile(join(root, 'data', 'illustration-classic.json'), 'utf8').then(text => JSON.parse(text)).catch(() => null);
  const read = async () => {
    const raw = {};
    for (const [key, filename] of Object.entries(files)) {
      try { raw[key] = await readFile(join(root, 'data', filename), 'utf8'); }
      catch (error) { if (error.code === 'ENOENT' && key === 'bindings') raw[key] = DEFAULT_BINDINGS; else if (error.code !== 'ENOENT' || !OPTIONAL.has(key)) throw error; }
    }
    const parsed = Object.fromEntries([...OPTIONAL].map(key => [key, raw[key] && JSON.parse(raw[key])]));
    return { directory: JSON.parse(raw.directory), services: JSON.parse(raw.services), bindings: JSON.parse(raw.bindings), ...parsed, revision: hash(JSON.stringify(raw)), raw };
  };
  const atomicWrite = async (filename, text) => {
    const temporary = `${filename}.${randomUUID()}.tmp`;
    try { await writeFile(temporary, text, 'utf8'); await rename(temporary, filename); }
    finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  };
  // 只還原日誌記載過的檔案，兼容尚未含 bindings 的舊日誌。
  const restore = async raw => { for (const key of Object.keys(raw)) await atomicWrite(join(root, 'data', files[key]), raw[key]); };
  const recover = async () => {
    let journal;
    try { journal = JSON.parse(await readFile(pendingPath, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
    // 如果有其他編輯器介入，不自動覆蓋外部內容。
    const current = await read();
    if (Object.keys(journal.before).some(key => current.raw[key] !== journal.before[key] && current.raw[key] !== journal.after[key])) throw new Error('未完成的儲存與外部變更衝突，請先檢查 .local/data-editor/pending.json；未覆蓋任何檔案。');
    await restore(journal.before);
    await unlink(pendingPath);
  };
  const history = async () => {
    await mkdir(historyDir, { recursive: true });
    const names = (await readdir(historyDir)).filter(name => /^\d{13}-[a-f0-9-]+\.json$/.test(name)).sort().reverse();
    return Promise.all(names.slice(0, 30).map(async name => {
      const entry = JSON.parse(await readFile(join(historyDir, name), 'utf8'));
      return { id: name, date: entry.date, note: entry.note, count: entry.changes.length, status: entry.status ?? 'prepared' };
    }));
  };
  const snapshot = async () => { const { raw, ...value } = await read(); return { ...value, history: await history() }; };
  const review = async bundle => {
    const current = await read();
    if (bundle.revision !== current.revision) throw Object.assign(new Error('正本已被其他操作修改。請先匯出草稿，再重新載入正本比對；本次未覆蓋檔案。'), { status: 409 });
    const errors = validateBundle(bundle, await crsPromise);
    // 限制可寫正本時（工作台），僅放行授權範圍；其餘檔案或未授權集合有任何變更都擋下
    if (editable !== 'all') {
      const canEditFacilities = editable.includes('directory.facilities');
      const currentFacRefs = new Set((current.directory?.facilities ?? []).map(f => f.ref));
      const nextFacRefs = new Set((bundle.directory?.facilities ?? []).map(f => f.ref));
      const deletedFacRefs = new Set([...currentFacRefs].filter(ref => !nextFacRefs.has(ref)));
      for (const key of Object.keys(files)) {
        if (editable.includes(key) || bundle[key] === undefined || !current[key]) continue;
        if (key === 'directory' && canEditFacilities) {
          if (!stableEqual(bundle.directory?.buildings, current.directory.buildings) ||
              !stableEqual(bundle.directory?.sections, current.directory.sections)) {
            errors.push('工作台只開放設施管理、插畫定位與實景照片；建築與分區名錄請由 AI 或資料流程更新（改 data/floors.json 後執行 pnpm run check）。');
          }
          continue;
        }
        // 刪除既有設施時，允許同步移除 names-en.json 或 bindings.points 中對應已刪設施的孤立列；其餘任何變更一律擋下
        if (key === 'namesEn' && canEditFacilities && deletedFacRefs.size > 0) {
          const expectedNames = (current.namesEn.names ?? []).filter(row => !deletedFacRefs.has(row.ref));
          const expected = { ...current.namesEn, names: expectedNames };
          if (stableEqual(bundle.namesEn, expected)) continue;
        }
        if (key === 'bindings' && canEditFacilities && deletedFacRefs.size > 0) {
          const expectedPoints = (current.bindings.points ?? []).filter(row => !deletedFacRefs.has(row.ref));
          const expected = { ...current.bindings, points: expectedPoints };
          if (stableEqual(bundle.bindings, expected)) continue;
        }
        if (!stableEqual(bundle[key], current[key])) {
          errors.push(`工作台只開放設施管理、插畫定位與實景照片；${fileLabels[key] ?? files[key]}請由 AI 或資料流程更新（改 data/${files[key]} 後執行 pnpm run check）。`);
        }
      }
    }
    // 維護器不允許順手改寫來源註記或其他未呈現的頂層資料。
    for (const key of new Set([...Object.keys(current.directory), ...Object.keys(bundle.directory ?? {})])) {
      if (!['buildings', 'sections', 'facilities'].includes(key) && !stableEqual(current.directory[key], bundle.directory[key])) errors.push(`來源欄位 ${key} 不可由此工具修改。`);
    }
    for (const key of new Set([...Object.keys(current.services), ...Object.keys(bundle.services ?? {})])) {
      if (key !== 'services' && !stableEqual(current.services[key], bundle.services[key])) errors.push(`業務來源欄位 ${key} 不可由此工具修改。`);
    }
    for (const [key, campus] of ILLUSTRATIONS) {
      if (!current[key]) continue;
      const illustration = bundle[key] ?? current[key];
      const { anchors, landmarks = [], ...metadata } = illustration;
      const { anchors: previousAnchors, landmarks: previousLandmarks = [], ...previousMetadata } = current[key];
      if (!stableEqual(metadata, previousMetadata)) errors.push('只能修改插畫定位點。');
      // 地標以 id 對齊：可調整位置與中英文名稱；增刪地標或改寫種類、來源、證據仍須改原始資料
      const stripMutable = ({ x, y, name, nameEn, ...rest }) => rest;
      const prevById = new Map(previousLandmarks.map(row => [row.id, row]));
      const nextById = new Map(landmarks.map(row => [row.id, row]));
      const sameLandmarkSet =
        landmarks.length === previousLandmarks.length &&
        nextById.size === prevById.size &&
        [...prevById.entries()].every(([id, prev]) => nextById.has(id) && stableEqual(stripMutable(nextById.get(id)), stripMutable(prev)));
      if (!sameLandmarkSet) errors.push('地標只能調整位置與名稱，種類與來源請改原始資料。');
      for (const mark of landmarks) if (typeof mark.name !== 'string' || !mark.name.trim() || (mark.nameEn !== undefined && /[㐀-鿿]/.test(mark.nameEn))) errors.push('地標名稱空白或英文名含中文：' + mark.id);
      errors.push(...validateIllustration(bundle.directory, illustration, campus));
    }
    // 與 prepare-data.mjs 對齊：若存在經典插畫概念稿，先確認名錄變更不破壞其參照
    const classicIllustration = await readClassicIllustration();
    if (classicIllustration) errors.push(...validateIllustration(bundle.directory, classicIllustration, 'bajia'));
    // 英文名稱、照片、班車時刻、教室代碼：檔頭說明不可改，內容以共用驗證器檢查（與 data:prepare 相同）
    for (const key of EXTRA) {
      if (!current[key] || !bundle[key]) continue;
      if (current[key].note !== bundle[key].note || current[key].schemaVersion !== bundle[key].schemaVersion) errors.push(`${files[key]} 的說明欄不可由此工具修改。`);
    }
    if (current.namesEn && bundle.namesEn) errors.push(...validateNamesEn(bundle.directory, bundle.namesEn));
    if (current.photos && bundle.photos) errors.push(...validatePhotos(bundle.directory, bundle.photos, new URL(pathToFileURL(join(root, 'app', 'public')).href + '/')));
    for (const [key, campus] of TIMETABLES) {
      if (!current[key] || !bundle[key]) continue;
      const a = current[key], b = bundle[key];
      // 班別定義、只能下車站、基準站屬於路線結構，不在表單修改
      for (const field of ['kinds', 'alightOnly', 'baseStop']) if (!stableEqual(a[field], b[field])) errors.push(`班車時刻的 ${field} 不可由此工具修改。`);
      errors.push(...validateTimetable(bundle.directory, b, campus));
      // 班次有變更時須更新轉錄日期，留下核對紀錄
      if (!stableEqual(a.departures, b.departures) && a.transcribed === b.transcribed) errors.push(`${files[key]}：班次有變更，請更新「轉錄／核對日期」。`);
    }
    if (current.classrooms && bundle.classrooms) {
      errors.push(...validateClassrooms(bundle.directory, bundle.classrooms));
      for (const key of Object.keys({ ...current.classrooms, ...bundle.classrooms })) if (!['rooms', 'courseList'].includes(key) && !stableEqual(current.classrooms[key], bundle.classrooms[key])) errors.push(`教室代碼的 ${key} 不可由此工具修改。`);
    }
    const changes = errors.length ? [] : diffBundle(current, bundle);
    const total = current.directory.buildings.length + current.directory.sections.length + current.directory.facilities.length;
    if (changes.filter(change => change.field === '移除記錄').length > total * .2) errors.push('單次移除超過 20% 名錄，請分批確認來源與影響；本機工具不接受大量覆蓋。');
    return { errors, changes };
  };
  return {
    initialize: () => exclusive(recover),
    snapshot: () => exclusive(snapshot),
    // 唯讀幾何參照：讀凍結 OSM + 目前疊加綁定，供介面挑選要綁定的建物輪廓與盤點進度。
    geometry: () => exclusive(async () => {
      const crs = await crsPromise;
      if (!crs) return { buildings: [], unbound: [], readyForCutover: false, bindingCounts: { total: 0, confirmed: 0, provisional: 0 }, pointCounts: { total: 0, confirmed: 0 } };
      const { directory, bindings } = await read();
      const { audit } = await inspectBootstrap(directory, crs, bindings);
      return { buildings: audit.review, unbound: audit.unboundDirectoryRefs, readyForCutover: audit.readyForCutover, bindingCounts: audit.bindings, pointCounts: audit.points };
    }),
    review: bundle => exclusive(() => review(bundle)),
    historyDraft: id => exclusive(async () => {
      if (!/^\d{13}-[a-f0-9-]+\.json$/.test(id)) throw new Error('備份代碼不合法');
      const item = JSON.parse(await readFile(join(historyDir, id), 'utf8'));
      const current = await snapshot();
      return { ...current, directory: JSON.parse(item.before.directory), services: JSON.parse(item.before.services), illustration: item.before.illustration ? JSON.parse(item.before.illustration) : current.illustration,
        illustrationErping: item.before.illustrationErping ? JSON.parse(item.before.illustrationErping) : current.illustrationErping,
        ...Object.fromEntries(EXTRA.map(key => [key, item.before[key] ? JSON.parse(item.before[key]) : current[key]])) };
    }),
    save: bundle => exclusive(async () => {
      await recover();
      const reviewResult = await review(bundle);
      if (reviewResult.errors.length) throw Object.assign(new Error(reviewResult.errors.join('\n')), { status: 422 });
      if (!reviewResult.changes.length) return { ...await snapshot(), message: '沒有需要儲存的變更。' };
      if (typeof bundle.note !== 'string' || !bundle.note.trim()) throw new Error('請填寫變更原因或來源。');
      const current = await read();
      if (current.revision !== bundle.revision) throw Object.assign(new Error('正本在檢查後已被修改，請重新載入比對。'), { status: 409 });
      const after = Object.fromEntries(Object.keys(current.raw).map(key => [key, bundle[key] === undefined || stableEqual(bundle[key], current[key]) ? current.raw[key] : JSON.stringify(bundle[key], null, 2) + '\n']));
      const entry = { date: new Date().toISOString(), note: bundle.note.trim().slice(0, 1000), changes: reviewResult.changes, before: current.raw, after, status: 'prepared' };
      await mkdir(historyDir, { recursive: true });
      const backupPath = join(historyDir, `${Date.now()}-${randomUUID()}.json`);
      await writeFile(backupPath, JSON.stringify(entry, null, 2));
      await atomicWrite(pendingPath, JSON.stringify(entry));
      try {
        for (const [key, filename] of Object.entries(files)) {
          if (!(key in after) || after[key] === current.raw[key]) continue;
          await beforeWrite(key);
          await atomicWrite(join(root, 'data', filename), after[key]);
        }
        await unlink(pendingPath);
      } catch (error) {
        await restore(current.raw);
        await unlink(pendingPath);
        await atomicWrite(backupPath, JSON.stringify({ ...entry, status: 'rolled-back' }, null, 2));
        throw error;
      }
      let message = '已儲存正本並保留備份。';
      try { await atomicWrite(backupPath, JSON.stringify({ ...entry, status: 'saved' }, null, 2)); }
      catch { message += '備份狀態標記未更新，但原始備份已保留。'; }
      try { await afterSave(); message += '預覽資料已重新產生，重新整理導覽頁即可查看。'; }
      catch (error) {
        const detail = String(error?.stderr || error?.message || '').trim().split('\n')[0];
        message += detail ? `但預覽資料重建失敗（${detail}），請執行 pnpm run data:prepare 查看完整原因。` : '但預覽資料重建失敗，請執行 pnpm run data:prepare 查看原因。';
      }
      return { ...await snapshot(), message };
    }),
  };
}
