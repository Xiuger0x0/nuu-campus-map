// 相近的同名建築（人文與社會學院 E1–E3、客家研究學院 D1–D2）預設合併成一個氣泡，降低資訊密度。
// 只合併「同名且彼此在 CLUSTER_PX 圖片像素內」的建築（單一連結），所以分散各處的 B1–B4 不會被合併。
export const CLUSTER_PX = 120;
export type LabelPoint = { ref: string; x: number; y: number; name: string; code: string };
export type LabelCluster = { key: string; name: string; refs: string[]; x: number; y: number; range: string };

export function codeRange(codes: string[]) {
  const sorted = [...codes].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const parts = sorted.map(c => c.match(/^([A-Za-z]+)(\d+)$/));
  const consecutive =
    parts.every(p => p && p[1] === parts[0]![1]) &&
    parts.every((p, i) => i === 0 || Number(p![2]) === Number(parts[i - 1]![2]) + 1);
  return sorted.length > 1 && consecutive ? `${sorted[0]}–${sorted[sorted.length - 1]}` : sorted.join('、');
}

export function nameClusters(points: LabelPoint[], threshold = CLUSTER_PX): LabelCluster[] {
  const out: LabelCluster[] = [];
  const byName = new Map<string, LabelPoint[]>();
  for (const p of points) byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  for (const [name, list] of byName) {
    if (list.length < 2) continue;
    const seen = new Set<string>();
    for (const start of list) {
      if (seen.has(start.ref)) continue;
      const group: LabelPoint[] = [],
        queue = [start];
      seen.add(start.ref);
      while (queue.length) {
        const p = queue.shift()!;
        group.push(p);
        for (const q of list)
          if (!seen.has(q.ref) && Math.hypot(p.x - q.x, p.y - q.y) <= threshold) {
            seen.add(q.ref);
            queue.push(q);
          }
      }
      if (group.length < 2) continue;
      const refs = group.map(p => p.ref).sort();
      out.push({
        key: refs.join('+'),
        name,
        refs,
        x: group.reduce((s, p) => s + p.x, 0) / group.length,
        y: group.reduce((s, p) => s + p.y, 0) / group.length,
        range: codeRange(group.map(p => p.code).filter(Boolean)),
      });
    }
  }
  return out;
}
