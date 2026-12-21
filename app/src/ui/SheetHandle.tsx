import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { useLanguage } from './i18n';

export type SheetLevel = 0 | 1 | 2;

type DragState = {
  id: number;
  y: number;
  h: number;
  t: number;
  moved: boolean;
  fromHandle: boolean;
  downOnly: boolean;
  fromHero: boolean;
};

type TouchGuard = {
  y: number;
  mode: 'always' | 'down-only' | 'none';
};

/**
 * 手機詳情抽屜的拉把、標題區、頂圖與內文頂部下拉拖曳（桌面以 CSS 隱藏）：
 * 三段高度——0 初始（54%）、1 半屏（74%）、2 全屏（~92%）。
 * 支援從頂部拉把、標題區（.place-head）、頂圖（.place-hero）或在內文捲動到頂時直接往下拉，
 * 同時以非 passive touchmove 攔截避免拖曳時拉動整個頁面或觸發瀏覽器下拉重整。
 */
export function SheetHandle({ panel, level, setLevel, onClose }: {
  panel: RefObject<HTMLElement | null>; level: SheetLevel; setLevel: (level: SheetLevel) => void; onClose: () => void;
}) {
  const { t } = useLanguage();
  const drag = useRef<DragState | null>(null);
  const touchGuard = useRef<TouchGuard | null>(null);
  const suppressClick = useRef(false);
  const latest = useRef({ level, setLevel, onClose });
  latest.current = { level, setLevel, onClose };

  const resetStyle = () => {
    const el = panel.current;
    if (el) {
      el.classList.remove('is-dragging');
      el.style.height = '';
      el.style.maxHeight = '';
      el.style.transition = '';
      el.style.removeProperty('--hero-h');
    }
  };

  const applyDragHeight = (el: HTMLElement, nextH: number) => {
    const vh = window.innerHeight;
    const clamped = Math.min(Math.max(nextH, 120), vh - 64);
    el.style.maxHeight = 'none';
    el.style.height = `${clamped}px`;
    const isBus = !!el.querySelector('.bus-times');
    const minHero = isBus ? 72 : 108;
    const maxHero = isBus ? 160 : Math.min(vh * 0.34, 240);
    const p = Math.min(1, Math.max(0, (clamped / vh - 0.54) / 0.36));
    el.style.setProperty('--hero-h', `${Math.round(minHero + p * (maxHero - minHero))}px`);
  };

  const finish = (d: DragState, endY: number) => {
    const { level: curLevel, setLevel: applyLevel, onClose: dismiss } = latest.current;
    const el = panel.current;
    const h = el?.offsetHeight ?? 0;
    const vh = window.innerHeight;
    const dy = endY - d.y;
    const dt = Math.max(16, performance.now() - d.t);
    const vy = dy / dt; // px/ms，向下為正、向上為負
    resetStyle();

    // 輕點拉把（非拖曳）：依序往上切換，全屏時回到初始段
    if (Math.abs(dy) < 8) {
      if (d.fromHandle) applyLevel(curLevel === 2 ? 0 : (curLevel + 1) as SheetLevel);
      return;
    }

    // 快速往下甩：直接降一段，已在初始段則關閉
    if (vy > 0.45 && dy > 28) {
      if (curLevel === 0) dismiss();
      else applyLevel((curLevel - 1) as SheetLevel);
      return;
    }

    // 快速往上甩：直接升一段
    if (vy < -0.45 && dy < -28) {
      applyLevel(curLevel === 2 ? 2 : (curLevel + 1) as SheetLevel);
      return;
    }

    // 慢速拖曳放開：在初始段往下拖超過門檻或拉到低於 36% 畫面高度則關閉
    if ((curLevel === 0 && dy > 72) || h < vh * 0.36) {
      dismiss();
      return;
    }

    // 對齊三段高度（54% / 74% / 92%）的中點門檻：64% 與 83%
    applyLevel(h > vh * 0.83 ? 2 : h > vh * 0.64 ? 1 : 0);
  };

  // 讓手機使用者從標題列（.place-head）、頂圖（.place-hero）或內文頂部下拉皆直接拖曳抽屜，
  // 並透過非 passive touchmove 阻止瀏覽器整頁下拉／重新整理
  useEffect(() => {
    const root = panel.current;
    if (!root) return;
    const isMobile = () => window.matchMedia('(max-width: 720px)').matches;
    const getBody = () => root.querySelector<HTMLElement>('.place-body');

    const classifyTarget = (target: Element | null) => {
      if (!target) return null;
      if (target.closest('.sheet-handle')) return { zone: 'handle' as const };
      if (target.closest('input, textarea, select')) return null;
      if (target.closest('.place-head')) {
        if (target.closest('button, a, summary')) return null;
        return { zone: 'head' as const };
      }
      if (target.closest('.place-hero')) {
        return { zone: 'hero' as const };
      }
      if (target.closest('.place-body')) {
        return { zone: 'body' as const };
      }
      return null;
    };

    const onDown = (e: PointerEvent) => {
      if (!isMobile() || !e.isPrimary) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const hit = classifyTarget(e.target as Element | null);
      if (!hit || hit.zone === 'handle') return;
      const body = getBody();
      if (hit.zone === 'body' && (body?.scrollTop ?? 0) > 2) return;
      const downOnly = hit.zone === 'body' || (hit.zone === 'hero' && latest.current.level === 2);
      suppressClick.current = false;
      drag.current = {
        id: e.pointerId,
        y: e.clientY,
        h: root.offsetHeight,
        t: performance.now(),
        moved: false,
        fromHandle: false,
        downOnly,
        fromHero: hit.zone === 'hero',
      };
    };

    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.fromHandle || e.pointerId !== d.id) return;
      const dy = e.clientY - d.y;
      if (!d.moved) {
        if (d.downOnly) {
          const body = getBody();
          if (dy < -6 || (body?.scrollTop ?? 0) > 2) {
            drag.current = null;
            return;
          }
          if (dy < 8) return;
        } else if (Math.abs(dy) < 8) {
          return;
        }
        d.moved = true;
        // 以實際開始拖曳當下的座標為基準，避免跨過門檻時抽屜瞬間跳動 8px
        d.y = e.clientY;
        d.h = root.offsetHeight;
        d.t = performance.now();
        if (d.fromHero) suppressClick.current = true;
        root.classList.add('is-dragging');
        root.style.transition = 'none';
        try { root.setPointerCapture(e.pointerId); } catch { /* 指標已結束 */ }
      }
      applyDragHeight(root, d.h - (e.clientY - d.y));
    };

    const onUp = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.fromHandle || e.pointerId !== d.id) return;
      drag.current = null;
      if (root.hasPointerCapture?.(e.pointerId)) {
        try { root.releasePointerCapture(e.pointerId); } catch { /* 略過 */ }
      }
      if (d.moved) finish(d, e.clientY);
    };

    const onCancel = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.fromHandle || e.pointerId !== d.id) return;
      drag.current = null;
      resetStyle();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (!isMobile() || e.touches.length !== 1) {
        touchGuard.current = null;
        return;
      }
      const hit = classifyTarget(e.target as Element | null);
      if (!hit) {
        touchGuard.current = null;
        return;
      }
      const y = e.touches[0].clientY;
      if (hit.zone === 'handle' || hit.zone === 'head' || (hit.zone === 'hero' && latest.current.level < 2)) {
        touchGuard.current = { y, mode: 'always' };
      } else {
        const body = getBody();
        touchGuard.current = { y, mode: (body?.scrollTop ?? 0) <= 2 ? 'down-only' : 'none' };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!isMobile() || e.touches.length !== 1) return;
      if (drag.current?.moved || drag.current?.fromHandle) {
        if (e.cancelable) e.preventDefault();
        return;
      }
      const guard = touchGuard.current;
      if (!guard || guard.mode === 'none') return;
      const dy = e.touches[0].clientY - guard.y;
      if (guard.mode === 'always') {
        if (Math.abs(dy) >= 2 && e.cancelable) e.preventDefault();
        return;
      }
      // down-only（內文捲動在最頂端時）：往下拉立即阻止整頁下拉，往上滑則放行讓內文正常捲動
      const body = getBody();
      if (dy > 0 && (body?.scrollTop ?? 0) <= 2) {
        if (e.cancelable) e.preventDefault();
      } else if (dy < -2) {
        guard.mode = 'none';
      }
    };

    const clearTouchGuard = () => { touchGuard.current = null; };

    const onClickCapture = (e: MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    };

    root.addEventListener('pointerdown', onDown);
    root.addEventListener('touchstart', onTouchStart, { passive: true });
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('touchend', clearTouchGuard, { passive: true });
    root.addEventListener('touchcancel', clearTouchGuard, { passive: true });
    root.addEventListener('click', onClickCapture, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('touchstart', onTouchStart);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('touchend', clearTouchGuard);
      root.removeEventListener('touchcancel', clearTouchGuard);
      root.removeEventListener('click', onClickCapture, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel]);

  return (
    <div
      className="sheet-handle"
      role="button"
      tabIndex={0}
      aria-label={level === 2 ? t('收合地點詳情', 'Collapse details') : t('展開地點詳情', 'Expand details')}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setLevel(level === 2 ? 0 : (level + 1) as SheetLevel); } }}
      onPointerDown={e => {
        const el = panel.current;
        if (!el) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          id: e.pointerId,
          y: e.clientY,
          h: el.offsetHeight,
          t: performance.now(),
          moved: false,
          fromHandle: true,
          downOnly: false,
          fromHero: false,
        };
        el.classList.add('is-dragging');
        el.style.transition = 'none';
      }}
      onPointerMove={e => {
        const d = drag.current, el = panel.current;
        if (!d || !d.fromHandle || !el || e.pointerId !== d.id) return;
        const dy = e.clientY - d.y;
        if (Math.abs(dy) > 4) d.moved = true;
        applyDragHeight(el, d.h - dy);
      }}
      onPointerUp={e => {
        const d = drag.current;
        if (!d || !d.fromHandle || e.pointerId !== d.id) return;
        drag.current = null;
        finish(d, e.clientY);
      }}
      onPointerCancel={() => { drag.current = null; resetStyle(); }}
    >
      <span aria-hidden="true" />
    </div>
  );
}
