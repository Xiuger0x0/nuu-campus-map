import { Alert, ButtonGroup, Surface, Button, CloseButton, Popover } from '@heroui/react';
import { ty } from './typography';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CampusIllustration, SearchResult, Category } from '../data/types';
import { useLanguage } from './i18n';
import { MapMarkers } from './MapMarkers';
import { markerMetrics } from './illustrationCamera';
import { frameView, panFrame, zoomFrame, zoomLimits, NO_INSET } from './illustrationFrame';
import type { Bounds, Inset, Size } from './illustrationFrame';

// focusRef：要捲到並標示的插畫熱區（分區、設施改用所屬建築）。
// follow：桌面詳情卡片跟隨氣泡時為 true——不再為側欄預留空間，選取的地點直接捲到畫面中央；onFocusScreen 回報選取氣泡的螢幕座標。
export function IllustratedMapView({
  illustration,
  results,
  selectedRef,
  focusRef = selectedRef,
  onSelect,
  layers,
  follow = false,
  onFocusScreen,
  boardingRefs,
  onBackgroundClick,
  hereRef = null,
  searching = false,
}: {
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
}) {
  const { t, language } = useLanguage();
  const [center, setCenter] = useState<Size>([0.5, 0.5]);
  // 相對「蓋滿畫面」的倍率；1 為起始滿版，範圍見 zoomLimits
  const [zoom, setZoom] = useState(1);
  const [inset, setInset] = useState<Inset>(NO_INSET);
  const [imageError, setImageError] = useState(false);
  // 縮放停下來（約 160ms 沒變化）後才重新排版氣泡，捏合、滾輪縮放途中不重排、不閃動
  const [settledZoom, setSettledZoom] = useState(1);
  useEffect(() => {
    const id = setTimeout(() => setSettledZoom(zoom), 160);
    return () => clearTimeout(id);
  }, [zoom]);
  // 插畫下載完成前先顯示骨架，標籤也等圖出來再顯示，避免標籤浮在空白上
  const [loaded, setLoaded] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<[number, number]>([1000, 660]);
  useEffect(() => {
    if (!svg.current) return;
    const observer = new ResizeObserver(([entry]) => setSize([entry.contentRect.width, entry.contentRect.height]));
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, [illustration, imageError]);
  const imageSize: [number, number] = [illustration?.width ?? 1536, illustration?.height ?? 1024];
  // 可視範圍：排除插畫外圍的紙張白邊（data/illustration.json 的 bounds）
  const bounds = illustration?.bounds;
  // 起始蓋滿畫面；可在有限範圍內縮放（滑鼠滾輪、觸控板／觸控捏合、雙擊、右下按鈕），拖曳與觸控板雙指滑動捲動。取景見 illustrationFrame。
  // 手機底部有來源聲明，留 36px 讓最底部的地點（南大門、第六宿舍）可以捲到它上方
  const mobile = size[0] <= 720;
  // 手機的半透明頂部列疊在地圖上：上緣留出它的高度，最北邊的建築才捲得出來
  const [topInset, setTopInset] = useState(0);
  useEffect(() => {
    const stage = svg.current,
      bar = document.querySelector('.topbar');
    if (!stage || !bar || !mobile) {
      setTopInset(0);
      return;
    }
    setTopInset(Math.max(0, bar.getBoundingClientRect().bottom - stage.getBoundingClientRect().top));
  }, [mobile, size[1], illustration, imageError]);
  // 手機底部留 36px 給左下 ⓘ 與右下縮放鈕，最底部的地點（南大門、第六宿舍）才不會被蓋住
  const frameInset: Inset = { right: inset.right, bottom: Math.max(inset.bottom, mobile ? 36 : 0), top: topInset };
  // 手機第一次開地圖：提示可以拖曳、捏合看更多（只提示一次，記在這台裝置）
  const [hint, setHint] = useState(() => {
    try {
      return !localStorage.getItem('nuu-map-hint');
    } catch {
      return false;
    }
  });
  const dismissHint = () => {
    if (!hint) return;
    setHint(false);
    try {
      localStorage.setItem('nuu-map-hint', '1');
    } catch {
      /* 無法儲存時下次再提示 */
    }
  };
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(dismissHint, 8000);
    return () => clearTimeout(timer);
  }, [hint]);
  // 邊界寬容：所有標記點的外框都要能移到可見區中央（靠邊的建築也一樣），見 illustrationFrame 的 reach
  const reach = useMemo<Bounds | undefined>(() => {
    if (!illustration?.anchors.length) return undefined;
    const xs = illustration.anchors.map(a => a.x * illustration.width),
      ys = illustration.anchors.map(a => a.y * illustration.height);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }, [illustration]);
  // 超出插畫邊界只在有選取時需要（讓靠邊的地點置中）；沒選取時捲動、縮放維持原本界線（看全圖會置中）。
  // 關閉詳情後，先保留寬容讓地圖平滑回到界內（linger），到位後才收回，畫面不會跳。
  const [linger, setLinger] = useState(false);
  const activeReach = focusRef || linger ? reach : undefined;
  const cameraInputs = useRef({ imageSize, size, center, inset: frameInset, zoom, bounds, reach: activeReach });
  cameraInputs.current = { imageSize, size, center, inset: frameInset, zoom, bounds, reach: activeReach };
  // 以畫面上一點（相對地圖左上角）縮放到 next 倍；同步更新 cameraInputs，動畫的下一格才接得上
  const zoomTo = (next: number, point?: Size) => {
    const input = cameraInputs.current;
    const result = zoomFrame(
      input.imageSize,
      input.size,
      input.center,
      input.inset,
      input.zoom,
      next,
      point ?? [input.size[0] / 2, input.size[1] / 2],
      input.bounds,
      input.reach,
    );
    cameraInputs.current = { ...input, zoom: result.zoom, center: result.center };
    setZoom(result.zoom);
    setCenter(result.center);
    dismissHint();
  };
  // 平滑縮放與移動：每格往目標靠近一段（約 150–250ms 到位）；使用者一拖曳就停止。偏好減少動態時直接到位。
  const reduceMotion = () =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const zoomGoal = useRef<{ zoom: number; point: Size; frames: number } | null>(null);
  const centerGoal = useRef<{ center: Size; frames: number; done?: () => void } | null>(null);
  const frame = useRef<number | null>(null);
  const stopMotion = () => {
    centerGoal.current?.done?.();
    zoomGoal.current = null;
    centerGoal.current = null;
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = null;
  };
  const tick = () => {
    frame.current = null;
    const z = zoomGoal.current,
      c = centerGoal.current;
    if (z) {
      const cur = cameraInputs.current.zoom,
        diff = z.zoom - cur;
      if (Math.abs(diff) < 0.003 || ++z.frames > 40) {
        zoomTo(z.zoom, z.point);
        zoomGoal.current = null;
      } else zoomTo(cur + diff * 0.35, z.point);
    }
    if (c) {
      const input = cameraInputs.current;
      const now = frameView(
        input.imageSize,
        input.size,
        input.center,
        input.inset,
        input.zoom,
        input.bounds,
        input.reach,
      ).center;
      const dx = c.center[0] - now[0],
        dy = c.center[1] - now[1];
      const done = Math.hypot(dx, dy) < 0.0008 || ++c.frames > 40;
      const next: Size = done ? c.center : [now[0] + dx * 0.22, now[1] + dy * 0.22];
      cameraInputs.current = { ...input, center: next };
      setCenter(next);
      if (done) {
        centerGoal.current = null;
        c.done?.();
      }
    }
    if (zoomGoal.current || centerGoal.current) frame.current = requestAnimationFrame(tick);
  };
  const run = () => {
    if (!frame.current) frame.current = requestAnimationFrame(tick);
  };
  const smoothZoom = (next: number, point?: Size) => {
    const input = cameraInputs.current,
      lim = zoomLimits(input.imageSize, input.size, input.bounds);
    const target = Math.min(Math.max(next, lim.min), lim.max),
      p = point ?? [input.size[0] / 2, input.size[1] / 2];
    if (reduceMotion()) {
      zoomTo(target, p);
      return;
    }
    zoomGoal.current = { zoom: target, point: p, frames: 0 };
    dismissHint();
    run();
  };
  const smoothCenter = (target: Size, done?: () => void) => {
    const input = cameraInputs.current;
    // 目標先經過界線換算，動畫才會停在真正到得了的位置
    const goal = frameView(
      input.imageSize,
      input.size,
      target,
      input.inset,
      input.zoom,
      input.bounds,
      input.reach,
    ).center;
    if (reduceMotion()) {
      setCenter(goal);
      done?.();
      return;
    }
    centerGoal.current = { center: goal, frames: 0, done };
    run();
  };
  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const input = cameraInputs.current;
      const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? rect.height : 1;
      const point: Size = [event.clientX - rect.left, event.clientY - rect.top];
      // 觸控板捏合（瀏覽器以 Ctrl＋滾輪送出）：跟手直接縮放
      markUserMove();
      if (event.ctrlKey) {
        stopMotion();
        zoomTo(input.zoom * Math.exp(-event.deltaY * unit * 0.01), point);
        return;
      }
      // 滑鼠滾輪 → 以游標為中心平滑縮放（跟一般線上地圖一樣）；觸控板雙指滑動、Shift＋滾輪 → 捲動。
      // 滑鼠滾輪一格是 120 的倍數（wheelDeltaY），或以「行」為單位；觸控板是連續的小數值。
      const legacy = (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
      const mouseWheel =
        !event.shiftKey &&
        !event.deltaX &&
        (event.deltaMode === 1 || (legacy ? legacy % 120 === 0 : Math.abs(event.deltaY) >= 50));
      if (mouseWheel) {
        smoothZoom((zoomGoal.current?.zoom ?? input.zoom) * Math.exp(-event.deltaY * unit * 0.0016), point);
        return;
      }
      stopMotion();
      const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit,
        dy = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unit;
      const next = panFrame(
        input.imageSize,
        input.size,
        input.center,
        input.inset,
        [-dx, -dy],
        input.zoom,
        input.bounds,
        input.reach,
      );
      cameraInputs.current = { ...input, center: next };
      setCenter(next);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [illustration, imageError]);
  // 量測詳情面板蓋住地圖的範圍：手機底部面板→下方、桌面側欄→右側。
  useEffect(() => {
    const stage = svg.current,
      panel = document.querySelector('.detail-panel');
    if (follow || !focusRef || !stage || !panel) {
      setInset(NO_INSET);
      return;
    }
    const measure = () => {
      const p = panel.getBoundingClientRect(),
        r = stage.getBoundingClientRect();
      if (!p.width || !p.height) {
        setInset(NO_INSET);
        return;
      }
      const sheet = p.left - r.left < 40 && p.right > r.right - 40;
      setInset(
        sheet
          ? { right: 0, bottom: Math.max(0, r.bottom - p.top) }
          : { right: Math.max(0, r.right - p.left), bottom: 0 },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [focusRef, follow]);
  const drag = useRef<{ id: number; x: number; y: number; center: Size; moved: boolean } | null>(null);
  // 觸控捏合：記錄每個指標位置；兩指時以起始距離與中點計算倍率與位移
  const pointers = useRef(new Map<number, Size>());
  const pinch = useRef<{ distance: number; mid: Size; zoom: number; center: Size } | null>(null);
  const pinchState = () => {
    const [a, b] = [...pointers.current.values()],
      rect = svg.current!.getBoundingClientRect();
    return {
      distance: Math.hypot(a[0] - b[0], a[1] - b[1]),
      mid: [(a[0] + b[0]) / 2 - rect.left, (a[1] + b[1]) / 2 - rect.top] as Size,
    };
  };
  const suppressClick = useRef(false);
  const selected = illustration?.anchors.find(a => a.ref === focusRef);
  // 選取時平滑捲動到該建築，置於面板外可見區中央（面板量好後再移，位置才準）
  useEffect(() => {
    if (!selected) return;
    const id = requestAnimationFrame(() => smoothCenter([selected.x, selected.y]));
    return () => cancelAnimationFrame(id);
  }, [selected, inset.bottom, inset.right]);
  // 選取時適度放大、關閉時回到放大前：
  // - 從沒有選取到選取：記下當時的位置與倍率；倍率低於目標（桌面 1.3、手機 1.2，抽屜已蓋住下半部）才放大，已放大的不動
  // - 直接換到另一個地點：維持目前倍率，只平移
  // - 關閉：選取期間使用者沒自己拖曳、縮放過，才回到放大前；動過就停在原處
  // - 用網址（分享連結、QR）直接開啟的地點沒有「放大前」，關閉後停在原處
  const preSelect = useRef<{ zoom: number; center: Size } | null>(null);
  const userMoved = useRef(false);
  const lastFocus = useRef<string | null | undefined>(undefined);
  const markUserMove = () => {
    userMoved.current = true;
  };
  useLayoutEffect(() => {
    const prev = lastFocus.current,
      now = selected?.ref ?? null;
    lastFocus.current = now;
    if (prev === now) return;
    const input = cameraInputs.current;
    // 放大與回復都以可見區中心為支點，配合同時進行的平移
    const pivot: Size = [
      (input.size[0] - input.inset.right) / 2,
      (input.inset.top ?? 0) + (input.size[1] - input.inset.bottom - (input.inset.top ?? 0)) / 2,
    ];
    if (now && !prev) {
      userMoved.current = false;
      // 第一次出現（網址帶入）時 prev 是 undefined：不記錄、不放大
      if (prev === undefined) {
        preSelect.current = null;
        return;
      }
      const v = frameView(
        input.imageSize,
        input.size,
        input.center,
        input.inset,
        input.zoom,
        input.bounds,
        input.reach,
      );
      preSelect.current = { zoom: v.zoom, center: v.center };
      const target = input.size[0] <= 720 ? 1.2 : 1.3;
      if (v.zoom < target - 0.01) smoothZoom(target, pivot);
      return;
    }
    if (!now && prev) {
      const back = preSelect.current,
        restore = !!back && !userMoved.current;
      preSelect.current = null;
      setLinger(true);
      if (restore) smoothZoom(back!.zoom, pivot);
      // 面板收掉後（下一格）再算：回到放大前，或停在原處但拉回插畫界內（不留在邊界外的延伸背景）
      const id = requestAnimationFrame(() => {
        const cur = cameraInputs.current;
        smoothCenter(
          restore
            ? back!.center
            : frameView(cur.imageSize, cur.size, cur.center, cur.inset, cur.zoom, cur.bounds).center,
          () => setLinger(false),
        );
      });
      return () => cancelAnimationFrame(id);
    }
  }, [selected?.ref]);
  // 現場 QR 碼開啟：沒有選取時先把「你在這裡」捲到畫面中央
  const hereAnchor = hereRef ? illustration?.anchors.find(a => a.ref === hereRef) : undefined;
  useEffect(() => {
    if (hereAnchor && !selected) setCenter([hereAnchor.x, hereAnchor.y]);
  }, [hereAnchor]);
  // 回報選取氣泡的螢幕座標（捲動、拖曳、視窗改變都會更新），讓桌面詳情卡片跟著氣泡
  useLayoutEffect(() => {
    if (!onFocusScreen) return;
    const el = svg.current;
    if (!el || !selected || !illustration) {
      onFocusScreen(null);
      return;
    }
    // 以選取氣泡（或展開的設施圖示）的實際外框為準，卡片才不會蓋到氣泡本身；找不到時退回中心點
    const bubble = el.querySelector(
      '.illustration-anchor.is-selected .anchor-bubble > span, .facility-icon.is-open .facility-pill',
    );
    if (bubble) {
      const b = bubble.getBoundingClientRect();
      onFocusScreen([b.left, b.top, b.right, b.bottom]);
      return;
    }
    const v = frameView([illustration.width, illustration.height], size, center, frameInset, zoom, bounds, activeReach),
      r = el.getBoundingClientRect();
    const x = r.left + (selected.x * illustration.width - v.x) * v.scale,
      y = r.top + (selected.y * illustration.height - v.y) * v.scale;
    onFocusScreen([x, y, x, y]);
  }, [selected, center, frameInset.right, frameInset.bottom, size, illustration, onFocusScreen, zoom, bounds]);
  if (!illustration || imageError)
    return (
      <div className="empty-state">
        <h3 className={ty('h5')}>{t('插畫暫時無法載入', 'Illustration unavailable')}</h3>
        <p className={ty('body-sm', { muted: true })}>
          {t(
            '請切換清單，仍可搜尋建築、單位與樓層。',
            'The directory and floor information are still available in List view.',
          )}
        </p>
      </div>
    );
  const w = illustration.width,
    h = illustration.height;
  const view = frameView(imageSize, size, center, frameInset, zoom, bounds, activeReach);
  const limits = zoomLimits(imageSize, size, bounds);
  const b0: [number, number, number, number] = bounds ?? [0, 0, w, h];
  const imageUrl = `${import.meta.env.BASE_URL}${illustration.image}`;
  const { worldScale: markerScale, hitSide } = markerMetrics(view.scale, view.fitScale);
  const layoutScale = markerMetrics(
    (view.scale / view.zoom) * Math.min(Math.max(settledZoom, limits.min), limits.max),
    view.fitScale,
  ).worldScale;
  // 資料密度分層（桌面、手機一致）：放大到 1.25 倍以上或正在搜尋時，才畫 ATM、停車場等次級設施與棟別代碼角標；
  // 沒放大時次級設施只在選取、所屬建築被選取或「你在這裡」時出現（規則見 MapMarkers），代碼在滑過、聚焦或選取時出現
  const detailed = view.zoom >= 1.25 || searching;
  // 中央注目：可見區中央的氣泡維持原尺寸，往邊緣最多縮到 85%（字不小於 12px）；以可見區中心與半對角線計算
  const lens = {
    x: view.center[0] * w,
    y: view.center[1] * h,
    r: Math.hypot(size[0] - frameInset.right, size[1] - frameInset.bottom - (frameInset.top ?? 0)) / 2 / view.scale,
    px: markerScale * view.scale,
  };
  // 給螢幕閱讀器的狀態：目前有幾個熱區（標記的版面與繪製在 MapMarkers）
  const visible = illustration.anchors.filter(a =>
    results.some(r => r.poi.ref === a.ref && r.poi.categories.some(category => layers.includes(category))),
  );
  const endDrag = () => {
    drag.current = null;
  };
  const releasePointer = (id: number) => {
    pointers.current.delete(id);
    if (pointers.current.size < 2) pinch.current = null;
    if (!pointers.current.size) endDrag();
  };
  return (
    <div className="illustrated-map">
      <div className="illustration-heading">
        <div>
          <span className="eyebrow">{t('從風景開始探索', 'EXPLORE THROUGH THE LANDSCAPE')}</span>
          <h3>{t('熟悉的風景，清楚的方向。', 'A familiar landscape. A clearer way.')}</h3>
        </div>
        <span className="concept-tag">{t('插畫概念稿', 'Concept illustration')}</span>
      </div>
      <div className="illustration-stage">
        {/* 縮小看全圖時，插畫外圍以同一張圖放大模糊延伸，取代白邊 */}
        {loaded && (
          <div className="illustration-backdrop" aria-hidden="true" style={{ backgroundImage: `url("${imageUrl}")` }} />
        )}
        <svg
          ref={svg}
          viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
          role="group"
          aria-label={t(
            '校園插畫概念稿，可捲動與選取示範地標',
            'Campus concept illustration; scroll to explore and select draft landmarks',
          )}
          onDragStart={event => event.preventDefault()}
          onClickCapture={event => {
            if (event.detail !== 0 && suppressClick.current) {
              event.preventDefault();
              event.stopPropagation();
              suppressClick.current = false;
            }
          }}
          // 點地圖空白處（不是標記）關閉詳情卡；拖曳、捏合後的 click 已在上面攔下，不會誤關
          onClick={event => {
            if (!(event.target as Element).closest('[role=button]')) onBackgroundClick?.();
          }}
          onDoubleClick={event => {
            if ((event.target as Element).closest('.illustration-anchor, .facility-icon')) return;
            const rect = event.currentTarget.getBoundingClientRect();
            // 雙擊放大；已到上限時回到起始滿版
            markUserMove();
            smoothZoom(zoom >= limits.max - 0.01 ? 1 : zoom * 1.6, [
              event.clientX - rect.left,
              event.clientY - rect.top,
            ]);
          }}
          onPointerDown={event => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            stopMotion();
            pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
            if (pointers.current.size === 2) {
              // 第二指按下：改為捏合，取消單指拖曳
              for (const id of pointers.current.keys())
                if (!event.currentTarget.hasPointerCapture(id))
                  try {
                    event.currentTarget.setPointerCapture(id);
                  } catch {
                    /* 指標已結束 */
                  }
              drag.current = null;
              suppressClick.current = true;
              pinch.current = { ...pinchState(), zoom, center: view.center };
              dismissHint();
              markUserMove();
              return;
            }
            if (!event.isPrimary) return;
            event.preventDefault();
            suppressClick.current = false;
            drag.current = {
              id: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              center: view.center,
              moved: false,
            };
            if (!(event.target as Element).closest('.illustration-anchor, .facility-icon'))
              event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            if (pointers.current.has(event.pointerId))
              pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
            const start = pinch.current;
            if (start && pointers.current.size === 2) {
              const now = pinchState();
              // 以起始中點縮放，再依中點移動量平移
              const scaled = zoomFrame(
                imageSize,
                size,
                start.center,
                frameInset,
                start.zoom,
                (start.zoom * now.distance) / start.distance,
                start.mid,
                bounds,
                activeReach,
              );
              setZoom(scaled.zoom);
              setCenter(
                panFrame(
                  imageSize,
                  size,
                  scaled.center,
                  frameInset,
                  [now.mid[0] - start.mid[0], now.mid[1] - start.mid[1]],
                  scaled.zoom,
                  bounds,
                  activeReach,
                ),
              );
              return;
            }
            const origin = drag.current;
            if (!origin || event.pointerId !== origin.id) return;
            const dx = event.clientX - origin.x,
              dy = event.clientY - origin.y;
            if (!origin.moved && Math.hypot(dx, dy) < 4) return;
            if (!origin.moved) {
              dismissHint();
              markUserMove();
            }
            origin.moved = true;
            suppressClick.current = true;
            if (!event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.setPointerCapture(event.pointerId);
            setCenter(panFrame(imageSize, size, origin.center, frameInset, [dx, dy], zoom, bounds, activeReach));
          }}
          onPointerUp={event => releasePointer(event.pointerId)}
          onPointerCancel={event => releasePointer(event.pointerId)}
          onLostPointerCapture={event => releasePointer(event.pointerId)}
          onPointerLeave={event => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) releasePointer(event.pointerId);
          }}
        >
          {!loaded && <rect className="illustration-skeleton" width={w} height={h} />}
          {/* 插畫只顯示可視範圍，四邊羽化淡入延伸背景（底部紙張白邊處較寬），縮小看全圖時不會出現生硬的邊 */}
          <defs>
            <linearGradient id="ill-fade-y" gradientUnits="userSpaceOnUse" x1="0" y1={b0[1]} x2="0" y2={b0[3]}>
              <stop offset="0" stopColor="#000" />
              <stop offset={18 / (b0[3] - b0[1])} stopColor="#fff" />
              <stop offset={1 - 70 / (b0[3] - b0[1])} stopColor="#fff" />
              <stop offset="1" stopColor="#000" />
            </linearGradient>
            <linearGradient id="ill-fade-x" gradientUnits="userSpaceOnUse" x1={b0[0]} y1="0" x2={b0[2]} y2="0">
              <stop offset="0" stopColor="#000" />
              <stop offset={18 / (b0[2] - b0[0])} stopColor="#fff" />
              <stop offset={1 - 18 / (b0[2] - b0[0])} stopColor="#fff" />
              <stop offset="1" stopColor="#000" />
            </linearGradient>
            <mask
              id="ill-mask-y"
              maskUnits="userSpaceOnUse"
              x={b0[0]}
              y={b0[1]}
              width={b0[2] - b0[0]}
              height={b0[3] - b0[1]}
            >
              <rect x={b0[0]} y={b0[1]} width={b0[2] - b0[0]} height={b0[3] - b0[1]} fill="url(#ill-fade-y)" />
            </mask>
            <mask
              id="ill-mask-x"
              maskUnits="userSpaceOnUse"
              x={b0[0]}
              y={b0[1]}
              width={b0[2] - b0[0]}
              height={b0[3] - b0[1]}
            >
              <rect x={b0[0]} y={b0[1]} width={b0[2] - b0[0]} height={b0[3] - b0[1]} fill="url(#ill-fade-x)" />
            </mask>
          </defs>
          <g mask="url(#ill-mask-y)">
            <image
              href={imageUrl}
              width={w}
              height={h}
              mask="url(#ill-mask-x)"
              onLoad={() => setLoaded(true)}
              onError={() => setImageError(true)}
              pointerEvents="none"
            />
          </g>
          {loaded && (
            <MapMarkers
              illustration={illustration}
              results={results}
              layers={layers}
              focusRef={focusRef}
              selectedRef={selectedRef}
              markerScale={markerScale}
              hitSide={hitSide}
              onSelect={onSelect}
              boardingRefs={boardingRefs}
              hereRef={hereRef}
              minorFacilities={detailed}
              showCodes={detailed}
              lens={lens}
              layoutScale={layoutScale}
            />
          )}
        </svg>
        {hint && mobile && loaded && (
          <Alert className="map-hint" role="note">
            <Alert.Content>
              <Alert.Description>{t('拖曳看更多・雙指縮放', 'Drag to explore · pinch to zoom')}</Alert.Description>
            </Alert.Content>
            <CloseButton aria-label={t('知道了', 'Got it')} onPress={dismissHint} />
          </Alert>
        )}
        <div className="illustration-controls">
          <ButtonGroup orientation="vertical" variant="tertiary" aria-label={t('地圖縮放', 'Map zoom')}>
            <Button
              isIconOnly
              aria-label={t('放大', 'Zoom in')}
              isDisabled={zoom >= limits.max - 0.01}
              onPress={() => {
                markUserMove();
                smoothZoom(zoom * 1.4);
              }}
            >
              ＋
            </Button>
            <Button
              isIconOnly
              aria-label={t('縮小', 'Zoom out')}
              isDisabled={zoom <= limits.min + 0.01}
              onPress={() => {
                markUserMove();
                smoothZoom(zoom / 1.4);
              }}
            >
              －
            </Button>
            <Button
              isIconOnly
              className="zoom-all"
              aria-label={t('看全圖', 'Show whole map')}
              isDisabled={zoom <= limits.min + 0.01}
              onPress={() => {
                markUserMove();
                smoothZoom(limits.min);
              }}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path
                  d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </Button>
          </ButtonGroup>
        </div>
      </div>
      <div className="map-credits">
        <Surface className="map-credits-surface">
          <span>{t('NUU 校園導覽', 'NUU Campus Explorer')}</span>
          <span aria-hidden="true">·</span>
          {/* 來源聲明：HeroUI Popover（Escape、點外面都能關，關閉後焦點回到按鈕） */}
          <Popover>
            <Button variant="ghost" size="sm" className="credits-trigger">
              <svg className="credits-icon" viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path d="M10 9v5M10 6.2v.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span className="credits-text">{t('AI 插畫草稿 · 來源聲明', 'AI concept · Credits')}</span>
            </Button>
            <Popover.Content className="map-source-panel" placement="top start" offset={10}>
              <Popover.Dialog>
                <Popover.Heading className="map-source-title">{t('圖像與資料聲明', 'Artwork & data')}</Popover.Heading>
                <p>
                  {t(
                    '插畫為 AI 輔助生成的概念稿；建築外觀、相對位置與熱區尚待校正，不供定位或導航。',
                    'AI-generated concept artwork. Buildings, positions and hotspots are unverified; not for positioning or navigation.',
                  )}
                </p>
                <p>
                  {t(
                    '名錄與樓層：使用者提供的校園名錄。插畫圖像不代表校方正式圖資或版權聲明。',
                    'Directory and floors: the supplied campus directory. The artwork does not imply official university mapping or copyright ownership.',
                  )}
                </p>
                <p>
                  {t(
                    '拖曳或觸控板雙指滑動移動地圖；滑鼠滾輪、雙指捏合、雙擊或右下按鈕縮放。',
                    'Drag or two-finger scroll to move; mouse wheel, pinch, double-click or the buttons to zoom.',
                  )}
                </p>
              </Popover.Dialog>
            </Popover.Content>
          </Popover>
        </Surface>
      </div>
      <p className="sr-only" role="status">
        {t(visible.length + ' 個示範標記顯示中。', visible.length + ' draft markers visible.')}
        {selectedRef && !selected && t('此地點尚未配置插畫熱區。', 'This place has no illustration hotspot.')}
        {!visible.length &&
          t('目前沒有符合的示範標記，完整結果請切換清單。', 'No draft markers match; use the list for all results.')}
      </p>
    </div>
  );
}
