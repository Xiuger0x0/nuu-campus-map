import { useState } from 'react';
import { useLanguage } from './i18n';
import { displayName, normalizeQuery } from '../data/dataProvider';
import { FACILITY_LABEL, summaryOf } from '../data/listGroups';
import type { ListItem } from '../data/listGroups';
import {
  enBuildingHint,
  enFacilityLocation,
  enHours,
  enServiceSummary,
  formatUnitLabel,
} from '../data/bilingual';
import { CLASSROOM_SEMESTER } from '../data/classrooms';
import { matchPoiReason, matchServiceReason } from '../data/searchAssist';
import type { AdminService, CampusIllustration, IllustrationAnchor, POI, SearchResult } from '../data/types';
import type { PlacePhoto } from './PlaceDetail';
import { UnitIcon, unitIconForPoi } from './unitIcons';
import { UiIcon } from './UiIcon';
import { HighlightText } from './HighlightText';

export const categoryNames: Record<string, string> = { teaching: '教學空間', admin: '行政單位', dining: '餐飲', dorm: '學生宿舍', service: '校園服務', research: '研究單位', culture: '文化空間' };

export const categoryNamesEn: Record<string, string> = { teaching: 'Teaching', admin: 'Administration', dining: 'Food', dorm: 'Dormitory', service: 'Services', research: 'Research', culture: 'Culture' };

// 精簡標籤：用於樓層使用屬性標記（空間有限）。
export const categoryShort: Record<string, string> = { teaching: '教學', admin: '行政', dining: '餐飲', dorm: '宿舍', service: '服務', research: '研究', culture: '文化' };
export const categoryShortEn: Record<string, string> = { teaching: 'Teaching', admin: 'Admin', dining: 'Food', dorm: 'Dorm', service: 'Service', research: 'Research', culture: 'Culture' };

const groupLabel = { admin: ['行政單位', 'Office'], teaching: ['系所・教室', 'Department'], dining: ['餐飲・設施', 'Facility'], other: ['其他', 'Other'] } as const;

/** 卡片左側縮圖：優先顯示建築／地點照片，無照片時以插畫熱區裁切或代碼佔位示意。 */
function CardThumb({ photo, illustration, anchor, fallbackLabel }: {
  photo?: PlacePhoto | null;
  illustration?: CampusIllustration | null;
  anchor?: IllustrationAnchor | null;
  fallbackLabel: string;
}) {
  const base = import.meta.env?.BASE_URL ?? '/';
  const src = photo ? `${base}${photo.image}` : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (src && failedSrc !== src) {
    return (
      <span className="card-thumb is-photo" aria-hidden="true">
        <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />
      </span>
    );
  }
  if (illustration && anchor) {
    const W = illustration.width;
    const H = illustration.height;
    const boundsWidth = illustration.bounds ? illustration.bounds[2] - illustration.bounds[0] : W;
    const size = Math.min(W, H, Math.round(boundsWidth * 0.24));
    const x = Math.min(Math.max(anchor.x * W - size / 2, 0), W - size);
    const y = Math.min(Math.max(anchor.y * H - size / 2, 0), H - size);
    const r = Math.max(6, Math.round(size * 0.045));
    return (
      <span className="card-thumb is-map" aria-hidden="true">
        <svg viewBox={`${x} ${y} ${size} ${size}`} preserveAspectRatio="xMidYMid slice">
          <image href={`${base}${illustration.image}`} width={W} height={H} />
          <circle cx={anchor.x * W} cy={anchor.y * H} r={r} className="place-hero-pin" />
        </svg>
      </span>
    );
  }
  return (
    <span className="card-thumb is-fallback" aria-hidden="true">
      <span>{fallbackLabel}</span>
    </span>
  );
}

/**
 * 清單圖卡：左側縮圖預覽＋右側類別、棟別代碼、名稱與 1–2 行摘要（整張可點）。
 * 瀏覽時傳 item（listGroups 的分組卡片）；搜尋時傳 result，命中的單位與樓層取代摘要並標亮關鍵字。
 */
