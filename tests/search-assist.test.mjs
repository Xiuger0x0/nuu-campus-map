import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';
import { suggestions, classroomCode, similar, erpingCode, roomInfo } from '../app/src/data/searchAssist.ts';
import { frameView, panFrame, zoomFrame, zoomLimits } from '../app/src/ui/illustrationFrame.ts';

const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const provider = createDataProvider(read('data/floors.json'), null, read('data/admin-services.json').services);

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
  const v = frameView(image, [1440, 836], [0.5, 0.5]);
  assert.equal(Math.round(v.width), 1106);
  assert.ok(v.y >= 0 && v.y + v.height <= 1422 + 1e-6);
  // 手機底部面板 300px：底部建築（y≈.887）應落在面板上方
  const vp = [375, 704],
    inset = { right: 0, bottom: 300 };
  const m = frameView(image, vp, [0.306, 0.887], inset);
  const screenY = (0.887 * 1422 - m.y) * m.scale;
  assert.ok(screenY < vp[1] - inset.bottom, `建築在面板上方：${screenY}`);
  // 直式手機高度填滿，只能左右捲
  const moved = panFrame(image, vp, [0.5, 0.5], { right: 0, bottom: 0 }, [-100, 0]);
  assert.ok(moved[0] > 0.5);
});

test('縮放：起始滿版、最小看得到全圖、最大有上限，縮放點下方的位置不動', () => {
  const image = [1106, 1422],
    desk = [1440, 836],
    phone = [390, 736];
  // 最小倍率：整張圖放得進畫面（桌機約 0.45 倍）
  const { min, max } = zoomLimits(image, desk);
  const all = frameView(image, desk, [0.5, 0.5], undefined, 0.01);
  assert.ok(Math.abs(all.zoom - min) < 1e-9 && all.height >= 1422 - 1e-6, '縮到最小時看得到全高');
  assert.ok(all.x < 0 && Math.abs(all.x + all.width / 2 - 553) < 1e-6, '縮小後插畫水平置中，左右由延伸背景補');
  assert.equal(frameView(image, desk, [0.5, 0.5], undefined, 99).zoom, max);
  assert.ok(zoomLimits(image, phone).max > max, '手機可放得比桌機大');
  // 以畫面上 (300, 200) 為中心放大，該點對應的插畫位置不變
  const point = [300, 200],
    before = frameView(image, desk, [0.4, 0.3]);
  const z = zoomFrame(image, desk, [0.4, 0.3], { right: 0, bottom: 0 }, 1, 1.4, point);
  const after = frameView(image, desk, z.center, undefined, z.zoom);
  assert.ok(Math.abs(before.x + point[0] / before.scale - (after.x + point[0] / after.scale)) < 1e-6);
  assert.ok(Math.abs(before.y + point[1] / before.scale - (after.y + point[1] / after.scale)) < 1e-6);
});

test('可視範圍：取景不超出 bounds（排除底部紙張白邊），看全圖以 bounds 置中', () => {
  const image = [1106, 1422],
    bounds = [0, 0, 1106, 1365],
    phone = [375, 704];
  // 手機起始滿版捲到最底，畫面下緣不超過 bounds 下緣
  const bottom = frameView(image, phone, [0.5, 1], undefined, 1, bounds);
  assert.ok(bottom.y + bottom.height <= 1365 + 1e-6, `下緣 ${bottom.y + bottom.height}`);
  // 縮到最小時，整個 bounds 都在畫面內且置中
  const all = frameView(image, [1440, 836], [0.5, 0.5], undefined, 0.01, bounds);
  assert.ok(all.height >= 1365 - 1e-6 && Math.abs(all.y + all.height / 2 - 1365 / 2) < 1e-6);
});

