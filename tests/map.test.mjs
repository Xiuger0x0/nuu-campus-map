import test from 'node:test';
import assert from 'node:assert/strict';
import { mapFocus } from '../app/src/data/mapSelection.ts';

test('2D 聚焦只依 ref，不能從同名建物推測位置或借用父建物位置', () => {
  const map = {
    points: [],
    features: [
      {
        ref: 'BJ-A1',
        name: '同名',
        points: [
          [0, 0],
          [20, 10],
        ],
      },
    ],
  };
  assert.deepEqual(mapFocus(map, 'BJ-A1'), [10, 5]);
  assert.equal(mapFocus(map, 'BJ-A1a'), null);
  assert.equal(mapFocus(map, '同名'), null);
});
test('2D 優先使用明確入口或服務座標，保留來源值', () => {
  const map = {
    points: [{ ref: 'BJ-A1', point: [3, 7] }],
    features: [
      {
        ref: 'BJ-A1',
        points: [
          [0, 0],
          [20, 10],
        ],
      },
    ],
  };
  assert.deepEqual(mapFocus(map, 'BJ-A1'), [3, 7]);
});
