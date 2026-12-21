import type { Campus } from '../data/campuses';
import { useLanguage } from './i18n';

const SAMPLE_TASKS: Record<Campus, readonly [string, string, string][]> = {
  bajia: [
    ['報修', 'Maintenance', 'maintenance'],
    ['成績單', 'Transcript', 'transcript'],
    ['選課', 'Course reg.', 'course registration'],
    ['停車證', 'Parking', 'parking permit'],
  ],
  erping: [
    ['住宿', 'Housing', 'housing'],
    ['多益', 'TOEIC', 'TOEIC'],
    ['交換學生', 'Exchange', 'exchange'],
    ['進修部', 'Continuing Ed.', 'continuing education'],
  ],
};

/** 桌面清單模式尚未選取地點時的右側導覽卡：精簡呈現校區規模與常用需求捷徑。 */
export function DirectoryIntro({
  campus,
  campusLabel,
  buildingsCount,
  facilitiesCount,
  onTrySearch,
}: {
  campus: Campus;
  campusLabel: string;
  buildingsCount?: number;
  sectionsCount?: number;
  facilitiesCount?: number;
  photoCount?: number;
  onTrySearch: (keyword: string) => void;
}) {
  const { t, language } = useLanguage();
  const tasks = SAMPLE_TASKS[campus];

  return (
    <div className="directory-intro">
      <span className="eyebrow">{t('國立聯合大學', 'National United University')}</span>
      <h2>{campusLabel}</h2>
      <p>{t('點選左側建築或服務，即可查看樓層與位置。', 'Select a place on the left to inspect its floors and location.')}</p>
      <div className="directory-stats">
        <div><strong>{buildingsCount}</strong><span>{t('棟建築', 'buildings')}</span></div>
        <div><strong>{facilitiesCount}</strong><span>{t('處服務', 'services')}</span></div>
      </div>
      <div className="intro-divider" />
      <h3>{t('常用需求快查', 'Common requests')}</h3>
      <div className="intro-chips" role="group" aria-label={t('常見需求試搜', 'Try common searches')}>
        {tasks.map(([zh, en, enQuery]) => (
          <button key={zh} type="button" onClick={() => onTrySearch(language === 'en' ? enQuery : zh)}>{t(zh, en)}</button>
        ))}
      </div>
    </div>
  );
}
