import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode, Ref } from 'react';
import {
  ComboBox,
  ComboBoxStateContext,
  Header,
  I18nProvider,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
} from 'react-aria-components';
import type { POI, SearchResult } from '../data/types';
import { suggestions, similar, erpingCode } from '../data/searchAssist';
import type { Suggestion } from '../data/searchAssist';
import { Button } from '@heroui/react';
import { useLanguage } from './i18n';
import { CodeChip } from './CodeChip';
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
 * 搜尋框：React Aria 的 ComboBox（輸入即列建議、方向鍵移動、Enter 選定、Escape 關閉，螢幕閱讀器會朗讀目前選項）。
 * 同名多棟以代碼區分；課表教室代碼帶到建築；查無結果時說明可以怎麼查並列相近地點。
 * 每個選項用 onAction（不走 ComboBox 的「選取」），選完不會把選項文字塞回輸入框。
 * onPick 選定一筆；onSubmitText 用於清單檢視的全文篩選（未停在任何建議上時按 Enter 或搜尋鈕）。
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
  // 手機：搜尋欄平常收起，只在頂部列留一顆放大鏡；聚焦時展開成整列（桌面一律展開，此狀態不影響）
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement | null>(null);
  // 建議清單畫在搜尋欄裡（而不是 body 底下）：沿用搜尋欄的定位樣式，手機收起時的 inert 也一併涵蓋
  const [portal, setPortal] = useState<HTMLFormElement | null>(null);
  const isMobile = useMobile();
  // 手機收起時整個搜尋欄看不見：設 inert，鍵盤 Tab 與螢幕閱讀器都不會停在透明的輸入框上
  const hidden = isMobile && !expanded;
  const collapse = () => {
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
  const campus = provider?.pois[0]?.campus ?? '';
  const [recent, setRecent] = useState<Recent[]>([]);
  const quick = useMemo(
    () => (provider ? (QUICK[campus] ?? []).map(ref => provider.getPOI(ref)).filter((p): p is POI => !!p) : []),
    [provider, campus],
  );
  const choose = (s: Suggestion) => {
    if (campus) saveRecent(campus, { ref: s.ref, label: s.label, code: s.code });
    onPick(s, text);
    input.current?.blur();
    setExpanded(false);
  };
  /** Enter（沒有停在任何選項上）或按搜尋鈕；回傳 true 表示查無結果，清單要保持打開顯示說明 */
  const submitText = () => {
    if (!text) {
      onSubmitText('');
      return false;
    }
    if (!items.length) {
      onNoResult();
      return true;
    }
    if (preferPick) choose(items[0]);
    else {
      onSubmitText(text);
      if (isMobile) collapse();
    }
    return false;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    submitText();
  };

  // 地圖會攔下 pointerdown（拖曳用），點地圖時輸入框不會失焦、清單也不會收起：在捕獲階段先讓它失焦
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && form.current?.contains(target)) return;
      if (document.activeElement === input.current) input.current?.blur();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  const chip = (p: { ref: string; label: string; code?: string }, id: string) => (
    <ListBoxItem
      key={id}
      id={id}
      className="start-chip"
      textValue={p.code ? `${p.label} ${p.code}` : p.label}
      onAction={() => choose({ kind: 'result', ref: p.ref, label: p.label, code: p.code, detail: '' })}
    >
      {p.label}
      {p.code && <small>{p.code}</small>}
    </ListBoxItem>
  );
  const option = (s: Suggestion, id: string, label: string) => (
    <ListBoxItem
      key={id}
      id={id}
      className={`suggest-item${s.kind === 'classroom' ? ' is-classroom' : ''}`}
      textValue={s.code ? `${label} ${s.code}` : label}
      onAction={() => choose(s)}
    >
      <span className="suggest-main">
        {label}
        {s.code && <CodeChip code={s.code} className="suggest-code" />}
      </span>
      {s.detail && <span className="suggest-detail">{s.detail}</span>}
    </ListBoxItem>
  );

  let list: ReactNode = null;
  let before: ReactNode = null;
  let after: ReactNode = null;
  if (!text) {
    // 空白時的起點：最近查詢＋常用地點
    // 區塊都帶 key：同一位置換成另一個區塊時，React 不能沿用舊的（ListBox 不允許改既有項目的 id）
    list = [
      !!recent.length && (
        <ListBoxSection key="recent" id="recent" className="start-chips">
          <Header className="start-title">{t('最近查詢', 'Recent')}</Header>
          {recent.map((r, i) => chip(r, `recent-${i}`))}
        </ListBoxSection>
      ),
      !!quick.length && (
        <ListBoxSection key="quick" id="quick" className="start-chips">
          <Header className="start-title">{t('常用地點', 'Popular')}</Header>
          {quick.map(p =>
            chip({ ref: p.ref, label: displayName(p, language).split('／')[0], code: p.code }, `quick-${p.ref}`),
          )}
        </ListBoxSection>
      ),
    ];
    after = (
      <p className="start-hint">
        {t(
          '也可以輸入單位、要辦的事（如「冷氣壞了」）或課表上的教室代碼。',
          'You can also type an office, a task, or a room code from your timetable.',
        )}
      </p>
    );
  } else if (items.length) {
    list = items.map((s, i) => option(s, `s-${i}-${s.kind}-${s.ref}`, nameFor(s)));
  } else {
    before = (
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
      </div>
    );
    if (near.length)
      list = (
        <ListBoxSection key="near" id="near" className="suggest-near">
          <Header className="suggest-near-title">{t('相近的地點', 'Similar places')}</Header>
          {near.map(p =>
            option({ kind: 'result', ref: p.ref, label: p.name, code: p.code, detail: '' }, `near-${p.ref}`, p.name),
          )}
        </ListBoxSection>
      );
  }

  return (
    <form
      ref={el => {
        form.current = el;
        setPortal(el);
      }}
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
      <Button
        variant="ghost"
        isIconOnly
        className="search-close"
        aria-label={t('收起搜尋', 'Close search')}
        // 清單打開時 React Aria 會把輸入框與清單以外的元素對螢幕閱讀器隱藏；
        // 收起鈕要留著，觸控螢幕閱讀器沒有 Escape 鍵可用
        data-react-aria-top-layer=""
        onPress={collapse}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </Button>
      {/* 螢幕閱讀器的提示（例如「有 4 個選項」）跟著介面語言，不跟瀏覽器語言 */}
      <I18nProvider locale={language === 'en' ? 'en-US' : 'zh-TW'}>
        <ComboBox
          className="search-combo"
          inputValue={draft}
          onInputChange={setDraft}
          selectedKey={null}
          allowsCustomValue
          allowsEmptyCollection
          menuTrigger="focus"
          // 名錄搜尋自己排序與篩選，不讓 ComboBox 再用文字篩一次
          defaultFilter={() => true}
          onFocus={() => {
            setExpanded(true);
            if (campus) setRecent(readRecent(campus));
          }}
        >
          <Label className="sr-only">{t('搜尋建築、單位或要辦的事', 'Search buildings, offices or services')}</Label>
          <span className="search-symbol" aria-hidden="true">
            {searchIcon}
          </span>
          <SearchInput
            inputRef={input}
            placeholder={t('搜尋建築、單位或教室代碼', 'Search buildings, offices or room codes')}
            onEnter={submitText}
            onEscapeClosed={() => {
              if (isMobile) collapse();
            }}
          />
          {portal && (
            // 位置交給 CSS（貼在搜尋欄下方；手機、中寬度各有規則），不用 Popover 自動算的座標：
            // Popover 本身設成不定位的外框（.search-popover），可見的清單框是裡面的 .search-suggest
            <Popover className="search-popover" UNSTABLE_portalContainer={portal} isNonModal>
              <div className="search-suggest">
                {before}
                <ListBox
                  className="search-listbox"
                  aria-label={text ? t('搜尋建議', 'Suggestions') : t('快速前往', 'Quick picks')}
                >
                  {list}
                </ListBox>
                {after}
              </div>
            </Popover>
          )}
        </ComboBox>
      </I18nProvider>
      <Button
        type="submit"
        variant="primary"
        className="search-submit"
        isDisabled={!provider}
        aria-label={t('搜尋', 'Search')}
      >
        {searchIcon}
        <span className="search-btn-text">{t('搜尋', 'Search')}</span>
      </Button>
    </form>
  );
}

