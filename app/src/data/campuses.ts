export type Campus = 'bajia' | 'erping';

// 只預留校區選擇；available=false 的校區不取得或顯示名錄與地圖。
export const campuses = {
  bajia: { label: '八甲校區', code: 'BJ', eyebrow: '探索八甲 / EXPLORE BAJIA', available: true },
  erping: { label: '二坪山校區', code: 'EP', eyebrow: '探索二坪山 / EXPLORE ERPING', available: true },  // ADR-043：名錄先開放，插畫製作中
} as const;
