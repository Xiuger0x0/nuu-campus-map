// 5815 即時動態（TDX，經本機轉送 /api/bus-live）：只顯示 TDX 實際回傳的內容，拿不到就不顯示，不以表定時間假裝即時。
/**
 * 即時動態預設停用（ADR-046）：靜態網站（GitHub Pages）沒有 /api/bus-live 轉送，金鑰也不能進前端。
 * 本機開發要試用時，在根目錄 .env.local 設 VITE_BUS_LIVE=on 並填 TDX 金鑰。
 */
export const BUS_LIVE_ENABLED = import.meta.env?.VITE_BUS_LIVE === 'on';

export type LiveStop = {
  stop: string;
  stopUID: string | null;
  sequence: number | null;
  direction: number | null;
  subRoute: string | null;
  plate: string | null;
  etaSeconds: number | null;
  status: number | null;
  nextBusTime: string | null;
  updated: string | null;
};
export type LiveResult =
  { ok: true; route: string; source: string; fetchedAt: string; stops: LiveStop[] } | { ok: false; reason: string };

/** 每個方向一行：八甲校區各站（含 5815A 繞駛子路線）中最快到的那一站；都沒有預估就取第一筆說明狀態 */
export type LiveDirection = { direction: number; best: LiveStop };

// TDX 子路線（2026-11-12 核對）：方向 0＝高鐵苗栗站→彎瓦，方向 1＝彎瓦→高鐵苗栗站（另有 5815A 繞駛地方法院）
export const DIRECTION_LABEL: Record<number, [string, string]> = {
  0: ['往彎瓦', 'to Wanwa'],
  1: ['往高鐵站', 'to HSR Miaoli'],
};

export function summarizeLive(stops: LiveStop[]): LiveDirection[] {
  const byDir = new Map<number, LiveStop[]>();
  for (const s of stops) if (s.direction != null) byDir.set(s.direction, [...(byDir.get(s.direction) ?? []), s]);
  return [...byDir.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([direction, list]) => {
      const timed = list
        .filter(s => s.status === 0 && s.etaSeconds != null)
        .sort((a, b) => a.etaSeconds! - b.etaSeconds!);
      return { direction, best: timed[0] ?? [...list].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))[0] };
    });
}

/** TDX 預估到站的狀態文字（StopStatus：0 正常、1 尚未發車、2 交管不停靠、3 末班車已過、4 今日未營運） */
export function liveLabel(s: LiveStop, t: (zh: string, en: string) => string): string {
  if (s.status === 0 && s.etaSeconds != null) {
    if (s.etaSeconds < 60) return t('進站中', 'Arriving');
    return t(`約 ${Math.round(s.etaSeconds / 60)} 分`, `~${Math.round(s.etaSeconds / 60)} min`);
  }
  // TDX 對 5815 沒有提供 NextBusTime：只能說目前沒有車往這裡開
  if (s.status === 1) return t('目前無車駛近', 'No bus approaching');
  if (s.status === 2) return t('交管不停靠', 'Not stopping');
  if (s.status === 3) return t('末班已過', 'Service ended');
  if (s.status === 4) return t('今日未營運', 'No service today');
  return t('暫無資料', 'No data');
}

export async function fetchLive(route: string, signal?: AbortSignal): Promise<LiveResult | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/bus-live?route=${route}`, { signal, cache: 'no-store' });
    // 沒有轉送服務（例如靜態建置）：回 null，畫面整層不出現
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    return (await res.json()) as LiveResult;
  } catch {
    return null;
  }
}
