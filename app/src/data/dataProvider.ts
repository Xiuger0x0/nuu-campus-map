import type { AdminService, Building, BuildingCategory, Category, DirectoryData, Floor, POI, ReferenceMap, SearchResult, CampusIllustration } from './types';
import type { Campus } from './campuses';
import { facilityKeywordsEn, serviceKeywordsEn } from './bilingual';
import { matchBuildingRooms, matchClassroomOnPois } from './classrooms';

// 「台」與「臺」視為同字（名錄寫臺灣、臺文，學生常打台）
export const normalizeQuery = (value: string) => value.normalize('NFKC').toLocaleLowerCase('zh-TW').replace(/[\s\-／/（）()]+/g, '').replace(/台/g, '臺').trim();
/**
 * 中文簡稱（資工→資訊工程學系、文觀→文化觀光產業學系）：2–4 個中文字依序出現在單位名稱裡、且第一個字相同。
 * 已直接包含查詢字的不算簡稱（交給一般比對）。q 須先 normalizeQuery。
 */
export function isAbbreviation(q: string, unit: string): boolean {
  const u = normalizeQuery(unit);
  if (!/^[一-鿿]{2,4}$/.test(q) || u[0] !== q[0] || u.includes(q)) return false;
  let i = 0; for (const ch of u) if (ch === q[i]) i++;
  return i === q.length;
}

// 將七種主分類映射為前端四種篩選分類。
export const filterCat = (cat: BuildingCategory): Exclude<Category, 'all'> =>
  cat === 'teaching' || cat === 'research' ? 'teaching' : cat === 'admin' ? 'admin' : cat === 'dining' ? 'dining' : 'service';

function buildingCategories(building: Pick<Building, 'cat' | 'floors'>): Exclude<Category, 'all'>[] {
  const categories = new Set<Exclude<Category, 'all'>>([filterCat(building.cat)]);
  // 明確標註的樓層使用屬性優先納入（如行政大樓中的教學樓層）。
  for (const floor of building.floors) if (floor.cat) categories.add(filterCat(floor.cat));
  const units = building.floors.flatMap(f => f.units).join(' ');
  // 未標註樓層時仍以名錄文字補足多分類：行政大樓內明載的教室，仍須出現在「找教室」。
  if (/教室|系辦/.test(units)) categories.add('teaching');
  if (/餐廳|便利商店|輕食|美食街/.test(units)) categories.add('dining');
  if (/健康中心|哺乳|提款|ATM|書局/i.test(units)) categories.add('service');
  return [...categories];
}

