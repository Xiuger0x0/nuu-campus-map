import test from 'node:test';
import assert from 'node:assert/strict';
import { createDataProvider } from '../app/src/data/dataProvider.ts';
import { createStore, stateFromUrl } from '../app/src/store/store.ts';
import { getAggregateCounts, recordSearch } from '../app/src/analytics/track.ts';
import {
  createProjection,
  inspectBootstrap,
  readJson,
  validateDirectory,
  validateServices,
  validateBindings,
} from '../tools/data-core.mjs';

import { normalizeDirectoryV2 } from '../tools/migrate-directory-v2.mjs';
// 功能回歸使用固定 bootstrap fixture，不能把合法的日常名錄修改當作測試失敗。
// 現行正本仍由 data:validate 驗證完整性與引用。
const data = normalizeDirectoryV2(await readJson('data/bootstrap/floors-v1.json'));
const services = {
  services: [{ ref: 'BJ-I1', unit: '營繕組', floor: '4F', keywords: ['修繕', '冷氣壞了', '門壞了', '報修'] }],
};
const crs = await readJson('data/crs.json');
const provider = createDataProvider(data, null, services.services);

test('A1 是一個父物件及三個分區，原始樓層只存一份且所有舊 ref 保留', async () => {
  const old = await readJson('data/bootstrap/floors-v1.json');
  const records = [...data.buildings, ...data.sections];
  for (const original of old.buildings) {
    const current = records.find(record => record.ref === original.ref);
    assert.ok(current, `不得遺失 ref ${original.ref}`);
    assert.equal(current.code, original.code);
    assert.deepEqual(current.floors, original.floors);
    assert.deepEqual(current.keywords, original.keywords);
  }
  for (const original of old.facilities) {
    const { location, ...current } = data.facilities.find(f => f.ref === original.ref);
    assert.deepEqual(current, original);
  }
  const parent = data.buildings.find(b => b.ref === 'BJ-A1');
  assert.deepEqual(parent.floors, []);
  assert.equal(parent.name, '理工學院一館');
  assert.deepEqual(
    provider.sectionsOf(parent.ref).map(s => s.ref),
    ['BJ-A1a', 'BJ-A1b', 'BJ-A1c'],
  );
  assert.ok(data.sections.every(s => s.name === null && s.buildingRef === parent.ref));
  assert.deepEqual(
    provider
      .getPOI(parent.ref)
      .floors.filter(f => f.sectionRef === 'BJ-A1b')
      .map(({ sectionRef, sectionCode, ...f }) => f),
    old.buildings.find(b => b.ref === 'BJ-A1b').floors,
  );
  assert.equal(provider.search('A1')[0].poi.ref, 'BJ-A1');
  assert.equal(provider.search('A1-a')[0].poi.ref, 'BJ-A1a');
  assert.equal(provider.getPOI('BJ-A1a').buildingRef, 'BJ-A1');
  assert.ok(!provider.search('').some(r => r.poi.kind === 'building_section'));
  assert.ok(provider.search('', 'dining').some(r => r.poi.ref === 'BJ-A1'));
  assert.ok(stateFromUrl(new URL('https://example.invalid/?poi=BJ-A1a')).selectedRef === 'BJ-A1a');
});

test('建築名稱去掉代碼但保留正式名稱中的數字，A2 不被猜測合併', () => {
  for (const b of data.buildings) assert.ok(!b.name.endsWith(` ${b.code}`));
  assert.equal(provider.getPOI('BJ-M6').name, '第六宿舍');
  assert.equal(provider.getPOI('BJ-A2a').kind, 'building');
  assert.equal(provider.getPOI('BJ-A2'), undefined);
});

