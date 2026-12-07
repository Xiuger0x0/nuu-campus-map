import type { Campus } from './campuses';
import type { Timetable } from './timetable';

/** 網站資料檔（由 tools/prepare-data.mjs 產生在 app/public/data/）。 */
export type DataFile =
  | 'floors'
  | 'admin-services'
  | 'illustration'
  | 'illustration-erping'
  | 'photos'
  | 'bus-timetable'
  | 'bus-timetable-erping';

export type PlacePhoto = { ref: string; image: string; alt: string; credit: string; source: string };

// 同一份檔案整個工作階段只抓一次：切換校區時不必重抓兩校區共用的名錄與業務資料。
const cache = new Map<DataFile, Promise<unknown>>();

/**
 * 讀取網站資料檔。HTTP 失敗回 null（呼叫端決定是否為必要資料）；
 * 失敗或網路錯誤不留快取，下次呼叫可重試。
 */
export function fetchDataFile<T>(name: DataFile): Promise<T | null> {
  let pending = cache.get(name);
  if (!pending) {
    const base = import.meta.env?.BASE_URL ?? '/';
    pending = fetch(`${base}data/${name}.json`).then(r => (r.ok ? r.json() : null));
    cache.set(name, pending);
    pending.then(
      value => {
        if (value == null) cache.delete(name);
      },
      () => cache.delete(name),
    );
  }
  return pending as Promise<T | null>;
}

/** 測試用：清除快取，讓下一次讀取重新呼叫 fetch。 */
export function clearDataCache() {
  cache.clear();
}

/** 實景照片（選填）：讀不到或格式不符時回空陣列，詳情改用插畫示意。 */
export async function loadPhotos(): Promise<PlacePhoto[]> {
  const value = await fetchDataFile<{ photos?: unknown }>('photos').catch(() => null);
  return Array.isArray(value?.photos) ? (value.photos as PlacePhoto[]) : [];
}

/** 站牌表定時刻（選填）：八甲 bus-timetable、二坪山 bus-timetable-erping；讀不到回 null，不影響其他功能。 */
export async function loadTimetable(campus: Campus): Promise<Timetable | null> {
  const value = await fetchDataFile<Timetable>(campus === 'erping' ? 'bus-timetable-erping' : 'bus-timetable').catch(
    () => null,
  );
  return value?.schemaVersion === 1 && Array.isArray(value.departures) ? value : null;
}
