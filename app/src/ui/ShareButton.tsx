import { useEffect, useState } from 'react';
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
      <button
        type="button"
        className="share-button"
        data-copied={status === 'copied'}
        onClick={copy}
        aria-label={t(`複製「${name}」的連結`, `Copy link to ${name}`)}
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
      </button>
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
