import { Fragment } from 'react';

/** 標亮吻合的查詢片段（相容台／臺與英文大小寫，柔和底色不刺眼）。 */
export function HighlightText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q || !text) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[台臺]/g, '[台臺]');
  if (!escaped) return <>{text}</>;
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1
          ? <mark key={idx} className="suggest-hit">{part}</mark>
          : <Fragment key={idx}>{part}</Fragment>,
      )}
    </>
  );
}
