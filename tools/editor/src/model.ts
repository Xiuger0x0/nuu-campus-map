import type { DirectoryData, Building, BuildingSection, Facility, AdminService, BindingsData, Binding, BindingPoint, BindingStatus } from '../../../app/src/data/types';
export type Entry = Building | BuildingSection | Facility;
// 工作台也維護的其他正本（選填檔；缺檔時不顯示對應功能）
export type NameEn = { ref: string; nameEn: string; basis: 'college' | 'place'; source: string; confidence: 'official' | 'single-source' };
export type NamesEnFile = { schemaVersion: 1; note: string; names: NameEn[] };
export type Photo = { ref: string; image: string; alt: string; credit: string; source: string; license: string };
export type PhotosFile = { schemaVersion: 1; note: string; photos: Photo[] };
export type TimetableFile = import("../../../app/src/data/timetable").Timetable & { note: string; transcribed: string };
export type ClassroomsFile = { schemaVersion: 1; note: string; courseList: { semester: string; printed: string; source: string }; floorRule?: unknown; rooms: Record<string, string[]> };
export type Bundle = { illustration?: import("../../../app/src/data/types").CampusIllustration; illustrationErping?: import("../../../app/src/data/types").CampusIllustration; directory: DirectoryData; services: { services: AdminService[] }; bindings: BindingsData;
  namesEn?: NamesEnFile; photos?: PhotosFile; timetable?: TimetableFile; timetableErping?: TimetableFile; classrooms?: ClassroomsFile };
