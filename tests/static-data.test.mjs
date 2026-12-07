import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { loadDataProvider } from '../app/src/data/dataProvider.ts';
import { clearDataCache, loadPhotos, loadTimetable } from '../app/src/data/staticData.ts';

const directory = await fs.readFile('data/floors.json', 'utf8');
const services = await fs.readFile('data/admin-services.json', 'utf8');

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  const urls = [];
  clearDataCache();
  globalThis.fetch = async url => {
    urls.push(String(url));
    return handler(String(url));
  };
  try {
    await run(urls);
  } finally {
    globalThis.fetch = original;
    clearDataCache();
  }
}

test('切換校區時名錄與業務只下載一次，插畫依校區各自下載', async () => {
  await withFetch(
    url =>
      url.endsWith('floors.json')
        ? new Response(directory)
        : url.endsWith('admin-services.json')
          ? new Response(services)
          : new Response('', { status: 404 }),
    async urls => {
      await loadDataProvider('bajia');
      await loadDataProvider('erping');
      await loadDataProvider('bajia');
      assert.equal(urls.filter(u => u.endsWith('/floors.json')).length, 1);
      assert.equal(urls.filter(u => u.endsWith('/admin-services.json')).length, 1);
      // 404 不留快取：下次仍會重試
      assert.equal(urls.filter(u => u.endsWith('/illustration.json')).length, 2);
      assert.equal(urls.filter(u => u.endsWith('/illustration-erping.json')).length, 1);
    },
  );
});

test('名錄下載失敗不留快取，重試可成功', async () => {
  let fail = true;
  await withFetch(
    url =>
      url.endsWith('floors.json') && fail
        ? new Response('', { status: 503 })
        : url.endsWith('floors.json')
          ? new Response(directory)
          : url.endsWith('admin-services.json')
            ? new Response(services)
            : new Response('', { status: 404 }),
    async () => {
      await assert.rejects(loadDataProvider('bajia'), /名錄暫時無法載入/);
      fail = false;
      assert.ok((await loadDataProvider('bajia')).pois.length > 0);
    },
  );
});

test('照片與時刻表為選填：讀不到或格式不符時不拋錯', async () => {
  await withFetch(
    url =>
      url.endsWith('photos.json')
        ? new Response('{"photos":"oops"}')
        : url.endsWith('bus-timetable-erping.json')
          ? new Response('{"schemaVersion":2,"departures":[]}')
          : new Response('', { status: 404 }),
    async () => {
      assert.deepEqual(await loadPhotos(), []);
      assert.equal(await loadTimetable('bajia'), null);
      assert.equal(await loadTimetable('erping'), null);
    },
  );
  await withFetch(
    () => {
      throw new TypeError('offline');
    },
    async () => {
      assert.deepEqual(await loadPhotos(), []);
      assert.equal(await loadTimetable('bajia'), null);
    },
  );
});
