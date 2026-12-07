// 站牌表定時刻（data/bus-timetable.json）驗證：須有公告來源與版本；時間依序、班別與停靠站都要對得上名錄裡的站牌。
// campus：時刻表屬於哪個校區，站牌只能是該校區的（八甲 bus-timetable.json、二坪山 bus-timetable-erping.json）
export function validateTimetable(directory, file, campus = 'bajia') {
  if (file?.schemaVersion !== 1 || !file.note || !Array.isArray(file.departures) || !file.kinds)
    return ['站牌時刻表版本或格式不符'];
  const errors = [];
  for (const key of ['title', 'term', 'version', 'source', 'sourceFile', 'sourceUpdated', 'transcribed'])
    if (typeof file[key] !== 'string' || !file[key].trim()) errors.push('站牌時刻表缺 ' + key);
  const busRefs = new Set(directory.facilities.filter(f => f.campus === campus && f.type === 'bus').map(f => f.ref));
  if (!busRefs.has(file.baseStop)) errors.push('時刻表基準站不是本校區站牌：' + file.baseStop);
  for (const [id, kind] of Object.entries(file.kinds)) {
    if (
      !kind.name ||
      !kind.nameEn ||
      typeof kind.schoolDaysOnly !== 'boolean' ||
      !Array.isArray(kind.stops) ||
      !kind.stops.length
    )
      errors.push('班別欄位不全：' + id);
    for (const ref of kind.stops ?? []) if (!busRefs.has(ref)) errors.push(`班別 ${id} 的停靠站不存在：${ref}`);
  }
  // 只能下車的站不列發車時間（名錄 near 記載，事務組路線圖）
  for (const [ref, note] of Object.entries(file.alightOnly ?? {})) {
    if (!busRefs.has(ref)) errors.push('只能下車的站不存在：' + ref);
    if (typeof note !== 'string' || !note.trim()) errors.push('只能下車的站缺說明：' + ref);
    for (const [id, kind] of Object.entries(file.kinds))
      if (kind.stops?.includes(ref)) errors.push(`只能下車的站不可列在班別 ${id}：${ref}`);
  }
  let previous = -1;
  for (const d of file.departures) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(d.time ?? '');
    if (!m) {
      errors.push('發車時間格式錯誤：' + d.time);
      continue;
    }
    const minutes = Number(m[1]) * 60 + Number(m[2]);
    if (minutes < previous) errors.push('發車時間未依序排列：' + d.time);
    previous = minutes;
    if (!file.kinds[d.kind]) errors.push(`${d.time} 的班別不存在：${d.kind}`);
    if (typeof d.to !== 'string' || !d.to.trim()) errors.push(`${d.time} 缺目的地`);
  }
  return errors;
}
