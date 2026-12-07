import type { Category } from '../data/types';
import type { Campus } from '../data/campuses';

export type AppState = {
  campus: Campus;
  query: string;
  activeCat: Category | 'other' /* other：清單篩選「其他」，不是名錄分類 */;
  selectedRef: string | null;
  viewMode: 'list' | 'map';
  /** 現場 QR 碼帶入的「你在這裡」（?here=BJ-BUS-1）；關閉提示後清空 */
  hereRef: string | null;
};
const defaults: AppState = {
  campus: 'bajia',
  query: '',
  activeCat: 'all',
  selectedRef: null,
  viewMode: 'map',
  hereRef: null,
};
export function stateFromUrl(url: URL): AppState {
  const ref = url.searchParams.get('poi');
  const campus = url.searchParams.get('campus') === 'erping' ? 'erping' : 'bajia';
  const view = url.searchParams.get('view');
  const here = url.searchParams.get('here');
  // 地點 ref 必須屬於網址指定的校區（八甲 BJ-、二坪山 EP-）
  const prefix = campus === 'bajia' ? 'BJ-' : 'EP-';
  return {
    ...defaults,
    campus,
    selectedRef: ref?.startsWith(prefix) ? ref : null,
    viewMode: view == null || view === 'map' || view === '3d' ? 'map' : 'list',
    hereRef: here?.startsWith(prefix) ? here : null,
  };
}

export function createStore(initial: AppState = defaults) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState: (patch: Partial<AppState>) => {
      const campus = patch.campus ?? state.campus;
      const reset =
        campus !== state.campus ? { selectedRef: null, query: '', activeCat: 'all' as const, hereRef: null } : {};
      state = { ...state, ...reset, ...patch, campus };
      // 切換校區清掉搜尋；也不能殘留另一校區的地點
      const prefix = campus === 'bajia' ? 'BJ-' : 'EP-';
      if (state.selectedRef && !state.selectedRef.startsWith(prefix)) state = { ...state, selectedRef: null };
      if (state.hereRef && !state.hereRef.startsWith(prefix)) state = { ...state, hereRef: null };
      listeners.forEach(listener => listener());
    },
  };
}
export const store = createStore(
  typeof window === 'undefined' ? defaults : stateFromUrl(new URL(window.location.href)),
);

/** 分享用網址：只帶校區與地點，不帶搜尋原文或檢視方式（收件人預設看地圖）。 */
export function shareUrl(ref: string, base = window.location.href) {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('campus', ref.startsWith('EP-') ? 'erping' : 'bajia');
  url.searchParams.set('poi', ref);
  return url.href;
}

// 搜尋原文只在當前記憶體；分享網址與瀏覽器歷史不保存 query。
export function connectUrl() {
  const update = () => {
    const state = store.getState();
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('campus', state.campus);
    url.searchParams.set('view', state.viewMode);
    if (state.selectedRef) url.searchParams.set('poi', state.selectedRef);
    // 「你在這裡」保留在網址，重新整理仍在；分享網址（shareUrl）不帶
    if (state.hereRef) url.searchParams.set('here', state.hereRef);
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  };
  const pop = () => store.setState(stateFromUrl(new URL(window.location.href)));
  const unsubscribe = store.subscribe(update);
  window.addEventListener('popstate', pop);
  update();
  return () => {
    unsubscribe();
    window.removeEventListener('popstate', pop);
  };
}
