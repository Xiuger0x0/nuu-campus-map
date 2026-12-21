// 搜尋輔助：輸入即建議、課表教室代碼（含前綴／模糊／精確與關聯代碼）、查無結果時的相近建議。純函式，供網站與測試共用。
import type { AdminService, MatchedClassroom, POI, SearchResult } from './types';
import { displayName, isAbbreviation, normalizeQuery } from './dataProvider';
import { cleanNearText, FACILITY_LABEL } from './listGroups';
import {
  enFacilityLocation,
  facilityKeywordsEn,
  formatUnitLabel,
  serviceKeywordsEn,
} from './bilingual';
import type { AppLanguage } from './bilingual';
import {
  BAJIA_PREFIXES,
  CLASSROOM_SEMESTER,
  ERPING_PREFIXES,
  indexedRoomsOfBuilding,
  matchBuildingRooms,
  matchClassroomOnPois,
  parseBuildingRoomQuery,
  parseClassroomQuery,
  roomInfo,
} from './classrooms';

export { BAJIA_PREFIXES, ERPING_PREFIXES, roomInfo };

type Provider = {
  pois: POI[];
  search: (query: string) => SearchResult[];
  getPOI: (ref: string) => POI | undefined;
  services?: AdminService[];
  unitNamesEn?: Record<string, string>;
};

export type Suggestion = {
  ref: string;          // 要選取的名錄 ref
  label: string;        // 主要文字
  code?: string;        // 建築或分區代碼
  detail: string;       // 次要說明：命中的業務、樓層或所在建築
  matchReason?: string; // 命中此筆結果的具體業務或關鍵詞（避免跨業務關聯造成疑惑）
  note?: string;        // 選取後顯示在詳情的提醒
  classroom?: MatchedClassroom; // 查詢命中教室代碼時附帶，僅於命中狀態顯示在詳情
  matchQuality?: 'exact' | 'prefix' | 'fuzzy';
  kind: 'classroom' | 'result';
};

export type RelatedRoomChip = {
  kind: 'classroom' | 'named' | 'prefix';
  code: string;
  sub?: string;
  suggestion?: Suggestion;
  fillQuery?: string;
};

export type RelatedRoomsGroup = {
  buildingRef: string;
  buildingCode: string;
  buildingName: string;
  totalCount: number;
  rangeHint?: string;
  chips: RelatedRoomChip[];
  isPrefixHelper: boolean;
};

export function erpingCode(query: string): string | null {
  const parsed = parseClassroomQuery(query);
  return parsed && ERPING_PREFIXES.includes(parsed.buildingCode) ? parsed.buildingCode : null;
}

export function bajiaCode(query: string): string | null {
  const parsed = parseClassroomQuery(query);
  return parsed && BAJIA_PREFIXES.includes(parsed.buildingCode) ? parsed.buildingCode : null;
}

/** 偵測查詢是否為「另一校區」的教室代碼（含輸入中的前綴，如 K3 2、B4-4），回傳目標校區與館別代碼。 */
export function crossCampusCode(query: string, currentCampus: 'bajia' | 'erping'): { campus: 'bajia' | 'erping'; code: string } | null {
  const targetPrefixes = currentCampus === 'bajia' ? ERPING_PREFIXES : BAJIA_PREFIXES;
  const targetCampus: 'bajia' | 'erping' = currentCampus === 'bajia' ? 'erping' : 'bajia';
  const exact = parseClassroomQuery(query);
  if (exact && targetPrefixes.includes(exact.buildingCode)) {
    return { campus: targetCampus, code: exact.buildingCode };
  }
  const partial = parseBuildingRoomQuery(query);
  if (partial && (partial.roomPrefix || partial.hasSeparator) && targetPrefixes.includes(partial.buildingCode)) {
    return { campus: targetCampus, code: partial.buildingCode };
  }
  return null;
}

/** 課表教室代碼 → 名錄建築（排除宿舍，分區碼自動帶回整棟）。只認名錄裡存在的完整非宿舍教室代碼。 */
export function classroomCode(query: string, provider: Provider): { poi: POI; room: string } | null {
  const hit = matchClassroomOnPois(query, provider.pois);
  return hit ? { poi: hit.poi, room: hit.classroom.room } : null;
}

// 簡稱比對見 dataProvider 的 isAbbreviation；同一棟有多個符合時，系辦、所辦、院辦優先。
const OFFICE_UNIT = /（(系|所|院|學程)辦）/;
const BUILDING_CAT_FALLBACK: Record<string, [string, string]> = {
  teaching: ['教學空間', 'Teaching'],
  admin: ['行政單位', 'Administration'],
  dining: ['餐飲空間', 'Food & dining'],
  dorm: ['學生宿舍', 'Student dormitory'],
  service: ['校園服務', 'Campus service'],
  research: ['研究單位', 'Research'],
  culture: ['文化空間', 'Culture'],
};

