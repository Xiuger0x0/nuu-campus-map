import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { validateIllustration } from '../tools/illustration-core.mjs';
import { loadDataProvider } from '../app/src/data/dataProvider.ts';
import { clearDataCache } from '../app/src/data/staticData.ts';
const directory = JSON.parse(await fs.readFile('data/floors.json', 'utf8'));
const art = JSON.parse(await fs.readFile('data/illustration.json', 'utf8'));
test('概念插畫只接受既有 ref、本地資產與圖片範圍內的草稿座標', () => {
  assert.deepEqual(validateIllustration(directory, art), []);
  for (const patch of [{ ref: 'BJ-UNKNOWN' }, { x: 1.2 }, { status: 'confirmed' }]) {
    const bad = structuredClone(art);
    Object.assign(bad.anchors[0], patch);
    assert.ok(validateIllustration(directory, bad).length);
  }
  const duplicate = structuredClone(art);
  duplicate.anchors.push(duplicate.anchors[0]);
  assert.ok(validateIllustration(directory, duplicate).length);
  assert.ok(validateIllustration(directory, { ...art, image: 'https://example.invalid/tracker.png' }).length);
});
test('網站資料入口只載入名錄、業務及插畫；缺插畫時仍可搜尋', async () => {
  clearDataCache();
  const original = globalThis.fetch;
  const urls = [];
  try {
    globalThis.fetch = async url => {
      urls.push(String(url));
      if (String(url).endsWith('floors.json')) return new Response(JSON.stringify(directory));
      if (String(url).endsWith('admin-services.json'))
        return new Response(await fs.readFile('data/admin-services.json'));
      return new Response('', { status: 404 });
    };
    const provider = await loadDataProvider();
    assert.equal(provider.map, null);
    assert.equal(provider.illustration, null);
    assert.equal(provider.search('冷氣壞了')[0].poi.ref, 'BJ-I1');
    assert.deepEqual(urls, ['/data/floors.json', '/data/admin-services.json', '/data/illustration.json']);
  } finally {
    globalThis.fetch = original;
    clearDataCache();
  }
});