export type HistoryEntry = { id: string; date: string; note: string; count: number; status: 'saved' | 'prepared' | 'rolled-back' };
export type Snapshot = Bundle & { revision: string; history: HistoryEntry[]; token?: string; message?: string };
export type Change = { ref: string; field: string; before: unknown; after: unknown };
// 唯讀幾何參照：由後端讀凍結 OSM + 疊加綁定推得，供介面挑選要綁定的輪廓。
export type GeometryBuilding = { id: string; name: string; ref: string | null; refSource: string | null; refStatus: string | null; levels: number | null; levelSource: string | null; levelStatus: string | null };
export type Geometry = { buildings: GeometryBuilding[]; unbound: string[]; readyForCutover: boolean; bindingCounts: { total: number; confirmed: number; provisional: number }; pointCounts: { total: number; confirmed: number } };
export const statusLabel = (status: string | null | undefined) => status === 'confirmed' ? '已核實' : status === 'provisional' ? '暫定' : '未綁定';
export function upsertBinding(bundle: Bundle, binding: Binding) {
  const list = bundle.bindings.bindings;
  const index = list.findIndex(row => row.osmId === binding.osmId);
  if (index < 0) list.push(binding); else list[index] = binding;
}
export function removeBinding(bundle: Bundle, osmId: string) { bundle.bindings.bindings = bundle.bindings.bindings.filter(row => row.osmId !== osmId); }
// 反向綁定：從建築/分區 ref 指定要對應的 OSM 輪廓。一個 ref 只綁一個輪廓，一個輪廓只綁一個 ref。
export function bindRefToOsm(bundle: Bundle, ref: string, osmId: string, patch: Partial<Binding> = {}) {
  const takenBy = bundle.bindings.bindings.find(row => row.osmId === osmId && row.ref !== ref);
  if (takenBy) throw new Error(`此輪廓已綁定 ${takenBy.ref}，請先解除該綁定。`);
  const previous = bundle.bindings.bindings.find(row => row.ref === ref);
  bundle.bindings.bindings = bundle.bindings.bindings.filter(row => row.ref !== ref);
  bundle.bindings.bindings.push({ status: 'provisional', source: '', ...previous, ...patch, osmId, ref, updatedAt: new Date().toISOString() });
}
export function unbindRef(bundle: Bundle, ref: string) { bundle.bindings.bindings = bundle.bindings.bindings.filter(row => row.ref !== ref); }
export function upsertPoint(bundle: Bundle, point: BindingPoint) {
  const list = bundle.bindings.points;
  const index = list.findIndex(row => row.ref === point.ref && row.purpose === point.purpose);
  if (index < 0) list.push(point); else list[index] = point;
}
export function removePoint(bundle: Bundle, ref: string, purpose: string) { bundle.bindings.points = bundle.bindings.points.filter(row => !(row.ref === ref && row.purpose === purpose)); }
export type { Binding, BindingPoint, BindingStatus };
export const isFacility = (entry: Entry): entry is Facility => 'type' in entry;
export const entries = (data: DirectoryData): Entry[] => [...data.buildings, ...data.sections, ...data.facilities];
export const label = (entry: Entry, data: DirectoryData) => entry.name || data.buildings.find(b => b.ref === ('buildingRef' in entry ? entry.buildingRef : ''))?.name || entry.ref;
export const kindLabel = (entry: Entry) => isFacility(entry) ? '設施' : entry.kind === 'building_section' ? '分區' : '建築';
export const categories = { teaching: '教學空間', admin: '行政單位', dining: '餐飲', dorm: '宿舍', service: '校園服務', research: '研究', culture: '文化' };
export const facilityTypes = { aed: 'AED', store: '便利商店', health: '健康中心', nursing: '哺乳室', atm: 'ATM', dining: '餐廳', cafe: '咖啡廳', bus: '公車站', bike: 'YouBike 站點', bookstore: '書局', parking: '停車場', sport: '運動場館', mail: '郵政・i郵箱' };
export const FACILITY_REF_PREFIX: Record<Facility['type'], string> = {
  parking: 'PARK', bike: 'BIKE', bus: 'BUS', aed: 'AED', atm: 'ATM', store: 'STORE',
  dining: 'DINE', cafe: 'CAFE', health: 'HEALTH', nursing: 'NURSE', bookstore: 'BOOK', sport: 'SPORT', mail: 'MAIL',
};
export const DEFAULT_FACILITY_KEYWORDS: Record<Facility['type'], string[]> = {
  parking: ['停車', '停車場', '機車', '汽車', 'parking'],
  bike: ['YouBike', 'ubike', '微笑單車', '腳踏車'],
  bus: ['公車', '校車', '接駁車', '站牌'],
  aed: ['aed', '電擊器', '急救'],
  atm: ['atm', '提款機', '領錢'],
  store: ['便利商店', '超商'],
  dining: ['餐廳', '吃飯', '學餐'],
  cafe: ['咖啡', '飲料'],
  health: ['健康中心', '醫務室', '保健室'],
  nursing: ['哺乳室', '集乳室'],
  bookstore: ['書局', '影印'],
  sport: ['球場', '運動'],
  mail: ['郵局', '寄信', 'i郵箱'],
};
export const OUTDOOR_FACILITY_TYPES = new Set<Facility['type']>(['parking', 'bike', 'bus', 'sport']);
export function nextFacilityRef(data: DirectoryData, campus: 'bajia' | 'erping', type: Facility['type']): string {
  const prefix = `${campus === 'erping' ? 'EP' : 'BJ'}-${FACILITY_REF_PREFIX[type]}-`;
  const used = new Set(entries(data).map(row => row.ref));
  let max = 0;
  for (const ref of used) {
    if (!ref.startsWith(prefix)) continue;
    const n = Number(ref.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  let candidate = max + 1;
  while (used.has(`${prefix}${candidate}`)) candidate += 1;
  return `${prefix}${candidate}`;
}
export function replaceEntry(bundle: Bundle, entry: Entry) {
  const key = isFacility(entry) ? 'facilities' : entry.kind === 'building' ? 'buildings' : 'sections';
  const collection = bundle.directory[key] as Entry[];
  const index = collection.findIndex(row => row.ref === entry.ref);
  if (index < 0) collection.push(entry); else collection[index] = entry;
}
export function removeEntry(bundle: Bundle, ref: string) {
  bundle.directory.buildings = bundle.directory.buildings.filter(row => row.ref !== ref);
  bundle.directory.sections = bundle.directory.sections.filter(row => row.ref !== ref);
  bundle.directory.facilities = bundle.directory.facilities.filter(row => row.ref !== ref);
}
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(item => (item === undefined ? null : canonicalize(item)));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const val = (value as Record<string, unknown>)[key];
      if (val !== undefined) out[key] = canonicalize(val);
    }
    return out;
  }
  return value;
}
export const stableEqual = (a: unknown, b: unknown) => JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
export function mergeHistoryIllustration(
  currentArt: Bundle['illustration'],
  historicalArt: Bundle['illustration'],
  validRefs: ReadonlySet<string>,
): Bundle['illustration'] {
  if (!currentArt) return currentArt;
  if (!historicalArt) return structuredClone(currentArt);
  const histMarks = new Map((historicalArt.landmarks ?? []).map(m => [m.id, m]));
  return {
    ...structuredClone(currentArt),
    anchors: (historicalArt.anchors ?? []).filter(a => validRefs.has(a.ref)).map(a => structuredClone(a)),
    ...(currentArt.landmarks
      ? {
          landmarks: currentArt.landmarks.map(mark => {
            const prev = histMarks.get(mark.id);
            return prev ? { ...structuredClone(mark), x: prev.x, y: prev.y } : structuredClone(mark);
          }),
        }
      : {}),
  };
}
export function removeFacilityCascade(bundle: Bundle, ref: string) {
  bundle.directory.facilities = bundle.directory.facilities.filter(row => row.ref !== ref);
  if (bundle.illustration) bundle.illustration.anchors = bundle.illustration.anchors.filter(a => a.ref !== ref);
  if (bundle.illustrationErping) bundle.illustrationErping.anchors = bundle.illustrationErping.anchors.filter(a => a.ref !== ref);
  if (bundle.photos) bundle.photos.photos = bundle.photos.photos.filter(p => p.ref !== ref);
  if (bundle.namesEn) bundle.namesEn.names = bundle.namesEn.names.filter(n => n.ref !== ref);
  if (bundle.bindings?.points) bundle.bindings.points = bundle.bindings.points.filter(p => p.ref !== ref);
}