function abbrevFloor(poi: POI, text: string): { f: string; unit: string } | null {
  const q = normalizeQuery(text);
  const hits = poi.floors.flatMap(f => f.units.filter(u => isAbbreviation(q, u)).map(unit => ({ f: f.f, unit })));
  return hits.find(h => OFFICE_UNIT.test(h.unit)) ?? hits[0] ?? null;
}

/** 由建築樓層摘出辨識度最高的代表單位（系／所／院辦優先，其次一般單位），讓同名多棟如 B1–B4 一目了然。 */
function buildingFallbackDetail(poi: POI, unitNamesEn: Record<string, string>, language: AppLanguage): string {
  const seen = new Set<string>();
  const all = poi.floors.flatMap(f => f.units.map(unit => ({ f: f.f, unit }))).filter(item => !seen.has(item.unit) && seen.add(item.unit));
  const offices = all.filter(item => OFFICE_UNIT.test(item.unit));
  const picks = (offices.length ? offices : all).slice(0, 2);
  if (picks.length) {
    return picks.map(p => `${p.f}・${formatUnitLabel(p.unit, unitNamesEn, language)}`).join(' ｜ ');
  }
  if (poi.cat === 'dorm' && /教職員/.test(poi.name)) {
    return language === 'en' ? 'Faculty & staff housing' : '教職員宿舍';
  }
  const cat = BUILDING_CAT_FALLBACK[poi.cat];
  return cat ? (language === 'en' ? cat[1] : cat[0]) : '';
}

const parentName = (poi: POI, provider: Provider, language: AppLanguage = 'zh-Hant') => {
  const target = poi.kind === 'building_section' && poi.buildingRef ? provider.getPOI(poi.buildingRef) ?? poi : poi;
  return displayName(target, language);
};

function buildClassroomSuggestion(
  roomPoi: POI,
  classroom: MatchedClassroom,
  provider: Provider,
  language: AppLanguage,
  matchQuality: 'exact' | 'prefix' | 'fuzzy' = 'exact',
): Suggestion {
  const isEn = language === 'en';
  const pName = parentName(roomPoi, provider, language);
  const where = roomPoi.code && !(isEn && pName.endsWith(`(${roomPoi.code})`)) ? `${pName} ${roomPoi.code}` : pName;
  const label = classroom.code;
  const matchReason = matchQuality === 'fuzzy' ? (isEn ? 'Similar code' : '相近代碼') : undefined;
  if (isEn) {
    const floorText = classroom.floor ? `${classroom.floor} (per room code rule)` : 'Floor cannot be inferred from code';
    const courseDetail = classroom.hasIndex ? (classroom.listed ? '' : ' (not in course list)') : '';
    const courseNote = !classroom.hasIndex
      ? 'Erping room directory is not indexed yet; check your syllabus.'
      : classroom.listed
        ? `Listed in ${CLASSROOM_SEMESTER} course schedule.`
        : `Not listed in ${CLASSROOM_SEMESTER} course schedule; double-check your syllabus.`;
    return {
      kind: 'classroom',
      ref: roomPoi.ref,
      label,
      code: roomPoi.code,
      classroom,
      matchQuality,
      matchReason,
      detail: classroom.floor ? `${where}・${classroom.floor}${courseDetail}` : `Go to ${where}${courseDetail}`,
      note: `Room ${label}: ${floorText}. ${courseNote}`,
    };
  }
  const floorText = classroom.floor ? `${classroom.floor}（依課務組教室代碼規則）` : '樓層無法由代碼判斷';
  const courseDetail = classroom.hasIndex ? (classroom.listed ? '' : '（開課表未見此教室）') : '';
  const courseNote = !classroom.hasIndex
    ? '二坪山開課教室清單尚未建檔，請對照課表確認房號；'
    : classroom.listed
      ? `${CLASSROOM_SEMESTER} 開課表有此教室；`
      : `${CLASSROOM_SEMESTER} 開課表沒有這個代碼，請再核對課表；`;
  return {
    kind: 'classroom',
    ref: roomPoi.ref,
    label,
    code: roomPoi.code,
    classroom,
    matchQuality,
    matchReason,
    detail: classroom.floor ? `${where}・${classroom.floor}${courseDetail}` : `帶到 ${where}${courseDetail}`,
    note: `教室 ${label}：${floorText}。${courseNote}房間在樓層中的位置尚未建檔。`,
  };
}

function pickBestKeyword(hits: readonly string[], q: string): string {
  const specificPrefix = hits
    .filter(k => {
      const nk = normalizeQuery(k);
      return nk.startsWith(q) && nk.length > q.length;
    })
    .sort((a, b) => a.length - b.length)[0];
  if (q.length <= 3 && specificPrefix) return specificPrefix;
  const exact = hits.find(k => normalizeQuery(k) === q);
  if (exact) return exact;
  return [...hits].sort((a, b) => a.length - b.length)[0];
}

