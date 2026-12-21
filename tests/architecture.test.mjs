import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';
import { groupFloors, resolveFocusRef, computeBoardAt, computeHereInfo } from '../app/src/data/campusDerived.ts';
import { bajiaCode, crossCampusCode, suggestions } from '../app/src/data/searchAssist.ts';
import { createStore } from '../app/src/store/store.ts';
import { computeMarkerLayout } from '../app/src/ui/markerLayout.ts';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));

test('Store 語意化動作與相同狀態不重複觸發訂閱', () => {
  const s = createStore();
  let calls = 0;
  s.subscribe(() => { calls++; });

  s.selectPoi('BJ-L1');
  assert.equal(s.getState().selectedRef, 'BJ-L1');
  assert.equal(calls, 1);

  // 設定相同狀態不應多觸發一次 listener
  s.selectPoi('BJ-L1');
  assert.equal(calls, 1);

  s.selectCampus('erping', 'C1-302');
  assert.equal(s.getState().campus, 'erping');
  assert.equal(s.getState().selectedRef, null);
  assert.equal(s.getState().query, 'C1-302');

  s.resetFilters();
  assert.equal(s.getState().query, '');
  assert.equal(s.getState().activeCat, 'all');
  assert.equal(s.getState().selectedRef, null);
});

test('跨校區教室代碼雙向偵測，且二坪山教室不誤報「開課表未見」', () => {
  assert.equal(bajiaCode('B4-402'), 'B4');
  assert.equal(bajiaCode('C1-302'), null);
  assert.deepEqual(crossCampusCode('C1-302', 'bajia'), { campus: 'erping', code: 'C1' });
  assert.deepEqual(crossCampusCode('B4-402', 'erping'), { campus: 'bajia', code: 'B4' });
  assert.equal(crossCampusCode('B4-402', 'bajia'), null);

  const floors = read('app/public/data/floors.json');
  const services = read('data/admin-services.json').services;
  const erpingArt = read('data/illustration-erping.json');
  const erpingProvider = createDataProvider(floors, null, services, erpingArt, 'erping');
  const hit = suggestions('C1-302', erpingProvider)[0];
  assert.equal(hit?.kind, 'classroom');
  assert.equal(hit?.ref, 'EP-C1');
  assert.ok(hit?.detail.includes('3F'));
  assert.ok(!hit?.detail.includes('開課表未見'), '二坪山教室不應誤報八甲開課表未見');
  assert.ok(hit?.note?.includes('二坪山開課教室清單尚未建檔'));
});

test('campusDerived：樓層分組、聚焦解析、改搭站牌與 QR 周邊計算', () => {
  const grouped = groupFloors([
    { f: '1F', units: ['A'] },
    { f: '2F', units: ['B'] },
    { f: '2F', units: ['C'], sectionCode: 'b' },
  ]);
  assert.deepEqual(grouped.map(g => g.f), ['2F', '1F']);
  assert.equal(grouped[0].entries.length, 2);

  // 缺漏樓層應自動補齊佔位（例如 1F、3F、5F 須補出 2F、4F，高樓層在上）
  const contiguous = groupFloors([
    { f: '1F', units: ['入口'] },
    { f: '3F', units: ['系辦'] },
    { f: '5F', units: ['研究中心'] },
  ]);
  assert.deepEqual(contiguous.map(g => g.f), ['5F', '4F', '3F', '2F', '1F']);
  assert.equal(contiguous.find(g => g.f === '4F')?.missing, true);
  assert.equal(contiguous.find(g => g.f === '2F')?.missing, true);
  assert.equal(contiguous.find(g => g.f === '3F')?.missing, false);

  // 範圍樓層（如 2-4F）須保留原範圍並補出缺失的 1F
  const ranged = groupFloors([{ f: '2-4F', units: ['教學教室'] }]);
  assert.deepEqual(ranged.map(g => g.f), ['2-4F', '1F']);
  assert.equal(ranged[1].missing, true);

  const floors = read('app/public/data/floors.json');
  const services = read('data/admin-services.json').services;
  const art = read('data/illustration.json');
  const timetable = read('data/bus-timetable.json');
  const provider = createDataProvider(floors, null, services, art, 'bajia');

  // 有獨立熱區的設施直接聚焦自身；室內設施無獨立熱區時回到所屬建築
  const bjHealth = provider.getPOI('BJ-HEALTH-1');
  assert.equal(resolveFocusRef(bjHealth, art), 'BJ-HEALTH-1');
  const erpingArt = read('data/illustration-erping.json');
  const epProvider = createDataProvider(floors, null, services, erpingArt, 'erping');
  const epHealth = epProvider.getPOI('EP-HEALTH-1');
  assert.equal(resolveFocusRef(epHealth, erpingArt), 'EP-HEALTH-1');
  const erpingArtWithoutHealth = {
    ...erpingArt,
    anchors: erpingArt.anchors.filter(a => a.ref !== 'EP-HEALTH-1'),
  };
  assert.equal(resolveFocusRef(epHealth, erpingArtWithoutHealth), 'EP-H1');

  const boardingRefs = new Set(Object.values(timetable.kinds).flatMap(k => k.stops));
  const boardAt = computeBoardAt(art, timetable, boardingRefs, provider.getPOI);
  assert.ok(boardAt['BJ-BUS-4']?.ref && boardingRefs.has(boardAt['BJ-BUS-4'].ref));

  const hereInfo = computeHereInfo(
    provider.getPOI('BJ-BUS-1'),
    art,
    timetable,
    boardAt,
    provider.getPOI,
    zh => zh,
    new Date('2026-10-12T08:00:00'),
  );
  assert.equal(hereInfo?.nearby.length, 3);
  assert.ok(hereInfo?.nextText);
});

