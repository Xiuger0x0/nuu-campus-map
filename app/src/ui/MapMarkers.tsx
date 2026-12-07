import { useEffect, useState } from 'react';
import { Chip } from '@heroui/react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { CampusIllustration, Category, SearchResult } from '../data/types';
import { useLanguage } from './i18n';
import { displayName } from '../data/dataProvider';
import { facilityGroups, IconGlyph, iconLabel, facilityName } from './facilityIcons';
import type { IconGroup } from './facilityIcons';
import { nameClusters } from './labelClusters';
import type { LabelCluster } from './labelClusters';

/**
 * 插畫上的標記（建築文字氣泡、設施圖示、地標）：版面計算與繪製。
 * 前台地圖與工作台的「插畫氣泡定位」共用這一份，確保後台看到的大小、樣式、重疊隱藏規則與用戶一致。
 * markerScale／hitSide 由 markerMetrics 依裝置視窗算出；工作台以「預覽裝置」模擬。
 */
/** 熱區名稱以可見標籤開頭（WCAG 2.5.3），可見標籤沒寫到完整名稱時再補上。 */
function anchorName(visible: string, name: string, suffix: string) {
  return visible.includes(name) ? `${visible}${suffix}` : `${visible}：${name}${suffix}`;
}

export type MarkerEditing = {
  selectedKey: string; // a:<ref> 或 l:<id>
  onGrab: (key: string, event: PointerEvent<SVGGElement>) => void;
  onKey: (key: string, event: KeyboardEvent<SVGGElement>) => void;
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
  /** false：次級設施（ATM、停車場、超商…）只在選取、所屬建築被選取或「你在這裡」時畫；站牌與餐飲一直畫 */
  minorFacilities?: boolean;
  /** false：建築氣泡的棟別代碼角標平常隱藏，滑過、聚焦或選取時才出現 */
  showCodes?: boolean;
  /** 中央注目：可見區中心（圖片座標）、半對角線長與每單位的螢幕像素；離中心越遠的氣泡越小（最小 85%、字不小於 12px） */
  lens?: { x: number; y: number; r: number; px: number };
  /** 排版用的倍率（縮放停下來後才更新），避免捏合、滾輪縮放途中氣泡一直重排；繪製仍用 markerScale */
  layoutScale?: number;
  hereRef?: string | null; // 現場 QR 碼的「你在這裡」：在該點畫脈動圈與標籤                    // 可上車的站牌（有表定發車）：圖示改藍底強調；只能下車的維持白底                               // 工作台：可拖曳，前台會隱藏的標記半透明顯示
};
type Box = [number, number, number, number];
const hit = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const NL = String.fromCharCode(10); // 多行標籤的分隔字元
export const FONT = 14,
  LINE = 28,
  ICON = 24,
  ICON_GAP = 4,
  LM_FONT = 12,
  LM_LINE = 24;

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
  layoutScale,
}: Props) {
  const L = layoutScale ?? markerScale;
  const { t, language } = useLanguage();
  const w = illustration.width,
    h = illustration.height;
  const here = hereRef ? illustration.anchors.find(a => a.ref === hereRef) : undefined;
  // 文字氣泡只給建築；設施走圖示層
  const visible = illustration.anchors.filter(a =>
    results.some(
      r =>
        r.poi.ref === a.ref &&
        r.poi.kind !== 'facility' &&
        r.poi.categories.some(category => layers.includes(category)),
    ),
  );
  const nameOf = (ref: string) => results.find(r => r.poi.ref === ref)!.poi;
  const baseName = (ref: string) => nameOf(ref).name.split('／')[0];
  const nameCount = new Map<string, number>();
  for (const a of illustration.anchors) {
    const p = results.find(r => r.poi.ref === a.ref)?.poi;
    if (p && p.kind !== 'facility')
      nameCount.set(p.name.split('／')[0], (nameCount.get(p.name.split('／')[0]) ?? 0) + 1);
  }
  // 名稱是「某某學院」的建築：以系為主，一個氣泡只放一個資訊——標該棟的系（名錄中標「（系辦）」的第一個單位）。
  // 研究所是次要資訊，只在搜尋結果與詳情面板出現；沒有系的棟才用所名，都沒有的（例如 E1）沿用學院名。棟別代碼放右上角角標。
  const unitsOf = (ref: string, kind: '系' | '所') => [
    ...new Set(
      nameOf(ref)
        .floors.flatMap(f => f.units)
        .filter(u => u.endsWith(`（${kind}辦）`))
        .map(u => u.replace(/（[系所]辦）$/, '')),
    ),
  ];
  const labelOf = (ref: string) => {
    const poi = nameOf(ref);
    if (language === 'en' && poi.nameEn)
      return poi.nameEnBasis === 'college' && poi.code ? poi.code : displayName(poi, 'en');
    // 一棟兩個單位並列的（總務處／資訊處、圖書館／行政中心）：兩個都標，分兩行
    if (poi.name.includes('／')) return poi.name.split('／').join(NL);
    // 括號裡的別名（第七宿舍（雙電樓）、立德樓（管理學院））地圖上省略，去掉後會撞名的（教學大樓（一）／（二））才保留
    const short = baseName(ref).replace(/（[^）]*）$/, '');
    if (
      short !== baseName(ref) &&
      !illustration.anchors.some(
        a =>
          a.ref !== ref &&
          results.some(r => r.poi.ref === a.ref && r.poi.name.split('／')[0].replace(/（[^）]*）$/, '') === short),
      )
    )
      return short;
    if (!/學院$/.test(baseName(ref))) return baseName(ref);
    const depts = unitsOf(ref, '系'),
      institutes = unitsOf(ref, '所');
    return depts[0] ?? institutes[0] ?? baseName(ref);
  };
  // 角標：棟別代碼（主文字已是代碼時不重複）
  const badgeOf = (ref: string, text: string) => {
    const code = nameOf(ref).code;
    return code && code !== text ? code : '';
  };
  // 多行氣泡（目前只有 D2）用精簡版：字級 13、行距 17、上下內距 3，避免比其他氣泡重太多（與 markers.css 的 .is-multi 一致）
  const MULTI_FONT = 13,
    MULTI_STEP = 17;
  const isMulti = (text: string) => text.includes(NL);
  const labelWidth = (text: string) => {
    const f = isMulti(text) ? MULTI_FONT : FONT;
    return (
      Math.max(
        ...text.split(NL).map(line => [...line].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? f * 0.6 : f), 0)),
      ) + (isMulti(text) ? 20 : 22)
    );
  };
  const labelHeight = (text: string) => (isMulti(text) ? 6 + MULTI_STEP * text.split(NL).length : LINE);

  // 0) 合併氣泡。資訊有優先級：同一區通常是同一學院，學院 ＞ 學系。
  //    a. 學院群組：同名「某某學院」且彼此在 COLLEGE_PX 內的建築（電機資訊學院 B1–B4、人文與社會學院 E1–E3…）。
  //       各棟的學系氣泡彼此放得下時逐棟顯示學系；放不下（縮小看全圖、手機）就收成一個「學院＋代碼範圍」氣泡。
  //    b. 同名建築：顯示文字完全相同的相近建築一律合併。
  //    點一下或選到其中一棟才展開：選取的那棟顯示全名，其餘顯示代碼。工作台一律展開，才能逐棟拖曳。
  const [openKey, setOpenKey] = useState<string | null>(null);
  const COLLEGE_PX = 260;
  const collegeName = (ref: string) => {
    const poi = nameOf(ref);
    return language === 'en' && poi.nameEn ? poi.nameEn : baseName(ref);
  };
  const boxAt = (x: number, y: number, text: string, sc: number): Box => {
    const bw = labelWidth(text) * sc,
      bh = labelHeight(text) * sc;
    return [x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2];
  };
  const collegeClusters = nameClusters(
    visible
      .filter(a => /學院$/.test(baseName(a.ref)))
      .map(a => ({ ref: a.ref, x: a.x * w, y: a.y * h, name: collegeName(a.ref), code: nameOf(a.ref).code ?? '' })),
    COLLEGE_PX,
  ).filter(c => {
    // 各棟學系氣泡彼此不重疊：逐棟顯示，不合併
    const boxes = c.refs.map(ref => {
      const a = visible.find(v => v.ref === ref)!;
      return boxAt(a.x * w, a.y * h, labelOf(ref), L);
    });
    return boxes.some((b, i) => boxes.some((o, k) => k > i && hit(b, o)));
  });
  const inCollege = new Set(collegeClusters.flatMap(c => c.refs));
  const clusters = [
    ...collegeClusters,
    ...nameClusters(
      visible
        .filter(a => !inCollege.has(a.ref) && !(language === 'en' && nameOf(a.ref).nameEn))
        .map(a => ({ ref: a.ref, x: a.x * w, y: a.y * h, name: labelOf(a.ref), code: nameOf(a.ref).code ?? '' })),
    ),
  ];
  const clusterOf = new Map<string, LabelCluster>(
    clusters.flatMap(c => c.refs.map(ref => [ref, c] as [string, LabelCluster])),
  );
  const isOpen = (c: LabelCluster) => !!editing || openKey === c.key || (!!focusRef && c.refs.includes(focusRef));
  // 換選到群組外的地點時收合
  useEffect(() => {
    if (openKey && !(focusRef && openKey.split('+').includes(focusRef))) setOpenKey(null);
  }, [focusRef]);
  // 展開時：選取的那棟顯示全名，其餘只顯示代碼
  const textOf = (ref: string) => {
    const c = clusterOf.get(ref);
    return c && isOpen(c) && ref !== focusRef ? (nameOf(ref).code ?? labelOf(ref)) : labelOf(ref);
  };
  const groupText = (c: LabelCluster) => `${c.name} ${c.range}`;

  // 1) 建築氣泡排版（依優先級）：選取者 → 學院／合併氣泡 → 行政單位 → 教學與其他 → 宿舍。
  //    原位放不下時，先在附近小幅移位（上下左右、斜角，不超過一個氣泡高度），以短線連回原點；
  //    仍放不下就縮成只有代碼的小圖釘（點擊範圍仍是 44px），不讓任何一棟點不到。放大後空間足夠，自然回到原位。
  const placed: Box[] = [];
  const shown = new Set<string>();
  const shownGroups = new Set<string>();
  const offsetOf = new Map<string, [number, number]>(); // 移位量（標記自身座標，未乘倍率）
  type Item = { key: string; x: number; y: number; text: string; group?: LabelCluster };
  const pins: Item[] = [];
  const items: Item[] = [
    ...visible
      .filter(a => {
        const c = clusterOf.get(a.ref);
        return !c || isOpen(c);
      })
      .map(a => ({ key: a.ref, x: a.x * w, y: a.y * h, text: textOf(a.ref) })),
    ...clusters.filter(c => !isOpen(c)).map(c => ({ key: c.key, x: c.x, y: c.y, text: groupText(c), group: c })),
  ];
  const tier = (it: Item) => {
    if (it.key === focusRef) return 0;
    if (it.group) return 1;
    const cat = nameOf(it.key).cat;
    return cat === 'admin' ? 2 : cat === 'dorm' ? 4 : 3;
  };
  for (const it of [...items].sort((p, q) => tier(p) - tier(q))) {
    const step = labelHeight(it.text) + 4;
    const candidates: [number, number][] =
      editing || it.key === focusRef
        ? [[0, 0]]
        : [
            [0, 0],
            [0, -step],
            [0, step],
            [step, 0],
            [-step, 0],
            [step, -step],
            [-step, -step],
            [step, step],
            [-step, step],
          ];
    const fit = candidates.find(
      ([dx, dy]) => !placed.some(q => hit(boxAt(it.x + dx * L, it.y + dy * L, it.text, L), q)),
    );
    if (!fit && it.key !== focusRef && !editing) {
      pins.push(it);
      continue;
    }
    const [dx, dy] = fit ?? [0, 0];
    placed.push(boxAt(it.x + dx * L, it.y + dy * L, it.text, L));
    if (dx || dy) offsetOf.set(it.key, [dx, dy]);
    (it.group ? shownGroups : shown).add(it.key);
  }
  // 小圖釘：只標代碼（合併氣泡標代碼範圍），排在所有氣泡之後；位置固定在原點
  const pinText = (it: Item) => (it.group ? it.group.range : nameOf(it.key).code || labelOf(it.key).slice(0, 2));
  const PIN_H = 20;
  const pinWidth = (text: string) =>
    [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? 11 * 0.62 : 11), 0) + 12;
  for (const it of pins)
    placed.push([
      it.x - (pinWidth(pinText(it)) / 2) * L,
      it.y - (PIN_H / 2) * L,
      it.x + (pinWidth(pinText(it)) / 2) * L,
      it.y + (PIN_H / 2) * L,
    ]);
  // 工作台：合併氣泡的位置以半透明預覽（不可拖曳，位置由成員平均而來）
  const groupPreview = editing ? clusters : clusters.filter(c => !isOpen(c) && shownGroups.has(c.key));
  // 2) 設施圖示：用自己的點；沒有點的貼在所屬建築旁（同棟同類合併）
  // 主要設施（站牌、餐飲）一直畫；其餘是次級，沒放大時只在注目範圍內畫：選取中、屬於選取的建築、「你在這裡」
  const MAJOR = new Set(['bus', 'dining', 'cafe']);
  const inFocus = (p: SearchResult['poi']) =>
    p.ref === selectedRef ||
    p.ref === hereRef ||
    (!!focusRef && (p.location?.buildingRef === focusRef || p.buildingRef === focusRef));
  const groups = facilityGroups(
    illustration,
    results
      .filter(
        r =>
          r.poi.kind === 'facility' &&
          r.poi.categories.some(c => layers.includes(c)) &&
          (minorFacilities || MAJOR.has(r.poi.type ?? '') || inFocus(r.poi)),
      )
      .map(r => r.poi),
  );
  const expandedPoi = (g: IconGroup) => g.pois.find(p => p.ref === selectedRef);
  const itemWidth = (g: IconGroup) => {
    const p = expandedPoi(g);
    return p ? ICON + 6 + labelWidth(facilityName(p, displayName(p, language))) - 10 : ICON;
  };
  const iconSpots: { group: IconGroup; x: number; y: number }[] = [];
  for (const hostRef of [...new Set(groups.map(g => (g.key.startsWith('own:') ? g.key : g.anchorRef)))]) {
    const row = groups.filter(g => (g.key.startsWith('own:') ? g.key : g.anchorRef) === hostRef);
    const s = L,
      rowW = (row.reduce((sum, g) => sum + itemWidth(g), 0) + ICON_GAP * (row.length - 1)) * s,
      cx = row[0].x * w,
      cy = row[0].y * h;
    const hostW =
      !row[0].ownAnchor && results.some(r => r.poi.ref === row[0].anchorRef)
        ? labelWidth(labelOf(row[0].anchorRef))
        : 0;
    const half = (ICON / 2) * s;
    const options: [number, number][] = row[0].ownAnchor
      ? [[cx - rowW / 2, cy]]
      : [
          [cx + (hostW / 2 + 6) * s, cy],
          [cx - (hostW / 2 + 6) * s - rowW, cy],
          [cx - rowW / 2, cy + (LINE / 2 + ICON / 2 + 4) * s],
        ];
    const [startX, y] =
      options.find(([x0, y0]) => !placed.some(q => hit([x0, y0 - half, x0 + rowW, y0 + half], q))) ?? options[0];
    placed.push([startX, y - half, startX + rowW, y + half]);
    let x = startX;
    for (const g of row) {
      const gw = itemWidth(g) * s;
      iconSpots.push({ group: g, x: x + gw / 2, y });
      x += gw + ICON_GAP * s;
    }
  }
  // 3) 地標：讓位給建築與設施，重疊時隱藏
  const landmarkName = (l: { name: string; nameEn?: string }) => t(l.name, l.nameEn ?? l.name);
  const landmarkWidth = (text: string) =>
    [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? LM_FONT * 0.6 : LM_FONT), 0) + 30;
  const shownLandmarks = new Set<string>();
  for (const l of illustration.landmarks ?? []) {
    const lw = landmarkWidth(landmarkName(l)) * L,
      lh = LM_LINE * L,
      cx = l.x * w,
      cy = l.y * h;
    const box: Box = [cx - lw / 2, cy - lh / 2, cx + lw / 2, cy + lh / 2];
    if (placed.some(q => hit(box, q))) continue;
    placed.push(box);
    shownLandmarks.add(l.id);
  }

  // 工作台：拖曳與鍵盤；前台會隱藏的標記仍畫出來（半透明）才拖得到
  const edit = (key: string, hidden: boolean) =>
    editing
      ? {
          'data-key': key,
          className: `${editing.selectedKey === key ? ' is-editing' : ''}${hidden ? ' is-hidden-preview' : ''}`,
          onPointerDown: (e: PointerEvent<SVGGElement>) => editing.onGrab(key, e),
          onKeyDown: (e: KeyboardEvent<SVGGElement>) => editing.onKey(key, e),
        }
      : null;

  // 疊放順序：被選取（或工作台正在編輯）的標記最後畫，浮在所有氣泡與圖示之上，不會被遮住
  const isTop = (sp: { group: IconGroup }) =>
    !!expandedPoi(sp.group) || (!!editing && sp.group.ownAnchor && editing.selectedKey === 'a:' + sp.group.pois[0].ref);
  const onTop = (ref: string) => ref === focusRef || (!!editing && editing.selectedKey === 'a:' + ref);
  const renderIcons = (spots: typeof iconSpots) =>
    spots.map(({ group, x, y }) => {
      const open = expandedPoi(group);
      const names = group.pois
        .map(p => facilityName(p, displayName(p, language)) + (p.hours ? '｜' + p.hours : ''))
        .join('\n');
      const kindName = t(...iconLabel[group.kind]);
      const label = open ? facilityName(open, displayName(open, language)) : '';
      const gw = itemWidth(group);
      // 同一組有多筆時，再點一下換下一筆
      const next = () => {
        const i = group.pois.findIndex(p => p.ref === selectedRef);
        onSelect(group.pois[(i + 1) % group.pois.length].ref);
      };
      const e = group.ownAnchor ? edit('a:' + group.pois[0].ref, false) : null;
      targets.push({
        key: 'f:' + group.key,
        x,
        y,
        hw: (Math.max(gw, hitSide) / 2) * markerScale,
        hh: (Math.max(ICON, hitSide) / 2) * markerScale,
        act: next,
      });
      return (
        <g
          key={group.key}
          transform={`translate(${x},${y}) scale(${markerScale})`}
          className={`facility-icon is-${group.kind} ${open ? 'is-open' : ''}${group.kind === 'bus' && group.pois.some(p => boardingRefs?.has(p.ref)) ? ' is-boarding' : ''}${e?.className ?? ''}`}
          role="button"
          tabIndex={0}
          aria-label={
            open
              ? `${label}（${kindName}）`
              : `${kindName}：${group.pois.map(p => facilityName(p, displayName(p, language))).join('、')}`
          }
          aria-pressed={!!open}
          data-key={e?.['data-key']}
          data-target={'f:' + group.key}
          onPointerDown={e?.onPointerDown}
          onClick={editing ? undefined : next}
          onKeyDown={
            e
              ? e.onKeyDown
              : ev => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    next();
                  }
                }
          }
        >
          <title>{names}</title>
          <rect
            className="facility-hit"
            x={-Math.max(gw, hitSide) / 2}
            y={-Math.max(ICON, hitSide) / 2}
            width={Math.max(gw, hitSide)}
            height={Math.max(ICON, hitSide)}
            fill="transparent"
          />
          {open ? (
            <>
              <rect
                className="facility-pill"
                x={-gw / 2}
                y={-ICON / 2 - 1}
                width={gw}
                height={ICON + 2}
                rx={ICON / 2 + 1}
              />
              <g className="facility-glyph" transform={`translate(${-gw / 2 + ICON / 2 + 1},0) scale(.66)`}>
                <IconGlyph kind={group.kind} />
              </g>
              <text className="facility-text" x={-gw / 2 + ICON + 4} y={5} fontSize={FONT - 1}>
                {label}
              </text>
            </>
          ) : (
            <>
              <circle className="facility-dot" r={ICON / 2} />
              <g className="facility-glyph" transform="scale(.66)">
                <IconGlyph kind={group.kind} />
              </g>
              {group.pois.length > 1 && (
                <>
                  <circle className="facility-count" cx={9} cy={-9} r={7} />
                  <text className="facility-count-text" x={9} y={-5.6} textAnchor="middle" fontSize={10}>
                    {group.pois.length}
                  </text>
                </>
              )}
            </>
          )}
        </g>
      );
    });
  // 點擊時選「最近的目標」：點擊範圍（至少 44px）互相重疊時，不由誰畫在上層決定，而是選中心離點擊處最近的那一個
  type Target = { key: string; x: number; y: number; hw: number; hh: number; act: () => void };
  const targets: Target[] = [];
  const resolveClick = (event: React.MouseEvent<SVGGElement>) => {
    if (editing || event.detail === 0) return;
    const svg = event.currentTarget.ownerSVGElement,
      ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return;
    const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    const hits = targets.filter(tg => Math.abs(pt.x - tg.x) <= tg.hw && Math.abs(pt.y - tg.y) <= tg.hh);
    if (hits.length < 2) return;
    const best = hits.reduce((a, b) =>
      Math.hypot(pt.x - a.x, pt.y - a.y) <= Math.hypot(pt.x - b.x, pt.y - b.y) ? a : b,
    );
    const clicked = (event.target as Element).closest('[data-target]')?.getAttribute('data-target');
    if (clicked === best.key) return;
    event.preventDefault();
    event.stopPropagation();
    best.act();
  };
  // 中央注目的縮放倍率：可見區中心 35% 半徑內維持原尺寸，往外線性縮到 85%；字級換算後不小於 12px。選取中與工作台不縮。
  const lensScale = (x: number, y: number) => {
    if (!lens || editing) return 1;
    const t = Math.min(1, Math.max(0, (Math.hypot(x - lens.x, y - lens.y) / lens.r - 0.35) / 0.65));
    return Math.min(1, Math.max(1 - 0.15 * t, 12 / (FONT * lens.px)));
  };
  // 移位氣泡：短線＋小圓點連回建築原點
  const leader = (key: string) => {
    const o = offsetOf.get(key);
    return o ? (
      <>
        <line className="anchor-leader" x1={0} y1={0} x2={o[0]} y2={o[1]} />
        <circle className="anchor-origin" r={3} />
      </>
    ) : null;
  };
  const shift = (key: string) => {
    const o = offsetOf.get(key);
    return o ? `translate(${o[0]},${o[1]})` : undefined;
  };
  return (
    <g onClickCapture={resolveClick}>
      {(illustration.landmarks ?? [])
        .filter(l => editing || shownLandmarks.has(l.id))
        .map(l => {
          const label = landmarkName(l),
            lw = landmarkWidth(label);
          const tip = t(`${l.name}（位置待校正）`, `${l.nameEn ?? l.name} (approximate location)`);
          const e = edit('l:' + l.id, !shownLandmarks.has(l.id));
          return (
            <g
              key={l.id}
              transform={`translate(${l.x * w},${l.y * h}) scale(${markerScale})`}
              className={`illustration-landmark is-${l.kind}${e?.className ?? ''}`}
              role="img"
              aria-label={tip}
              pointerEvents={e ? undefined : 'none'}
              tabIndex={e ? 0 : undefined}
              data-key={e?.['data-key']}
              onPointerDown={e?.onPointerDown}
              onKeyDown={e?.onKeyDown}
            >
              <title>{tip}</title>
              {e && <rect x={-lw / 2} y={-LM_LINE / 2} width={lw} height={LM_LINE} fill="transparent" />}
              <foreignObject
                x={-lw / 2 - 10}
                y={-LM_LINE / 2 - 4}
                width={lw + 20}
                height={LM_LINE + 8}
                className="landmark-bubble"
              >
                <Chip color="warning" variant="primary" className="map-label">
                  {label}
                </Chip>
              </foreignObject>
            </g>
          );
        })}
      {renderIcons(iconSpots.filter(sp => !isTop(sp)))}
      {groupPreview.map(c => {
        const label = groupText(c),
          lw = labelWidth(label);
        const names = c.refs.map(r => nameOf(r).code).join('、');
        const o = offsetOf.get(c.key) ?? [0, 0];
        targets.push({
          key: 'g:' + c.key,
          x: c.x + o[0] * markerScale,
          y: c.y + o[1] * markerScale,
          hw: (Math.max(lw, hitSide) / 2) * markerScale,
          hh: (Math.max(LINE, hitSide) / 2) * markerScale,
          act: () => setOpenKey(c.key),
        });
        return (
          <g
            key={c.key}
            transform={`translate(${c.x},${c.y}) scale(${markerScale})`}
            data-target={'g:' + c.key}
            className={`illustration-anchor is-group${editing ? ' is-hidden-preview' : ''}`}
            role="button"
            tabIndex={editing ? undefined : 0}
            pointerEvents={editing ? 'none' : undefined}
            aria-expanded={false}
            aria-label={anchorName(label, `${c.name}（${names}）`, t('，點選展開各棟', ', select to expand'))}
            onClick={() => setOpenKey(c.key)}
            onKeyDown={ev => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                setOpenKey(c.key);
              }
            }}
          >
            <title>{t(`${c.name}（${names}），點選展開`, `${c.name} (${names})`)}</title>
            {leader(c.key)}
            <g transform={shift(c.key)}>
              <rect
                x={-Math.max(lw, hitSide) / 2}
                y={-Math.max(LINE, hitSide) / 2}
                width={Math.max(lw, hitSide)}
                height={Math.max(LINE, hitSide)}
                fill="transparent"
              />
              <g transform={`scale(${lensScale(c.x, c.y)})`}>
                <foreignObject
                  x={-lw / 2 - 20}
                  y={-LINE / 2 - 4}
                  width={lw + 40}
                  height={LINE + 8}
                  className="anchor-bubble"
                >
                  <Chip className="map-label">{label}</Chip>
                </foreignObject>
              </g>
            </g>
          </g>
        );
      })}
      {visible
        .filter(a => editing || shown.has(a.ref))
        .sort((p, q) => Number(onTop(p.ref)) - Number(onTop(q.ref)))
        .map(a => {
          const poi = nameOf(a.ref);
          const active = a.ref === focusRef;
          const chip = !!clusterOf.get(a.ref) && !active;
          const label = textOf(a.ref),
            lw = labelWidth(label),
            lh = labelHeight(label),
            badge = chip ? '' : badgeOf(a.ref, label);
          const e = edit('a:' + a.ref, !shown.has(a.ref));
          const o = offsetOf.get(a.ref) ?? [0, 0];
          targets.push({
            key: 'a:' + a.ref,
            x: a.x * w + o[0] * markerScale,
            y: a.y * h + o[1] * markerScale,
            hw: (Math.max(lw, hitSide) / 2) * markerScale,
            hh: (Math.max(lh, hitSide) / 2) * markerScale,
            act: () => onSelect(a.ref),
          });
          return (
            <g
              key={a.ref}
              transform={`translate(${a.x * w},${a.y * h}) scale(${markerScale})`}
              data-target={'a:' + a.ref}
              className={`illustration-anchor ${active ? 'is-selected' : ''}${chip ? ' is-chip' : ''}${isMulti(label) ? ' is-multi' : ''}${showCodes ? '' : ' codes-quiet'}${e?.className ?? ''}`}
              role="button"
              tabIndex={0}
              aria-label={anchorName(
                label.split(NL).join(' '),
                `${displayName(poi, language)}${chip && poi.code ? ' ' + poi.code : ''}`,
                // 已確認的熱區只代表插畫上的對應正確，仍不是導航定位，所以只在草稿時加註待校正
                a.status === 'confirmed' ? '' : t('（示範熱區，位置待校正）', ' (draft hotspot, location unverified)'),
              )}
              aria-pressed={active}
              data-key={e?.['data-key']}
              onPointerDown={e?.onPointerDown}
              onClick={editing ? undefined : () => onSelect(a.ref)}
              onKeyDown={
                e
                  ? e.onKeyDown
                  : ev => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onSelect(a.ref);
                      }
                    }
              }
            >
              <title>{displayName(poi, language)}</title>
              {leader(a.ref)}
              <g transform={shift(a.ref)}>
                <rect
                  x={-Math.max(lw, hitSide) / 2}
                  y={-Math.max(lh, hitSide) / 2}
                  width={Math.max(lw, hitSide)}
                  height={Math.max(lh, hitSide)}
                  fill="transparent"
                />
                <g transform={`scale(${active ? 1 : lensScale(a.x * w, a.y * h)})`}>
                  <foreignObject
                    x={-lw / 2 - 20}
                    y={-lh / 2 - 4}
                    width={lw + 40}
                    height={lh + 8}
                    className="anchor-bubble"
                  >
                    <Chip color={active ? 'accent' : 'default'} variant="primary" className="map-label">
                      {label.split(NL).map((line, i) => (
                        <span key={i} className="anchor-line">
                          {line}
                        </span>
                      ))}
                      {badge && (
                        <b className="anchor-badge" aria-hidden="true">
                          {badge}
                        </b>
                      )}
                    </Chip>
                  </foreignObject>
                </g>
              </g>
            </g>
          );
        })}
      {!editing &&
        pins.map(it => {
          const text = pinText(it),
            pw = pinWidth(text);
          const full = it.group
            ? `${it.group.name}（${it.group.refs.map(r => nameOf(r).code).join('、')}）`
            : displayName(nameOf(it.key), language);
          const act = it.group ? () => setOpenKey(it.group!.key) : () => onSelect(it.key);
          targets.push({
            key: 'p:' + it.key,
            x: it.x,
            y: it.y,
            hw: (Math.max(pw, hitSide) / 2) * markerScale,
            hh: (Math.max(PIN_H, hitSide) / 2) * markerScale,
            act,
          });
          return (
            <g
              key={'pin:' + it.key}
              transform={`translate(${it.x},${it.y}) scale(${markerScale})`}
              data-target={'p:' + it.key}
              className="illustration-anchor is-pin"
              role="button"
              tabIndex={0}
              aria-label={t(`${full}（縮小時只顯示代碼，點一下查看）`, `${full} (select to view)`)}
              onClick={act}
              onKeyDown={ev => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault();
                  act();
                }
              }}
            >
              <title>{full}</title>
              <rect
                x={-Math.max(pw, hitSide) / 2}
                y={-Math.max(PIN_H, hitSide) / 2}
                width={Math.max(pw, hitSide)}
                height={Math.max(PIN_H, hitSide)}
                fill="transparent"
              />
              <rect className="pin-body" x={-pw / 2} y={-PIN_H / 2} width={pw} height={PIN_H} rx={PIN_H / 2} />
              <text className="pin-text" x={0} y={4} textAnchor="middle" fontSize={11}>
                {text}
              </text>
            </g>
          );
        })}
      {renderIcons(iconSpots.filter(isTop))}
      {here && (
        <g
          transform={`translate(${here.x * w},${here.y * h}) scale(${markerScale})`}
          className="here-marker"
          aria-hidden="true"
          pointerEvents="none"
        >
          {/* 選取的正是這個站牌時，圖示已展開成名稱膠囊：不畫圓圈，標籤移到膠囊上方，避免疊在一起 */}
          {selectedRef !== hereRef && (
            <>
              <circle className="here-pulse" r={22} />
              <circle className="here-ring" r={17} />
            </>
          )}
          <foreignObject x={-60} y={selectedRef === hereRef ? -50 : -58} width={120} height={30} className="here-label">
            <Chip color="danger" variant="primary" className="map-label here-chip">
              {t('你在這裡', 'You are here')}
            </Chip>
          </foreignObject>
        </g>
      )}
    </g>
  );
}