/** 找出服務命中查詢詞的具體業務關鍵字，讓介面明確呈現「為何關聯出此單位」（單位名已含查詢詞時略過避免重複）。 */
export function matchServiceReason(
  service: Pick<AdminService, 'unit' | 'keywords'>,
  query: string,
  language: AppLanguage = 'zh-Hant',
  unitNamesEn: Record<string, string> = {},
): string | null {
  const q = normalizeQuery(query);
  if (!q) return null;
  const isAscii = /^[a-z0-9]+$/.test(q);
  const enUnit = formatUnitLabel(service.unit, unitNamesEn, 'en');
  if (language === 'en' && normalizeQuery(enUnit).includes(q)) return null;
  if (language !== 'en' && normalizeQuery(service.unit).includes(q)) return null;

  const enKeywords = serviceKeywordsEn(service.unit);
  const enHits = enKeywords.filter(k => {
    const nk = normalizeQuery(k);
    return q.length <= 2 ? nk === q : nk.includes(q);
  });
  const zhHits = service.keywords.filter(k => normalizeQuery(k).includes(q));

  if (language === 'en' || isAscii) {
    if (enHits.length) return pickBestKeyword(enHits, q);
    if (language === 'en') {
      if (zhHits.length && enKeywords.length) return enKeywords[0];
      return null;
    }
  }
  if (zhHits.length) return pickBestKeyword(zhHits, q);
  if (enHits.length) return pickBestKeyword(enHits, q);
  return null;
}

/** 找出地點（設施或建築）命中查詢詞的別名或關鍵字（名稱、代碼或樓層單位已含查詢詞時略過）。 */
export function matchPoiReason(
  poi: Pick<POI, 'ref' | 'kind' | 'type' | 'cat' | 'name' | 'nameEn' | 'code' | 'keywords' | 'floors'>,
  query: string,
  language: AppLanguage = 'zh-Hant',
  unitNamesEn: Record<string, string> = {},
): string | null {
  const q = normalizeQuery(query);
  if (!q) return null;
  const isAscii = /^[a-z0-9]+$/.test(q);
  if (normalizeQuery(poi.name).includes(q)) return null;
  if (poi.nameEn && normalizeQuery(poi.nameEn).includes(q)) return null;
  if (poi.code && normalizeQuery(poi.code) === q) return null;
  if (poi.floors.some(f => f.units.some(u => normalizeQuery(u).includes(q) || normalizeQuery(formatUnitLabel(u, unitNamesEn, 'en')).includes(q)))) return null;

  const enHits = facilityKeywordsEn(poi).filter(k => {
    const nk = normalizeQuery(k);
    return q.length <= 2 ? nk === q : nk.includes(q);
  });
  const zhHits = poi.keywords.filter(k => normalizeQuery(k).includes(q));

  if (language === 'en' || isAscii) {
    if (enHits.length) return pickBestKeyword(enHits, q);
    if (language === 'en') return null;
  }
  if (zhHits.length) return pickBestKeyword(zhHits, q);
  if (enHits.length) return pickBestKeyword(enHits, q);
  return null;
}

/**
 * 查詢建築代碼（如 K2、K3、B4、G3、L1）時，整理該棟已查證的關聯教室／房號，
 * 僅在搜尋框輸入該建築代碼時顯示，避免平時畫面出現大量代碼，且絕不虛構未查證房號。
 */
