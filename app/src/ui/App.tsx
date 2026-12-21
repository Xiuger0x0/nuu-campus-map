import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Category, Floor, MatchedClassroom } from '../data/types';
import { campuses } from '../data/campuses';
import type { Campus } from '../data/campuses';
import { connectUrl, store } from '../store/store';
import { IllustratedMapView } from './IllustratedMapView';
import { MapIcon } from './MapIcon';
import { UiIcon } from './UiIcon';
import { recordSearch, track } from '../analytics/track';
import { useLanguage } from './i18n';
import { registerCampusTools } from '../integrations/webmcp';
import { browseItems, countBrowseItems, listGroups } from '../data/listGroups';
import type { ListGroup, ListItem } from '../data/listGroups';
import { computeBoardAt, computeHereInfo, groupFloors, resolveFocusRef } from '../data/campusDerived';
import { crossCampusLookup, findCounterpartPlaces, suggestions } from '../data/searchAssist';
import type { Suggestion } from '../data/searchAssist';
import { ArrivalHint } from './ArrivalHint';
import { SearchBox } from './SearchBox';
import { PlaceDetail } from './PlaceDetail';
import { SheetHandle } from './SheetHandle';
import type { SheetLevel } from './SheetHandle';
import { useCampusData } from './useCampusData';
import { useFloatingCard } from './useFloatingCard';
import type { AnchorBox } from './useFloatingCard';
import { useDragScroll } from './useDragScroll';
import { TopBar } from './TopBar';
import { DirectoryList } from './DirectoryList';
import { DirectoryIntro } from './DirectoryIntro';
import { facilitiesOfBuilding, listCatToMapFilter, MAP_FILTERS, mapFilterToListCat, matchesMapFilter } from './mapFilter';
import type { MapFilter } from './mapFilter';

const ALL_LAYERS: Exclude<Category, 'all'>[] = ['dining', 'teaching', 'admin', 'service'];