test('markerLayout：取消建築合併、中心區域優先展開、推擠降噪縮小為 ICON 且平移動態展開', () => {
  const floors = read('app/public/data/floors.json');
  const services = read('data/admin-services.json').services;
  const art = read('data/illustration.json');
  const provider = createDataProvider(floors, null, services, art, 'bajia');
  const results = provider.search('');

  const layout = computeMarkerLayout({
    illustration: art,
    results,
    layers: ['dining', 'teaching', 'admin', 'service'],
    focusRef: 'BJ-L1',
    selectedRef: 'BJ-L1',
    hereRef: null,
    layoutScale: 1,
    editing: false,
    minorFacilities: true,
    language: 'zh',
    t: zh => zh,
    lens: { x: art.width * 0.5, y: art.height * 0.5, r: 900 },
  });

  assert.ok(layout.visible.length >= 20);
  assert.ok(layout.shown.has('BJ-L1'), '選取中的建築必須以完整氣泡顯示');
  assert.ok(layout.iconSpots.length > 0, '應產出設施圖示排版位置');
  assert.equal(layout.shownLandmarks.size, art.landmarks.length, '所有地標在任何情況下皆不應消失');

  // 低倍率（看全圖／未放大）：不再合併成假群組；外圍推擠建築降噪縮小為獨立 ICON，全部建築皆可直達且零消失
  const farCenter = { x: art.width * 0.15, y: art.height * 0.85, r: 650 };
  const lowZoom = computeMarkerLayout({
    illustration: art,
    results,
    layers: ['dining', 'teaching', 'admin', 'service'],
    focusRef: null,
    selectedRef: null,
    hereRef: null,
    layoutScale: 2.8,
    editing: false,
    minorFacilities: false,
    language: 'zh',
    t: zh => zh,
    lens: farCenter,
  });
  assert.equal(lowZoom.shownLandmarks.size, art.landmarks.length, '極低倍率時所有地標仍須保留顯示');
  assert.equal(lowZoom.iconSpots.length, layout.iconSpots.length, '低倍率時已定位設施不可消失');
  assert.ok(lowZoom.iconSpots.some(sp => sp.compact), '低倍率時次級設施應標記為 compact 微縮 ICON');
  assert.ok(lowZoom.pins.length > 0, '低倍率推擠處應有建築降噪為精簡 ICON');
  const accounted = new Set([...lowZoom.shown, ...lowZoom.pins.map(p => p.key)]);
  for (const anc of lowZoom.visible) {
    assert.ok(accounted.has(anc.ref), `建築 ${anc.ref} 不得在低倍率排版中消失`);
  }

  // 拖曳平移效果：將原本被降噪成 ICON 的密集區建築移至畫面中心後，應自動展開為完整氣泡
  const demotedRef = lowZoom.pins[0].key;
  const demotedAnchor = art.anchors.find(a => a.ref === demotedRef);
  assert.ok(demotedAnchor);
  const pannedToCenter = computeMarkerLayout({
    illustration: art,
    results,
    layers: ['dining', 'teaching', 'admin', 'service'],
    focusRef: null,
    selectedRef: null,
    hereRef: null,
    layoutScale: 2.8,
    editing: false,
    minorFacilities: false,
    language: 'zh',
    t: zh => zh,
    lens: { x: demotedAnchor.x * art.width, y: demotedAnchor.y * art.height, r: 650 },
  });
  assert.ok(pannedToCenter.shown.has(demotedRef), `將 ${demotedRef} 拖曳至中心區域後應自動展開為完整氣泡`);

  // 手機窄屏純 ICON 優先：不提供自動注目區，未選取時全數建築皆顯示為精簡 ICON，由使用者自行點選才展開
  const mobileIdle = computeMarkerLayout({
    illustration: art,
    results,
    layers: ['dining', 'teaching', 'admin', 'service'],
    focusRef: null,
    selectedRef: null,
    hereRef: null,
    layoutScale: 1.8,
    editing: false,
    minorFacilities: false,
    language: 'zh',
    t: zh => zh,
    lens: { x: art.width * 0.5, y: art.height * 0.5, r: 420 },
    mobile: true,
  });
  assert.equal(mobileIdle.shown.size, 0, '手機未選取時不應自動展開注目區氣泡');
  assert.equal(mobileIdle.pins.length, mobileIdle.visible.length, '手機未選取時全部建築應維持精簡 ICON');
  assert.equal(mobileIdle.shownLandmarks.size, art.landmarks.length, '手機模式所有地標皆不應消失');
  assert.equal(mobileIdle.compactLandmarks.size, art.landmarks.length, '手機模式地標應維持精簡地標點');

  // 手機點選任一建築 ICON：僅該建築展開完整氣泡，周圍維持精簡 ICON 避免遮蓋
  const pickedRef = mobileIdle.pins[0].key;
  const pickedAnchor = art.anchors.find(a => a.ref === pickedRef);
  assert.ok(pickedAnchor);
  const mobileSelected = computeMarkerLayout({
    illustration: art,
    results,
    layers: ['dining', 'teaching', 'admin', 'service'],
    focusRef: pickedRef,
    selectedRef: pickedRef,
    hereRef: null,
    layoutScale: 1.8,
    editing: false,
    minorFacilities: false,
    language: 'zh',
    t: zh => zh,
    lens: { x: pickedAnchor.x * art.width, y: pickedAnchor.y * art.height, r: 420 },
    mobile: true,
  });
  assert.ok(mobileSelected.shown.has(pickedRef), '手機互動選取的建築應展開完整氣泡');
  assert.equal(mobileSelected.shown.size, 1, '手機互動選取單一建築時，周圍其餘建築應維持精簡 ICON');

  // 手機單純拖曳平移（未點選）：維持純 ICON 不自動彈出氣泡
  const mobilePanned = computeMarkerLayout({
    illustration: art,
    results,
    layers: ['dining', 'teaching', 'admin', 'service'],
    focusRef: null,
    selectedRef: null,
    hereRef: null,
    layoutScale: 1.8,
    editing: false,
    minorFacilities: false,
    language: 'zh',
    t: zh => zh,
    lens: { x: pickedAnchor.x * art.width, y: pickedAnchor.y * art.height, r: 420 },
    mobile: true,
  });
  assert.equal(mobilePanned.shown.size, 0, '手機單純拖曳不應透過注目區自動展開建築氣泡');
});