export function relatedRoomsForQuery(
  query: string,
  provider: Provider | null | undefined,
  language: AppLanguage = 'zh-Hant',
): RelatedRoomsGroup | null {
  if (!provider) return null;
  const text = query.trim();
  if (!text) return null;
  const matched = matchBuildingRooms(text, provider.pois, provider.services ?? []);
  // 只在查詢「純建築代碼」（如 K2、K3、B4）或「建築代碼＋分隔符」（如 K2-、B4-）時附帶關聯教室列；
  // 一旦使用者開始輸入房號數字，建議清單本身就會直接呈現前綴／模糊／精確匹配結果。
  if (!matched || matched.parsed.roomPrefix) return null;

  const { poi, indexedRooms, namedRooms, declaredRanges } = matched;
  const code = poi.code ?? matched.parsed.buildingCode;
  const isEn = language === 'en';
  const unitNamesEn = provider.unitNamesEn ?? {};
  const buildingName = displayName(poi, language);
  const chips: RelatedRoomChip[] = [];
  const seenCodes = new Set<string>();

  // 1. 先列館內明載房號的辦公與設施（如 L1-701 校長室、G2-204 鴻林書局、H1-309 國際及兩岸事務組）
  for (const entry of namedRooms) {
    const key = entry.code.toLowerCase();
    if (seenCodes.has(key)) continue;
    seenCodes.add(key);
    const targetPoi = provider.getPOI(entry.ref) ?? poi;
    const unitText = targetPoi.kind === 'facility'
      ? displayName(targetPoi, language)
      : formatUnitLabel(entry.label, unitNamesEn, language);
    chips.push({
      kind: 'named',
      code: entry.code,
      sub: unitText,
      suggestion: {
        kind: 'result',
        ref: targetPoi.ref,
        label: displayName(targetPoi, language),
        code: targetPoi.code ?? code,
        matchReason: entry.code,
        detail: entry.floor ? `${entry.floor}・${unitText}` : unitText,
        note: isEn
          ? `${unitText} (${entry.code})${entry.floor ? ` on ${entry.floor}` : ''}.`
          : `${unitText}（${entry.code}）${entry.floor ? `在 ${entry.floor}` : ''}。`,
      },
    });
  }

  // 2. 再列已查證的開課教室清單（八甲 15 棟、153 間）
  for (const room of indexedRooms) {
    const fullCode = `${code}-${room}`;
    if (seenCodes.has(fullCode.toLowerCase())) continue;
    seenCodes.add(fullCode.toLowerCase());
    const info = roomInfo(code, room);
    const classroom: MatchedClassroom = {
      code: fullCode,
      building: code,
      room,
      floor: info.floor,
      listed: true,
      hasIndex: poi.campus === 'bajia',
    };
    chips.push({
      kind: 'classroom',
      code: fullCode,
      sub: info.floor ?? undefined,
      suggestion: buildClassroomSuggestion(poi, classroom, provider, language, 'exact'),
    });
  }

  // 3. 若為尚未逐間建檔但有明確教室區間的教學棟（如二坪 K2 101–309、K3 201–405），提供樓層前綴快選（點擊續輸房號，不虛構門牌）
  const isPrefixHelper = chips.length === 0 && declaredRanges.length > 0;
  if (isPrefixHelper) {
    const floorSet = new Set<string>();
    for (const r of declaredRanges) {
      for (const f of r.floors) {
        if (floorSet.has(f)) continue;
        floorSet.add(f);
        const digit = f[0];
        chips.push({
          kind: 'prefix',
          code: `${code}-${digit}xx`,
          sub: f,
          fillQuery: `${code}-${digit}`,
        });
      }
    }
  }

  if (!chips.length) return null;

  const rangeHint = declaredRanges.length
    ? declaredRanges
      .map(r => (isEn ? `Rooms ${r.min}–${r.max} (${r.floor})` : `${r.min}–${r.max} 教室（${r.floor}）`))
      .join(' · ')
    : undefined;

  return {
    buildingRef: poi.ref,
    buildingCode: code,
    buildingName,
    totalCount: chips.length,
    rangeHint,
    chips,
    isPrefixHelper,
  };
}

