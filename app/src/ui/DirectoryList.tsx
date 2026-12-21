import { useEffect, useMemo, useRef } from 'react';
import type { AdminService, CampusIllustration, POI, SearchResult } from '../data/types';
import type { Campus } from '../data/campuses';
import { countBrowseItems, listGroups } from '../data/listGroups';
import type { ListGroup, ListItem } from '../data/listGroups';
import { crossCampusCode } from '../data/searchAssist';
import type { CrossCampusLookup } from '../data/searchAssist';
import { ResultCard } from './ResultCard';
import { HighlightText } from './HighlightText';
import type { PlacePhoto } from './PlaceDetail';
import { useLanguage } from './i18n';
import { UiIcon } from './UiIcon';

type DirectoryListProps = {
  campus: Campus;
  browsing: boolean;
  listCat: ListGroup | 'all';
  browse: ListItem[];
  shownBrowse: ListItem[];
  activeKey: string | null;
  results: SearchResult[];
  query: string;
  crossLookup?: CrossCampusLookup | null;
  services: AdminService[];
  unitNamesEn?: Record<string, string>;
  selectedRef: string | null;
  photos?: PlacePhoto[];
  illustration?: CampusIllustration | null;
  getPOI?: (ref: string) => POI | undefined;
  onSelectItem: (item: ListItem) => void;
  onSelectRef: (ref: string) => void;
  onSwitchCampus?: (campus: Campus, query: string, targetRef?: string) => void;
  onReset: () => void;
};

