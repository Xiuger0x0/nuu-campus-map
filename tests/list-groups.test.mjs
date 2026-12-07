import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';
import { browseItems, summaryOf } from '../app/src/data/listGroups.ts';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const provider = createDataProvider(read('data/floors.json'), null, read('data/admin-services.json').services);
const items = browseItems(provider.pois, provider.services);

test('清單瀏覽四類：宿舍、AED、站牌等歸到「其他」，每個建築與設施都至少出現一次', () => {
  assert.deepEqual([...new Set(items.map(i => i.group))], ['admin', 'teaching', 'dining', 'other']);
  for (const ref of ['BJ-M6', 'BJ-AED-1', 'BJ-BUS-1', 'BJ-Q1'])
    assert.equal(items.find(i => i.ref === ref)?.group, 'other', ref);
  for (const p of provider.pois.filter(p => p.kind !== 'building_section'))
    assert.ok(
      items.some(i => i.ref === p.ref),
      p.ref,
    );
});

test('系所・教室：一個系所一張卡，標題是系名而不是院館名，點選帶到所在建築', () => {
  const cs = items.find(i => i.title === '資訊工程學系');
  assert.equal(cs.ref, 'BJ-B4');
  assert.equal(cs.code, 'B4');
  assert.deepEqual(cs.label, ['學系', 'Department']);
  // 分區裡的系辦也要列出，但帶到整棟（前端不顯示分區）
  assert.equal(items.find(i => i.title === '化學工程學系').ref, 'BJ-A2');
  assert.ok(
    items.some(i => i.group === 'teaching' && i.label[0] === '教室' && i.code === 'G1'),
    '共教大樓的共同教室',
  );
  assert.equal(
    new Set(items.filter(i => i.group === 'teaching').map(i => i.title)).size,
    items.filter(i => i.group === 'teaching').length,
    '不重複',
  );
});

test('圖卡摘要是服務示意（業務詞），不條列樓層單位，也不含分區代碼或資料核對註記', () => {
  const admin = items.find(i => i.ref === 'BJ-I1');
  assert.match(admin.summary, /修繕/);
  assert.doesNotMatch(admin.summary, /文書組|冷氣壞了/);
  assert.doesNotMatch(items.find(i => i.ref === 'BJ-BUS-2').summary, /推定|名錄/);
  for (const i of items) assert.ok(i.summary && !/A1a|A2b|分區/.test(i.summary), `${i.title}：${i.summary}`);
  assert.match(summaryOf(provider.getPOI('BJ-STORE-1')), /07:00/);
  assert.match(summaryOf(provider.getPOI('BJ-G3'), provider.services), /選課/);
});
