// 搜尋輔助：輸入即建議、課表教室代碼、查無結果時的相近建議。純函式，供網站與測試共用。
import type { POI, SearchResult } from './types';
import { displayName, isAbbreviation, normalizeQuery } from './dataProvider';
import CLASSROOMS from '../../../data/classrooms.json';

type Provider = {
  pois: POI[];
  search: (query: string) => SearchResult[];
  getPOI: (ref: string) => POI | undefined;
  unitNamesEn?: Record<string, string>;
};

export type Suggestion = {
  ref: string; // 要選取的名錄 ref
  label: string; // 主要文字
  code?: string; // 建築或分區代碼
  detail: string; // 次要說明：命中的業務、樓層或所在建築
  note?: string; // 選取後顯示在詳情的提醒
  kind: 'classroom' | 'result';
};

// 課表教室代碼格式（2026-11-11 依課務組開課課程一覽表 PDF、普通教室借用頁、資訊處電腦教室頁核對）：
// 「館別（大寫字母＋1 位數字）-房號（3～4 位數，可帶小寫字母）」，例如 B4-402、A1-318e、B4-4011、G1-101。
// 課表不使用 A1a/A2b 分區碼；校區另欄標示，不在代碼裡。輸入時寬鬆接受小寫、空格、省略連字號與「八甲」前綴。
const CODE = /^(?:八甲)?\s*([A-Za-z]\d[A-Za-z]?)\s*[-_]?\s*(\d{3,4}[A-Za-z]?)$/;
// 二坪山校區的教室館別（同一來源）；二坪山尚未開放，只提示不帶位置。
export const ERPING_PREFIXES = ['C1', 'H1', 'F1', 'F2', 'F3', 'K2', 'K3'];
export function erpingCode(query: string): string | null {
  const m = query.normalize('NFKC').trim().match(CODE);
  return m && ERPING_PREFIXES.includes(m[1].toUpperCase()) ? m[1].toUpperCase() : null;
}

/** 課表教室代碼 → 名錄建築（分區碼也接受，會帶到分區）。只認名錄裡存在的代碼。 */
export function classroomCode(query: string, provider: Provider): { poi: POI; room: string } | null {
  const m = query.normalize('NFKC').trim().match(CODE);
  if (!m) return null;
  const code = m[1].toLowerCase();
  const poi =
    provider.pois.find(
      p => (p.kind === 'building' || p.kind === 'building_section') && p.code?.toLowerCase() === code,
    ) ?? provider.pois.find(p => p.kind === 'building' && p.code?.toLowerCase() === code.replace(/[a-z]$/, ''));
  return poi ? { poi, room: m[2] } : null;
}

/**
 * 教室代碼資訊（data/classrooms.json）：是否出現在開課表；樓層依課務組規則取房號第 1 位
 * （「館別2碼＋房號3碼」中的第 3 碼）。四位數房號或分區碼不推算樓層。
 */
export function roomInfo(building: string, room: string): { listed: boolean; floor: string | null } {
  const code = building.toUpperCase();
  const rooms = (CLASSROOMS.rooms as Record<string, string[]>)[code] ?? [];
  const listed = rooms.some(r => r.toLowerCase() === room.toLowerCase());
  const floor = /^[A-Z]\d$/.test(code) && /^[1-9]\d{2}[a-z]?$/i.test(room) ? `${room[0]}F` : null;
  return { listed, floor };
}

// 簡稱比對見 dataProvider 的 isAbbreviation；同一棟有多個符合時，系辦、所辦、院辦優先。
const OFFICE_UNIT = /（(系|所|院|學程)辦）/;
function abbrevFloor(poi: POI, text: string): { f: string; unit: string } | null {
  const q = normalizeQuery(text);
  const hits = poi.floors.flatMap(f => f.units.filter(u => isAbbreviation(q, u)).map(unit => ({ f: f.f, unit })));
  return hits.find(h => OFFICE_UNIT.test(h.unit)) ?? hits[0] ?? null;
}

const parentPOI = (poi: POI, provider: Provider) =>
  (poi.kind === 'building_section' && poi.buildingRef && provider.getPOI(poi.buildingRef)) || poi;
const parentName = (poi: POI, provider: Provider) => parentPOI(poi, provider).name;

/**
 * 輸入即建議。language 為 'en' 時，說明文字用英文；地點與單位名稱有校方英文名（nameEn、unitNamesEn）就用英文，
 * 沒有就保留中文（不自行翻譯名稱）。
 */
