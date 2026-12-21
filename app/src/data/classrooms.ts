import CLASSROOMS from '../../../data/classrooms.json';
import type { AdminService, MatchedClassroom, POI } from './types';

// 課表教室代碼格式（依課務組開課課程一覽表、普通教室借用頁與資訊處電腦教室頁）：
// 「館別（大寫字母＋1 位數字，寬鬆接受舊分區碼）-房號（3～4 位數，可帶 -子號 或小寫字母）」
// 例：B4-402、A1-318e、B4-4011、B4-401-1、G1-101、G3-101、K2-101。
export const CLASSROOM_CODE_RE = /^(?:八甲|二坪山?)?\s*([A-Za-z]\d[A-Za-z]?)\s*[-_]?\s*(\d{3,4}(?:-\d+)?[A-Za-z]?)$/;

// 建築＋部分房號（支援查詢過程中的前綴與模糊輸入，如 K3、K3-、K3 2、K3-20、B4 401、B4 05）
const BUILDING_ROOM_QUERY_RE = /^(?:八甲|二坪山?)?\s*([A-Za-z]\d[A-Za-z]?)(?:\s*([-_])?\s*([0-9][0-9A-Za-z-]{0,5})|\s*([-_])\s*)?$/;

// 各校區的教室館別（依課務組開課表與兩校區非宿舍建築代碼）
export const ERPING_PREFIXES = ['C1', 'H1', 'F1', 'F2', 'F3', 'K2', 'K3'];
export const BAJIA_PREFIXES = ['A1', 'A2', 'B1', 'B2', 'B3', 'B4', 'D1', 'D2', 'E1', 'E2', 'E3', 'G1', 'G2', 'G3', 'I1', 'L1', 'Q1'];

export const CLASSROOM_SEMESTER = CLASSROOMS.courseList.semester;

export type ParsedBuildingRoomQuery = {
  rawCode: string;
  buildingCode: string;
  roomPrefix: string;
  hasSeparator: boolean;
  isCompleteRoom: boolean;
};

export type DeclaredClassroomRange = {
  label: string;
  floor: string;
  min: number;
  max: number;
  floors: string[];
};

export type NamedRoomEntry = {
  code: string;
  room: string;
  ref: string;
  label: string;
  floor: string | null;
};

export type ClassroomCandidate = {
  classroom: MatchedClassroom;
  matchType: 'exact' | 'prefix' | 'fuzzy';
};

export function parseClassroomQuery(query: string): { rawCode: string; buildingCode: string; room: string } | null {
  const m = query.normalize('NFKC').trim().match(CLASSROOM_CODE_RE);
  if (!m) return null;
  const rawCode = m[1].toUpperCase();
  const buildingCode = rawCode.replace(/[A-Z]$/, '');
  return { rawCode, buildingCode, room: m[2] };
}

/** 解析「建築代碼」或「建築代碼＋部分／完整房號」查詢，用於即時聯想與前綴／模糊匹配。 */
export function parseBuildingRoomQuery(query: string): ParsedBuildingRoomQuery | null {
  const trimmed = query.normalize('NFKC').trim();
  if (!trimmed) return null;
  const m = trimmed.match(BUILDING_ROOM_QUERY_RE);
  if (!m) return null;
  const rawCode = m[1].toUpperCase();
  const buildingCode = rawCode.replace(/[A-Z]$/, '');
  const roomPrefix = (m[3] ?? '').trim();
  const hasSeparator = !!(m[2] || m[4] || (roomPrefix && /\s/.test(trimmed)));
  const isCompleteRoom = !!roomPrefix && /^\d{3,4}(?:-\d+)?[A-Za-z]?$/.test(roomPrefix);
  return { rawCode, buildingCode, roomPrefix, hasSeparator, isCompleteRoom };
}

/**
 * 教室代碼資訊（data/classrooms.json）：是否收錄於八甲已查證教室清單；
 * 樓層依課務組規則取 3 碼標準房號第 1 位（含小寫後綴如 318e），四位數或帶子號（如 4011、401-1）不推算樓層。
 */
export function roomInfo(building: string, room: string): { listed: boolean; floor: string | null } {
  const code = building.toUpperCase();
  const rooms = (CLASSROOMS.rooms as Record<string, string[]>)[code] ?? [];
  const listed = rooms.some(r => r.toLowerCase() === room.toLowerCase());
  const floor = /^[A-Z]\d$/.test(code) && /^[1-9]\d{2}[a-z]?$/i.test(room) ? `${room[0]}F` : null;
  return { listed, floor };
}

/** 依建築代碼取已查證的教室房號清單（僅八甲已收錄館別有清單）。 */
export function indexedRoomsOfBuilding(buildingCode: string): string[] {
  const rooms = (CLASSROOMS.rooms as Record<string, string[]>)[buildingCode.toUpperCase()];
  return rooms ? [...rooms] : [];
}