// 唯一資料入口：只依穩定 ref 綁定，名稱與相近文字不構成幾何綁定證據。
// campus：只取該校區的名錄（八甲、二坪山各自一份 provider）
export function createDataProvider(data: DirectoryData, map: ReferenceMap | null = null, services: AdminService[] = [], illustration: CampusIllustration | null = null, campus: Campus = 'bajia') {
  if (data.schemaVersion !== 2 || !Array.isArray(data.sections)) throw new Error('校園資料版本不符，請更新資料後重試。');
  const geometryByRef = new Map(map?.features.filter(f => f.ref).map(f => [f.ref!, f.id]));
  const buildingsByRef = new Map(data.buildings.map(b => [b.ref, b]));
  for (const section of data.sections) {
    if (buildingsByRef.get(section.buildingRef)?.campus !== section.campus) throw new Error(`分區缺少同校區父建築：${section.ref}`);
  }
  const childrenOf = (ref: string) => data.sections.filter(s => s.buildingRef === ref);
  const floorsOf = (building: Building): Floor[] => [
    ...building.floors,
    ...childrenOf(building.ref).flatMap(s => s.floors.map(f => ({ ...f, sectionRef: s.ref, sectionCode: s.sectionCode }))),
  ].sort((a, b) => a.f.localeCompare(b.f, 'en', { numeric: true }));
  const pois: POI[] = [
    ...data.buildings.filter(b => b.campus === campus).map((b): POI => {
      const children = childrenOf(b.ref);
      const floors = floorsOf(b);
      return { ...b, campus, kind: 'building', floors,
        childRefs: children.map(s => s.ref),
        keywords: [...new Set([...b.keywords, ...children.flatMap(s => s.keywords)])],
        categories: [...new Set([...buildingCategories({ ...b, floors }), ...children.flatMap(buildingCategories)])],
        geometryId: geometryByRef.get(b.ref),
      };
    }),
    ...data.sections.filter(s => s.campus === campus).map((s): POI => ({
      ...s, campus, name: s.name ?? buildingsByRef.get(s.buildingRef)!.name,
      // 未另取名的分區沿用整棟英文名
      ...(!s.name && !(s as { nameEn?: string }).nameEn ? (({ nameEn, nameEnBasis }) => nameEn ? { nameEn, nameEnBasis } : {})(buildingsByRef.get(s.buildingRef) as { nameEn?: string; nameEnBasis?: 'college' | 'place' }) : {}),
      childRefs: [], categories: buildingCategories(s), geometryId: geometryByRef.get(s.ref),
    })),
    ...data.facilities.filter(f => f.campus === campus).map((f): POI => ({
      ...f, campus, kind: 'facility', cat: f.type === 'dining' || f.type === 'cafe' || f.type === 'store' ? 'dining' : 'service',
      categories: f.type === 'dining' || f.type === 'cafe' || f.type === 'store' ? ['dining', 'service'] : ['service'], floors: [],
      childRefs: [], geometryId: geometryByRef.get(f.ref),
    })),
  ];
  // 單位英文名（英文介面顯示、英文也能搜到單位）
  const unitNamesEn = data.unitNamesEn ?? {};
  const byRef = new Map(pois.map(poi => [poi.ref, poi]));
  if (byRef.size !== pois.length) throw new Error('資料含重複 ref，無法建立名錄。');
  const matchesEnKeyword = (keyword: string, q: string) => {
    const nk = normalizeQuery(keyword);
    if (!nk) return false;
    if (q.length <= 2) return nk === q;
    return nk.includes(q);
  };
  const search = (query: string, category: Category = 'all'): SearchResult[] => {
    const q = normalizeQuery(query);
    const isAscii = /^[a-z0-9]+$/.test(q);
    const parsedRoom = q ? matchClassroomOnPois(query, pois) : null;
    const buildingRoom = q ? matchBuildingRooms(query, pois, services) : null;
    const baseResults: SearchResult[] = pois.filter(p => (!q ? p.kind !== 'building_section' : true) && (category === 'all' || p.categories.includes(category))).map((poi): SearchResult => {
      const name = normalizeQuery(poi.name);
      const nameEn = poi.nameEn ? normalizeQuery(poi.nameEn) : '';
      const roomCodeMatch = !!q && !!poi.location?.roomCode && normalizeQuery(poi.location.roomCode) === q;
      const codePrefixMatch = !!q && q.length === 1 && /^[a-z]$/.test(q) && poi.kind === 'building' && !!poi.code && normalizeQuery(poi.code).startsWith(q);
      const matchedFloors = q ? poi.floors.filter(f => f.units.some(u => normalizeQuery(u).includes(q) || (!!unitNamesEn[u] && (!isAscii || q.length >= 2) && matchesEnKeyword(unitNamesEn[u], q)))) : [];
      const matchedServices = q ? services.filter(s => {
        if (s.ref !== poi.ref && !poi.childRefs.includes(s.ref)) return false;
        if ([s.unit, ...s.keywords].some(k => normalizeQuery(k).includes(q))) return true;
        if (isAscii && q.length >= 2) {
          const enUnit = unitNamesEn[s.unit];
          if (enUnit && matchesEnKeyword(enUnit, q)) return true;
          if (serviceKeywordsEn(s.unit).some(k => matchesEnKeyword(k, q))) return true;
        }
        return false;
      }) : [];
      // 校方英文名與設施英文常用詞也可搜（例如 Dorm 6、Hakka、pool、clinic）
      const keywordMatch = !!q && (
        [...poi.keywords, poi.nameEn ?? ''].some(k => k && normalizeQuery(k).includes(q))
        || (isAscii && q.length >= 2 && facilityKeywordsEn(poi).some(k => matchesEnKeyword(k, q)))
      );
      // 系所簡稱命中樓層單位：排在關鍵字之後
      const abbrevMatch = !!q && poi.floors.some(f => f.units.some(u => isAbbreviation(q, u)));
      const exactService = matchedServices.some(s =>
        [s.unit, ...s.keywords, ...serviceKeywordsEn(s.unit)].some(k => normalizeQuery(k) === q),
      );
      const mainName = normalizeQuery(poi.name.replace(/[（(][^）)]*[）)]/g, ''));
      const mainNameEn = poi.nameEn ? normalizeQuery(poi.nameEn.replace(/\([^)]*\)/g, '')) : '';
      const mainNameHit = mainName.includes(q) || (!!mainNameEn && (!isAscii || q.length >= 2) && mainNameEn.includes(q));
      const nameHit = mainNameHit || name.includes(q) || (!!nameEn && (!isAscii || q.length >= 2) && nameEn.includes(q));
      const score = !q ? 1
        : [poi.code, poi.ref].some(value => value && normalizeQuery(value) === q) ? 100
        : roomCodeMatch ? 98
        : name === q || (!!nameEn && nameEn === q) ? 95
        : matchedServices.length ? (nameHit ? 93 : exactService ? 91 : 90)
        : mainNameHit ? (matchedFloors.length ? 85 : 80)
        : nameHit ? (matchedFloors.length ? 84 : 75)
        : codePrefixMatch ? 82
        : matchedFloors.length ? 70
        : keywordMatch ? 60
        : abbrevMatch ? 55
        : normalizeQuery(poi.near || '').includes(q) ? 40
        : 0;
      return { poi, score, matchedFloors, keywordMatch, matchedServices };
    });

    // 若查詢為完整教室代碼（如 B1-205、B4-401-1、G3-101、K2-101），且未明確命中已登錄的辦公室／設施房號，直接帶出對應建築
    if (parsedRoom) {
      const hasExplicitNamedHit = baseResults.some(r => r.score >= 60);
      const exactListed = parsedRoom.classroom.listed;
      const prefixVerified = buildingRoom?.matchedClassrooms.filter(c => c.matchType === 'exact' || c.matchType === 'prefix') ?? [];
      if (!hasExplicitNamedHit || exactListed) {
        const target = baseResults.find(r => r.poi.ref === parsedRoom.poi.ref);
        if (target) {
          // 例：查 A1-318 時自動帶出唯一前綴命中 A1-318e，避免誤報「開課表未見」
          target.matchedClassroom = !exactListed && prefixVerified.length === 1
            ? prefixVerified[0].classroom
            : parsedRoom.classroom;
          if (target.score < 88) target.score = 88;
        }
      }
    } else if (buildingRoom && (buildingRoom.parsed.roomPrefix || buildingRoom.parsed.hasSeparator)) {
      // 建築＋部分／模糊房號（如 K3 2、K3-20、B4 4、B4 05、L1 7）：不回傳空結果，直接帶出該棟與對應房號設施
      for (const named of buildingRoom.matchedNamedRooms) {
        const target = baseResults.find(r => r.poi.ref === named.entry.ref);
        if (target && target.score < 89) target.score = 89;
      }
      const bTarget = baseResults.find(r => r.poi.ref === buildingRoom.poi.ref);
      if (bTarget) {
        if (bTarget.score < 86) bTarget.score = 86;
        if (buildingRoom.matchedClassrooms.length === 1) {
          bTarget.matchedClassroom = buildingRoom.matchedClassrooms[0].classroom;
        }
      }
    }

    return baseResults.filter(r => r.score > 0).sort((a, b) => b.score - a.score);
  };
  return {
    pois, map, illustration, search, services, unitNamesEn,
    counts: { buildings: pois.filter(p => p.kind === 'building').length, sections: pois.filter(p => p.kind === 'building_section').length, facilities: pois.filter(p => p.kind === 'facility').length },
    getPOI: (ref: string) => byRef.get(ref),
    sectionsOf: (ref: string) => pois.filter(p => p.kind === 'building_section' && p.buildingRef === ref),
    facilitiesByType: (type: string) => pois.filter(p => p.kind === 'facility' && p.type === type),
    // 缺營業規則不是「休息中」，公告尚未設定不生成虛構內容。
    isOpen: (_ref: string): undefined => undefined,
    activeAnnouncements: (): never[] => [],
  };
}

