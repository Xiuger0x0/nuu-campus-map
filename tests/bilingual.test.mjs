import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';
import {
  enBuildingHint,
  enFacilityLocation,
  enHours,
  enMapBubbleLabel,
  enParkingPermitNote,
  enServiceSummary,
  formatUnitLabel,
  localizeBusText,
} from '../app/src/data/bilingual.ts';
import {
  crossCampusLookup,
  findCounterpartPlaces,
  suggestions,
} from '../app/src/data/searchAssist.ts';
import { computeMarkerLayout } from '../app/src/ui/markerLayout.ts';

const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const floorsData = read('app/public/data/floors.json');
const adminServices = read('data/admin-services.json').services;
const bajiaIllustration = read('data/illustration.json');
const erpingIllustration = read('data/illustration-erping.json');
const bajiaBus = read('data/bus-timetable.json');
const erpingBus = read('data/bus-timetable-erping.json');

const bajia = createDataProvider(floorsData, null, adminServices, bajiaIllustration, 'bajia');
const erping = createDataProvider(floorsData, null, adminServices, erpingIllustration, 'erping');

const hasCJK = s => /[\u4e00-\u9fff]/.test(s);

test('英文任務與設施搜尋：八甲校區核心業務與設施皆可命中', () => {
  const cases = [
    ['transcript', 'BJ-L1'],
    ['maintenance', 'BJ-I1'],
    ['wifi', 'BJ-I1'],
    ['tuition', 'BJ-I1'],
    ['scholarship', 'BJ-L1'],
    ['counseling', 'BJ-L1'],
    ['parking permit', 'BJ-I1'],
    ['gym', 'BJ-G2'],
    ['coffee', 'BJ-DINE-JG'],
  ];
  for (const [q, expectedRef] of cases) {
    const res = bajia.search(q);
    assert.ok(res.some(r => r.poi.ref === expectedRef), `Bajia query "${q}" should match ${expectedRef}`);
  }
});

test('英文任務與設施搜尋：二坪山校區專屬服務與設施皆可命中', () => {
  const cases = [
    ['housing', 'EP-H1'],
    ['exchange', 'EP-H1'],
    ['toeic', 'EP-H1'],
    ['continuing education', 'EP-H1'],
    ['pool', 'EP-SPORT-POOL'],
    ['tennis', 'EP-SPORT-TENNIS'],
  ];
  for (const [q, expectedRef] of cases) {
    const res = erping.search(q);
    assert.ok(res.some(r => r.poi.ref === expectedRef), `Erping query "${q}" should match ${expectedRef}`);
  }
});

test('英文搜尋建議：業務說明與教室提醒皆為乾淨英文，不外洩中文樣板字', () => {
  const s1 = suggestions('transcript', bajia, 6, 'en');
  assert.ok(s1.length > 0);
  assert.equal(s1[0].ref, 'BJ-L1');
  assert.ok(!hasCJK(s1[0].detail), `expected English detail, got: ${s1[0].detail}`);
  assert.ok(!hasCJK(s1[0].note ?? ''), `expected English note, got: ${s1[0].note}`);

  const s2 = suggestions('B4-402', bajia, 6, 'en');
  assert.equal(s2[0]?.kind, 'classroom');
  assert.equal(s2[0].label, 'B4-402');
  assert.match(s2[0].detail, /4F/);
  assert.ok(!hasCJK(s2[0].detail), `expected English classroom detail, got: ${s2[0].detail}`);
  assert.ok(!hasCJK(s2[0].note ?? ''), `expected English classroom note, got: ${s2[0].note}`);
});

test('英文跨校區偵測與對口據點：單校區導引與雙校區對口皆正常運作', () => {
  const onlyOther = crossCampusLookup('exchange', 'bajia', bajia, erping, 3, 'en');
  assert.equal(onlyOther.status, 'other_only');
  assert.equal(onlyOther.otherCampus, 'erping');
  assert.equal(onlyOther.otherSuggestions[0]?.ref, 'EP-H1');
  assert.ok(!hasCJK(onlyOther.otherSuggestions[0]?.detail ?? ''), `got: ${onlyOther.otherSuggestions[0]?.detail}`);

  const poolOther = crossCampusLookup('swimming pool', 'bajia', bajia, erping, 3, 'en');
  assert.equal(poolOther.status, 'other_only');
  assert.equal(poolOther.otherSuggestions[0]?.ref, 'EP-SPORT-POOL');

  const both = crossCampusLookup('library', 'bajia', bajia, erping, 3, 'en');
  assert.equal(both.status, 'both');
  assert.ok(both.otherSuggestions.some(h => h.ref === 'EP-C1'));

  const l1 = bajia.getPOI('BJ-L1');
  assert.ok(l1);
  const cp = findCounterpartPlaces(l1, erping, 'library', 2, 'en');
  assert.ok(cp.some(c => c.ref === 'EP-C1'));
  for (const c of cp) {
    assert.ok(!hasCJK(c.detail), `counterpart detail should be English: ${c.detail}`);
  }
});

