import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AdminService, CampusIllustration, IllustrationAnchor, POI, SearchResult } from '../data/types';
import type { Campus } from '../data/campuses';
import { suggestions, similar, crossCampusLookup, relatedRoomsForQuery } from '../data/searchAssist';
import type { Suggestion } from '../data/searchAssist';
import { FACILITY_LABEL } from '../data/listGroups';
import type { PlacePhoto } from './PlaceDetail';
import { categoryShort, categoryShortEn } from './ResultCard';
import { UnitIcon, unitIconForPoi } from './unitIcons';
import { UiIcon } from './UiIcon';
import { HighlightText } from './HighlightText';
import { useLanguage } from './i18n';
import { displayName } from '../data/dataProvider';

type Provider = { pois: POI[]; search: (query: string) => SearchResult[]; getPOI: (ref: string) => POI | undefined; services?: AdminService[]; unitNamesEn?: Record<string, string> };

// 搜尋框空白時的常用地點（各校區實際存在的 ref；名錄裡找不到的自動略過）
const QUICK: Record<string, string[]> = {
  bajia: ['BJ-BUS-1', 'BJ-L1', 'BJ-I1', 'BJ-G2', 'BJ-DINE-YT', 'BJ-HEALTH-1'],
  erping: ['EP-BUS-1', 'EP-H1', 'EP-C1', 'EP-DINE-M2', 'EP-STORE-1', 'EP-HEALTH-1'],
};
type Recent = { ref: string; label: string; code?: string };
const recentKey = (campus: string) => `nuu-recent-${campus}`;
// 最近查詢只存在這台裝置的瀏覽器；無痕或封鎖儲存時就不顯示
function readRecent(campus: string): Recent[] {
  try { const v = JSON.parse(localStorage.getItem(recentKey(campus)) ?? '[]'); return Array.isArray(v) ? v.filter(r => r && typeof r.ref === 'string' && typeof r.label === 'string').slice(0, 4) : []; } catch { return []; }
}
function saveRecent(campus: string, item: Recent) {
  try { localStorage.setItem(recentKey(campus), JSON.stringify([item, ...readRecent(campus).filter(r => r.ref !== item.ref || r.label !== item.label)].slice(0, 4))); } catch { /* 無法儲存時略過 */ }
}
function clearRecent(campus: string) {
  try { localStorage.removeItem(recentKey(campus)); } catch { /* 無法儲存時略過 */ }
}



