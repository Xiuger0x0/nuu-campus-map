import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';
import { floorGroupMatchesFloor, groupFloors } from '../app/src/data/campusDerived.ts';
import { suggestions, classroomCode, similar, erpingCode, roomInfo, crossCampusLookup, findCounterpartPlaces, relatedRoomsForQuery } from '../app/src/data/searchAssist.ts';
import { frameView, panFrame, zoomFrame, zoomLimits } from '../app/src/ui/illustrationFrame.ts';

const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const floorsData = read('data/floors.json');
const adminServices = read('data/admin-services.json').services;
const provider = createDataProvider(floorsData, null, adminServices, null, 'bajia');
const erpingProvider = createDataProvider(floorsData, null, adminServices, null, 'erping');

test('搜尋建議：同名多棟各自列出並附代碼', () => {
  const s = suggestions('電機', provider);
  const codes = s.filter(x => x.label === '電機資訊學院').map(x => x.code);
  for (const code of ['B1', 'B2', 'B3', 'B4']) assert.ok(codes.includes(code), code);
});

test('搜尋建議：需求語句帶到業務單位與樓層', () => {
  const first = suggestions('冷氣壞了', provider)[0];
  assert.equal(first.ref, 'BJ-I1');
  assert.match(first.detail, /營繕組/);
  assert.match(suggestions('成績單', provider)[0].detail, /註冊組/);
});

test('課表教室代碼只認名錄存在的代碼，房號未建檔要提醒', () => {
  assert.equal(classroomCode('b1-205', provider)?.poi.ref, 'BJ-B1');
  // 分區已併回整棟（ADR-044）：舊分區代碼帶到整棟
  assert.equal(classroomCode('A1a 301', provider)?.poi.ref, 'BJ-A1');
  assert.equal(classroomCode('Z9-101', provider), null);
  assert.equal(classroomCode('八甲 A1-318e', provider)?.poi.ref, 'BJ-A1');
  assert.equal(classroomCode('b4 4011', provider)?.room, '4011');
  assert.equal(classroomCode('B1-20', provider), null);
  assert.equal(classroomCode('圖書館', provider), null);
  const s = suggestions('B1-205', provider)[0];
  assert.equal(s.kind, 'classroom');
  assert.match(s.note, /2F/);
  assert.match(s.note, /位置尚未建檔/);
});

test('查無結果時的相近建議只回傳名錄內的地點', () => {
  assert.equal(suggestions('游泳池', provider).length, 0);
  for (const p of similar('電機館', provider)) assert.ok(provider.getPOI(p.ref));
});

test('取景：無面板時蓋滿畫面；有面板時靠邊建築可移到面板外', () => {
  const image = [1106, 1422];
  const v = frameView(image, [1440, 836], [.5, .5]);
  assert.equal(Math.round(v.width), 1106);
  assert.ok(v.y >= 0 && v.y + v.height <= 1422 + 1e-6);
  // 手機底部面板 300px：底部建築（y≈.887）應落在面板上方
  const vp = [375, 704], inset = { right: 0, bottom: 300 };
  const m = frameView(image, vp, [.306, .887], inset);
  const screenY = (.887 * 1422 - m.y) * m.scale;
  assert.ok(screenY < vp[1] - inset.bottom, `建築在面板上方：${screenY}`);
  // 直式手機高度填滿，只能左右捲
  const moved = panFrame(image, vp, [.5, .5], { right: 0, bottom: 0 }, [-100, 0]);
  assert.ok(moved[0] > .5);
});

test('縮放：起始滿版、最小看得到全圖、最大有上限，縮放點下方的位置不動', () => {
  const image = [1106, 1422], desk = [1440, 836], phone = [390, 736];
  // 最小倍率：整張圖放得進畫面（桌機約 0.45 倍）
  const { min, max } = zoomLimits(image, desk);
  const all = frameView(image, desk, [.5, .5], undefined, 0.01);
  assert.ok(Math.abs(all.zoom - min) < 1e-9 && all.height >= 1422 - 1e-6, '縮到最小時看得到全高');
  assert.ok(all.x < 0 && Math.abs(all.x + all.width / 2 - 553) < 1e-6, '縮小後插畫水平置中，左右由延伸背景補');
  assert.equal(frameView(image, desk, [.5, .5], undefined, 99).zoom, max);
  assert.ok(zoomLimits(image, phone).max > max, '手機可放得比桌機大');
  // 以畫面上 (300, 200) 為中心放大，該點對應的插畫位置不變
  const point = [300, 200], before = frameView(image, desk, [.4, .3]);
  const z = zoomFrame(image, desk, [.4, .3], { right: 0, bottom: 0 }, 1, 1.4, point);
  const after = frameView(image, desk, z.center, undefined, z.zoom);
  assert.ok(Math.abs((before.x + point[0] / before.scale) - (after.x + point[0] / after.scale)) < 1e-6);
  assert.ok(Math.abs((before.y + point[1] / before.scale) - (after.y + point[1] / after.scale)) < 1e-6);
});

