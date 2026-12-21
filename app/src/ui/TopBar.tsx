import type { ReactNode } from 'react';
import type { Campus } from '../data/campuses';
import { useLanguage } from './i18n';
import { UiIcon } from './UiIcon';

declare const __LOCAL_ADMIN_ENABLED__: boolean | undefined;
const LOCAL_ADMIN_ENABLED = typeof __LOCAL_ADMIN_ENABLED__ !== 'undefined' && __LOCAL_ADMIN_ENABLED__;

type TopBarProps = {
  campus: Campus;
  campusLabel: string;
  campusCode: string;
  campusAvailable: boolean;
  viewMode: 'list' | 'map';
  mapReady: boolean;
  providerLoaded: boolean;
  hasQuery: boolean;
  searchSlot?: ReactNode;
  onCampusChange: (campus: Campus) => void;
  onViewChange: (mode: 'list' | 'map') => void;
  onHome?: () => void;
};

/** 頂部導覽列：左（校名識別＋八甲／二坪切換）、中（搜尋欄，自適應不重疊）、右（檢視切換＋語系）。 */
export function TopBar({ campus, campusLabel, campusCode, campusAvailable, viewMode, mapReady, providerLoaded, hasQuery, searchSlot, onCampusChange, onViewChange, onHome }: TopBarProps) {
  const { language, setLanguage, t } = useLanguage();
  return (
    <header className="topbar">
      <div className="topbar-start">
        <a
          className="identity"
          href="./"
          aria-label={t('聯合大學校園地圖首頁', 'Campus map home')}
          onClick={e => {
            if (!onHome || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onHome();
          }}
        >
          <span className="wordmark">NUU<span>+</span></span>
          <span className="identity-text">{t('國立聯合大學', 'National United University')}<small>{t('校園導覽', 'CAMPUS EXPLORER')}</small></span>
        </a>
        {/* 校區切換：簡單的「八甲 / 二坪」文字切換，目前校區以綠色粗體加底線標示 */}
        <div className="campus-toggle" role="group" aria-label={t('切換校區', 'Switch campus')}>
          <button aria-pressed={campus === 'bajia'} aria-label={t('八甲校區', 'Bajia Campus')} onClick={() => onCampusChange('bajia')}>{t('八甲', 'Bajia')}</button>
          <span aria-hidden="true">/</span>
          <button aria-pressed={campus === 'erping'} aria-label={t('二坪山校區', 'Erping Campus')} onClick={() => onCampusChange('erping')}>{t('二坪', 'Erping')}</button>
        </div>
      </div>
      {searchSlot && <div className="topbar-center">{searchSlot}</div>}
      <div className="header-actions">
        {/* 手機：搜尋欄收起時的入口；同一個手勢內直接聚焦輸入框，手機鍵盤才會跳出 */}
        {campusAvailable && (
          <button type="button" className="search-trigger" aria-label={t('搜尋', 'Search')} aria-controls="campus-search" data-active={hasQuery || undefined} onClick={() => document.getElementById('campus-search')?.focus()}>
            <UiIcon kind="search" size={18} />
          </button>
        )}
        {campusAvailable && (
          <div className="view-toggle" role="group" aria-label={t('檢視方式', 'View')}>
            <button aria-pressed={viewMode === 'list'} aria-label={t('清單', 'List')} title={t('清單', 'List')} onClick={() => onViewChange('list')}>
              <UiIcon kind="list" size={17} />
            </button>
            <button aria-pressed={viewMode === 'map'} aria-label={mapReady || !providerLoaded ? t('地圖', 'Map') : t('地圖（插畫製作中）', 'Map (illustration in progress)')} title={mapReady || !providerLoaded ? t('地圖', 'Map') : t('插畫製作中，先用清單', 'Illustration in progress')} disabled={providerLoaded && !mapReady} onClick={() => onViewChange('map')}>
              <UiIcon kind="map" size={15} />
            </button>
          </div>
        )}
        {LOCAL_ADMIN_ENABLED && (
          <a
            className="dev-admin-link"
            href={`/admin?campus=${campus}`}
            title={t('僅開發環境顯示：開啟本機校園資料工作台（/admin）', 'Dev only: open local data workbench (/admin)')}
            aria-label={t('進入本機後台工作台', 'Open local admin workbench')}
          >
            <span className="dev-admin-dot" aria-hidden="true" />
            <span className="dev-admin-long">{t('後台', 'Admin')}</span>
            <span className="dev-admin-short" aria-hidden="true">DEV</span>
          </a>
        )}
        <button className="language-toggle" onClick={() => setLanguage(language === 'en' ? 'zh-Hant' : 'en')} aria-label={t('切換為英文', 'Switch to Traditional Chinese')}>
          <span className="lang-long">{language === 'en' ? '中文' : 'English'}</span>
          <span className="lang-short" aria-hidden="true">{language === 'en' ? '中' : 'EN'}</span>
        </button>
        <span className="campus-label">{campusLabel} <span>{campusCode}</span></span>
      </div>
    </header>
  );
}