/**
 * 輸入框：ComboBox 先處理按鍵（停在選項上按 Enter → 該選項的 onAction），這裡再補兩件事：
 * Enter 沒有停在任何選項上 → 送出文字搜尋；Escape 在清單已關時 → 手機收起搜尋欄。
 */
function SearchInput({
  inputRef,
  placeholder,
  onEnter,
  onEscapeClosed,
}: {
  inputRef: Ref<HTMLInputElement>;
  placeholder: string;
  onEnter: () => boolean;
  onEscapeClosed: () => void;
}) {
  const state = useContext(ComboBoxStateContext);
  // ComboBox 處理完 Enter 會清掉目前選項，所以在捕獲階段（ComboBox 之前）先記下按鍵當下有沒有停在選項上
  const onOption = useRef(false);
  const onKeyDownCapture = () => {
    onOption.current = !!state?.isOpen && state.selectionManager.focusedKey != null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!state) return;
    if (e.key === 'Enter') {
      if (onOption.current) return;
      e.preventDefault();
      // 查無結果：清單留著顯示「可以怎麼查」
      if (onEnter()) state.open(null, 'manual');
    } else if (e.key === 'Escape' && !state.isOpen) {
      onEscapeClosed();
    }
  };
  return (
    <Input
      ref={inputRef}
      id="campus-search"
      type="search"
      autoComplete="off"
      maxLength={160}
      placeholder={placeholder}
      onKeyDownCapture={onKeyDownCapture}
      onKeyDown={onKeyDown}
    />
  );
}
