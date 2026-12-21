import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CampusIllustration, SearchResult, Category } from '../data/types';
import { useLanguage } from './i18n';
import { MapMarkers } from './MapMarkers';
import { markerMetrics } from './illustrationCamera';
import { frameView, NO_INSET } from './illustrationFrame';
import type { Bounds, Inset } from './illustrationFrame';
import { useMapCamera } from './useMapCamera';
import { matchesMapFilter } from './mapFilter';
import type { MapFilter } from './mapFilter';
import { UiIcon } from './UiIcon';

// focusRef：要捲到並標示的插畫熱區（分區、設施改用所屬建築）。
// follow：桌面詳情卡片跟隨氣泡時為 true——不再為側欄預留空間，選取的地點直接捲到畫面中央；onFocusScreen 回報選取氣泡的螢幕座標。
export function IllustratedMapView({ illustration, results, selectedRef, focusRef = selectedRef, onSelect, layers, follow = false, onFocusScreen, boardingRefs, onBackgroundClick, hereRef = null, searching = false, mapFilter = 'all', resetSeq = 0 }: {
  illustration: CampusIllustration | null;
  results: SearchResult[];
  selectedRef: string | null;
  focusRef?: string | null;
  onSelect: (ref: string) => void;
  layers: Exclude<Category, 'all'>[];
  follow?: boolean;
  onFocusScreen?: (box: [number, number, number, number] | null) => void;
  boardingRefs?: ReadonlySet<string>;
  onBackgroundClick?: () => void;
  hereRef?: string | null;
  searching?: boolean;
  mapFilter?: MapFilter;
  resetSeq?: number;
}) {
  const { t } = useLanguage();
  const svg = useRef<SVGSVGElement>(null);
  const creditsDetails = useRef<HTMLDetailsElement>(null);
  const [size, setSize] = useState<[number, number]>([1000, 660]);
  const [inset, setInset] = useState<Inset>(NO_INSET);
  const [loaded, setLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [bgTapSeq, setBgTapSeq] = useState(0);

  // 圖資說明彈出框：點擊空白處或按 Esc 自動收合，避免常駐遮擋地圖
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const el = creditsDetails.current;
      if (el?.open && !el.contains(e.target as Node)) el.open = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const el = creditsDetails.current;
      if (e.key === 'Escape' && el?.open) {
        el.open = false;
        e.preventDefault();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const imageUrl = illustration ? `${import.meta.env.BASE_URL}${illustration.image}` : '';
  // 切換校區插畫時重設載入與錯誤狀態，避免新標記短暫浮在舊圖或空白上
  useEffect(() => {
    setLoaded(false);
    setImageError(false);
  }, [imageUrl]);

  useEffect(() => {
    if (!svg.current) return;
    const observer = new ResizeObserver(([entry]) => setSize([entry.contentRect.width, entry.contentRect.height]));
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, [illustration, imageError]);

  const imageSize: [number, number] = [illustration?.width ?? 1536, illustration?.height ?? 1024];
  const bounds = illustration?.bounds;
  const mobile = size[0] <= 720;

  // 手機的半透明頂部列與快捷篩選列疊在地圖上：開啟詳情抽屜時快捷篩選列會自動收隱，將上方空間還給地圖與氣泡
  const [topInset, setTopInset] = useState(0);
  useEffect(() => {
    const stage = svg.current, bar = document.querySelector('.topbar'), filterBar = document.querySelector('.map-filter-bar');
    if (!stage || !bar || !mobile) { setTopInset(0); return; }
    const measureTop = () => {
      const lowest = !focusRef && filterBar
        ? Math.max(bar.getBoundingClientRect().bottom, filterBar.getBoundingClientRect().bottom)
        : bar.getBoundingClientRect().bottom;
      setTopInset(Math.max(0, lowest - stage.getBoundingClientRect().top));
    };
    measureTop();
    const observer = new ResizeObserver(measureTop);
    observer.observe(bar);
    if (filterBar) observer.observe(filterBar);
    return () => observer.disconnect();
  }, [mobile, size[1], illustration, imageError, focusRef]);

  // 量測詳情面板蓋住地圖的範圍：手機底部面板→下方、桌面側欄→右側
  // 拖曳途中、高度過渡動畫途中、或全屏 sheet-2 時暫停重算，避免面板變高把地圖上下拉扯抖動
  useEffect(() => {
    const stage = svg.current, panel = document.querySelector('.detail-panel');
    if (follow || !focusRef || !stage || !panel) { setInset(NO_INSET); return; }
    let transitioning = false;
    const measure = () => {
      if (transitioning || panel.classList.contains('is-dragging') || panel.classList.contains('sheet-2')) return;
      const p = panel.getBoundingClientRect(), r = stage.getBoundingClientRect();
      if (!p.width || !p.height) { setInset(NO_INSET); return; }
      const sheet = p.left - r.left < 40 && p.right > r.right - 40;
      const maxBottom = Math.max(0, r.height - topInset - 88);
      const next: Inset = sheet
        ? { right: 0, bottom: Math.round(Math.min(maxBottom, Math.max(0, r.bottom - p.top))) }
        : { right: Math.round(Math.max(0, r.right - p.left)), bottom: 0 };
      setInset(prev => (Math.abs(prev.right - next.right) < 2 && Math.abs(prev.bottom - next.bottom) < 2 ? prev : next));
    };
    const onTransitionStart = (e: Event) => {
      if ((e as TransitionEvent).propertyName === 'max-height') transitioning = true;
    };
    const onTransitionDone = (e: Event) => {
      if ((e as TransitionEvent).propertyName === 'max-height') {
        transitioning = false;
        measure();
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    panel.addEventListener('transitionstart', onTransitionStart);
    panel.addEventListener('transitionend', onTransitionDone);
    panel.addEventListener('transitioncancel', onTransitionDone);
    return () => {
      observer.disconnect();
      panel.removeEventListener('transitionstart', onTransitionStart);
      panel.removeEventListener('transitionend', onTransitionDone);
      panel.removeEventListener('transitioncancel', onTransitionDone);
    };
  }, [focusRef, follow, topInset]);

  // 手機底部留 56px 給左下 ⓘ、操作提示與右下縮放鈕
  const frameInset: Inset = { right: inset.right, bottom: Math.max(inset.bottom, mobile ? 56 : 0), top: topInset };

  // 手機第一次開地圖：提示可以拖曳、捏合看更多（只提示一次，記在這台裝置）
  const [hint, setHint] = useState(() => { try { return !localStorage.getItem('nuu-map-hint'); } catch { return false; } });
  const dismissHint = () => { if (!hint) return; setHint(false); try { localStorage.setItem('nuu-map-hint', '1'); } catch { /* 無法儲存時下次再提示 */ } };
  useEffect(() => { if (!hint) return; const timer = setTimeout(dismissHint, 8000); return () => clearTimeout(timer); }, [hint]);

  // 邊界寬容：所有標記點的外框都要能移到可見區中央（靠邊的建築也一樣）
  const reach = useMemo<Bounds | undefined>(() => {
    if (!illustration?.anchors.length) return undefined;
    const xs = illustration.anchors.map(a => a.x * illustration.width), ys = illustration.anchors.map(a => a.y * illustration.height);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }, [illustration]);

  const camera = useMapCamera({
    svgRef: svg,
    illustration,
    imageSize,
    viewportSize: size,
    frameInset,
    bounds,
    reach,
    focusRef,
    hereRef,
    imageError,
    onInteract: dismissHint,
  });

  // 點擊左上角品牌重置回全景（非初始掛載時觸發）
  const lastResetSeq = useRef(resetSeq);
  useEffect(() => {
    if (resetSeq === lastResetSeq.current) return;
    lastResetSeq.current = resetSeq;
    if (!illustration || imageError) return;
    camera.markUserMove();
    camera.smoothFrame(1, [0.5, 0.5]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSeq]);

  // 切換地圖快捷分類時，若多數亮起目標落在目前視野外，自動平緩帶回涵蓋亮點的視角
  const lastFilterRef = useRef<MapFilter>(mapFilter);
  useEffect(() => {
    const prev = lastFilterRef.current;
    lastFilterRef.current = mapFilter;
    if (prev === mapFilter || mapFilter === 'all' || !illustration || imageError || focusRef) return;

    const anchorByRef = new Map(illustration.anchors.map(a => [a.ref, a]));
    const picked = new Map<string, [number, number]>();
    for (const r of results) {
      if (!matchesMapFilter(r.poi, mapFilter)) continue;
      const direct = anchorByRef.get(r.poi.ref);
      const fallbackRef = r.poi.buildingRef ?? r.poi.location?.buildingRef;
      const anchor = direct ?? (fallbackRef ? anchorByRef.get(fallbackRef) : undefined);
      if (anchor && !picked.has(anchor.ref)) {
        picked.set(anchor.ref, [anchor.x * illustration.width, anchor.y * illustration.height]);
      }
    }
    const pts = [...picked.values()];
    if (!pts.length) return;

    const curView = camera.view;
    const padX = 22 / curView.scale;
    const padTop = ((frameInset.top ?? 0) + 22) / curView.scale;
    const padBottom = (frameInset.bottom + 22) / curView.scale;
    const padRight = (frameInset.right + 22) / curView.scale;
    const left = curView.x + padX;
    const right = curView.x + curView.width - padRight;
    const top = curView.y + padTop;
    const bottom = curView.y + curView.height - padBottom;

    let inView = 0;
    for (const [x, y] of pts) {
      if (x >= left && x <= right && y >= top && y <= bottom) inView++;
    }
    // 超過六成目標已在目前畫面內時尊重使用者視角，不強行跳動
    if (inView >= Math.ceil(pts.length * 0.6)) return;

    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const margin = 150;
    const minX = Math.min(...xs) - margin;
    const maxX = Math.max(...xs) + margin;
    const minY = Math.min(...ys) - margin;
    const maxY = Math.max(...ys) + margin;
    const usableW = Math.max(120, size[0] - frameInset.right - 24);
    const usableH = Math.max(120, size[1] - frameInset.bottom - (frameInset.top ?? 0) - 24);
    const needScale = Math.min(usableW / Math.max(1, maxX - minX), usableH / Math.max(1, maxY - minY));
    const targetZoom = Math.min(Math.max(needScale / curView.fitScale, camera.limits.min), 1.3);
    const targetCenter: [number, number] = [
      (minX + maxX) / 2 / illustration.width,
      (minY + maxY) / 2 / illustration.height,
    ];
    camera.markUserMove();
    camera.smoothFrame(targetZoom, targetCenter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapFilter]);

  // 地圖鍵盤快捷縮放：+／= 放大、- 縮小、0 看全圖（不在輸入框中時生效）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        camera.markUserMove();
        camera.smoothZoom(camera.zoom * 1.4);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        camera.markUserMove();
        camera.smoothZoom(camera.zoom / 1.4);
      } else if (e.key === '0') {
        e.preventDefault();
        camera.markUserMove();
        camera.smoothZoom(camera.limits.min);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [camera]);

  // 回報選取氣泡的螢幕座標（僅在座標變動 >= 0.5px 時通知），減少鏡頭微動觸發的整頁重繪
  const lastFocusBox = useRef<[number, number, number, number] | null>(null);
  useLayoutEffect(() => {
    if (!onFocusScreen) return;
    const el = svg.current;
    if (!el || !camera.selected || !illustration) {
      if (lastFocusBox.current !== null) {
        lastFocusBox.current = null;
        onFocusScreen(null);
      }
      return;
    }
    const bubble = el.querySelector('.illustration-anchor.is-selected .anchor-pill, .facility-icon.is-open .facility-pill');
    let nextBox: [number, number, number, number];
    if (bubble) {
      const b = bubble.getBoundingClientRect();
      nextBox = [b.left, b.top, b.right, b.bottom];
    } else {
      const v = frameView([illustration.width, illustration.height], size, camera.center, frameInset, camera.zoom, bounds, camera.activeReach);
      const r = el.getBoundingClientRect();
      const x = r.left + (camera.selected.x * illustration.width - v.x) * v.scale;
      const y = r.top + (camera.selected.y * illustration.height - v.y) * v.scale;
      nextBox = [x, y, x, y];
    }
    const prev = lastFocusBox.current;
    if (prev && Math.abs(prev[0] - nextBox[0]) < 0.5 && Math.abs(prev[1] - nextBox[1]) < 0.5 && Math.abs(prev[2] - nextBox[2]) < 0.5 && Math.abs(prev[3] - nextBox[3]) < 0.5) {
      return;
    }
    lastFocusBox.current = nextBox;
    onFocusScreen(nextBox);
  }, [camera.selected, camera.center, camera.zoom, camera.activeReach, frameInset.right, frameInset.bottom, frameInset.top, size, illustration, onFocusScreen, bounds]);

  // 桌機等鏡頭移動／縮放停穩後再更新排版中心，避免切換氣泡或縮放途中周圍氣泡突然彈出或跳位；手機採純 ICON 優先不隨拖曳重排
  const [layoutCenter, setLayoutCenter] = useState<[number, number]>(camera.view.center);
  const lastImageRef = useRef(imageUrl);
  useEffect(() => {
    if (!illustration || imageError) return;
    const { center: vc, scale: vs } = camera.view;
    if (lastImageRef.current !== imageUrl) {
      lastImageRef.current = imageUrl;
      setLayoutCenter(vc);
      return;
    }
    if (mobile || camera.isMoving) return;
    const movePx = Math.hypot((vc[0] - layoutCenter[0]) * illustration.width, (vc[1] - layoutCenter[1]) * illustration.height) * vs;
    if (movePx < 24) return;
    setLayoutCenter(vc);
  }, [illustration, imageError, imageUrl, mobile, camera.isMoving, camera.view.center[0], camera.view.center[1], camera.view.scale, layoutCenter]);

  if (!illustration || imageError) {
    return (
      <div className="empty-state">
        <h3>{t('插畫暫時無法載入', 'Illustration unavailable')}</h3>
        <p>{t('請切換清單，仍可搜尋建築、單位與樓層。', 'The directory and floor information are still available in List view.')}</p>
      </div>
    );
  }

  const w = illustration.width, h = illustration.height;
  const { view, limits, zoom, settledZoom } = camera;
  const { worldScale: markerScale, hitSide } = markerMetrics(view.scale, view.fitScale);
  const settledScale = (view.scale / Math.max(0.001, view.zoom)) * Math.min(Math.max(settledZoom, limits.min), limits.max);
  const layoutScale = markerMetrics(settledScale, view.fitScale).worldScale;
  const detailed = settledZoom >= (mobile ? 1.55 : 1.25) || searching;
  const visW = Math.max(1, size[0] - frameInset.right);
  const visH = Math.max(1, size[1] - frameInset.bottom - (frameInset.top ?? 0));
  const lens = { x: view.center[0] * w, y: view.center[1] * h, r: Math.hypot(visW, visH) / 2 / view.scale, px: markerScale * view.scale };
  const layoutLens = { x: layoutCenter[0] * w, y: layoutCenter[1] * h, r: Math.min(visW, visH) / 2 / settledScale };
  const visible = illustration.anchors.filter(a => results.some(r => r.poi.ref === a.ref && r.poi.categories.some(category => layers.includes(category))));

  return (
    <div className="illustrated-map">
      <div className="illustration-heading">
        <div><span className="eyebrow">{t('從風景開始探索', 'EXPLORE THROUGH THE LANDSCAPE')}</span><h3>{t('熟悉的風景，清楚的方向。', 'A familiar landscape. A clearer way.')}</h3></div>
        <span className="concept-tag">{t('插畫概念稿', 'Concept illustration')}</span>
      </div>
      <div className="illustration-stage">
        <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} role="group" aria-label={t('校園插畫概念稿，可捲動與選取示範地標', 'Campus concept illustration; scroll to explore and select draft landmarks')}
          onDragStart={event => event.preventDefault()}
          onClickCapture={event => { if (event.detail !== 0 && camera.suppressClick.current) { event.preventDefault(); event.stopPropagation(); camera.suppressClick.current = false; } }}
          onClick={event => {
            if (!(event.target as Element).closest('[role=button]')) {
              setBgTapSeq(n => n + 1);
              onBackgroundClick?.();
            }
          }}
          onDoubleClick={event => {
            if ((event.target as Element).closest('.illustration-anchor, .facility-icon, .illustration-landmark.is-interactive')) return;
            const rect = event.currentTarget.getBoundingClientRect();
            camera.markUserMove();
            camera.smoothZoom(zoom >= limits.max - .01 ? 1 : zoom * 1.6, [event.clientX - rect.left, event.clientY - rect.top]);
          }}
          onPointerDown={camera.onPointerDown}
          onPointerMove={camera.onPointerMove}
          onPointerUp={event => camera.releasePointer(event.pointerId)}
          onPointerCancel={event => camera.releasePointer(event.pointerId)}
          onLostPointerCapture={event => camera.releasePointer(event.pointerId)}
          onPointerLeave={event => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) camera.releasePointer(event.pointerId); }}>

          {!loaded && <rect className="illustration-skeleton" width={w} height={h} />}
          {/* 完整繪製含四周自然地景出血的底圖；viewBox 依 bounds 取景，縮小看全圖或置中靠邊熱區皆直接露出實繪出血 */}
          <image href={imageUrl} width={w} height={h} onLoad={() => setLoaded(true)} onError={() => setImageError(true)} pointerEvents="none" />
          {loaded && <MapMarkers illustration={illustration} results={results} layers={layers} focusRef={focusRef} selectedRef={selectedRef} markerScale={markerScale} hitSide={hitSide} onSelect={onSelect} boardingRefs={boardingRefs} hereRef={hereRef} minorFacilities={detailed} showCodes={detailed} lens={lens} layoutLens={layoutLens} layoutScale={layoutScale} mapFilter={mapFilter} mobile={mobile} bgTapSeq={bgTapSeq} />}
        </svg>
        {hint && mobile && loaded && (
          <p className="map-hint" role="note">
            <span>{t('點選圖示看名稱・雙指縮放', 'Tap an icon for details · pinch to zoom')}</span>
            <button type="button" aria-label={t('知道了', 'Got it')} onClick={dismissHint}><UiIcon kind="close" size={13} /></button>
          </p>
        )}
        <div className="illustration-controls" role="group" aria-label={t('地圖縮放', 'Map zoom')}>
          <button type="button" aria-label={t('放大', 'Zoom in')} title={t('放大 (+)', 'Zoom in (+)')} disabled={zoom >= limits.max - .01} onClick={() => { camera.markUserMove(); camera.smoothZoom(zoom * 1.4); }}><UiIcon kind="zoomIn" size={17} /></button>
          <button type="button" aria-label={t('縮小', 'Zoom out')} title={t('縮小 (-)', 'Zoom out (-)')} disabled={zoom <= limits.min + .01} onClick={() => { camera.markUserMove(); camera.smoothZoom(zoom / 1.4); }}><UiIcon kind="zoomOut" size={17} /></button>
          <button type="button" className="zoom-all" aria-label={t('看全圖', 'Show whole map')} title={t('看全圖 (0)', 'Show whole map (0)')} disabled={zoom <= limits.min + .01} onClick={() => { camera.markUserMove(); camera.smoothZoom(limits.min); }}>
            <UiIcon kind="fitMap" size={15} />
          </button>
        </div>
      </div>
      <div className="map-credits">
        <details ref={creditsDetails} className="map-source-details">
          <summary aria-label={t('圖資說明', 'Map info')}><span className="credits-icon" aria-hidden="true"><UiIcon kind="info" size={18} /></span><span className="credits-text">{t('圖資說明', 'Map info')}</span></summary>
          <div className="map-source-panel">
            <h4>{t('圖資說明', 'About this map')}</h4>
            <p>{t('此為校園導覽示意插畫，實際位置與動線請以現場標示為準。', 'Illustrated campus overview for wayfinding; refer to on-site signage for exact locations.')}</p>
            <p>{t('支援拖曳平移、滾輪／雙指縮放與雙擊放大；鍵盤可按 / 搜尋、+/- 縮放、0 看全圖。', 'Drag to pan; scroll, pinch, or double-click to zoom. Press / to search, +/- to zoom, and 0 to fit.')}</p>
          </div>
        </details>
      </div>
      <p className="sr-only" role="status">
        {t(visible.length + ' 個示範標記顯示中。', visible.length + ' draft markers visible.')}
        {selectedRef && !camera.selected && t('此地點尚未配置插畫熱區。', 'This place has no illustration hotspot.')}
        {!visible.length && t('目前沒有符合的示範標記，完整結果請切換清單。', 'No draft markers match; use the list for all results.')}
      </p>
    </div>
  );
}