test('可視範圍：取景不超出 bounds（排除底部紙張白邊），看全圖以 bounds 置中', () => {
  const image = [1106, 1422], bounds = [0, 0, 1106, 1365], phone = [375, 704];
  // 手機起始滿版捲到最底，畫面下緣不超過 bounds 下緣
  const bottom = frameView(image, phone, [.5, 1], undefined, 1, bounds);
  assert.ok(bottom.y + bottom.height <= 1365 + 1e-6, `下緣 ${bottom.y + bottom.height}`);
  // 縮到最小時，整個 bounds 都在畫面內且置中
  const all = frameView(image, [1440, 836], [.5, .5], undefined, 0.01, bounds);
  assert.ok(all.height >= 1365 - 1e-6 && Math.abs(all.y + all.height / 2 - 1365 / 2) < 1e-6);
});

test('邊界寬容：靠邊的標記點可移到可見區中央，手機頂部列底下不算可見區', () => {
  const image = [1106, 1422], desk = [1440, 836], phone = [375, 812];
  // 最左邊的標記點 x=60：沒有 reach 時被界線擋住，有 reach 時正好在畫面中央
  const reach = [60, 100, 1000, 1300];
  const blocked = frameView(image, phone, [60 / 1106, .5]);
  const free = frameView(image, phone, [60 / 1106, .5], undefined, 1, undefined, reach);
  assert.ok(Math.abs((60 - blocked.x) * blocked.scale - phone[0] / 2) > 50, '沒有 reach 時到不了中央');
  assert.ok(Math.abs((60 - free.x) * free.scale - phone[0] / 2) < 1e-6, '有 reach 時正好置中');
  // reach 不影響原本就到得了的位置
  const mid = frameView(image, desk, [.5, .5], undefined, 1, undefined, reach), plain = frameView(image, desk, [.5, .5]);
  assert.ok(Math.abs(mid.x - plain.x) < 1e-9 && Math.abs(mid.y - plain.y) < 1e-9);
  // 頂部 60px 是頂部列：圖片上緣捲到最上面時落在頂部列下方
  const top = frameView(image, phone, [.5, 0], { right: 0, bottom: 0, top: 60 });
  assert.ok(Math.abs((0 - top.y) * top.scale - 60) < 1e-6, `上緣在 ${(0 - top.y) * top.scale}px`);
});

test('出血底圖寬容度：桌機 16:9 與手機直屏看全圖及靠邊熱區置中皆不超出 2600×2600 底圖', () => {
  const ill = read('data/illustration.json');
  const image = [ill.width, ill.height];
  const bounds = ill.bounds;
  const xs = ill.anchors.map(a => a.x * ill.width), ys = ill.anchors.map(a => a.y * ill.height);
  const reach = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  // 桌機 16:9 (1920x1016) 與手機直屏 (390x784) 看全圖（fit bounds）
  for (const vp of [[1920, 1016], [1440, 836], [390, 784]]) {
    const all = frameView(image, vp, [.5, .5], undefined, 0.01, bounds);
    assert.ok(all.x >= -1e-6 && all.x + all.width <= ill.width + 1e-6, `${vp} 水平越界 [${all.x}, ${all.x + all.width}]`);
    assert.ok(all.y >= -1e-6 && all.y + all.height <= ill.height + 1e-6, `${vp} 垂直越界 [${all.y}, ${all.y + all.height}]`);
  }
  // 靠邊熱區在手機抽屜開啟時，頂部列下方至抽屜上方的可見區完全落在實繪出血底圖內
  for (const ref of ['BJ-E3', 'BJ-B1', 'BJ-M6', 'BJ-PARK-2']) {
    const a = ill.anchors.find(x => x.ref === ref);
    const v = frameView(image, [390, 784], [a.x, a.y], { right: 0, bottom: 320, top: 60 }, 1.2, bounds, reach);
    const visTop = v.y + 60 / v.scale, visBottom = v.y + (784 - 320) / v.scale;
    assert.ok(v.x >= -1e-6 && v.x + v.width <= ill.width + 1e-6, `${ref} 手機水平越界`);
    assert.ok(visTop >= -1e-6 && visBottom <= ill.height + 1e-6, `${ref} 手機可見區垂直越界 [${visTop}, ${visBottom}]`);
  }
});

