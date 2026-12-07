import test from 'node:test';
import assert from 'node:assert/strict';
import { connectUrl, createStore, stateFromUrl } from '../app/src/store/store.ts';

/** 最小的瀏覽器歷史替身：back() 與真實瀏覽器一樣非同步觸發 popstate。 */
function fakeWindow(startUrl) {
  const entries = [{ url: startUrl, state: null }];
  let index = 0;
  const listeners = new Set();
  const win = {
    location: {
      get href() {
        return entries[index].url;
      },
    },
    history: {
      get state() {
        return entries[index].state;
      },
      pushState(state, _title, url) {
        entries.splice(index + 1);
        entries.push({ url: String(url), state });
        index++;
      },
      replaceState(state, _title, url) {
        entries[index] = { url: String(url), state };
      },
      back() {
        if (index === 0) return;
        index--;
        setTimeout(() => listeners.forEach(fn => fn()), 0);
      },
    },
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  };
  return { win, entries, back: () => win.history.back() };
}
const tick = () => new Promise(r => setTimeout(r, 5));
const BASE = 'https://example.test/nuu/?campus=bajia&view=list';

test('開詳情推一筆歷史；返回鍵只關詳情，保留清單檢視與搜尋字', async () => {
  const { win, entries, back } = fakeWindow(BASE);
  const store = createStore(stateFromUrl(new URL(BASE)));
  const stop = connectUrl(store, win);
  store.setState({ query: '圖書', activeCat: 'admin' });
  store.setState({ selectedRef: 'BJ-L1' });
  assert.equal(entries.length, 2);
  assert.match(win.location.href, /poi=BJ-L1/);
  // 換到另一個地點：改寫同一筆，不再疊
  store.setState({ selectedRef: 'BJ-A1' });
  assert.equal(entries.length, 2);
  back();
  await tick();
  const s = store.getState();
  assert.equal(s.selectedRef, null);
  assert.equal(s.viewMode, 'list');
  assert.equal(s.query, '圖書');
  assert.equal(s.activeCat, 'admin');
  assert.doesNotMatch(win.location.href, /poi=/);
  stop();
});

test('用畫面上的關閉鈕關詳情：退回推入前那一筆，並沿用關閉當下的檢視', async () => {
  const { win, entries } = fakeWindow(BASE);
  const store = createStore(stateFromUrl(new URL(BASE)));
  const stop = connectUrl(store, win);
  store.setState({ selectedRef: 'BJ-L1' });
  // 詳情開著時切到地圖（例如「在地圖上看」）
  store.setState({ viewMode: 'map' });
  store.setState({ selectedRef: null });
  await tick();
  assert.equal(store.getState().viewMode, 'map');
  assert.equal(store.getState().selectedRef, null);
  assert.match(win.location.href, /view=map/);
  assert.doesNotMatch(win.location.href, /poi=/);
  // 歷史沒有越疊越多：目前停在第一筆
  assert.equal(win.history.state, null);
  assert.equal(entries[0].url, win.location.href);
  stop();
});

test('從分享連結直接進入詳情：關閉時改寫網址，不會退出網站', async () => {
  const shared = 'https://example.test/nuu/?campus=bajia&poi=BJ-L1';
  const { win, entries } = fakeWindow(shared);
  let backCalled = false;
  const realBack = win.history.back;
  win.history.back = () => {
    backCalled = true;
    realBack();
  };
  const store = createStore(stateFromUrl(new URL(shared)));
  const stop = connectUrl(store, win);
  store.setState({ selectedRef: null });
  await tick();
  assert.equal(backCalled, false);
  assert.equal(entries.length, 1);
  assert.doesNotMatch(win.location.href, /poi=/);
  stop();
});
