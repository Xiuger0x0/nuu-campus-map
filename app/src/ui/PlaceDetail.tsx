import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { CampusIllustration, Floor, MatchedClassroom, POI, SearchResult } from '../data/types';
import type { Campus } from '../data/campuses';
import { floorGroupMatchesFloor } from '../data/campusDerived';
import type { FloorGroup } from '../data/campusDerived';
import { CLASSROOM_SEMESTER } from '../data/classrooms';
import { matchServiceReason } from '../data/searchAssist';
import type { CounterpartItem } from '../data/searchAssist';
import { displayName } from '../data/dataProvider';
import { useLanguage } from './i18n';
import { ShareButton } from './ShareButton';
import { AlightOnly, BusTimes, BusTimesMore, liveRouteFor, stopHasTimes, useBusLive } from './BusTimes';
import type { Timetable } from '../data/timetable';
import { categoryNames, categoryNamesEn, categoryShort, categoryShortEn } from './ResultCard';
import { cleanNearText, FACILITY_LABEL } from '../data/listGroups';
import {
  enBuildingHint,
  enFacilityLocation,
  enHours,
  enParkingPermitNote,
  formatUnitLabel,
} from '../data/bilingual';
import { UnitIcon, unitIconForPoi } from './unitIcons';
import { UiIcon } from './UiIcon';
import { IconGlyph } from './facilityIcons';
import type { IconKind } from './facilityIcons';

/** 當設施標題已包含本身品類名稱（例如「提款機 ATM」「心臟電擊器（AED）」「健康中心」）時，標頭改用上層語意分類避免重複。 */
const FACILITY_GROUP_LABEL: Record<string, readonly [string, string]> = {
  atm: ['校園服務', 'Campus service'],
  aed: ['急救設備', 'Emergency'],
  health: ['醫療保健', 'Health'],
  nursing: ['校園服務', 'Campus service'],
  bookstore: ['生活服務', 'Campus service'],
  store: ['生活服務', 'Campus service'],
  dining: ['餐飲服務', 'Food & drink'],
  cafe: ['餐飲服務', 'Food & drink'],
  bus: ['交通接駁', 'Transit'],
  bike: ['公共自行車', 'Bike share'],
  parking: ['交通停車', 'Parking'],
};

export type PlacePhoto = { ref: string; image: string; alt: string; credit: string; source: string; license?: string; preview?: boolean };

/**
 * 地點詳情：頂部圖片 → 名稱 → 館內設施快連 → 樓層明細（全平台預設展開，無多餘層數提示）或設施資訊 → 固定底列（來源與更多資訊＋地圖切換／複製連結圖示）。
 */