test('拒絕孤兒分區、跨校區、自指/分區鏈、重複分區與跨類別重複 ref', () => {
  for (const patch of [
    s => {
      s.buildingRef = 'BJ-NOT-FOUND';
    },
    s => {
      s.buildingRef = 'EP-C1';
    },
    s => {
      s.buildingRef = s.ref;
    },
    s => {
      s.buildingRef = 'BJ-A1b';
    },
    s => {
      s.sectionCode = 'b';
    },
    s => {
      s.ref = 'BJ-A1';
    },
  ]) {
    const bad = structuredClone(data);
    patch(bad.sections[0]);
    assert.ok(validateDirectory(bad).length > 0);
  }
  const orphan = structuredClone(data);
  orphan.sections[0].buildingRef = 'BJ-NOT-FOUND';
  assert.throws(() => createDataProvider(orphan), /父建築/);
});

test('設施允許室外與未知；房號歸屬建築且不能錯掛分區或樓層', () => {
  assert.equal(provider.getPOI('BJ-AED-1').location.environment, 'unknown');
  const nurse = provider.getPOI('BJ-NURSE-1');
  assert.equal(nurse.location.buildingRef, 'BJ-A1');
  assert.equal(nurse.location.roomCode, 'A1-711');
  assert.equal(nurse.location.sectionRef, undefined);
  const outdoor = structuredClone(data);
  outdoor.facilities[0].location = { environment: 'outdoor' };
  assert.deepEqual(validateDirectory(outdoor), []);
  outdoor.facilities[0].location.buildingRef = 'BJ-A1';
  assert.ok(validateDirectory(outdoor).some(e => e.includes('室外')));
  const bad = structuredClone(data);
  bad.facilities.find(f => f.ref === 'BJ-STORE-1').location.buildingRef = 'BJ-I1';
  assert.ok(validateDirectory(bad).some(e => e.includes('分區')));
  const badFloor = structuredClone(data);
  badFloor.facilities.find(f => f.ref === 'BJ-STORE-1').location.floor = '99F';
  assert.ok(validateDirectory(badFloor).some(e => e.includes('樓層')));
});

test('只綁父建築的幾何時，不冒充三區已有獨立精確位置', () => {
  const map = { features: [{ id: 'fixture-whole-building', ref: 'BJ-A1' }] };
  const located = createDataProvider(data, map, services.services);
  assert.equal(located.getPOI('BJ-A1').geometryId, 'fixture-whole-building');
  assert.equal(located.getPOI('BJ-A1a').geometryId, undefined);
  assert.equal(located.getPOI('BJ-A1a').buildingRef, 'BJ-A1');
});

test('業務可綁分區，整棟查詢可彙整但不接受不存在的樓層單位', () => {
  const fixture = { ref: 'BJ-A1a', floor: '3F', unit: '健康中心', keywords: ['測試業務查詢'] };
  assert.deepEqual(validateServices(data, { services: [fixture] }), []);
  assert.ok(validateServices(data, { services: [{ ...fixture, ref: 'BJ-A1b' }] }).length);
  const p = createDataProvider(data, null, [fixture]);
  assert.ok(p.search('測試業務查詢').some(r => r.poi.ref === 'BJ-A1' && r.matchedServices[0].ref === 'BJ-A1a'));
});

