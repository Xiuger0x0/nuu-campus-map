import type { POI } from '../data/types';
import type { ListGroup } from '../data/listGroups';
import type { MapIconKind } from './MapIcon';
import type { IconGroup } from './facilityIcons';

export type MapFilter = 'all' | 'admin' | 'teaching' | 'dining' | 'transit_safety';

export type MapFilterOption = {
  id: MapFilter;
  icon: MapIconKind;
  name: string;
  nameEn: string;
};

/** 地圖快捷聚焦篩選（不隱藏其他氣泡，以聚光燈方式突顯吻合建築與設施）。 */
export const MAP_FILTERS: readonly MapFilterOption[] = [
  { id: 'all', icon: 'all', name: '全部', nameEn: 'All' },
  { id: 'admin', icon: 'admin', name: '行政', nameEn: 'Offices' },
  { id: 'teaching', icon: 'teaching', name: '教學', nameEn: 'Teaching' },
  { id: 'dining', icon: 'dining', name: '餐飲・生活', nameEn: 'Food & shops' },
  { id: 'transit_safety', icon: 'transit', name: '交通・急救', nameEn: 'Transit & safety' },
];

/** 清單分類切換至地圖模式時的語意對應（「其他」涵蓋多類故歸回全部，不留隱藏篩選）。 */
export function listCatToMapFilter(cat: ListGroup | 'all'): MapFilter {
  if (cat === 'admin' || cat === 'teaching' || cat === 'dining') return cat;
  return 'all';
}

/** 地圖快捷聚焦切換至清單模式時的語意對應。 */
export function mapFilterToListCat(filter: MapFilter): ListGroup | 'all' {
  if (filter === 'admin' || filter === 'teaching' || filter === 'dining') return filter;
  if (filter === 'transit_safety') return 'other';
  return 'all';
}

const DINING_FACILITY_TYPES = new Set(['dining', 'cafe', 'store', 'bookstore', 'atm', 'mail']);
const TRANSIT_SAFETY_TYPES = new Set(['bus', 'bike', 'parking', 'aed', 'health', 'nursing']);

export function matchesMapFilter(poi: Pick<POI, 'kind' | 'cat' | 'categories' | 'type'>, filter: MapFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'admin') return poi.kind !== 'facility' && (poi.cat === 'admin' || poi.categories.includes('admin'));
  if (filter === 'teaching') return poi.kind !== 'facility' && (poi.cat === 'teaching' || poi.categories.includes('teaching'));
  if (filter === 'dining') {
    if (poi.kind === 'facility') return !!poi.type && DINING_FACILITY_TYPES.has(poi.type);
    return poi.cat === 'dining';
  }
  if (filter === 'transit_safety') {
    return poi.kind === 'facility' && !!poi.type && TRANSIT_SAFETY_TYPES.has(poi.type);
  }
  return true;
}

export function facilityGroupMatchesFilter(group: Pick<IconGroup, 'pois'>, filter: MapFilter): boolean {
  if (filter === 'all') return true;
  return group.pois.some(p => matchesMapFilter(p, filter));
}

const FACILITY_DETAIL_ORDER = ['aed', 'health', 'dining', 'cafe', 'store', 'atm', 'mail', 'bookstore', 'nursing', 'sport', 'bus', 'bike', 'parking'];

/** 列出歸屬於指定建築（含其分區）的館內／附屬設施，依實用優先序排列。 */
export function facilitiesOfBuilding(building: Pick<POI, 'ref' | 'kind' | 'childRefs'>, pois: readonly POI[]): POI[] {
  if (building.kind === 'facility') return [];
  const refs = new Set([building.ref, ...building.childRefs]);
  return pois
    .filter(p => p.kind === 'facility' && (refs.has(p.buildingRef ?? '') || refs.has(p.location?.buildingRef ?? '')))
    .sort((a, b) => {
      const ia = a.type ? FACILITY_DETAIL_ORDER.indexOf(a.type) : 99;
      const ib = b.type ? FACILITY_DETAIL_ORDER.indexOf(b.type) : 99;
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
}
