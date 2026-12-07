import test from 'node:test';
import assert from 'node:assert/strict';
import { stateFromUrl, shareUrl } from '../app/src/store/store.ts';
import { hereUrl } from '../app/src/ui/QrSimulator.tsx';

test('現場 QR 網址帶入「你在這裡」，只認八甲 ref', () => {
  assert.equal(stateFromUrl(new URL('http://x/?campus=bajia&here=BJ-BUS-1')).hereRef, 'BJ-BUS-1');
  assert.equal(stateFromUrl(new URL('http://x/?here=EP-BUS-1')).hereRef, null);
  assert.equal(stateFromUrl(new URL('http://x/?campus=erping&here=BJ-BUS-1')).hereRef, null);
  assert.equal(stateFromUrl(new URL('http://x/')).hereRef, null);
});

test('QR 內容只帶校區與 here；分享網址不帶 here', () => {
  assert.equal(
    hereUrl('BJ-BUS-4', 'http://example.test/map/?poi=BJ-L1#x'),
    'http://example.test/map/?campus=bajia&here=BJ-BUS-4',
  );
  assert.ok(!shareUrl('BJ-L1', 'http://example.test/?here=BJ-BUS-1').includes('here='));
});