export function suggestions(query: string, provider: Provider, limit = 8, language: AppLanguage = 'zh-Hant'): Suggestion[] {
  const text = query.trim();
  if (!text) return [];
  const q = normalizeQuery(text);
  const unitNamesEn = provider.unitNamesEn ?? {};
  const isEn = language === 'en';
  const out: Suggestion[] = [];
  const searchResults = provider.search(text);
  const buildingRoom = matchBuildingRooms(text, provider.pois, provider.services ?? []);

  // 若查詢詞已明確命中名錄內的辦公室／設施房號（如 L1-701 校長室、G2-204 鴻林書局、I1-103 資產經營管理組），直接呈現該單位而不以未見教室蓋掉
  const hasExplicitNamedHit = searchResults.some(r => !r.matchedClassroom && r.score >= 60);
  const roomHit = matchClassroomOnPois(text, provider.pois);
  let handledBuildingRoom = false;

  if (roomHit && (!hasExplicitNamedHit || roomHit.classroom.listed)) {
    const exactListed = roomHit.classroom.listed;
    const prefixMatches = buildingRoom?.matchedClassrooms.filter(c => c.matchType === 'exact' || c.matchType === 'prefix') ?? [];
    if (!exactListed && prefixMatches.length > 0) {
      // 例：查 A1-318 → 直接帶出 A1-318e；查 B4-401 → 帶出 B4-401-1、B4-401-2、B4-4011、B4-4012
      for (const candidate of prefixMatches.slice(0, Math.min(limit, 6))) {
        out.push(buildClassroomSuggestion(roomHit.poi, candidate.classroom, provider, language, candidate.matchType));
      }
      handledBuildingRoom = true;
    } else {
      out.push(buildClassroomSuggestion(roomHit.poi, roomHit.classroom, provider, language, 'exact'));
      // 若有額外前綴延伸（保留精確結果排第 1）
      for (const candidate of prefixMatches) {
        if (out.length >= limit) break;
        if (candidate.classroom.code.toLowerCase() === roomHit.classroom.code.toLowerCase()) continue;
        out.push(buildClassroomSuggestion(roomHit.poi, candidate.classroom, provider, language, candidate.matchType));
      }
    }
  } else if (!roomHit && buildingRoom && (buildingRoom.parsed.roomPrefix || buildingRoom.parsed.hasSeparator)) {
    // 建築＋部分／模糊房號（如 K3 2、K3-20、B4 4、B4-40、B4 05、L1 7）：即時聯想不閃「找不到」
    handledBuildingRoom = true;
    const { poi: bPoi, parsed, matchedClassrooms, matchedNamedRooms, declaredRanges, partialFloor } = buildingRoom;
    const bCode = bPoi.code ?? parsed.buildingCode;

    // 1. 命中的明載房號單位／設施優先（例如 L1 7 → L1-701 校長室；G2 2 → G2-204 鴻林書局）
    for (const { entry, matchType } of matchedNamedRooms) {
      if (out.length >= limit) break;
      const targetPoi = provider.getPOI(entry.ref) ?? bPoi;
      const unitText = targetPoi.kind === 'facility'
        ? displayName(targetPoi, language)
        : formatUnitLabel(entry.label, unitNamesEn, language);
      const alreadySame = out.some(s => s.kind === 'result' && s.ref === targetPoi.ref && s.matchReason === entry.code);
      if (alreadySame) continue;
      out.push({
        kind: 'result',
        ref: targetPoi.ref,
        label: displayName(targetPoi, language),
        code: targetPoi.code ?? bCode,
        matchQuality: matchType,
        matchReason: entry.code,
        detail: entry.floor ? `${entry.floor}・${unitText}` : unitText,
        note: isEn
          ? `${unitText} (${entry.code})${entry.floor ? ` on ${entry.floor}` : ''}.`
          : `${unitText}（${entry.code}）${entry.floor ? `在 ${entry.floor}` : ''}。`,
      });
    }

    // 2. 命中的已查證教室（精確 → 前綴 → 模糊）
    const roomSlots = Math.max(1, Math.min(limit - out.length - 1, 6));
    for (const candidate of matchedClassrooms.slice(0, roomSlots)) {
      if (out.length >= limit) break;
      out.push(buildClassroomSuggestion(bPoi, candidate.classroom, provider, language, candidate.matchType));
    }

    // 3. 補上該棟建築本體（特別對尚未逐間建檔的二坪 K2/K3/C1/H1，即時提示對應樓層與續輸格式）
    const buildingAlreadyInOut = out.some(s => s.kind === 'result' && s.ref === bPoi.ref);
    if (!buildingAlreadyInOut && out.length < limit) {
      const range = declaredRanges[0];
      const floorInRange = partialFloor && range ? range.floors.includes(partialFloor) : true;
      const exampleRoom = partialFloor
        ? `${bCode}-${partialFloor[0]}01`
        : range
          ? `${bCode}-${range.min}`
          : `${bCode}-101`;
      let detail = '';
      if (partialFloor) {
        if (range && !floorInRange) {
          detail = isEn
            ? `Listed classrooms: ${range.min}–${range.max} (${range.floor})`
            : `${range.floor}・${range.label} ｜ 本棟教室名錄自 ${range.floors[0]} 起`;
        } else if (range) {
          detail = isEn
            ? `${partialFloor} area (${range.min}–${range.max}) · Type full room e.g. ${exampleRoom}`
            : `${partialFloor} 區域（${range.label}）｜ 續輸完整房號如 ${exampleRoom}`;
        } else if (matchedClassrooms.length === 0) {
          detail = isEn
            ? `${partialFloor} area · Type full room e.g. ${exampleRoom}`
            : `${partialFloor} 區域 ｜ 續輸完整房號如 ${exampleRoom}`;
        } else {
          detail = buildingFallbackDetail(bPoi, unitNamesEn, language);
        }
      } else if (range) {
        detail = isEn
          ? `${range.floor} · Rooms ${range.min}–${range.max} · Type room e.g. ${exampleRoom}`
          : `${range.floor}・${range.label} ｜ 續輸房號如 ${exampleRoom}`;
      } else {
        detail = buildingFallbackDetail(bPoi, unitNamesEn, language);
      }
      out.push({
        kind: 'result',
        ref: bPoi.ref,
        label: displayName(bPoi, language),
        code: bPoi.code,
        matchQuality: 'prefix',
        detail,
      });
    }
  } else if (!roomHit && !searchResults.length && /^\d{3,4}(?:-\d+)?[a-z]?$/i.test(text) && provider.pois[0]?.campus === 'bajia') {
    // 僅輸入 3～4 碼純房號（如 318e、401-1、205）：在八甲已查證教室中反查對應棟別
    const bareHits: { poi: POI; classroom: MatchedClassroom; exact: boolean }[] = [];
    for (const poi of provider.pois) {
      if (poi.kind !== 'building' || poi.cat === 'dorm' || !poi.code) continue;
      const rooms = indexedRoomsOfBuilding(poi.code);
      for (const room of rooms) {
        const lowerRoom = room.toLowerCase();
        const lowerText = text.toLowerCase();
        if (lowerRoom === lowerText || lowerRoom.startsWith(lowerText)) {
          const info = roomInfo(poi.code, room);
          bareHits.push({
            poi,
            exact: lowerRoom === lowerText,
            classroom: {
              code: `${poi.code}-${room}`,
              building: poi.code,
              room,
              floor: info.floor,
              listed: true,
              hasIndex: true,
            },
          });
        }
      }
    }
    bareHits
      .sort((a, b) => Number(b.exact) - Number(a.exact) || a.classroom.code.localeCompare(b.classroom.code, 'en', { numeric: true }))
      .slice(0, Math.min(limit, 6))
      .forEach(h => out.push(buildClassroomSuggestion(h.poi, h.classroom, provider, language, h.exact ? 'exact' : 'prefix')));
  }

  const hasDirectHit = (searchResults[0]?.score ?? 0) >= 80;
  for (const r of searchResults) {
    if (out.length >= limit) break;
    if (hasDirectHit && r.score < 55) continue;
    if (handledBuildingRoom
      ? out.some(s => s.kind === 'result' && s.ref === r.poi.ref)
      : out.some(s => s.ref === r.poi.ref)) continue;
    const poi = r.poi;
    const service = r.matchedServices[0], floor = r.matchedFloors[0];
    // 業務、樓層都沒直接命中時，看是不是系所簡稱，找出對應的單位與樓層
    const abbrev = !service && !floor ? abbrevFloor(poi, text) : null;
    const located = poi.kind === 'facility' && poi.location?.buildingRef ? provider.getPOI(poi.location.buildingRef) : null;

    // 整理所有直接命中的樓層單位（開頭吻合查詢詞者排前面，例如搜「資訊」時 B4 先列「資訊工程學系」再列「電機資訊學院（院辦）」）
    const matchedFloorUnits = r.matchedFloors
      .flatMap(f => f.units
        .filter(u => normalizeQuery(u).includes(q) || normalizeQuery(formatUnitLabel(u, unitNamesEn, 'en')).includes(q))
        .map(unit => ({ f: f.f, unit, display: formatUnitLabel(unit, unitNamesEn, language) })))
      .sort((a, b) => Number(normalizeQuery(b.display).startsWith(q)) - Number(normalizeQuery(a.display).startsWith(q)));

    let detail = '';
    let matchReason: string | undefined;
    if (r.matchedServices.length) {
      const parts: string[] = [];
      const seenUnits = new Set<string>();
      for (const svc of r.matchedServices) {
        if (seenUnits.has(svc.unit)) continue;
        seenUnits.add(svc.unit);
        parts.push(`${formatUnitLabel(svc.unit, unitNamesEn, language)}・${svc.floor}`);
        if (parts.length >= 2) break;
      }
      if (parts.length < 2) {
        for (const item of matchedFloorUnits) {
          if (seenUnits.has(item.unit)) continue;
          seenUnits.add(item.unit);
          parts.push(`${item.display}・${item.f}`);
          if (parts.length >= 2) break;
        }
      }
      detail = parts.join(' ｜ ');
      matchReason = matchServiceReason(r.matchedServices[0], text, language, unitNamesEn) ?? undefined;
    } else if (matchedFloorUnits.length) {
      detail = matchedFloorUnits.slice(0, 2).map(m => `${m.f}・${m.display}`).join(' ｜ ');
    } else if (floor) {
      const labels = floor.units.slice(0, 2).map(u => formatUnitLabel(u, unitNamesEn, language));
      detail = `${floor.f}・${labels.join(isEn ? ', ' : '、')}`;
    } else if (abbrev) {
      detail = `${abbrev.f}・${formatUnitLabel(abbrev.unit, unitNamesEn, language)}`;
    } else if (poi.kind === 'facility') {
      if (isEn) {
        const locatedEn = located ? displayName(located, 'en') : undefined;
        detail = enFacilityLocation(poi, locatedEn) || (poi.type ? FACILITY_LABEL[poi.type]?.[1] : '') || 'Campus facility';
      } else {
        const cleanNear = cleanNearText(poi.near);
        detail = located
          ? `位於 ${located.name}${poi.location?.floor ? '・' + poi.location.floor : ''}`
          : cleanNear || (poi.type ? FACILITY_LABEL[poi.type]?.[0] : '') || '校園設施';
      }
      matchReason = matchPoiReason(poi, text, language, unitNamesEn) ?? undefined;
    } else {
      detail = buildingFallbackDetail(poi, unitNamesEn, language);
      matchReason = matchPoiReason(poi, text, language, unitNamesEn) ?? undefined;
    }

    const serviceNoteReason = service ? matchServiceReason(service, text, language, unitNamesEn) : null;
    const note = isEn
      ? (service
        ? (serviceNoteReason
          ? `${formatUnitLabel(service.unit, unitNamesEn, 'en')} is on ${service.floor} (${serviceNoteReason}).`
          : `${formatUnitLabel(service.unit, unitNamesEn, 'en')} is on ${service.floor}.`)
        : floor ? `${floor.f}: ${floor.units.map(u => formatUnitLabel(u, unitNamesEn, 'en')).join(', ')}`
        : abbrev ? `${formatUnitLabel(abbrev.unit, unitNamesEn, 'en')} is on ${abbrev.f}.`
        : undefined)
      : (service
        ? (serviceNoteReason ? `${service.unit}在 ${service.floor}（相關業務：${serviceNoteReason}）。` : `${service.unit}在 ${service.floor}。`)
        : floor ? `${floor.f}：${floor.units.join('、')}`
        : abbrev ? `${abbrev.unit}在 ${abbrev.f}。`
        : undefined);
    const label = poi.kind === 'building_section' ? parentName(poi, provider, language) : displayName(poi, language);
    out.push({ kind: 'result', ref: poi.ref, label, code: poi.code, detail, matchReason, note });
  }
  return out;
}

