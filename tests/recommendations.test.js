import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, assessRisk } from '../src/engine/recommendations.js';
import { computeNaqi } from '../src/engine/naqi.js';
import { findCleanestWindow } from '../src/engine/forecast.js';
import { validateProfile } from '../src/validation.js';
import { DELHI_WINTER, CLEAN_AIR } from './helpers.js';

const planFor = (reading, profileOverrides = {}) => {
  const naqi = computeNaqi(reading.pollutants);
  const window = findCleanestWindow(reading.hourly, { fromTime: reading.time });
  return buildPlan({ naqi, window, profile: validateProfile(profileOverrides) });
};
const allIds = (plan) => plan.sections.flatMap((s) => s.items.map((i) => i.id));
const findItem = (plan, id) => plan.sections.flatMap((s) => s.items).find((i) => i.id === id);

test('sensitive household members raise the effective risk by one band', () => {
  assert.deepEqual(assessRisk(2, []), { sensitive: false, effectiveLevel: 2, riskLevel: 'moderate' });
  assert.deepEqual(assessRisk(2, ['children']), { sensitive: true, effectiveLevel: 3, riskLevel: 'high' });
  assert.equal(assessRisk(5, ['elderly']).effectiveLevel, 5, 'never goes above severe');
});

test('very poor air: indoor workout, N95 and shut windows are high priority', () => {
  const plan = planFor(DELHI_WINTER);
  assert.equal(findItem(plan, 'exercise-indoors').priority, 'high');
  assert.equal(findItem(plan, 'mask').priority, 'high');
  assert.equal(findItem(plan, 'ventilation').priority, 'high');
  assert.match(findItem(plan, 'ventilation').detail, /13:00–15:00 today/);
  assert.ok(plan.topActions.length > 0 && plan.topActions.length <= 3);
});

test('clean air: encourages outdoor exercise and skips the mask', () => {
  const plan = planFor(CLEAN_AIR);
  const ids = allIds(plan);
  assert.ok(ids.includes('exercise-ok'));
  assert.ok(!ids.includes('mask'));
  assert.ok(!ids.includes('exercise-indoors'));
  assert.equal(plan.risk.riskLevel, 'low');
});

test('household-specific advice appears only for that household', () => {
  const withKids = allIds(planFor(DELHI_WINTER, { household: ['children', 'respiratory'] }));
  assert.ok(withKids.includes('children'));
  assert.ok(withKids.includes('medical'));
  const without = allIds(planFor(DELHI_WINTER));
  assert.ok(!without.includes('children'));
  assert.ok(!without.includes('medical'));
});

test('solid-fuel cooking and coal heating are flagged as high priority', () => {
  const plan = planFor(CLEAN_AIR, { cookingFuel: 'biomass', heating: 'coal_wood' });
  assert.equal(findItem(plan, 'cooking-fuel').priority, 'high');
  assert.equal(findItem(plan, 'heating-coal').priority, 'high');
});

test('car commuters see a quantified commute swap', () => {
  const plan = planFor(DELHI_WINTER, { commuteMode: 'car', commuteKm: 15 });
  const swap = findItem(plan, 'commute-swap');
  assert.ok(swap);
  assert.match(swap.impact, /kg CO₂ a week/);
  assert.ok(allIds(plan).includes('car-recirculate'));
});

test('open-air commuters are warned about exposure on bad days', () => {
  const plan = planFor(DELHI_WINTER, { commuteMode: 'two_wheeler', commuteKm: 5 });
  assert.equal(findItem(plan, 'commute-exposure').priority, 'high');
});

test('items inside each section are sorted high → low priority', () => {
  const order = { high: 0, medium: 1, low: 2 };
  for (const section of planFor(DELHI_WINTER, { household: ['elderly'] }).sections) {
    const ranks = section.items.map((i) => order[i.priority]);
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), `section ${section.id} is not sorted`);
  }
});

test('plan still builds when live data is missing', () => {
  const plan = buildPlan({ naqi: computeNaqi({}), window: null, profile: validateProfile({}) });
  assert.match(plan.headline, /unavailable/);
  assert.ok(plan.sections.length > 0);
});
