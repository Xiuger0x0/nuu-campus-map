import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRepository, validateBundle, diffBundle, MANUAL_EDITABLE } from '../tools/editor/repository.mjs';
import { moveUnit, convertToSection, promoteToBuilding } from '../tools/editor/src/model.ts';
import { normalizeDirectoryV2 } from '../tools/migrate-directory-v2.mjs';
import { readJson } from '../tools/data-core.mjs';

const fixture = {
  directory: normalizeDirectoryV2(await readJson('data/bootstrap/floors-v1.json')),
  services: { services: [{ ref: 'BJ-I1', floor: '4F', unit: '營繕組', keywords: ['冷氣壞了'] }] },
};
async function setup(options) {
  const root = await mkdtemp(join(tmpdir(), 'nuu-editor-test-'));
  await mkdir(join(root, 'data'));
  await writeFile(join(root, 'data/floors.json'), JSON.stringify(fixture.directory));
  await writeFile(join(root, 'data/admin-services.json'), JSON.stringify(fixture.services));
  await writeFile(join(root, 'data/crs.json'), JSON.stringify(await readJson('data/crs.json')));
  const repository = createRepository(root, options);
  await repository.initialize();
  return { root, repository };
}
test('名錄搬遷同步業務詞，維持來源名稱與兩校區資料', () => {
  const bundle = structuredClone(fixture);
  const beforeErping = bundle.directory.buildings.filter(b => b.campus === 'erping');
  assert.deepEqual(moveUnit(bundle, 'BJ-I1', '4F', '營繕組', 'BJ-A1b', '6F'), { services: 1, facilities: 0 });
  assert.deepEqual(bundle.services.services[0], { ref: 'BJ-A1b', floor: '6F', unit: '營繕組', keywords: ['冷氣壞了'] });
  assert.deepEqual(validateBundle(bundle), []);
  assert.deepEqual(
    bundle.directory.buildings.filter(b => b.campus === 'erping'),
    beforeErping,
  );
});
test('搬遷只更新明確相符的設施，不從整棟位置猜子區，跨校區不允許', () => {
  const bundle = structuredClone(fixture);
  assert.deepEqual(moveUnit(bundle, 'BJ-A1a', '3F', '健康中心', 'BJ-A1b', '5F'), { services: 0, facilities: 1 });
  assert.equal(bundle.directory.facilities.find(f => f.ref === 'BJ-HEALTH-1').location.sectionRef, 'BJ-A1b');
  assert.deepEqual(validateBundle(bundle), []);
  const source = bundle.directory.sections.find(s => s.ref === 'BJ-A1a');
  const nurse = structuredClone(bundle.directory.facilities.find(f => f.ref === 'BJ-NURSE-1'));
  moveUnit(bundle, source.ref, '7F', '哺乳室（A1-711 室）', 'BJ-A1b', '7F');
  assert.deepEqual(
    bundle.directory.facilities.find(f => f.ref === nurse.ref),
    nurse,
  );
  assert.throws(
    () =>
      moveUnit(bundle, 'BJ-I1', '4F', '營繕組', bundle.directory.buildings.find(b => b.campus === 'erping').ref, '1F'),
    /跨校區/,
  );
});
test('儲存拒絕孤兒關聯、保留正本；來源 metadata 不可被介面覆蓋', async () => {
  const { repository } = await setup();
  const original = await repository.snapshot();
  const invalid = structuredClone(original);
  invalid.directory.buildings = invalid.directory.buildings.filter(b => b.ref !== 'BJ-A1');
  await assert.rejects(repository.save({ ...invalid, note: '測試刪除' }), /歸屬|父建築/);
  assert.equal((await repository.snapshot()).revision, original.revision);
  const metadata = structuredClone(original);
  metadata.directory.meta.source = 'changed';
  assert.ok((await repository.review(metadata)).errors.some(e => e.includes('來源欄位')));
});
test('儲存有差異、備份及可審閱的還原草稿，不允許舊版本覆蓋', async () => {
  let prepared = 0;
  const { repository } = await setup({
    afterSave: async () => {
      prepared++;
    },
  });
  const original = await repository.snapshot();
  const changed = structuredClone(original);
  changed.directory.buildings[0].name = '測試用名稱';
  const review = await repository.review(changed);
  assert.equal(review.changes.length, 1);
  assert.equal(review.changes[0].field, 'name');
  const saved = await repository.save({ ...changed, note: '測試修改' });
  assert.equal(prepared, 1);
  assert.equal(saved.history.length, 1);
  assert.equal(saved.directory.buildings[0].name, '測試用名稱');
  await assert.rejects(repository.save({ ...original, note: '舊版本' }), /正本已被/);
  const restored = await repository.historyDraft(saved.history[0].id);
  assert.equal(restored.revision, saved.revision);
  assert.deepEqual(restored.directory, original.directory);
  const result = await repository.save({ ...restored, note: '還原測試' });
  assert.deepEqual(result.directory, original.directory);
  assert.equal(result.history.length, 2);
});
test('同時儲存只允許一份基於目前 revision 的草稿成功', async () => {
  const { repository } = await setup();
  const snapshot = await repository.snapshot();
  snapshot.directory.buildings[0].name = '測試同時儲存';
  const results = await Promise.allSettled([
    repository.save({ ...snapshot, note: '甲' }),
    repository.save({ ...snapshot, note: '乙' }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
});
test('第二個檔案寫入失敗時，兩個正本都恢復原始位元內容', async () => {
  const { root, repository } = await setup({
    beforeWrite: async key => {
      if (key === 'services') throw new Error('模擬磁碟寫入失敗');
    },
  });
  const original = await repository.snapshot();
  const raw = await readFile(join(root, 'data/floors.json'), 'utf8');
  const draft = structuredClone(original);
  moveUnit(draft, 'BJ-I1', '4F', '營繕組', 'BJ-A1b', '6F');
  await assert.rejects(repository.save({ ...draft, note: '測試失敗還原' }), /模擬磁碟/);
  assert.equal((await repository.snapshot()).revision, original.revision);
  assert.equal(await readFile(join(root, 'data/floors.json'), 'utf8'), raw);
});
test('重啟可恢復中斷交易；未知外部修改時停止，避免自動覆蓋', async () => {
  const { root, repository } = await setup();
  await repository.snapshot();
  const before = {
    directory: await readFile(join(root, 'data/floors.json'), 'utf8'),
    services: await readFile(join(root, 'data/admin-services.json'), 'utf8'),
  };
  const after = {
    ...before,
    directory: JSON.stringify({ ...fixture.directory, meta: { ...fixture.directory.meta, title: '中斷測試' } }),
  };
  await writeFile(join(root, '.local/data-editor/pending.json'), JSON.stringify({ before, after }));
  await writeFile(join(root, 'data/floors.json'), after.directory);
  await createRepository(root).initialize();
  assert.equal(await readFile(join(root, 'data/floors.json'), 'utf8'), before.directory);
  await writeFile(join(root, '.local/data-editor/pending.json'), JSON.stringify({ before, after }));
  await writeFile(join(root, 'data/floors.json'), before.directory + '\n');
  await assert.rejects(createRepository(root).initialize(), /外部變更衝突/);
  assert.equal(await readFile(join(root, 'data/floors.json'), 'utf8'), before.directory + '\n');
});
test('結構調整：三棟同名建築可正規化為一棟三區，ref/樓層/引用保留且可逆', () => {
  const bundle = structuredClone(fixture);
  const a2a = bundle.directory.buildings.find(row => row.ref === 'BJ-A2a');
  const floors = structuredClone(a2a.floors);
  // 掛一個設施在 A2a，驗證轉換後會改掛父建築＋分區。
  bundle.directory.facilities.push({
    ref: 'BJ-TEST-A2',
    campus: 'bajia',
    type: 'aed',
    name: 'AED 測試',
    near: '二館',
    keywords: [],
    location: { environment: 'indoor', buildingRef: 'BJ-A2a' },
  });
  bundle.directory.buildings.push({
    ref: 'BJ-A2',
    campus: 'bajia',
    code: 'A2',
    name: '理工學院二館',
    kind: 'building',
    cat: 'teaching',
    floors: [],
    keywords: [],
  });
  for (const [ref, sc] of [
    ['BJ-A2a', 'a'],
    ['BJ-A2b', 'b'],
    ['BJ-A2c', 'c'],
  ])
    convertToSection(bundle, ref, 'BJ-A2', sc);
  assert.equal(
    bundle.directory.buildings.find(row => row.ref === 'BJ-A2a'),
    undefined,
  );
  const section = bundle.directory.sections.find(row => row.ref === 'BJ-A2a');
  assert.equal(section.kind, 'building_section');
  assert.equal(section.buildingRef, 'BJ-A2');
  assert.equal(section.sectionCode, 'a');
  assert.equal(section.name, null);
  assert.deepEqual(section.floors, floors);
  const facility = bundle.directory.facilities.find(row => row.ref === 'BJ-TEST-A2');
  assert.equal(facility.location.buildingRef, 'BJ-A2');
  assert.equal(facility.location.sectionRef, 'BJ-A2a');
  assert.deepEqual(validateBundle(bundle), []);
  // 可逆：升回獨立建築
  promoteToBuilding(bundle, 'BJ-A2a', '理工學院二館');
  const back = bundle.directory.buildings.find(row => row.ref === 'BJ-A2a');
  assert.equal(back.kind, 'building');
  assert.equal(back.buildingRef, undefined);
  assert.equal(bundle.directory.facilities.find(row => row.ref === 'BJ-TEST-A2').location.buildingRef, 'BJ-A2a');
});
test('結構調整守衛：有子分區的建築不可直接轉分區、分區代碼不可同棟重複', () => {
  const bundle = structuredClone(fixture);
  assert.throws(() => convertToSection(bundle, 'BJ-A1', 'BJ-A2a', 'x'), /分區/); // A1 底下有 a/b/c
  bundle.directory.buildings.push({
    ref: 'BJ-A2',
    campus: 'bajia',
    code: 'A2',
    name: '理工學院二館',
    kind: 'building',
    cat: 'teaching',
    floors: [],
    keywords: [],
  });
  convertToSection(bundle, 'BJ-A2a', 'BJ-A2', 'a');
  assert.throws(() => convertToSection(bundle, 'BJ-A2b', 'BJ-A2', 'a'), /相同分區代碼/);
});
test('綁定與座標寫入 bindings.json 疊加正本；暫定不放行、進度可盤點', async () => {
  const { root, repository } = await setup();
  const snapshot = await repository.snapshot();
  assert.deepEqual(snapshot.bindings.bindings, []);
  const geometry = await repository.geometry();
  assert.ok(geometry.buildings.length > 0);
  const osmId = geometry.buildings[0].id;
  const draft = structuredClone(snapshot);
  draft.bindings.bindings.push({ osmId, ref: 'BJ-A1', levels: 5, status: 'provisional', source: '' });
  const review = await repository.review(draft);
  assert.ok(review.changes.some(change => change.field === '幾何綁定'));
  const saved = await repository.save({ ...draft, note: '暫定綁定測試' });
  assert.equal(saved.bindings.bindings[0].ref, 'BJ-A1');
  const written = JSON.parse(await readFile(join(root, 'data/bindings.json'), 'utf8'));
  assert.equal(written.bindings[0].osmId, osmId);
  const after = await repository.geometry();
  assert.equal(after.bindingCounts.provisional, 1);
  assert.equal(after.readyForCutover, false);
});
test('已核實綁定缺來源或缺總樓層會被儲存檢查擋下', async () => {
  const { repository } = await setup();
  const snapshot = await repository.snapshot();
  const osmId = (await repository.geometry()).buildings[0].id;
  const noSource = structuredClone(snapshot);
  noSource.bindings.bindings.push({ osmId, ref: 'BJ-A1', levels: 5, status: 'confirmed', source: '' });
  assert.ok((await repository.review(noSource)).errors.some(error => error.includes('來源')));
  const noLevels = structuredClone(snapshot);
  noLevels.bindings.bindings.push({ osmId, ref: 'BJ-A1', status: 'confirmed', source: '總務處' });
  assert.ok((await repository.review(noLevels)).errors.some(error => error.includes('樓層')));
});
test('只變更排版不會出現名錄內容差異，結構毀損不會被接受', () => {
  assert.deepEqual(diffBundle(fixture, JSON.parse(JSON.stringify(fixture))), []);
  assert.ok(validateBundle({ directory: {}, services: {} }).length);
  assert.ok(validateBundle(null).length);
});

test('插畫定位：可存氣泡與地標位置並保留欄位，地標其他欄位不可改', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nuu-editor-illustration-'));
  await mkdir(join(root, 'data'));
  for (const name of ['floors.json', 'admin-services.json', 'illustration.json', 'crs.json'])
    await writeFile(join(root, 'data', name), await readFile(join('data', name), 'utf8'));
  const repository = createRepository(root);
  await repository.initialize();
  const snap = await repository.snapshot();
  const draft = structuredClone(snap);
  const q1 = draft.illustration.anchors.find(a => a.ref === 'BJ-Q1');
  q1.x = 0.761;
  draft.illustration.landmarks[0].y = 0.4;
  const review = await repository.review(draft);
  assert.deepEqual(review.errors, []);
  assert.deepEqual(review.changes.map(c => c.field).sort(), ['插畫地標定位', '插畫氣泡定位']);
  await repository.save({ ...draft, note: '測試：調整氣泡' });
  const saved = JSON.parse(await readFile(join(root, 'data/illustration.json'), 'utf8'));
  assert.equal(saved.anchors.find(a => a.ref === 'BJ-Q1').x, 0.761);
  assert.ok(saved.anchors.find(a => a.ref === 'BJ-Q1').note, '既有說明欄位保留');
  assert.equal(saved.landmarks[0].y, 0.4);
  // 地標名稱可改（2026-11-23 起），種類與來源仍不可改
  const again = structuredClone(await repository.snapshot());
  again.illustration.landmarks[0].name = '北門';
  const renamed = await repository.review(again);
  assert.deepEqual(renamed.errors, []);
  assert.deepEqual(
    renamed.changes.map(c => c.field),
    ['地標名稱'],
  );
  again.illustration.landmarks[0].source = '亂改';
  assert.ok((await repository.review(again)).errors.some(e => e.includes('地標只能調整位置與名稱')));
});

test('英文名稱、照片、班車時刻、教室代碼：可在工作台維護，沿用共用驗證', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nuu-editor-extra-'));
  await mkdir(join(root, 'data'));
  for (const name of [
    'floors.json',
    'admin-services.json',
    'crs.json',
    'names-en.json',
    'photos.json',
    'bus-timetable.json',
    'bus-timetable-erping.json',
    'classrooms.json',
  ])
    await writeFile(join(root, 'data', name), await readFile(join('data', name), 'utf8'));
  // 照片檔需存在才能通過檢查
  const photos = JSON.parse(await readFile('data/photos.json', 'utf8'));
  for (const p of photos.photos) {
    await mkdir(join(root, 'app/public', p.image, '..'), { recursive: true });
    await writeFile(join(root, 'app/public', p.image), '');
  }
  const repository = createRepository(root);
  await repository.initialize();
  const snap = await repository.snapshot();
  // 設施營業時間、資料來源寫回名錄
  const draft = structuredClone(snap);
  draft.directory.facilities.find(f => f.ref === 'BJ-STORE-1').hours = '07:00–22:00';
  // 英文名稱：非校方網址會被擋
  draft.namesEn.names.push({
    ref: 'BJ-G1',
    nameEn: 'General Education Building',
    basis: 'place',
    source: 'https://example.com/x',
    confidence: 'official',
  });
  assert.ok((await repository.review(draft)).errors.some(e => e.includes('校方來源')));
  draft.namesEn.names.at(-1).source = 'https://www.nuu.edu.tw/p/412-1000-1.php?Lang=en';
  // 班車：改班次但沒更新轉錄日期 → 擋
  draft.timetable.departures[0].to = '二坪山校區（測試）';
  assert.ok((await repository.review(draft)).errors.some(e => e.includes('轉錄')));
  draft.timetable.transcribed = '2026-11-23';
  // 班別結構不可改
  const kinds = structuredClone(draft.timetable.kinds);
  draft.timetable.kinds.shuttle.name = '亂改';
  assert.ok((await repository.review(draft)).errors.some(e => e.includes('kinds')));
  draft.timetable.kinds = kinds;
  // 教室代碼：不存在的建築代碼會被擋
  draft.classrooms.rooms.ZZ = ['101'];
  assert.ok((await repository.review(draft)).errors.some(e => e.includes('ZZ')));
  delete draft.classrooms.rooms.ZZ;
  draft.classrooms.rooms.A1 = [...draft.classrooms.rooms.A1, '999'];
  const review = await repository.review(draft);
  assert.deepEqual(review.errors, []);
  assert.deepEqual(
    [...new Set(review.changes.map(c => c.field))].sort(),
    ['hours', 'transcribed', '班次內容', '教室代碼', '英文名稱'].sort(),
  );
  await repository.save({ ...draft, note: '測試：補資料' });
  const saved = JSON.parse(await readFile(join(root, 'data/bus-timetable.json'), 'utf8'));
  assert.equal(saved.departures[0].to, '二坪山校區（測試）');
  assert.equal(
    JSON.parse(await readFile(join(root, 'data/names-en.json'), 'utf8')).names.at(-1).nameEn,
    'General Education Building',
  );
  assert.equal(
    JSON.parse(await readFile(join(root, 'data/floors.json'), 'utf8')).facilities.find(f => f.ref === 'BJ-STORE-1')
      .hours,
    '07:00–22:00',
  );
});

test('二坪山插畫定位（ADR-043）：存到 illustration-erping.json，八甲檔不動，熱區不可指向八甲地點', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nuu-editor-erping-'));
  await mkdir(join(root, 'data'));
  for (const name of [
    'floors.json',
    'admin-services.json',
    'illustration.json',
    'illustration-erping.json',
    'crs.json',
  ])
    await writeFile(join(root, 'data', name), await readFile(join('data', name), 'utf8'));
  const bajiaBefore = await readFile(join(root, 'data/illustration.json'), 'utf8');
  const repository = createRepository(root);
  await repository.initialize();
  const draft = structuredClone(await repository.snapshot());
  draft.illustrationErping.anchors.find(a => a.ref === 'EP-C1').x = 0.45;
  const review = await repository.review(draft);
  assert.deepEqual(review.errors, []);
  assert.deepEqual(
    review.changes.map(c => c.field),
    ['二坪山插畫氣泡定位'],
  );
  await repository.save({ ...draft, note: '測試：調整二坪氣泡' });
  const saved = JSON.parse(await readFile(join(root, 'data/illustration-erping.json'), 'utf8'));
  assert.equal(saved.anchors.find(a => a.ref === 'EP-C1').x, 0.45);
  assert.equal(await readFile(join(root, 'data/illustration.json'), 'utf8'), bajiaBefore, '八甲插畫檔不受影響');
  const wrong = structuredClone(await repository.snapshot());
  wrong.illustrationErping.anchors.push({
    ref: 'BJ-L1',
    x: 0.5,
    y: 0.5,
    status: 'draft',
    source: 'illustration-layout',
  });
  assert.ok((await repository.review(wrong)).errors.some(e => e.includes('BJ-L1')));
});

