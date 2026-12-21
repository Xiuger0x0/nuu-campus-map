// 教室代碼驗證核心（供 prepare-data、validate-data 與本機工作台共用）。
// 房號規則須與前端 app/src/data/classrooms.ts 的 CLASSROOM_CODE_RE 保持一致，避免「資料檔有列卻查不到」。
export const CLASSROOM_ROOM_PATTERN = /^\d{3,4}(?:-\d+)?[a-z]?$/i;

/** 從名錄樓層文字擷取明確列出的同層教室區間（例如「101-104 多功能教室」→ ['101','102','103','104']）。 */
function explicitSingleFloorRoomRange(unit) {
  const m = /^(\d{3})\s*[-–]\s*(\d{3})\s*(?:多功能)?教室$/.exec(unit.trim());
  if (!m) return [];
  const start = Number(m[1]), end = Number(m[2]);
  // 只展開同一百位樓層內的小區間（例：101-104）；跨樓層區間（101-309）各層實際尾數不一，不虛構推算
  if (end < start || Math.floor(start / 100) !== Math.floor(end / 100) || end - start > 30) return [];
  return Array.from({ length: end - start + 1 }, (_, i) => String(start + i));
}

// 教室代碼：只能是八甲非宿舍建築代碼底下的合法房號清單；開課表學期、列印日、來源須填
export function validateClassrooms(directory, file) {
  if (file?.schemaVersion !== 1 || !file.note || !file.rooms || typeof file.rooms !== 'object') {
    return ['教室代碼檔版本或格式不符'];
  }
  const errors = [];
  for (const key of ['semester', 'printed', 'source']) {
    if (typeof file.courseList?.[key] !== 'string' || !file.courseList[key].trim()) {
      errors.push('教室代碼缺開課表 ' + key);
    }
  }
  const bajiaBuildings = directory.buildings.filter(b => b.campus === 'bajia');
  const codes = new Set(bajiaBuildings.filter(b => b.cat !== 'dorm').map(b => b.code));
  for (const [code, rooms] of Object.entries(file.rooms)) {
    if (!codes.has(code)) errors.push('教室代碼的建築不存在或為宿舍：' + code);
    if (!Array.isArray(rooms) || rooms.some(r => typeof r !== 'string' || !CLASSROOM_ROOM_PATTERN.test(r))) {
      errors.push(`教室代碼格式錯誤：${code}`);
    } else if (new Set(rooms.map(r => r.toLowerCase())).size !== rooms.length) {
      errors.push(`教室代碼重複：${code}`);
    }
  }
  // 雙向一致：八甲名錄明確標出同層教室號段（如 G3 101-104 多功能教室）時，教室索引不可漏收
  for (const b of bajiaBuildings) {
    if (b.cat === 'dorm') continue;
    const listed = new Set((file.rooms[b.code] ?? []).map(r => r.toLowerCase()));
    for (const floor of b.floors ?? []) {
      for (const unit of floor.units ?? []) {
        for (const room of explicitSingleFloorRoomRange(unit)) {
          if (!listed.has(room.toLowerCase())) {
            errors.push(`名錄標示教室 ${b.code}-${room} 未收錄於 classrooms.json`);
          }
        }
      }
    }
  }
  return errors;
}