// 結構重構：建築 ↔ 分區互轉。ref 不變，保留 code/樓層/關鍵字/分類，並改掛相關設施。
export function convertToSection(bundle: Bundle, ref: string, buildingRef: string, sectionCode: string) {
  const data = bundle.directory;
  const building = data.buildings.find(row => row.ref === ref);
  if (!building) throw new Error('只能把建築轉為分區。');
  const parent = data.buildings.find(row => row.ref === buildingRef);
  if (!parent || parent.ref === ref || parent.campus !== building.campus) throw new Error('所屬大樓不存在或跨校區。');
  if (data.sections.some(row => row.buildingRef === ref)) throw new Error('此建築底下仍有分區，請先改掛或轉換分區後再轉換本棟。');
  const code = sectionCode.trim();
  if (!code) throw new Error('請填分區代碼。');
  if (data.sections.some(row => row.buildingRef === buildingRef && row.sectionCode === code)) throw new Error('同棟已有相同分區代碼。');
  data.buildings = data.buildings.filter(row => row.ref !== ref);
  data.sections.push({ ref: building.ref, campus: building.campus, code: building.code, name: null, cat: building.cat, floors: building.floors, keywords: building.keywords, kind: 'building_section', buildingRef, sectionCode: code });
  // 原本掛在這棟的設施，改掛父建築並指向此分區；房號/樓層維持（同一份樓層資料）。
  for (const facility of data.facilities) {
    if (facility.location?.buildingRef === ref) { facility.location.buildingRef = buildingRef; facility.location.sectionRef = ref; }
  }
}
export function promoteToBuilding(bundle: Bundle, ref: string, name: string) {
  const data = bundle.directory;
  const section = data.sections.find(row => row.ref === ref);
  if (!section) throw new Error('只能把分區升為獨立建築。');
  const title = name.trim() || section.code;
  const oldParent = section.buildingRef;
  data.sections = data.sections.filter(row => row.ref !== ref);
  data.buildings.push({ ref: section.ref, campus: section.campus, code: section.code, name: title, kind: 'building', cat: section.cat, floors: section.floors, keywords: section.keywords });
  // 原本指向此分區的設施，改為直接掛在這棟（不再有上層分區）。
  for (const facility of data.facilities) {
    const location = facility.location; if (!location) continue;
    if (location.sectionRef === ref) { location.buildingRef = ref; delete location.sectionRef; }
  }
}

