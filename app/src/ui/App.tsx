import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Chip, Separator, Spinner, ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { ty } from './typography';
import { createDataProvider, loadDataProvider, displayName } from '../data/dataProvider';
import type { CampusIllustration, Category, Floor } from '../data/types';
import { campuses } from '../data/campuses';
import { connectUrl, store } from '../store/store';
import { IllustratedMapView } from './IllustratedMapView';
import { MapIcon } from './MapIcon';
import { recordSearch, track } from '../analytics/track';
import { useLanguage } from './i18n';
import { registerCampusTools } from '../integrations/webmcp';
import { browseItems, listGroups } from '../data/listGroups';
import type { ListGroup, ListItem } from '../data/listGroups';
import type { Timetable } from '../data/timetable';
import { departuresAt, upcomingDepartures } from '../data/timetable';
import { ArrivalHint } from './ArrivalHint';
import { ResultCard, categoryNames, categoryNamesEn, categoryShort, categoryShortEn } from './ResultCard';
import { SearchBox, openSearch } from './SearchBox';
import { PlaceDetail } from './PlaceDetail';
import type { PlacePhoto } from '../data/staticData';
import { loadPhotos, loadTimetable } from '../data/staticData';
import { SheetHandle } from './SheetHandle';
import type { SheetLevel } from './SheetHandle';
import type { Suggestion } from '../data/searchAssist';

type Provider = ReturnType<typeof createDataProvider>;

// 同一樓層的不同分區合併在同一個樓層標題下，內部再分區顯示，閱讀優化。
function groupFloors(floors: Floor[]) {
  const order: string[] = [];
  const map = new Map<string, Floor[]>();
  for (const floor of floors) {
    if (!map.has(floor.f)) {
      map.set(floor.f, []);
      order.push(floor.f);
    }
    map.get(floor.f)!.push(floor);
  }
  return order.reverse().map(f => ({ f, entries: map.get(f)! }));
}

