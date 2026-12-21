// 純函式地圖標記排版引擎：取消誤導性建築群組合併，改採「中心區域優先展開、推擠過重自動降噪為 ICON」；
// 拖曳平移時，進入中心視區的建築自動展開完整氣泡，外圍推擠處則收斂為精簡單位圖示，所有資訊皆不消失。
import type { CampusIllustration, Category, POI, SearchResult } from '../data/types';
import { displayName } from '../data/dataProvider';
import { enMapBubbleLabel } from '../data/bilingual';
import { facilityGroups, facilityName } from './facilityIcons';
import type { IconGroup } from './facilityIcons';
import { matchesMapFilter } from './mapFilter';
import type { MapFilter } from './mapFilter';

export type Box = [number, number, number, number];
export type LayoutItem = { key: string; x: number; y: number; text: string };
export type IconSpot = {
  group: IconGroup;
  x: number;
  y: number;
  compact: boolean;
  /** 所屬建築（或自有熱區）原點座標（圖片座標） */
  hostX: number;
  hostY: number;
  /** 相對於原點之本地標記偏移（markerScale 單位），縮放時自動等比維持間距、重排時平滑移位 */
  offsetX: number;
  offsetY: number;
};
export type LayoutLens = { x: number; y: number; r: number };

export const NL = String.fromCharCode(10); // 多行標籤的分隔字元
export const FONT = 14;
export const LINE = 28;
export const ICON = 24;
export const ICON_GAP = 4;
export const LM_FONT = 12;
export const LM_LINE = 24;
export const PIN_SIZE = 24; // 降噪建築圓形 ICON 直徑
export const PIN_H = PIN_SIZE;
const MULTI_FONT = 13;
const MULTI_STEP = 17;
const CENTER_RADIUS = 0.52;        // 桌機：視窗短邊半徑 52% 內為中心展開區
const MOBILE_FILTER_MAX = 4;       // 手機：使用者主動點擊篩選時最多展開 4 棟，其餘以高亮 ICON 顯示
const OUTER_PAD = 6;               // 桌機非中心區氣泡的額外留白，推擠即降噪
const CORE_R = PIN_SIZE / 2 + 3;   // 鄰近建築核心區半徑，避免外圍氣泡硬壓他棟原點
const MAJOR_FACILITIES = new Set(['bus', 'dining', 'cafe']);

export const boxesOverlap = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export const isMultiLine = (text: string) => text.includes(NL);

export function labelWidth(text: string, withIcon = false): number {
  const f = isMultiLine(text) ? MULTI_FONT : FONT;
  const maxLine = Math.max(...text.split(NL).map(line => [...line].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? f * 0.6 : f), 0)));
  return maxLine + (isMultiLine(text) ? 20 : 22) + (withIcon ? 18 : 0);
}

export function labelHeight(text: string): number {
  return isMultiLine(text) ? 6 + MULTI_STEP * text.split(NL).length : LINE;
}

export function pinWidth(text = '', withIcon = false): number {
  if (!text) return PIN_SIZE;
  return [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? 11 * 0.62 : 11), 0) + (withIcon ? 26 : 12);
}

export function landmarkWidth(text: string): number {
  return [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? LM_FONT * 0.6 : LM_FONT), 0) + 30;
}

export type MarkerLayoutInput = {
  illustration: CampusIllustration;
  results: SearchResult[];
  layers: Exclude<Category, 'all'>[];
  focusRef: string | null;
  selectedRef: string | null;
  hereRef: string | null;
  layoutScale: number;
  editing: boolean;
  minorFacilities: boolean;
  language: string;
  t: (zh: string, en: string) => string;
  /** 當前可視區中心與短邊半徑（圖片座標）；用於判定中心展開區與外圍推擠降噪 */
  lens?: LayoutLens;
  /** 地圖快速聚焦篩選；命中項目優先展開完整氣泡 */
  mapFilter?: MapFilter;
  /** 手機窄屏模式：一律優先以精簡單位 ICON 呈現，僅在使用者點選或主動篩選時展開氣泡 */
  mobile?: boolean;
};