test('八甲名錄區分 22 筆建築、3 個子區域、14 個服務點', () => {
  assert.equal(provider.pois.filter(p => p.kind === 'building').length, 22);
  assert.equal(provider.pois.filter(p => p.kind === 'building_section').length, 3);
  assert.deepEqual(provider.counts, { buildings: 22, sections: 3, facilities: 14 });
  assert.equal(provider.pois.filter(p => p.kind === 'facility').length, 14);
  assert.ok(provider.pois.every(p => p.campus === 'bajia' && p.ref.startsWith('BJ-')));
  assert.equal(provider.getPOI('EP-A1a'), undefined);
});
test('冷氣壞了與門壞了均指向真實 BJ-I1 4F 營繕組', () => {
  for (const query of ['冷氣壞了', '門壞了']) {
    const [result] = provider.search(query);
    assert.equal(result.poi.ref, 'BJ-I1');
    assert.equal(result.matchedServices[0].unit, '營繕組');
    assert.equal(result.matchedServices[0].floor, '4F');
    assert.ok(result.poi.floors.find(f => f.f === '4F').units.includes('營繕組'));
  }
});
test('影印零結果只增加聚合計數，不留下搜尋原文', () => {
  const before = getAggregateCounts();
  const results = provider.search('影印');
  assert.equal(results.length, 0);
  recordSearch(results.length);
  const after = getAggregateCounts();
  assert.equal(after['zero-result'], before['zero-result'] + 1);
  assert.equal(after.search, before.search + 1);
  assert.ok(Object.values(after).every(value => typeof value === 'number'));
  assert.ok(!JSON.stringify(after).includes('影印'));
});
test('搜尋完整 ref、全形代碼、英文大小寫、樓層單位', () => {
  assert.equal(provider.search('ＢＪ－Ａ１ａ')[0].poi.ref, 'BJ-A1a');
  assert.equal(provider.search('a1a')[0].poi.ref, 'BJ-A1a');
  assert.ok(provider.search('機械工程')[0].matchedFloors.some(f => f.f === '5F'));
  assert.ok(provider.search('aTm').some(r => r.poi.type === 'atm'));
});
test('四大分類包含餐飲/便利商店與服務點；行政搜尋限定行政', () => {
  assert.ok(provider.search('', 'dining').some(r => r.poi.ref === 'BJ-STORE-1'));
  assert.ok(provider.search('', 'service').some(r => r.poi.ref === 'BJ-AED-1'));
  assert.ok(provider.search('', 'admin').every(r => r.poi.cat === 'admin'));
  assert.ok(provider.search('', 'teaching').every(r => r.poi.kind === 'building'));
  assert.ok(provider.search('教室', 'teaching').some(r => r.poi.ref === 'BJ-G2'));
  assert.ok(provider.search('教室', 'teaching').some(r => r.poi.ref === 'BJ-G3'));
});
test('沒有幾何或營業規則時維持未知，不捏造位置與開放狀態', () => {
  assert.ok(provider.pois.every(p => p.geometryId === undefined));
  assert.equal(provider.isOpen('BJ-DINE-YT'), undefined);
  assert.deepEqual(provider.activeAnnouncements(), []);
});
test('名錄驗證會拒絕重複 ref、錯誤校區與業務孤兒綁定', () => {
  assert.deepEqual(validateDirectory(data), []);
  assert.deepEqual(validateServices(data, services), []);
  const bad = structuredClone(data);
  bad.buildings.push(bad.buildings[0]);
  assert.ok(validateDirectory(bad).some(e => e.includes('重複')));
  bad.buildings[0].campus = 'erping';
  assert.ok(validateDirectory(bad).some(e => e.includes('校區/ref')));
  assert.ok(validateServices(data, { services: [{ ...services.services[0], floor: '99F' }] }).length);
});
test('EPSG:3826 原點歸零，向東 X 正、向北 Z 負', () => {
  const project = createProjection(crs);
  const origin = crs.campuses.bajia.anchorWGS84;
  assert.deepEqual(project(origin.lng, origin.lat), [0, 0]);
  assert.ok(project(origin.lng + 0.001, origin.lat)[0] > 90);
  assert.ok(project(origin.lng, origin.lat + 0.001)[1] < -100);
});
test('bootstrap 決定性投影，保留來源，27 棟未綁定不得宣告 cutover', async () => {
  const first = await inspectBootstrap(data, crs);
  const second = await inspectBootstrap(data, crs);
  assert.deepEqual(first, second);
  assert.equal(first.audit.buildings, 27);
  assert.equal(first.map.missingRefs, 27);
  assert.equal(first.audit.unboundDirectoryRefs.length, 39);
  assert.equal(first.audit.readyForCutover, false);
  assert.ok(first.map.features.some(f => f.kind === 'boundary'));
  assert.equal(first.map.features.find(f => f.id === 'way/1187767134').shape, 'line');
  assert.ok(first.map.features.flatMap(f => f.points.flat()).every(Number.isFinite));
  assert.match(first.map.attribution, /OpenStreetMap/);
  assert.ok(!JSON.stringify(first.map).includes('changeset'));
});
test('本地綁定：暫定進預覽不放行，全部核實＋座標可讓 cutover 就緒', async () => {
  const outlineIds = (await inspectBootstrap(data, crs)).audit.review.map(row => row.id);
  const spatialRefs = [...data.buildings, ...data.sections].filter(p => p.campus === 'bajia').map(p => p.ref);
  const facilityRefs = data.facilities.filter(p => p.campus === 'bajia').map(p => p.ref);
  const anchor = crs.campuses.bajia.anchorWGS84;
  // 暫定綁定：地圖顯示 ref 與狀態，計入未綁定盤點，但不放行 cutover。
  const provisional = {
    schemaVersion: 1,
    bindings: [{ osmId: outlineIds[0], ref: spatialRefs[0], levels: 5, status: 'provisional', source: '' }],
    points: [],
  };
  const p = await inspectBootstrap(data, crs, provisional);
  const feature = p.map.features.find(row => row.id === outlineIds[0]);
  assert.equal(feature.ref, spatialRefs[0]);
  assert.equal(feature.refStatus, 'provisional');
  assert.equal(feature.levelSource, 'binding');
  assert.deepEqual(p.audit.bindings, { total: 1, confirmed: 0, provisional: 1 });
  assert.equal(p.audit.readyForCutover, false);
  assert.equal(p.audit.unboundDirectoryRefs.length, spatialRefs.length + facilityRefs.length - 1);
  // 全部核實綁定 + 每個設施座標 → cutover 就緒；證明維護者可核實放行。
  const full = {
    schemaVersion: 1,
    bindings: spatialRefs.map((ref, i) => ({
      osmId: outlineIds[i],
      ref,
      levels: 3,
      status: 'confirmed',
      source: '總務處清冊',
    })),
    points: facilityRefs.map(ref => ({
      ref,
      purpose: 'service',
      lng: anchor.lng,
      lat: anchor.lat,
      status: 'confirmed',
      source: '總務處清冊',
    })),
  };
  assert.deepEqual(validateBindings(data, full, crs), []);
  const r = await inspectBootstrap(data, crs, full);
  assert.equal(r.audit.readyForCutover, true);
  assert.equal(r.audit.unboundDirectoryRefs.length, 0);
  assert.equal(r.map.points.length, facilityRefs.length);
});
test('綁定驗證拒絕未知 ref、核實缺來源/樓層、越界座標與無效輪廓', async () => {
  const base = { schemaVersion: 1, bindings: [], points: [] };
  const anchor = crs.campuses.bajia.anchorWGS84;
  assert.ok(
    validateBindings(
      data,
      { ...base, bindings: [{ osmId: 'way/1', ref: 'BJ-NONE', status: 'confirmed', source: 'x', levels: 3 }] },
      crs,
    ).some(e => e.includes('不在')),
  );
  assert.ok(
    validateBindings(
      data,
      { ...base, bindings: [{ osmId: 'way/1', ref: 'BJ-A1', status: 'confirmed', source: '', levels: 3 }] },
      crs,
    ).some(e => e.includes('來源')),
  );
  assert.ok(
    validateBindings(
      data,
      { ...base, bindings: [{ osmId: 'way/1', ref: 'BJ-A1', status: 'confirmed', source: 'x' }] },
      crs,
    ).some(e => e.includes('樓層')),
  );
  assert.ok(
    validateBindings(
      data,
      { ...base, points: [{ ref: 'BJ-AED-1', purpose: 'service', lng: 0, lat: 0, status: 'provisional', source: '' }] },
      crs,
    ).some(e => e.includes('範圍')),
  );
  assert.deepEqual(
    validateBindings(
      data,
      {
        ...base,
        bindings: [{ osmId: 'way/1', ref: 'BJ-A1', status: 'provisional', source: '' }],
        points: [
          { ref: 'BJ-AED-1', purpose: 'service', lng: anchor.lng, lat: anchor.lat, status: 'provisional', source: '' },
        ],
      },
      crs,
    ),
    [],
  );
  // 綁定到不存在的輪廓，inspectBootstrap 會擋下。
  await assert.rejects(
    inspectBootstrap(data, crs, {
      schemaVersion: 1,
      bindings: [{ osmId: 'way/999999999', ref: 'BJ-A1', status: 'provisional', source: '' }],
      points: [],
    }),
    /有效建物輪廓/,
  );
});
test('Store 不依賴 React，取消訂閱後不再收到更新', () => {
  const store = createStore();
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls++;
  });
  store.setState({ selectedRef: 'BJ-I1' });
  assert.equal(store.getState().selectedRef, 'BJ-I1');
  unsubscribe();
  store.setState({ selectedRef: null });
  assert.equal(calls, 1);
});
test('URL 支援兩校區（ADR-043），地點須屬於指定校區，忽略無效 view 與搜尋原文', () => {
  const valid = stateFromUrl(new URL('https://example.invalid/?campus=bajia&poi=BJ-I1&view=map'));
  assert.equal(valid.selectedRef, 'BJ-I1');
  assert.equal(valid.viewMode, 'map');
  const invalid = stateFromUrl(new URL('https://example.invalid/?campus=erping&poi=EP-A1&view=unknown&query=private'));
  assert.equal(invalid.campus, 'erping');
  assert.equal(invalid.selectedRef, 'EP-A1', '二坪山的 EP 地點可以帶入');
  assert.equal(invalid.viewMode, 'list');
  assert.equal(invalid.query, '');
  assert.equal(stateFromUrl(new URL('https://example.invalid/?campus=unknown')).campus, 'bajia');
  assert.equal(stateFromUrl(new URL('https://example.invalid/?campus=erping&poi=BJ-A1')).selectedRef, null);
});
test('切換校區清除搜尋與詳情，不能選取另一校區的地點', () => {
  const state = createStore();
  state.setState({ query: '機械', activeCat: 'teaching', selectedRef: 'BJ-A1' });
  state.setState({ campus: 'erping' });
  assert.deepEqual(state.getState(), {
    campus: 'erping',
    query: '',
    activeCat: 'all',
    selectedRef: null,
    viewMode: 'map',
    hereRef: null,
  });
  state.setState({ selectedRef: 'BJ-A1' });
  assert.equal(state.getState().selectedRef, null, '二坪山不能選八甲地點');
  state.setState({ selectedRef: 'EP-C1', query: '管理學院' });
  assert.equal(state.getState().selectedRef, 'EP-C1');
  assert.equal(state.getState().query, '管理學院');
  state.setState({ campus: 'bajia' });
  assert.equal(state.getState().selectedRef, null);
  state.setState({ selectedRef: 'BJ-A1' });
  assert.equal(state.getState().selectedRef, 'BJ-A1');
});

test('樓層使用屬性：選填、繼承整棟、覆寫時併入多分類', () => {
  const mixed = {
    schemaVersion: 2,
    buildings: [
      {
        ref: 'BJ-Z1',
        campus: 'bajia',
        code: 'Z1',
        name: '測試行政大樓',
        kind: 'building',
        cat: 'admin',
        keywords: [],
        floors: [
          { f: '1F', units: ['出納組'] },
          { f: '3F', units: ['資訊工程學系'], cat: 'teaching' },
        ],
      },
    ],
    sections: [],
    facilities: [],
  };
  // 合法：樓層 cat 選填，未填繼承整棟，填了要合法。
  assert.equal(validateDirectory(mixed).length, 0);
  // 非法樓層分類要被擋。
  const bad = structuredClone(mixed);
  bad.buildings[0].floors[1].cat = 'bogus';
  assert.ok(validateDirectory(bad).some(e => e.includes('樓層分類錯誤')));
  // 衍生：行政大樓內有教學樓層 → 同時可被「找行政」與「找教室」命中。
  const poi = createDataProvider(mixed).getPOI('BJ-Z1');
  assert.ok(poi.categories.includes('admin'));
  assert.ok(poi.categories.includes('teaching'));
});
