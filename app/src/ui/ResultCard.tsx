import { useLanguage } from './i18n';
import { CodeChip } from './CodeChip';
import { normalizeQuery } from '../data/dataProvider';
import { summaryOf } from '../data/listGroups';
import type { ListItem } from '../data/listGroups';
import type { AdminService, SearchResult } from '../data/types';

export const categoryNames: Record<string, string> = {
  teaching: '教學空間',
  admin: '行政單位',
  dining: '餐飲',
  dorm: '學生宿舍',
  service: '校園服務',
  research: '研究單位',
  culture: '文化空間',
};

export const categoryNamesEn: Record<string, string> = {
  teaching: 'Teaching',
  admin: 'Administration',
  dining: 'Food',
  dorm: 'Dormitory',
  service: 'Services',
  research: 'Research',
  culture: 'Culture',
};

// 精簡標籤：用於樓層使用屬性標記（空間有限）。
export const categoryShort: Record<string, string> = {
  teaching: '教學',
  admin: '行政',
  dining: '餐飲',
  dorm: '宿舍',
  service: '服務',
  research: '研究',
  culture: '文化',
};
export const categoryShortEn: Record<string, string> = {
  teaching: 'Teaching',
  admin: 'Admin',
  dining: 'Food',
  dorm: 'Dorm',
  service: 'Service',
  research: 'Research',
  culture: 'Culture',
};

const groupLabel = {
  admin: ['行政單位', 'Office'],
  teaching: ['系所・教室', 'Department'],
  dining: ['餐飲・設施', 'Facility'],
  other: ['其他', 'Other'],
} as const;

/**
 * 清單圖卡：類別＋棟別代碼／名稱／1–2 行摘要（不顯示箭頭，整張可點）。
 * 瀏覽時傳 item（listGroups 的分組卡片）；搜尋時傳 result，命中的單位與樓層取代摘要。
 */
export function ResultCard({
  result,
  item,
  query = '',
  services = [],
  selected,
  onSelect,
}: {
  result?: SearchResult;
  item?: ListItem;
  query?: string;
  services?: AdminService[];
  selected: boolean;
  onSelect: (ref: string) => void;
}) {
  const { t } = useLanguage();
  const p = result?.poi;
  const q = normalizeQuery(query);
  // 搜尋時只列實際命中的單位及樓層
  const matches = !result
    ? []
    : result.matchedServices.length
      ? result.matchedServices.map(s => ({ name: s.unit, location: s.floor }))
      : q
        ? result.matchedFloors.flatMap(f =>
            f.units.filter(u => normalizeQuery(u).includes(q)).map(u => ({ name: u, location: f.f })),
          )
        : [];
  const ref = item?.ref ?? p!.ref;
  const title = item?.title ?? p!.name;
  const code = item ? item.code : p!.code || (p!.type === 'aed' ? 'AED' : p!.type === 'atm' ? 'ATM' : '');
  const [zh, en] = item ? (item.label ?? groupLabel[item.group]) : [categoryNames[p!.cat], categoryNamesEn[p!.cat]];
  // 瀏覽清單已有分組標題：卡片只在有更細的類別（學系、教室、餐廳…）時才標，不重複組名
  const category = item && !item.label ? '' : t(zh, en);
  const summary = item?.summary ?? summaryOf(p!, services);
  return (
    <li>
      <button
        className={`result-card cat-${item ? item.group : p!.cat} ${selected ? 'selected' : ''}`}
        aria-pressed={selected}
        onClick={() => onSelect(ref)}
      >
        <span className="card-top">
          {category && <span className="card-category">{category}</span>}
          {code && <CodeChip code={code} className="code-tag" />}
        </span>
        <span className="card-name">{title}</span>
        {matches.length ? (
          <span className="card-matches">
            {matches.slice(0, 2).map((match, index) => (
              <span className="card-match" key={`${match.location}/${match.name}/${index}`}>
                <span>{match.name}</span>
                <small>{match.location}</small>
              </span>
            ))}
          </span>
        ) : (
          summary && <span className="card-summary">{summary}</span>
        )}
      </button>
    </li>
  );
}