test('二坪山教室代碼只提示、不帶到八甲建築', () => {
  assert.equal(erpingCode('H1-601'), 'H1');
  assert.equal(erpingCode('B1-205'), null);
  assert.equal(suggestions('H1-601', provider).some(s => s.kind === 'classroom'), false);
});

test('分享連結只帶校區與地點，不帶搜尋原文', async () => {
  const { shareUrl } = await import('../app/src/store/store.ts');
  const url = new URL(shareUrl('BJ-L1', 'http://127.0.0.1:5173/?campus=bajia&view=list&poi=BJ-A1#x'));
  assert.equal(url.searchParams.get('poi'), 'BJ-L1');
  assert.equal(url.searchParams.get('campus'), 'bajia');
  assert.equal(url.searchParams.has('view'), false);
  assert.equal(url.hash, '');
});

test('插畫地標必須是草稿並附校方來源', async () => {
  const { validateIllustration } = await import('../tools/illustration-core.mjs');
  const dir = read('data/floors.json'), ill = read('data/illustration.json');
  assert.deepEqual(validateIllustration(dir, ill), []);
  assert.ok(ill.landmarks.length >= 4);
  const bad = structuredClone(ill);
  bad.landmarks[0].evidence = ['https://example.com/map.pdf'];
  bad.landmarks[1].status = 'verified';
  const errors = validateIllustration(dir, bad);
  assert.ok(errors.some(e => e.includes('校方來源')));
  assert.ok(errors.some(e => e.includes('不可宣稱')));
});

test('教室代碼：依課務組規則推樓層，並標示是否在開課表', () => {
  assert.deepEqual(roomInfo('B4', '402'), { listed: true, floor: '4F' });
  assert.deepEqual(roomInfo('A1', '318e'), { listed: true, floor: '3F' });
  assert.deepEqual(roomInfo('B4', '4011'), { listed: true, floor: null });
  assert.equal(roomInfo('B1', '999').listed, false);
  assert.match(suggestions('B1-999', provider)[0].note, /開課表沒有/);
});

test('英文名只收校方來源，學院名帶代碼；新增業務可搜', async () => {
  const { validateNamesEn } = await import('../tools/names-en-core.mjs');
  const { displayName } = await import('../app/src/data/dataProvider.ts');
  const dir = read('data/floors.json'), names = read('data/names-en.json');
  assert.deepEqual(validateNamesEn(dir, names), []);
  const bad = structuredClone(names); bad.names[0].source = 'https://example.com/';
  assert.ok(validateNamesEn(dir, bad).length);
  assert.equal(displayName({ name: '電機資訊學院', code: 'B1', nameEn: 'College of X', nameEnBasis: 'college' }, 'en'), 'College of X (B1)');
  assert.equal(displayName({ name: '第六宿舍', code: 'M6', nameEn: 'Dorm 6', nameEnBasis: 'place' }, 'zh-Hant'), '第六宿舍');
  assert.match(suggestions('停車證', provider)[0].detail, /資產經營管理組/);
  assert.match(suggestions('學生證補發', provider)[0].detail, /註冊組/);
  assert.match(suggestions('借球場', provider)[0].detail, /場器組/);
});

test('設施圖示：同棟同類合併、手動定位優先、站牌只顯示有定位的', async () => {
  const { facilityGroups } = await import('../app/src/ui/facilityIcons.tsx');
  const ill = { anchors: [{ ref: 'BJ-A1', x: .5, y: .3 }, { ref: 'BJ-BUS-2', x: .4, y: .5 }] };
  const fac = provider.pois.filter(p => p.kind === 'facility');
  const groups = facilityGroups(ill, fac);
  const atm = groups.find(g => g.key === 'BJ-A1:atm');
  assert.equal(atm.pois.length, 2);
  assert.ok(groups.some(g => g.key === 'own:BJ-BUS-2' && g.kind === 'bus'));
  assert.ok(!groups.some(g => g.pois.some(p => p.ref === 'BJ-BUS-1')), '沒定位的站牌不顯示');
  assert.ok(!groups.some(g => g.pois.some(p => p.ref === 'BJ-AED-1')), '沒有建築歸屬也沒定位的不顯示');
});

test('相近同名建築合併成一個氣泡，分散的不合併', async () => {
  const { nameClusters, codeRange } = await import('../app/src/ui/labelClusters.ts');
  const pts = [
    { ref: 'E1', x: 922, y: 193, name: '人文與社會學院', code: 'E1' }, { ref: 'E2', x: 910, y: 142, name: '人文與社會學院', code: 'E2' }, { ref: 'E3', x: 866, y: 92, name: '人文與社會學院', code: 'E3' },
    { ref: 'B1', x: 136, y: 938, name: '電機資訊學院', code: 'B1' }, { ref: 'B2', x: 277, y: 728, name: '電機資訊學院', code: 'B2' },
  ];
  const c = nameClusters(pts);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].refs, ['E1', 'E2', 'E3']);
  assert.equal(c[0].range, 'E1–E3');
  assert.equal(codeRange(['B1', 'B3']), 'B1、B3');
});