test('資料完整性：所有設施皆有來源、二坪底圖改用 WebP、官方英文名覆蓋提升', () => {
  const rawFloors = read('data/floors.json');
  const missingSource = rawFloors.facilities.filter(f => !f.source);
  assert.deepEqual(missingSource, [], '兩校區設施皆應具備資料來源網址');
  const unknownEnv = rawFloors.facilities.filter(f => f.location?.environment === 'unknown');
  assert.deepEqual(unknownEnv, [], '兩校區設施皆應標明 indoor 或 outdoor，不留 unknown');

  const erpingArt = read('data/illustration-erping.json');
  assert.equal(erpingArt.image, 'assets/erping-bleed.webp');
  assert.equal(erpingArt.width, 2600);
  assert.equal(erpingArt.height, 2600);
  assert.ok(Array.isArray(erpingArt.bounds) && erpingArt.bounds.length === 4, '二坪底圖應設定核心校區取景 bounds');
  assert.ok(fs.existsSync('app/public/' + erpingArt.image));

  const bajiaArt = read('data/illustration.json');
  for (const id of ['university-lake', 'lianda-road-east', 'lianda-road-south']) {
    assert.ok((bajiaArt.landmarks ?? []).some(l => l.id === id), `八甲缺少周邊環境地標：${id}`);
  }
  for (const ref of ['BJ-SPORT-TRACK', 'BJ-SPORT-COURT']) {
    assert.ok(bajiaArt.anchors.some(a => a.ref === ref), `八甲缺少運動場熱區：${ref}`);
  }

  const prepared = read('app/public/data/floors.json');
  const missingFacilityEn = prepared.facilities.filter(f => !f.nameEn).map(f => f.ref);
  assert.deepEqual(missingFacilityEn, [], '兩校區所有設施皆應具備英文名稱');

  const bjProvider = createDataProvider(prepared, null, [], bajiaArt, 'bajia');
  assert.equal(bjProvider.search('風雨球場')[0]?.poi.ref, 'BJ-SPORT-COURT');
  assert.equal(bjProvider.search('田徑場')[0]?.poi.ref, 'BJ-SPORT-TRACK');
  assert.equal(bjProvider.getPOI('BJ-AED-3')?.location?.buildingRef, 'BJ-A1');

  const epProvider = createDataProvider(prepared, null, [], erpingArt, 'erping');
  assert.equal(epProvider.getPOI('EP-M2')?.nameEn, 'Dorm 2');
  assert.equal(epProvider.getPOI('EP-BUS-1')?.nameEn, 'Bus Stop');
  assert.equal(prepared.unitNamesEn['體適能中心'], 'Physical Fitness Center');
  assert.equal(prepared.unitNamesEn['玻璃及光纖材料研究中心'], 'Glass and Optical Materials Research Center');
  assert.equal(prepared.unitNamesEn['綜合體育館（綜合球場・羽球場）'], 'Gymnasium (Multi-purpose & Badminton Courts)');

  const photos = read('data/photos.json').photos;
  const photoRefs = new Set(photos.map(p => p.ref));
  const missingBuildings = rawFloors.buildings.filter(b => !photoRefs.has(b.ref)).map(b => b.ref);
  assert.deepEqual(missingBuildings, [], '兩校區所有建築皆應具備實景或示意照片');
  for (const p of photos) {
    assert.ok(fs.existsSync('app/public/' + p.image), '缺少照片檔案：' + p.image);
  }
});

