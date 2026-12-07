import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import type { POI, SearchResult } from '../data/types';
import { suggestions, similar, erpingCode } from '../data/searchAssist';
import type { Suggestion } from '../data/searchAssist';
import { useLanguage } from './i18n';
import { displayName } from '../data/dataProvider';

type Provider = { pois: POI[]; search: (query: string) => SearchResult[]; getPOI: (ref: string) => POI | undefined };

// 搜尋框空白時的常用地點（各校區實際存在的 ref；名錄裡找不到的自動略過）
const QUICK: Record<string, string[]> = {
  bajia: ['BJ-BUS-1', 'BJ-L1', 'BJ-G3', 'BJ-G2', 'BJ-DINE-YT', 'BJ-HEALTH-1'],
  erping: ['EP-BUS-1', 'EP-J1', 'EP-K2', 'EP-DINE-M2', 'EP-STORE-1', 'EP-HEALTH-1'],
};
type Recent = { ref: string; label: string; code?: string };

// 手機寬度（與 mobile.css 同一斷點）：搜尋欄平常收起
const MOBILE_QUERY = '(max-width: 720px)';
const subscribeMobile = (onChange: () => void) => {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
};
const useMobile = () =>
  useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );

/**
 * 頂部列放大鏡的點擊處理：收起的搜尋欄是 inert（不能聚焦），
 * 要在同一個點擊手勢內先解除再聚焦，手機鍵盤才會跳出。
 */
export function openSearch() {
  const field = document.getElementById('campus-search');
  field?.closest('form')?.removeAttribute('inert');
  field?.focus();
}
const recentKey = (campus: string) => `nuu-recent-${campus}`;
// 最近查詢只存在這台裝置的瀏覽器；無痕或封鎖儲存時就不顯示
function readRecent(campus: string): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(recentKey(campus)) ?? '[]');
    return Array.isArray(v)
      ? v.filter(r => r && typeof r.ref === 'string' && typeof r.label === 'string').slice(0, 4)
      : [];
  } catch {
    return [];
  }
}
function saveRecent(campus: string, item: Recent) {
  try {
    localStorage.setItem(
      recentKey(campus),
      JSON.stringify(
        [item, ...readRecent(campus).filter(r => r.ref !== item.ref || r.label !== item.label)].slice(0, 4),
      ),
    );
  } catch {
    /* 無法儲存時略過 */
  }
}

const searchIcon = (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </svg>
);

/**
 * 搜尋框：輸入即列建議（同名多棟以代碼區分）、方向鍵選、Enter 選定；
 * 課表教室代碼帶到建築；查無結果時說明可以怎麼查並列相近地點。
 * onPick 選定一筆；onSubmitText 用於清單檢視的全文篩選（未選任何建議時）。
 */