test('實景照片必須有來源與授權，路徑限 assets/photos', async () => {
  const { validatePhotos } = await import('../tools/photos-core.mjs');
  const dir = read('data/floors.json');
  assert.deepEqual(validatePhotos(dir, read('data/photos.json')), []);
  const bad = { schemaVersion: 1, note: 'x', photos: [{ ref: 'BJ-L1', image: 'https://example.com/a.jpg', alt: '圖書館', credit: '', source: 'x', license: 'x' }] };
  const errors = validatePhotos(dir, bad);
  assert.ok(errors.some(e => e.includes('assets/photos')));
  assert.ok(errors.some(e => e.includes('拍攝者／出處')));
});

test('系所簡稱：建議直接帶出系辦與樓層，名錄沒寫的簡稱也找得到', () => {
  const first = q => suggestions(q, provider, 3)[0];
  assert.equal(first('資工').code, 'B4');
  assert.equal(first('資工').detail, '5F・資訊工程學系（系辦）');
  assert.equal(first('資工').note, '資訊工程學系（系辦）在 5F。');
  assert.equal(first('文觀').detail, '2F・文化觀光產業學系（系辦）');
  assert.equal(first('環安').detail, '2F・環境與安全衛生工程學系（系辦）');
  // 台／臺視為同字
  assert.equal(first('台文').detail, '3F・臺灣語文與傳播學系（系辦）');
});

test('簡稱比對只認中文、首字相同且依序出現', async () => {
  const { isAbbreviation } = await import('../app/src/data/dataProvider.ts');
  assert.ok(isAbbreviation('資工', '資訊工程學系（系辦）'));
  assert.ok(!isAbbreviation('工資', '資訊工程學系（系辦）'));
  assert.ok(!isAbbreviation('資訊', '資訊工程學系（系辦）'), '直接包含的交給一般比對');
  assert.ok(!isAbbreviation('ab', 'abc'));
});

test('英文搜尋 library 找得到圖書館；相近地點不因單一字母片段亂推薦', () => {
  assert.equal(provider.search('Library')[0]?.poi.ref, 'BJ-L1');
  assert.ok(!similar('Libary', provider).some(p => p.type === 'parking'));
  assert.ok(similar('資訊工成學系', provider).some(p => p.ref === 'BJ-B4'), '錯字仍有相近建議');
});

test('單位英文名：須對得上名錄單位、不含中文、附校方來源', async () => {
  const { validateNamesEn, unitNamesEn } = await import('../tools/names-en-core.mjs');
  const dir = read('data/floors.json'), file = read('data/names-en.json');
  assert.deepEqual(validateNamesEn(dir, file), []);
  assert.equal(unitNamesEn(file)['資訊工程學系（系辦）'], 'Department of Computer Science and Information Engineering');
  const bad = { ...file, units: [{ unit: '不存在的單位', nameEn: 'X', source: 'https://www.nuu.edu.tw/' }, { unit: '人事室', nameEn: '人事', source: 'https://example.com/' }] };
  const errors = validateNamesEn(dir, bad);
  assert.ok(errors.some(e => e.includes('對不到名錄單位')));
  assert.ok(errors.some(e => e.includes('含中文')));
  assert.ok(errors.some(e => e.includes('校方來源')));
});

test('搜尋結果品質：同名多棟顯示各棟系所、B4 排序與多單位命中優先、不露出內部待核字樣', () => {
  const hits = suggestions('資訊', provider);
  assert.equal(hits[0]?.code, 'I1');
  assert.match(hits[0].detail, /校務資訊組/);
  assert.match(hits[0].detail, /資訊長室/);
  assert.equal(hits[1]?.code, 'B4');
  assert.match(hits[1].detail, /資訊工程學系/);
  assert.match(hits[1].detail, /電機資訊學院（院辦）/);

  const byCode = new Map(hits.map(h => [h.code, h]));
  assert.match(byCode.get('B1')?.detail ?? '', /電機工程學系/);
  assert.match(byCode.get('B2')?.detail ?? '', /電子工程學系/);
  assert.match(byCode.get('B3')?.detail ?? '', /光電工程學系/);

  for (const q of ['資訊', '公車', '停車', '站牌']) {
    for (const item of suggestions(q, provider, 20)) {
      assert.doesNotMatch(item.detail, /位置待核|待確認|插畫|參考圖|推定|推測/, `「${q}」不應出現內部核對字樣：${item.detail}`);
    }
  }
});

