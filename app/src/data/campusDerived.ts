// 框架中立的衍生資料計算：樓層分組、只能下車站改搭建議、現場 QR「你在這裡」周邊計算、地圖聚焦 ref 解析。
import type { CampusIllustration, Floor, POI } from './types';
import type { Timetable } from './timetable';
import { departuresAt, upcomingDepartures } from './timetable';
import { displayName } from './dataProvider';
import { localizeBusText } from './bilingual';
import type { AppLanguage } from './bilingual';

export type FloorGroup = { f: string; entries: Floor[]; missing?: boolean };
export type BoardTarget = { ref: string; name: string };
export type HereInfo = { nearby: POI[]; nextText: string | null };

function parseFloorKey(f: string): { kind: 'single'; n: number } | { kind: 'range'; from: number; to: number } | { kind: 'basement'; n: number } | { kind: 'other' } {
  const single = /^(\d+)F$/i.exec(f.trim());
  if (single) return { kind: 'single', n: Number(single[1]) };
  const range = /^(\d+)\s*[-–~]\s*(\d+)F$/i.exec(f.trim());
  if (range) return { kind: 'range', from: Number(range[1]), to: Number(range[2]) };
  const basement = /^B(\d+)F?$/i.exec(f.trim());
  if (basement) return { kind: 'basement', n: Number(basement[1]) };
  return { kind: 'other' };
}

function floorSortOrder(f: string): number {
  const parsed = parseFloorKey(f);
  if (parsed.kind === 'single') return parsed.n * 10;
  if (parsed.kind === 'range') return parsed.to * 10 + 1;
  if (parsed.kind === 'basement') return -parsed.n * 10;
  return -10000;
}

/** 判斷樓層群組標題（單層如 2F 或範圍如 1-3F）是否涵蓋目標樓層（如 2F）。 */
export function floorGroupMatchesFloor(groupF: string, targetFloor: string | null | undefined): boolean {
  if (!targetFloor) return false;
  if (groupF.trim().toUpperCase() === targetFloor.trim().toUpperCase()) return true;
  const group = parseFloorKey(groupF);
  const target = parseFloorKey(targetFloor);
  if (group.kind === 'range' && target.kind === 'single') {
    return target.n >= group.from && target.n <= group.to;
  }
  return false;
}

/** 同一樓層的不同分區合併在同一個樓層標題下，高樓層在上，並補齊 1F 至最高層之間的缺漏樓層佔位。 */
export function groupFloors(floors: Floor[], extraFloor?: string | null): FloorGroup[] {
  const map = new Map<string, Floor[]>();
  const covered = new Set<number>();
  let maxAbove = 0;
  let maxBasement = 0;

  for (const floor of floors) {
    if (!map.has(floor.f)) map.set(floor.f, []);
    map.get(floor.f)!.push(floor);
    const parsed = parseFloorKey(floor.f);
    if (parsed.kind === 'single') {
      covered.add(parsed.n);
      if (parsed.n > maxAbove) maxAbove = parsed.n;
    } else if (parsed.kind === 'range') {
      for (let n = parsed.from; n <= parsed.to; n++) covered.add(n);
      if (parsed.to > maxAbove) maxAbove = parsed.to;
    } else if (parsed.kind === 'basement') {
      if (parsed.n > maxBasement) maxBasement = parsed.n;
    }
  }

  // 查詢命中某棟未登錄該樓層的教室代碼時（例如 A2-527 的 5F、B1-205 的 2F），僅於該次命中動態補出該樓層列
  if (extraFloor) {
    const parsed = parseFloorKey(extraFloor);
    if (parsed.kind === 'single' && !covered.has(parsed.n)) {
      if (parsed.n > maxAbove) maxAbove = parsed.n;
    } else if (parsed.kind === 'basement' && parsed.n > maxBasement) {
      maxBasement = parsed.n;
    }
  }

  const groups: FloorGroup[] = [...map.entries()].map(([f, entries]) => ({
    f,
    entries,
    missing: !entries.some(e => e.units.length > 0),
  }));

  for (let n = 1; n <= maxAbove; n++) {
    if (!covered.has(n)) groups.push({ f: `${n}F`, entries: [], missing: true });
  }
  for (let b = 1; b <= maxBasement; b++) {
    const label = `B${b}`;
    if (!map.has(label) && !map.has(`${label}F`)) groups.push({ f: label, entries: [], missing: true });
  }

  return groups.sort((a, b) => floorSortOrder(b.f) - floorSortOrder(a.f));
}

