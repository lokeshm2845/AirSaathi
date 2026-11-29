import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyCommuteKg, compareCommute } from '../src/engine/impact.js';

test('weekly commute CO2 counts both directions', () => {
  // 0.17 kg/km × 10 km × 2 × 5 days = 17 kg
  assert.equal(weeklyCommuteKg('car', 10, 5), 17);
  assert.equal(weeklyCommuteKg('walk', 10, 5), 0);
});

test('car commuters get transit and car-pool alternatives, best saving first', () => {
  const result = compareCommute({ commuteMode: 'car', commuteKm: 12, commuteDaysPerWeek: 5 });
  assert.equal(result.currentKgPerWeek, 20.4);
  const modes = result.alternatives.map((a) => a.mode);
  assert.ok(modes.includes('metro'));
  assert.ok(modes.includes('carpool'));
  assert.ok(!modes.includes('walk'), 'walking 12 km is not a realistic swap');
  assert.ok(!modes.includes('cycle'), 'cycling 12 km each way is beyond the practical limit');
  const savings = result.alternatives.map((a) => a.savedKgPerWeek);
  assert.deepEqual(savings, [...savings].sort((a, b) => b - a));
});

test('short commutes suggest walking and cycling', () => {
  const result = compareCommute({ commuteMode: 'two_wheeler', commuteKm: 1.5, commuteDaysPerWeek: 6 });
  const modes = result.alternatives.map((a) => a.mode);
  assert.ok(modes.includes('walk'));
  assert.ok(modes.includes('cycle'));
  assert.equal(result.alternatives[0].percentLess, 100);
});

test('no alternatives for work-from-home or zero-emission commutes', () => {
  assert.deepEqual(compareCommute({ commuteMode: 'wfh', commuteKm: 10, commuteDaysPerWeek: 5 }).alternatives, []);
  assert.deepEqual(compareCommute({ commuteMode: 'cycle', commuteKm: 5, commuteDaysPerWeek: 5 }).alternatives, []);
});