export function ResultCard({ result, item, poi, query = '', services = [], unitNamesEn = {}, getPOI, selected, onSelect, photo = null, illustration = null, anchor = null }: {
  result?: SearchResult;
  item?: ListItem;
  poi?: POI;
  query?: string;
  services?: AdminService[];
  unitNamesEn?: Record<string, string>;
  getPOI?: (ref: string) => POI | undefined;
  selected: boolean;
  onSelect: (ref: string) => void;
  photo?: PlacePhoto | null;
  illustration?: CampusIllustration | null;
  anchor?: IllustrationAnchor | null;
}) {
  const { t, language } = useLanguage();
  const p = result?.poi;
  const targetPoi = p ?? poi;
  const unitKind = targetPoi ? unitIconForPoi(targetPoi) : null;
  const q = normalizeQuery(query);
  const unitLabel = (unit: string) => formatUnitLabel(unit, unitNamesEn, language);

  // 搜尋時整合命中的業務與樓層單位（去重、開頭吻合者優先，並附命中原因避免跨業務關聯造成疑惑）
  const matches = (() => {
    if (!result) return [];
    const list: { name: string; location: string; reason?: string }[] = [];
    const seen = new Set<string>();
    if (result.matchedClassroom) {
      const c = result.matchedClassroom;
      const statusReason = c.hasIndex
        ? (c.listed ? t(`${CLASSROOM_SEMESTER} 教室`, `${CLASSROOM_SEMESTER} room`) : t('開課表未見', 'Not in schedule'))
        : t('依代碼推算', 'By room code');
      list.push({
        name: t(`教室 ${c.code}`, `Room ${c.code}`),
        location: c.floor ?? t('樓層未定', 'Floor TBD'),
        reason: statusReason,
      });
    }
    for (const s of result.matchedServices) {
      if (seen.has(s.unit)) continue;
      seen.add(s.unit);
      list.push({ name: unitLabel(s.unit), location: s.floor, reason: matchServiceReason(s, query, language, unitNamesEn) ?? undefined });
    }
    if (q) {
      const floorHits = result.matchedFloors
        .flatMap(f => f.units
          .filter(u => normalizeQuery(u).includes(q) || normalizeQuery(formatUnitLabel(u, unitNamesEn, 'en')).includes(q))
          .map(u => ({ name: unitLabel(u), location: f.f })))
        .sort((a, b) => Number(normalizeQuery(b.name).startsWith(q)) - Number(normalizeQuery(a.name).startsWith(q)));
      for (const hit of floorHits) {
        if (seen.has(hit.name)) continue;
        seen.add(hit.name);
        list.push(hit);
      }
    }
    return list;
  })();
  const poiMatchReason = result && !matches.length && query ? matchPoiReason(result.poi, query, language, unitNamesEn) : null;

  const ref = item?.ref ?? p!.ref;
  const title = (() => {
    if (item) {
      if (language !== 'en') return item.title;
      if (item.units?.length) {
        if (item.key.endsWith('/classroom')) {
          return item.units.map(u => formatUnitLabel(u, unitNamesEn, 'en')).join(' · ');
        }
        const rawUnit = item.units[0];
        const translated = unitNamesEn[item.title] ?? formatUnitLabel(rawUnit, unitNamesEn, 'en');
        if (translated) return translated.replace(/\s+Office$/i, '');
        return item.title;
      }
      return targetPoi ? displayName(targetPoi, 'en') : item.title;
    }
    return displayName(p!, language);
  })();

  const code = item ? item.code : p!.code ?? '';
  const [zh, en] = item
    ? item.label ?? groupLabel[item.group]
    : p!.kind === 'facility' && p!.type && FACILITY_LABEL[p!.type]
      ? FACILITY_LABEL[p!.type]
      : [categoryNames[p!.cat], categoryNamesEn[p!.cat]];
  // 瀏覽清單已有分組標題：卡片只在有更細的類別時才標，且避免與標題本身重複（例如 ATM／AED／健康中心）
  const rawCategory = item && !item.label ? '' : t(zh, en);
  const category = rawCategory && targetPoi?.kind === 'facility' && title.toLowerCase().includes(rawCategory.toLowerCase()) ? '' : rawCategory;

  const parentPoi = targetPoi?.location?.buildingRef ? getPOI?.(targetPoi.location.buildingRef) : undefined;
  const parentEn = parentPoi ? displayName(parentPoi, 'en') : undefined;

  const summary = (() => {
    if (language === 'en' && targetPoi) {
      if (item?.units?.length) {
        const buildingEn = targetPoi.nameEn ? displayName(targetPoi, 'en') : (enBuildingHint(targetPoi.ref) || targetPoi.name);
        if (item.key.endsWith('/classroom')) return `${buildingEn} · Search room codes directly`;
        const floor = item.floor ?? item.summary.match(/\b(B?\d+F)\b/)?.[1];
        // 已在學院分組底下：館名即學院名時精簡顯示棟別與樓層
        if (item.subGroup && targetPoi.nameEn && targetPoi.nameEn === item.subGroup[1]) {
          return [item.code ? `Bldg. ${item.code}` : '', floor].filter(Boolean).join(' · ');
        }
        return [buildingEn, floor].filter(Boolean).join(' · ');
      }
      if (targetPoi.kind === 'facility') {
        const loc = enFacilityLocation(targetPoi, parentEn);
        if (loc) return loc;
        const typeEn = targetPoi.type ? FACILITY_LABEL[targetPoi.type]?.[1] : '';
        return typeEn || categoryNamesEn[targetPoi.cat] || '';
      }
      if (targetPoi.cat === 'dorm') {
        const extras = [...new Set(targetPoi.floors.flatMap(f => f.units).filter(u => !/宿舍/.test(u)))];
        if (extras.length) return extras.slice(0, 2).map(u => formatUnitLabel(u, unitNamesEn, 'en')).join(' · ');
        return /教職員/.test(targetPoi.name) ? 'Faculty & staff housing' : 'Student dormitory';
      }
      const svcEn = enServiceSummary(targetPoi, services);
      if (svcEn) return svcEn;
      const hintEn = enBuildingHint(targetPoi.ref);
      if (hintEn) return hintEn;
      const enUnits = [...new Set(targetPoi.floors.flatMap(f => f.units).map(u => formatUnitLabel(u, unitNamesEn, 'en')).filter(Boolean))];
      if (enUnits.length) return enUnits.slice(0, 2).join(' · ');
      return categoryNamesEn[targetPoi.cat] ?? '';
    }
    return item?.summary ?? summaryOf(p!, services);
  })();

  const showCode = !!code && !(language === 'en' && title.endsWith(`(${code})`));
  const fallbackLabel = code || (targetPoi?.type === 'aed' ? 'AED' : targetPoi?.type === 'atm' ? 'ATM' : title.slice(0, 2));
  const cardSummaryText = (() => {
    if (language === 'en') return summary;
    if (item?.group === 'teaching' && item.meta) {
      return item.key.endsWith('/classroom') ? `${item.meta}・可直接搜教室代碼` : item.meta;
    }
    if (item?.location) return item.location;
    return summary;
  })();
  const cardMetaText = language === 'en'
    ? (targetPoi?.kind === 'facility' && targetPoi.hours ? enHours(targetPoi.hours, true) : '')
    : (item?.location && item?.meta ? item.meta : '');

  return <li>
    <button className={`result-card has-thumb cat-${item ? item.group : p!.cat} ${selected ? 'selected' : ''}`} aria-pressed={selected} onClick={() => onSelect(ref)}>
      <CardThumb photo={photo} illustration={illustration} anchor={anchor} fallbackLabel={fallbackLabel} />
      <span className="card-main">
        {(category || showCode || unitKind) && (
          <span className="card-top">
            {category ? (
              <span className="card-category">
                {unitKind && <UnitIcon kind={unitKind} size={12} className="unit-inline-icon" />}
                {category}
              </span>
            ) : unitKind ? (
              <span className="card-category is-icon-only">
                <UnitIcon kind={unitKind} size={12} className="unit-inline-icon" />
              </span>
            ) : null}
            {showCode && (
              <>
                {category && <span className="card-meta-sep" aria-hidden="true">·</span>}
                <span className="code-tag">{code}</span>
              </>
            )}
          </span>
        )}
        <span className="card-name">
          <span className="card-name-text">{query ? <HighlightText text={title} query={query} /> : title}</span>
        </span>
        {matches.length ? <span className="card-matches">{matches.slice(0, 2).map((match, index) => (
          <span className="card-match" key={`${match.location}/${match.name}/${index}`}>
            <span className="card-match-main">
              {match.reason && <span className="match-reason"><HighlightText text={match.reason} query={query} /></span>}
              <span>{query ? <HighlightText text={match.name} query={query} /> : match.name}</span>
            </span>
            <small>{match.location}</small>
          </span>
        ))}</span>
          : (poiMatchReason || cardSummaryText) && (
            <span className="card-summary">
              {poiMatchReason && <span className="match-reason"><HighlightText text={poiMatchReason} query={query} /></span>}
              {cardSummaryText && <span>{cardSummaryText}</span>}
            </span>
          )}
        {!matches.length && cardMetaText && <span className="card-meta-line">{cardMetaText}</span>}
      </span>
      <span className="card-disclosure" aria-hidden="true"><UiIcon kind="chevronRight" size={14} /></span>
    </button>
  </li>;
}
