import { Chip } from '@heroui/react';

/**
 * 建築／設施代碼標籤（A1、L1、AED…）：詳情、清單卡片、搜尋建議共用同一個 HeroUI Chip，
 * 原本三處各自一套字體、底色與圓角。className 只用來放位置（例如卡片右上角），不改外觀。
 */
export function CodeChip({ code, className }: { code: string; className?: string }) {
  return (
    <Chip size="sm" variant="soft" color="default" className={`code-chip${className ? ` ${className}` : ''}`}>
      {code}
    </Chip>
  );
}
