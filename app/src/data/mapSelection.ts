import type { Point, ReferenceMap } from './types';

// 只依明確 ref／座標聚焦；未綁定地點不可由名稱推測位置。
export function mapFocus(map: ReferenceMap, ref: string): Point | null {
  const anchor = map.points.find(p => p.ref === ref);
  if (anchor) return anchor.point;
  const points = map.features.filter(f => f.ref === ref).flatMap(f => f.points);
  if (!points.length) return null;
  return [
    (Math.min(...points.map(p => p[0])) + Math.max(...points.map(p => p[0]))) / 2,
    (Math.min(...points.map(p => p[1])) + Math.max(...points.map(p => p[1]))) / 2,
  ];
}
