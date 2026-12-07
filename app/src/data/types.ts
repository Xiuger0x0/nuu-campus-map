export type Category = 'all' | 'dining' | 'teaching' | 'admin' | 'service';
export type BuildingCategory = 'teaching' | 'admin' | 'dining' | 'dorm' | 'service' | 'research' | 'culture';
export type FacilityType =
  'aed' | 'store' | 'health' | 'nursing' | 'atm' | 'dining' | 'cafe' | 'bus' | 'bookstore' | 'parking';
// cat 為選填的「樓層使用屬性」；未填＝繼承所屬建物/分區的主分類，僅在特定樓層與整棟不同時覆寫（如行政大樓中的教學樓層）。
export type Floor = { f: string; units: string[]; cat?: BuildingCategory; sectionRef?: string; sectionCode?: string };
type SpatialRecord = {
  ref: string;
  campus: 'bajia' | 'erping';
  code: string;
  cat: BuildingCategory;
  floors: Floor[];
  keywords: string[];
};
export type Building = SpatialRecord & { kind: 'building'; name: string };
export type BuildingSection = SpatialRecord & {
  kind: 'building_section';
  name: string | null;
  buildingRef: string;
  sectionCode: string;
};
export type FacilityLocation = {
  environment: 'indoor' | 'outdoor' | 'unknown';
  buildingRef?: string;
  sectionRef?: string;
  floor?: string;
  roomCode?: string;
};
export type Facility = {
  ref: string;
  campus: 'bajia' | 'erping';
  type: FacilityType;
  name: string;
  near: string;
  keywords: string[];
  location: FacilityLocation;
  hours?: string;
  source?: string;
};
export type DirectoryData = {
  schemaVersion: 2;
  buildings: Building[];
  sections: BuildingSection[];
  facilities: Facility[];
  meta?: unknown;
  unitNamesEn?: Record<string, string>;
};
export type AdminService = { ref: string; unit: string; floor: string; keywords: string[] };
export type POI = {
  ref: string;
  campus: 'bajia' | 'erping';
  kind: 'building' | 'building_section' | 'facility';
  name: string;
  code?: string;
  buildingRef?: string;
  sectionCode?: string;
  childRefs: string[];
  location?: FacilityLocation;
  cat: BuildingCategory;
  categories: Exclude<Category, 'all'>[];
  floors: Floor[];
  keywords: string[];
  near?: string;
  type?: FacilityType;
  geometryId?: string;
  // 校方公布的英文名（data/names-en.json）；college＝所屬學院名，非館名，顯示時要帶代碼
  nameEn?: string;
  nameEnBasis?: 'college' | 'place';
  // 設施的營業時間與來源網址（官方公告，可能變動）
  hours?: string;
  source?: string;
};
export type SearchResult = {
  poi: POI;
  score: number;
  matchedFloors: Floor[];
  keywordMatch: boolean;
  matchedServices: AdminService[];
};
export type Point = [number, number];
export type BindingStatus = 'provisional' | 'confirmed';
export type MapFeature = {
  id: string;
  name: string;
  kind: 'boundary' | 'building' | 'road' | 'water' | 'parking' | 'leisure';
  shape: 'line' | 'polygon';
  points: Point[];
  ref?: string;
  refStatus?: BindingStatus;
  levels?: number;
  levelSource?: 'osm' | 'binding';
};
export type MapPoint = { ref: string; purpose: 'entrance' | 'service'; point: Point; status: BindingStatus };
export type ReferenceMap = {
  status: 'bootstrap';
  attribution: string;
  bounds: [number, number, number, number];
  features: MapFeature[];
  points: MapPoint[];
  missingRefs: number;
};
// 幾何綁定與座標疊加正本（data/bindings.json）：OSM way ↔ ref:nuu 綁定與服務點座標。
export type Binding = {
  osmId: string;
  ref: string;
  levels?: number | null;
  status: BindingStatus;
  source: string;
  note?: string;
  updatedAt?: string;
};
export type BindingPoint = {
  ref: string;
  purpose: 'entrance' | 'service';
  lng: number;
  lat: number;
  status: BindingStatus;
  source: string;
  note?: string;
  updatedAt?: string;
};
export type BindingsData = { schemaVersion: 1; note?: string; bindings: Binding[]; points: BindingPoint[] };

/**
 * 熱區狀態：draft＝草稿位置；confirmed＝維護者在工作台確認「插畫上這個位置對應到正確的建築／設施」，
 * 附確認日期 confirmedAt（YYYY-MM-DD）。這是插畫上的對應，不是經緯度或測量定位；移動後自動回到 draft。
 */
export type HotspotStatus = 'draft' | 'confirmed';
// 插畫的正規化圖片座標，不是經緯度、入口或真實幾何。
export type IllustrationAnchor = {
  ref: string;
  x: number;
  y: number;
  status: HotspotStatus;
  confirmedAt?: string;
  source: 'illustration-layout';
  note?: string;
};
// 非建築地標（校門、圓環）：只供到校定位參考，不可點選、不進搜尋；evidence 為校方來源網址。nameEn 只填校方用過的英文，沒有就沿用中文。
export type IllustrationLandmark = {
  id: string;
  name: string;
  nameEn?: string;
  kind: 'gate' | 'roundabout';
  x: number;
  y: number;
  status: HotspotStatus;
  confirmedAt?: string;
  source: 'illustration-layout';
  note: string;
  evidence: string[];
};
export type CampusIllustration = {
  schemaVersion: 1;
  /** concept＝概念稿／草稿底圖；final＝使用者認定的定稿底圖（release 閘門要求 final） */
  status: 'concept' | 'final';
  image: string;
  width: number;
  height: number;
  bounds?: [number, number, number, number];
  boundsNote?: string;
  note: string;
  anchors: IllustrationAnchor[];
  landmarks?: IllustrationLandmark[];
  provenance: { promptFile: string };
};