export function suggestions(query: string, provider: Provider, limit = 8, language = 'zh'): Suggestion[] {
  const text = query.trim();
  if (!text) return [];
  const en = language === 'en';
  const name = (poi: POI) => displayName(poi, language);
  const unit = (u: string) => (en ? (provider.unitNamesEn?.[u] ?? u) : u);
  const out: Suggestion[] = [];
  const room = classroomCode(text, provider);
  if (room) {
    // 英文學院名會自帶「(B1)」，不要再接一次代碼
    const building = name(parentPOI(room.poi, provider));
    const where = building.includes(`(${room.poi.code})`) ? building : `${building} ${room.poi.code}`;
    const info = roomInfo(room.poi.code ?? '', room.room);
    const label = `${room.poi.code}-${room.room}`;
    const semester = CLASSROOMS.courseList.semester;
    const unlisted = info.listed ? '' : en ? ' (not in the course list)' : '（開課表未見此教室）';
    out.push({
      kind: 'classroom',
      ref: room.poi.ref,
      label,
      code: room.poi.code,
      detail: info.floor
        ? `${where}${en ? ' · ' : '・'}${info.floor}${unlisted}`
        : `${en ? 'Goes to' : '帶到'} ${where}${unlisted}`,
      note: en
        ? `Room ${label}: ${info.floor ? `${info.floor} (by the Curriculum Division's room-code rule)` : 'the floor cannot be told from the code'}. ${info.listed ? `The ${semester} course list includes this room; ` : `The ${semester} course list does not have this code, please check your timetable; `}where the room is on the floor is not mapped yet.`
        : `教室 ${label}：${info.floor ? `${info.floor}（依課務組教室代碼規則）` : '樓層無法由代碼判斷'}。${info.listed ? `${semester} 開課表有此教室；` : `${semester} 開課表沒有這個代碼，請再核對課表；`}房間在樓層中的位置尚未建檔。`,
    });
  }
  for (const r of provider.search(text)) {
    if (out.length >= limit) break;
    if (out.some(s => s.ref === r.poi.ref)) continue;
    const poi = r.poi;
    const service = r.matchedServices[0],
      floor = r.matchedFloors[0];
    // 業務、樓層都沒直接命中時，看是不是系所簡稱，找出對應的單位與樓層
    const abbrev = !service && !floor ? abbrevFloor(poi, text) : null;
    const located =
      poi.kind === 'facility' && poi.location?.buildingRef ? provider.getPOI(poi.location.buildingRef) : null;
    const dot = en ? ' · ' : '・';
    const list = (units: string[]) => units.map(unit).join(en ? ', ' : '、');
    const hitUnit = floor?.units.find(u => normalizeQuery(u).includes(normalizeQuery(text)));
    const detail = service
      ? `${unit(service.unit)}${dot}${service.floor}`
      : floor
        ? `${floor.f}${dot}${hitUnit ? unit(hitUnit) : list(floor.units)}`
        : abbrev
          ? `${abbrev.f}${dot}${unit(abbrev.unit)}`
          : poi.kind === 'facility'
            ? located
              ? `${en ? 'In' : '位於'} ${name(located)}${poi.location?.floor ? dot + poi.location.floor : ''}`
              : en
                ? 'Location not yet verified'
                : '位置待核'
            : r.keywordMatch
              ? en
                ? 'Keyword match'
                : '關鍵字相符'
              : '';
    const note = service
      ? en
        ? `${unit(service.unit)} is on ${service.floor}.`
        : `${service.unit}在 ${service.floor}。`
      : floor
        ? `${floor.f}${en ? ': ' : '：'}${list(floor.units)}`
        : abbrev
          ? en
            ? `${unit(abbrev.unit)} is on ${abbrev.f}.`
            : `${abbrev.unit}在 ${abbrev.f}。`
          : undefined;
    out.push({
      kind: 'result',
      ref: poi.ref,
      label: poi.kind === 'building_section' ? parentName(poi, provider) : poi.name,
      code: poi.code,
      detail,
      note,
    });
  }
  return out;
}

// 查無結果：以兩字片段重疊找相近的地點（名稱、關鍵字、樓層單位），最多 3 筆。
const bigrams = (value: string) => {
  const s = normalizeQuery(value);
  const set = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  if (s.length === 1) set.add(s);
  return set;
};
export function similar(query: string, provider: Provider, limit = 3): POI[] {
  const q = bigrams(query);
  if (!q.size) return [];
  const scored = provider.pois
    .filter(p => p.kind !== 'building_section')
    .map(p => {
      const hay = bigrams([p.name, p.code ?? '', ...p.keywords, ...p.floors.flatMap(f => f.units)].join(' '));
      let hit = 0;
      for (const g of q) if (hay.has(g)) hit++;
      return { p, score: hit / q.size };
      // 至少三成的兩字片段重疊才算相近，避免英文只因一個片段（library／parking 的 ar）就被推薦
    })
    .filter(x => x.score >= 0.3)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(x => x.p);
}