/** 建議列左側精簡縮圖（照片 → 插畫熱區裁切 → 代碼／類別佔位）。 */
function SuggestThumb({ photo, illustration, anchor, fallback, isClassroom }: {
  photo?: PlacePhoto | null;
  illustration?: CampusIllustration | null;
  anchor?: IllustrationAnchor | null;
  fallback: string;
  isClassroom?: boolean;
}) {
  const base = import.meta.env?.BASE_URL ?? '/';
  const src = photo ? `${base}${photo.image}` : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (src && failedSrc !== src) {
    return (
      <span className={`suggest-thumb is-photo${isClassroom ? ' is-classroom' : ''}`} aria-hidden="true">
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
    const r = Math.max(6, Math.round(size * 0.05));
    return (
      <span className={`suggest-thumb is-map${isClassroom ? ' is-classroom' : ''}`} aria-hidden="true">
        <svg viewBox={`${x} ${y} ${size} ${size}`} preserveAspectRatio="xMidYMid slice">
          <image href={`${base}${illustration.image}`} width={W} height={H} />
          <circle cx={anchor.x * W} cy={anchor.y * H} r={r} className="place-hero-pin" />
        </svg>
      </span>
    );
  }
  return (
    <span className={`suggest-thumb is-fallback${isClassroom ? ' is-classroom' : ''}`} aria-hidden="true">
      <span>{fallback}</span>
    </span>
  );
}

/**
 * 搜尋框：輸入即列建議（同名多棟以代碼與系所區分）、方向鍵選（自動捲入可視區）、Enter 選定；
 * 課表教室代碼帶到建築（跨校區時提供一鍵切換）；地圖模式亦提供「在清單查看全部結果」銜接。
 */
export function SearchBox({ provider, otherProvider = null, draft, setDraft, onPick, onSubmitText, onShowAllInList, onNoResult, preferPick, hasActiveQuery = false, onSwitchCampus, photos = [], illustration = null }: {
  provider: Provider | null; otherProvider?: Provider | null; draft: string; setDraft: (value: string) => void;
  onPick: (s: Suggestion, query: string) => void;
  onSubmitText: (query: string) => void;
  onShowAllInList?: (query: string) => void;
  onNoResult: () => void; preferPick: boolean; hasActiveQuery?: boolean;
  onSwitchCampus?: (campus: Campus, query: string, targetRef?: string) => void;
  photos?: PlacePhoto[];
  illustration?: CampusIllustration | null;
}) {
  const { t, language } = useLanguage();
  // 英文介面：建議列已獨立顯示棟別代碼，去除重複的 (代碼) 後綴讓排版更俐落
  const nameFor = (s: Suggestion, targetProvider: Provider | null = provider) => {
    if (s.kind !== 'result' || language !== 'en') return s.label;
    const poi = targetProvider?.getPOI(s.ref);
    if (poi?.nameEn) return poi.nameEn;
    return s.code && s.label.endsWith(` (${s.code})`) ? s.label.slice(0, -(s.code.length + 3)) : s.label;
  };
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // 手機：搜尋欄平常收起，只在頂部列留一顆放大鏡；聚焦時展開成整列（桌面一律展開，此狀態不影響）
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // 手機滑動建議清單時自動收起虛擬鍵盤，但保留清單展開，方便單手瀏覽完整建議
  const suggestTouching = useRef(false);
  const keyboardDismissed = useRef(false);
  const suggestTouchY = useRef<number | null>(null);
  useEffect(() => {
    const endTouch = () => {
      suggestTouching.current = false;
      suggestTouchY.current = null;
    };
    window.addEventListener('pointerup', endTouch, true);
    window.addEventListener('pointercancel', endTouch, true);
    window.addEventListener('touchend', endTouch, true);
    window.addEventListener('touchcancel', endTouch, true);
    return () => {
      window.removeEventListener('pointerup', endTouch, true);
      window.removeEventListener('pointercancel', endTouch, true);
      window.removeEventListener('touchend', endTouch, true);
      window.removeEventListener('touchcancel', endTouch, true);
    };
  }, []);
  const mobile = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches;
  const collapse = () => {
    suggestTouching.current = false;
    keyboardDismissed.current = false;
    suggestTouchY.current = null;
    setOpen(false);
    setActive(-1);
    setExpanded(false);
    input.current?.blur();
  };

  // 手機彈出虛擬鍵盤時依 visualViewport 動態縮放建議清單最大高度，避免下半部結果被鍵盤遮住
  useEffect(() => {
    const el = form.current;
    if (!el || !expanded || !mobile()) {
      el?.style.removeProperty('--search-suggest-max');
      return;
    }
    const vv = window.visualViewport;
    const syncHeight = () => {
      const vh = vv?.height ?? window.innerHeight;
      const top = el.getBoundingClientRect().bottom;
      const avail = Math.max(150, Math.round(vh - top - 16));
      el.style.setProperty('--search-suggest-max', `${Math.min(avail, 460)}px`);
    };
    syncHeight();
    vv?.addEventListener('resize', syncHeight);
    vv?.addEventListener('scroll', syncHeight);
    window.addEventListener('resize', syncHeight);
    return () => {
      vv?.removeEventListener('resize', syncHeight);
      vv?.removeEventListener('scroll', syncHeight);
      window.removeEventListener('resize', syncHeight);
      el.style.removeProperty('--search-suggest-max');
    };
  }, [expanded]);

  const onSuggestTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    suggestTouching.current = true;
    suggestTouchY.current = e.touches[0]?.clientY ?? null;
  };
  const onSuggestTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!mobile() || suggestTouchY.current === null) return;
    const y = e.touches[0]?.clientY;
    if (y !== undefined && Math.abs(y - suggestTouchY.current) > 8 && document.activeElement === input.current) {
      keyboardDismissed.current = true;
      input.current?.blur();
    }
  };
  const text = draft.trim();
  const campus: Campus | '' = provider?.pois[0]?.campus ?? '';
  const items = useMemo(() => provider && text ? suggestions(text, provider, 8, language) : [], [provider, text, language]);
  const relatedRooms = useMemo(() => provider && text ? relatedRoomsForQuery(text, provider, language) : null, [provider, text, language]);
  const [roomsExpanded, setRoomsExpanded] = useState(false);
  useEffect(() => { setRoomsExpanded(false); }, [relatedRooms?.buildingRef]);
  const totalMatches = useMemo(() => {
    if (!provider || !text) return 0;
    const res = provider.search(text);
    const hasDirect = (res[0]?.score ?? 0) >= 80;
    return (hasDirect ? res.filter(r => r.score >= 55) : res).length;
  }, [provider, text]);
  const cross = useMemo(
    () => (campus && text ? crossCampusLookup(text, campus, provider, otherProvider, 3, language) : null),
    [campus, text, provider, otherProvider, language],
  );
  // 教室代碼或已確認在另一校區有明確命中時，不列本區相近地點干擾
  const near = useMemo(
    () => (provider && text && !items.length && cross?.status !== 'other_only' && !/^[A-Za-z]\d/.test(text) ? similar(text, provider) : []),
    [provider, text, items.length, cross?.status],
  );
  const show = open && !!text && !!provider;
  const [recent, setRecent] = useState<Recent[]>([]);
  // 空白時的起點：最近查詢＋常用地點
  const showStart = open && !text && !!provider;
  const quick = useMemo(() => provider ? (QUICK[campus] ?? []).map(ref => provider.getPOI(ref)).filter((p): p is POI => !!p) : [], [provider, campus]);

  const option = (i: number) => `search-option-${i}`;
  // 鍵盤方向鍵瀏覽建議時，確保作用中選項自動捲入可視區
  useEffect(() => {
    if (!show || active < 0) return;
    document.getElementById(option(active))?.scrollIntoView({ block: 'nearest' });
  }, [active, show]);

  // 全域快捷鍵：按 / 或 Cmd/Ctrl+K 快速聚焦搜尋欄
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !inField) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const photoByRef = useMemo(() => new Map(photos.map(ph => [ph.ref, ph])), [photos]);
  const anchorByRef = useMemo(() => new Map((illustration?.anchors ?? []).map(a => [a.ref, a])), [illustration]);
  const visualFor = (ref: string) => {
    const poi = provider?.getPOI(ref);
    const parentRef = poi?.buildingRef ?? poi?.location?.buildingRef;
    const photo = photoByRef.get(ref) ?? (parentRef ? photoByRef.get(parentRef) : undefined) ?? null;
    const anchor = photo ? null : (anchorByRef.get(ref) ?? (parentRef ? anchorByRef.get(parentRef) : undefined) ?? null);
    return { poi, photo, anchor };
  };

  const kindTagFor = (s: Suggestion, poi?: POI) => {
    if (s.kind === 'classroom') return t('教室', 'Room');
    if (!poi) return '';
    if (poi.kind === 'facility' && poi.type && FACILITY_LABEL[poi.type]) {
      const [zh, en] = FACILITY_LABEL[poi.type];
      return t(zh, en);
    }
    return t(categoryShort[poi.cat] ?? '', categoryShortEn[poi.cat] ?? '');
  };

  const choose = (s: Suggestion) => {
    keyboardDismissed.current = false;
    setOpen(false); setActive(-1);
    if (campus) saveRecent(campus, { ref: s.ref, label: s.label, code: s.code });
    onPick(s, text); input.current?.blur(); setExpanded(false);
  };
  const keepMouseFocus = (e: React.PointerEvent) => { if (e.pointerType === 'mouse') e.preventDefault(); };
  const startItem = (p: { ref: string; label: string; code?: string }, key: string) => <button type="button" key={key} className="start-chip"
    onPointerDown={keepMouseFocus} onClick={() => choose({ kind: 'result', ref: p.ref, label: p.label, code: p.code, detail: '' })}>
    {p.label}{p.code && <small>{p.code}</small>}</button>;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text) { onSubmitText(''); return; }
    if (active >= 0 && items[active]) { choose(items[active]); return; }
    if (!items.length) { onNoResult(); setOpen(true); return; }
    if (preferPick) choose(items[0]); else { setOpen(false); onSubmitText(text); if (mobile()) collapse(); }
  };
  const clearQuery = () => {
    keyboardDismissed.current = false;
    setDraft('');
    setActive(-1);
    setOpen(true);
    if (!preferPick || hasActiveQuery) onSubmitText('');
    input.current?.focus();
  };
  const switchToOther = (targetCampus: Campus, targetRef?: string) => {
    if (!onSwitchCampus) return;
    keyboardDismissed.current = false;
    setOpen(false);
    setActive(-1);
    setExpanded(false);
    input.current?.blur();
    onSwitchCampus(targetCampus, text, targetRef);
  };
  const isErping = campus === 'erping';
  const otherCampusLabel = isErping ? t('八甲校區', 'Bajia Campus') : t('二坪山校區', 'Erping Campus');
  const otherCampusShort = isErping ? t('八甲', 'Bajia') : t('二坪山', 'Erping');
  const showMoreInList = preferPick ? totalMatches > 1 && !!onShowAllInList : totalMatches > items.length;
  return (
    <>
      {expanded && <div className="search-backdrop" aria-hidden="true" onPointerDown={e => { e.preventDefault(); collapse(); }} />}
      <form ref={form} className={`search-form${expanded ? ' is-open' : ''}`} role="search" onSubmit={submit}
        // 焦點離開整個搜尋欄（且非手機滑動清單自動收鍵盤）才收起
        onBlur={e => {
          if (suggestTouching.current || (mobile() && keyboardDismissed.current)) return;
          const next = e.relatedTarget as Node | null;
          if (next && form.current?.contains(next)) return;
          setTimeout(() => {
            if (!suggestTouching.current && !(mobile() && keyboardDismissed.current) && !form.current?.contains(document.activeElement)) setExpanded(false);
          }, 150);
        }}>
        <button type="button" className="search-close" aria-label={t('收起搜尋', 'Close search')} onPointerDown={keepMouseFocus} onClick={collapse}>
          <UiIcon kind="back" size={18} />
        </button>
        <label htmlFor="campus-search" className="sr-only">{t('搜尋建築、單位或要辦的事', 'Search buildings, offices or services')}</label>
        <span className="search-symbol" aria-hidden="true"><UiIcon kind="search" size={15} /></span>
        <input ref={input} id="campus-search" type="search" enterKeyHint="search" value={draft} autoComplete="off" maxLength={160}
          placeholder={t('搜尋建築、單位或教室代碼', 'Search buildings, offices or room codes')}
          role="combobox" aria-expanded={show} aria-controls="search-suggest" aria-autocomplete="list" aria-activedescendant={show && active >= 0 ? option(active) : undefined}
          onChange={e => { setDraft(e.target.value); setOpen(true); setActive(-1); }}
          onFocus={() => { keyboardDismissed.current = false; setOpen(true); setExpanded(true); if (campus) setRecent(readRecent(campus)); }}
          onBlur={e => {
            if (suggestTouching.current || (mobile() && keyboardDismissed.current)) return;
            const next = e.relatedTarget as Node | null;
            if (next && form.current?.contains(next)) return;
            setTimeout(() => {
              if (!suggestTouching.current && !(mobile() && keyboardDismissed.current) && !form.current?.contains(document.activeElement)) setOpen(false);
            }, 120);
          }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              if (!items.length) return;
              e.preventDefault(); setOpen(true);
              setActive(i => e.key === 'ArrowDown' ? (i + 1) % items.length : i <= 0 ? items.length - 1 : i - 1);
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              if (mobile() && !open) collapse();
              else if (open) { setOpen(false); setActive(-1); }
              else input.current?.blur();
            }
          }} />
        {!draft && <kbd className="search-kbd" aria-hidden="true">/</kbd>}
        {!!draft && (
          <button type="button" className="search-clear" aria-label={t('清除搜尋', 'Clear search')} onPointerDown={e => e.preventDefault()} onClick={clearQuery}>
            <UiIcon kind="close" size={13} />
          </button>
        )}
        <button type="submit" disabled={!provider} aria-label={t('搜尋', 'Search')}><UiIcon kind="search" size={14} /><span className="search-btn-text">{t('搜尋', 'Search')}</span></button>
        {showStart && (!!recent.length || !!quick.length) && <div className="search-suggest search-start" role="group" aria-label={t('快速前往', 'Quick picks')} onPointerDown={() => { suggestTouching.current = true; }} onTouchStart={onSuggestTouchStart} onTouchMove={onSuggestTouchMove}>
          {!!recent.length && <>
            <div className="start-head">
              <p className="start-title">{t('最近查詢', 'Recent')}</p>
              <button type="button" className="start-clear" onPointerDown={keepMouseFocus} onClick={() => { if (campus) clearRecent(campus); setRecent([]); }}>{t('清除', 'Clear')}</button>
            </div>
            <div className="start-chips">{recent.map((r, i) => {
              const poi = provider?.getPOI(r.ref);
              return startItem({ ref: r.ref, label: poi ? displayName(poi, language).split('／')[0] : r.label, code: r.code ?? poi?.code }, `r${i}`);
            })}</div>
          </>}
          {!!quick.length && <><p className="start-title">{t('常用地點', 'Popular')}</p><div className="start-chips">{quick.map(p => startItem({ ref: p.ref, label: displayName(p, language).split('／')[0], code: p.code }, p.ref))}</div></>}
          <p className="start-hint">{isErping
            ? t('可搜代碼（H1、C1）、單位或需求（住宿、多益）', 'Try a code (H1, C1), office, or task (housing, TOEIC)')
            : t('可搜代碼（L1、A1）、單位或需求（報修、成績單）', 'Try a code (L1, A1), office, or task (transcript, Wi-Fi)')}</p>
        </div>}
        {show && <div id="search-suggest" className="search-suggest" role="listbox" aria-label={t('搜尋建議', 'Suggestions')} onPointerDown={() => { suggestTouching.current = true; }} onTouchStart={onSuggestTouchStart} onTouchMove={onSuggestTouchMove}>
          {!!items.length && cross?.status === 'other_only' && (
            <div className="suggest-cross suggest-cross-top-banner" role="note">
              <p className="suggest-cross-head">{t(`此服務位於${otherCampusLabel}`, `Located on ${otherCampusLabel}`)}</p>
              {!!cross.otherSuggestions.length && (
                <div className="suggest-cross-list">
                  {cross.otherSuggestions.slice(0, 2).map(s => {
                    const title = nameFor(s, otherProvider);
                    const shortDetail = s.detail.split(' ｜ ')[0];
                    return (
                      <button
                        key={`cross-top-${s.ref}-${s.kind}`}
                        type="button"
                        className="suggest-cross-item"
                        onPointerDown={keepMouseFocus}
                        onClick={() => switchToOther(cross.otherCampus, s.ref)}
                      >
                        <span className="suggest-cross-body">
                          <span className="suggest-cross-top">
                            <span className="campus-pill-tag is-amber">{otherCampusShort}</span>
                            <span className="suggest-cross-title">{title}</span>
                            {s.code && <span className="suggest-code">{s.code}</span>}
                          </span>
                          {(s.matchReason || shortDetail) && (
                            <span className="suggest-cross-detail">
                              {s.matchReason && <span className="match-reason"><HighlightText text={s.matchReason} query={text} /></span>}
                              {shortDetail && <span><HighlightText text={shortDetail} query={text} /></span>}
                            </span>
                          )}
                        </span>
                        <UiIcon kind="chevronRight" size={14} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {items.map((s, i) => {
            const { poi, photo, anchor } = visualFor(s.ref);
            const title = nameFor(s);
            const kindTag = kindTagFor(s, poi);
            const unitKind = poi ? unitIconForPoi(poi) : null;
            const detailParts = s.detail ? s.detail.split(' ｜ ') : [];
            const fallback = s.code || (poi?.type === 'aed' ? 'AED' : poi?.type === 'atm' ? 'ATM' : title.slice(0, 2));
            return (
              <div key={`${s.ref}-${s.kind}-${s.label}-${s.matchReason ?? ''}`} id={option(i)} role="option" aria-selected={i === active}
                className={`suggest-item${s.kind === 'classroom' ? ' is-classroom' : ''}`}
                onPointerDown={keepMouseFocus} onClick={() => choose(s)} onMouseEnter={() => setActive(i)}>
                <SuggestThumb photo={photo} illustration={illustration} anchor={anchor} fallback={fallback} isClassroom={s.kind === 'classroom'} />
                <span className="suggest-body">
                  <span className="suggest-top">
                    <span className="suggest-main">
                      <span className="suggest-title"><HighlightText text={title} query={text} /></span>
                      {s.code && <span className="suggest-code">{s.code}</span>}
                    </span>
                    {kindTag && (
                      <span className="suggest-kind">
                        {unitKind && <UnitIcon kind={unitKind} size={12} className="unit-inline-icon" />}
                        {kindTag}
                      </span>
                    )}
                  </span>
                  {(s.matchReason || detailParts.length > 0) && (
                    <span className="suggest-detail">
                      {s.matchReason && (
                        <span className="match-reason">
                          <HighlightText text={s.matchReason} query={text} />
                        </span>
                      )}
                      {detailParts.map((part, idx) => (
                        <span key={idx} className="suggest-detail-part">
                          <HighlightText text={part} query={text} />
                        </span>
                      ))}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
          {relatedRooms && (
            <div className="suggest-rooms" role="group" aria-label={t(`${relatedRooms.buildingCode} 關聯教室代碼`, `${relatedRooms.buildingCode} related rooms`)}>
              <div className="suggest-rooms-head">
                <strong>{relatedRooms.isPrefixHelper
                  ? t(`${relatedRooms.buildingCode} 關聯教室代碼`, `${relatedRooms.buildingCode} classroom codes`)
                  : t(`${relatedRooms.buildingCode} 關聯教室與房號`, `${relatedRooms.buildingCode} rooms`)}</strong>
                <span>{relatedRooms.rangeHint ?? t(`共 ${relatedRooms.totalCount} 筆`, `${relatedRooms.totalCount}`)}</span>
              </div>
              <div className="suggest-rooms-chips">
                {(roomsExpanded ? relatedRooms.chips : relatedRooms.chips.slice(0, 8)).map(chip => (
                  <button
                    key={`${chip.kind}-${chip.code}`}
                    type="button"
                    className={`suggest-room-chip is-${chip.kind}`}
                    onPointerDown={keepMouseFocus}
                    onClick={() => {
                      if (chip.fillQuery) {
                        setDraft(chip.fillQuery);
                        setOpen(true);
                        setActive(-1);
                        input.current?.focus();
                      } else if (chip.suggestion) {
                        choose(chip.suggestion);
                      }
                    }}
                  >
                    <span className="suggest-room-code">{chip.code}</span>
                    {chip.sub && <span className="suggest-room-sub">{chip.sub}</span>}
                  </button>
                ))}
                {relatedRooms.chips.length > 8 && (
                  <button
                    type="button"
                    className="suggest-room-toggle"
                    onPointerDown={keepMouseFocus}
                    onClick={() => setRoomsExpanded(v => !v)}
                  >
                    {roomsExpanded
                      ? t('收合', 'Less')
                      : t(`+${relatedRooms.chips.length - 8} 全部`, `+${relatedRooms.chips.length - 8} more`)}
                  </button>
                )}
              </div>
              {relatedRooms.isPrefixHelper && (
                <p className="suggest-rooms-hint">
                  {t(
                    `點樓層前綴或直接續輸房號，例如 ${relatedRooms.buildingCode}-${relatedRooms.chips[0]?.fillQuery?.slice(-1) ?? '1'}01`,
                    `Tap a floor prefix or continue typing a room number, e.g. ${relatedRooms.buildingCode}-${relatedRooms.chips[0]?.fillQuery?.slice(-1) ?? '1'}01`,
                  )}
                </p>
              )}
            </div>
          )}
          {cross?.status === 'both' && (
            <div className="suggest-dual" role="note">
              <p className="suggest-dual-head">
                <strong>{t(`${otherCampusLabel}也有相關結果`, `Also on ${otherCampusLabel}`)}</strong>
                <span>{t('點選切換校區', 'Tap to switch')}</span>
              </p>
              <div className="suggest-dual-chips">
                {cross.otherSuggestions.slice(0, 2).map(s => {
                  const title = nameFor(s, otherProvider);
                  const shortDetail = s.detail.split(' ｜ ')[0];
                  return (
                    <button
                      key={`dual-${s.ref}`}
                      type="button"
                      className="suggest-dual-chip"
                      onPointerDown={keepMouseFocus}
                      onClick={() => switchToOther(cross.otherCampus, s.ref)}
                    >
                      <span className="suggest-dual-body">
                        <span className="suggest-dual-top">
                          <span className="campus-pill-tag">{otherCampusShort}</span>
                          <span className="suggest-dual-name">{title}</span>
                          {s.code && <span className="suggest-code">{s.code}</span>}
                        </span>
                        {(s.matchReason || shortDetail) && (
                          <span className="suggest-dual-detail">
                            {s.matchReason && <span className="match-reason"><HighlightText text={s.matchReason} query={text} /></span>}
                            {shortDetail && <span><HighlightText text={shortDetail} query={text} /></span>}
                          </span>
                        )}
                      </span>
                      <UiIcon kind="chevronRight" size={14} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {showMoreInList && (
            <button type="button" className="suggest-more" onPointerDown={keepMouseFocus} onClick={() => {
              keyboardDismissed.current = false;
              setOpen(false);
              setActive(-1);
              if (preferPick && onShowAllInList) onShowAllInList(text);
              else onSubmitText(text);
              if (mobile()) collapse();
              else input.current?.blur();
            }}>
              {preferPick
                ? t(`在清單查看全部 ${totalMatches} 筆結果`, `View all ${totalMatches} in list`)
                : t(`查看全部 ${totalMatches} 筆結果`, `View all ${totalMatches} results`)}
            </button>
          )}
          {!items.length && <div className="suggest-empty" role="note">
            <p><strong>{cross?.status === 'other_only'
              ? t(`目前校區找不到「${text}」`, `Not on this campus: “${text}”`)
              : t(`找不到「${text}」`, `No match for “${text}”`)}</strong></p>
            {cross?.status === 'other_only' && (
              <div className="suggest-cross">
                <p className="suggest-cross-head">
                  {cross.codeHint
                    ? (cross.codeHint.campus === 'erping'
                      ? t(`${cross.codeHint.code} 為二坪山校區教室。`, `${cross.codeHint.code} rooms are on Erping Campus.`)
                      : t(`${cross.codeHint.code} 為八甲校區教室。`, `${cross.codeHint.code} rooms are on Bajia Campus.`))
                    : t(`此項目位於${otherCampusLabel}`, `Located on ${otherCampusLabel}`)}
                </p>
                {!!cross.otherSuggestions.length && (
                  <div className="suggest-cross-list">
                    {cross.otherSuggestions.map(s => {
                      const title = nameFor(s, otherProvider);
                      const shortDetail = s.detail.split(' ｜ ')[0];
                      return (
                        <button
                          key={`cross-${s.ref}-${s.kind}-${s.label}`}
                          type="button"
                          className="suggest-cross-item"
                          onPointerDown={keepMouseFocus}
                          onClick={() => switchToOther(cross.otherCampus, s.ref)}
                        >
                          <span className="suggest-cross-body">
                            <span className="suggest-cross-top">
                              <span className="campus-pill-tag is-amber">{otherCampusShort}</span>
                              <span className="suggest-cross-title">{title}</span>
                              {s.code && <span className="suggest-code">{s.code}</span>}
                            </span>
                            {(s.matchReason || shortDetail) && (
                              <span className="suggest-cross-detail">
                                {s.matchReason && <span className="match-reason"><HighlightText text={s.matchReason} query={text} /></span>}
                                {shortDetail && <span><HighlightText text={shortDetail} query={text} /></span>}
                              </span>
                            )}
                          </span>
                          <UiIcon kind="chevronRight" size={14} />
                        </button>
                      );
                    })}
                  </div>
                )}
                {onSwitchCampus && (cross.otherTotal > 1 || !cross.otherSuggestions.length) && (
                  <button type="button" className="suggest-switch" onPointerDown={keepMouseFocus} onClick={() => switchToOther(cross.otherCampus)}>
                    {cross.otherTotal > 1
                      ? t(`切換至${otherCampusShort}查看全部 ${cross.otherTotal} 筆`, `Switch to ${otherCampusShort} (${cross.otherTotal})`)
                      : t(`切換至${otherCampusShort}查詢「${text}」`, `Switch to ${otherCampusShort} for “${text}”`)}
                  </button>
                )}
              </div>
            )}
            {cross?.status !== 'other_only' && <p>{isErping
              ? t('試試代碼（H1、C1）、系所或需求（住宿、多益）。', 'Try a building code (H1, C1), department, or service.')
              : t('試試代碼（L1、A1）、系所或需求（報修、成績單）。', 'Try a building code (L1, A1), department, or service.')}</p>}
            {!!near.length && <><p className="suggest-near-title">{t('相近的地點', 'Similar places')}</p>
              {near.map(p => {
                const { photo, anchor } = visualFor(p.ref);
                return (
                  <div key={p.ref} role="option" aria-selected={false} className="suggest-item" onPointerDown={keepMouseFocus}
                    onClick={() => choose({ kind: 'result', ref: p.ref, label: p.name, code: p.code, detail: '' })}>
                    <SuggestThumb photo={photo} illustration={illustration} anchor={anchor} fallback={p.code || p.name.slice(0, 2)} />
                    <span className="suggest-body">
                      <span className="suggest-top">
                        <span className="suggest-main"><span className="suggest-title">{displayName(p, language)}</span>{p.code && <span className="suggest-code">{p.code}</span>}</span>
                      </span>
                    </span>
                  </div>
                );
              })}</>}
          </div>}
        </div>}
      </form>
    </>
  );
}
