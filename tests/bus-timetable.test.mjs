import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateTimetable } from '../tools/timetable-core.mjs';
import { departuresAt, upcomingDepartures, minutesUntil } from '../app/src/data/timetable.ts';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const directory = read('data/floors.json');
const tt = read('data/bus-timetable.json');
// 2026-11-12 是週四（上課日）、2026-11-14 是週六
const at = (day, time) => {
  const [h, m] = time.split(':').map(Number);
  return new Date(2026, 10, day, h, m);
};

test('時刻表通過驗證，且保留公告來源與版本', () => {
  assert.deepEqual(validateTimetable(directory, tt), []);
  assert.equal(tt.version, '1151005');
  assert.match(tt.source, /^https:\/\/ppm\.nuu\.edu\.tw\//);
  assert.equal(tt.departures.length, 52);
});

test('驗證會擋下亂序時間、不存在的班別與站牌', () => {
  const bad = {
    ...tt,
    departures: [
      { time: '09:00', kind: 'shuttle', to: 'x' },
      { time: '08:00', kind: 'ghost', to: 'x' },
    ],
    kinds: { ...tt.kinds, shuttle: { ...tt.kinds.shuttle, stops: ['BJ-NOPE'] } },
  };
  const errors = validateTimetable(directory, bad);
  assert.ok(errors.some(e => e.includes('未依序')));
  assert.ok(errors.some(e => e.includes('ghost')));
  assert.ok(errors.some(e => e.includes('BJ-NOPE')));
});

test('5815 只在圓環站列出；其他班車站只有專車與延長專車', () => {
  assert.ok(departuresAt(tt, 'BJ-BUS-1').some(d => d.kind.startsWith('5815')));
  assert.ok(departuresAt(tt, 'BJ-BUS-3').every(d => d.kind === 'shuttle' || d.kind === 'extended'));
});

test('下一班：上課日依時間排列，含正在這一分鐘發車的班次', () => {
  const next = upcomingDepartures(tt, 'BJ-BUS-1', at(12, '09:45'));
  assert.deepEqual(
    next.map(d => d.time),
    ['09:45', '09:50', '10:05'],
  );
  assert.equal(minutesUntil(next[2], at(12, '09:45')), 20);
});

test('週末略過專車與延長專車，只剩 5815', () => {
  const next = upcomingDepartures(tt, 'BJ-BUS-1', at(14, '09:00'), 10);
  assert.ok(next.length > 0);
  assert.ok(next.every(d => d.kind.startsWith('5815')));
  assert.deepEqual(upcomingDepartures(tt, 'BJ-BUS-3', at(14, '09:00')), []);
});

test('末班之後沒有班次', () => {
  assert.deepEqual(upcomingDepartures(tt, 'BJ-BUS-1', at(12, '22:00')), []);
});

test('TDX 預估到站只留校內站名，欄位精簡且依方向、站序排列', async () => {
  const { simplifyEta } = await import('../tools/tdx-proxy.mjs');
  const rows = [
    { StopName: { Zh_tw: '苗栗站' }, Direction: 0, StopSequence: 18, EstimateTime: 30, StopStatus: 0 },
    {
      StopName: { Zh_tw: '八甲校區1' },
      StopUID: 'X2',
      Direction: 0,
      StopSequence: 20,
      EstimateTime: 840,
      StopStatus: 0,
      PlateNumb: '876-U7',
    },
    {
      StopName: { Zh_tw: '八甲校區2' },
      StopUID: 'X1',
      Direction: 0,
      StopSequence: 19,
      EstimateTime: 780,
      StopStatus: 0,
      PlateNumb: '-1',
    },
    { StopName: { Zh_tw: '聯合大學' }, Direction: 1, StopSequence: 5, StopStatus: 3 },
  ];
  const out = simplifyEta(rows);
  // 二坪山的「聯合大學」站也轉送（ADR-043），其他站如苗栗站不轉送
  assert.deepEqual(
    out.map(s => s.stop),
    ['八甲校區2', '八甲校區1', '聯合大學'],
  );
  assert.equal(out[0].plate, null);
  assert.equal(out[1].plate, '876-U7');
  assert.deepEqual(simplifyEta(null), []);
});

test('即時動態每個方向只留一行：取八甲各站（含 5815A）中最快到的', async () => {
  const { summarizeLive } = await import('../app/src/data/busLive.ts');
  const s = o => ({
    stop: '八甲校區2',
    stopUID: null,
    sequence: 19,
    direction: 0,
    subRoute: '5815',
    plate: null,
    etaSeconds: null,
    status: 1,
    nextBusTime: null,
    updated: null,
    ...o,
  });
  const out = summarizeLive([
    s({}),
    s({ stop: '八甲校區1', sequence: 20, status: 0, etaSeconds: 400, plate: '876-U7' }),
    s({ sequence: 21, status: 0, etaSeconds: 520 }),
    s({ direction: 1, sequence: 40 }),
    s({ direction: 1, sequence: 40, subRoute: '5815A' }),
  ]);
  assert.deepEqual(
    out.map(d => [d.direction, d.best.stop, d.best.etaSeconds]),
    [
      [0, '八甲校區1', 400],
      [1, '八甲校區2', null],
    ],
  );
});

test('只能下車的站不列發車時間，且不可同時列在班別停靠站', () => {
  for (const ref of ['BJ-BUS-4', 'BJ-BUS-5']) {
    assert.ok(tt.alightOnly[ref]);
    assert.deepEqual(departuresAt(tt, ref), []);
  }
  const bad = {
    ...tt,
    kinds: { ...tt.kinds, shuttle: { ...tt.kinds.shuttle, stops: [...tt.kinds.shuttle.stops, 'BJ-BUS-4'] } },
  };
  assert.ok(validateTimetable(directory, bad).some(e => e.includes('只能下車')));
});

test('二坪山時刻表：60 班、驗證通過，往彎瓦與往火車站提醒到大門對面站牌', async () => {
  const ep = read('data/bus-timetable-erping.json');
  assert.deepEqual(validateTimetable(directory, ep, 'erping'), []);
  assert.equal(ep.departures.length, 60);
  assert.ok(ep.departures.filter(d => d.kind === '5815-wanwa').every(d => d.note?.includes('對面站牌')));
  assert.ok(
    validateTimetable(directory, ep).some(e => e.includes('EP-BUS-1')),
    '用八甲規則驗證會擋下二坪站牌',
  );
  const next = upcomingDepartures(ep, 'EP-BUS-1', at(12, '13:10'), 3);
  assert.deepEqual(
    next.map(d => d.time),
    ['13:15', '13:15', '13:40'],
  );
});
