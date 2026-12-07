import { useRef } from 'react';
import type { RefObject } from 'react';
import { useLanguage } from './i18n';

export type SheetLevel = 0 | 1 | 2;

/**
 * 手機詳情抽屜的拉把（桌面以 CSS 隱藏）：三段高度——0 摘要、1 半屏（展開樓層）、2 全屏。
 * 拖曳時面板高度即時跟手，放開後依高度吸附到最近一段；摘要段再往下拉則關閉。點一下往上一段，全屏時點一下回到摘要。
 */
export function SheetHandle({
  panel,
  level,
  setLevel,
  onClose,
}: {
  panel: RefObject<HTMLElement | null>;
  level: SheetLevel;
  setLevel: (level: SheetLevel) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const drag = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const finish = (dy: number) => {
    const el = panel.current;
    const h = el?.offsetHeight ?? 0,
      vh = window.innerHeight;
    if (el) {
      el.style.height = '';
      el.style.maxHeight = '';
      el.style.transition = '';
    }
    if (Math.abs(dy) < 8) {
      setLevel(level === 2 ? 0 : ((level + 1) as SheetLevel));
      return;
    }
    if (dy > 0 && level === 0) {
      if (dy > 60) onClose();
      return;
    }
    setLevel(h > vh * 0.78 ? 2 : h > vh * 0.5 ? 1 : 0);
  };
  return (
    <div
      className="sheet-handle sheet__handle"
      role="button"
      tabIndex={0}
      aria-label={level === 2 ? t('收合地點詳情', 'Collapse details') : t('展開地點詳情', 'Expand details')}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setLevel(level === 2 ? 0 : ((level + 1) as SheetLevel));
        }
      }}
      onPointerDown={e => {
        const el = panel.current;
        if (!el) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, h: el.offsetHeight, moved: false };
        el.style.transition = 'none';
      }}
      onPointerMove={e => {
        const d = drag.current,
          el = panel.current;
        if (!d || !el) return;
        const dy = e.clientY - d.y;
        if (Math.abs(dy) > 4) d.moved = true;
        el.style.maxHeight = 'none';
        el.style.height = `${Math.min(Math.max(d.h - dy, 120), window.innerHeight - 64)}px`;
      }}
      onPointerUp={e => {
        const d = drag.current;
        drag.current = null;
        if (d) finish(e.clientY - d.y);
      }}
      onPointerCancel={() => {
        drag.current = null;
        const el = panel.current;
        if (el) {
          el.style.height = '';
          el.style.maxHeight = '';
          el.style.transition = '';
        }
      }}
    >
      <span className="sheet__handle-bar" aria-hidden="true" />
    </div>
  );
}