test('unitIcons：八甲與二坪建築正確對應聯大教職員名錄八大單位圖示（Bootstrap Icons 同源）', async () => {
  const { unitIconForPoi, UNIT_BOOTSTRAP_ICON } = await import('../app/src/ui/unitIcons.tsx');
  const prepared = read('app/public/data/floors.json');
  const bj = createDataProvider(prepared, null, [], null, 'bajia');
  const ep = createDataProvider(prepared, null, [], null, 'erping');
  assert.equal(unitIconForPoi(bj.getPOI('BJ-I1')), 'admin');
  assert.equal(unitIconForPoi(ep.getPOI('EP-H1')), 'admin');
  assert.equal(unitIconForPoi(bj.getPOI('BJ-A1')), 'engineering');
  assert.equal(unitIconForPoi(bj.getPOI('BJ-B4')), 'eecs');
  assert.equal(unitIconForPoi(ep.getPOI('EP-C1')), 'management');
  assert.equal(unitIconForPoi(bj.getPOI('BJ-D1')), 'hakka');
  assert.equal(unitIconForPoi(ep.getPOI('EP-F2')), 'design');
  assert.equal(unitIconForPoi(ep.getPOI('EP-F3')), 'design');
  assert.equal(unitIconForPoi(bj.getPOI('BJ-E2')), 'humanities');
  assert.equal(unitIconForPoi(bj.getPOI('BJ-G1')), 'general_ed');
  assert.equal(unitIconForPoi(ep.getPOI('EP-K2')), 'general_ed');
  assert.equal(unitIconForPoi(bj.getPOI('BJ-BUS-1')), null);
  for (const [kind, biName] of Object.entries(UNIT_BOOTSTRAP_ICON)) {
    assert.ok(
      fs.existsSync(`node_modules/bootstrap-icons/icons/${biName}.svg`),
      `${kind} 對應的 Bootstrap Icon 不存在：${biName}`
    );
  }
});

