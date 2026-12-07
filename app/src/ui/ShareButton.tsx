import { useEffect, useState } from 'react';
import { Button } from '@heroui/react';
import { shareUrl } from '../store/store';
import { track } from '../analytics/track';
import { useLanguage } from './i18n';

/** 詳情裡一鍵複製地點連結；剪貼簿不可用時改顯示網址讓使用者自行複製。 */
export function ShareButton({ poiRef, name }: { poiRef: string; name: string }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  useEffect(() => {
    setStatus('idle');
  }, [poiRef]);
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus('idle'), 2000);
    return () => clearTimeout(timer);
  }, [status]);
  const url = shareUrl(poiRef);
  const copy = async () => {
    track('poi_share');
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  };
  return (
    <>
      <Button
        // 複製成功時短暫改成主色，提示已完成
        variant={status === 'copied' ? 'primary' : 'outline'}
        size="sm"
        className="share-button"
        onPress={copy}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
          <path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
        </svg>
        {status === 'copied' ? t('已複製', 'Copied') : t('複製連結', 'Copy link')}
        {/* 可見文字放在無障礙名稱開頭（語音操控說「複製連結」就能點），地點名稱只給螢幕閱讀器 */}
        <span className="sr-only">{t(`（${name}）`, ` (${name})`)}</span>
      </Button>
      <span className="sr-only" role="status">
        {status === 'copied' ? t('連結已複製', 'Link copied') : ''}
      </span>
      {status === 'manual' && (
        <input
          className="share-manual"
          readOnly
          value={url}
          aria-label={t('地點連結，請手動複製', 'Place link, copy manually')}
          onFocus={e => e.currentTarget.select()}
          autoFocus
        />
      )}
    </>
  );
}
