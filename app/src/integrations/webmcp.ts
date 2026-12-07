import type { DataProvider } from '../data/dataProvider';
import { store } from '../store/store';

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: object;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
  execute: (input: unknown) => Promise<unknown>;
};
type ModelContext = { registerTool: (tool: Tool, options: { signal: AbortSignal }) => void | Promise<void> };

// 可選的頁面工具；不支援 WebMCP 的瀏覽器完全不受影響。
export function registerCampusTools(provider: DataProvider) {
  const context = (document as Document & { modelContext?: ModelContext }).modelContext;
  if (!context?.registerTool) return () => {};
  const lifecycle = new AbortController();
  const tool: Tool = {
    name: 'navigate_campus_place',
    title: '開啟八甲地點詳情',
    description:
      '以已收錄的 BJ ref 開啟八甲校區地點樓層詳情，切換為清單並清除目前篩選。不提供尚未確認的地理座標或導航路線。',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'string', enum: provider.pois.map(p => p.ref) } },
      required: ['ref'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, untrustedContentHint: true },
    async execute(input) {
      if (
        typeof input !== 'object' ||
        !input ||
        !('ref' in input) ||
        typeof input.ref !== 'string' ||
        Object.keys(input).some(k => k !== 'ref')
      )
        throw new Error('請提供單一 ref 欄位。');
      const poi = provider.getPOI(input.ref);
      if (!poi) throw new Error('找不到此八甲地點。');
      store.setState({ campus: 'bajia', selectedRef: poi.ref, activeCat: 'all', query: '', viewMode: 'list' });
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return {
        ref: poi.ref,
        kind: poi.kind,
        name: poi.name,
        buildingRef: poi.buildingRef ?? null,
        sectionCode: poi.sectionCode ?? null,
        childRefs: poi.childRefs,
        floors: poi.floors,
        near: poi.near ?? null,
        positionConfirmed: !!poi.geometryId,
      };
    },
  };
  try {
    void Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(() => {});
  } catch {
    /* 可選 API 無法註冊時維持正常操作。 */
  }
  return () => lifecycle.abort();
}