// 查無結果：以兩字片段重疊找相近的地點（名稱、關鍵字、樓層單位），最多 3 筆。
const bigrams = (value: string) => { const s = normalizeQuery(value); const set = new Set<string>(); for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2)); if (s.length === 1) set.add(s); return set; };
export function similar(query: string, provider: Provider, limit = 3): POI[] {
  const q = bigrams(query);
  if (!q.size) return [];
  const unitNamesEn = provider.unitNamesEn ?? {};
  const scored = provider.pois.filter(p => p.kind !== 'building_section').map(p => {
    const hay = bigrams([
      p.name,
      p.nameEn ?? '',
      p.code ?? '',
      ...p.keywords,
      ...facilityKeywordsEn(p),
      ...p.floors.flatMap(f => f.units.flatMap(u => [u, unitNamesEn[u] ?? ''])),
    ].join(' '));
    let hit = 0; for (const g of q) if (hay.has(g)) hit++;
    return { p, score: hit / q.size };
  // 至少三成的兩字片段重疊才算相近，避免英文只因一個片段（library／parking 的 ar）就被推薦
  }).filter(x => x.score >= 0.3).sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(x => x.p);
}

export type CrossCampusStatus = 'none' | 'current_only' | 'other_only' | 'both';

export type CrossCampusLookup = {
  status: CrossCampusStatus;
  otherCampus: 'bajia' | 'erping';
  codeHint: { campus: 'bajia' | 'erping'; code: string } | null;
  otherSuggestions: Suggestion[];
  otherTotal: number;
};

