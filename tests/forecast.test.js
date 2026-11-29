import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCleanestWindow } from '../src/engine/forecast.js';
import { DELHI_WINTER } from './helpers.js';

test('finds the cleanest daytime 2-hour window and the worst hour', () => {
  const window = findCleanestWindow(DELHI_WINTER.hourly, { fromTime: '2026-11-30T08:00' });
  assert.equal(window.day, 'today');
  assert.equal(window.start, '13:00');
  assert.equal(window.end, '15:00');
  assert.equal(window.avgPm25, 70);
  assert.equal(window.worst.pm25, 240);
  assert.equal(window.reductionPercent, 71);
});

test('looks into tomorrow when today’s daylight has passed', () => {
  const window = findCleanestWindow(DELHI_WINTER.hourly, { fromTime: '2026-11-30T22:00' });
  assert.equal(window.day, 'tomorrow');
  assert.equal(window.start, '13:00');
});

test('ignores night hours even if they are cleaner', () => {
  const hourly = [
    { time: '2026-11-30T02:00', pm2_5: 5 },
    { time: '2026-11-30T03:00', pm2_5: 5 },
    { time: '2026-11-30T10:00', pm2_5: 80 },
    { time: '2026-11-30T11:00', pm2_5: 90 },
  ];
  const window = findCleanestWindow(hourly, { fromTime: '2026-11-30T00:00' });
  assert.equal(window.start, '10:00');
});

test('skips missing readings and returns null with no data', () => {
  assert.equal(findCleanestWindow([], { fromTime: '2026-11-30T08:00' }), null);
  assert.equal(findCleanestWindow(null, { fromTime: '2026-11-30T08:00' }), null);
  assert.equal(findCleanestWindow([{ time: '2026-11-30T10:00', pm2_5: null }], { fromTime: '2026-11-30T08:00' }), null);
});
