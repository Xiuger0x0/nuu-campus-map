import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateIllustration } from '../tools/illustration-core.mjs';
import { createDataProvider } from '../app/src/data/dataProvider.ts';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const data = read('data/floors.json');
const art = read('data/illustration-erping.json');

test('二坪山插畫熱區：17 棟都有草稿點，只能指向二坪 ref', () => {
  assert.deepEqual(validateIllustration(data, art, 'erping'), []);
  const buildings = data.buildings.filter(b => b.campus === 'erping').map(b => b.ref);
  for (const ref of buildings)
    assert.ok(
      art.anchors.some(a => a.ref === ref),
      ref,
    );
  assert.ok(
    validateIllustration(
      data,
      {
        ...art,
        anchors: [...art.anchors, { ref: 'BJ-L1', x: 0.5, y: 0.5, status: 'draft', source: 'illustration-layout' }],
      },
      'erping',
    ).some(e => e.includes('BJ-L1')),
  );
});

test('二坪山名錄獨立於八甲：只含 EP 地點，室內設施掛在所屬建築', () => {
  const provider = createDataProvider(data, null, [], art, 'erping');
  assert.ok(provider.pois.length > 0 && provider.pois.every(p => p.ref.startsWith('EP-') && p.campus === 'erping'));
  assert.equal(provider.getPOI('EP-STORE-1').location.buildingRef, 'EP-F1');
  assert.equal(provider.search('資管')[0]?.poi.ref, 'EP-C1');
});