export function PlaceDetail({ selected, parent, facilities = [], result, matchedClassroom = null, floorGroups, floorCatOf, pickNote, onClose, onSelect, illustration, focusRef, photo, headingRef, focusUnits = [], timetable = null, boardAt = null, counterparts = [], otherCampus, activeQuery = '', onSwitchCampus, onShowOnMap, onHeroTap, onExpandSheet, illustrationHero = true, unitNamesEn = {} }: {
  selected: POI; parent: POI | null | undefined; sections?: POI[]; facilities?: POI[]; result: SearchResult | undefined;
  matchedClassroom?: MatchedClassroom | null;
  floorGroups: FloorGroup[]; floorCatOf: (entry: Floor) => string; pickNote: string | null;
  onClose: (fromKeyboard?: boolean) => void; onSelect: (ref: string) => void;
  illustration: CampusIllustration | null; focusRef: string | null; photo: PlacePhoto | null; headingRef: RefObject<HTMLHeadingElement | null>;
  focusUnits?: string[];
  timetable?: Timetable | null;
  boardAt?: { ref: string; name: string } | null;
  counterparts?: CounterpartItem[];
  otherCampus?: Campus;
  activeQuery?: string;
  onSwitchCampus?: (campus: Campus, query: string, targetRef?: string) => void;
  onShowOnMap?: () => void;
  onHeroTap?: () => void;
  onExpandSheet?: (minLevel: 1 | 2) => void;
  illustrationHero?: boolean;
  unitNamesEn?: Record<string, string>;
}) {
  const { t, language } = useLanguage();
  const [moreOpen, setMoreOpen] = useState(false);
  const [manualUrl, setManualUrl] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const heroMediaRef = useRef<HTMLDivElement>(null);
  const focusKey = focusUnits.join('|');
  const classroomCodeKey = matchedClassroom?.code ?? '';
  useEffect(() => {
    setMoreOpen(false);
    setManualUrl(null);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    if (heroMediaRef.current) {
      heroMediaRef.current.style.transform = '';
      heroMediaRef.current.style.opacity = '';
    }
  }, [selected.ref]);
  useEffect(() => {
    if (focusKey || classroomCodeKey) {
      document.querySelector('.floor-list .unit-focus, .floor-list .classroom-focus-item')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selected.ref, focusKey, classroomCodeKey]);

  // 內文捲動視差：頂部圖片以較慢速度隨捲動隱入玻璃標題後方（尊重減少動態設定）
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const apply = () => {
      raf = 0;
      const media = heroMediaRef.current;
      if (!media) return;
      const hero = media.parentElement;
      const h = hero?.offsetHeight || 150;
      const y = Math.min(Math.max(body.scrollTop, 0), h);
      if (y <= 0.5) {
        media.style.transform = '';
        media.style.opacity = '';
      } else {
        media.style.transform = `translate3d(0, ${(y * 0.38).toFixed(1)}px, 0)`;
        media.style.opacity = (1 - (y / h) * 0.28).toFixed(3);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      body.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [selected.ref, photo?.image, illustrationHero]);

  const name = displayName(selected, language);
  const unitLabel = (unit: string) => formatUnitLabel(unit, unitNamesEn, language);
  const busStop = selected.kind === 'facility' && selected.type === 'bus' && stopHasTimes(timetable, selected.ref) ? timetable : null;
  const alightNote = selected.kind === 'facility' && selected.type === 'bus' ? timetable?.alightOnly?.[selected.ref] ?? null : null;
  const live = useBusLive(busStop ? liveRouteFor(busStop, selected.ref) : null);

  // 保留連續樓層（含無登錄資料的佔位樓層）；非數字樓層（如全棟「—」）只在有單位時顯示
  const shownGroups = floorGroups.filter(group => {
    const hasUnits = group.entries.some(entry => entry.units.length > 0);
    const hasMatchedClassroom = !!matchedClassroom?.floor && floorGroupMatchesFloor(group.f, matchedClassroom.floor);
    if (group.f === '—') return hasUnits;
    return hasUnits || group.missing || hasMatchedClassroom;
  });
  const facilityLabel = selected.kind === 'facility' && selected.type ? (selected.type === 'bus' ? ['公車站牌', 'Bus stop'] as const : FACILITY_LABEL[selected.type]) : undefined;
  const rawCategory = facilityLabel ? t(facilityLabel[0], facilityLabel[1]) : t(categoryNames[selected.cat], categoryNamesEn[selected.cat]);
  const titleRepeatsCategory = !!facilityLabel && name.toLowerCase().includes(rawCategory.toLowerCase());
  const fallbackGroup = selected.type ? FACILITY_GROUP_LABEL[selected.type] : undefined;
  const categoryText = titleRepeatsCategory && fallbackGroup ? t(fallbackGroup[0], fallbackGroup[1]) : rawCategory;
  // 只顯示建築真實棟別代碼，不再為 ATM / AED 偽造重複代碼膠囊；英文館名若已附 (代碼) 亦不重複
  const code = selected.code ?? '';
  const showCode = !!code && !(language === 'en' && name.endsWith(`(${code})`));

  const unitKind = unitIconForPoi(selected);
  const facilityIconKind = selected.kind === 'facility' && selected.type ? (selected.type as IconKind) : null;
  const cleanNear = cleanNearText(selected.near);
  const displayNear = language === 'en'
    ? (enFacilityLocation(selected, parent ? displayName(parent, 'en') : undefined) || '')
    : cleanNear;
  const displayHours = language === 'en' ? enHours(selected.hours) : (selected.hours ?? '');
  // 停車場次要說明只保留對使用者有用的辦理資訊（如停車證洽詢），略過內部核對註記
  const parkingExtra = (() => {
    if (selected.type !== 'parking' || !selected.near) return '';
    if (language === 'en') return enParkingPermitNote(selected.near);
    const match = selected.near.match(/停車證[^。]*/);
    return match ? match[0].trim() : '';
  })();
  const buildingHintEn = language === 'en' && !selected.nameEn ? enBuildingHint(selected.ref) : '';
  const showSource = !!selected.source && !(busStop && selected.source === busStop.source);
  const hasMoreInfo = !!(busStop || parkingExtra || (alightNote && displayNear) || showSource || photo);

  return <>
    <button className="place-close" aria-label={t('關閉地點詳情', 'Close details')} onClick={e => onClose(e.detail === 0)}><UiIcon kind="close" size={15} /></button>
    <div ref={bodyRef} className="place-body">
      {(photo || illustrationHero) && <PlaceHero illustration={illustration} focusRef={focusRef} photo={photo} name={name} mediaRef={heroMediaRef} onTap={onHeroTap} />}
      <div className={`place-head cat-${selected.cat}${facilityIconKind ? ` is-facility is-facility-${facilityIconKind}` : ''}`}>
        <div className="place-meta">
          <span className="detail-category">
            {facilityIconKind ? (
              <svg className="detail-facility-icon" width="14" height="14" viewBox="-12 -12 24 24" aria-hidden="true" focusable="false">
                <IconGlyph kind={facilityIconKind} />
              </svg>
            ) : unitKind ? (
              <UnitIcon kind={unitKind} size={14} className="unit-inline-icon" />
            ) : null}
            {categoryText}
          </span>
        </div>
        <h2 tabIndex={-1} ref={headingRef}>
          {name}
          {showCode && <span className="code-chip">{code}</span>}
        </h2>
        {language === 'en' && (selected.nameEn || name !== selected.name) && <p className="place-sub" lang="zh-Hant">{selected.name}</p>}
        {buildingHintEn && <p className="place-sub">{buildingHintEn}</p>}
      </div>
      {!matchedClassroom && pickNote && <p className="pick-note">{pickNote}</p>}
      {matchedClassroom && (
        <div className={`match-callout is-classroom${matchedClassroom.hasIndex && !matchedClassroom.listed ? ' is-unlisted' : ''}`}>
          <span>{t('符合的教室代碼', 'Matched classroom')}</span>
          <strong>
            <span className="classroom-callout-code">{matchedClassroom.code}</span>
            {matchedClassroom.hasIndex && (
              <em className={`classroom-status-tag${matchedClassroom.listed ? ' is-listed' : ' is-unlisted'}`}>
                {matchedClassroom.listed
                  ? t(`${CLASSROOM_SEMESTER} 已收錄`, `Listed (${CLASSROOM_SEMESTER})`)
                  : t('開課表未見', 'Not in schedule')}
              </em>
            )}
            <small>{matchedClassroom.floor ?? t('樓層未定', 'Floor TBD')}</small>
          </strong>
          <p className="classroom-callout-note">
            {matchedClassroom.hasIndex
              ? matchedClassroom.listed
                ? matchedClassroom.floor
                  ? t(`依代碼推算位於 ${matchedClassroom.floor}，房號在樓層內位置尚未建檔。`, `Estimated ${matchedClassroom.floor} by room code; exact room location is not mapped yet.`)
                  : t('已收錄於課表教室清單，此代碼不適用標準樓層推算且樓層內位置尚未建檔。', 'Listed in schedule; floor cannot be inferred from this code and exact room location is not mapped yet.')
                : matchedClassroom.floor
                  ? t(`${CLASSROOM_SEMESTER} 開課表未見此房號，依代碼推算位於 ${matchedClassroom.floor}，請以選課系統為準。`, `Not found in the ${CLASSROOM_SEMESTER} schedule; estimated ${matchedClassroom.floor}. Check your course schedule.`)
                  : t(`${CLASSROOM_SEMESTER} 開課表未見此房號，請以選課系統為準。`, `Not found in the ${CLASSROOM_SEMESTER} schedule; check your course schedule.`)
              : matchedClassroom.floor
                ? t(`依代碼推算位於 ${matchedClassroom.floor}；二坪山開課教室清單尚未建檔，房號位置未建檔。`, `Estimated ${matchedClassroom.floor} by room code; Erping classroom list is not indexed yet.`)
                : t('二坪山開課教室清單尚未建檔，此代碼不適用標準樓層推算。', 'Erping classroom list is not indexed yet; floor cannot be inferred from this code.')}
          </p>
        </div>
      )}
      {!!result?.matchedServices.length && (
        <div className="match-callout">
          <span>{t('對應承辦單位', 'Matching service')}</span>
          {result.matchedServices.map(s => {
            const reason = activeQuery ? matchServiceReason(s, activeQuery, language, unitNamesEn) : null;
            return (
              <strong key={s.unit}>
                <span>{unitLabel(s.unit)}</span>
                {reason && <em className="match-reason">{reason}</em>}
                <small>{s.floor}</small>
              </strong>
            );
          })}
        </div>
      )}
      {parent && (
        <div className="parent-building-bar">
          <span className="parent-building-label">{t('所屬大樓', 'Building')}</span>
          <button type="button" className="parent-building-btn" onClick={() => onSelect(parent.ref)}>
            <span>{displayName(parent, language)}</span>
            {parent.code && <span className="parent-building-code">{parent.code}</span>}
            <UiIcon kind="chevronRight" size={12} />
          </button>
        </div>
      )}
      {!!counterparts.length && otherCampus && (
        <div className="detail-dual-bar" role="note">
          <p className="detail-dual-head">
            <strong>{t(`${otherCampus === 'erping' ? '二坪山' : '八甲'}校區亦有據點`, `Also on ${otherCampus === 'erping' ? 'Erping' : 'Bajia'} Campus`)}</strong>
          </p>
          <div className="detail-dual-list">
            {counterparts.map(item => (
              <button
                key={item.ref}
                type="button"
                className="detail-dual-chip"
                onClick={() => onSwitchCampus?.(otherCampus, activeQuery, item.ref)}
              >
                <span className="campus-pill-tag">{otherCampus === 'erping' ? t('二坪山', 'Erping') : t('八甲', 'Bajia')}</span>
                <span className="detail-dual-body">
                  <span className="detail-dual-name">{displayName(item, language)}{item.code ? ` ${item.code}` : ''}</span>
                  {(item.matchReason || item.detail) && (
                    <span className="detail-dual-sub">
                      {item.matchReason && <span className="match-reason">{item.matchReason}</span>}
                      {item.detail && <span>{item.detail}</span>}
                    </span>
                  )}
                </span>
                <UiIcon kind="chevronRight" size={12} />
              </button>
            ))}
          </div>
        </div>
      )}
      {!!facilities.length && selected.kind !== 'facility' && (
        <section className="building-facilities" aria-label={t('館內與附屬設施', 'Facilities in this building')}>
          <span className="building-facilities-label">{t('館內設施', 'Inside')}</span>
          <div className="building-facilities-list">
            {facilities.map(f => (
              <button key={f.ref} type="button" className={`facility-link is-${f.type ?? 'other'}`} onClick={() => onSelect(f.ref)}>
                {f.type && (
                  <svg className="facility-link-icon" width="13" height="13" viewBox="-12 -12 24 24" aria-hidden="true" focusable="false">
                    <IconGlyph kind={f.type as IconKind} />
                  </svg>
                )}
                <span>{displayName(f, language)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {alightNote && timetable ? (
        <AlightOnly note={alightNote} boardAt={boardAt ?? { ref: timetable.baseStop, name: t('八甲圓環站', 'Bajia Roundabout Stop') }} onSelect={onSelect} />
      ) : busStop ? (
        <BusTimes timetable={busStop} stopRef={selected.ref} live={live} onOpenFull={() => onExpandSheet?.(2)} />
      ) : selected.kind === 'facility' ? (
        <dl className="place-facts">
          <div><dt>{t('位置', 'Location')}</dt><dd>{displayNear || t('詳見校區地圖', 'See campus map')}</dd></div>
          {displayHours && <div><dt>{t('時間', 'Hours')}</dt><dd>{displayHours}</dd></div>}
        </dl>
      ) : (
        <section className="floor-section" aria-label={t('樓層與單位', 'Floors & offices')}>
          {shownGroups.length ? (
            <ol className="floor-list">
              {shownGroups.map(group => {
                const units = [...new Set(group.entries.flatMap(entry => entry.units))];
                const classroomOnFloor = !!matchedClassroom?.floor && floorGroupMatchesFloor(group.f, matchedClassroom.floor);
                const isEmpty = units.length === 0 && !classroomOnFloor;
                const matched = !isEmpty && group.entries.some(entry =>
                  result?.matchedServices.some(s => s.floor === group.f && (s.ref === selected.ref || s.ref === entry.sectionRef)) ||
                  result?.matchedFloors.some(f => f.f === group.f && f.sectionRef === entry.sectionRef),
                );
                const floorCats = [...new Set(group.entries.map(floorCatOf))].filter(c => c !== selected.cat);
                const focused = units.some(unit => focusUnits.includes(unit));
                const floorTitle = group.f === '—' ? t('全棟', 'All') : group.f;
                return (
                  <li key={group.f} className={`floor-row${matched || focused || classroomOnFloor ? ' floor-match' : ''}${isEmpty ? ' is-empty' : ''}`}>
                    <div className="floor-side">
                      <span className="floor-number">{floorTitle}</span>
                      {!isEmpty && floorCats.map(c => (
                        <span key={c} className={`floor-tag cat-${c}`}>{t(categoryShort[c], categoryShortEn[c])}</span>
                      ))}
                    </div>
                    <div className="floor-body">
                      {isEmpty ? (
                        <span className="floor-placeholder" aria-label={t('無登錄資料', 'No units listed')}>--</span>
                      ) : (
                        <ul className="floor-units">
                          {classroomOnFloor && matchedClassroom && (
                            <li className="unit-focus classroom-focus-item">
                              {t(`教室 ${matchedClassroom.code}`, `Room ${matchedClassroom.code}`)}
                            </li>
                          )}
                          {units.map(unit => {
                            const label = unitLabel(unit);
                            return (
                              <li key={unit} className={focusUnits.includes(unit) ? 'unit-focus' : undefined} lang={language === 'en' && label === unit ? 'zh-Hant' : undefined}>
                                {label}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="place-empty">{t('尚無樓層明細', 'No floor details yet')}</p>
          )}
        </section>
      )}
    </div>
    <div className="place-footer">
      {hasMoreInfo && moreOpen && (
        <div id="place-more-panel" className="place-more-panel">
          {busStop && <BusTimesMore timetable={busStop} stopRef={selected.ref} live={live} near={displayNear || undefined} />}
          {parkingExtra && <p className="place-note">{parkingExtra}</p>}
          {alightNote && displayNear && <p className="place-note"><strong>{t('位置', 'Location')}</strong>{language === 'en' ? ': ' : '　'}{displayNear}</p>}
          {showSource && <p className="place-note"><a className="inline-link" href={selected.source} target="_blank" rel="noreferrer">{selected.source?.includes('youbike.com.tw') ? t('YouBike 苗栗官方站點', 'YouBike Miaoli official stations') : t('校方名錄來源', 'Official directory')}<UiIcon kind="external" size={11} /></a></p>}
          {photo && <p className="place-note">{t('照片來源：', 'Photo: ')}<a className="inline-link" href={photo.source} target="_blank" rel="noreferrer">{photo.credit}<UiIcon kind="external" size={11} /></a>{photo.license ? (language === 'en' ? ` (${photo.license})` : `（${photo.license}）`) : ''}</p>}
        </div>
      )}
      <div className="place-actions">
        {hasMoreInfo ? (
          <button
            type="button"
            className="place-more-toggle"
            aria-expanded={moreOpen}
            aria-controls="place-more-panel"
            onClick={() => {
              const next = !moreOpen;
              setMoreOpen(next);
              if (next) onExpandSheet?.(1);
            }}
          >
            <span>{t('來源與更多資訊', 'Sources & more')}</span>
            <UiIcon kind={moreOpen ? 'chevronDown' : 'chevronUp'} size={12} className="place-more-chevron" />
          </button>
        ) : <span />}
        <div className="place-actions-right">
          {onShowOnMap && (
            <button type="button" className="show-on-map" onClick={onShowOnMap}>
              <UiIcon kind="map" size={15} />
              {t('在地圖上看', 'View on map')}
            </button>
          )}
          <ShareButton poiRef={selected.ref} name={name} onManualUrl={setManualUrl} />
        </div>
      </div>
      {manualUrl && (
        <input className="share-manual" readOnly value={manualUrl} aria-label={t('地點連結，請手動複製', 'Place link, copy manually')} onFocus={e => e.currentTarget.select()} autoFocus />
      )}
    </div>
  </>;
}

// 頂部圖片：支援捲動視差，手機抽屜拉高時同步平順展露完整實景照（不再開啟獨立燈箱）
function PlaceHero({ illustration, focusRef, photo, name, mediaRef, onTap }: {
  illustration: CampusIllustration | null;
  focusRef: string | null;
  photo: PlacePhoto | null;
  name: string;
  mediaRef: RefObject<HTMLDivElement | null>;
  onTap?: () => void;
}) {
  const { t } = useLanguage();
  const base = import.meta.env?.BASE_URL ?? '/';
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const photoSrc = photo ? `${base}${photo.image}` : null;

  if (photo && photoSrc && failedSrc !== photoSrc) {
    return (
      <figure
        className={`place-hero is-photo${onTap ? ' is-tappable' : ''}`}
        onClick={onTap ? () => { if (window.matchMedia('(max-width: 720px)').matches) onTap(); } : undefined}
      >
        <div ref={mediaRef} className="place-hero-media">
          <img src={photoSrc} alt={photo.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSrc(photoSrc)} />
        </div>
        {photo.preview && <figcaption>{t('示意照', 'Preview')}</figcaption>}
      </figure>
    );
  }
  const anchor = illustration?.anchors.find(a => a.ref === focusRef);
  if (!illustration || !anchor) return null;
  const W = illustration.width, H = illustration.height;
  const boundsWidth = illustration.bounds ? illustration.bounds[2] - illustration.bounds[0] : W;
  const cw = Math.min(W, Math.round(boundsWidth * 0.34));
  const ch = Math.min(H, Math.round(cw * 190 / 360));
  const x = Math.min(Math.max(anchor.x * W - cw / 2, 0), W - cw);
  const y = Math.min(Math.max(anchor.y * H - ch / 2, 0), H - ch);
  const pinRadius = Math.max(6, Math.round(cw * 0.02));
  return (
    <figure className="place-hero is-illustration">
      <div ref={mediaRef} className="place-hero-media">
        <svg viewBox={`${x} ${y} ${cw} ${ch}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={t(`${name}周邊示意`, `Map area around ${name}`)}>
          <image href={`${base}${illustration.image}`} width={W} height={H} />
          <circle cx={anchor.x * W} cy={anchor.y * H} r={pinRadius} className="place-hero-pin" />
        </svg>
      </div>
    </figure>
  );
}
