import type { Bundle, Entry } from './model';
import { isFacility } from './model';

export type Gap = 'map' | 'en' | 'photo' | 'source';
export const gapNames: Record<Gap, { short: string; long: string }> = {
  map: { short: '未上圖', long: '未放上插畫' },
  en: { short: '缺英', long: '缺英文名稱' },
  photo: { short: '缺照', long: '缺實景照片' },
  source: { short: '缺來源', long: '設施缺資料來源' },
};

/**
 * 每筆記錄缺什麼（只算前台實際會用到的）：
 * - 未上圖：建築沒有插畫定位點；設施自己沒有、所屬建築也沒有（前台會貼在所屬建築旁，所以有建築點就算有）
 * - 缺英：建築、設施沒有英文名稱（分區沿用整棟，不算）
 * - 缺照：八甲建築沒有實景照片（前台以插畫裁切示意）
 * - 缺來源：設施沒有資料來源網址
 */
export function gapsOf(entry: Entry, draft: Bundle): Gap[] {
  const gaps: Gap[] = [];
  const art = entry.campus === 'erping' ? draft.illustrationErping : draft.illustration;
  const placed = (ref?: string) => !!ref && !!art?.anchors.some(a => a.ref === ref);
  const isSection = !isFacility(entry) && entry.kind === 'building_section';
  if (art && !isSection && !placed(entry.ref) && !(isFacility(entry) && placed(entry.location.buildingRef)))
    gaps.push('map');
  if (draft.namesEn && !isSection && !draft.namesEn.names.some(n => n.ref === entry.ref)) gaps.push('en');
  if (
    draft.photos &&
    !isFacility(entry) &&
    !isSection &&
    entry.campus === 'bajia' &&
    !draft.photos.photos.some(p => p.ref === entry.ref)
  )
    gaps.push('photo');
  if (isFacility(entry) && !entry.source) gaps.push('source');
  return gaps;
}

/** 名稱是「某某學院」的建築，在名單上加列該棟的代表學系（名錄中第一個「（系辦）」單位），同名的幾棟才分得出來 */
export function deptLabel(entry: Entry, draft: Bundle): string {
  if (isFacility(entry) || entry.kind !== 'building' || !/學院$/.test(entry.name)) return '';
  const floors = [
    ...entry.floors,
    ...draft.directory.sections.filter(s => s.buildingRef === entry.ref).flatMap(s => s.floors),
  ];
  const unit =
    floors.flatMap(f => f.units).find(u => /（系辦）$/.test(u)) ??
    floors.flatMap(f => f.units).find(u => /（所辦）$/.test(u));
  return unit ? unit.replace(/（[系所]辦）$/, '') : '';
}

const daysSince = (date: string) => Math.floor((Date.now() - new Date(date).getTime()) / 86400000);

/** 側欄頂部的資料健康度：各類缺漏筆數（點一下只看該類）與班車時刻上次核對日 */
export function HealthSummary({
  draft,
  campus,
  rows,
  filter,
  setFilter,
}: {
  draft: Bundle;
  campus: string;
  rows: Entry[];
  filter: Gap | '';
  setFilter: (gap: Gap | '') => void;
}) {
  const counts = (Object.keys(gapNames) as Gap[])
    .map(gap => [gap, rows.filter(row => gapsOf(row, draft).includes(gap)).length] as const)
    .filter(([, n]) => n > 0);
  const table = campus === 'erping' ? draft.timetableErping : draft.timetable;
  const age = table?.transcribed ? daysSince(table.transcribed) : null;
  return (
    <div className="health" aria-label="資料健康度">
      <h2>資料健康度</h2>
      {!counts.length ? (
        <p className="muted">這個校區沒有缺漏。</p>
      ) : (
        <div className="health-chips">
          {counts.map(([gap, n]) => (
            <button
              key={gap}
              aria-pressed={filter === gap}
              className={filter === gap ? 'on' : ''}
              onClick={() => setFilter(filter === gap ? '' : gap)}
            >
              {gapNames[gap].long}
              <strong>{n}</strong>
            </button>
          ))}
        </div>
      )}
      {filter && (
        <p className="muted">
          只顯示「{gapNames[filter].long}」的記錄。
          <button className="link" onClick={() => setFilter('')}>
            顯示全部
          </button>
        </p>
      )}
      {table && (
        <p className={`muted${age !== null && age > 120 ? ' stale' : ''}`}>
          班車時刻上次核對：{table.transcribed}
          {age !== null && `（${age} 天前）`}
          {age !== null && age > 120 && '，可能已換學期'}
        </p>
      )}
    </div>
  );
}