/** 依單碼／兩碼前綴推估樓層（例：'2'、'20' → '2F'），供輸入中提示使用。 */
export function inferFloorFromPrefix(buildingCode: string, roomPrefix: string): string | null {
  if (!/^[A-Z]\d$/.test(buildingCode.toUpperCase())) return null;
  if (!/^[1-9][0-9a-z-]*$/i.test(roomPrefix)) return null;
  // 四位數（如 4011）或帶子號（如 401-1）依課務組說明不推算樓層
  if (/^\d{4}/.test(roomPrefix) || /-/.test(roomPrefix)) return null;
  return `${roomPrefix[0]}F`;
}

/** 自名錄樓層文字擷取已宣告的教室編號範圍（例如 K2 的「101–309 教室」、K3 的「201–405 教室」）。 */
export function declaredClassroomRanges(poi: POI): DeclaredClassroomRange[] {
  const out: DeclaredClassroomRange[] = [];
  for (const floor of poi.floors) {
    for (const unit of floor.units) {
      const m = unit.match(/^(\d{3})\s*[–\-~～]\s*(\d{3})\s*.*教室/);
      if (!m) continue;
      const min = Number(m[1]);
      const max = Number(m[2]);
      if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) continue;
      const minF = Math.floor(min / 100);
      const maxF = Math.floor(max / 100);
      const floors: string[] = [];
      for (let n = minF; n <= maxF; n++) {
        if (n >= 1 && n <= 9) floors.push(`${n}F`);
      }
      out.push({ label: unit, floor: floor.f, min, max, floors });
    }
  }
  return out;
}

/** 擷取該建築內已有明確房號的單位／設施（來自 location.roomCode、樓層單位與業務關鍵字，不虛構代碼）。 */
export function namedRoomsForBuilding(
  building: POI,
  pois: readonly POI[],
  services: readonly AdminService[] = [],
): NamedRoomEntry[] {
  const code = building.code?.toUpperCase();
  if (!code) return [];
  const seen = new Set<string>();
  const out: NamedRoomEntry[] = [];
  const codeRe = new RegExp(`^${code}-(\\d{3,4}(?:-\\d+)?[a-z]?)$`, 'i');

  const add = (room: string, ref: string, label: string, floor: string | null) => {
    const key = room.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ code: `${code}-${room}`, room, ref, label, floor });
  };

  // 1. 館內設施明載的 roomCode 或關鍵字（如 G2-204 鴻林書局、A1-711 哺乳室、G2-202 共教會美食餐坊）
  for (const p of pois) {
    if (p.kind !== 'facility') continue;
    if (p.location?.buildingRef !== building.ref && p.buildingRef !== building.ref) continue;
    const rc = p.location?.roomCode?.match(codeRe);
    if (rc) add(rc[1], p.ref, p.name, p.location?.floor ?? null);
    for (const kw of p.keywords) {
      const m = kw.match(codeRe);
      if (m) add(m[1], p.ref, p.name, p.location?.floor ?? null);
    }
  }

  // 2. 行政業務關鍵字中的明確房號（如 I1-103 資產經營管理組）
  for (const s of services) {
    if (s.ref !== building.ref && !building.childRefs.includes(s.ref)) continue;
    for (const kw of s.keywords) {
      const m = kw.match(codeRe);
      if (m) add(m[1], building.ref, s.unit, s.floor);
    }
  }

  // 3. 建築樓層單位內明載房號者（如「職涯發展輔導室（B4-103）」、「校長室（L1-701）」、「國際及兩岸事務組（H1-309）」）
  const embeddedCodeRe = new RegExp(`\\b${code}-(\\d{3,4}(?:-\\d+)?[a-z]?)\\b`, 'gi');
  for (const floor of building.floors) {
    for (const unit of floor.units) {
      let matchedAny = false;
      for (const m of unit.matchAll(embeddedCodeRe)) {
        matchedAny = true;
        const cleanLabel = unit.replace(/[（(][^）)]*[）)]/g, '').trim() || unit;
        add(m[1], building.ref, cleanLabel, floor.f);
      }
      if (matchedAny) continue;
      const m = unit.match(/^(\d{3,4}(?:-\d+)?[a-z]?)\s+(.+)$/i);
      if (!m || /^[–\-~～]/.test(m[2])) continue;
      add(m[1], building.ref, m[2].trim(), floor.f);
    }
  }

  return out.sort((a, b) => a.room.localeCompare(b.room, 'en', { numeric: true }));
}

function findBuildingForCode(pois: readonly POI[], rawCode: string, buildingCode: string): POI | undefined {
  const rawLower = rawCode.toLowerCase();
  const baseLower = buildingCode.toLowerCase();
  const isCandidate = (p: POI) => (p.kind === 'building' || p.kind === 'building_section') && p.cat !== 'dorm';
  return pois.find(p => isCandidate(p) && p.code?.toLowerCase() === rawLower)
    ?? pois.find(p => p.kind === 'building' && p.cat !== 'dorm' && p.code?.toLowerCase() === baseLower);
}

