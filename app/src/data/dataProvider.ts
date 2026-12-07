import type {
  AdminService,
  Building,
  BuildingCategory,
  Category,
  DirectoryData,
  Floor,
  POI,
  ReferenceMap,
  SearchResult,
  CampusIllustration,
} from './types';
import type { Campus } from './campuses';
import { fetchDataFile } from './staticData';

// 「台」與「臺」視為同字（名錄寫臺灣、臺文，學生常打台）
export const normalizeQuery = (value: string) =>
  value
    .normalize('NFKC')
    .toLocaleLowerCase('zh-TW')
    .replace(/[\s\-／/（）()]+/g, '')
    .replace(/台/g, '臺')
    .trim();
/**
 * 中文簡稱（資工→資訊工程學系、文觀→文化觀光產業學系）：2–4 個中文字依序出現在單位名稱裡、且第一個字相同。
 * 已直接包含查詢字的不算簡稱（交給一般比對）。q 須先 normalizeQuery。
 */
export function isAbbreviation(q: string, unit: string): boolean {
  const u = normalizeQuery(unit);
  if (!/^[一-鿿]{2,4}$/.test(q) || u[0] !== q[0] || u.includes(q)) return false;
  let i = 0;
  for (const ch of u) if (ch === q[i]) i++;
  return i === q.length;
}

// 將七種主分類映射為前端四種篩選分類。
export const filterCat = (cat: BuildingCategory): Exclude<Category, 'all'> =>
  cat === 'teaching' || cat === 'research'
    ? 'teaching'
    : cat === 'admin'
      ? 'admin'
      : cat === 'dining'
        ? 'dining'
        : 'service';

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
export function createDataProvider(
  data: DirectoryData,
  map: ReferenceMap | null = null,
  services: AdminService[] = [],
  illustration: CampusIllustration | null = null,
  campus: Campus = 'bajia',
) {
  if (data.schemaVersion !== 2 || !Array.isArray(data.sections))
    throw new Error('校園資料版本不符，請更新資料後重試。');
  const geometryByRef = new Map(map?.features.filter(f => f.ref).map(f => [f.ref!, f.id]));
  const buildingsByRef = new Map(data.buildings.map(b => [b.ref, b]));
  for (const section of data.sections) {
    if (buildingsByRef.get(section.buildingRef)?.campus !== section.campus)
      throw new Error(`分區缺少同校區父建築：${section.ref}`);
  }
  const childrenOf = (ref: string) => data.sections.filter(s => s.buildingRef === ref);
  const floorsOf = (building: Building): Floor[] =>
    [
      ...building.floors,
      ...childrenOf(building.ref).flatMap(s =>
        s.floors.map(f => ({ ...f, sectionRef: s.ref, sectionCode: s.sectionCode })),
      ),
    ].sort((a, b) => a.f.localeCompare(b.f, 'en', { numeric: true }));
  const pois: POI[] = [
    ...data.buildings
      .filter(b => b.campus === campus)
      .map((b): POI => {
        const children = childrenOf(b.ref);
        const floors = floorsOf(b);
        return {
          ...b,
          campus,
          kind: 'building',
          floors,
          childRefs: children.map(s => s.ref),
          keywords: [...new Set([...b.keywords, ...children.flatMap(s => s.keywords)])],
          categories: [...new Set([...buildingCategories({ ...b, floors }), ...children.flatMap(buildingCategories)])],
          geometryId: geometryByRef.get(b.ref),
        };
      }),
    ...data.sections
      .filter(s => s.campus === campus)
      .map((s): POI => ({
        ...s,
        campus,
        name: s.name ?? buildingsByRef.get(s.buildingRef)!.name,
        // 未另取名的分區沿用整棟英文名
        ...(!s.name && !(s as { nameEn?: string }).nameEn
          ? (({ nameEn, nameEnBasis }) => (nameEn ? { nameEn, nameEnBasis } : {}))(
              buildingsByRef.get(s.buildingRef) as { nameEn?: string; nameEnBasis?: 'college' | 'place' },
            )
          : {}),
        childRefs: [],
        categories: buildingCategories(s),
        geometryId: geometryByRef.get(s.ref),
      })),
    ...data.facilities
      .filter(f => f.campus === campus)
      .map((f): POI => ({
        ...f,
        campus,
        kind: 'facility',
        cat: f.type === 'dining' || f.type === 'cafe' || f.type === 'store' ? 'dining' : 'service',
        categories:
          f.type === 'dining' || f.type === 'cafe' || f.type === 'store' ? ['dining', 'service'] : ['service'],
        floors: [],
        childRefs: [],
        geometryId: geometryByRef.get(f.ref),
      })),
  ];
  // 單位英文名（英文介面顯示、英文也能搜到單位）
  const unitNamesEn = data.unitNamesEn ?? {};
  const byRef = new Map(pois.map(poi => [poi.ref, poi]));
  if (byRef.size !== pois.length) throw new Error('資料含重複 ref，無法建立名錄。');
  const search = (query: string, category: Category = 'all'): SearchResult[] => {
    const q = normalizeQuery(query);
    return pois
      .filter(
        p => (!q ? p.kind !== 'building_section' : true) && (category === 'all' || p.categories.includes(category)),
      )
      .map(poi => {
        const name = normalizeQuery(poi.name);
        const matchedFloors = q
          ? poi.floors.filter(f =>
              f.units.some(
                u => normalizeQuery(u).includes(q) || (!!unitNamesEn[u] && normalizeQuery(unitNamesEn[u]).includes(q)),
              ),
            )
          : [];
        const matchedServices = q
          ? services.filter(
              s =>
                (s.ref === poi.ref || poi.childRefs.includes(s.ref)) &&
                [s.unit, ...s.keywords].some(k => normalizeQuery(k).includes(q)),
            )
          : [];
        // 校方英文名也可搜（例如 Dorm 6、Hakka）
        const keywordMatch = !!q && [...poi.keywords, poi.nameEn ?? ''].some(k => k && normalizeQuery(k).includes(q));
        // 系所簡稱命中樓層單位：排在關鍵字之後
        const abbrevMatch = !!q && poi.floors.some(f => f.units.some(u => isAbbreviation(q, u)));
        const score = !q
          ? 1
          : [poi.code, poi.ref].some(value => value && normalizeQuery(value) === q)
            ? 100
            : name === q
              ? 95
              : matchedServices.length
                ? 90
                : name.includes(q)
                  ? 80
                  : matchedFloors.length
                    ? 70
                    : keywordMatch
                      ? 60
                      : abbrevMatch
                        ? 55
                        : normalizeQuery(poi.near || '').includes(q)
                          ? 40
                          : 0;
        return { poi, score, matchedFloors, keywordMatch, matchedServices };
      })
      .filter(r => r.score > 0)
      .sort((a, b) => b.score - a.score);
  };
  return {
    pois,
    map,
    illustration,
    search,
    services,
    unitNamesEn,
    counts: {
      buildings: pois.filter(p => p.kind === 'building').length,
      sections: pois.filter(p => p.kind === 'building_section').length,
      facilities: pois.filter(p => p.kind === 'facility').length,
    },
    getPOI: (ref: string) => byRef.get(ref),
    sectionsOf: (ref: string) => pois.filter(p => p.kind === 'building_section' && p.buildingRef === ref),
    facilitiesByType: (type: string) => pois.filter(p => p.kind === 'facility' && p.type === type),
    // 缺營業規則不是「休息中」，公告尚未設定不生成虛構內容。
    isOpen: (_ref: string): undefined => undefined,
    activeAnnouncements: (): never[] => [],
  };
}