/**
 * 跨校區與雙校區服務偵測：
 * - `other_only`：目前校區查無結果，但另一校區有明確命中（score >= 55 或教室代碼），提示使用者該服務位於另一校區並支援一鍵切換。
 * - `both`：兩校區皆有明確命中（score >= 55），提醒使用者兩校區皆有相關據點，並列出另一校區對應據點供核對。
 * 排除 score = 40 的 `near` 附帶提及（例如站牌說明提到「往八甲」），避免誤判跨校區命中。
 */
export function crossCampusLookup(
  query: string,
  currentCampus: 'bajia' | 'erping',
  currentProvider: Provider | null | undefined,
  otherProvider: Provider | null | undefined,
  limit = 3,
  language: AppLanguage = 'zh-Hant',
): CrossCampusLookup {
  const otherCampus: 'bajia' | 'erping' = currentCampus === 'bajia' ? 'erping' : 'bajia';
  const text = query.trim();
  if (!text || !currentProvider) {
    return { status: 'none', otherCampus, codeHint: null, otherSuggestions: [], otherTotal: 0 };
  }
  const norm = normalizeQuery(text);
  const codeHint = crossCampusCode(text, currentCampus);
  const currentHasStrongHits = !!classroomCode(text, currentProvider)
    || currentProvider.search(text).some(r => r.score >= 55);
  // 單字元前綴（無教室代碼）不觸發跨校區提示，避免剛打一字時干擾
  if (norm.length < 2 && !codeHint) {
    return {
      status: currentHasStrongHits ? 'current_only' : 'none',
      otherCampus,
      codeHint: null,
      otherSuggestions: [],
      otherTotal: 0,
    };
  }
  let otherSuggestions: Suggestion[] = [];
  let otherTotal = 0;
  if (otherProvider) {
    const strongResults = otherProvider.search(text).filter(r => r.score >= 55);
    const strongRefs = new Set(strongResults.map(r => r.poi.ref));
    const otherRoom = classroomCode(text, otherProvider);
    if (otherRoom) strongRefs.add(otherRoom.poi.ref);
    if (strongRefs.size > 0) {
      const candidateSuggestions = suggestions(text, otherProvider, Math.max(limit, 8), language);
      otherSuggestions = candidateSuggestions
        .filter(s => s.kind === 'classroom' || strongRefs.has(s.ref))
        .slice(0, limit);
      otherTotal = strongRefs.size;
    }
  }
  const hasOther = otherSuggestions.length > 0 || !!codeHint;
  const status: CrossCampusStatus = !currentHasStrongHits && hasOther
    ? 'other_only'
    : currentHasStrongHits && otherSuggestions.length > 0
      ? 'both'
      : currentHasStrongHits
        ? 'current_only'
        : 'none';
  return { status, otherCampus, codeHint, otherSuggestions, otherTotal };
}