export function SearchBox({
  provider,
  draft,
  setDraft,
  onPick,
  onSubmitText,
  onNoResult,
  preferPick,
}: {
  provider: Provider | null;
  draft: string;
  setDraft: (value: string) => void;
  onPick: (s: Suggestion, query: string) => void;
  onSubmitText: (query: string) => void;
  onNoResult: () => void;
  preferPick: boolean;
}) {
  const { t, language } = useLanguage();
  // 英文介面：建議清單的名稱改用校方英文名（分類提示與教室代碼不變）
  const nameFor = (s: Suggestion) => {
    const poi = provider?.getPOI(s.ref);
    return s.kind === 'result' && poi && language === 'en' && poi.nameEn ? poi.nameEn : s.label;
  };
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // 手機：搜尋欄平常收起，只在頂部列留一顆放大鏡；聚焦時展開成整列（桌面一律展開，此狀態不影響）
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const isMobile = useMobile();
  const mobile = () => isMobile;
  // 手機收起時整個搜尋欄看不見：設 inert，鍵盤 Tab 與螢幕閱讀器都不會停在透明的輸入框上
  const hidden = isMobile && !expanded;
  const collapse = () => {
    setOpen(false);
    setActive(-1);
    setExpanded(false);
    input.current?.blur();
  };
  const text = draft.trim();
  const items = useMemo(() => (provider && text ? suggestions(text, provider) : []), [provider, text]);
  // 教室代碼（含二坪山）不列相近地點：數字片段重疊沒有意義
  const near = useMemo(
    () =>
      provider && text && !items.length && !erpingCode(text) && !/^[A-Za-z]\d/.test(text)
        ? similar(text, provider)
        : [],
    [provider, text, items.length],
  );
  const show = open && !!text && !!provider;
  const campus = provider?.pois[0]?.campus ?? '';
  const [recent, setRecent] = useState<Recent[]>([]);
  // 空白時的起點：最近查詢＋常用地點
  const showStart = open && !text && !!provider;
  const quick = useMemo(
    () => (provider ? (QUICK[campus] ?? []).map(ref => provider.getPOI(ref)).filter((p): p is POI => !!p) : []),
    [provider, campus],
  );
  const choose = (s: Suggestion) => {
    setOpen(false);
    setActive(-1);
    if (campus) saveRecent(campus, { ref: s.ref, label: s.label, code: s.code });
    onPick(s, text);
    input.current?.blur();
    setExpanded(false);
  };
  const startItem = (p: { ref: string; label: string; code?: string }, key: string) => (
    <button
      type="button"
      key={key}
      className="start-chip"
      onPointerDown={e => e.preventDefault()}
      onClick={() => choose({ kind: 'result', ref: p.ref, label: p.label, code: p.code, detail: '' })}
    >
      {p.label}
      {p.code && <small>{p.code}</small>}
    </button>
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text) {
      onSubmitText('');
      return;
    }
    if (active >= 0 && items[active]) {
      choose(items[active]);
      return;
    }
    if (!items.length) {
      onNoResult();
      setOpen(true);
      return;
    }
    if (preferPick) choose(items[0]);
    else {
      setOpen(false);
      onSubmitText(text);
      if (mobile()) collapse();
    }
  };
  const option = (i: number) => `search-option-${i}`;
  return (
    <form
      ref={form}
      className={`search-form${expanded ? ' is-open' : ''}`}
      inert={hidden || undefined}
      role="search"
      onSubmit={submit}
      // 焦點離開整個搜尋欄（不是移到欄內按鈕）才收起
      onBlur={() =>
        setTimeout(() => {
          if (!form.current?.contains(document.activeElement)) setExpanded(false);
        }, 150)
      }
    >
      <button
        type="button"
        className="search-close"
        aria-label={t('收起搜尋', 'Close search')}
        onPointerDown={e => e.preventDefault()}
        onClick={collapse}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>
      <label htmlFor="campus-search" className="sr-only">
        {t('搜尋建築、單位或要辦的事', 'Search buildings, offices or services')}
      </label>
      <span className="search-symbol" aria-hidden="true">
        {searchIcon}
      </span>
      <input
        ref={input}
        id="campus-search"
        type="search"
        value={draft}
        autoComplete="off"
        maxLength={160}
        placeholder={t('搜尋建築、單位或教室代碼', 'Search buildings, offices or room codes')}
        role="combobox"
        aria-expanded={show}
        aria-controls="search-suggest"
        aria-autocomplete="list"
        aria-activedescendant={show && active >= 0 ? option(active) : undefined}
        onChange={e => {
          setDraft(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setOpen(true);
          setExpanded(true);
          if (campus) setRecent(readRecent(campus));
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!items.length) return;
            e.preventDefault();
            setOpen(true);
            setActive(i => (e.key === 'ArrowDown' ? (i + 1) % items.length : i <= 0 ? items.length - 1 : i - 1));
          } else if (e.key === 'Escape') {
            if (mobile() && !open) collapse();
            else {
              setOpen(false);
              setActive(-1);
            }
          }
        }}
      />
      <button type="submit" disabled={!provider} aria-label={t('搜尋', 'Search')}>
        {searchIcon}
        <span className="search-btn-text">{t('搜尋', 'Search')}</span>
      </button>
      {showStart && (!!recent.length || !!quick.length) && (
        <div className="search-suggest search-start" role="group" aria-label={t('快速前往', 'Quick picks')}>
          {!!recent.length && (
            <>
              <p className="start-title">{t('最近查詢', 'Recent')}</p>
              <div className="start-chips">{recent.map((r, i) => startItem(r, `r${i}`))}</div>
            </>
          )}
          {!!quick.length && (
            <>
              <p className="start-title">{t('常用地點', 'Popular')}</p>
              <div className="start-chips">
                {quick.map(p =>
                  startItem({ ref: p.ref, label: displayName(p, language).split('／')[0], code: p.code }, p.ref),
                )}
              </div>
            </>
          )}
          <p className="start-hint">
            {t(
              '也可以輸入單位、要辦的事（如「冷氣壞了」）或課表上的教室代碼。',
              'You can also type an office, a task, or a room code from your timetable.',
            )}
          </p>
        </div>
      )}
      {show && (
        <div id="search-suggest" className="search-suggest" role="listbox" aria-label={t('搜尋建議', 'Suggestions')}>
          {items.map((s, i) => (
            <div
              key={s.ref + s.kind}
              id={option(i)}
              role="option"
              aria-selected={i === active}
              className={`suggest-item ${s.kind === 'classroom' ? 'is-classroom' : ''}`}
              onPointerDown={e => e.preventDefault()}
              onClick={() => choose(s)}
              onMouseEnter={() => setActive(i)}
            >
              <span className="suggest-main">
                {nameFor(s)}
                {s.code && <span className="suggest-code">{s.code}</span>}
              </span>
              {s.detail && <span className="suggest-detail">{s.detail}</span>}
            </div>
          ))}
          {!items.length && (
            <div className="suggest-empty" role="note">
              <p>
                <strong>{t(`找不到「${text}」`, `No match for “${text}”`)}</strong>
              </p>
              {erpingCode(text) && (
                <p className="suggest-erping">
                  {t(
                    `${erpingCode(text)} 開頭是二坪山校區的教室，二坪山校區的地圖尚未開放。`,
                    `${erpingCode(text)} rooms are on Erping Campus, which is not available yet.`,
                  )}
                </p>
              )}
              <p>
                {t(
                  '可以試試建築代碼（如 L1）、單位或系所名稱（如 註冊、電機），或要辦的事（如 冷氣壞了）。',
                  'Try a building code (e.g. L1), an office or department name, or what you need done.',
                )}
              </p>
              {!!near.length && (
                <>
                  <p className="suggest-near-title">{t('相近的地點', 'Similar places')}</p>
                  {near.map(p => (
                    <div
                      key={p.ref}
                      role="option"
                      aria-selected={false}
                      className="suggest-item"
                      onPointerDown={e => e.preventDefault()}
                      onClick={() => choose({ kind: 'result', ref: p.ref, label: p.name, code: p.code, detail: '' })}
                    >
                      <span className="suggest-main">
                        {p.name}
                        {p.code && <span className="suggest-code">{p.code}</span>}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </form>
  );
}