// 搬遷以選取的真實來源記錄為準，不解析 ref 或房號推算分區。
export function moveUnit(bundle: Bundle, fromRef: string, fromFloor: string, unit: string, toRef: string, toFloor: string) {
  const spatial = [...bundle.directory.buildings, ...bundle.directory.sections];
  const from = spatial.find(row => row.ref === fromRef), to = spatial.find(row => row.ref === toRef);
  if (!from || !to || from.campus !== to.campus || !toFloor.trim()) throw new Error('搬遷地點與樓層不合法，或跨校區。');
  if (fromRef === toRef && fromFloor === toFloor) throw new Error('目的地與目前位置相同。');
  const source = from.floors.find(floor => floor.f === fromFloor);
  if (!source?.units.includes(unit)) throw new Error('找不到來源單位，請重新選擇。');
  let target = to.floors.find(floor => floor.f === toFloor);
  if (target?.units.includes(unit)) throw new Error('目的地已有同名單位，請先確認是否重複。');
  source.units = source.units.filter(value => value !== unit);
  if (!source.units.length) from.floors = from.floors.filter(floor => floor !== source);
  if (!target) { target = { f: toFloor.trim(), units: [] }; to.floors.push(target); }
  target.units.push(unit);
  let services = 0;
  for (const service of bundle.services.services) {
    if (service.ref === fromRef && service.floor === fromFloor && service.unit === unit) { service.ref = toRef; service.floor = toFloor; services++; }
  }
  let facilities = 0;
  const sourceBuilding = from.kind === 'building_section' ? from.buildingRef : from.ref;
  const targetBuilding = to.kind === 'building_section' ? to.buildingRef : to.ref;
  for (const facility of bundle.directory.facilities) {
    const location = facility.location;
    if (facility.name !== unit || location.floor !== fromFloor || location.buildingRef !== sourceBuilding) continue;
    // 整棟位置不能假定屬於來源子區；只搬移有明確對應的設施。
    if ((from.kind === 'building_section' ? from.ref : undefined) !== location.sectionRef) continue;
    location.buildingRef = targetBuilding;
    if (to.kind === 'building_section') location.sectionRef = to.ref; else delete location.sectionRef;
    location.floor = toFloor;
    delete location.roomCode;
    facility.near = `${label(to, bundle.directory)}${to.kind === 'building_section' ? ` ${to.sectionCode} 區` : ''} ${toFloor}`;
    facilities++;
  }
  return { services, facilities };
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.map(formatValue).join('\n') : '（空）';
  if (typeof value === 'object') {
    const row = value as Record<string, unknown>;
    if ('f' in row && 'units' in row) return `${row.f}：${(row.units as string[]).join('、')}`;
    return Object.entries(row).map(([key, val]) => `${fieldNames[key] || key}：${formatValue(val)}`).join('\n');
  }
  return String(value);
}
export const fieldNames: Record<string, string> = { name: '名稱', code: '來源代碼', cat: '分類', floors: '樓層與單位', keywords: '搜尋關鍵字', location: '位置歸屬', near: '位置說明', type: '設施類型', buildingRef: '所屬大樓', sectionRef: '所屬分區', sectionCode: '分區代碼', services: '業務詞對應', ref: '穩定識別碼', floor: '樓層', unit: '單位', roomCode: '房間代碼', environment: '室內外', campus: '校區', kind: '物件類型',
  hours: '營業時間', source: '資料來源', nameEn: '英文名稱', basis: '英文名依據', confidence: '可信度', image: '圖檔路徑', alt: '替代文字', credit: '拍攝者／出處', license: '授權',
  time: '時間', line: '班別', to: '目的地', via: '經由', note: '備註', title: '標題', term: '學期', version: '版本', sourceFile: '來源檔', sourceUpdated: '公告更新日', transcribed: '轉錄／核對日期', notes: '附註', semester: '開課學期', printed: '列印日期' };