export type CounterpartItem = {
  ref: string;
  name: string;
  nameEn?: string;
  nameEnBasis?: 'college' | 'place';
  code?: string;
  detail: string;
  matchReason?: string;
};

// 直接瀏覽或點擊地圖時，兩校區皆設有的關鍵日常服務設施（避免對停車場、站牌、AED 等泛設施造成干擾）
const PAIRED_FACILITY_TYPES = new Set(['health', 'nursing', 'bookstore', 'store', 'mail']);
const isMailBoxPoi = (p: POI) => p.kind === 'facility' && (p.type === 'mail' || /i郵箱|郵箱/i.test(p.name) || p.keywords.some(k => /i郵箱|郵箱/i.test(k)));

function counterpartDetail(
  poi: POI,
  otherProvider: Provider,
  language: AppLanguage,
  matchedUnit?: { unit: string; floor: string } | null,
): string {
  const unitNamesEn = otherProvider.unitNamesEn ?? {};
  if (matchedUnit) return `${formatUnitLabel(matchedUnit.unit, unitNamesEn, language)}・${matchedUnit.floor}`;
  if (poi.kind === 'facility') {
    const located = poi.location?.buildingRef ? otherProvider.getPOI(poi.location.buildingRef) : null;
    if (language === 'en') {
      const locatedEn = located ? displayName(located, 'en') : undefined;
      return enFacilityLocation(poi, locatedEn);
    }
    if (located) return `${located.name}${poi.location?.floor ? '・' + poi.location.floor : ''}`;
    return cleanNearText(poi.near);
  }
  return '';
}

/**
 * 找出目前詳情地點在「另一校區」的對口服務或同類據點，用於詳情卡提示另一校區也有相關據點。
 * 1. 若來自雙校區查詢（query 命中另一校區服務或同類設施），優先顯示該查詢在另一校區的對口單位、樓層與命中業務詞。
 * 2. 若直接瀏覽關鍵雙校區生活／醫療服務設施（健康中心、哺乳室、校園書店、便利商店、i郵箱），顯示另一校區同類據點。
 */
export function findCounterpartPlaces(
  poi: POI,
  otherProvider: Provider | null | undefined,
  query = '',
  limit = 2,
  language: AppLanguage = 'zh-Hant',
): CounterpartItem[] {
  if (!otherProvider) return [];
  const unitNamesEn = otherProvider.unitNamesEn ?? {};
  const out: CounterpartItem[] = [];
  const seen = new Set<string>();
  const pushPoi = (target: POI, detail: string, matchReason?: string) => {
    if (seen.has(target.ref) || out.length >= limit) return;
    seen.add(target.ref);
    out.push({
      ref: target.ref,
      name: target.name,
      nameEn: target.nameEn,
      nameEnBasis: target.nameEnBasis,
      code: target.code,
      detail,
      matchReason,
    });
  };

  const trimmed = query.trim();
  if (normalizeQuery(trimmed).length >= 2) {
    const otherHits = otherProvider.search(trimmed).filter(r => r.score >= 55);
    for (const hit of otherHits) {
      if (hit.matchedServices.length > 0) {
        const svc = hit.matchedServices[0];
        pushPoi(
          hit.poi,
          counterpartDetail(hit.poi, otherProvider, language, svc),
          matchServiceReason(svc, trimmed, language, unitNamesEn) ?? undefined,
        );
      } else if (
        poi.kind === 'facility' &&
        hit.poi.kind === 'facility' &&
        (poi.type === hit.poi.type || (isMailBoxPoi(poi) && isMailBoxPoi(hit.poi)))
      ) {
        pushPoi(
          hit.poi,
          counterpartDetail(hit.poi, otherProvider, language),
          matchPoiReason(hit.poi, trimmed, language, unitNamesEn) ?? undefined,
        );
      }
      if (out.length >= limit) break;
    }
    if (out.length > 0) return out;
  }

  if (poi.kind === 'facility') {
    if (isMailBoxPoi(poi)) {
      for (const p of otherProvider.pois) {
        if (isMailBoxPoi(p)) pushPoi(p, counterpartDetail(p, otherProvider, language));
      }
      return out;
    }
    if (poi.type && PAIRED_FACILITY_TYPES.has(poi.type)) {
      for (const p of otherProvider.pois) {
        if (p.kind === 'facility' && p.type === poi.type) {
          pushPoi(p, counterpartDetail(p, otherProvider, language));
        }
      }
    }
  }

  return out;
}