test('英文地圖氣泡：兩校區每棟建築皆顯示完整英文簡稱與角標代碼，不退化成純代碼或中文', () => {
  const allLayers = ['dining', 'teaching', 'admin', 'service'];
  for (const [provider, illustration] of [[bajia, bajiaIllustration], [erping, erpingIllustration]]) {
    const layout = computeMarkerLayout({
      illustration,
      results: provider.search(''),
      layers: allLayers,
      focusRef: null,
      selectedRef: null,
      hereRef: null,
      layoutScale: 1,
      editing: false,
      minorFacilities: true,
      language: 'en',
      t: (_zh, en) => en,
    });
    for (const anchor of layout.visible) {
      const poi = provider.getPOI(anchor.ref);
      const label = layout.labelOf(anchor.ref);
      const badge = layout.badgeOf(anchor.ref, label);
      assert.ok(label.length > 0, `empty label for ${anchor.ref}`);
      assert.ok(!hasCJK(label), `Chinese leaked into English map bubble for ${anchor.ref}: ${label}`);
      if (poi?.code) {
        assert.notEqual(label, poi.code, `English bubble for ${anchor.ref} should not collapse to bare code ${poi.code}`);
        assert.equal(badge, poi.code, `English bubble for ${anchor.ref} should display code badge ${poi.code}`);
      }
    }
  }
  assert.equal(enMapBubbleLabel('BJ-B4'), 'Computer Science');
  assert.equal(enMapBubbleLabel('BJ-L1'), 'Library\nAdmin Center');
});

test('所有公告營業時間與公車時刻表文字皆有完整英文在地化', () => {
  for (const provider of [bajia, erping]) {
    for (const poi of provider.pois) {
      if (poi.hours) {
        const full = enHours(poi.hours, false);
        const short = enHours(poi.hours, true);
        assert.ok(full && !hasCJK(full), `missing full enHours for: ${poi.hours} -> ${full}`);
        assert.ok(short && !hasCJK(short), `missing short enHours for: ${poi.hours} -> ${short}`);
      }
      if (poi.kind === 'facility' && !poi.buildingRef && !poi.location?.buildingRef && poi.type !== 'parking') {
        const loc = enFacilityLocation(poi);
        assert.ok(loc && !hasCJK(loc), `missing enFacilityLocation for ${poi.ref}: ${loc}`);
      }
      if (poi.type === 'parking' && poi.location?.near) {
        const permit = enParkingPermitNote(poi.location.near);
        if (poi.location.near.includes('停車證')) {
          assert.ok(permit && !hasCJK(permit), `missing enParkingPermitNote for ${poi.ref}`);
        }
      }
    }
  }

  for (const tt of [bajiaBus, erpingBus]) {
    for (const note of tt.notes ?? []) {
      const en = localizeBusText(note, 'en');
      assert.ok(en !== note && !hasCJK(en), `untranslated bus note: ${note}`);
    }
    for (const dep of tt.departures ?? []) {
      const toEn = localizeBusText(dep.to, 'en');
      assert.ok(!hasCJK(toEn), `untranslated bus destination: ${dep.to}`);
      if (dep.via) assert.ok(!hasCJK(localizeBusText(dep.via, 'en')), `untranslated bus via: ${dep.via}`);
      if (dep.note) assert.ok(!hasCJK(localizeBusText(dep.note, 'en')), `untranslated bus dep note: ${dep.note}`);
    }
    for (const text of Object.values(tt.alightOnly ?? {})) {
      assert.ok(!hasCJK(localizeBusText(text, 'en')), `untranslated alightOnly: ${text}`);
    }
  }
});

test('無官譯五棟八甲建築提供英文輔助副標，且單位名稱皆可乾淨呈現', () => {
  for (const ref of ['BJ-G1', 'BJ-G2', 'BJ-G3', 'BJ-I1', 'BJ-L1']) {
    const hint = enBuildingHint(ref);
    assert.ok(hint.length > 0 && !hasCJK(hint), `expected enBuildingHint for ${ref}`);
  }
  const l1 = bajia.getPOI('BJ-L1');
  const summary = enServiceSummary(l1, bajia.services, 4);
  assert.ok(summary.length > 0 && !hasCJK(summary), `expected enServiceSummary, got: ${summary}`);

  assert.equal(formatUnitLabel('101–309 教室', bajia.unitNamesEn, 'en'), 'Rooms 101–309');
  assert.equal(formatUnitLabel('101–309 教室', bajia.unitNamesEn, 'zh-Hant'), '101–309 教室');
});