/** 決定選取地點在地圖上要聚焦的熱區 ref（室內設施沒有獨立點時回到所屬建築）。 */
export function resolveFocusRef(selected: POI | null | undefined, illustration: CampusIllustration | null | undefined): string | null {
  if (!selected) return null;
  if (illustration?.anchors.some(a => a.ref === selected.ref)) return selected.ref;
  if (selected.kind === 'building') return selected.ref;
  return selected.buildingRef ?? selected.location?.buildingRef ?? selected.ref;
}

/** 只能下車的站牌：依插畫座標找出最近的可上車站，提示改到那裡搭乘。 */
export function computeBoardAt(
  illustration: CampusIllustration | null | undefined,
  timetable: Timetable | null | undefined,
  boardingRefs: ReadonlySet<string>,
  getPOI: (ref: string) => POI | undefined,
  language: AppLanguage = 'zh-Hant',
): Record<string, BoardTarget> {
  const alight = timetable?.alightOnly;
  if (!illustration || !alight) return {};
  const pos = (ref: string) => {
    const a = illustration.anchors.find(x => x.ref === ref);
    return a ? [a.x * illustration.width, a.y * illustration.height] : null;
  };
  return Object.fromEntries(Object.keys(alight).flatMap(ref => {
    const from = pos(ref);
    const best = [...boardingRefs]
      .map(r => ({ r, p: pos(r) }))
      .filter(x => from && x.p)
      .sort((a, b) => Math.hypot(a.p![0] - from![0], a.p![1] - from![1]) - Math.hypot(b.p![0] - from![0], b.p![1] - from![1]))[0];
    const target = best?.r ?? timetable.baseStop;
    const poi = getPOI(target);
    return poi ? [[ref, { ref: target, name: displayName(poi, language) }]] : [];
  }));
}

/** 現場 QR 碼的「你在這裡」：最近 3 棟建築、站牌的下一班或改搭提示。 */
export function computeHereInfo(
  herePoi: POI | null | undefined,
  illustration: CampusIllustration | null | undefined,
  timetable: Timetable | null | undefined,
  boardAt: Record<string, BoardTarget>,
  getPOI: (ref: string) => POI | undefined,
  t: (zh: string, en: string) => string,
  now: Date = new Date(),
  language: AppLanguage = 'zh-Hant',
): HereInfo | null {
  if (!herePoi || !illustration) return null;
  const at = illustration.anchors.find(a => a.ref === herePoi.ref);
  const nearby = at
    ? illustration.anchors
      .map(a => ({ a, p: getPOI(a.ref) }))
      .filter((x): x is { a: typeof x.a; p: POI } => x.p?.kind === 'building')
      .sort((m, n) =>
        Math.hypot((m.a.x - at.x) * illustration.width, (m.a.y - at.y) * illustration.height) -
        Math.hypot((n.a.x - at.x) * illustration.width, (n.a.y - at.y) * illustration.height))
      .slice(0, 3)
      .map(x => x.p)
    : [];
  let nextText: string | null = null;
  const alight = timetable?.alightOnly?.[herePoi.ref];
  if (alight) {
    nextText = t(
      `${alight}，請至鄰近的${boardAt[herePoi.ref]?.name ?? '八甲圓環站'}搭乘。`,
      `Drop-off only; board at ${boardAt[herePoi.ref]?.name ?? 'the roundabout stop'}.`,
    );
  } else if (timetable && departuresAt(timetable, herePoi.ref).length) {
    const d = upcomingDepartures(timetable, herePoi.ref, now, 1)[0];
    const kind = d ? timetable.kinds[d.kind] : null;
    const dest = d ? localizeBusText(d.to, language) : '';
    nextText = d && kind
      ? t(`下一班 ${d.time}　${kind.name}・往 ${d.to}（表定）`, `Next ${d.time} ${kind.nameEn} to ${dest} (scheduled)`)
      : t('今日表定班次已結束。', 'No more scheduled departures today.');
  }
  return { nearby, nextText };
}
