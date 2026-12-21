import { useEffect } from 'react';
import type { RefObject } from 'react';

/**
 * 讓隱藏捲軸的橫向捲動列同時支援：
 * 1. 觸控裝置原生滑動慣性（不攔截 touch 事件）；
 * 2. 滑鼠按住拖曳橫移（拖曳超過 5px 自動抑止誤觸按鈕點擊）；
 * 3. 滑鼠滾輪垂直捲動自動轉成水平移動。
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>, deps: readonly unknown[] = []) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startScroll = 0;
    let suppressNextClick = false;

    const onPointerDown = (e: PointerEvent) => {
      // 觸控交給瀏覽器原生慣性捲動；滑鼠左鍵才接管拖曳
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (el.scrollWidth <= el.clientWidth + 1) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startScroll = el.scrollLeft;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 5) return;
      if (!moved) {
        moved = true;
        el.classList.add('is-dragging');
      }
      e.preventDefault();
      el.scrollLeft = startScroll - dx;
    };

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      if (moved) {
        suppressNextClick = true;
        window.setTimeout(() => { suppressNextClick = false; }, 0);
      }
      moved = false;
    };

    const onClickCapture = (e: MouseEvent) => {
      if (!suppressNextClick) return;
      suppressNextClick = false;
      e.preventDefault();
      e.stopPropagation();
    };

    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const before = el.scrollLeft;
      el.scrollLeft += e.deltaY;
      if (el.scrollLeft !== before) e.preventDefault();
    };

    const syncFade = () => {
      const overflow = el.scrollWidth - el.clientWidth;
      if (overflow <= 2) {
        el.dataset.fade = 'none';
        return;
      }
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft < overflow - 4;
      el.dataset.fade = left && right ? 'both' : left ? 'left' : right ? 'right' : 'none';
    };
    syncFade();
    const ro = new ResizeObserver(syncFade);
    ro.observe(el);

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('click', onClickCapture, true);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', syncFade, { passive: true });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    return () => {
      ro.disconnect();
      el.classList.remove('is-dragging');
      delete el.dataset.fade;
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('click', onClickCapture, true);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', syncFade);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, ...deps]);
}
