import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { CampusIllustration } from '../data/types';
import { frameView, panFrame, zoomFrame, zoomLimits } from './illustrationFrame';
import type { Bounds, Inset, Size } from './illustrationFrame';

type UseMapCameraOptions = {
  svgRef: RefObject<SVGSVGElement | null>;
  illustration: CampusIllustration | null;
  imageSize: Size;
  viewportSize: Size;
  frameInset: Inset;
  bounds?: Bounds;
  reach?: Bounds;
  focusRef: string | null;
  hereRef: string | null;
  imageError: boolean;
  onInteract: () => void;
};

type CameraInputs = {
  imageSize: Size;
  size: Size;
  center: Size;
  inset: Inset;
  zoom: number;
  bounds?: Bounds;
  reach?: Bounds;
};

type TweenMotion = {
  kind: 'tween';
  startTime: number;
  duration: number;
  startZoom: number;
  targetZoom: number;
  startCenter: Size;
  targetCenter: Size;
  pivot?: Size;
  done?: () => void;
};

type WheelMotion = {
  kind: 'wheel';
  lastTime: number;
  targetZoom: number;
  point: Size;
};

type CameraMotion = TweenMotion | WheelMotion;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * 計算將目標熱區放入可視安全區所需的鏡頭中心：
 * - 若目標已在安全區內且倍率無須改變，回傳 null（原地不動，避免切換氣泡造成強烈晃動）；
 * - 若目標在畫面內但靠近邊緣／被抽屜遮住，僅輕柔移入內側舒適帶；
 * - 若目標在畫面外（如搜尋跳轉或 QR 落地），平滑移至可視區中央。
 */
function computeComfortTarget(anchor: Size, input: CameraInputs, targetZoom: number): Size | null {
  const [iw, ih] = input.imageSize;
  const [vw, vh] = input.size;
  const cur = frameView(input.imageSize, input.size, input.center, input.inset, input.zoom, input.bounds, input.reach);
  const visLeft = 0;
  const visRight = Math.max(1, vw - input.inset.right);
  const visTop = input.inset.top ?? 0;
  const visBottom = Math.max(visTop + 1, vh - input.inset.bottom);
  const visW = Math.max(1, visRight - visLeft);
  const visH = Math.max(1, visBottom - visTop);
  const visCenterX = (visLeft + visRight) / 2;
  const visCenterY = (visTop + visBottom) / 2;

  const sx = (anchor[0] * iw - cur.x) * cur.scale;
  const sy = (anchor[1] * ih - cur.y) * cur.scale;

  const mobile = vw <= 720;
  const padX = Math.min(visW * (mobile ? 0.2 : 0.16), mobile ? 64 : 130);
  const padY = Math.min(visH * (mobile ? 0.2 : 0.16), mobile ? 56 : 96);
  const inSafe =
    sx >= visLeft + padX && sx <= visRight - padX &&
    sy >= visTop + padY && sy <= visBottom - padY;

  if (inSafe && Math.abs(targetZoom - cur.zoom) < 0.015) return null;

  const onScreen = sx >= visLeft && sx <= visRight && sy >= visTop && sy <= visBottom;
  const innerX = Math.min(visW * (mobile ? 0.34 : 0.28), mobile ? 104 : 230);
  const innerY = Math.min(visH * (mobile ? 0.34 : 0.26), mobile ? 96 : 160);

  let goalSx = visCenterX;
  let goalSy = visCenterY;
  if (onScreen) {
    goalSx = visLeft + innerX < visRight - innerX ? clamp(sx, visLeft + innerX, visRight - innerX) : visCenterX;
    goalSy = visTop + innerY < visBottom - innerY ? clamp(sy, visTop + innerY, visBottom - innerY) : visCenterY;
  }

  const nextProbe = frameView(input.imageSize, input.size, cur.center, input.inset, targetZoom, input.bounds, input.reach);
  const cx = anchor[0] * iw - (goalSx - visCenterX) / nextProbe.scale;
  const cy = anchor[1] * ih - (goalSy - visCenterY) / nextProbe.scale;
  const clamped = frameView(input.imageSize, input.size, [cx / iw, cy / ih], input.inset, nextProbe.zoom, input.bounds, input.reach).center;

  const movePx = Math.hypot((clamped[0] - cur.center[0]) * iw, (clamped[1] - cur.center[1]) * ih) * nextProbe.scale;
  if (movePx < 3 && Math.abs(nextProbe.zoom - cur.zoom) < 0.015) return null;
  return clamped;
}

