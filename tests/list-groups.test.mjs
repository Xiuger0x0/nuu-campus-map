import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';
import { browseItems, summaryOf } from '../app/src/data/listGroups.ts';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const provider = createDataProvider(read('data/floors.json'), null, read('data/admin-services.json').services);
const items = browseItems(provider.pois, provider.services);

test('清單瀏覽四類：宿舍、AED、站牌等歸到「其他」，每個建築與設施都至少出現一次', () => {
  assert.deepEqual([...new Set(items.map(i => i.group))], ['admin', 'teaching', 'dining', 'other']);
  for (const ref of ['BJ-M6', 'BJ-AED-1', 'BJ-BUS-1', 'BJ-Q1']) assert.equal(items.find(i => i.ref === ref)?.group, 'other', ref);
  for (const p of provider.pois.filter(p => p.kind !== 'building_section')) assert.ok(items.some(i => i.ref === p.ref), p.ref);
});

test('系所・教室：一個系所一張卡，標題是系名而不是院館名，點選帶到所在建築', () => {
  const cs = items.find(i => i.title === '資訊工程學系');
  assert.equal(cs.ref, 'BJ-B4');
  assert.equal(cs.code, 'B4');
  assert.deepEqual(cs.label, ['學系', 'Department']);
  // 分區裡的系辦也要列出，但帶到整棟（前端不顯示分區）
  assert.equal(items.find(i => i.title === '化學工程學系').ref, 'BJ-A2');
  assert.ok(items.some(i => i.group === 'teaching' && i.label[0] === '教室' && i.code === 'G1'), '共教大樓的共同教室');
  assert.equal(new Set(items.filter(i => i.group === 'teaching').map(i => i.title)).size, items.filter(i => i.group === 'teaching').length, '不重複');
});

test('圖卡摘要是服務示意（業務詞），不條列樓層單位，也不含分區代碼或資料核對註記', () => {
  const admin = items.find(i => i.ref === 'BJ-I1');
  assert.match(admin.summary, /修繕/);
  assert.doesNotMatch(admin.summary, /文書組|冷氣壞了/);
  assert.doesNotMatch(items.find(i => i.ref === 'BJ-BUS-2').summary, /推定|名錄/);
  for (const i of items) assert.ok(i.summary && !/A1a|A2b|分區/.test(i.summary), `${i.title}：${i.summary}`);
  assert.match(summaryOf(provider.getPOI('BJ-STORE-1')), /07:00/);
  assert.match(summaryOf(provider.getPOI('BJ-L1'), provider.services), /選課/);
});

test('學務處與教務處遷移至圖書館 6F（BJ-L1），相關業務與搜尋關聯同步切換', () => {
  const l1 = provider.getPOI('BJ-L1');
  const g2 = provider.getPOI('BJ-G2');
  const g3 = provider.getPOI('BJ-G3');
  const l1Floor6 = l1.floors.find(f => f.f === '6F')?.units ?? [];
  for (const unit of ['教務長室', '註冊組', '課務組', '綜合業務組', '教學發展中心', '學生事務長室', '生活輔導暨校園安全組', '課外活動指導組（獎助學金業務）', '生涯發展與諮商輔導中心']) {
    assert.ok(l1Floor6.includes(unit), `L1 6F 應包含 ${unit}`);
    assert.ok(!g2.floors.some(f => f.units.includes(unit)), `G2 不應殘留 ${unit}`);
    assert.ok(!g3.floors.some(f => f.units.includes(unit)), `G3 不應殘留 ${unit}`);
  }
  for (const query of ['教務處', '學務處', '成績單', '選課', '請假', '獎學金', '諮商', '招生']) {
    assert.equal(provider.search(query)[0]?.poi.ref, 'BJ-L1', `搜尋「${query}」首位應為 BJ-L1`);
  }
  assert.equal(provider.search('借球場')[0]?.poi.ref, 'BJ-G2', '體育室場器組保留於 G2');
  assert.ok(g3.floors.some(f => f.units.includes('101-104 多功能教室')), 'G3 保留多功能教室');
});

test('清單呈現結構：細分區段清楚分層，二坪第三宿舍與教職員宿舍不遺漏、不誤標，停車場摘要不重複標題', () => {
  const erpingProvider = createDataProvider(read('data/floors.json'), null, read('data/admin-services.json').services, null, 'erping');
  const epItems = browseItems(erpingProvider.pois, erpingProvider.services);

  // 細分區段存在於教學、餐飲設施與其他三組
  assert.ok(items.some(i => i.group === 'dining' && i.subGroup?.[0] === '餐飲與商店'));
  assert.ok(items.some(i => i.group === 'dining' && i.subGroup?.[0] === '醫療保健'));
  assert.ok(items.some(i => i.group === 'dining' && i.subGroup?.[0] === '金融與郵政'));
  assert.ok(items.some(i => i.group === 'other' && i.subGroup?.[0] === '公車站牌'));
  assert.ok(items.some(i => i.group === 'other' && i.subGroup?.[0] === '停車場'));
  assert.ok(items.some(i => i.group === 'other' && i.subGroup?.[0] === '運動場館'));

  // 二坪山第三宿舍（EP-M3）應歸在宿舍而非被桌球教室搶走；教職員工宿舍（EP-P1）不應寫成「學生宿舍」
  const m3 = epItems.find(i => i.ref === 'EP-M3');
  assert.equal(m3?.group, 'other');
  assert.equal(m3?.subGroup?.[0], '宿舍');
  const p1 = epItems.find(i => i.ref === 'EP-P1');
  assert.equal(p1?.label?.[0], '教職員宿舍');
  assert.doesNotMatch(p1?.summary ?? '', /學生宿舍/);

  // 停車場摘要不應只重複「停車場」三個字
  for (const park of [...items, ...epItems].filter(i => i.label?.[0] === '停車場')) {
    assert.notEqual(park.summary, '停車場', `${park.title} 摘要不應僅重複「停車場」`);
  }
});

test('學院與學系階層：同院院辦與跨棟系所歸在同一學院區段，且計數不重複列計院辦', () => {
  const erpingProvider = createDataProvider(read('data/floors.json'), null, read('data/admin-services.json').services, null, 'erping');
  const epItems = browseItems(erpingProvider.pois, erpingProvider.services);

  // 八甲電機資訊學院：院辦在 B4，系所在 B1–B4，須全部集中在「電機資訊學院」且院辦領銜
  const eecs = items.filter(i => i.group === 'teaching' && i.subGroup?.[0] === '電機資訊學院');
  assert.equal(eecs[0]?.title, '電機資訊學院');
  assert.equal(eecs[0]?.role, 'college');
  assert.deepEqual(eecs.slice(1).map(i => i.title), ['電機工程學系', '電子工程學系', '光電工程學系', '資訊工程學系']);

  // 二坪設計學院：院辦在 H1、建築在 F2、工設在 F3，須收攏在同一「設計學院」區段
  const design = epItems.filter(i => i.group === 'teaching' && i.subGroup?.[0] === '設計學院');
  assert.equal(design[0]?.title, '設計學院');
  assert.equal(design[0]?.role, 'college');
  assert.equal(design[0]?.code, 'H1');
  assert.deepEqual(design.slice(1).map(i => i.title), ['建築學系', '工業設計學系']);

  // 二坪管理學院：院辦與三系皆在 C1 立德樓
  const mgmt = epItems.filter(i => i.group === 'teaching' && i.subGroup?.[0] === '管理學院');
  assert.equal(mgmt[0]?.title, '管理學院');
  assert.equal(mgmt[0]?.role, 'college');
  assert.equal(mgmt.length, 4);
});


