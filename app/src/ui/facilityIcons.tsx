import type { ReactNode } from 'react';
import type { CampusIllustration, FacilityType, POI } from '../data/types';

// 次要資訊（設施）預設只顯示小圖示：同一棟同一類合併成一個圖示並標數量；被選取時才展開成完整氣泡。
// 位置只確認到「哪一棟」，所以圖示貼在該棟的氣泡旁，不標比查證更精確的位置；
// 若在工作台把設施本身放上插畫（anchors 有該設施 ref），就用那個點。
export type IconKind =
  'store' | 'dining' | 'cafe' | 'atm' | 'aed' | 'health' | 'nursing' | 'bookstore' | 'bus' | 'parking';
const KIND: Partial<Record<FacilityType, IconKind>> = {
  store: 'store',
  dining: 'dining',
  cafe: 'cafe',
  atm: 'atm',
  aed: 'aed',
  health: 'health',
  nursing: 'nursing',
  bookstore: 'bookstore',
  bus: 'bus',
  parking: 'parking',
};
// 圖示排列順序：急救優先，其次日常
const ORDER: IconKind[] = ['aed', 'health', 'bus', 'parking', 'dining', 'cafe', 'store', 'atm', 'bookstore', 'nursing'];

export type IconGroup = {
  key: string;
  kind: IconKind;
  anchorRef: string;
  x: number;
  y: number;
  ownAnchor: boolean;
  pois: POI[];
};

export function facilityGroups(illustration: CampusIllustration, facilities: POI[]): IconGroup[] {
  const groups = new Map<string, IconGroup>();
  for (const poi of facilities) {
    const kind = poi.type ? KIND[poi.type] : undefined;
    if (!kind) continue;
    const own = illustration.anchors.find(a => a.ref === poi.ref);
    // 公車站牌沒有可掛的建築，只有在工作台手動放上插畫的才顯示
    if ((kind === 'bus' || kind === 'parking') && !own) continue;
    const host = own ?? illustration.anchors.find(a => a.ref === poi.location?.buildingRef);
    if (!host) continue; // 位置未知：不放
    const key = own ? `own:${poi.ref}` : `${host.ref}:${kind}`;
    const group = groups.get(key) ?? {
      key,
      kind,
      anchorRef: host.ref,
      x: host.x,
      y: host.y,
      ownAnchor: !!own,
      pois: [],
    };
    group.pois.push(poi);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};
/** 24×24 圖示，置中於 (0,0)。 */
export function IconGlyph({ kind }: { kind: IconKind }) {
  const g = (children: ReactNode) => <g transform="translate(-12 -12)">{children}</g>;
  switch (kind) {
    case 'store':
      return g(
        <>
          <path {...stroke} d="M3 5h2.5l2 9.5h9.5l2-7H7" />
          <circle cx="9" cy="19" r="1.4" fill="currentColor" />
          <circle cx="16.5" cy="19" r="1.4" fill="currentColor" />
        </>,
      );
    // 餐廳：刀叉；咖啡廳：咖啡杯（學生多找餐廳、訪客多找咖啡，分開呈現）
    case 'dining':
      return g(<path {...stroke} d="M7 4v6a2 2 0 0 0 4 0V4M9 4v16M16.5 20V4c-2 1.2-3 3.5-3 6.5V13h3" />);
    case 'cafe':
      return g(
        <>
          <path {...stroke} d="M5 9h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" />
          <path {...stroke} d="M16 10.5h1.5a2 2 0 0 1 0 4H16M8.5 4.5v2M12 4.5v2" />
        </>,
      );
    case 'atm':
      return g(
        <text x="12" y="17" textAnchor="middle" fontSize="15" fontWeight="800" fill="currentColor">
          $
        </text>,
      );
    case 'aed':
      return g(
        <>
          <path
            fill="currentColor"
            d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20z"
          />
          <path
            fill="none"
            stroke="#fff"
            strokeWidth="1.6"
            strokeLinejoin="round"
            d="M12.8 9.2l-2.2 3.6h2.4l-1.8 3.4"
          />
        </>,
      );
    case 'health':
      return g(<path fill="currentColor" d="M9.5 4.5h5v5h5v5h-5v5h-5v-5h-5v-5h5z" />);
    case 'nursing':
      return g(<path {...stroke} d="M9.5 4h5M10.5 4v2.5L8.5 9.5V20h7V9.5l-2-3V4M8.5 13h7" />);
    case 'bus':
      return g(
        <>
          <rect {...stroke} x="5.5" y="4" width="13" height="13" rx="2.5" />
          <path {...stroke} d="M5.5 11h13M8.5 20v-3M15.5 20v-3" />
          <circle cx="9" cy="14" r="1" fill="currentColor" />
          <circle cx="15" cy="14" r="1" fill="currentColor" />
        </>,
      );
    // 停車場：圓框 P（公車站牌是方框圖形，用圓框區分，遠看不雷同）
    case 'parking':
      return g(
        <>
          <circle {...stroke} cx="12" cy="12" r="9" />
          <text x="12" y="16.6" textAnchor="middle" fontSize="13" fontWeight="900" fill="currentColor">
            P
          </text>
        </>,
      );
    case 'bookstore':
      return g(<path {...stroke} d="M4 6.5c2.5-1 5-1 8 1 3-2 5.5-2 8-1V19c-2.5-1-5-1-8 1-3-2-5.5-2-8-1zM12 7.5V20" />);
  }
}

export const iconLabel: Record<IconKind, [string, string]> = {
  store: ['便利商店', 'Convenience store'],
  dining: ['餐廳', 'Restaurant'],
  cafe: ['咖啡廳', 'Café'],
  atm: ['提款機', 'ATM'],
  aed: ['AED', 'AED'],
  health: ['健康中心', 'Health center'],
  nursing: ['哺乳室', 'Nursing room'],
  bookstore: ['書局', 'Bookstore'],
  bus: ['公車站牌', 'Bus stop'],
  parking: ['停車場', 'Parking'],
};

/** 設施顯示名。站牌已改用官方班車站名（八甲圓環站等），不必再附位置說明；保留此函式作為設施名稱的單一出口。 */
export function facilityName(_poi: { name: string; near?: string; type?: FacilityType }, base: string) {
  return base;
}
