import { useEffect } from 'react';
import { Alert, Button, Chip, CloseButton, Table, Link } from '@heroui/react';
import { CodeChip } from './CodeChip';
import { MoreSection } from './MoreSection';
import type { RefObject } from 'react';
import type { CampusIllustration, Floor, POI, SearchResult } from '../data/types';
import { displayName } from '../data/dataProvider';
import { useLanguage } from './i18n';
import { ShareButton } from './ShareButton';
import { AlightOnly, BusTimes, BusTimesMore, liveRouteFor, stopHasTimes, useBusLive } from './BusTimes';
import type { Timetable } from '../data/timetable';
import { categoryNames, categoryNamesEn, categoryShort, categoryShortEn } from './ResultCard';
import { FACILITY_LABEL } from '../data/listGroups';

import type { PlacePhoto } from '../data/staticData';
export type { PlacePhoto };
type FloorGroup = { f: string; entries: Floor[] };

/**
 * 地點詳情（已選取）：頂部圖片 → 名稱 → 主要資訊（建築：樓層與單位；設施：位置與時間）→ 其他資訊（預設闔上）→ 底部操作列。
 * 圖片優先用 data/photos.json 的實景照片（附來源）；沒有照片時以插畫裁出地點周邊、明確標示「插畫示意」，不以插畫冒充實景。
 */
