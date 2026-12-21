import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';

export type AnchorBox = [number, number, number, number];
type CardSide = 'right' | 'left' | 'above' | 'below';

/**
 * 桌面（≥721px）地圖模式下的浮動詳情卡定位：
 * 依序嘗試右側、左側、上方、下方，取第一個放得下且不蓋住氣泡與右下縮放鈕的位置；
 * 同一筆選取會鎖定已選方位（具 28px 遲滯緩衝），避免鏡頭平移途中卡片突然左右翻邊跳動。
 */
export function useFloatingCard(panelRef: RefObject<HTMLElement | null>, enabled: boolean, hasSelection: boolean, anchorPos: AnchorBox | null, measureDeps: readonly unknown[]) {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 721px)').matches);
  const [panelSize, setPanelSize] = useState<[number, number]>([300, 0]);
  const lockedSide = useRef<{ key: unknown; side: CardSide } | null>(null);
  const selectionKey = measureDeps[0];

  if (!hasSelection || lockedSide.current?.key !== selectionKey) {
    lockedSide.current = null;
  }

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 721px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, measureDeps);

  const follow = wide && enabled;
  let floatStyle: CSSProperties | undefined;
  let floatSide = '';

  if (follow && hasSelection && anchorPos) {
    // CONTROLS：右下縮放按鈕所佔的寬度；FILTER_TOP：避開左上地圖快速篩選列
    const GAP = 22, M = 12, TOP = 76, FILTER_TOP = 124, FILTER_RIGHT = 520, CONTROLS = 70, HYST = 28;
    const [cw, chRaw] = panelSize;
    const vw = window.innerWidth, vh = window.innerHeight;
    const [bl, bt, br, bb] = anchorPos;
    const cx = (bl + br) / 2, cy = (bt + bb) / 2;
    const clampX = (x: number) => Math.min(Math.max(x, M), vw - CONTROLS - cw);
    const topForLeft = (left: number) => (left < FILTER_RIGHT ? FILTER_TOP : TOP);
    const sideMetrics = (left: number) => {
      const minTop = topForLeft(left);
      const ch = Math.min(chRaw, vh - minTop - M);
      const top = Math.min(Math.max(cy - 80, minTop), Math.max(minTop, vh - ch - M));
      return { ch, top };
    };

    const fitsRight = (tol = 0) => br + GAP + cw <= vw - CONTROLS + tol;
    const fitsLeft = (tol = 0) => bl - GAP - cw >= M - tol;
    const fitsAbove = (tol = 0) => bt - GAP - Math.min(chRaw, vh - TOP - M) >= TOP - tol;
    const fitsBelow = (tol = 0) => bb + GAP + Math.min(chRaw, vh - TOP - M) <= vh - M + tol;

    const prevSide = lockedSide.current?.side ?? null;
    let chosen: CardSide;
    if (
      (prevSide === 'right' && fitsRight(HYST)) ||
      (prevSide === 'left' && fitsLeft(HYST)) ||
      (prevSide === 'above' && fitsAbove(HYST)) ||
      (prevSide === 'below' && fitsBelow(HYST))
    ) {
      chosen = prevSide;
    } else if (fitsRight()) {
      chosen = 'right';
    } else if (fitsLeft()) {
      chosen = 'left';
    } else if (fitsAbove()) {
      chosen = 'above';
    } else if (fitsBelow()) {
      chosen = 'below';
    } else {
      chosen = vw - CONTROLS - br > bl ? 'right' : 'left';
    }
    lockedSide.current = { key: selectionKey, side: chosen };

    if (chosen === 'right' || chosen === 'left') {
      const left = chosen === 'right'
        ? Math.min(br + GAP, vw - CONTROLS - cw)
        : Math.max(M, bl - GAP - cw);
      const { ch, top } = sideMetrics(left);
      floatSide = `is-${chosen}`;
      floatStyle = {
        left,
        top,
        maxHeight: vh - top - M,
        ['--caret-y' as string]: `${Math.min(Math.max(cy - top, 20), Math.max(20, ch - 20))}px`,
      };
    } else {
      const left = clampX(cx - cw / 2);
      const minTop = topForLeft(left);
      const ch = Math.min(chRaw, vh - minTop - M);
      const top = chosen === 'above' ? Math.max(minTop, bt - GAP - ch) : Math.max(minTop, bb + GAP);
      floatSide = `is-${chosen}`;
      floatStyle = {
        left,
        top,
        maxHeight: chosen === 'above' ? ch : vh - top - M,
        ['--caret-x' as string]: `${Math.min(Math.max(cx - left, 20), cw - 20)}px`,
      };
    }
  }

  return { wide, follow, floatStyle, floatSide };
}