test('邊界寬容：靠邊的標記點可移到可見區中央，手機頂部列底下不算可見區', () => {
  const image = [1106, 1422],
    desk = [1440, 836],
    phone = [375, 812];
  // 最左邊的標記點 x=60：沒有 reach 時被界線擋住，有 reach 時正好在畫面中央
  const reach = [60, 100, 1000, 1300];
  const blocked = frameView(image, phone, [60 / 1106, 0.5]);
  const free = frameView(image, phone, [60 / 1106, 0.5], undefined, 1, undefined, reach);
  assert.ok(Math.abs((60 - blocked.x) * blocked.scale - phone[0] / 2) > 50, '沒有 reach 時到不了中央');
  assert.ok(Math.abs((60 - free.x) * free.scale - phone[0] / 2) < 1e-6, '有 reach 時正好置中');
  // reach 不影響原本就到得了的位置
  const mid = frameView(image, desk, [0.5, 0.5], undefined, 1, undefined, reach),
    plain = frameView(image, desk, [0.5, 0.5]);
  assert.ok(Math.abs(mid.x - plain.x) < 1e-9 && Math.abs(mid.y - plain.y) < 1e-9);
  // 頂部 60px 是頂部列：圖片上緣捲到最上面時落在頂部列下方
  const top = frameView(image, phone, [0.5, 0], { right: 0, bottom: 0, top: 60 });
  assert.ok(Math.abs((0 - top.y) * top.scale - 60) < 1e-6, `上緣在 ${(0 - top.y) * top.scale}px`);
});

test('二坪山教室代碼只提示、不帶到八甲建築', () => {
  assert.equal(erpingCode('H1-601'), 'H1');
  assert.equal(erpingCode('B1-205'), null);
  assert.equal(
    suggestions('H1-601', provider).some(s => s.kind === 'classroom'),
    false,
  );
});

test('分享連結只帶校區與地點，不帶搜尋原文', async () => {
  const { shareUrl } = await import('../app/src/store/store.ts');
  const url = new URL(shareUrl('BJ-L1', 'http://127.0.0.1:5173/?campus=bajia&view=list&poi=BJ-A1#x'));
  assert.equal(url.searchParams.get('poi'), 'BJ-L1');
  assert.equal(url.searchParams.get('campus'), 'bajia');
  assert.equal(url.searchParams.has('view'), false);
  assert.equal(url.hash, '');
});

// ADR-047：地標可經人工確認插畫位置（confirmed），但來源仍只能是插畫排版，不可宣稱地理定位
test('插畫地標只能是草稿或已確認、來源為插畫排版，並附校方來源', async () => {
  const { validateIllustration } = await import('../tools/illustration-core.mjs');
  const dir = read('data/floors.json'),
    ill = read('data/illustration.json');
  assert.deepEqual(validateIllustration(dir, ill), []);
  assert.ok(ill.landmarks.length >= 4);
  const bad = structuredClone(ill);
  bad.landmarks[0].evidence = ['https://example.com/map.pdf'];
  bad.landmarks[1].status = 'verified';
  bad.landmarks[2].source = 'survey';
  const errors = validateIllustration(dir, bad);
  assert.ok(errors.some(e => e.includes('校方來源')));
  assert.ok(errors.some(e => e.includes('狀態只能是 draft 或 confirmed')));
  assert.ok(errors.some(e => e.includes('不可宣稱地理定位')));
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
  const dir = read('data/floors.json'),
    names = read('data/names-en.json');
  assert.deepEqual(validateNamesEn(dir, names), []);
  const bad = structuredClone(names);
  bad.names[0].source = 'https://example.com/';
  assert.ok(validateNamesEn(dir, bad).length);
  assert.equal(
    displayName({ name: '電機資訊學院', code: 'B1', nameEn: 'College of X', nameEnBasis: 'college' }, 'en'),
    'College of X (B1)',
  );
  assert.equal(
    displayName({ name: '第六宿舍', code: 'M6', nameEn: 'Dorm 6', nameEnBasis: 'place' }, 'zh-Hant'),
    '第六宿舍',
  );
  assert.match(suggestions('停車證', provider)[0].detail, /資產經營管理組/);
  assert.match(suggestions('學生證補發', provider)[0].detail, /註冊組/);
  assert.match(suggestions('借球場', provider)[0].detail, /場器組/);
});

