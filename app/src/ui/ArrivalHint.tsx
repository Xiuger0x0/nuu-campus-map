import { useState } from 'react';
import { Button, Card, CloseButton } from '@heroui/react';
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
      <Card className="arrival-card">
        <div className="arrival-head">
          <span className="arrival-pin" aria-hidden="true" />
          {open ? (
            <div>
              <p className="arrival-eyebrow">
                {t('你在這裡・依現場 QR 碼', 'You are here · from the on-site QR code')}
              </p>
              <h2>{name}</h2>
            </div>
          ) : (
            <Button variant="ghost" className="arrival-toggle" aria-expanded={false} onPress={() => setOpen(true)}>
              {t(`你在：${name}`, `You are at ${name}`)}
              <span aria-hidden="true">▾</span>
            </Button>
          )}
          <CloseButton className="arrival-close" aria-label={t('關閉位置提示', 'Dismiss')} onPress={onClose} />
        </div>
        {open && (
          <>
            {nextText && <p className="arrival-next">{nextText}</p>}
            {!!nearby.length && (
              <div className="arrival-nearby">
                <span>{t('附近', 'Nearby')}</span>
                {nearby.map(p => (
                  <Button key={p.ref} variant="outline" size="sm" onPress={() => onSelect(p.ref)}>
                    {displayName(p, language).split('／')[0]}
                    {p.code ? <small>{p.code}</small> : null}
                  </Button>
                ))}
              </div>
            )}
            <div className="arrival-foot">
              <Button variant="ghost" size="sm" className="arrival-view" onPress={onView}>
                {t('查看這裡的資訊', 'See details here')} →
              </Button>
              <Button variant="ghost" size="sm" className="arrival-collapse" onPress={() => setOpen(false)}>
                {t('收合', 'Collapse')}
              </Button>
            </div>
          </>
        )}
      </Card>
    </aside>
  );
}
