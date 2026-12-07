import { useState } from 'react';
import type { POI } from '../data/types';
import { displayName } from '../data/dataProvider';
import { useLanguage } from './i18n';

/**
 * 現場 QR 碼開啟時的「你在這裡」提示：告訴剛下車、不知道自己在哪的人目前位置與附近建築。
 * 位置只代表 QR 碼張貼的站牌或地點（插畫上的草稿點），不是 GPS 定位。
 * 手機預設收成一行，避免蓋住地圖上的「你在這裡」標記；點一下展開。
 */
export function ArrivalHint({
  here,
  nearby,
  nextText,
  onView,
  onSelect,
  onClose,
}: {
  here: POI;
  nearby: POI[];
  nextText: string | null;
  onView: () => void;
  onSelect: (ref: string) => void;
  onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 721px)').matches,
  );
  const name = displayName(here, language);
  return (
    <aside
      className={`arrival-hint${open ? '' : ' is-collapsed'}`}
      role="status"
      aria-label={t('目前位置', 'Your location')}
    >
      <div className="arrival-head">
        <span className="arrival-pin" aria-hidden="true" />
        {open ? (
          <div>
            <p className="arrival-eyebrow">{t('你在這裡・依現場 QR 碼', 'You are here · from the on-site QR code')}</p>
            <h2>{name}</h2>
          </div>
        ) : (
          <button type="button" className="arrival-toggle" aria-expanded={false} onClick={() => setOpen(true)}>
            {t(`你在：${name}`, `You are at ${name}`)}
            <span aria-hidden="true">▾</span>
          </button>
        )}
        <button type="button" className="arrival-close" aria-label={t('關閉位置提示', 'Dismiss')} onClick={onClose}>
          ×
        </button>
      </div>
      {open && (
        <>
          {nextText && <p className="arrival-next">{nextText}</p>}
          {!!nearby.length && (
            <div className="arrival-nearby">
              <span>{t('附近', 'Nearby')}</span>
              {nearby.map(p => (
                <button key={p.ref} type="button" onClick={() => onSelect(p.ref)}>
                  {displayName(p, language).split('／')[0]}
                  {p.code ? <small>{p.code}</small> : null}
                </button>
              ))}
            </div>
          )}
          <div className="arrival-foot">
            <button type="button" className="arrival-view" onClick={onView}>
              {t('查看這裡的資訊', 'See details here')} →
            </button>
            <button type="button" className="arrival-collapse" onClick={() => setOpen(false)}>
              {t('收合', 'Collapse')}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