export function App() {
  const { language, t } = useLanguage();
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const campus = campuses[state.campus];
  const campusLabel = t(campus.label, state.campus === 'bajia' ? 'Bajia Campus' : 'Erping Campus');

  const { provider, otherProvider, timetable, photos, error, retry } = useCampusData(state.campus, campus.available);
  const [draft, setDraft] = useState(state.query);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  // 從搜尋建議選取時附帶的提醒（例如教室房號未建檔），只在同一筆仍選取時顯示。
  const [pickNote, setPickNote] = useState<{ ref: string; note: string } | null>(null);
  // 記錄地圖模式點選建議時的原始查詢詞，讓詳情卡能判斷是否為雙校區服務並提示對口據點
  const [pickedQuery, setPickedQuery] = useState<{ ref: string; query: string } | null>(null);
  // 僅在搜尋命中教室代碼時保留該筆教室資訊，平時瀏覽不露出大量代碼
  const [pickedClassroom, setPickedClassroom] = useState<{ ref: string; classroom: MatchedClassroom } | null>(null);
  // 手機詳情抽屜三段高度：0 摘要、1 半屏、2 全屏；每次換選取都回到摘要。
  const [sheet, setSheet] = useState<SheetLevel>(0);
  const [anchorPos, setAnchorPos] = useState<AnchorBox | null>(null);
  // 地圖模式的快捷聚焦篩選（不隱藏其他氣泡，以聚光燈方式突顯對應建築或設施）
  const [mapFilter, setMapFilter] = useState<MapFilter>('all');
  // 點擊左上角品牌重置時遞增，讓插畫地圖平滑回到預設全景而不整頁重整
  const [resetSeq, setResetSeq] = useState(0);
  const [showScrollTop, setShowScrollTop] = useState(false);
  // 跨校區一鍵查詢：切換校區且目標校區資料載入後自動定位到指定地點或查詢結果
  const pendingCrossQuery = useRef<{ campus: Campus; query: string; targetRef?: string } | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const lastTrigger = useRef<HTMLElement | SVGElement | null>(null);
  const mapFilterRef = useRef<HTMLDivElement>(null);
  const listCatRef = useRef<HTMLDivElement>(null);
  useDragScroll(mapFilterRef, [state.viewMode, campus.available, !!provider, !state.query]);
  useDragScroll(listCatRef, [state.viewMode, campus.available]);

  useEffect(() => connectUrl(), []);
  useEffect(() => { setSheet(0); }, [state.selectedRef]);
  // 切換校區時統一清掉暫態 UI，避免殘留上一校區的卡片定位或提醒
  useEffect(() => {
    setPickedKey(null);
    setPickNote(null);
    setPickedQuery(null);
    setPickedClassroom(null);
    setAnchorPos(null);
    setSheet(0);
    setMapFilter('all');
  }, [state.campus]);
  useEffect(() => { setDraft(state.query); }, [state.query, state.campus]);
  useEffect(() => provider ? registerCampusTools(provider) : undefined, [provider]);
  useEffect(() => { document.title = t(`${campusLabel}地圖｜國立聯合大學`, `${campusLabel} | National United University`); }, [campusLabel, language, t]);

  // 跨校區一鍵切換完成後，待目標校區 provider 載入完畢自動開啟指定地點或查詢首筆
  useEffect(() => {
    const pending = pendingCrossQuery.current;
    if (!pending || !provider || pending.campus !== state.campus) return;
    if (provider.pois[0]?.campus !== pending.campus) return;
    pendingCrossQuery.current = null;
    const allHits = pending.query ? suggestions(pending.query, provider, 12, language) : [];
    const targetPoi = pending.targetRef ? provider.getPOI(pending.targetRef) : undefined;
    if (targetPoi) {
      const matchedHit = allHits.find(h => h.ref === targetPoi.ref);
      setPickNote(matchedHit?.note ? { ref: targetPoi.ref, note: matchedHit.note } : null);
      setPickedQuery(pending.query ? { ref: targetPoi.ref, query: pending.query } : null);
      setPickedClassroom(matchedHit?.classroom ? { ref: targetPoi.ref, classroom: matchedHit.classroom } : null);
      store.setState({
        query: state.viewMode === 'map' || matchedHit?.kind === 'classroom' ? '' : pending.query,
        activeCat: 'all',
        selectedRef: targetPoi.ref,
      });
      requestAnimationFrame(() => detailHeading.current?.focus({ preventScroll: true }));
      return;
    }
    const hit = allHits[0];
    if (hit) {
      if (state.viewMode === 'list' && allHits.length > 1 && hit.kind !== 'classroom') {
        setPickedClassroom(null);
        store.setState({ query: pending.query, activeCat: 'all', selectedRef: null });
        return;
      }
      setPickNote(hit.note ? { ref: hit.ref, note: hit.note } : null);
      setPickedQuery(pending.query ? { ref: hit.ref, query: pending.query } : null);
      setPickedClassroom(hit.classroom ? { ref: hit.ref, classroom: hit.classroom } : null);
      store.setState({ query: state.viewMode === 'map' || hit.kind === 'classroom' ? '' : pending.query, activeCat: 'all', selectedRef: hit.ref });
      requestAnimationFrame(() => detailHeading.current?.focus({ preventScroll: true }));
    }
  }, [provider, state.campus, state.viewMode, language]);

  // 清單模式只有名錄區捲動：量出它的捲軸寬度，讓固定的分類列與頁尾右緣和名錄內容對齊；同時監聽捲動深度控制「回到頂部」鈕
  useEffect(() => {
    const ws = document.querySelector<HTMLElement>('.app-frame:not(.immersive) .workspace');
    const root = document.documentElement;
    if (!ws) {
      root.style.removeProperty('--list-scrollbar');
      setShowScrollTop(false);
      return;
    }
    const measure = () => root.style.setProperty('--list-scrollbar', `${ws.offsetWidth - ws.clientWidth}px`);
    const checkScroll = () => setShowScrollTop(Math.max(ws.scrollTop, window.scrollY) > 360);
    measure();
    checkScroll();
    const ro = new ResizeObserver(measure);
    ro.observe(ws);
    ws.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('scroll', checkScroll, { passive: true });
    return () => {
      ro.disconnect();
      ws.removeEventListener('scroll', checkScroll);
      window.removeEventListener('scroll', checkScroll);
    };
  }, [state.viewMode, campus.available, provider]);

  // 插畫還沒到位的校區：地圖模式停用，自動改用清單
  const mapReady = !!provider?.illustration;
  useEffect(() => { if (provider && !provider.illustration && state.viewMode === 'map') store.setViewMode('list'); }, [provider, state.viewMode]);

  // 清單篩選（listGroups）；網址帶的其他分類一律視為全部
  const listCat: ListGroup | 'all' = listGroups.some(g => g.id === state.activeCat) ? state.activeCat as ListGroup : 'all';
  const searchCat = state.viewMode === 'map' || listCat === 'other' ? 'all' : listCat;
  const allResults = campus.available ? provider?.search(state.query, searchCat) ?? [] : [];
  const browse = useMemo(() => provider ? browseItems(provider.pois, provider.services) : [], [provider]);
  const otherRefs = useMemo(() => new Set(browse.filter(item => item.group === 'other').map(item => item.ref)), [browse]);
  const results = state.viewMode === 'list' && listCat === 'other' ? allResults.filter(r => otherRefs.has(r.poi.ref)) : allResults;
  const browsing = state.viewMode === 'list' && !state.query;
  const shownBrowse = browse.filter(item => listCat === 'all' || item.group === listCat);
  const listCount = browsing ? countBrowseItems(shownBrowse) : results.length;
  const mapFilterCount = useMemo(() => {
    if (mapFilter === 'all' || !provider?.illustration) return 0;
    const anchorRefs = new Set(provider.illustration.anchors.map(a => a.ref));
    return provider.pois.filter(p => (anchorRefs.has(p.ref) || anchorRefs.has(p.buildingRef ?? '') || anchorRefs.has(p.location?.buildingRef ?? '')) && matchesMapFilter(p, mapFilter)).length;
  }, [mapFilter, provider]);

  // 可上車的站牌、改搭提示與現場 QR 抵達資訊（純函式由 campusDerived.ts 計算）
  const boardingRefs = useMemo(() => new Set(timetable ? Object.values(timetable.kinds).flatMap(k => k.stops) : []), [timetable]);
  const boardAt = useMemo(
    () => provider ? computeBoardAt(provider.illustration, timetable, boardingRefs, provider.getPOI, language) : {},
    [provider, timetable, boardingRefs, language],
  );
  const herePoi = campus.available && state.hereRef ? provider?.getPOI(state.hereRef) ?? null : null;
  const hereInfo = useMemo(
    () => provider ? computeHereInfo(herePoi, provider.illustration, timetable, boardAt, provider.getPOI, t, undefined, language) : null,
    [herePoi, provider, timetable, boardAt, t, language],
  );

  const pickedItem = state.viewMode === 'list' && state.selectedRef ? browse.find(item => item.key === pickedKey && item.ref === state.selectedRef) : undefined;
  const activeKey = state.selectedRef
    ? (browse.find(item => item.key === pickedKey && item.ref === state.selectedRef) ?? browse.find(item => item.ref === state.selectedRef))?.key ?? null
    : null;
  const selected = campus.available && state.selectedRef ? provider?.getPOI(state.selectedRef) : null;
  const parentRef = selected?.buildingRef ?? selected?.location?.buildingRef;
  const parent = parentRef ? provider?.getPOI(parentRef) : null;
  const sections = selected ? provider?.sectionsOf(selected.ref) ?? [] : [];
  const childFacilities = useMemo(
    () => (selected && provider ? facilitiesOfBuilding(selected, provider.pois) : []),
    [selected, provider],
  );
  const selectedResult = results.find(r => r.poi.ref === state.selectedRef);
  const activeClassroom = selectedResult?.matchedClassroom ?? (selected && pickedClassroom?.ref === selected.ref ? pickedClassroom.classroom : null);
  const activeQueryForDetail = state.query || (selected && pickedQuery?.ref === selected.ref ? pickedQuery.query : '');
  const otherCampus: Campus = state.campus === 'bajia' ? 'erping' : 'bajia';
  const listCrossLookup = useMemo(
    () => (state.viewMode === 'list' && state.query.trim() && provider
      ? crossCampusLookup(state.query, state.campus, provider, otherProvider, 3, language)
      : null),
    [state.viewMode, state.query, state.campus, provider, otherProvider, language],
  );
  const counterparts = useMemo(
    () => (selected && otherProvider ? findCounterpartPlaces(selected, otherProvider, activeQueryForDetail, 2, language) : []),
    [selected, otherProvider, activeQueryForDetail, language],
  );
  const focusRef = resolveFocusRef(selected, provider?.illustration);
  const floorGroups = selected ? groupFloors(selected.floors, activeClassroom?.floor) : [];
  const sectionCatByRef = new Map(sections.map(s => [s.ref, s.cat]));
  const floorCatOf = (entry: Floor) => entry.cat ?? (entry.sectionRef ? sectionCatByRef.get(entry.sectionRef) ?? selected!.cat : selected!.cat);

  const searchFocusTarget = () => window.matchMedia('(max-width: 720px)').matches ? document.querySelector<HTMLElement>('.search-trigger') : document.getElementById('campus-search');
  const select = (ref: string) => {
    const active = document.activeElement;
    lastTrigger.current = active && active !== document.body && (active instanceof HTMLElement || active instanceof SVGElement) ? active : null;
    setPickNote(null);
    setPickedClassroom(null);
    store.selectPoi(ref);
    track('poi_open');
    requestAnimationFrame(() => { detailHeading.current?.focus({ preventScroll: true }); });
  };
  const selectBrowseItem = (item: ListItem) => { setPickedKey(item.key); select(item.ref); };
  const closeDetail = (restoreFocus = false) => {
    store.clearSelection();
    if (!restoreFocus) return;
    requestAnimationFrame(() => {
      const target = lastTrigger.current?.isConnected ? lastTrigger.current : null;
      target?.focus({ preventScroll: true });
    });
  };

  // 全域 Esc 關閉地點詳情（尊重圖資說明彈出框與搜尋輸入層級，不搶先關閉）
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.map-source-details[open]')) return;
      if (document.activeElement?.closest('.search-form')) return;
      e.preventDefault();
      closeDetail(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const submitText = (query: string) => {
    if (!campus.available) return;
    const matches = provider?.search(query) ?? [];
    setMapFilter('all');
    const autoPick = state.viewMode === 'map' && query && matches.length ? matches[0] : null;
    setPickNote(null);
    setPickedClassroom(autoPick?.matchedClassroom ? { ref: autoPick.poi.ref, classroom: autoPick.matchedClassroom } : null);
    store.setState({ query, activeCat: 'all', selectedRef: autoPick ? autoPick.poi.ref : null });
    if (query) recordSearch(matches.length);
  };
  const showAllInList = (query: string) => {
    if (!campus.available) return;
    const matches = provider?.search(query) ?? [];
    setMapFilter('all');
    setPickNote(null);
    setPickedClassroom(null);
    store.setState({ viewMode: 'list', query, activeCat: 'all', selectedRef: null });
    if (query) recordSearch(matches.length);
  };
  const pick = (s: Suggestion, query: string) => {
    if (!campus.available) return;
    recordSearch(1);
    setMapFilter('all');
    setPickNote(s.note ? { ref: s.ref, note: s.note } : null);
    setPickedQuery(query.trim() ? { ref: s.ref, query: query.trim() } : null);
    setPickedClassroom(s.classroom ? { ref: s.ref, classroom: s.classroom } : null);
    lastTrigger.current = searchFocusTarget();
    store.setState({ query: state.viewMode === 'map' || s.kind === 'classroom' ? '' : query, activeCat: 'all', selectedRef: s.ref });
    track('poi_open');
    requestAnimationFrame(() => { detailHeading.current?.focus({ preventScroll: true }); });
  };
  const switchViewMode = (mode: 'list' | 'map') => {
    if (mode === state.viewMode) return;
    if (mode === 'map') {
      const hasQuery = !!state.query.trim();
      setMapFilter(hasQuery ? 'all' : listCatToMapFilter(listCat));
      store.setState({ viewMode: 'map', activeCat: 'all' });
      return;
    }
    const nextCat = state.query.trim() ? 'all' : mapFilterToListCat(mapFilter);
    setMapFilter('all');
    store.setState({ viewMode: 'list', activeCat: nextCat });
  };
  const showSelectedOnMap = () => {
    if (selected && activeClassroom) setPickedClassroom({ ref: selected.ref, classroom: activeClassroom });
    setDraft('');
    setMapFilter('all');
    store.setState({ viewMode: 'map', query: '', activeCat: 'all' });
  };
  const switchCampusWithQuery = (targetCampus: Campus, query: string, targetRef?: string) => {
    pendingCrossQuery.current = { campus: targetCampus, query, targetRef };
    store.selectCampus(targetCampus, targetRef && state.viewMode === 'map' ? '' : query);
  };
  const reset = () => {
    setDraft('');
    setMapFilter('all');
    setPickNote(null);
    setPickedQuery(null);
    setPickedClassroom(null);
    store.resetFilters();
    requestAnimationFrame(() => searchFocusTarget()?.focus());
  };
  const scrollListToTop = () => {
    const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    document.querySelector<HTMLElement>('.app-frame:not(.immersive) .workspace')?.scrollTo({ top: 0, behavior });
    window.scrollTo({ top: 0, behavior });
  };
  const goHome = () => {
    setDraft('');
    setMapFilter('all');
    setPickNote(null);
    setPickedQuery(null);
    setPickedClassroom(null);
    setPickedKey(null);
    store.setState({ query: '', activeCat: 'all', selectedRef: null, viewMode: mapReady ? 'map' : 'list' });
    setResetSeq(n => n + 1);
    scrollListToTop();
  };

  const { follow, floatStyle, floatSide } = useFloatingCard(
    panelRef,
    state.viewMode === 'map' && campus.available && !!provider && !error,
    !!selected,
    anchorPos,
    [state.selectedRef, !!provider, state.viewMode],
  );

  const detailPanel = (
    <aside ref={panelRef} style={floatStyle} className={`detail-panel sheet-${sheet}${floatStyle ? ` is-floating ${floatSide}` : ''}`} aria-label={t('地點詳情', 'Place details')}>
      {selected && <SheetHandle panel={panelRef} level={sheet} setLevel={setSheet} onClose={() => closeDetail(false)} />}
      {selected ? (
        <PlaceDetail selected={selected} parent={parent} sections={sections} facilities={childFacilities} result={selectedResult} matchedClassroom={activeClassroom} floorGroups={floorGroups} floorCatOf={floorCatOf} unitNamesEn={provider?.unitNamesEn}
          pickNote={pickNote?.ref === selected.ref ? pickNote.note : null} focusUnits={pickedItem?.units} timetable={timetable} boardAt={boardAt[selected.ref] ?? null}
          counterparts={counterparts} otherCampus={otherCampus} activeQuery={activeQueryForDetail} onSwitchCampus={switchCampusWithQuery}
          onShowOnMap={state.viewMode === 'list' && mapReady ? showSelectedOnMap : undefined} onHeroTap={() => setSheet(s => (s < 2 ? 2 : 0))} onExpandSheet={min => setSheet(s => (s < min ? min : s))} illustrationHero={state.viewMode === 'list'} onClose={fromKeyboard => closeDetail(!!fromKeyboard)} onSelect={select}
          illustration={provider?.illustration ?? null} focusRef={focusRef} photo={photos.find(ph => ph.ref === selected.ref) ?? (focusRef ? photos.find(ph => ph.ref === focusRef) : undefined) ?? null} headingRef={detailHeading} />
      ) : (
        <DirectoryIntro
          campus={state.campus}
          campusLabel={campusLabel}
          buildingsCount={provider?.counts.buildings}
          facilitiesCount={provider?.counts.facilities}
          onTrySearch={keyword => { setDraft(keyword); submitText(keyword); }}
        />
      )}
    </aside>
  );

  const searchSlot = campus.available ? (
    <SearchBox
      provider={provider}
      otherProvider={otherProvider}
      draft={draft}
      setDraft={setDraft}
      onPick={pick}
      onSubmitText={submitText}
      onShowAllInList={showAllInList}
      onNoResult={() => recordSearch(0)}
      preferPick={state.viewMode === 'map'}
      hasActiveQuery={!!state.query}
      onSwitchCampus={switchCampusWithQuery}
      photos={photos}
      illustration={provider?.illustration ?? null}
    />
  ) : null;

  // 載入名錄期間也用滿版地圖的版面（顯示地圖骨架），避免先閃過另一套版面
  const immersive = state.viewMode === 'map' && campus.available && !error;
  return (
    <div className={`app-frame ${immersive ? 'immersive' : campus.available && !error ? 'list-mode' : ''} ${selected ? 'has-selection' : ''}`}>
      <a href="#main" className="skip-link">{t('跳至地點名錄', 'Skip to directory')}</a>
      <TopBar
        campus={state.campus}
        campusLabel={campusLabel}
        campusCode={campus.code}
        campusAvailable={campus.available}
        viewMode={state.viewMode}
        mapReady={mapReady}
        providerLoaded={!!provider}
        hasQuery={!!state.query}
        searchSlot={searchSlot}
        onCampusChange={next => store.selectCampus(next)}
        onViewChange={switchViewMode}
        onHome={goHome}
      />
      <main id="main" className="app-shell">
        <section className="find-section" aria-labelledby="find-heading">
          <div className="section-intro"><div><p className="eyebrow">{t(state.campus === 'bajia' ? '漫步八甲' : '探索二坪山', state.campus === 'bajia' ? 'A WALK THROUGH BAJIA' : 'EXPLORE ERPING')}</p><h1 id="find-heading">{t('在校園，找到你的方向。', 'Find your way around campus.')}</h1></div></div>
          {campus.available && state.viewMode !== 'map' && (
            <div className="find-row">
              <div ref={listCatRef} className="categories" role="group" aria-label={t('地點分類', 'Place categories')}>
                <button className="filter-all" aria-pressed={listCat === 'all'} onClick={e => {
                  store.setCategory('all');
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                  track('category_select');
                }}><MapIcon kind="all" size={15} /><span className="category-label">{t('全部', 'All')}</span><span className="category-count">{countBrowseItems(browse)}</span></button>
                {listGroups.map(group => {
                  const groupCount = countBrowseItems(browse.filter(item => item.group === group.id));
                  return (
                    <button key={group.id} className={`filter-${group.id}`} aria-pressed={listCat === group.id} onClick={e => {
                      store.setCategory(listCat === group.id ? 'all' : group.id);
                      e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                      track('category_select');
                    }}><MapIcon kind={group.id} size={15} /><span className="category-label">{t(group.name, group.nameEn)}</span><span className="category-count">{groupCount}</span></button>
                  );
                })}
              </div>
            </div>
          )}
          {campus.available && state.viewMode !== 'map' && state.query && (
            <div className="active-search-bar">
              <button
                type="button"
                className="active-search-edit"
                onClick={() => {
                  const input = document.getElementById('campus-search') as HTMLInputElement | null;
                  input?.focus();
                  input?.select();
                }}
              >
                <UiIcon kind="search" size={14} />
                <span className="active-search-query">{t(`搜尋「${state.query}」`, `Search “${state.query}”`)}</span>
                <span className="active-search-count">{t(`${listCount} 筆`, `${listCount}`)}</span>
              </button>
              <button
                type="button"
                className="active-search-clear"
                aria-label={t('清除搜尋', 'Clear search')}
                onClick={() => {
                  setDraft('');
                  setPickedClassroom(null);
                  store.setState({ query: '', selectedRef: null });
                }}
              >
                <UiIcon kind="close" size={14} />
              </button>
            </div>
          )}
        </section>
        {!campus.available ? (
          <section className="empty-state campus-empty" aria-labelledby="campus-pending-heading">
            <h2 id="campus-pending-heading">{t('此校區尚未開放', 'Campus not available yet')}</h2>
            <p>{t('目前可查詢八甲與二坪山校區的建築、單位與服務。', 'Explore buildings, offices and services across available campuses.')}</p>
            <button onClick={() => store.selectCampus('bajia')}>{t('前往八甲校區', 'Go to Bajia Campus')}</button>
          </section>
        ) : error ? (
          <section className="empty-state" role="alert">
            <h2>{t('暫時無法開啟名錄', 'Directory unavailable')}</h2>
            <p>{error}</p>
            <button onClick={retry}>{t('重新載入', 'Retry')}</button>
          </section>
        ) : !provider ? (
          <p className="loading" role="status">{t(`正在載入${campusLabel}名錄…`, `Loading ${campusLabel} directory…`)}</p>
        ) : (
          <div className={`workspace ${state.viewMode === 'map' ? 'map-workspace' : ''}`}>
            <section className="results-panel" aria-label={state.viewMode === 'list' ? t('地點搜尋結果', 'Search results') : t('校園地圖', 'Campus map')}>
              <div className="results-heading">
                <h2>
                  {state.viewMode === 'map' ? t('校園地圖', 'Campus map') : state.query ? t(`「${state.query}」`, `“${state.query}”`) : listCat === 'all' ? t('校園名錄', 'Directory') : t(listGroups.find(g => g.id === listCat)!.name, listGroups.find(g => g.id === listCat)!.nameEn)}
                  <span>{state.viewMode === 'map' ? t('插畫探索', 'Illustrated guide') : t(`${listCount} 筆`, listCount === 1 ? '1 place' : `${listCount} places`)}</span>
                </h2>
                {state.viewMode === 'list' && (state.query || listCat !== 'all') && <button className="text-button" onClick={reset}>{t('清除篩選', 'Clear filters')}</button>}
              </div>
              <p className="sr-only" role="status">{t(`找到 ${listCount} 筆`, listCount === 1 ? '1 place found' : `${listCount} places found`)}</p>
              {state.viewMode === 'map' && (state.query ? (
                <div className="map-search-pill" role="region" aria-label={t('目前搜尋條件', 'Active search filter')}>
                  <button
                    type="button"
                    className="map-search-pill-edit"
                    onClick={() => {
                      const target = searchFocusTarget();
                      target?.focus();
                      if (target instanceof HTMLInputElement) target.select();
                    }}
                  >
                    <UiIcon kind="search" size={14} />
                    <span className="map-search-pill-query">{t(`搜尋「${state.query}」`, `Search “${state.query}”`)}</span>
                    <span className="map-search-pill-count">{t(`${results.length} 筆`, `${results.length}`)}</span>
                  </button>
                  <button
                    type="button"
                    className="map-search-pill-clear"
                    aria-label={t('清除搜尋', 'Clear search')}
                    title={t('清除搜尋', 'Clear search')}
                    onClick={() => {
                      setDraft('');
                      setPickedQuery(null);
                      setPickedClassroom(null);
                      store.setState({ query: '', activeCat: 'all', selectedRef: null });
                    }}
                  >
                    <UiIcon kind="close" size={14} />
                  </button>
                </div>
              ) : (
                <div ref={mapFilterRef} className="map-filter-bar" role="group" aria-label={t('地圖快速聚焦', 'Highlight on map')}>
                  {MAP_FILTERS.map(f => (
                    <button
                      key={f.id}
                      type="button"
                      className={`map-filter-btn is-${f.id}`}
                      aria-pressed={mapFilter === f.id}
                      onClick={e => {
                        setMapFilter(curr => (f.id === 'all' || curr === f.id ? 'all' : f.id));
                        e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                        track('category_select');
                      }}
                    >
                      <MapIcon kind={f.icon} size={14} />
                      <span>{t(f.name, f.nameEn)}</span>
                      {f.id !== 'all' && mapFilter === f.id && mapFilterCount > 0 && <span className="map-filter-count">{mapFilterCount}</span>}
                    </button>
                  ))}
                </div>
              ))}
              {state.viewMode === 'map' && herePoi && hereInfo && !selected && (
                <ArrivalHint here={herePoi} nearby={hereInfo.nearby} nextText={hereInfo.nextText}
                  onView={() => select(herePoi.ref)} onSelect={select} onClose={() => store.clearHere()} />
              )}
              {state.viewMode === 'map' && (
                <IllustratedMapView illustration={provider.illustration} results={results} selectedRef={state.selectedRef} focusRef={focusRef} onSelect={select} layers={ALL_LAYERS} follow={follow} onFocusScreen={setAnchorPos} boardingRefs={boardingRefs} onBackgroundClick={selected ? () => closeDetail(false) : undefined} hereRef={herePoi ? herePoi.ref : null} searching={!!state.query} mapFilter={mapFilter} resetSeq={resetSeq} />
              )}
              {state.viewMode === 'list' && (
                <DirectoryList campus={state.campus} browsing={browsing} listCat={listCat} browse={browse} shownBrowse={shownBrowse} activeKey={activeKey} results={results} query={state.query} crossLookup={listCrossLookup} services={provider.services} unitNamesEn={provider.unitNamesEn} selectedRef={state.selectedRef} photos={photos} illustration={provider.illustration} getPOI={provider.getPOI} onSelectItem={selectBrowseItem} onSelectRef={select} onSwitchCampus={switchCampusWithQuery} onReset={reset} />
              )}
            </section>
            {state.viewMode === 'list' && selected && (
              <div
                className="sheet-backdrop"
                aria-hidden="true"
                onClick={() => closeDetail(false)}
              />
            )}
            {detailPanel}
          </div>
        )}
        {state.viewMode === 'list' && showScrollTop && (
          <button type="button" className="scroll-top-btn" aria-label={t('回到頂部', 'Back to top')} title={t('回到頂部', 'Back to top')} onClick={scrollListToTop}>
            <UiIcon kind="chevronUp" size={18} />
          </button>
        )}
        <footer className="footer">
          <span>{t('國立聯合大學', 'National United University')} · {campusLabel}</span>
        </footer>
      </main>
    </div>
  );
}