export function computeMarkerLayout({
  illustration,
  results,
  layers,
  focusRef,
  selectedRef,
  hereRef,
  layoutScale: L,
  editing,
  minorFacilities,
  language,
  t,
  lens,
  mapFilter = 'all',
  mobile = false,
}: MarkerLayoutInput) {
  const w = illustration.width;
  const h = illustration.height;
  const resultByRef = new Map<string, POI>(results.map(r => [r.poi.ref, r.poi]));

  // 文字氣泡與建築 ICON 對應名錄建築；設施走設施圖示層
  const visible = illustration.anchors.filter(a => {
    const poi = resultByRef.get(a.ref);
    return !!poi && poi.kind !== 'facility' && poi.categories.some(cat => layers.includes(cat));
  });

  const nameOf = (ref: string) => resultByRef.get(ref)!;
  const baseName = (ref: string) => nameOf(ref).name.split('／')[0];
  const unitsOf = (ref: string, kind: '系' | '所') =>
    [...new Set(nameOf(ref).floors.flatMap(f => f.units).filter(u => u.endsWith(`（${kind}辦）`)).map(u => u.replace(/（[系所]辦）$/, '')))];

  // 名稱是「某某學院」的建築：一個氣泡只標代表學系（沒有系才用所名，都沒有則沿用學院名）；
  // 英文模式同步改用對應學系／館別精簡標籤，不再將學院建築退化成純代碼，也不讓無官譯館舍回退成中文。
  const labelOf = (ref: string) => {
    const poi = nameOf(ref);
    if (language === 'en') {
      const bubble = enMapBubbleLabel(ref);
      if (bubble) return bubble;
      if (poi.nameEn) return displayName(poi, 'en');
    }
    if (poi.name.includes('／')) return poi.name.split('／').join(NL);
    const short = baseName(ref).replace(/（[^）]*）$/, '');
    if (short !== baseName(ref) && !illustration.anchors.some(a => {
      if (a.ref === ref) return false;
      const other = resultByRef.get(a.ref);
      return !!other && other.name.split('／')[0].replace(/（[^）]*）$/, '') === short;
    })) return short;
    if (!/學院$/.test(baseName(ref))) return baseName(ref);
    const depts = unitsOf(ref, '系');
    const institutes = unitsOf(ref, '所');
    return depts[0] ?? institutes[0] ?? baseName(ref);
  };

  const badgeOf = (ref: string, text: string) => {
    const code = nameOf(ref).code;
    return code && code !== text ? code : '';
  };

  const boxAt = (x: number, y: number, text: string, sc: number, pad = 0): Box => {
    const bw = (labelWidth(text, true) + pad * 2) * sc;
    const bh = (labelHeight(text) + pad * 2) * sc;
    return [x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2];
  };

  // 1) 每棟建築獨立配置（不合併假群組）：
  //    - 桌機：選取／篩選／中心視區優先展開，外圍推擠降噪為圓形單位 ICON
  //    - 手機（mobile=true）：不設自動注目區，全圖預設以精簡單位 ICON 呈現，由使用者自行點選（focusRef）或篩選時才展開
  const placed: Box[] = [];
  const shown = new Set<string>();
  const offsetOf = new Map<string, [number, number]>();
  const pins: LayoutItem[] = [];

  const items: LayoutItem[] = visible.map(a => ({
    key: a.ref,
    x: a.x * w,
    y: a.y * h,
    text: labelOf(a.ref),
  }));

  const distNorm = (x: number, y: number) =>
    lens && lens.r > 0 ? Math.hypot(x - lens.x, y - lens.y) / lens.r : 0;

  const isInCenter = (it: LayoutItem) => !lens || distNorm(it.x, it.y) <= CENTER_RADIUS;
  const isFilterHit = (it: LayoutItem) => mapFilter !== 'all' && matchesMapFilter(nameOf(it.key), mapFilter);

  const catRank = (ref: string) => {
    const cat = nameOf(ref).cat;
    return cat === 'admin' ? 0 : cat === 'dorm' ? 2 : 1;
  };

  const tier = (it: LayoutItem) => {
    if (it.key === focusRef) return 0;
    if (isFilterHit(it)) return 1;
    if (isInCenter(it)) return 2;
    return 3;
  };

  const sortedItems = [...items].sort((p, q) => {
    const tp = tier(p);
    const tq = tier(q);
    if (tp !== tq) return tp - tq;
    const dp = distNorm(p.x, p.y);
    const dq = distNorm(q.x, q.y);
    if (Math.abs(dp - dq) > 0.02) return dp - dq;
    return catRank(p.key) - catRank(q.key);
  });

  // 鄰棟核心盒：非中心區的建築若展開後會壓到鄰棟原點，代表推擠過重，直接降噪成 ICON
  const coreBox = (it: LayoutItem): Box => {
    const r = CORE_R * L;
    return [it.x - r, it.y - r, it.x + r, it.y + r];
  };
  const crowdsNeighbor = (it: LayoutItem, box: Box) =>
    items.some(other => other.key !== it.key && boxesOverlap(box, coreBox(other)));

  let mobileFilterShown = 0;

  for (const it of sortedItems) {
    if (editing || it.key === focusRef) {
      placed.push(boxAt(it.x, it.y, it.text, L));
      shown.add(it.key);
      continue;
    }

    const filterHit = isFilterHit(it);
    const inCenter = isInCenter(it);

    if (mobile) {
      // 手機純 ICON 優先：不設自動注目區；除使用者點選（focusRef）或主動快捷篩選命中外，一律維持精簡 ICON
      const allowFilterExpand = filterHit && mobileFilterShown < MOBILE_FILTER_MAX;
      if (!allowFilterExpand) {
        pins.push(it);
        continue;
      }
      const step = labelHeight(it.text) + 4;
      const mobileCandidates: [number, number][] = [[0, 0], [0, -step], [0, step]];
      const fit = mobileCandidates.find(([dx, dy]) => !placed.some(q => boxesOverlap(boxAt(it.x + dx * L, it.y + dy * L, it.text, L, 2), q)));
      if (!fit) {
        pins.push(it);
        continue;
      }
      const [dx, dy] = fit;
      placed.push(boxAt(it.x + dx * L, it.y + dy * L, it.text, L, 2));
      if (dx || dy) offsetOf.set(it.key, [dx, dy]);
      shown.add(it.key);
      mobileFilterShown += 1;
      continue;
    }

    const centered = inCenter || filterHit;
    if (!centered) {
      // 桌機非中心區：只有原位留白充足且不壓到鄰棟核心時才維持展開，否則降噪為 ICON
      const naturalBox = boxAt(it.x, it.y, it.text, L, OUTER_PAD);
      if (placed.some(q => boxesOverlap(naturalBox, q)) || crowdsNeighbor(it, naturalBox)) {
        pins.push(it);
        continue;
      }
      placed.push(boxAt(it.x, it.y, it.text, L));
      shown.add(it.key);
      continue;
    }

    // 桌機中心展開區：優先原位展開，必要時以四向短移位散開；若推擠過重無法自然散開則降噪為 ICON
    const step = labelHeight(it.text) + 4;
    const candidates: [number, number][] = [
      [0, 0],
      [0, -step],
      [0, step],
      [step, 0],
      [-step, 0],
    ];
    const fit = candidates.find(([dx, dy]) => !placed.some(q => boxesOverlap(boxAt(it.x + dx * L, it.y + dy * L, it.text, L), q)));
    if (!fit) {
      pins.push(it);
      continue;
    }
    const [dx, dy] = fit;
    placed.push(boxAt(it.x + dx * L, it.y + dy * L, it.text, L));
    if (dx || dy) offsetOf.set(it.key, [dx, dy]);
    shown.add(it.key);
  }

  // 降噪圓形 ICON 佔位登錄，供設施與地標避讓計算
  const halfPin = PIN_SIZE / 2 * L;
  for (const it of pins) {
    placed.push([it.x - halfPin, it.y - halfPin, it.x + halfPin, it.y + halfPin]);
  }

  // 2) 設施圖示列排版：所有已定位設施常駐顯示、永不消失；低倍率時次級設施以精簡微縮 ICON 呈現（compact: true）
  const inFocus = (p: POI) => p.ref === selectedRef || p.ref === hereRef || (!!focusRef && (p.location?.buildingRef === focusRef || p.buildingRef === focusRef));
  const groups = facilityGroups(
    illustration,
    results
      .filter(r => r.poi.kind === 'facility' && r.poi.categories.some(c => layers.includes(c)))
      .map(r => r.poi),
  );
  const isCompactIcon = (g: IconGroup) => !minorFacilities && !MAJOR_FACILITIES.has(g.kind) && !g.pois.some(inFocus);
  const expandedPoi = (g: IconGroup) => g.pois.find(p => p.ref === selectedRef);
  const itemWidth = (g: IconGroup) => {
    const p = expandedPoi(g);
    return p ? ICON + 6 + labelWidth(facilityName(p, displayName(p, language))) - 10 : isCompactIcon(g) ? ICON * 0.84 : ICON;
  };
  const iconSpots: IconSpot[] = [];
  for (const hostRef of [...new Set(groups.map(g => g.key.startsWith('own:') ? g.key : g.anchorRef))]) {
    const row = groups.filter(g => (g.key.startsWith('own:') ? g.key : g.anchorRef) === hostRef);
    const rowW = (row.reduce((sum, g) => sum + itemWidth(g), 0) + ICON_GAP * (row.length - 1)) * L;
    const cx = row[0].x * w;
    const cy = row[0].y * h;
    const hostExpanded = shown.has(row[0].anchorRef);
    const hostW = !row[0].ownAnchor && resultByRef.has(row[0].anchorRef)
      ? (hostExpanded ? labelWidth(labelOf(row[0].anchorRef), true) : PIN_SIZE)
      : 0;
    const hostH = hostExpanded ? LINE : PIN_SIZE;
    const half = ICON / 2 * L;
    const options: [number, number][] = row[0].ownAnchor
      ? [[cx - rowW / 2, cy]]
      : [[cx + (hostW / 2 + 6) * L, cy], [cx - (hostW / 2 + 6) * L - rowW, cy], [cx - rowW / 2, cy + (hostH / 2 + ICON / 2 + 4) * L]];
    const [startX, y] = options.find(([x0, y0]) => !placed.some(q => boxesOverlap([x0, y0 - half, x0 + rowW, y0 + half], q))) ?? options[0];
    placed.push([startX, y - half, startX + rowW, y + half]);
    let x = startX;
    for (const g of row) {
      const gw = itemWidth(g) * L;
      const spotX = x + gw / 2;
      iconSpots.push({
        group: g,
        x: spotX,
        y,
        compact: isCompactIcon(g),
        hostX: cx,
        hostY: cy,
        offsetX: L > 0 ? (spotX - cx) / L : 0,
        offsetY: L > 0 ? (y - cy) / L : 0,
      });
      x += gw + ICON_GAP * L;
    }
  }

  // 3) 地標避讓：永不消失；手機上維持精簡地標圓點，避免無預警跳出長字條
  const landmarkName = (l: { name: string; nameEn?: string }) => t(l.name, l.nameEn ?? l.name);
  const shownLandmarks = new Set<string>();
  const compactLandmarks = new Set<string>();
  const landmarkOffsets = new Map<string, [number, number]>();
  for (const l of illustration.landmarks ?? []) {
    const lw = landmarkWidth(landmarkName(l));
    const lh = LM_LINE;
    const cx = l.x * w;
    const cy = l.y * h;
    if (mobile && !editing) {
      const dotR = 8 * L;
      placed.push([cx - dotR, cy - dotR, cx + dotR, cy + dotR]);
      compactLandmarks.add(l.id);
      shownLandmarks.add(l.id);
      continue;
    }
    const step = lh + 4;
    const candidates: [number, number][] = editing
      ? [[0, 0]]
      : [[0, 0], [0, -step], [0, step], [step, 0], [-step, 0]];
    const fit = candidates.find(([dx, dy]) => {
      const x = cx + dx * L;
      const y = cy + dy * L;
      const box: Box = [x - lw / 2 * L, y - lh / 2 * L, x + lw / 2 * L, y + lh / 2 * L];
      return !placed.some(q => boxesOverlap(box, q));
    });
    const [dx, dy] = fit ?? [0, 0];
    const x = cx + dx * L;
    const y = cy + dy * L;
    placed.push([x - lw / 2 * L, y - lh / 2 * L, x + lw / 2 * L, y + lh / 2 * L]);
    if (dx || dy) landmarkOffsets.set(l.id, [dx, dy]);
    shownLandmarks.add(l.id);
  }

  return {
    visible,
    nameOf,
    labelOf,
    badgeOf,
    textOf: labelOf,
    shown,
    offsetOf,
    pins,
    iconSpots,
    expandedPoi,
    itemWidth,
    landmarkName,
    shownLandmarks,
    compactLandmarks,
    landmarkOffsets,
  };
}