test('跨校區偵測：僅在另一校區的服務、系所、場館與教室代碼應回報 other_only 並帶出目標據點', () => {
  for (const q of ['游泳池', '多益', '英檢', '英文門檻', '英語畢業門檻', '交換學生', '社團', '抽宿舍', '建築系', 'H1-309', 'H1', '二坪圖書館']) {
    const res = crossCampusLookup(q, 'bajia', provider, erpingProvider);
    assert.equal(res.status, 'other_only', `八甲查「${q}」應為 other_only，實際為 ${res.status}`);
    assert.equal(res.otherCampus, 'erping');
    assert.ok(res.otherSuggestions.length >= 1, `「${q}」應列出二坪山命中據點`);
  }
  for (const q of ['成績單', '畢業證書', '休學', '停車證', '核銷', '資工', 'B4-402', '八甲圖書館']) {
    const res = crossCampusLookup(q, 'erping', erpingProvider, provider);
    assert.equal(res.status, 'other_only', `二坪山查「${q}」應為 other_only，實際為 ${res.status}`);
    assert.equal(res.otherCampus, 'bajia');
    assert.ok(res.otherSuggestions.length >= 1, `「${q}」應列出八甲命中據點`);
  }
});

test('雙校區服務偵測：兩校區皆有的服務應回報 both，避免使用者白跑一趟；附帶提及不誤判', () => {
  for (const q of ['健康中心', '保健室', '看病', '感冒', '借書', 'K書', '領包裹', '借球', '打球', '獎學金', '畢業', '哺乳室', 'i郵箱', '7-11', '超商', '書店', '教科書', '操場', '慢跑', '校安', '掉東西', '產學', '選課', '早餐', '晚餐', '交通車', '影印', '存錢']) {
    const fromBajia = crossCampusLookup(q, 'bajia', provider, erpingProvider);
    assert.equal(fromBajia.status, 'both', `八甲查「${q}」應為 both，實際為 ${fromBajia.status}`);
    assert.ok(fromBajia.otherSuggestions.length >= 1);

    const fromErping = crossCampusLookup(q, 'erping', erpingProvider, provider);
    assert.equal(fromErping.status, 'both', `二坪山查「${q}」應為 both，實際為 ${fromErping.status}`);
    assert.ok(fromErping.otherSuggestions.length >= 1);
  }
  // 附帶 near 文字（「往八甲」）或明指定本區名稱，不應誤判為 both
  assert.equal(crossCampusLookup('八甲', 'bajia', provider, erpingProvider).status, 'current_only');
  assert.equal(crossCampusLookup('八甲圖書館', 'bajia', provider, erpingProvider).status, 'current_only');
  assert.equal(crossCampusLookup('二坪圖書館', 'erping', erpingProvider, provider).status, 'current_only');
});

test('資料關聯與命中原因顯示：保留完整關聯並明示命中業務詞，同時排除錯誤歸屬與雜訊', () => {
  // 「畢業」完整帶出八甲註冊組（畢業證書）、八甲資產經營管理組（畢業服）與二坪語文中心（英語畢業門檻），且皆明確標示原因
  const bjGrad = suggestions('畢業', provider);
  assert.equal(bjGrad[0].ref, 'BJ-L1');
  assert.match(bjGrad[0].detail, /註冊組/);
  assert.equal(bjGrad[0].matchReason, '畢業證書');
  const bjGown = bjGrad.find(s => s.ref === 'BJ-I1');
  assert.ok(bjGown);
  assert.match(bjGown.detail, /資產經營管理組/);
  assert.equal(bjGown.matchReason, '畢業服');

  const gradCross = crossCampusLookup('畢業', 'bajia', provider, erpingProvider);
  assert.equal(gradCross.status, 'both');
  assert.equal(gradCross.otherSuggestions[0].ref, 'EP-H1');
  assert.match(gradCross.otherSuggestions[0].detail, /語文中心/);
  assert.equal(gradCross.otherSuggestions[0].matchReason, '英語畢業門檻');
  assert.match(gradCross.otherSuggestions[0].note ?? '', /英語畢業門檻/);

  // 查「選課」時，二坪進修教育組明示「進修選課」，避免日間部誤解
  const courseCross = crossCampusLookup('選課', 'bajia', provider, erpingProvider);
  assert.equal(courseCross.otherSuggestions[0].matchReason, '進修選課');

  // 單位名已含查詢詞時不重複顯示 matchReason
  assert.equal(suggestions('註冊組', provider)[0].matchReason, undefined);

  // 經費報帳與核銷屬於主計室，不再混入人事室
  for (const q of ['核銷', '報帳']) {
    const top = suggestions(q, provider)[0];
    assert.equal(top.ref, 'BJ-L1');
    assert.match(top.detail, /主計室/);
    assert.doesNotMatch(top.detail, /人事室/);
    assert.equal(top.matchReason, q);
  }

  // 查超商應直接排在超商設施本人而非所在建築，且不再誤認全家
  assert.equal(suggestions('超商', provider)[0].ref, 'BJ-STORE-1');
  assert.equal(suggestions('超商', erpingProvider)[0].ref, 'EP-STORE-1');
  assert.equal(suggestions('全家', erpingProvider).length, 0);

  // 查健康中心不應回傳 AED
  assert.equal(suggestions('健康中心', provider).some(s => s.ref.includes('AED')), false);
  assert.equal(suggestions('健康中心', erpingProvider).some(s => s.ref.includes('AED')), false);

  // 常見學生口語查詢應直達正確業務單位並標示命中詞
  assert.match(suggestions('學士服', provider)[0].detail, /資產經營管理組/);
  assert.match(suggestions('借教室', provider)[0].detail, /課務組/);
  assert.match(suggestions('忘記密碼', provider)[0].detail, /網路服務組/);
  assert.match(suggestions('退費', provider)[0].detail, /出納組/);
  assert.match(suggestions('就學貸款', provider)[0].detail, /生活輔導暨校園安全組/);
  assert.match(suggestions('心情不好', provider)[0].detail, /諮商輔導中心/);
  assert.match(suggestions('抽宿舍', erpingProvider)[0].detail, /住宿服務中心/);
});