test('工作台模式（2026-11-23）：只放行插畫定位與照片清單，其他正本的變更一律擋下', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nuu-editor-manual-'));
  await mkdir(join(root, 'data'));
  for (const name of [
    'floors.json',
    'admin-services.json',
    'crs.json',
    'illustration.json',
    'names-en.json',
    'photos.json',
    'bus-timetable.json',
  ])
    await writeFile(join(root, 'data', name), await readFile(join('data', name), 'utf8'));
  const photos = JSON.parse(await readFile('data/photos.json', 'utf8'));
  for (const p of photos.photos) {
    await mkdir(join(root, 'app/public', p.image, '..'), { recursive: true });
    await writeFile(join(root, 'app/public', p.image), '');
  }
  const repository = createRepository(root, { editable: MANUAL_EDITABLE });
  await repository.initialize();
  const snap = await repository.snapshot();
  // 名錄、英文名稱、班車時刻：擋下並說明改走 AI／資料流程
  for (const change of [
    d => {
      d.directory.facilities[0].hours = '測試';
    },
    d => {
      d.namesEn.names[0].nameEn = 'Test';
    },
    d => {
      d.timetable.transcribed = '2026-11-23';
    },
  ]) {
    const draft = structuredClone(snap);
    change(draft);
    assert.ok((await repository.review(draft)).errors.some(e => e.includes('只開放插畫定位與實景照片')));
  }
  // 插畫定位與照片：可以（二坪山地點也能登記照片）
  const draft = structuredClone(snap);
  draft.illustration.anchors[0].x = 0.5;
  await mkdir(join(root, 'app/public/assets/photos'), { recursive: true });
  await writeFile(join(root, 'app/public/assets/photos/ep-j1-20261123.jpg'), '');
  draft.photos.photos.push({
    ref: 'EP-J1',
    image: 'assets/photos/ep-j1-20261123.jpg',
    alt: '活動中心正面',
    credit: '測試',
    source: 'https://www.nuu.edu.tw/',
    license: '本校授權',
  });
  const review = await repository.review(draft);
  assert.deepEqual(review.errors, []);
  assert.deepEqual([...new Set(review.changes.map(c => c.field))].sort(), ['插畫氣泡定位', '實景照片'].sort());
});