export function App() {
  const { language, setLanguage, t } = useLanguage();
  const [provider, setProvider] = useState<Provider | null>(null);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const campus = campuses[state.campus];
  const campusLabel = t(campus.label, state.campus === 'bajia' ? 'Bajia Campus' : 'Erping Campus');
  const [draft, setDraft] = useState('');
  const [mapLayers, setMapLayers] = useState<Exclude<Category, 'all'>[]>(['dining', 'teaching', 'admin', 'service']);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  // 從搜尋建議選取時附帶的提醒（例如教室房號未建檔），只在同一筆仍選取時顯示。
  const [pickNote, setPickNote] = useState<{ ref: string; note: string } | null>(null);
  // 手機詳情抽屜三段高度：0 摘要（名稱、命中的樓層）、1 半屏（全部樓層）、2 全屏；每次換選取都回到摘要。
  // 桌面沒有抽屜，只用「是否展開全部樓層」。
  const [sheet, setSheet] = useState<SheetLevel>(0);
  // 桌面（≥721px）地圖檢視：詳情卡片跟隨選取的氣泡；手機維持底部抽屜
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 721px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 721px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // 選取氣泡在螢幕上的外框 [左, 上, 右, 下]
  const [anchorPos, setAnchorPos] = useState<[number, number, number, number] | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [panelSize, setPanelSize] = useState<[number, number]>([300, 0]);
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    // 量內容的自然高度（卡片被 maxHeight 限住時，內文區會捲動；要用未截斷的高度決定往上移多少）
    const measure = () => {
      const body = el.querySelector('.place-body');
      setPanelSize([el.offsetWidth, body ? el.offsetHeight - body.clientHeight + body.scrollHeight : el.offsetHeight]);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [state.selectedRef, !!provider, state.viewMode]);
  // 實景照片（data/photos.json，選填）：沒有照片時詳情改用插畫示意
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  // 站牌表定時刻（八甲 bus-timetable.json、二坪山 bus-timetable-erping.json，選填）：讀不到就不顯示，不影響其他功能
  const [timetable, setTimetable] = useState<Timetable | null>(null);
  useEffect(() => {
    let active = true;
    setTimetable(null);
    loadTimetable(state.campus).then(value => {
      if (active) setTimetable(value);
    });
    return () => {
      active = false;
    };
  }, [state.campus]);
  useEffect(() => {
    loadPhotos().then(setPhotos);
  }, []);
  useEffect(() => {
    setSheet(0);
  }, [state.selectedRef]);
  const lastTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => connectUrl(), []);
  // 清單模式只有名錄區捲動：量出它的捲軸寬度，讓固定的查詢列與頁尾右緣和名錄內容對齊
  useEffect(() => {
    const ws = document.querySelector<HTMLElement>('.app-frame:not(.immersive) .workspace');
    const root = document.documentElement;
    if (!ws) {
      root.style.removeProperty('--list-scrollbar');
      return;
    }
    const measure = () => root.style.setProperty('--list-scrollbar', `${ws.offsetWidth - ws.clientWidth}px`);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ws);
    return () => ro.disconnect();
  }, [state.viewMode, campus.available, provider]);
  useEffect(() => (provider ? registerCampusTools(provider) : undefined), [provider]);
  useEffect(() => {
    setDraft(state.query);
  }, [state.query, state.campus]);
  // 只提供淺色主題（index.html 固定 data-theme=light），不再提供深淺切換
  useEffect(() => {
    document.title = t(`${campusLabel}地圖｜國立聯合大學`, `${campusLabel} | National United University`);
  }, [campusLabel, language]);
  // 各校區各自一份名錄：切換校區時重新載入（ADR-043）
  const providerCampus = provider?.pois[0]?.campus ?? null;
  useEffect(() => {
    if (!campus.available || (provider && providerCampus === state.campus)) return;
    let active = true;
    setError('');
    if (provider) setProvider(null);
    loadDataProvider(state.campus)
      .then(value => {
        if (!active) return;
        setProvider(value);
        if (store.getState().selectedRef && !value.getPOI(store.getState().selectedRef!))
          store.setState({ selectedRef: null });
      })
      .catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : '資料載入失敗。');
      });
    return () => {
      active = false;
    };
  }, [attempt, campus.available, provider, providerCampus, state.campus]);
  // 插畫還沒到位的校區（二坪山）：地圖模式停用，自動改用清單
  const mapReady = !!provider?.illustration;
  useEffect(() => {
    if (provider && !provider.illustration && state.viewMode === 'map') store.setState({ viewMode: 'list' });
  }, [provider, state.viewMode]);
  // 清單篩選只有三類（listGroups）；網址帶的其他分類一律視為全部
  const listCat: ListGroup | 'all' = listGroups.some(g => g.id === state.activeCat)
    ? (state.activeCat as ListGroup)
    : 'all';
  const searchCat = state.viewMode === 'map' || listCat === 'other' ? 'all' : listCat;
  const allResults = campus.available ? (provider?.search(state.query, searchCat) ?? []) : [];
  // 不搜尋時的清單瀏覽卡片（行政單位／系所・教室／餐飲・設施）
  const browse = useMemo(() => (provider ? browseItems(provider.pois, provider.services) : []), [provider]);
  // 「其他」不是名錄分類，搜尋時以瀏覽分組的 ref 篩出
  const otherRefs = useMemo(
    () => new Set(browse.filter(item => item.group === 'other').map(item => item.ref)),
    [browse],
  );
  const results =
    state.viewMode === 'list' && listCat === 'other' ? allResults.filter(r => otherRefs.has(r.poi.ref)) : allResults;
  const browsing = state.viewMode === 'list' && !state.query;
  const shownBrowse = browse.filter(item => listCat === 'all' || item.group === listCat);
  // 可上車的站牌：時刻表裡有發車班次的站（只能下車的站不在內）
  const boardingRefs = useMemo(
    () => new Set(timetable ? Object.values(timetable.kinds).flatMap(k => k.stops) : []),
    [timetable],
  );
  // 只能下車的站：依插畫上的站牌位置找最近的可上車站，提示改到那裡搭乘
  const boardAt = useMemo(() => {
    const ill = provider?.illustration,
      alight = timetable?.alightOnly;
    if (!ill || !alight || !provider) return {} as Record<string, { ref: string; name: string }>;
    const pos = (ref: string) => {
      const a = ill.anchors.find(x => x.ref === ref);
      return a ? [a.x * ill.width, a.y * ill.height] : null;
    };
    return Object.fromEntries(
      Object.keys(alight).flatMap(ref => {
        const from = pos(ref);
        const best = [...boardingRefs]
          .map(r => ({ r, p: pos(r) }))
          .filter(x => from && x.p)
          .sort(
            (a, b) =>
              Math.hypot(a.p![0] - from![0], a.p![1] - from![1]) - Math.hypot(b.p![0] - from![0], b.p![1] - from![1]),
          )[0];
        const target = best?.r ?? timetable!.baseStop;
        const poi = provider.getPOI(target);
        return poi ? [[ref, { ref: target, name: poi.name }]] : [];
      }),
    );
  }, [provider, timetable, boardingRefs]);
  const listCount = browsing ? shownBrowse.length : results.length;
  // 現場 QR 碼的「你在這裡」：位置、最近的 3 棟建築、站牌的下一班或改搭提示
  const herePoi = campus.available && state.hereRef ? (provider?.getPOI(state.hereRef) ?? null) : null;
  const hereInfo = useMemo(() => {
    const ill = provider?.illustration;
    if (!herePoi || !ill || !provider) return null;
    const at = ill.anchors.find(a => a.ref === herePoi.ref);
    const nearby = at
      ? ill.anchors
          .map(a => ({ a, p: provider.getPOI(a.ref) }))
          .filter(x => x.p?.kind === 'building')
          .sort(
            (m, n) =>
              Math.hypot((m.a.x - at.x) * ill.width, (m.a.y - at.y) * ill.height) -
              Math.hypot((n.a.x - at.x) * ill.width, (n.a.y - at.y) * ill.height),
          )
          .slice(0, 3)
          .map(x => x.p!)
      : [];
    let nextText: string | null = null;
    const alight = timetable?.alightOnly?.[herePoi.ref];
    if (alight)
      nextText = t(
        `${alight}，請至鄰近的${boardAt[herePoi.ref]?.name ?? '八甲圓環站'}搭乘。`,
        `Drop-off only; board at ${boardAt[herePoi.ref]?.name ?? 'the roundabout stop'}.`,
      );
    else if (timetable && departuresAt(timetable, herePoi.ref).length) {
      const d = upcomingDepartures(timetable, herePoi.ref, new Date(), 1)[0];
      const kind = d ? timetable.kinds[d.kind] : null;
      nextText =
        d && kind
          ? t(
              `下一班 ${d.time}　${kind.name}・往 ${d.to}（表定）`,
              `Next ${d.time} ${kind.nameEn} to ${d.to} (scheduled)`,
            )
          : t('今日表定班次已結束。', 'No more scheduled departures today.');
    }
    return { nearby, nextText };
  }, [herePoi, provider, timetable, boardAt, t]);
  // 同一棟建築可能有多張卡（各系、教室）共用同一個 ref：只標示實際點的那張；
  // 從網址或地圖選取時沒有點過卡，就標示該建築的第一張卡
  // 實際點過的卡（只在清單模式）：詳情據此標示該系辦／教室所在樓層
  const pickedItem =
    state.viewMode === 'list' && state.selectedRef
      ? browse.find(item => item.key === pickedKey && item.ref === state.selectedRef)
      : undefined;
  const activeKey = state.selectedRef
    ? ((
        browse.find(item => item.key === pickedKey && item.ref === state.selectedRef) ??
        browse.find(item => item.ref === state.selectedRef)
      )?.key ?? null)
    : null;
  const browseCard = (item: ListItem) => (
    <ResultCard
      key={item.key}
      item={item}
      selected={item.key === activeKey}
      onSelect={ref => {
        setPickedKey(item.key);
        select(ref);
      }}
    />
  );
  const selected = campus.available && state.selectedRef ? provider?.getPOI(state.selectedRef) : null;
  // 3 層以內的建築不收合樓層（展開鈕也不顯示）；有登錄單位的樓層才算
  const expanded =
    sheet > 0 || (!!selected && new Set(selected.floors.filter(f => f.units.length).map(f => f.f)).size <= 3);
  const parent = selected?.buildingRef ? provider?.getPOI(selected.buildingRef) : null;
  const sections = selected ? (provider?.sectionsOf(selected.ref) ?? []) : [];
  const selectedResult = results.find(r => r.poi.ref === state.selectedRef);
  // 地圖要捲到並標示的熱區：設施有自己的點就用自己的，否則用所屬建築
  const focusRef = selected
    ? provider?.illustration?.anchors.some(a => a.ref === selected.ref)
      ? selected.ref
      : selected.kind === 'building'
        ? selected.ref
        : (selected.buildingRef ?? selected.location?.buildingRef ?? selected.ref)
    : null;
  const floorGroups = selected ? groupFloors(selected.floors) : [];
  // 樓層使用屬性：未標＝繼承整棟主分類；分區樓層繼承分區分類。只在與整棟不同時於清單標記。
  const sectionCatByRef = new Map(sections.map(s => [s.ref, s.cat]));
  const floorCatOf = (entry: Floor) =>
    entry.cat ?? (entry.sectionRef ? (sectionCatByRef.get(entry.sectionRef) ?? selected!.cat) : selected!.cat);
  // 手機的搜尋欄平常收起：焦點回到頂部列的放大鏡，不要讓搜尋欄自己展開
  const searchFocusTarget = () =>
    window.matchMedia('(max-width: 720px)').matches
      ? document.querySelector<HTMLElement>('.search-trigger')
      : document.getElementById('campus-search');
  const select = (ref: string) => {
    lastTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    store.setState({ selectedRef: ref });
    track('poi_open');
    requestAnimationFrame(() => {
      detailHeading.current?.focus();
    });
  };
  const closeDetail = () => {
    store.setState({ selectedRef: null });
    requestAnimationFrame(() => {
      const target = lastTrigger.current?.isConnected ? lastTrigger.current : searchFocusTarget();
      target?.focus();
    });
  };
  const submitText = (query: string) => {
    if (!campus.available) return;
    setMapLayers(['dining', 'teaching', 'admin', 'service']);
    // 搜尋為全域；先前分類不應隱藏業務關鍵字的有效答案。
    const matches = provider?.search(query) ?? [];
    store.setState({
      query,
      activeCat: 'all',
      selectedRef: state.viewMode === 'map' && query && matches.length ? matches[0].poi.ref : null,
    });
    if (query) recordSearch(matches.length);
  };
  const pick = (s: Suggestion, query: string) => {
    if (!campus.available) return;
    setMapLayers(['dining', 'teaching', 'admin', 'service']);
    recordSearch(1);
    setPickNote(s.note ? { ref: s.ref, note: s.note } : null);
    // 地圖檢視保留全部標記作為周遭參照；清單檢視以輸入文字篩選。
    lastTrigger.current = searchFocusTarget();
    store.setState({
      query: state.viewMode === 'map' || s.kind === 'classroom' ? '' : query,
      activeCat: 'all',
      selectedRef: s.ref,
    });
    track('poi_open');
    requestAnimationFrame(() => {
      detailHeading.current?.focus({ preventScroll: true });
    });
  };
  const reset = () => {
    setMapLayers(['dining', 'teaching', 'admin', 'service']);
    setDraft('');
    store.setState({ query: '', activeCat: 'all', selectedRef: null });
    requestAnimationFrame(() => searchFocusTarget()?.focus());
  };

  // 卡片跟隨：依序嘗試右側、左側、上方、下方，取第一個放得下又不蓋住氣泡的位置；都放不下時退回較寬的一側。
  // 卡片限制在畫面內（頂部工具列以下），小箭頭指向氣泡。
  const follow = wide && state.viewMode === 'map' && campus.available && !!provider && !error;
  let floatStyle: React.CSSProperties | undefined,
    floatSide = '';
  if (follow && selected && anchorPos) {
    // CONTROLS：右下縮放按鈕所佔的寬度，卡片放右側時不蓋住它
    const GAP = 22,
      M = 12,
      TOP = 76,
      CONTROLS = 70,
      [cw, chRaw] = panelSize,
      vw = window.innerWidth,
      vh = window.innerHeight;
    const ch = Math.min(chRaw, vh - TOP - M);
    const [bl, bt, br, bb] = anchorPos,
      cx = (bl + br) / 2,
      cy = (bt + bb) / 2;
    const clampX = (x: number) => Math.min(Math.max(x, M), vw - CONTROLS - cw);
    const sideTop = Math.min(Math.max(cy - 80, TOP), Math.max(TOP, vh - ch - M));
    if (br + GAP + cw <= vw - CONTROLS || bl - GAP - cw >= M) {
      const right = br + GAP + cw <= vw - CONTROLS;
      floatSide = right ? 'is-right' : 'is-left';
      floatStyle = {
        left: right ? br + GAP : bl - GAP - cw,
        top: sideTop,
        maxHeight: vh - sideTop - M,
        ['--caret-y' as string]: `${Math.min(Math.max(cy - sideTop, 20), Math.max(20, ch - 20))}px`,
      };
    } else if (bt - GAP - ch >= TOP || bb + GAP + ch <= vh - M) {
      // 左右都放不下（窄視窗或氣泡很寬）：放在氣泡上方或下方，水平對齊氣泡
      const above = bt - GAP - ch >= TOP,
        left = clampX(cx - cw / 2),
        top = above ? bt - GAP - ch : bb + GAP;
      floatSide = above ? 'is-above' : 'is-below';
      floatStyle = {
        left,
        top,
        maxHeight: above ? ch : vh - top - M,
        ['--caret-x' as string]: `${Math.min(Math.max(cx - left, 20), cw - 20)}px`,
      };
    } else {
      const right = vw - CONTROLS - br > bl;
      floatSide = right ? 'is-right' : 'is-left';
      floatStyle = {
        left: right ? Math.min(br + GAP, vw - CONTROLS - cw) : Math.max(M, bl - GAP - cw),
        top: sideTop,
        maxHeight: vh - sideTop - M,
        ['--caret-y' as string]: `${Math.min(Math.max(cy - sideTop, 20), Math.max(20, ch - 20))}px`,
      };
    }
  }
  const detailPanel = (
    <aside
      ref={panelRef}
      style={floatStyle}
      className={`detail-panel ${expanded ? 'is-expanded' : 'is-compact'} sheet-${sheet}${floatStyle ? ` is-floating ${floatSide}` : ''}`}
      aria-label={t('地點詳情', 'Place details')}
    >
      {selected && <SheetHandle panel={panelRef} level={sheet} setLevel={setSheet} onClose={closeDetail} />}
      {selected ? (
        <PlaceDetail
          selected={selected}
          parent={parent}
          sections={sections}
          result={selectedResult}
          floorGroups={floorGroups}
          floorCatOf={floorCatOf}
          unitNamesEn={provider?.unitNamesEn}
          pickNote={pickNote?.ref === selected.ref ? pickNote.note : null}
          focusUnits={pickedItem?.units}
          timetable={timetable}
          boardAt={selected && boardAt[selected.ref] ? boardAt[selected.ref] : null}
          expanded={expanded}
          onToggleExpanded={() => setSheet(v => (v ? 0 : 1))}
          onShowOnMap={state.viewMode === 'list' && mapReady ? () => store.setState({ viewMode: 'map' }) : undefined}
          illustrationHero={state.viewMode === 'list'}
          onClose={closeDetail}
          onSelect={select}
          illustration={provider?.illustration ?? null}
          focusRef={focusRef}
          photo={
            photos.find(ph => ph.ref === selected.ref) ??
            (focusRef ? photos.find(ph => ph.ref === focusRef) : undefined) ??
            null
          }
          headingRef={detailHeading}
        />
      ) : (
        <div className="directory-intro">
          <span className={ty('body-xs', { muted: true, weight: 'semibold' })}>
            {t('國立聯合大學', 'National United University')}
          </span>
          <h2 className={ty('h3')}>{campusLabel}</h2>
          <p className={ty('body-sm', { muted: true })}>
            {t('從建築找到樓層，', 'Find a building and its floors.')}
            <br />
            {t('從需求找到服務。', 'Find the service you need.')}
          </p>
          <div className="directory-stats">
            <div>
              <strong className={ty('h3')}>{provider?.counts.buildings}</strong>
              <span className={ty('body-xs', { muted: true })}>{t('筆建築名錄', 'buildings')}</span>
            </div>
            <div>
              <strong className={ty('h3')}>{provider?.counts.sections}</strong>
              <span className={ty('body-xs', { muted: true })}>{t('個分區', 'sections')}</span>
            </div>
            <div>
              <strong className={ty('h3')}>{provider?.counts.facilities}</strong>
              <span className={ty('body-xs', { muted: true })}>{t('個服務點', 'services')}</span>
            </div>
          </div>
          <Separator className="intro-divider" />
          <h3 className={ty('h6')}>{t('不知道單位名稱？', 'Not sure which office?')}</h3>
          <p className={ty('body-sm', { muted: true })}>
            {t(
              '直接搜尋「冷氣壞了」或「報修」，也能找到承辦單位。',
              'Search by service or office name to find the right place.',
            )}
          </p>
          <p className={`intro-hint ${ty('body-xs', { muted: true })}`}>
            {t('選擇左側地點，查看位置與樓層明細。', 'Select a place to see its location and floors.')}
          </p>
        </div>
      )}
    </aside>
  );

  // 載入名錄期間也用滿版地圖的版面（顯示地圖骨架），避免先閃過另一套版面
  const immersive = state.viewMode === 'map' && campus.available && !error;
  return (
    <div
      className={`app-frame ${immersive ? 'immersive' : campus.available && !error ? 'list-mode' : ''} ${selected ? 'has-selection' : ''}`}
    >
      <a href="#main" className="skip-link">
        {t('跳至地點名錄', 'Skip to directory')}
      </a>
      <header className="topbar">
        <div className="topbar-start">
          {/* 可見文字即無障礙名稱（語音操控說出看到的字就能點）；「首頁」只給螢幕閱讀器 */}
          <a className="identity" href="./">
            <span className="wordmark">
              NUU<span>＋</span>
            </span>
            <Separator orientation="vertical" className="identity-separator" />
            <span className="identity-text">
              <span className={ty('body-sm', { weight: 'semibold' })}>
                {t('國立聯合大學', 'National United University')}
              </span>
              <small className={ty('body-xs', { muted: true })}>{t('校園導覽', 'CAMPUS EXPLORER')}</small>
            </span>
            <span className="sr-only">{t('（首頁）', ' (home)')}</span>
          </a>
          {/* 校區切換：簡單的「八甲 / 二坪」文字切換，目前校區以綠色粗體加底線標示；放在頂部列的排版流中，不會壓到校名 */}
          <ToggleButtonGroup
            className="campus-toggle"
            aria-label={t('切換校區', 'Switch campus')}
            selectionMode="single"
            disallowEmptySelection
            size="sm"
            selectedKeys={[state.campus]}
            onSelectionChange={keys => {
              const next = [...keys][0];
              if (next === 'bajia' || next === 'erping') store.setState({ campus: next });
            }}
          >
            <ToggleButton id="bajia">
              {t('八甲', 'Bajia')}
              <span className="sr-only">{t('校區', ' Campus')}</span>
            </ToggleButton>
            <ToggleButton id="erping">
              {t('二坪', 'Erping')}
              <span className="sr-only">{t('山校區', ' Campus')}</span>
            </ToggleButton>
          </ToggleButtonGroup>
        </div>
        <div className="header-actions">
          {/* 手機：搜尋欄收起時的入口；點了直接聚焦（同一個手勢內聚焦，手機鍵盤才會跳出），搜尋欄隨之展開 */}
          {campus.available && (
            <Button
              variant="ghost"
              isIconOnly
              className="search-trigger"
              aria-label={t('搜尋', 'Search')}
              aria-controls="campus-search"
              data-active={!!state.query || undefined}
              onPress={openSearch}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16 16l4.5 4.5" />
              </svg>
            </Button>
          )}
          {/* 清單／地圖切換：頂部列的兩個圖示鈕（原本在左下角） */}
          {campus.available && (
            <ToggleButtonGroup
              className="view-toggle"
              aria-label={t('檢視方式', 'View')}
              selectionMode="single"
              disallowEmptySelection
              size="sm"
              selectedKeys={[state.viewMode]}
              onSelectionChange={keys => {
                const mode = [...keys][0];
                if (mode === 'list' || mode === 'map') store.setState({ viewMode: mode });
              }}
            >
              <ToggleButton id="list" isIconOnly aria-label={t('清單', 'List')}>
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M7 5h10M7 10h10M7 15h10" />
                  <circle cx="3.5" cy="5" r="1.1" />
                  <circle cx="3.5" cy="10" r="1.1" />
                  <circle cx="3.5" cy="15" r="1.1" />
                </svg>
              </ToggleButton>
              <ToggleButton
                id="map"
                isIconOnly
                aria-label={
                  mapReady || !provider ? t('地圖', 'Map') : t('地圖（插畫製作中）', 'Map (illustration in progress)')
                }
                isDisabled={!!provider && !mapReady}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M2.5 5.2 7 3.5l6 2 4.5-1.7v11L13 16.5l-6-2-4.5 1.7Z" />
                  <path d="M7 3.5v11M13 5.5v11" />
                </svg>
              </ToggleButton>
            </ToggleButtonGroup>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="language-toggle"
            onPress={() => setLanguage(language === 'en' ? 'zh-Hant' : 'en')}
          >
            <span className="lang-long" lang={language === 'en' ? 'zh-Hant' : 'en'}>
              {language === 'en' ? '中文' : 'English'}
            </span>
            <span className="sr-only">{t('（切換為英文）', ' (switch to Traditional Chinese)')}</span>
            <span className="lang-short" lang={language === 'en' ? 'zh-Hant' : 'en'}>
              {language === 'en' ? '中' : 'EN'}
            </span>
          </Button>
          <span className="campus-label">
            {campusLabel} <span>{campus.code}</span>
          </span>
        </div>
      </header>
      <main id="main" className="app-shell">
        <section className="find-section" aria-labelledby="find-heading">
          <div className="section-intro">
            <div>
              <p className="eyebrow">
                {t(
                  state.campus === 'bajia' ? '漫步八甲' : '探索二坪山',
                  state.campus === 'bajia' ? 'A WALK THROUGH BAJIA' : 'EXPLORE ERPING',
                )}
              </p>
              <h1 id="find-heading">{t('在校園，找到你的方向。', 'Find your way around campus.')}</h1>
            </div>
          </div>
          {campus.available && (
            <>
              {/* 查詢與清單篩選左右排列（清單模式）；篩選只有三類，再點一次同一類回到全部 */}
              <div className="find-row">
                <SearchBox
                  provider={provider}
                  draft={draft}
                  setDraft={setDraft}
                  onPick={pick}
                  onSubmitText={submitText}
                  onNoResult={() => recordSearch(0)}
                  preferPick={state.viewMode === 'map'}
                />
                {state.viewMode !== 'map' && (
                  // 篩選：一次只選一類；再按一次目前的類別回到全部（按鈕維持「按下／未按下」的語意）
                  <ToggleButtonGroup
                    className="categories"
                    aria-label={t('地點分類', 'Place categories')}
                    selectionMode="multiple"
                    isDetached
                    selectedKeys={listCat === 'all' ? [] : [listCat]}
                    onSelectionChange={keys => {
                      const next = [...keys].find(k => k !== listCat);
                      store.setState({ activeCat: (next as ListGroup | undefined) ?? 'all', selectedRef: null });
                      track('category_select');
                    }}
                  >
                    {listGroups.map(group => (
                      <ToggleButton key={group.id} id={group.id} className="category-button">
                        <MapIcon kind={group.id} />
                        <span className="category-label">{t(group.name, group.nameEn)}</span>
                      </ToggleButton>
                    ))}
                  </ToggleButtonGroup>
                )}
              </div>
            </>
          )}
        </section>
        {!campus.available ? (
          <section className="empty-state campus-empty" aria-labelledby="campus-pending-heading">
            <h2 id="campus-pending-heading" className={ty('h4')}>
              {t('二坪山校區尚未開放', 'Erping Campus is not available yet')}
            </h2>
            <p className={ty('body-sm', { muted: true })}>
              {t('目前可查詢八甲校區的建築、單位與服務。', 'Explore buildings, offices and services at Bajia Campus.')}
            </p>
            <Button variant="outline" className="empty-action" onPress={() => store.setState({ campus: 'bajia' })}>
              {t('前往八甲校區', 'Go to Bajia Campus')}
            </Button>
          </section>
        ) : error ? (
          <section className="empty-state" role="alert">
            <h2 className={ty('h4')}>{t('暫時無法開啟名錄', 'Directory unavailable')}</h2>
            <p className={ty('body-sm', { muted: true })}>{error}</p>
            <Button variant="outline" className="empty-action" onPress={() => setAttempt(attempt + 1)}>
              {t('重新載入', 'Retry')}
            </Button>
          </section>
        ) : !provider ? (
          <p className="loading" role="status">
            <Spinner size="sm" />
            {t('正在載入八甲校園名錄…', 'Loading the directory…')}
          </p>
        ) : (
          <div className={`workspace ${state.viewMode === 'map' ? 'map-workspace' : ''}`}>
            <section
              className="results-panel"
              aria-label={state.viewMode === 'list' ? t('地點搜尋結果', 'Search results') : t('校園地圖', 'Campus map')}
            >
              <div className="results-heading">
                <h2 className={ty('h5')}>
                  {state.viewMode === 'map'
                    ? t('校園地圖', 'Campus map')
                    : state.query
                      ? `「${state.query}」`
                      : listCat === 'all'
                        ? t('校園名錄', 'Directory')
                        : t(
                            listGroups.find(g => g.id === listCat)!.name,
                            listGroups.find(g => g.id === listCat)!.nameEn,
                          )}
                  <Chip size="sm">
                    {state.viewMode === 'map'
                      ? t('插畫探索', 'Illustrated guide')
                      : t(`${listCount} 筆`, `${listCount} places`)}
                  </Chip>
                </h2>
                {(state.query || listCat !== 'all') && (
                  <Button variant="ghost" size="sm" className="text-button" onPress={reset}>
                    {t('清除篩選', 'Clear filters')}
                  </Button>
                )}
              </div>
              <p className="sr-only" role="status">
                {t(`找到 ${listCount} 筆`, `${listCount} places found`)}
              </p>
              {state.viewMode === 'map' && herePoi && hereInfo && !selected && (
                <ArrivalHint
                  here={herePoi}
                  nearby={hereInfo.nearby}
                  nextText={hereInfo.nextText}
                  onView={() => select(herePoi.ref)}
                  onSelect={select}
                  onClose={() => store.setState({ hereRef: null })}
                />
              )}
              {state.viewMode === 'map' && (
                <IllustratedMapView
                  illustration={provider.illustration}
                  results={results}
                  selectedRef={state.selectedRef}
                  focusRef={focusRef}
                  onSelect={select}
                  layers={mapLayers}
                  follow={follow}
                  onFocusScreen={setAnchorPos}
                  boardingRefs={boardingRefs}
                  onBackgroundClick={selected ? closeDetail : undefined}
                  hereRef={herePoi ? herePoi.ref : null}
                  searching={!!state.query}
                />
              )}
              {browsing &&
                (listCat === 'all' ? (
                  // 全部：三類分段列出，各段有標題與筆數
                  <div className="list-groups">
                    {listGroups.map(group => (
                      <section key={group.id} className="list-group" aria-labelledby={`list-${group.id}`}>
                        <h3 id={`list-${group.id}`} className={ty('h6')}>
                          {t(group.name, group.nameEn)}
                          <Chip size="sm">{browse.filter(item => item.group === group.id).length}</Chip>
                        </h3>
                        <ul className="result-grid">
                          {browse.filter(item => item.group === group.id).map(item => browseCard(item))}
                        </ul>
                      </section>
                    ))}
                  </div>
                ) : (
                  <ul className="result-grid">{shownBrowse.map(item => browseCard(item))}</ul>
                ))}
              {state.viewMode === 'list' &&
                !browsing &&
                (results.length ? (
                  <ul className="result-grid">
                    {results.map(result => (
                      <ResultCard
                        key={result.poi.ref}
                        result={result}
                        query={state.query}
                        services={provider.services}
                        selected={result.poi.ref === state.selectedRef}
                        onSelect={select}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state">
                    <span className="empty-mark" aria-hidden="true">
                      ⌕
                    </span>
                    <h3 className={ty('h5')}>{t('目前沒有符合的地點', 'No matching places')}</h3>
                    <p className={ty('body-sm', { muted: true })}>
                      {t(
                        '試試建築代號、單位名稱，或改用其他關鍵字。',
                        'Try a building code, office name or another keyword.',
                      )}
                      <br />
                      {t('未收錄的服務不代表校內沒有提供。', 'Some campus services may not be listed yet.')}
                    </p>
                    <Button variant="outline" className="empty-action" onPress={reset}>
                      {t('回到全部地點', 'Show all places')}
                    </Button>
                  </div>
                ))}
            </section>
            {detailPanel}
          </div>
        )}
        <footer className={`footer ${ty('body-xs', { muted: true })}`}>
          <span>
            {t('國立聯合大學', 'National United University')} · {campusLabel}
          </span>
          {campus.available && (
            <span>
              {t('名錄資料：啟動包 2026.09.11 · 位置待校方複核', 'Directory: 2026.09.11 · Locations pending review')}
            </span>
          )}
          <span className="local-label">{t('預覽版・資料尚未核實', 'Preview · data unverified')}</span>
        </footer>
      </main>
    </div>
  );
}
