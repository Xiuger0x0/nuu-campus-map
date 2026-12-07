import type { ReactNode } from 'react';
import { Disclosure } from '@heroui/react';

/**
 * 預設收起的補充區塊（詳情的「其他資訊」、公車完整時刻表）。
 * HeroUI Disclosure：標題是按鈕（aria-expanded），展開有高度動畫，收起時內容可被瀏覽器的頁內搜尋找到。
 */
export function MoreSection({
  title,
  className,
  level = 3,
  children,
}: {
  title: ReactNode;
  className: string;
  /** 標題層級：直接在詳情下是 3；放在已有 h3 的區塊裡用 4 */
  level?: number;
  children: ReactNode;
}) {
  return (
    <Disclosure className={`more-section ${className}`}>
      <Disclosure.Heading level={level} className="more-heading">
        <Disclosure.Trigger className="more-trigger">
          {title}
          <Disclosure.Indicator className="more-indicator" />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="more-body">{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}
