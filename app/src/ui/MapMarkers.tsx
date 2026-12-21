import { useEffect, useState } from 'react';
import type { FocusEvent, KeyboardEvent, PointerEvent, ReactElement } from 'react';
import './markers.css';
import type { CampusIllustration, Category, SearchResult } from '../data/types';
import { useLanguage } from './i18n';
import { displayName } from '../data/dataProvider';
import { enHours } from '../data/bilingual';
import { IconGlyph, iconLabel, facilityName } from './facilityIcons';
import { UnitGlyph, unitIconForPoi } from './unitIcons';
import type { UnitIconKind } from './unitIcons';
import { facilityGroupMatchesFilter, matchesMapFilter } from './mapFilter';
import type { MapFilter } from './mapFilter';
import {
  computeMarkerLayout,
  FONT,
  ICON,
  ICON_GAP,
  isMultiLine,
  labelHeight,
  labelWidth,
  landmarkWidth,
  LINE,
  LM_FONT,
  LM_LINE,
  NL,
  PIN_SIZE,
} from './markerLayout';
import type { LayoutLens } from './markerLayout';

export { FONT, LINE, ICON, ICON_GAP, LM_FONT, LM_LINE };

/**
 * 以純 SVG 繪製建築名稱氣泡（取代 foreignObject + position:relative，徹底避免 iOS Safari / WebKit
 * 在帶 transform 的 SVG 群組內將選中氣泡錯位或隱藏的問題）。
 */
function AnchorBubble({ label, unitKind, badge, lw, lh }: {
  label: string;
  unitKind: UnitIconKind | null;
  badge: string;
  lw: number;
  lh: number;
}) {
  const lines = label.split(NL);
  const multi = lines.length > 1;
  const fontSize = multi ? 13 : FONT;
  const lineStep = 17;
  const maxLineW = Math.max(
    ...lines.map(line => [...line].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? fontSize * 0.6 : fontSize), 0)),
  );
  const iconSize = 13;
  const iconGap = 5;
  const contentW = (unitKind ? iconSize + iconGap : 0) + maxLineW;
  const iconX = -contentW / 2;
  const textX = unitKind ? (iconSize + iconGap) / 2 : 0;
  const badgeW = badge ? Math.max(20, [...badge].length * 6.5 + 9) : 0;

  return (
    <g className="anchor-bubble" pointerEvents="none">
      <rect className="anchor-pill" x={-lw / 2} y={-lh / 2} width={lw} height={lh} rx={multi ? 10 : 12} />
      {unitKind && (
        <g className={`anchor-unit-icon is-${unitKind}`} transform={`translate(${iconX}, -6.5) scale(0.8125)`}>
          <UnitGlyph kind={unitKind} />
        </g>
      )}
      {lines.map((line, i) => {
        const cy = multi ? -((lines.length - 1) * lineStep) / 2 + i * lineStep : 0;
        return (
          <text
            key={i}
            className="anchor-text"
            x={textX}
            y={cy + (multi ? 4.4 : 4.8)}
            textAnchor="middle"
            fontSize={fontSize}
          >
            {line}
          </text>
        );
      })}
      {badge && (
        <g className="anchor-badge" transform={`translate(${lw / 2 - badgeW / 2 + 5}, ${-lh / 2 - 1})`} aria-hidden="true">
          <rect className="anchor-badge-bg" x={-badgeW / 2} y={-7.5} width={badgeW} height={15} rx={7.5} />
          <text className="anchor-badge-text" x={0} y={3.4} textAnchor="middle" fontSize={10}>{badge}</text>
        </g>
      )}
    </g>
  );
}

/**
 * 插畫上的標記（建築氣泡／降噪建築 ICON、設施圖示、地標）：SVG 呈現層。
 * 不再把多棟建築合併成假群組；外圍推擠過重處降噪縮小成圓形單位 ICON，
 * 拖曳進入中心區域或滑鼠懸停／聚焦即展開完整名稱，點擊直接選取該建築。
 */