test('設施圖示：同棟同類合併、手動定位優先、站牌只顯示有定位的', async () => {
  const { facilityGroups } = await import('../app/src/ui/facilityIcons.tsx');
  const ill = {
    anchors: [
      { ref: 'BJ-A1', x: 0.5, y: 0.3 },
      { ref: 'BJ-BUS-2', x: 0.4, y: 0.5 },
    ],
  };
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
    { ref: 'E1', x: 922, y: 193, name: '人文與社會學院', code: 'E1' },
    { ref: 'E2', x: 910, y: 142, name: '人文與社會學院', code: 'E2' },
    { ref: 'E3', x: 866, y: 92, name: '人文與社會學院', code: 'E3' },
    { ref: 'B1', x: 136, y: 938, name: '電機資訊學院', code: 'B1' },
    { ref: 'B2', x: 277, y: 728, name: '電機資訊學院', code: 'B2' },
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
  const bad = {
    schemaVersion: 1,
    note: 'x',
    photos: [
      { ref: 'BJ-L1', image: 'https://example.com/a.jpg', alt: '圖書館', credit: '', source: 'x', license: 'x' },
    ],
  };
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
  assert.ok(
    similar('資訊工成學系', provider).some(p => p.ref === 'BJ-B4'),
    '錯字仍有相近建議',
  );
});

test('單位英文名：須對得上名錄單位、不含中文、附校方來源', async () => {
  const { validateNamesEn, unitNamesEn } = await import('../tools/names-en-core.mjs');
  const dir = read('data/floors.json'),
    file = read('data/names-en.json');
  assert.deepEqual(validateNamesEn(dir, file), []);
  assert.equal(unitNamesEn(file)['資訊工程學系（系辦）'], 'Department of Computer Science and Information Engineering');
  const bad = {
    ...file,
    units: [
      { unit: '不存在的單位', nameEn: 'X', source: 'https://www.nuu.edu.tw/' },
      { unit: '人事室', nameEn: '人事', source: 'https://example.com/' },
    ],
  };
  const errors = validateNamesEn(dir, bad);
  assert.ok(errors.some(e => e.includes('對不到名錄單位')));
  assert.ok(errors.some(e => e.includes('含中文')));
  assert.ok(errors.some(e => e.includes('校方來源')));
});

test('英文介面的搜尋建議：說明字是英文，名稱有校方英文名才換', async () => {
  const { applyNamesEn, unitNamesEn } = await import('../tools/names-en-core.mjs');
  const dir = read('data/floors.json'),
    file = read('data/names-en.json');
  const published = {
    ...dir,
    buildings: applyNamesEn(dir.buildings, file),
    sections: applyNamesEn(dir.sections, file),
    facilities: applyNamesEn(dir.facilities, file),
    unitNamesEn: unitNamesEn(file),
  };
  const en = createDataProvider(published, null, read('data/admin-services.json').services);
  const all = ['冷氣壞了', '成績單', 'b1-205', 'Z1-999', '咖啡', 'atm', '資工', 'lib'].flatMap(q =>
    suggestions(q, en, 8, 'en'),
  );
  const glue = /關鍵字相符|位置待核|位於|帶到|開課表|教室 |依課務組|尚未建檔|在 \dF|・/;
  for (const s of all) {
    assert.doesNotMatch(s.detail, glue, s.detail);
    if (s.note) assert.doesNotMatch(s.note, glue, s.note);
  }
  // 單位有校方英文名就換成英文
  assert.match(
    suggestions('資工', en, 8, 'en')[0].detail,
    /Department of Computer Science and Information Engineering/,
  );
  // 英文學院名已帶代碼，不重複
  assert.doesNotMatch(suggestions('b1-205', en, 8, 'en')[0].detail, /\(B1\) B1/);
  // 中文介面不受影響
  assert.match(suggestions('成績單', en)[0].detail, /註冊組・2F/);
});