test('mapFilter：地圖聚焦篩選與館內設施關聯計算正確', async () => {
  const { matchesMapFilter, facilityGroupMatchesFilter, facilitiesOfBuilding } = await import('../app/src/ui/mapFilter.ts');
  const prepared = read('app/public/data/floors.json');
  const bj = createDataProvider(prepared, null, [], null, 'bajia');
  const ep = createDataProvider(prepared, null, [], null, 'erping');

  assert.equal(matchesMapFilter(bj.getPOI('BJ-I1'), 'admin'), true);
  assert.equal(matchesMapFilter(bj.getPOI('BJ-A1'), 'teaching'), true);
  assert.equal(matchesMapFilter(bj.getPOI('BJ-A1'), 'admin'), false);
  assert.equal(matchesMapFilter(bj.getPOI('BJ-DINE-YT'), 'dining'), true);
  assert.equal(matchesMapFilter(bj.getPOI('BJ-BUS-1'), 'transit_safety'), true);
  assert.equal(matchesMapFilter(bj.getPOI('BJ-HEALTH-1'), 'transit_safety'), true);
  assert.equal(matchesMapFilter(bj.getPOI('BJ-A1'), 'all'), true);

  const busGroup = { pois: [bj.getPOI('BJ-BUS-1')].filter(Boolean) };
  assert.equal(facilityGroupMatchesFilter(busGroup, 'transit_safety'), true);
  assert.equal(facilityGroupMatchesFilter(busGroup, 'dining'), false);

  const epH1Facilities = facilitiesOfBuilding(ep.getPOI('EP-H1'), ep.pois);
  assert.ok(epH1Facilities.some(f => f.ref === 'EP-HEALTH-1'), '二坪山 H1 應列出館內健康中心快連');
  assert.deepEqual(facilitiesOfBuilding(ep.getPOI('EP-HEALTH-1'), ep.pois), [], '設施自身不應重複列出館內設施');
});

test('UiIcon：所有介面控制圖示皆對應官方 Bootstrap Icons 來源', async () => {
  const { UI_BOOTSTRAP_ICON } = await import('../app/src/ui/UiIcon.tsx');
  assert.ok(Object.keys(UI_BOOTSTRAP_ICON).length >= 13);
  for (const [kind, biName] of Object.entries(UI_BOOTSTRAP_ICON)) {
    assert.ok(
      fs.existsSync(`node_modules/bootstrap-icons/icons/${biName}.svg`),
      `介面圖示 ${kind} 對應的 Bootstrap Icon 不存在：${biName}`
    );
  }
});

