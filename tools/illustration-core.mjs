// campus：插畫屬於哪個校區，熱區只能指向該校區的名錄 ref（八甲 illustration.json、二坪 illustration-erping.json）
export function validateIllustration(directory, illustration, campus = 'bajia') {
  const errors = [];
  if (illustration?.schemaVersion !== 1 || illustration.status !== 'concept') return ['插畫版本或草稿狀態不符'];
  if (!/^assets\/[a-z0-9-]+\.(webp|png)$/.test(illustration.image ?? '')) errors.push('插畫必須使用本地白名單資產路徑');
  if (![illustration.width, illustration.height].every(v => Number.isInteger(v) && v > 0))
    errors.push('插畫尺寸不合法');
  if (!illustration.note || !illustration.provenance?.promptFile) errors.push('插畫缺來源與草稿聲明');
  // 可視範圍（選填）：排除插畫外圍的紙張白邊，[左, 上, 右, 下] 像素，須在圖內且有面積
  if (illustration.bounds !== undefined) {
    const b = illustration.bounds;
    if (
      !Array.isArray(b) ||
      b.length !== 4 ||
      !b.every(Number.isFinite) ||
      b[0] < 0 ||
      b[1] < 0 ||
      b[2] > illustration.width ||
      b[3] > illustration.height ||
      b[2] - b[0] < 100 ||
      b[3] - b[1] < 100
    )
      errors.push('插畫可視範圍 bounds 不合法');
  }
  if (!Array.isArray(illustration.anchors)) return [...errors, '插畫缺熱區清單'];
  const refs = new Set(
    [...directory.buildings, ...directory.sections, ...directory.facilities]
      .filter(p => p.campus === campus)
      .map(p => p.ref),
  );
  const used = new Set();
  for (const a of illustration.anchors) {
    if (!refs.has(a.ref) || used.has(a.ref)) errors.push('插畫熱區 ref 不存在或重複：' + a.ref);
    used.add(a.ref);
    if (a.status !== 'draft' || a.source !== 'illustration-layout') errors.push('概念熱區不可宣稱地理定位已核實');
    if (![a.x, a.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) errors.push('插畫座標越界：' + a.ref);
  }
  // 非建築地標：草稿位置、必須附說明與校方來源（*.nuu.edu.tw）
  const ids = new Set();
  for (const l of illustration.landmarks ?? []) {
    if (!l.id || ids.has(l.id) || !l.name || (l.nameEn !== undefined && !String(l.nameEn).trim()))
      errors.push('插畫地標缺名稱或 id 重複：' + l.id);
    ids.add(l.id);
    if (!['gate', 'roundabout'].includes(l.kind)) errors.push('插畫地標類型不明：' + l.id);
    if (l.status !== 'draft' || l.source !== 'illustration-layout')
      errors.push('插畫地標不可宣稱地理定位已核實：' + l.id);
    if (![l.x, l.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) errors.push('插畫地標座標越界：' + l.id);
    if (
      !l.note ||
      !Array.isArray(l.evidence) ||
      !l.evidence.length ||
      !l.evidence.every(u => /^https:\/\/([a-z0-9-]+\.)*nuu\.edu\.tw\//.test(u))
    )
      errors.push('插畫地標須附說明與校方來源網址：' + l.id);
  }
  return errors;
}
