import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateIllustration } from '../tools/illustration-core.mjs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const data = read('data/floors.json');
const prepared = read('app/public/data/floors.json');
const services = read('data/admin-services.json').services;
const art = read('data/illustration-erping.json');

test('二坪山插畫熱區：17 棟都有草稿點，只能指向二坪 ref，且皆落在擴邊核心取景範圍內', () => {
  assert.deepEqual(validateIllustration(data, art, 'erping'), []);
  const buildings = data.buildings.filter(b => b.campus === 'erping').map(b => b.ref);
  for (const ref of buildings) assert.ok(art.anchors.some(a => a.ref === ref), ref);
  assert.ok(Array.isArray(art.bounds) && art.bounds.length === 4, '應具備核心取景 bounds');
  const [l, t, r, b] = art.bounds;
  for (const a of art.anchors) {
    const px = a.x * art.width, py = a.y * art.height;
    assert.ok(px >= l && px <= r && py >= t && py <= b, `${a.ref} (${px.toFixed(1)}, ${py.toFixed(1)}) 超出 bounds`);
  }
  assert.ok(validateIllustration(data, { ...art, anchors: [...art.anchors, { ref: 'BJ-L1', x: .5, y: .5, status: 'draft', source: 'illustration-layout' }] }, 'erping').some(e => e.includes('BJ-L1')));
});

test('二坪山名錄獨立於八甲：只含 EP 地點，室內設施掛在所屬建築', () => {
  const provider = createDataProvider(prepared, null, services, art, 'erping');
  assert.ok(provider.pois.length > 0 && provider.pois.every(p => p.ref.startsWith('EP-') && p.campus === 'erping'));
  assert.equal(provider.getPOI('EP-STORE-1').location.buildingRef, 'EP-F1');
  assert.equal(provider.search('資管')[0]?.poi.ref, 'EP-C1');
  assert.equal(provider.getPOI('EP-HEALTH-1')?.nameEn, 'Health Center');
});

test('二坪山業務關鍵字搜尋：可直達對應建物與樓層單位', () => {
  const provider = createDataProvider(prepared, null, services, art, 'erping');
  for (const [query, expectedRef, expectedFloor] of [
    ['住宿', 'EP-H1', '2F'],
    ['多益', 'EP-H1', '7F'],
    ['交換學生', 'EP-H1', '3F'],
    ['進修部', 'EP-H1', '3F'],
    ['借球', 'EP-H1', '1F'],
    ['借書', 'EP-C1', '1F'],
    ['寄包裹', 'EP-J1', '1F'],
  ]) {
    const hit = provider.search(query)[0];
    assert.equal(hit?.poi.ref, expectedRef, `「${query}」應命中 ${expectedRef}`);
    assert.ok(hit?.matchedServices.some(s => s.floor === expectedFloor), `「${query}」應命中 ${expectedFloor} 業務`);
  }
});

test('二坪山周邊地標與運動／生活設施補齊：校門、省道、特色地標、蓮荷水世界、操場、網球場、書店與 i郵箱皆可定位或搜尋', () => {
  assert.ok((art.landmarks ?? []).length >= 8, '二坪山應具備正門、台13線、對面站牌與擎天一柱／三坡地標');
  for (const id of [
    'erping-main-gate',
    'zhongzheng-road-north',
    'zhongzheng-road-south',
    'erping-opposite-stop',
    'qingtian-pillar',
    'shunu-slope',
    'haohan-slope',
    'haoke-slope',
  ]) {
    assert.ok(art.landmarks.some(l => l.id === id), `缺少二坪山地標：${id}`);
  }
  const provider = createDataProvider(prepared, null, services, art, 'erping');
  assert.equal(provider.search('游泳池')[0]?.poi.ref, 'EP-SPORT-POOL');
  assert.equal(provider.search('蓮荷水世界')[0]?.poi.ref, 'EP-SPORT-POOL');
  assert.equal(provider.search('網球場')[0]?.poi.ref, 'EP-SPORT-TENNIS');
  assert.equal(provider.search('操場')[0]?.poi.ref, 'EP-SPORT-TRACK');
  assert.ok(provider.search('書店').some(r => r.poi.ref === 'EP-BOOK-1'));
  assert.ok(provider.search('i郵箱').some(r => r.poi.ref === 'EP-MAIL-J1'));
  assert.ok(provider.getPOI('EP-AED-3')?.location?.buildingRef === 'EP-H1');
  assert.equal(provider.getPOI('EP-J1')?.nameEn, 'Activity Center');
});

test('兩校區 YouBike 2.0 站點：皆有插畫定位、可由中文／英文關鍵字搜尋且歸類於交通・急救篩選', async () => {
  const { matchesMapFilter } = await import('../app/src/ui/mapFilter.ts');
  const { displayName } = await import('../app/src/data/dataProvider.ts');
  const bajiaArt = read('data/illustration.json');
  const bajia = createDataProvider(prepared, null, services, bajiaArt, 'bajia');
  const erping = createDataProvider(prepared, null, services, art, 'erping');

  const bjBikes = bajia.facilitiesByType('bike');
  const epBikes = erping.facilitiesByType('bike');
  assert.equal(bjBikes.length, 4);
  assert.equal(epBikes.length, 1);

  for (const poi of bjBikes) {
    assert.ok(bajiaArt.anchors.some(a => a.ref === poi.ref), `八甲缺少 YouBike 熱區：${poi.ref}`);
    assert.ok(matchesMapFilter(poi, 'transit_safety'));
    assert.match(displayName(poi, 'en'), /^YouBike /);
  }
  for (const poi of epBikes) {
    assert.ok(art.anchors.some(a => a.ref === poi.ref), `二坪山缺少 YouBike 熱區：${poi.ref}`);
    assert.ok(matchesMapFilter(poi, 'transit_safety'));
    assert.match(displayName(poi, 'en'), /^YouBike /);
  }

  for (const q of ['ubike', 'YouBike', '微笑單車', '腳踏車']) {
    assert.ok(bajia.search(q).some(r => r.poi.type === 'bike'), `八甲搜「${q}」應命中 YouBike`);
    assert.ok(erping.search(q).some(r => r.poi.type === 'bike'), `二坪山搜「${q}」應命中 YouBike`);
  }
});


