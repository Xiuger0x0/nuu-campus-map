import type { Category } from '../data/types';

export function MapIcon({ kind, size = 22 }: { kind: Category | 'controls' | 'other'; size?: number }) {
  const paths: Record<Category | 'controls' | 'other', React.ReactNode> = {
    all: (
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="m15 9-2 4-4 2 2-4 4-2Z" />
      </>
    ),
    dining: (
      <>
        <path d="M5 3v7m3-7v7M3 6h7M6.5 10v11M18 3v18M18 3c-4 3-4 9 0 9" />
      </>
    ),
    teaching: (
      <>
        <path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14" />
      </>
    ),
    admin: (
      <>
        <path d="m3 8 9-5 9 5H3Zm2 3v7m7-7v7m7-7v7M3 21h18M3 18h18" />
      </>
    ),
    service: (
      <>
        <path d="M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12Z" />
        <path d="M12 6v6m-3-3h6" />
      </>
    ),
    // 其他：三個點
    other: (
      <>
        <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
      </>
    ),
    controls: (
      <>
        <path d="M4 7h16M4 17h16" />
        <circle cx="9" cy="7" r="3" fill="currentColor" stroke="none" />
        <circle cx="15" cy="17" r="3" fill="currentColor" stroke="none" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[kind]}
    </svg>
  );
}