test('詳情對口據點：雙校區查詢與關鍵雙校區設施能對應另一校區據點，單校區服務與一般停車場不干擾', () => {
  const bjL1 = provider.getPOI('BJ-L1');
  const epC1 = erpingProvider.getPOI('EP-C1');
  const bjHealth = provider.getPOI('BJ-HEALTH-1');
  const epHealth = erpingProvider.getPOI('EP-HEALTH-1');
  const bjAtmYt = provider.getPOI('BJ-ATM-YT');
  const epMail = erpingProvider.getPOI('EP-MAIL-J1');
  const bjPark = provider.getPOI('BJ-PARK-1');

  assert.ok(findCounterpartPlaces(bjL1, erpingProvider, '借書').some(c => c.ref === 'EP-C1'));
  assert.ok(findCounterpartPlaces(epC1, provider, '借書').some(c => c.ref === 'BJ-L1'));
  assert.ok(findCounterpartPlaces(bjL1, erpingProvider, '獎學金').some(c => c.ref === 'EP-H1'));
  assert.ok(findCounterpartPlaces(bjL1, erpingProvider, '產學').some(c => c.ref === 'EP-H1'));
  assert.equal(findCounterpartPlaces(bjL1, erpingProvider, '畢業')[0]?.matchReason, '英語畢業門檻');
  assert.equal(findCounterpartPlaces(bjL1, erpingProvider, '成績單').length, 0);

  assert.ok(findCounterpartPlaces(bjHealth, erpingProvider).some(c => c.ref === 'EP-HEALTH-1'));
  assert.ok(findCounterpartPlaces(epHealth, provider).some(c => c.ref === 'BJ-HEALTH-1'));
  assert.ok(findCounterpartPlaces(bjAtmYt, erpingProvider).some(c => c.ref === 'EP-MAIL-J1'));
  assert.ok(findCounterpartPlaces(epMail, provider).some(c => c.ref === 'BJ-ATM-YT'));
  assert.equal(findCounterpartPlaces(bjPark, erpingProvider).length, 0);
});

test('教室代碼完整度：classrooms.json 每一筆皆可解析、可於清單搜尋命中且附帶樓層資訊，並通過資料驗證', async () => {
  const { validateClassrooms } = await import('../tools/classrooms-core.mjs');
  const classroomsData = read('data/classrooms.json');
  assert.deepEqual(validateClassrooms(floorsData, classroomsData), []);

  let total = 0;
  for (const [building, rooms] of Object.entries(classroomsData.rooms)) {
    for (const room of rooms) {
      total += 1;
      const code = `${building}-${room}`;
      const info = roomInfo(building, room);
      assert.equal(info.listed, true, `${code} 應標記為已收錄`);

      const parsed = classroomCode(code, provider);
      assert.ok(parsed, `${code} 必須能被 classroomCode 解析`);
      assert.equal(parsed.poi.code, building);
      assert.equal(parsed.room.toLowerCase(), room.toLowerCase());

      const listHits = provider.search(code);
      assert.ok(listHits.length >= 1, `清單搜尋 ${code} 不應查無結果`);
      assert.equal(listHits[0].poi.code, building, `清單搜尋 ${code} 應指向 ${building}`);
      assert.equal(listHits[0].matchedClassroom?.code.toLowerCase(), code.toLowerCase());
      assert.equal(listHits[0].matchedClassroom?.listed, true);
    }
  }
  assert.ok(total >= 153, `已收錄八甲教室至少 153 筆，實際 ${total}`);
  // 驗證先前漏掉與帶子號代碼皆可正常查詢
  for (const code of ['B4-401-1', 'B4-401-2', 'G1-101', 'G3-101', 'I1-303']) {
    const s = suggestions(code, provider)[0];
    assert.equal(s?.kind, 'classroom', `${code} 應命中教室建議`);
    assert.equal(s?.classroom?.listed, true, `${code} 應為已收錄教室`);
  }
  // 驗證宿舍不可誤認成教室
  for (const dormCode of ['M6-101', 'M1-101']) {
    assert.equal(classroomCode(dormCode, provider), null, `${dormCode} 為宿舍不應當成教室`);
  }
  assert.equal(classroomCode('M2-101', erpingProvider), null, '二坪山宿舍不應當成教室');
});