export type MarkerEditing = {
  selectedKey: string;                                   // a:<ref> 或 l:<id>
  onGrab: (key: string, event: PointerEvent<SVGGElement>, visualPos?: [number, number]) => void;
  onKey: (key: string, event: KeyboardEvent<SVGGElement>, visualPos?: [number, number]) => void;
};

type Props = {
  illustration: CampusIllustration;
  results: SearchResult[];
  layers: Exclude<Category, 'all'>[];
  focusRef: string | null;
  selectedRef: string | null;
  markerScale: number;
  hitSide: number;
  onSelect?: (ref: string) => void;
  editing?: MarkerEditing;
  boardingRefs?: ReadonlySet<string>;
  /** false：次級設施（ATM、停車場、超商…）以精簡微縮 ICON 常駐呈現；true：完整尺寸呈現 */
  minorFacilities?: boolean;
  /** false：建築氣泡的棟別代碼角標平常隱藏，滑過、聚焦或選取時才出現 */
  showCodes?: boolean;
  /** 中央注目：即時可視區中心與半徑（供離中心略微縮放用） */
  lens?: { x: number; y: number; r: number; px: number };
  /** 排版用的穩定視區中心與半徑（拖曳時分步更新，讓建築隨平移順暢展開／降噪） */
  layoutLens?: LayoutLens;
  /** 排版用的倍率（縮放停下來後才更新），避免捏合、滾輪縮放途中氣泡一直重排；繪製仍用 markerScale */
  layoutScale?: number;
  hereRef?: string | null;
  /** 地圖快捷聚焦篩選（不隱藏氣泡，以聚光燈突顯符合項目） */
  mapFilter?: MapFilter;
  /** 手機窄屏模式：優先顯示精簡 ICON，互動時展開完整氣泡 */
  mobile?: boolean;
  /** 點擊地圖空白處時計數遞增，用來收合已點開的精簡地標名稱 */
  bgTapSeq?: number;
};

type LayerItem = {
  key: string;
  layer: number; // 0: 一般（依面積大→小繪製，讓小的在前）, 1: 懸停／聚焦或符合篩選, 2: 選取中
  area: number;
  node: ReactElement;
};