export function PlaceDetail({
  selected,
  parent,
  sections,
  result,
  floorGroups,
  floorCatOf,
  pickNote,
  expanded,
  onToggleExpanded,
  onClose,
  onSelect,
  illustration,
  focusRef,
  photo,
  headingRef,
  focusUnits = [],
  timetable = null,
  boardAt = null,
  onShowOnMap,
  illustrationHero = true,
  unitNamesEn = {},
}: {
  selected: POI;
  parent: POI | null | undefined;
  sections: POI[];
  result: SearchResult | undefined;
  floorGroups: FloorGroup[];
  floorCatOf: (entry: Floor) => string;
  pickNote: string | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onClose: () => void;
  onSelect: (ref: string) => void;
  illustration: CampusIllustration | null;
  focusRef: string | null;
  photo: PlacePhoto | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** 從清單點系所／教室卡進來時，要標示的單位（同樓層整列淡綠底、單位本身加粗） */
  focusUnits?: string[];
  /** 站牌表定時刻（data/bus-timetable.json）；只有站牌會用到 */
  timetable?: Timetable | null;
  /** 只能下車的站：建議改去搭乘的鄰近站牌 */
  boardAt?: { ref: string; name: string } | null;
  /** 清單模式：切到地圖並保留選取 */
  onShowOnMap?: () => void;
  /** 沒有實景照片時是否以插畫裁圖當頂部圖片：地圖模式不需要（地圖上已標出位置），清單模式才用來示意位置 */
  illustrationHero?: boolean;
  /** 單位英文名（英文介面顯示；查無則沿用中文） */
  unitNamesEn?: Record<string, string>;
}) {
  const { t, language } = useLanguage();
  const focusKey = focusUnits.join('|');
  // 標示的樓層不在可視範圍時捲到它（詳情卡內捲動，不動整頁）
  useEffect(() => {
    if (focusKey)
      document.querySelector('.floor-list .unit-focus')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selected.ref, focusKey]);
  const name = displayName(selected, language);
  const unitLabel = (unit: string) => (language === 'en' ? (unitNamesEn[unit] ?? unit) : unit);
  // 站牌：主要資訊只留「下一班」與 5815 即時，位置、說明、完整時刻表與來源收進「其他資訊」
  const busStop =
    selected.kind === 'facility' && selected.type === 'bus' && stopHasTimes(timetable, selected.ref) ? timetable : null;
  // 只能下車的站（事務組路線圖）：不列發車時間，只提示改到可上車的站
  const alightNote =
    selected.kind === 'facility' && selected.type === 'bus' ? (timetable?.alightOnly?.[selected.ref] ?? null) : null;
  const live = useBusLive(busStop ? liveRouteFor(busStop, selected.ref) : null);
  // 沒有登錄單位的樓層不列（只會是一列空白）；樓層數與列出的列數一致
  const shownGroups = floorGroups.filter(group => group.entries.some(entry => entry.units.length));
  const floorCount = shownGroups.length;
  // 設施類別用具體名稱（公車站牌、超商…），不用籠統的「校園服務」
  const facilityLabel =
    selected.kind === 'facility' && selected.type
      ? selected.type === 'bus'
        ? (['公車站牌', 'Bus stop'] as const)
        : FACILITY_LABEL[selected.type]
      : undefined;
  const code = selected.code || (selected.type === 'aed' ? 'AED' : selected.type === 'atm' ? 'ATM' : '');
  // 關閉鈕固定在卡片右上；頂部圖片放進捲動區，往下捲時圖片捲走、名稱黏在上方
  return (
    <>
      <CloseButton className="place-close" aria-label={t('關閉地點詳情', 'Close details')} onPress={onClose} />
      <div className="place-body">
        {(photo || illustrationHero) && (
          <PlaceHero illustration={illustration} focusRef={focusRef} photo={photo} name={name} />
        )}
        <div className={`place-head cat-${selected.cat}`}>
          <div className="place-meta">
            <span className="detail-category">
              {facilityLabel
                ? t(facilityLabel[0], facilityLabel[1])
                : t(categoryNames[selected.cat], categoryNamesEn[selected.cat])}
            </span>
            {code && <CodeChip code={code} />}
          </div>
          <h2 tabIndex={-1} ref={headingRef}>
            {name}
          </h2>
          {language === 'en' && selected.nameEn && (
            <p className="place-sub" lang="zh-Hant">
              {selected.name}
            </p>
          )}
        </div>
        {pickNote && (
          <Alert status="warning" className="pick-note">
            <Alert.Content>
              <Alert.Description>{pickNote}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        {!!result?.matchedServices.length && (
          <Alert status="accent" className="match-callout">
            <Alert.Content>
              <Alert.Title>{t('您要找的業務', 'Matching service')}</Alert.Title>
              {result.matchedServices.map(s => (
                <Alert.Description key={s.unit}>
                  <strong>{unitLabel(s.unit)}</strong> {t('位於', 'Floor')} {s.floor}
                </Alert.Description>
              ))}
            </Alert.Content>
          </Alert>
        )}
        {alightNote && timetable ? (
          <AlightOnly
            note={alightNote}
            boardAt={boardAt ?? { ref: timetable.baseStop, name: '八甲圓環站' }}
            onSelect={onSelect}
          />
        ) : busStop ? (
          <BusTimes timetable={busStop} stopRef={selected.ref} live={live} />
        ) : selected.kind === 'facility' ? (
          <dl className="place-facts">
            <div>
              <dt>{t('位置', 'Location')}</dt>
              <dd>
                {(selected.type === 'parking' ? selected.near?.split('。')[0] : selected.near) ||
                  t('位置待確認', 'Location pending')}
              </dd>
            </div>
            {selected.hours && (
              <div>
                <dt>{t('時間', 'Hours')}</dt>
                <dd>{selected.hours}</dd>
              </div>
            )}
          </dl>
        ) : (
          <>
            {/* 3 層以內直接全部列出，不需要展開鈕 */}
            {floorCount > 3 && (
              <p className="detail-summary">
                {t(`共 ${floorCount} 個樓層有登錄單位`, `${floorCount} floors listed`)}
                <Button
                  variant="ghost"
                  size="sm"
                  className="detail-expand"
                  aria-expanded={expanded}
                  onPress={onToggleExpanded}
                >
                  {expanded ? t('收合', 'Collapse') : t('顯示全部樓層', 'Show all floors')}
                </Button>
              </p>
            )}
            <section className="floor-section" aria-label={t('樓層與單位', 'Floors & offices')}>
              {shownGroups.length ? (
                <Table variant="secondary" className="floor-list">
                  <Table.ScrollContainer>
                    <Table.Content aria-label={t('樓層與單位', 'Floors & offices')}>
                      <Table.Header>
                        <Table.Column isRowHeader>{t('樓層', 'Floor')}</Table.Column>
                        <Table.Column>{t('單位', 'Offices')}</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {shownGroups.map(group => {
                          const matched = group.entries.some(
                            entry =>
                              result?.matchedServices.some(
                                s => s.floor === group.f && (s.ref === selected.ref || s.ref === entry.sectionRef),
                              ) ||
                              result?.matchedFloors.some(f => f.f === group.f && f.sectionRef === entry.sectionRef),
                          );
                          // 建築分區（a/b/c 區）是內部資料結構，對用戶是干擾：同樓層各分區的單位直接合併成一份清單
                          const units = [...new Set(group.entries.flatMap(entry => entry.units))];
                          // 只標記與整棟主分類不同的樓層使用屬性（如行政大樓中的教學層）
                          const floorCats = [...new Set(group.entries.map(floorCatOf))].filter(c => c !== selected.cat);
                          const focused = units.some(unit => focusUnits.includes(unit));
                          return (
                            <Table.Row
                              key={group.f}
                              id={group.f}
                              className={matched || focused ? 'floor-match' : undefined}
                            >
                              <Table.Cell className="floor-number">
                                {group.f}
                                {floorCats.map(c => (
                                  <Chip key={c} size="sm" color="accent" variant="soft">
                                    {t(categoryShort[c], categoryShortEn[c])}
                                  </Chip>
                                ))}
                              </Table.Cell>
                              <Table.Cell>
                                <ul className="floor-units">
                                  {units.map(unit => (
                                    <li
                                      key={unit}
                                      className={focusUnits.includes(unit) ? 'unit-focus' : undefined}
                                      lang={language === 'en' && !unitNamesEn[unit] ? 'zh-Hant' : undefined}
                                    >
                                      {unitLabel(unit)}
                                    </li>
                                  ))}
                                </ul>
                              </Table.Cell>
                            </Table.Row>
                          );
                        })}
                      </Table.Body>
                    </Table.Content>
                  </Table.ScrollContainer>
                </Table>
              ) : (
                <p className="place-empty">{t('目前尚無樓層明細。', 'No floor details yet.')}</p>
              )}
            </section>
          </>
        )}
        <MoreSection className="place-more" title={t('其他資訊', 'More info')}>
          {parent && (
            <div className="building-links">
              <span>{t('所屬大樓', 'Building')}</span>
              <Button variant="outline" size="sm" onPress={() => onSelect(parent.ref)}>
                {parent.name} · {parent.code}
              </Button>
            </div>
          )}
          {busStop && <BusTimesMore timetable={busStop} stopRef={selected.ref} live={live} near={selected.near} />}
          {/* 停車場：主要區塊只留位置第一句，示意說明與停車證窗口收在這裡 */}
          {selected.type === 'parking' && selected.near?.includes('。') && (
            <p className="place-note">{selected.near.slice(selected.near.indexOf('。') + 1)}</p>
          )}
          {alightNote && selected.near && (
            <p className="place-note">
              <strong>{t('位置', 'Location')}</strong>　{selected.near}
            </p>
          )}
          {!busStop && !alightNote && selected.type !== 'parking' && (
            <p className="place-note">
              {selected.kind !== 'facility'
                ? t('僅列已收錄單位的樓層，不代表建築總樓層數。', 'Only listed floors are shown.')
                : selected.hours
                  ? t('時間依校方公告，可能異動；以現場為準。', 'Hours from official notices; may change.')
                  : t('位置依校園名錄所載；目前未提供營業時間。', 'Location from the directory; hours unavailable.')}
              {!selected.geometryId && t('精確地圖位置待確認。', ' Exact map location pending confirmation.')}
            </p>
          )}
          {selected.source && !(busStop && selected.source === busStop.source) && (
            <p className="place-note">
              <Link href={selected.source} target="_blank" rel="noreferrer">
                {t('資料來源', 'Source')} ↗
              </Link>
            </p>
          )}
          {photo && (
            <p className="place-note">
              {t('照片', 'Photo')}：
              <Link href={photo.source} target="_blank" rel="noreferrer">
                {photo.credit} ↗
              </Link>
            </p>
          )}
          <p className="place-note place-ref">
            {t('資料代碼', 'Reference')} <code>{selected.ref}</code>
          </p>
        </MoreSection>
      </div>
      {/* 底部操作列：之後要加的動作（例如導航、回報錯誤）都放這裡 */}
      <div className="place-actions">
        {onShowOnMap && (
          <Button variant="primary" size="sm" className="show-on-map" onPress={onShowOnMap}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M2.5 5.2 7 3.5l6 2 4.5-1.7v11L13 16.5l-6-2-4.5 1.7Z" />
              <path d="M7 3.5v11M13 5.5v11" />
            </svg>
            {t('在地圖上看', 'View on map')}
          </Button>
        )}
        <ShareButton poiRef={selected.ref} name={selected.name} />
      </div>
    </>
  );
}

// 頂部圖片：實景照片優先；沒有就從插畫裁出地點周邊並標示「插畫示意」
function PlaceHero({
  illustration,
  focusRef,
  photo,
  name,
}: {
  illustration: CampusIllustration | null;
  focusRef: string | null;
  photo: PlacePhoto | null;
  name: string;
}) {
  const { t } = useLanguage();
  const base = import.meta.env?.BASE_URL ?? '/';
  if (photo)
    return (
      <figure className="place-hero is-photo">
        <img src={`${base}${photo.image}`} alt={photo.alt} loading="lazy" />
        <figcaption>
          <Chip size="sm">{t('實景照片', 'Photo')}</Chip>
        </figcaption>
      </figure>
    );
  const anchor = illustration?.anchors.find(a => a.ref === focusRef);
  if (!illustration || !anchor) return null;
  const W = illustration.width,
    H = illustration.height,
    cw = 360,
    ch = 190;
  const x = Math.min(Math.max(anchor.x * W - cw / 2, 0), W - cw),
    y = Math.min(Math.max(anchor.y * H - ch / 2, 0), H - ch);
  return (
    <figure className="place-hero is-illustration">
      <svg
        viewBox={`${x} ${y} ${cw} ${ch}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label={t(`${name}周邊的插畫示意`, `Illustration around ${name}`)}
      >
        <image href={`${base}${illustration.image}`} width={W} height={H} />
        <circle cx={anchor.x * W} cy={anchor.y * H} r={7} className="place-hero-pin" />
      </svg>
      <figcaption>
        <Chip size="sm">{t('插畫示意・實景照片待補', 'Illustration · photo pending')}</Chip>
      </figcaption>
    </figure>
  );
}