test('名錄明列房號的辦公與設施應直接命中本體，不被虛構「開課表未見教室」蓋過', () => {
  const bajiaCases = [
    ['L1-701', 'BJ-L1', /校長室/],
    ['B4-103', 'BJ-B4', /職涯發展輔導室/],
    ['A1-711', 'BJ-NURSE-1', /哺乳室/],
    ['G2-204', 'BJ-BOOK-1', /鴻林書局/],
    ['G2-202', 'BJ-DINE-LT', /共教會美食餐坊/],
    ['I1-103', 'BJ-I1', /資產經營管理組/],
  ];
  for (const [code, expectedRef, expectedText] of bajiaCases) {
    const listHits = provider.search(code);
    assert.equal(listHits[0]?.poi.ref, expectedRef, `清單搜尋 ${code} 應優先命中 ${expectedRef}`);
    assert.equal(listHits[0]?.matchedClassroom, undefined, `${code} 為辦公／設施，不應附帶開課表未見教室`);

    const s = suggestions(code, provider);
    assert.equal(s[0]?.ref, expectedRef, `搜尋建議 ${code} 應優先命中 ${expectedRef}`);
    assert.notEqual(s[0]?.kind, 'classroom', `${code} 不應被教室建議蓋過`);
    assert.match(`${s[0]?.label} ${s[0]?.detail}`, expectedText);
    assert.equal(s.some(item => item.kind === 'classroom'), false, `${code} 不應再產生開課表未見的假教室列`);
  }

  const epHit = suggestions('H1-309', erpingProvider);
  assert.equal(epHit[0]?.ref, 'EP-H1');
  assert.notEqual(epHit[0]?.kind, 'classroom');
  assert.match(epHit[0]?.detail ?? '', /國際及兩岸事務組/);
});

test('樓層群組只在搜尋命中教室時補出對應樓層，平時瀏覽不額外露出代碼或空樓層', () => {
  const a2 = provider.getPOI('BJ-A2');
  const g1 = provider.getPOI('BJ-G1');
  const normalA2 = groupFloors(a2.floors);
  assert.equal(normalA2.some(g => g.f === '5F'), false, '平時瀏覽 A2 不多加 5F');
  const matchedA2 = groupFloors(a2.floors, '5F');
  assert.equal(matchedA2.some(g => g.f === '5F'), true, '搜尋 A2-527 時應補出 5F 供詳情高亮');

  assert.equal(groupFloors(g1.floors).some(g => g.f === '1F'), false, '平時瀏覽 G1 不多加 1F');
  assert.equal(groupFloors(g1.floors, '1F').some(g => g.f === '1F'), true, '搜尋 G1-101 時應補出 1F');

  assert.equal(floorGroupMatchesFloor('2F', '2F'), true);
  assert.equal(floorGroupMatchesFloor('1-3F', '2F'), true);
  assert.equal(floorGroupMatchesFloor('1-3F', '4F'), false);
  assert.equal(floorGroupMatchesFloor('2-4F', '3F'), true);
});