export type DataProvider = ReturnType<typeof createDataProvider>;

export async function loadCampusProviders(campus: Campus = 'bajia', signal?: AbortSignal): Promise<{ provider: DataProvider; otherProvider: DataProvider }> {
  const base = import.meta.env?.BASE_URL ?? '/';
  const init = signal ? { signal } : undefined;
  const response = await fetch(`${base}data/floors.json`, init);
  if (!response.ok) throw new Error('校園名錄暫時無法載入，請重試。');
  const data: DirectoryData = await response.json();
  if (data.schemaVersion !== 2 || !Array.isArray(data.buildings) || !Array.isArray(data.sections) || !Array.isArray(data.facilities)) throw new Error('校園資料格式不完整。');
  let illustration: CampusIllustration | null = null;
  const servicesResponse = await fetch(`${base}data/admin-services.json`, init);
  if (!servicesResponse.ok) throw new Error('業務名錄暫時無法載入，請重試。');
  const services: { services: AdminService[] } = await servicesResponse.json();
  try {
    // 八甲 illustration.json；二坪山 illustration-erping.json（底圖到位前不存在，地圖模式停用）
    const artResponse = await fetch(`${base}data/${campus === 'bajia' ? 'illustration' : 'illustration-erping'}.json`, init);
    if (artResponse.ok) {
      const candidate = await artResponse.json();
      if (candidate.schemaVersion === 1 && candidate.status === 'concept' && candidate.width > 0 && candidate.height > 0 && Array.isArray(candidate.anchors) && candidate.anchors.every((a: unknown) => {
        if (!a || typeof a !== 'object') return false;
        const anchor = a as { ref?: string; x?: number; y?: number; status?: string };
        return anchor.status === 'draft' && typeof anchor.ref === 'string' && [anchor.x, anchor.y].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1);
      }) && /^assets\/[a-z0-9-]+\.(webp|png)$/.test(candidate.image)) illustration = candidate;
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    /* 插畫缺漏時仍能使用名錄。 */
  }
  const otherCampus: Campus = campus === 'bajia' ? 'erping' : 'bajia';
  return {
    provider: createDataProvider(data, null, services.services, illustration, campus),
    otherProvider: createDataProvider(data, null, services.services, null, otherCampus),
  };
}

export async function loadDataProvider(campus: Campus = 'bajia', signal?: AbortSignal): Promise<DataProvider> {
  const { provider } = await loadCampusProviders(campus, signal);
  return provider;
}

/** 依介面語言取地點名稱：英文介面優先用校方英文名；學院名不是館名，帶棟別代碼。查無英文名時沿用中文。 */
export function displayName(poi: Pick<POI, 'name' | 'code' | 'nameEn' | 'nameEnBasis'>, language: string) {
  if (language !== 'en' || !poi.nameEn) return poi.name;
  return poi.nameEnBasis === 'college' && poi.code ? `${poi.nameEn} (${poi.code})` : poi.nameEn;
}