test('CSS 與覆層回歸防護：畫布 SVG 限直屬子元素、選取懸停文字不撞色、頂部照片改用視差與展開漸顯', () => {
  const styles = fs.readFileSync('app/src/ui/styles.css', 'utf8');
  const mapUi = fs.readFileSync('app/src/ui/map-ui.css', 'utf8');
  const mobile = fs.readFileSync('app/src/ui/mobile.css', 'utf8');
  const markers = fs.readFileSync('app/src/ui/markers.css', 'utf8');
  const detail = fs.readFileSync('app/src/ui/PlaceDetail.tsx', 'utf8');
  const mapMarkers = fs.readFileSync('app/src/ui/MapMarkers.tsx', 'utf8');
  const appUi = fs.readFileSync('app/src/ui/App.tsx', 'utf8');
  const sheetHandle = fs.readFileSync('app/src/ui/SheetHandle.tsx', 'utf8');

  const searchBox = fs.readFileSync('app/src/ui/SearchBox.tsx', 'utf8');
  const shareButton = fs.readFileSync('app/src/ui/ShareButton.tsx', 'utf8');
  const dragScroll = fs.readFileSync('app/src/ui/useDragScroll.ts', 'utf8');
  const mapCamera = fs.readFileSync('app/src/ui/useMapCamera.ts', 'utf8');
  const mapView = fs.readFileSync('app/src/ui/IllustratedMapView.tsx', 'utf8');
  const floatingCard = fs.readFileSync('app/src/ui/useFloatingCard.ts', 'utf8');

  assert.equal(/\.illustration-stage\s+svg\b/.test(styles), false, 'styles.css 不可使用後代選擇器 .illustration-stage svg（會把氣泡與縮放鈕內的圖示撐大成 100%）');
  assert.equal(/\.illustration-stage\s+svg\b/.test(mapUi), false, 'map-ui.css 不可使用後代選擇器 .illustration-stage svg');
  assert.match(markers, /\.is-hovered:not\(\.is-selected\)/, 'markers.css 懸停規則不可覆寫選取氣泡的白字');
  assert.equal(/\.illustration-anchor \.anchor-pill\s*\{[^}]*drop-shadow/.test(markers), false, '靜止態建築氣泡不可掛載 SVG drop-shadow 濾鏡，以免縮放與平移掉幀抖動');
  assert.equal(/<foreignObject\b/.test(mapMarkers), false, 'MapMarkers 須以純 SVG 繪製氣泡，不可使用 foreignObject 以免行動版選取氣泡消失');
  assert.equal(/lensScale/.test(mapMarkers), false, 'MapMarkers 不可在平移途中動態縮放非選中氣泡造成畫面呼吸晃動');
  assert.match(mapCamera, /computeComfortTarget/, 'useMapCamera 須以可視安全區判斷切換氣泡時是否需移動鏡頭');
  assert.match(mapCamera, /easeOutCubic/, 'useMapCamera 須使用時間驅動單一緩動曲線同步推進縮放與平移');
  assert.match(mapCamera, /compCenter/, 'useMapCamera 須在 frameInset 改變前補償中心點，避免手機抽屜開合時地圖瞬間跳動');
  assert.match(mapView, /transitionstart/, 'IllustratedMapView 須在手機抽屜高度過渡動畫途中暫停 inset 重算');
  assert.match(mapView, /camera\.isMoving/, 'IllustratedMapView 須於鏡頭移動途中暫停桌機周邊氣泡重排');
  assert.match(floatingCard, /lockedSide/, 'useFloatingCard 須鎖定同一筆選取的擺放側與遲滯緩衝，避免平移中途左右翻邊');
  assert.match(appUi, /sheet-backdrop/, 'App.tsx 清單模式開啟詳情時須提供外部點擊關閉淡幕 .sheet-backdrop');
  assert.match(appUi, /active-search-bar/, 'App.tsx 清單模式查詢時須提供行動端固定搜尋條件列 .active-search-bar');
  assert.match(sheetHandle, /touchmove['"],\s*onTouchMove,\s*\{\s*passive:\s*false\s*\}/, 'SheetHandle 須以非 passive touchmove 阻止下拉抽屜時牽動整個畫面');
  assert.match(mobile, /overscroll-behavior-y:\s*none/, 'mobile.css 須鎖定行動端下拉回彈與重整');
  assert.match(mobile, /--search-suggest-max/, 'mobile.css 須套用依 visualViewport 計算的搜尋建議高度變數');
  assert.match(mobile, /\.immersive\.has-selection\s+\.map-filter-bar/, 'mobile.css 開啟詳情抽屜時須自動收隱地圖快捷篩選列');
  assert.match(mobile, /scroll-margin-top/, 'mobile.css 清單卡片須設定 scroll-margin-top 避開雙層黏性標頭');
  assert.match(mobile, /max-height:\s*500px/, 'mobile.css 須提供橫向手機高度防護規則');
  assert.match(searchBox, /visualViewport/, 'SearchBox 須監聽 visualViewport 適配行動端虛擬鍵盤高度');
  assert.match(shareButton, /copy-toast/, 'ShareButton 複製連結成功時須以 Portal 顯示浮動確認提示 .copy-toast');
  assert.match(dragScroll, /dataset\.fade/, 'useDragScroll 須維護橫滑容器左右漸隱狀態 data-fade');
  assert.equal(fs.existsSync('app/src/ui/PhotoLightbox.tsx'), false, '已移除全螢幕燈箱元件，不再保留 PhotoLightbox.tsx');
  assert.match(detail, /place-hero-media/, 'PlaceDetail 頂部圖片須具備視差捲動容器 .place-hero-media');
  assert.match(mobile, /--hero-h/, 'mobile.css 須支援抽屜展開與拖曳漸顯高度變數 --hero-h');
});