test('建築與教室代碼組合查詢：支援關聯代碼快選、輸入中前綴不閃找不到，以及精確／前綴／模糊匹配', () => {
  // 1. 二坪山 K2 / K3 查純建築代碼時，附帶依名錄樓層範圍產生的前綴快選（不虛構未查證房號）
  const k2Rooms = relatedRoomsForQuery('K2', erpingProvider);
  assert.ok(k2Rooms);
  assert.equal(k2Rooms.isPrefixHelper, true);
  assert.deepEqual(k2Rooms.chips.map(c => c.code), ['K2-1xx', 'K2-2xx', 'K2-3xx']);
  assert.deepEqual(k2Rooms.chips.map(c => c.fillQuery), ['K2-1', 'K2-2', 'K2-3']);

  const k3Rooms = relatedRoomsForQuery('K3', erpingProvider);
  assert.ok(k3Rooms);
  assert.deepEqual(k3Rooms.chips.map(c => c.code), ['K3-2xx', 'K3-3xx', 'K3-4xx']);

  // 2. 輸入中「K3 2」「K3-20」「K3-」不再顯示找不到，且正確帶出 K3 與 2F 提示；完整輸入 K3 201 精確命中
  for (const q of ['K3 2', 'K3-20', 'K3-']) {
    const s = suggestions(q, erpingProvider);
    assert.ok(s.length >= 1, `「${q}」不應查無結果`);
    assert.equal(s[0].ref, 'EP-K3');
    assert.ok(erpingProvider.search(q).some(r => r.poi.ref === 'EP-K3'), `清單搜尋「${q}」應命中 EP-K3`);
  }
  assert.match(suggestions('K3 2', erpingProvider)[0].detail, /2F/);
  const k3Exact = suggestions('K3 201', erpingProvider)[0];
  assert.equal(k3Exact.kind, 'classroom');
  assert.equal(k3Exact.label, 'K3-201');
  assert.equal(k3Exact.classroom?.floor, '2F');

  // 3. 八甲已建檔棟別（B4、L1）查建築代碼時列出關聯教室與明載房號
  const b4Rooms = relatedRoomsForQuery('B4', provider);
  assert.ok(b4Rooms && !b4Rooms.isPrefixHelper);
  assert.ok(b4Rooms.chips.some(c => c.code === 'B4-402' && c.suggestion?.kind === 'classroom'));
  assert.ok(b4Rooms.chips.some(c => c.code === 'B4-103' && c.kind === 'named'));

  const l1Rooms = relatedRoomsForQuery('L1', provider);
  assert.ok(l1Rooms?.chips.some(c => c.code === 'L1-701'));

  // 4. 前綴匹配（B4 4、B4-401、A1-318）與模糊匹配（B4 05）
  const b4Floor4 = suggestions('B4 4', provider);
  assert.ok(b4Floor4.some(s => s.kind === 'classroom' && s.label === 'B4-402'));
  assert.ok(b4Floor4.some(s => s.kind === 'classroom' && s.label === 'B4-401-1'));
  assert.ok(b4Floor4.some(s => s.kind === 'result' && s.ref === 'BJ-B4'));

  const b401 = suggestions('B4-401', provider);
  assert.deepEqual(
    b401.filter(s => s.kind === 'classroom').map(s => s.label),
    ['B4-401-1', 'B4-401-2', 'B4-4011', 'B4-4012'],
  );

  const a1318 = suggestions('A1-318', provider)[0];
  assert.equal(a1318.kind, 'classroom');
  assert.equal(a1318.label, 'A1-318e');
  assert.equal(a1318.classroom?.listed, true);

  const b4Fuzzy = suggestions('B4 05', provider);
  assert.ok(b4Fuzzy.some(s => s.kind === 'classroom' && s.label === 'B4-105' && s.matchQuality === 'fuzzy'));
  assert.ok(b4Fuzzy.some(s => s.kind === 'classroom' && s.label === 'B4-205' && s.matchQuality === 'fuzzy'));

  // 5. 明載房號前綴（L1 7、H1 3）與純房號反查（318e）
  assert.ok(suggestions('L1 7', provider).some(s => s.matchReason === 'L1-701'));
  assert.ok(suggestions('H1 3', erpingProvider).some(s => s.matchReason === 'H1-309'));
  assert.equal(suggestions('318e', provider)[0]?.label, 'A1-318e');

  // 6. 單碼棟別前綴（K → 含 K2/K3；B → 含 B1–B4）與跨校區輸入中代碼（八甲打 K3 2 → 二坪山）
  const kCodes = erpingProvider.search('K').filter(r => r.score >= 80).map(r => r.poi.code);
  assert.ok(kCodes.includes('K2') && kCodes.includes('K3'), `搜尋 K 應包含 K2 與 K3，實際：${kCodes}`);
  const bCodes = provider.search('B').filter(r => r.score >= 80).map(r => r.poi.code);
  for (const code of ['B1', 'B2', 'B3', 'B4']) assert.ok(bCodes.includes(code), `搜尋 B 應包含 ${code}`);
  const crossPartial = crossCampusLookup('K3 2', 'bajia', provider, erpingProvider);
  assert.equal(crossPartial.status, 'other_only');
  assert.equal(crossPartial.otherCampus, 'erping');
  assert.equal(crossPartial.codeHint?.code, 'K3');
});