/**
 * 封裝插畫地圖的鏡頭狀態、時間驅動平滑縮放／平移、滑鼠滾輪、觸控板與雙指捏合手勢，
 * 以及選取熱區時的可視安全區溫和對焦與關閉詳情後平順還原。
 */
export function useMapCamera({ svgRef, illustration, imageSize, viewportSize, frameInset, bounds, reach, focusRef, hereRef, imageError, onInteract }: UseMapCameraOptions) {
  const [center, setCenter] = useState<Size>([.5, .5]);
  const [zoom, setZoom] = useState(1);
  // 縮放停下來（約 130ms 沒變化）後才更新精細度與排版倍率，捏合、滾輪縮放途中不重排、不閃動
  const [settledZoom, setSettledZoom] = useState(1);
  const [isMoving, setIsMoving] = useState(false);
  const movingTimer = useRef<number | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setSettledZoom(zoom), 130);
    return () => clearTimeout(id);
  }, [zoom]);

  // 超出核心 bounds 的寬容只在有選取時啟用；關閉詳情先保留 linger 讓地圖平滑拉回界內，避免跳動
  const [linger, setLinger] = useState(false);
  const activeReach = focusRef || linger ? reach : undefined;

  const cameraInputs = useRef<CameraInputs>({ imageSize, size: viewportSize, center, inset: frameInset, zoom, bounds, reach: activeReach });
  cameraInputs.current = { imageSize, size: viewportSize, center, inset: frameInset, zoom, bounds, reach: activeReach };

  const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = useRef<CameraMotion | null>(null);
  const frame = useRef<number | null>(null);

  const setMovingActive = (active: boolean) => {
    if (movingTimer.current) {
      clearTimeout(movingTimer.current);
      movingTimer.current = null;
    }
    if (active) {
      setIsMoving(true);
    } else {
      movingTimer.current = window.setTimeout(() => {
        movingTimer.current = null;
        if (!motion.current && !drag.current?.moved && !pinch.current) setIsMoving(false);
      }, 90);
    }
  };

  const stopMotion = () => {
    const cur = motion.current;
    motion.current = null;
    if (frame.current) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    if (cur?.kind === 'tween') cur.done?.();
    setMovingActive(false);
  };

  // 切換校區底圖時重設鏡頭與動畫，避免繼承上一個校區的縮放倍率或偏移
  const imageKey = illustration?.image ?? '';
  useEffect(() => {
    stopMotion();
    setCenter([.5, .5]);
    setZoom(1);
    setSettledZoom(1);
    setLinger(false);
    setIsMoving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageKey]);

  const zoomTo = (next: number, point?: Size) => {
    const input = cameraInputs.current;
    const result = zoomFrame(input.imageSize, input.size, input.center, input.inset, input.zoom, next, point ?? [input.size[0] / 2, input.size[1] / 2], input.bounds, input.reach);
    cameraInputs.current = { ...input, zoom: result.zoom, center: result.center };
    setZoom(result.zoom);
    setCenter(result.center);
    onInteract();
  };

  const tick = (now: number) => {
    frame.current = null;
    const m = motion.current;
    if (!m) {
      setMovingActive(false);
      return;
    }
    const input = cameraInputs.current;

    if (m.kind === 'wheel') {
      const dt = Math.min(48, Math.max(4, now - m.lastTime));
      m.lastTime = now;
      const cur = input.zoom;
      const diff = m.targetZoom - cur;
      const alpha = 1 - Math.exp(-dt / 58);
      const done = Math.abs(diff) < 0.0025;
      const nextZoom = done ? m.targetZoom : cur + diff * alpha;
      const result = zoomFrame(input.imageSize, input.size, input.center, input.inset, cur, nextZoom, m.point, input.bounds, input.reach);
      cameraInputs.current = { ...input, zoom: result.zoom, center: result.center };
      setZoom(result.zoom);
      setCenter(result.center);
      if (done) {
        motion.current = null;
        setMovingActive(false);
      } else {
        frame.current = requestAnimationFrame(tick);
      }
      return;
    }

    // 統一時間曲線（easeOutCubic）：縮放採對數線性插值與平移同步推進，在 60Hz／120Hz 裝置走出平直柔和軌跡
    const rawT = m.duration <= 0 ? 1 : clamp((now - m.startTime) / m.duration, 0, 1);
    const k = easeOutCubic(rawT);
    const nextZoom = rawT >= 1
      ? m.targetZoom
      : m.startZoom * Math.pow(m.targetZoom / Math.max(0.001, m.startZoom), k);

    if (m.pivot) {
      const result = zoomFrame(input.imageSize, input.size, m.startCenter, input.inset, m.startZoom, nextZoom, m.pivot, input.bounds, input.reach);
      cameraInputs.current = { ...input, zoom: result.zoom, center: result.center };
      setZoom(result.zoom);
      setCenter(result.center);
    } else {
      const nextCenter: Size = rawT >= 1
        ? m.targetCenter
        : [
            m.startCenter[0] + (m.targetCenter[0] - m.startCenter[0]) * k,
            m.startCenter[1] + (m.targetCenter[1] - m.startCenter[1]) * k,
          ];
      cameraInputs.current = { ...input, zoom: nextZoom, center: nextCenter };
      setZoom(nextZoom);
      setCenter(nextCenter);
    }

    if (rawT >= 1) {
      const done = m.done;
      motion.current = null;
      setMovingActive(false);
      done?.();
    } else {
      frame.current = requestAnimationFrame(tick);
    }
  };

  const run = () => {
    setMovingActive(true);
    if (!frame.current) frame.current = requestAnimationFrame(tick);
  };

  const startTween = (nextZoom: number, targetCenter: Size, options?: { pivot?: Size; duration?: number; done?: () => void; reachOverride?: Bounds | undefined }) => {
    const input = cameraInputs.current;
    const effectiveReach = options && 'reachOverride' in options ? options.reachOverride : input.reach;
    const lim = zoomLimits(input.imageSize, input.size, input.bounds);
    const clampedZoom = clamp(nextZoom, lim.min, lim.max);
    const curView = frameView(input.imageSize, input.size, input.center, input.inset, input.zoom, input.bounds, effectiveReach);
    const goalCenter = frameView(input.imageSize, input.size, targetCenter, input.inset, clampedZoom, input.bounds, effectiveReach).center;

    if (motion.current?.kind === 'tween') motion.current.done?.();

    const movePx = Math.hypot((goalCenter[0] - curView.center[0]) * input.imageSize[0], (goalCenter[1] - curView.center[1]) * input.imageSize[1]) * curView.scale;
    const zoomRatio = Math.abs(Math.log(clampedZoom / Math.max(0.001, curView.zoom)));
    if (movePx < 1.5 && zoomRatio < 0.008 && !options?.pivot) {
      motion.current = null;
      options?.done?.();
      return;
    }

    if (reduceMotion()) {
      motion.current = null;
      if (frame.current) { cancelAnimationFrame(frame.current); frame.current = null; }
      if (options?.pivot) {
        const res = zoomFrame(input.imageSize, input.size, curView.center, input.inset, curView.zoom, clampedZoom, options.pivot, input.bounds, effectiveReach);
        cameraInputs.current = { ...input, zoom: res.zoom, center: res.center };
        setZoom(res.zoom);
        setCenter(res.center);
      } else {
        cameraInputs.current = { ...input, zoom: clampedZoom, center: goalCenter };
        setZoom(clampedZoom);
        setCenter(goalCenter);
      }
      options?.done?.();
      return;
    }

    // 依移動距離自動微調時長（240ms–340ms）：短距離輕巧不拖泥帶水，長距離沉穩不甩頭
    const autoDuration = clamp(Math.round(230 + movePx * 0.22 + zoomRatio * 140), 240, 340);
    motion.current = {
      kind: 'tween',
      startTime: performance.now(),
      duration: options?.duration ?? autoDuration,
      startZoom: curView.zoom,
      targetZoom: clampedZoom,
      startCenter: curView.center,
      targetCenter: goalCenter,
      pivot: options?.pivot,
      done: options?.done,
    };
    run();
  };

  const smoothZoom = (next: number, point?: Size) => {
    const input = cameraInputs.current;
    const lim = zoomLimits(input.imageSize, input.size, input.bounds);
    const target = clamp(next, lim.min, lim.max);
    const p = point ?? [input.size[0] / 2, input.size[1] / 2];
    onInteract();
    startTween(target, input.center, { pivot: p, duration: 240 });
  };

  const wheelZoom = (next: number, point: Size) => {
    const input = cameraInputs.current;
    const lim = zoomLimits(input.imageSize, input.size, input.bounds);
    const target = clamp(next, lim.min, lim.max);
    if (reduceMotion()) { zoomTo(target, point); return; }
    if (motion.current?.kind === 'tween') motion.current.done?.();
    motion.current = { kind: 'wheel', lastTime: performance.now(), targetZoom: target, point };
    onInteract();
    run();
  };

  const smoothFrame = (nextZoom: number, targetCenter: Size, done?: () => void) => {
    onInteract();
    startTween(nextZoom, targetCenter, { done });
  };

  useEffect(() => () => {
    if (frame.current) cancelAnimationFrame(frame.current);
    if (movingTimer.current) clearTimeout(movingTimer.current);
  }, []);

  const preSelect = useRef<{ zoom: number; center: Size } | null>(null);
  const userMoved = useRef(false);
  const lastFocus = useRef<string | null | undefined>(undefined);
  const markUserMove = () => { userMoved.current = true; };

  // 滾輪與觸控板捏合／雙指捲動
  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const input = cameraInputs.current;
      const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? rect.height : 1;
      const point: Size = [event.clientX - rect.left, event.clientY - rect.top];
      markUserMove();
      if (event.ctrlKey) {
        stopMotion();
        setMovingActive(true);
        zoomTo(input.zoom * Math.exp(-event.deltaY * unit * .01), point);
        setMovingActive(false);
        return;
      }
      const legacy = (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
      const mouseWheel = !event.shiftKey && !event.deltaX && (event.deltaMode === 1 || (legacy ? legacy % 120 === 0 : Math.abs(event.deltaY) >= 50));
      if (mouseWheel) {
        const baseZoom = motion.current?.kind === 'wheel' ? motion.current.targetZoom : input.zoom;
        wheelZoom(baseZoom * Math.exp(-event.deltaY * unit * .0016), point);
        return;
      }
      stopMotion();
      const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit;
      const dy = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unit;
      const next = panFrame(input.imageSize, input.size, input.center, input.inset, [-dx, -dy], input.zoom, input.bounds, input.reach);
      cameraInputs.current = { ...input, center: next };
      setCenter(next);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [illustration, imageError]);

  const selected = illustration?.anchors.find(a => a.ref === focusRef);

  // 統一處理選取切換與關閉還原：單一時間曲線同步推進縮放與平移，並採可視安全區減少切換晃動
  useLayoutEffect(() => {
    const prev = lastFocus.current;
    const now = selected?.ref ?? null;
    lastFocus.current = now;
    if (prev === now) return;

    const input = cameraInputs.current;
    if (now && selected) {
      if (prev === undefined) {
        // 首次帶入網址參數：僅在不在安全區時溫和對齊
        preSelect.current = null;
        const goal = computeComfortTarget([selected.x, selected.y], input, input.zoom);
        if (goal) startTween(input.zoom, goal);
        return;
      }
      if (!prev) {
        // 未選取 → 選取：記下原視角，若倍率偏小則微幅放大並將目標放入可視舒適區
        userMoved.current = false;
        const cur = frameView(input.imageSize, input.size, input.center, input.inset, input.zoom, input.bounds, input.reach);
        preSelect.current = { zoom: cur.zoom, center: cur.center };
        const desiredZoom = input.size[0] <= 720 ? 1.15 : 1.22;
        const targetZoom = cur.zoom < desiredZoom - 0.03 ? desiredZoom : cur.zoom;
        const goal = computeComfortTarget([selected.x, selected.y], { ...input, reach }, targetZoom);
        if (goal) startTween(targetZoom, goal, { reachOverride: reach });
        return;
      }
      // 氣泡 A → 氣泡 B：已在安全區內就原地不動；靠邊或被遮擋時才輕柔移入可視舒適區
      const goal = computeComfortTarget([selected.x, selected.y], { ...input, reach }, input.zoom);
      if (goal) startTween(input.zoom, goal, { reachOverride: reach });
      return;
    }

    if (!now && prev) {
      // 關閉詳情：若使用者未曾手動拖縮，單一動畫平順還原至選取前視角；否則溫和拉回核心界內
      const back = preSelect.current;
      const restore = !!back && !userMoved.current;
      preSelect.current = null;
      setLinger(true);
      const targetZoom = restore ? back!.zoom : input.zoom;
      const targetCenter = restore
        ? back!.center
        : frameView(input.imageSize, input.size, input.center, input.inset, input.zoom, input.bounds).center;
      startTween(targetZoom, targetCenter, {
        reachOverride: reach,
        done: () => setLinger(false),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.ref]);

  // 面板或頂部保留區改變時（例如手機抽屜開合）：
  // 先在繪製前同步補償 center，維持地圖當下像素位置完全不跳動；接著才依安全區判斷是否需要溫和滑動補位
  const lastInsetRef = useRef<Inset>(frameInset);
  useLayoutEffect(() => {
    const oldInset = lastInsetRef.current;
    const same =
      Math.abs((oldInset.top ?? 0) - (frameInset.top ?? 0)) < 0.5 &&
      Math.abs(oldInset.right - frameInset.right) < 0.5 &&
      Math.abs(oldInset.bottom - frameInset.bottom) < 0.5;
    if (same) return;
    lastInsetRef.current = frameInset;

    const input = cameraInputs.current;
    const oldView = frameView(input.imageSize, input.size, input.center, oldInset, input.zoom, input.bounds, input.reach);
    const newTop = frameInset.top ?? 0;
    const newVisW = Math.max(1, (input.size[0] - frameInset.right) / oldView.scale);
    const newVisH = Math.max(1, (input.size[1] - frameInset.bottom - newTop) / oldView.scale);
    const rawComp: Size = [
      (oldView.x + newVisW / 2) / input.imageSize[0],
      (oldView.y + newVisH / 2 + newTop / oldView.scale) / input.imageSize[1],
    ];
    const compCenter = frameView(input.imageSize, input.size, rawComp, frameInset, input.zoom, input.bounds, input.reach).center;
    const nextInput: CameraInputs = { ...input, inset: frameInset, center: compCenter };
    cameraInputs.current = nextInput;
    setCenter(compCenter);

    if (selected) {
      const targetZoom = motion.current?.kind === 'tween' ? motion.current.targetZoom : nextInput.zoom;
      const goal = computeComfortTarget([selected.x, selected.y], nextInput, targetZoom);
      if (goal) {
        startTween(targetZoom, goal);
      } else if (motion.current?.kind === 'tween') {
        motion.current.startCenter = compCenter;
        motion.current.targetCenter = compCenter;
      }
    } else if (motion.current?.kind === 'tween' && !motion.current.pivot) {
      // 關閉詳情還原途中若 inset 同步歸零，從補償後的位置順接原目標，不產生 1 幀回彈
      const remaining = Math.max(140, motion.current.duration - (performance.now() - motion.current.startTime));
      startTween(motion.current.targetZoom, motion.current.targetCenter, {
        duration: remaining,
        done: motion.current.done,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameInset.bottom, frameInset.right, frameInset.top]);

  // 現場 QR 碼開啟：沒有選取時先把「你在這裡」捲到畫面中央
  const hereAnchor = hereRef ? illustration?.anchors.find(a => a.ref === hereRef) : undefined;
  useEffect(() => {
    if (hereAnchor && !selected) setCenter([hereAnchor.x, hereAnchor.y]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hereAnchor]);

  // 指標拖曳與兩指捏合
  const drag = useRef<{ id: number; x: number; y: number; center: Size; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, Size>());
  const pinch = useRef<{ distance: number; mid: Size; zoom: number; center: Size } | null>(null);
  const suppressClick = useRef(false);

  const pinchState = () => {
    const [a, b] = [...pointers.current.values()], rect = svgRef.current!.getBoundingClientRect();
    return { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2 - rect.left, (a[1] + b[1]) / 2 - rect.top] as Size };
  };
  const releasePointer = (id: number) => {
    pointers.current.delete(id);
    if (pointers.current.size < 2) pinch.current = null;
    if (!pointers.current.size) {
      drag.current = null;
      setMovingActive(false);
    }
  };

  const view = frameView(imageSize, viewportSize, center, frameInset, zoom, bounds, activeReach);
  const limits = zoomLimits(imageSize, viewportSize, bounds);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    stopMotion();
    pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    if (pointers.current.size === 2) {
      for (const id of pointers.current.keys()) if (!event.currentTarget.hasPointerCapture(id)) try { event.currentTarget.setPointerCapture(id); } catch { /* 指標已結束 */ }
      drag.current = null;
      suppressClick.current = true;
      pinch.current = { ...pinchState(), zoom, center: view.center };
      setMovingActive(true);
      onInteract();
      markUserMove();
      return;
    }
    if (!event.isPrimary) return;
    if (event.pointerType === 'mouse') event.preventDefault();
    suppressClick.current = false;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, center: view.center, moved: false };
    if (!(event.target as Element).closest('.illustration-anchor, .facility-icon, .illustration-landmark.is-interactive')) event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    const start = pinch.current;
    if (start && pointers.current.size === 2) {
      const now = pinchState();
      const scaled = zoomFrame(imageSize, viewportSize, start.center, frameInset, start.zoom, start.zoom * now.distance / start.distance, start.mid, bounds, activeReach);
      setZoom(scaled.zoom);
      setCenter(panFrame(imageSize, viewportSize, scaled.center, frameInset, [now.mid[0] - start.mid[0], now.mid[1] - start.mid[1]], scaled.zoom, bounds, activeReach));
      return;
    }
    const origin = drag.current;
    if (!origin || event.pointerId !== origin.id) return;
    const dx = event.clientX - origin.x, dy = event.clientY - origin.y;
    const dragThreshold = event.pointerType === 'touch' ? 10 : 4;
    if (!origin.moved && Math.hypot(dx, dy) < dragThreshold) return;
    if (!origin.moved) {
      setMovingActive(true);
      onInteract();
      markUserMove();
    }
    origin.moved = true;
    suppressClick.current = true;
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
    setCenter(panFrame(imageSize, viewportSize, origin.center, frameInset, [dx, dy], zoom, bounds, activeReach));
  };

  return {
    view, limits, center, zoom, settledZoom, isMoving, activeReach, selected, suppressClick,
    smoothZoom, smoothFrame, markUserMove, onPointerDown, onPointerMove, releasePointer,
  };
}