export type DataProvider = ReturnType<typeof createDataProvider>;

export async function loadDataProvider(campus: Campus = 'bajia'): Promise<DataProvider> {
  // 三份同時下載；名錄與業務兩校區共用，切換校區時由快取直接取用。
  const [data, services, art] = await Promise.all([
    fetchDataFile<DirectoryData>('floors'),
    fetchDataFile<{ services: AdminService[] }>('admin-services'),
    // 八甲 illustration.json；二坪山 illustration-erping.json（底圖到位前不存在，地圖模式停用）
    fetchDataFile<unknown>(campus === 'bajia' ? 'illustration' : 'illustration-erping').catch(() => null),
  ]);
  if (!data) throw new Error('校園名錄暫時無法載入，請重試。');
  if (
    data.schemaVersion !== 2 ||
    !Array.isArray(data.buildings) ||
    !Array.isArray(data.sections) ||
    !Array.isArray(data.facilities)
  )
    throw new Error('校園資料格式不完整。');
  if (!services) throw new Error('業務名錄暫時無法載入，請重試。');
  // 插畫缺漏或不合格時仍能使用名錄
  const illustration = isValidIllustration(art) ? art : null;
  return createDataProvider(data, null, services.services, illustration, campus);
}

/** 只接受概念稿或定稿、熱區為草稿或已確認且比例座標在 0–1、圖片限站內 assets/ 的插畫設定。 */
function isValidIllustration(value: unknown): value is CampusIllustration {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as {
    schemaVersion?: number;
    status?: string;
    width?: number;
    height?: number;
    anchors?: unknown;
    image?: unknown;
  };
  return (
    candidate.schemaVersion === 1 &&
    (candidate.status === 'concept' || candidate.status === 'final') &&
    (candidate.width ?? 0) > 0 &&
    (candidate.height ?? 0) > 0 &&
    Array.isArray(candidate.anchors) &&
    candidate.anchors.every((a: unknown) => {
      if (!a || typeof a !== 'object') return false;
      const anchor = a as { ref?: string; x?: number; y?: number; status?: string };
      return (
        (anchor.status === 'draft' || anchor.status === 'confirmed') &&
        typeof anchor.ref === 'string' &&
        [anchor.x, anchor.y].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)
      );
    }) &&
    typeof candidate.image === 'string' &&
    /^assets\/[a-z0-9-]+\.(webp|png)$/.test(candidate.image)
  );
}

/** 依介面語言取地點名稱：英文介面優先用校方英文名；學院名不是館名，帶棟別代碼。查無英文名時沿用中文。 */
export function displayName(poi: Pick<POI, 'name' | 'code' | 'nameEn' | 'nameEnBasis'>, language: string) {
  if (language !== 'en' || !poi.nameEn) return poi.name;
  return poi.nameEnBasis === 'college' && poi.code ? `${poi.nameEn} (${poi.code})` : poi.nameEn;
}