export function MapMarkers({
  illustration,
  results,
  layers,
  focusRef,
  selectedRef,
  markerScale,
  hitSide,
  onSelect = () => {},
  editing,
  boardingRefs,
  hereRef = null,
  minorFacilities = true,
  showCodes = true,
  lens,
  layoutLens,
  layoutScale,
  mapFilter = 'all',
  mobile = false,
  bgTapSeq = 0,
}: Props) {
  const { t, language } = useLanguage();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [openLandmarkId, setOpenLandmarkId] = useState<string | null>(null);
  useEffect(() => {
    setOpenLandmarkId(null);
  }, [selectedRef, bgTapSeq, illustration.image]);

  const w = illustration.width;
  const h = illustration.height;
  const here = hereRef ? illustration.anchors.find(a => a.ref === hereRef) : undefined;
  const hereText = t('你在這裡', 'You are here');
  const hereW = [...hereText].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? 13 * 0.6 : 13), 0) + 22;

  const {
    visible,
    nameOf,
    badgeOf,
    textOf,
    shown,
    offsetOf,
    iconSpots,
    expandedPoi,
    itemWidth,
    landmarkName,
    shownLandmarks,
    compactLandmarks,
    landmarkOffsets,
  } = computeMarkerLayout({
    illustration,
    results,
    layers,
    focusRef,
    selectedRef,
    hereRef,
    layoutScale: layoutScale ?? markerScale,
    editing: !!editing,
    minorFacilities,
    language,
    t,
    lens: layoutLens ?? lens,
    mapFilter,
    mobile,
  });

  // 工作台：拖曳與鍵盤；前台所有標記均常駐顯示
  const edit = (key: string, hidden: boolean, visualPos?: [number, number]) => editing ? {
    'data-key': key,
    className: `${editing.selectedKey === key ? ' is-editing' : ''}${hidden ? ' is-hidden-preview' : ''}`,
    onPointerDown: (e: PointerEvent<SVGGElement>) => editing.onGrab(key, e, visualPos),
    onKeyDown: (e: KeyboardEvent<SVGGElement>) => editing.onKey(key, e, visualPos),
  } : null;

  // 點擊判定與視覺層級一致：
  // 1) 點在實際可見氣泡／圖示內 → 取最高層級、面積最小（視覺上最前面）者；
  // 2) 點在外圍 44px 觸控緩衝區 → 取中心距離最近者。
  type Target = { key: string; x: number; y: number; vw: number; vh: number; hw: number; hh: number; layer: number; area: number; act: () => void };
  const targets: Target[] = [];
  const resolveClick = (event: React.MouseEvent<SVGGElement>) => {
    if (editing || event.detail === 0) return;
    const svg = event.currentTarget.ownerSVGElement;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return;
    const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    const hits = targets.filter(tg => Math.abs(pt.x - tg.x) <= tg.hw && Math.abs(pt.y - tg.y) <= tg.hh);
    if (hits.length < 2) return;
    const direct = hits.filter(tg => Math.abs(pt.x - tg.x) <= tg.vw && Math.abs(pt.y - tg.y) <= tg.vh);
    const best = direct.length
      ? direct.reduce((a, b) => (b.layer !== a.layer ? (b.layer > a.layer ? b : a) : b.area < a.area ? b : a))
      : hits.reduce((a, b) => Math.hypot(pt.x - a.x, pt.y - a.y) <= Math.hypot(pt.x - b.x, pt.y - b.y) ? a : b);
    const clicked = (event.target as Element).closest('[data-target]')?.getAttribute('data-target');
    if (clicked === best.key) return;
    event.preventDefault();
    event.stopPropagation();
    best.act();
  };

  const renderLeader = (ox: number, oy: number, hasOffset: boolean, cls = 'anchor') => (
    <g className={`${cls}-leader-wrap${hasOffset ? ' is-shown' : ''}`} pointerEvents="none">
      <line className={`${cls}-leader`} x1={0} y1={0} x2={ox} y2={oy} />
      <circle className={`${cls}-origin`} r={3} />
    </g>
  );
  const shiftStyle = (ox: number, oy: number) => ({ transform: `translate(${ox}px, ${oy}px)` });

  const hoverBind = (targetKey: string) => editing ? {} : {
    onPointerEnter: (e: PointerEvent<SVGGElement>) => { if (e.pointerType === 'mouse') setHoveredKey(targetKey); },
    onPointerLeave: (e: PointerEvent<SVGGElement>) => { if (e.pointerType === 'mouse') setHoveredKey(curr => curr === targetKey ? null : curr); },
    // 只在鍵盤聚焦（:focus-visible）時展開預覽，避免手機觸控點擊在 click 前觸發 onFocus 重排 DOM 導致需要點兩下
    onFocus: (e: FocusEvent<SVGGElement>) => {
      if (mobile) return;
      try { if (e.currentTarget.matches(':focus-visible')) setHoveredKey(targetKey); } catch { /* 舊瀏覽器略過 */ }
    },
    onBlur: () => setHoveredKey(curr => curr === targetKey ? null : curr),
  };

  const layerItems: LayerItem[] = [];
  const filtering = mapFilter !== 'all' && !editing;

  // 1) 地標（永不因碰撞消失；手機縮成精簡地標點時可點擊／懸停展開完整名稱，點擊地圖空白處自動收合）
  for (const l of (illustration.landmarks ?? []).filter(lm => editing || shownLandmarks.has(lm.id))) {
    const label = landmarkName(l);
    const compactLm = !editing && compactLandmarks.has(l.id);
    const targetKey = 'lm:' + l.id;
    const isOpenLm = compactLm && openLandmarkId === l.id;
    const isHoveredLm = compactLm && hoveredKey === targetKey;
    const showBubble = !compactLm || isOpenLm || isHoveredLm;
    const fullW = landmarkWidth(label);
    const fullH = LM_LINE;
    const lw = showBubble ? fullW : 16;
    const lh = showBubble ? fullH : 16;
    const lmTextW = [...label].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? LM_FONT * 0.6 : LM_FONT), 0);
    const lmDotCx = -(7 + 5 + lmTextW) / 2 + 3.5;
    const tip = language === 'en' ? (l.nameEn ?? l.name) : l.name;
    const e = edit('l:' + l.id, !shownLandmarks.has(l.id));
    const o = compactLm ? undefined : landmarkOffsets.get(l.id);
    const ox = o?.[0] ?? 0;
    const oy = o?.[1] ?? 0;
    const hasOffset = !!o && (ox !== 0 || oy !== 0);
    const isEditSelected = !!editing && editing.selectedKey === 'l:' + l.id;
    const layer = isEditSelected || isOpenLm ? 2 : isHoveredLm ? 1 : 0;
    const area = lw * lh;
    const sortArea = fullW * fullH;
    const toggleLm = () => setOpenLandmarkId(curr => (curr === l.id ? null : l.id));

    if (compactLm) {
      targets.push({
        key: targetKey,
        x: l.x * w,
        y: l.y * h,
        vw: lw / 2 * markerScale,
        vh: lh / 2 * markerScale,
        hw: Math.max(lw, hitSide) / 2 * markerScale,
        hh: Math.max(lh, hitSide) / 2 * markerScale,
        layer,
        area,
        act: toggleLm,
      });
    }

    layerItems.push({
      key: targetKey,
      layer,
      area: sortArea,
      node: (
        <g
          key={targetKey}
          transform={`translate(${l.x * w},${l.y * h}) scale(${markerScale})`}
          className={`illustration-landmark is-${l.kind}${compactLm ? ' is-compact is-interactive' : ''}${isOpenLm ? ' is-open' : ''}${isHoveredLm ? ' is-hovered' : ''}${filtering && !isOpenLm ? ' is-filter-dim' : ''}${e?.className ?? ''}`}
          role={compactLm ? 'button' : 'img'}
          aria-label={tip}
          aria-pressed={compactLm ? isOpenLm : undefined}
          pointerEvents={e || compactLm ? undefined : 'none'}
          tabIndex={e || compactLm ? 0 : undefined}
          data-key={e?.['data-key']}
          data-target={compactLm ? targetKey : undefined}
          onPointerDown={e?.onPointerDown}
          onClick={compactLm ? ev => { ev.stopPropagation(); toggleLm(); } : undefined}
          onKeyDown={e ? e.onKeyDown : compactLm ? ev => {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggleLm(); }
            else if (ev.key === 'Escape' && isOpenLm) { ev.preventDefault(); setOpenLandmarkId(null); }
          } : undefined}
          {...(compactLm ? hoverBind(targetKey) : {})}
        >
          <title>{tip}</title>
          {renderLeader(ox, oy, hasOffset, 'landmark')}
          <g className="landmark-shift" style={shiftStyle(ox, oy)}>
            {e && (
              <rect
                x={-Math.max(lw, hitSide) / 2}
                y={-Math.max(lh, hitSide) / 2}
                width={Math.max(lw, hitSide)}
                height={Math.max(lh, hitSide)}
                fill="transparent"
              />
            )}
            {compactLm && (
              <rect
                x={-Math.max(lw, hitSide) / 2}
                y={-Math.max(lh, hitSide) / 2}
                width={Math.max(lw, hitSide)}
                height={Math.max(lh, hitSide)}
                fill="transparent"
              />
            )}
            {compactLm && (
              <g className={`landmark-dot-layer${showBubble ? ' is-hidden' : ''}`} pointerEvents="none">
                <circle className="landmark-dot" r={7.5} />
                {l.kind === 'roundabout'
                  ? <circle className="landmark-dot-ring" r={3} />
                  : l.kind === 'water'
                    ? <circle className="landmark-dot-mark is-water" r={2.8} />
                    : l.kind === 'road'
                      ? <rect className="landmark-dot-mark is-road" x={-3.5} y={-1.4} width={7} height={2.8} rx={1.4} />
                      : <rect className="landmark-dot-mark" x={-2.5} y={-2.5} width={5} height={5} rx={1} />}
              </g>
            )}
            <g className={`landmark-bubble-layer${showBubble ? ' is-shown' : ''}`} pointerEvents="none">
              <g className="landmark-bubble">
                <rect className="landmark-pill" x={-fullW / 2} y={-fullH / 2} width={fullW} height={fullH} rx={10} />
                {l.kind === 'roundabout'
                  ? <circle className="landmark-mark is-ring" cx={lmDotCx} cy={0} r={3} />
                  : l.kind === 'water'
                    ? <circle className="landmark-mark is-water" cx={lmDotCx} cy={0} r={3.2} />
                    : l.kind === 'road'
                      ? <rect className="landmark-mark is-road" x={lmDotCx - 4} y={-1.8} width={8} height={3.6} rx={1.8} />
                      : <rect className="landmark-mark" x={lmDotCx - 3.5} y={-3.5} width={7} height={7} rx={2} />}
                <text className="landmark-text" x={6} y={4.2} textAnchor="middle" fontSize={LM_FONT}>{label}</text>
              </g>
            </g>
          </g>
        </g>
      ),
    });
  }

  // 2) 設施圖示（常駐顯示；錨定於所屬建築原點並以本地偏移平滑避讓，縮放時與主建築維持恆定視覺間距）
  for (const { group, compact, hostX, hostY, offsetX, offsetY } of iconSpots) {
    const open = expandedPoi(group);
    const names = group.pois.map(p => {
      const h = p.hours ? (language === 'en' ? enHours(p.hours) : p.hours) : '';
      return facilityName(p, displayName(p, language)) + (h ? (language === 'en' ? ' · ' : '｜') + h : '');
    }).join('\n');
    const kindName = t(...iconLabel[group.kind]);
    const label = open ? facilityName(open, displayName(open, language)) : '';
    const gw = itemWidth(group);
    const gh = open ? ICON + 2 : compact ? ICON * 0.84 : ICON;
    const targetKey = 'f:' + group.key;
    const editPoi = (editing ? group.pois.find(p => editing.selectedKey === 'a:' + p.ref) : undefined) ?? group.pois[0];
    const isTop = !!open || (!!editing && group.pois.some(p => editing.selectedKey === 'a:' + p.ref));
    const isHovered = hoveredKey === targetKey;
    const filterMatch = filtering && facilityGroupMatchesFilter(group, mapFilter);
    const filterDim = filtering && !filterMatch && !open;
    const compactNow = compact && !open && !filterMatch;
    const layer = isTop ? 2 : isHovered || filterMatch ? 1 : 0;
    const area = gw * gh;
    const sortArea = open ? area : ICON * ICON;
    const tx = hostX + offsetX * markerScale;
    const ty = hostY + offsetY * markerScale;
    const next = () => {
      const i = group.pois.findIndex(p => p.ref === selectedRef);
      onSelect(group.pois[(i + 1) % group.pois.length].ref);
    };
    const e = edit('a:' + editPoi.ref, false, [tx / w, ty / h]);
    targets.push({
      key: targetKey,
      x: tx,
      y: ty,
      vw: gw / 2 * markerScale,
      vh: gh / 2 * markerScale,
      hw: Math.max(gw, hitSide) / 2 * markerScale,
      hh: Math.max(ICON, hitSide) / 2 * markerScale,
      layer,
      area,
      act: next,
    });
    layerItems.push({
      key: targetKey,
      layer,
      area: sortArea,
      node: (
        <g key={targetKey} transform={`translate(${hostX},${hostY}) scale(${markerScale})`}
          className={`facility-icon is-${group.kind}${open ? ' is-open' : ''}${compactNow ? ' is-minor-compact' : ''}${isHovered ? ' is-hovered' : ''}${filterMatch ? ' is-filter-match' : ''}${filterDim ? ' is-filter-dim' : ''}${group.kind === 'bus' && group.pois.some(p => boardingRefs?.has(p.ref)) ? ' is-boarding' : ''}${e?.className ?? ''}`}
          role="button" tabIndex={0}
          aria-label={open
            ? (language === 'en' ? `${label} (${kindName})` : `${label}（${kindName}）`)
            : (language === 'en'
              ? `${kindName}: ${group.pois.map(p => facilityName(p, displayName(p, language))).join(', ')}`
              : `${kindName}：${group.pois.map(p => facilityName(p, displayName(p, language))).join('、')}`)}
          aria-pressed={!!open} data-key={e?.['data-key']} data-target={targetKey}
          onPointerDown={e?.onPointerDown} onClick={editing ? undefined : ev => { ev.stopPropagation(); next(); }}
          onKeyDown={e ? e.onKeyDown : ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); next(); } }}
          {...hoverBind(targetKey)}>
          <title>{names}</title>
          <g className="facility-shift" style={shiftStyle(offsetX, offsetY)}>
            <rect className="facility-hit" x={-Math.max(gw, hitSide) / 2} y={-Math.max(ICON, hitSide) / 2} width={Math.max(gw, hitSide)} height={Math.max(ICON, hitSide)} fill="transparent" />
            {open ? (
              <g className="facility-pill-wrap">
                <rect className="facility-pill" x={-gw / 2} y={-ICON / 2 - 1} width={gw} height={ICON + 2} rx={ICON / 2 + 1} />
                <g className="facility-glyph" transform={`translate(${-gw / 2 + ICON / 2 + 1},0) scale(.66)`}><IconGlyph kind={group.kind} /></g>
                <text className="facility-text" x={-gw / 2 + ICON + 4} y={5} fontSize={FONT - 1}>{label}</text>
              </g>
            ) : (
              <g className={`facility-dot-wrap${compactNow && !isHovered ? ' is-compact-scale' : ''}`}>
                <circle className="facility-dot" r={ICON / 2} />
                <g className="facility-glyph" transform="scale(.66)"><IconGlyph kind={group.kind} /></g>
                {group.pois.length > 1 && <><circle className="facility-count" cx={9} cy={-9} r={7} /><text className="facility-count-text" x={9} y={-5.6} textAnchor="middle" fontSize={10}>{group.pois.length}</text></>}
              </g>
            )}
          </g>
        </g>
      ),
    });
  }

  // 3) 建築標記（統一 DOM 節點與穩定圖層順序，讓縮放時氣泡↔圓形圖示與移位皆以順滑過渡動畫切換，不再瞬間跳動或卸載閃爍）
  for (const a of visible) {
    const poi = nameOf(a.ref);
    const isExpanded = !!editing || shown.has(a.ref);
    const isPin = !isExpanded;
    const active = a.ref === focusRef;
    const isTop = active || (!!editing && editing.selectedKey === 'a:' + a.ref);
    const label = textOf(a.ref);
    const rawUnitKind = unitIconForPoi(poi);
    const pinUnitKind: UnitIconKind = rawUnitKind ?? 'service';
    const lw = labelWidth(label, !!rawUnitKind);
    const lh = labelHeight(label);
    const badge = badgeOf(a.ref, label);
    const e = edit('a:' + a.ref, !shown.has(a.ref));
    const o = isExpanded ? offsetOf.get(a.ref) : undefined;
    const ox = o?.[0] ?? 0;
    const oy = o?.[1] ?? 0;
    const hasOffset = !!o && (ox !== 0 || oy !== 0);
    const targetKey = 'a:' + a.ref;
    const isHovered = hoveredKey === targetKey;
    const isPeek = isPin && isHovered;
    const showBubble = isExpanded || isHovered;
    const filterMatch = filtering && matchesMapFilter(poi, mapFilter);
    const filterDim = filtering && !filterMatch && !active;
    const layer = isTop ? 2 : isHovered || filterMatch ? 1 : 0;
    const activeW = showBubble ? lw : PIN_SIZE;
    const activeH = showBubble ? lh : PIN_SIZE;
    const area = activeW * activeH;
    const sortArea = lw * lh;
    const tx = a.x * w + ox * markerScale;
    const ty = a.y * h + oy * markerScale;
    const full = `${displayName(poi, language)}${poi.code ? ` (${poi.code})` : ''}`;

    targets.push({
      key: targetKey,
      x: tx,
      y: ty,
      vw: activeW / 2 * markerScale,
      vh: activeH / 2 * markerScale,
      hw: Math.max(activeW, hitSide) / 2 * markerScale,
      hh: Math.max(activeH, hitSide) / 2 * markerScale,
      layer,
      area,
      act: () => onSelect(a.ref),
    });

    layerItems.push({
      key: targetKey,
      layer,
      area: sortArea,
      node: (
        <g key={targetKey} transform={`translate(${a.x * w},${a.y * h}) scale(${markerScale})`} data-target={targetKey}
          className={`illustration-anchor${active ? ' is-selected' : ''}${isPin ? ' is-pin' : ''}${isPeek ? ' is-peek' : ''}${isHovered ? ' is-hovered' : ''}${filterMatch ? ' is-filter-match' : ''}${filterDim ? ' is-filter-dim' : ''}${isMultiLine(label) ? ' is-multi' : ''}${showCodes || isPin ? '' : ' codes-quiet'}${e?.className ?? ''}`}
          role="button" tabIndex={0}
          aria-label={isPin ? full : `${displayName(poi, language)}${poi.code ? ' ' + poi.code : ''}`}
          aria-pressed={active} data-key={e?.['data-key']} onPointerDown={e?.onPointerDown}
          onClick={editing ? undefined : ev => { ev.stopPropagation(); onSelect(a.ref); }}
          onKeyDown={e ? e.onKeyDown : ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onSelect(a.ref); } }}
          {...hoverBind(targetKey)}>
          <title>{isPin ? full : displayName(poi, language)}</title>
          {renderLeader(ox, oy, hasOffset)}
          <g className="anchor-shift" style={shiftStyle(ox, oy)}>
            <rect x={-Math.max(activeW, hitSide) / 2} y={-Math.max(activeH, hitSide) / 2} width={Math.max(activeW, hitSide)} height={Math.max(activeH, hitSide)} fill="transparent" />
            {!editing && (
              <g className={`anchor-pin-layer${showBubble ? ' is-hidden' : ''}`} pointerEvents="none">
                <circle className="pin-body" r={PIN_SIZE / 2} />
                <g className={`pin-glyph is-${pinUnitKind}`} transform="translate(-6.5,-6.5) scale(0.8125)">
                  <UnitGlyph kind={pinUnitKind} />
                </g>
              </g>
            )}
            <g className={`anchor-bubble-layer${showBubble ? ' is-shown' : ''}`} pointerEvents="none">
              <AnchorBubble label={label} unitKind={rawUnitKind} badge={badge} lw={lw} lh={lh} />
            </g>
          </g>
        </g>
      ),
    });
  }

  // 統一圖層排序：layer 低→高；同層依穩定面積「大→小」繪製，使小的在前且氣泡↔圖示切換不重排 DOM 兄弟節點
  layerItems.sort((a, b) => (a.layer !== b.layer ? a.layer - b.layer : b.area - a.area));

  return (
    <g className={editing ? 'markers-root is-workbench' : 'markers-root'} onClickCapture={resolveClick}>
      {layerItems.map(item => item.node)}
      {here && (
        <g transform={`translate(${here.x * w},${here.y * h}) scale(${markerScale})`} className="here-marker" aria-hidden="true" pointerEvents="none">
          {selectedRef !== hereRef && <><circle className="here-pulse" r={22} /><circle className="here-ring" r={17} /></>}
          <g className="here-label" transform={`translate(0,${selectedRef === hereRef ? -37 : -45})`}>
            <rect className="here-label-bg" x={-hereW / 2} y={-13} width={hereW} height={26} rx={13} />
            <text className="here-label-text" x={0} y={4.5} textAnchor="middle" fontSize={13}>{hereText}</text>
          </g>
        </g>
      )}
    </g>
  );
}
