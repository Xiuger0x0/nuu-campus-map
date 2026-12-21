import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { shareUrl } from '../store/store';
import { track } from '../analytics/track';
import { useLanguage } from './i18n';
import { UiIcon } from './UiIcon';

/** 詳情底列的一鍵複製地點連結圖示按鈕；成功時顯示輕量浮動提示，剪貼簿不可用時通知父層顯示手動複製列。 */
export function ShareButton({ poiRef, name, onManualUrl }: {
  poiRef: string;
  name: string;
  onManualUrl?: (url: string | null) => void;
}) {
  const { t } = useLanguage();
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  useEffect(() => {
    setStatus('idle');
    onManualUrl?.(null);
  }, [poiRef, onManualUrl]);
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
      onManualUrl?.(null);
    } catch {
      setStatus('manual');
      onManualUrl?.(url);
    }
  };
  const label = status === 'copied'
    ? t('已複製連結', 'Link copied')
    : t(`複製「${name}」的連結`, `Copy link to ${name}`);
  return (
    <>
      <button
        type="button"
        className="share-button is-icon"
        data-copied={status === 'copied'}
        onClick={copy}
        aria-label={label}
        title={status === 'copied' ? t('已複製', 'Copied') : t('複製連結', 'Copy link')}
      >
        <UiIcon kind={status === 'copied' ? 'check' : 'link'} size={16} />
      </button>
      <span className="sr-only" role="status">{status === 'copied' ? t('連結已複製', 'Link copied') : ''}</span>
      {status === 'copied' && typeof document !== 'undefined' && createPortal(
        <div className="copy-toast" aria-hidden="true">
          <UiIcon kind="check" size={14} />
          <span>{t('已複製地點連結', 'Place link copied')}</span>
        </div>,
        document.body,
      )}
    </>
  );
}
