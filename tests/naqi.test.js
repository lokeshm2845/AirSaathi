import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subIndex, computeNaqi, categoryFor, CATEGORIES } from '../src/engine/naqi.js';

test('PM2.5 sub-index matches CPCB breakpoints at band edges', () => {
  assert.equal(subIndex('pm2_5', 0), 0);
  assert.equal(subIndex('pm2_5', 30), 50);
  assert.equal(subIndex('pm2_5', 60), 100);
  assert.equal(subIndex('pm2_5', 90), 200);
  assert.equal(subIndex('pm2_5', 120), 300);
  assert.equal(subIndex('pm2_5', 250), 400);
});

test('values in the gap between bands stay in the lower band', () => {
  assert.equal(subIndex('pm2_5', 30.5), 50);
});

test('index saturates at 500 for extreme readings', () => {
  assert.equal(subIndex('pm2_5', 900), 500);
});

test('carbon monoxide is converted from µg/m³ to mg/m³', () => {
  // 2000 µg/m³ = 2 mg/m³ = top of "Satisfactory" (100)
  assert.equal(subIndex('carbon_monoxide', 2000), 100);
});

test('invalid inputs produce null instead of a misleading number', () => {
  assert.equal(subIndex('pm2_5', -5), null);
  assert.equal(subIndex('pm2_5', Number.NaN), null);
  assert.equal(subIndex('pm2_5', null), null);
  assert.equal(subIndex('unknown_gas', 10), null);
});

test('overall NAQI is the worst sub-index and names the dominant pollutant', () => {
  const result = computeNaqi({ pm2_5: 215, pm10: 120, nitrogen_dioxide: 40 });
  assert.equal(result.dominantPollutant, 'pm2_5');
  assert.equal(result.dominantLabel, 'PM2.5');
  assert.equal(result.aqi, result.subIndices.pm2_5);
  assert.equal(result.category.key, 'very_poor');
});

test('computeNaqi handles a reading with no usable values', () => {
  const result = computeNaqi({ pm2_5: null });
  assert.equal(result.aqi, null);
  assert.equal(result.category, null);
  assert.deepEqual(result.subIndices, {});
});

test('categories cover the full 0–500 range in order', () => {
  assert.equal(categoryFor(0).key, 'good');
  assert.equal(categoryFor(50).key, 'good');
  assert.equal(categoryFor(51).key, 'satisfactory');
  assert.equal(categoryFor(201).key, 'poor');
  assert.equal(categoryFor(500).key, 'severe');
  assert.equal(categoryFor(undefined), null);
  assert.deepEqual(CATEGORIES.map((c) => c.level), [0, 1, 2, 3, 4, 5]);
});
