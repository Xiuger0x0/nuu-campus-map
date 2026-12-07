// 英文名稱正本（data/names-en.json）：只收校方公布的名稱，每筆須附 nuu.edu.tw 來源。
export function validateNamesEn(directory, file) {
  if (file?.schemaVersion !== 1 || !Array.isArray(file.names) || !file.note) return ['英文名稱檔版本或說明不符'];
  const refs = new Set([...directory.buildings, ...directory.sections, ...directory.facilities].map(row => row.ref));
  const errors = [],
    seen = new Set();
  for (const row of file.names) {
    if (!refs.has(row.ref) || seen.has(row.ref)) errors.push('英文名稱 ref 不存在或重複：' + row.ref);
    seen.add(row.ref);
    if (typeof row.nameEn !== 'string' || !row.nameEn.trim() || /[㐀-鿿]/.test(row.nameEn))
      errors.push('英文名稱空白或含中文：' + row.ref);
    if (!['college', 'place'].includes(row.basis)) errors.push('英文名稱依據不明：' + row.ref);
    if (!['official', 'single-source'].includes(row.confidence)) errors.push('英文名稱可信度不明：' + row.ref);
    if (!/^https:\/\/([a-z0-9-]+\.)*nuu\.edu\.tw\//.test(row.source ?? ''))
      errors.push('英文名稱須附校方來源網址：' + row.ref);
  }
  // 單位英文名（units，選填）：單位文字須與名錄樓層裡的寫法完全一致；同樣只收校方網址
  if (file.units !== undefined) {
    if (!Array.isArray(file.units)) return [...errors, '單位英文名稱格式不符'];
    const units = new Set(
      [...directory.buildings, ...directory.sections].flatMap(row => row.floors.flatMap(f => f.units)),
    );
    const seenUnits = new Set();
    for (const row of file.units) {
      if (!units.has(row.unit) || seenUnits.has(row.unit)) errors.push('單位英文名稱對不到名錄單位或重複：' + row.unit);
      seenUnits.add(row.unit);
      if (typeof row.nameEn !== 'string' || !row.nameEn.trim() || /[㐀-鿿]/.test(row.nameEn))
        errors.push('單位英文名稱空白或含中文：' + row.unit);
      if (!/^https?:\/\/([a-z0-9-]+\.)*nuu\.edu\.tw\//.test(row.source ?? ''))
        errors.push('單位英文名稱須附校方來源網址：' + row.unit);
    }
  }
  return errors;
}
/** 單位中文 → 英文對照（衍生資料，給前台英文介面） */
export const unitNamesEn = file => Object.fromEntries((file.units ?? []).map(row => [row.unit, row.nameEn]));
/** 把英文名稱併入要公開的名錄（衍生資料；正本不動）。 */
export function applyNamesEn(rows, file) {
  const byRef = new Map(file.names.map(row => [row.ref, row]));
  return rows.map(row => {
    const n = byRef.get(row.ref);
    return n ? { ...row, nameEn: n.nameEn, nameEnBasis: n.basis } : row;
  });
}
