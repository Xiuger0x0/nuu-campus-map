import { existsSync } from 'node:fs';
// 實景照片清單（data/photos.json）：只收真實照片，必須有來源與授權；圖檔須存在於 app/public。
export function validatePhotos(directory, file, publicDir) {
  if (file?.schemaVersion !== 1 || !Array.isArray(file.photos) || !file.note) return ['照片清單版本或說明不符'];
  // 兩校區都可登記照片（前台依 ref 取用）
  const refs = new Set([...directory.buildings, ...directory.sections, ...directory.facilities].map(p => p.ref));
  const errors = [],
    seen = new Set();
  for (const p of file.photos) {
    if (!refs.has(p.ref) || seen.has(p.ref)) errors.push('照片 ref 不存在或重複：' + p.ref);
    seen.add(p.ref);
    if (!/^assets\/photos\/[a-z0-9-]+\.(webp|jpg|jpeg|png)$/.test(p.image ?? ''))
      errors.push('照片路徑須在 assets/photos/：' + p.ref);
    else if (publicDir && !existsSync(new URL(p.image, publicDir))) errors.push('照片檔不存在：' + p.image);
    const names = { alt: '替代文字', credit: '拍攝者／出處', source: '來源網址', license: '授權' };
    for (const key of ['alt', 'credit', 'source', 'license'])
      if (typeof p[key] !== 'string' || !p[key].trim()) errors.push(`照片缺${names[key]}：` + p.ref);
  }
  return errors;
}
