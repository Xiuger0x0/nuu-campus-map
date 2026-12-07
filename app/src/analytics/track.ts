// Phase 1 僅記憶體聚合：不保存 query、ref、IP、身分、cookie 或瀏覽器儲存。
// 託管 Umami 待正式設定；此處不對外傳輸，也不建立 serverless 端點。
type EventName = 'search' | 'zero-result' | 'poi_open' | 'category_select' | 'poi_share';
const counts: Record<EventName, number> = {
  search: 0,
  'zero-result': 0,
  poi_open: 0,
  category_select: 0,
  poi_share: 0,
};
export function track(name: EventName) {
  counts[name] += 1;
}
export function recordSearch(resultCount: number) {
  track('search');
  if (resultCount === 0) track('zero-result');
}
export function getAggregateCounts() {
  return { ...counts };
}
