import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { validateIllustration, illustrationReleaseAudit } from '../tools/illustration-core.mjs';

const directory = JSON.parse(await fs.readFile('data/floors.json', 'utf8'));
const art = JSON.parse(await fs.readFile('data/illustration.json', 'utf8'));
const confirmAll = (a, date = '2026-12-07') => ({
  ...a,
  anchors: a.anchors.map(p => ({ ...p, status: 'confirmed', confirmedAt: date })),
  landmarks: (a.landmarks ?? []).map(p => ({ ...p, status: 'confirmed', confirmedAt: date })),
});

test('熱區可標為已確認，但必須附確認日期；草稿不可帶日期', () => {
  assert.deepEqual(validateIllustration(directory, confirmAll(art)), []);
  const [first, ...rest] = art.anchors;
  const noDate = { ...art, anchors: [{ ...first, status: 'confirmed' }, ...rest] };
  assert.ok(validateIllustration(directory, noDate).some(e => e.includes('confirmedAt')));
  const draftWithDate = { ...art, anchors: [{ ...first, confirmedAt: '2026-12-07' }, ...rest] };
  assert.ok(validateIllustration(directory, draftWithDate).some(e => e.includes('草稿不可帶確認日期')));
  const otherStatus = { ...art, anchors: [{ ...first, status: 'verified' }, ...rest] };
  assert.ok(validateIllustration(directory, otherStatus).length);
  assert.ok(validateIllustration(directory, { ...art, status: 'published' }).length);
});

test('release 閘門：定稿底圖、全部確認、每棟建築都有熱區才放行', () => {
  const current = illustrationReleaseAudit(directory, art, 'bajia');
  assert.equal(current.ready, false);
  assert.equal(current.final, false);
  assert.equal(current.confirmed, 0);

  const done = { ...confirmAll(art), status: 'final' };
  assert.deepEqual(validateIllustration(directory, done), []);
  assert.equal(illustrationReleaseAudit(directory, done, 'bajia').ready, true);
  // 底圖仍是概念稿 → 不放行
  assert.equal(illustrationReleaseAudit(directory, confirmAll(art), 'bajia').ready, false);
  // 少一個確認 → 不放行
  const oneDraft = { ...done, anchors: [{ ...art.anchors[0] }, ...done.anchors.slice(1)] };
  assert.equal(illustrationReleaseAudit(directory, oneDraft, 'bajia').ready, false);
  // 少一棟建築的熱區 → 不放行，並列出是哪一棟
  const building = directory.buildings.find(b => b.campus === 'bajia').ref;
  const missing = { ...done, anchors: done.anchors.filter(a => a.ref !== building) };
  const audit = illustrationReleaseAudit(directory, missing, 'bajia');
  assert.equal(audit.ready, false);
  assert.deepEqual(audit.missingBuildings, [building]);
});