/** 房號匹配評分：exact（精確）> prefix（前綴）> fuzzy（包含／子序列／去符號相近）。 */
export function matchRoomPrefix(room: string, queryPrefix: string): 'exact' | 'prefix' | 'fuzzy' | null {
  const r = room.toLowerCase();
  const q = queryPrefix.toLowerCase();
  if (!q) return null;
  if (r === q) return 'exact';
  const rCompact = r.replace(/-/g, '');
  const qCompact = q.replace(/-/g, '');
  if (rCompact === qCompact) return 'exact';
  if (r.startsWith(q) || rCompact.startsWith(qCompact)) return 'prefix';
  if (qCompact.length >= 2 && (r.includes(q) || rCompact.includes(qCompact))) return 'fuzzy';
  // 2 碼以上輸入若依序出現（如 42 → 402），歸類為模糊匹配
  if (qCompact.length >= 2) {
    let i = 0;
    for (const ch of rCompact) if (ch === qCompact[i]) i++;
    if (i === qCompact.length) return 'fuzzy';
  }
  return null;
}

/** 將完整教室代碼比對到同校區非宿舍建築（分區碼自動帶回整棟）。 */
export function matchClassroomOnPois(
  query: string,
  pois: readonly POI[],
): { poi: POI; classroom: MatchedClassroom } | null {
  const parsed = parseClassroomQuery(query);
  if (!parsed) return null;
  const poi = findBuildingForCode(pois, parsed.rawCode, parsed.buildingCode);
  if (!poi) return null;
  const code = poi.code ?? parsed.buildingCode;
  const info = roomInfo(code, parsed.room);
  return {
    poi,
    classroom: {
      code: `${code}-${parsed.room}`,
      building: code,
      room: parsed.room,
      floor: info.floor,
      listed: info.listed,
      hasIndex: poi.campus === 'bajia',
    },
  };
}

/** 組合查詢建築與關聯教室：支援精確、前綴（K3 2、B4-40）與模糊匹配（B4 05、A1-318 → A1-318e）。 */
export function matchBuildingRooms(
  query: string,
  pois: readonly POI[],
  services: readonly AdminService[] = [],
): {
  poi: POI;
  parsed: ParsedBuildingRoomQuery;
  indexedRooms: string[];
  matchedClassrooms: ClassroomCandidate[];
  namedRooms: NamedRoomEntry[];
  matchedNamedRooms: { entry: NamedRoomEntry; matchType: 'exact' | 'prefix' | 'fuzzy' }[];
  declaredRanges: DeclaredClassroomRange[];
  partialFloor: string | null;
} | null {
  const parsed = parseBuildingRoomQuery(query);
  if (!parsed) return null;
  const poi = findBuildingForCode(pois, parsed.rawCode, parsed.buildingCode);
  if (!poi) return null;
  const code = poi.code ?? parsed.buildingCode;
  const hasIndex = poi.campus === 'bajia';
  const indexedRooms = hasIndex ? indexedRoomsOfBuilding(code) : [];
  const namedRooms = namedRoomsForBuilding(poi, pois, services);
  const declaredRanges = declaredClassroomRanges(poi);
  const rank = { exact: 0, prefix: 1, fuzzy: 2 } as const;

  const matchedClassrooms: ClassroomCandidate[] = parsed.roomPrefix
    ? indexedRooms
      .map(room => {
        const matchType = matchRoomPrefix(room, parsed.roomPrefix);
        if (!matchType) return null;
        const info = roomInfo(code, room);
        return {
          matchType,
          classroom: {
            code: `${code}-${room}`,
            building: code,
            room,
            floor: info.floor,
            listed: true,
            hasIndex,
          },
        };
      })
      .filter((x): x is ClassroomCandidate => !!x)
      .sort((a, b) => rank[a.matchType] - rank[b.matchType] || a.classroom.room.localeCompare(b.classroom.room, 'en', { numeric: true }))
    : [];

  const matchedNamedRooms = parsed.roomPrefix
    ? namedRooms
      .map(entry => {
        const matchType = matchRoomPrefix(entry.room, parsed.roomPrefix);
        return matchType ? { entry, matchType } : null;
      })
      .filter((x): x is { entry: NamedRoomEntry; matchType: 'exact' | 'prefix' | 'fuzzy' } => !!x)
      .sort((a, b) => rank[a.matchType] - rank[b.matchType] || a.entry.room.localeCompare(b.entry.room, 'en', { numeric: true }))
    : [];

  const partialFloor = parsed.roomPrefix ? inferFloorFromPrefix(code, parsed.roomPrefix) : null;

  return {
    poi,
    parsed,
    indexedRooms,
    matchedClassrooms,
    namedRooms,
    matchedNamedRooms,
    declaredRanges,
    partialFloor,
  };
}