/** 清單檢視的名錄瀏覽分段、搜尋結果清單與跨校區／雙校區提示。 */
export function DirectoryList({ campus, browsing, listCat, browse, shownBrowse, activeKey, results, query, crossLookup = null, services, unitNamesEn = {}, selectedRef, photos = [], illustration = null, getPOI, onSelectItem, onSelectRef, onSwitchCampus, onReset }: DirectoryListProps) {
  const { t } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const photoByRef = useMemo(() => new Map(photos.map(ph => [ph.ref, ph])), [photos]);
  const anchorByRef = useMemo(() => new Map((illustration?.anchors ?? []).map(a => [a.ref, a])), [illustration]);
  const isErping = campus === 'erping';
  const otherCampusLabel = isErping ? t('八甲校區', 'Bajia Campus') : t('二坪山校區', 'Erping Campus');
  const otherCampusShort = isErping ? t('八甲', 'Bajia') : t('二坪山', 'Erping');

  // 切換至清單模式或外部選取地點時，自動將選中卡片捲入可視範圍
  useEffect(() => {
    if (!selectedRef && !activeKey) return;
    const card = rootRef.current?.querySelector<HTMLElement>('.result-card.selected, .college-office-btn.selected');
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedRef, activeKey, browsing, listCat]);

  const visualFor = (ref: string, poi?: POI) => {
    const target = poi ?? getPOI?.(ref);
    const parentRef = target?.buildingRef ?? target?.location?.buildingRef;
    const photo = photoByRef.get(ref) ?? (parentRef ? photoByRef.get(parentRef) : undefined) ?? null;
    const anchor = photo ? null : (anchorByRef.get(ref) ?? (parentRef ? anchorByRef.get(parentRef) : undefined) ?? null);
    return { photo, anchor };
  };

  const browseCard = (item: ListItem) => {
    const poi = getPOI?.(item.ref);
    const { photo, anchor } = visualFor(item.ref, poi);
    return (
      <ResultCard
        key={item.key}
        item={item}
        poi={poi}
        services={services}
        unitNamesEn={unitNamesEn}
        getPOI={getPOI}
        selected={item.key === activeKey}
        photo={photo}
        illustration={illustration}
        anchor={anchor}
        onSelect={() => onSelectItem(item)}
      />
    );
  };
  const chipTitle = (label: string, code?: string) => (code && label.endsWith(` (${code})`) ? label.slice(0, -(code.length + 3)) : label);

  const renderGrouped = (items: ListItem[], idPrefix: string) => {
    const groups: { key: string; label?: [string, string]; items: ListItem[] }[] = [];
    for (const item of items) {
      const key = item.subGroup ? item.subGroup[0] : '';
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.items.push(item);
      else groups.push({ key, label: item.subGroup, items: [item] });
    }
    const hasCollegeLead = items.some(i => i.role === 'college');
    const showSubHeads = (groups.length > 1 || hasCollegeLead) && groups.some(g => !!g.label);
    if (!showSubHeads) return <ul className="result-grid">{items.map(browseCard)}</ul>;
    return (
      <div className="list-subgroups">
        {groups.map((sg, idx) => {
          const lead = sg.items.find(i => i.role === 'college');
          const cards = lead ? sg.items.filter(i => i.role !== 'college') : sg.items;
          return (
            <div key={sg.key || idx} className={`list-subgroup${lead ? ' is-college' : ''}`}>
              {sg.label && (
                <div className={`list-subgroup-head${lead ? ' has-lead' : ''}`}>
                  <h4 id={`${idPrefix}-sub-${idx}`}>
                    <span>{t(sg.label[0], sg.label[1])}</span>
                    <small>{cards.length}</small>
                  </h4>
                  {lead && (
                    <button
                      type="button"
                      className={`college-office-btn${lead.key === activeKey ? ' selected' : ''}`}
                      aria-pressed={lead.key === activeKey}
                      onClick={() => onSelectItem(lead)}
                    >
                      <span>{t('院辦', 'Office')}</span>
                      {(lead.code || lead.floor) && (
                        <span className="college-office-loc">
                          {[lead.code, lead.floor].filter(Boolean).join(' ')}
                        </span>
                      )}
                      <UiIcon kind="chevronRight" size={12} />
                    </button>
                  )}
                </div>
              )}
              {cards.length > 0 && <ul className="result-grid">{cards.map(browseCard)}</ul>}
            </div>
          );
        })}
      </div>
    );
  };

  if (browsing) {
    if (listCat === 'all') {
      return (
        <div ref={rootRef} className="list-groups">
          {listGroups.map(group => {
            const items = browse.filter(item => item.group === group.id);
            if (!items.length) return null;
            return (
              <section key={group.id} className="list-group" aria-labelledby={`list-${group.id}`}>
                <h3 id={`list-${group.id}`}>
                  <span>{t(group.name, group.nameEn)}</span>
                  <small>{countBrowseItems(items)}</small>
                </h3>
                {renderGrouped(items, `list-${group.id}`)}
              </section>
            );
          })}
        </div>
      );
    }
    return <div ref={rootRef} className="list-single">{renderGrouped(shownBrowse, `list-${listCat}`)}</div>;
  }

  if (!results.length) {
    const trimmed = query.trim();
    const fallbackCode = trimmed ? crossCampusCode(trimmed, campus) : null;
    const otherOnly = crossLookup?.status === 'other_only' ? crossLookup : null;
    const targetCampus = otherOnly?.otherCampus ?? fallbackCode?.campus ?? null;
    const codeHint = otherOnly?.codeHint ?? fallbackCode;
    return (
      <div ref={rootRef} className="empty-state">
        <span className="empty-mark" aria-hidden="true"><UiIcon kind="search" size={34} /></span>
        <h3>{trimmed
          ? (targetCampus
            ? t(`目前校區找不到「${trimmed}」`, `Not on this campus: “${trimmed}”`)
            : t(`找不到「${trimmed}」`, `No match for “${trimmed}”`))
          : t('找不到符合的地點', 'No matching places')}</h3>
        {targetCampus ? (
          <div className="empty-cross-campus">
            <p className="empty-cross-title">{codeHint
              ? (codeHint.campus === 'erping'
                ? t(`${codeHint.code} 為二坪山校區教室。`, `${codeHint.code} rooms are on Erping Campus.`)
                : t(`${codeHint.code} 為八甲校區教室。`, `${codeHint.code} rooms are on Bajia Campus.`))
              : t(`此項目位於${otherCampusLabel}（${otherOnly?.otherTotal ?? 1} 筆）`, `Located on ${otherCampusLabel} (${otherOnly?.otherTotal ?? 1})`)}</p>
            {!!otherOnly?.otherSuggestions.length && (
              <div className="empty-cross-list">
                {otherOnly.otherSuggestions.map(s => {
                  const shortDetail = s.detail.split(' ｜ ')[0];
                  return (
                    <button
                      key={`empty-cross-${s.ref}-${s.kind}`}
                      type="button"
                      className="empty-cross-item"
                      onClick={() => onSwitchCampus?.(targetCampus, trimmed, s.ref)}
                    >
                      <span className="empty-cross-body">
                        <span className="empty-cross-top">
                          <span className="campus-pill-tag is-amber">{otherCampusShort}</span>
                          <span className="empty-cross-name">{chipTitle(s.label, s.code)}</span>
                          {s.code && <span className="suggest-code">{s.code}</span>}
                        </span>
                        {(s.matchReason || shortDetail) && (
                          <span className="empty-cross-detail">
                            {s.matchReason && <span className="match-reason"><HighlightText text={s.matchReason} query={trimmed} /></span>}
                            {shortDetail && <span><HighlightText text={shortDetail} query={trimmed} /></span>}
                          </span>
                        )}
                      </span>
                      <UiIcon kind="chevronRight" size={14} />
                    </button>
                  );
                })}
              </div>
            )}
            <div className="empty-actions">
              {onSwitchCampus && (
                <button type="button" onClick={() => onSwitchCampus(targetCampus, trimmed)}>
                  {otherOnly && otherOnly.otherTotal > 1
                    ? t(`切換至${otherCampusShort}查看全部 ${otherOnly.otherTotal} 筆`, `Switch to ${otherCampusShort} (${otherOnly.otherTotal})`)
                    : t(`切換至${otherCampusShort}查詢「${trimmed}」`, `Switch to ${otherCampusShort} for “${trimmed}”`)}
                </button>
              )}
              <button type="button" className="empty-secondary" onClick={onReset}>{t('回到全部地點', 'Show all places')}</button>
            </div>
          </div>
        ) : (
          <>
            <p>{t('可試試建築代號、單位名稱或常見關鍵字。', 'Try a building code, office name, or another keyword.')}</p>
            <button type="button" onClick={onReset}>{t('回到全部地點', 'Show all places')}</button>
          </>
        )}
      </div>
    );
  }

  return (
    <div ref={rootRef}>
      {crossLookup?.status === 'other_only' && (
        <div className="list-cross-banner" role="note">
          <div className="list-cross-copy">
            <strong>{t(`此項目主要位於${otherCampusLabel}`, `Primarily on ${otherCampusLabel}`)}</strong>
            <span>{t(`下方為本區相關提及；請前往${otherCampusShort}辦理：`, `Below are local mentions; head to ${otherCampusShort}:`)}</span>
          </div>
          <div className="list-dual-chips">
            {crossLookup.otherSuggestions.slice(0, 2).map(s => {
              const shortDetail = s.detail.split(' ｜ ')[0];
              return (
                <button
                  key={`list-cross-${s.ref}`}
                  type="button"
                  className="suggest-dual-chip is-amber"
                  onClick={() => onSwitchCampus?.(crossLookup.otherCampus, query.trim(), s.ref)}
                >
                  <span className="campus-pill-tag is-amber">{otherCampusShort}</span>
                  <span className="suggest-dual-name">{chipTitle(s.label, s.code)}{s.code ? ` ${s.code}` : ''}</span>
                  {s.matchReason && <span className="match-reason"><HighlightText text={s.matchReason} query={query.trim()} /></span>}
                  {shortDetail && <span className="suggest-dual-detail">{shortDetail}</span>}
                  <UiIcon kind="chevronRight" size={12} />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {crossLookup?.status === 'both' && (
        <div className="list-dual-banner" role="note">
          <div className="list-dual-copy">
            <strong>{t('兩校區皆有相關據點', 'Available on both campuses')}</strong>
            <span>{t(`${otherCampusLabel}另有 ${crossLookup.otherTotal} 處，可依實際需求確認：`, `${otherCampusLabel} also has ${crossLookup.otherTotal}:`)}</span>
          </div>
          <div className="list-dual-chips">
            {crossLookup.otherSuggestions.slice(0, 2).map(s => {
              const shortDetail = s.detail.split(' ｜ ')[0];
              return (
                <button
                  key={`list-dual-${s.ref}`}
                  type="button"
                  className="suggest-dual-chip"
                  onClick={() => onSwitchCampus?.(crossLookup.otherCampus, query.trim(), s.ref)}
                >
                  <span className="campus-pill-tag">{otherCampusShort}</span>
                  <span className="suggest-dual-name">{chipTitle(s.label, s.code)}{s.code ? ` ${s.code}` : ''}</span>
                  {s.matchReason && <span className="match-reason"><HighlightText text={s.matchReason} query={query.trim()} /></span>}
                  {shortDetail && <span className="suggest-dual-detail">{shortDetail}</span>}
                  <UiIcon kind="chevronRight" size={12} />
                </button>
              );
            })}
          </div>
        </div>
      )}
      <ul className="result-grid">
        {results.map(result => {
          const { photo, anchor } = visualFor(result.poi.ref, result.poi);
          return (
            <ResultCard
              key={result.poi.ref}
              result={result}
              query={query}
              services={services}
              unitNamesEn={unitNamesEn}
              getPOI={getPOI}
              selected={result.poi.ref === selectedRef}
              photo={photo}
              illustration={illustration}
              anchor={anchor}
              onSelect={onSelectRef}
            />
          );
        })}
      </ul>
    </div>
  );
}
