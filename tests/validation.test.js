import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateLocation, validateProfile, validateQuestion, validateCityQuery, cleanText, DEFAULT_PROFILE,
} from '../src/validation.js';
import { ValidationError } from '../src/errors.js';

test('location accepts valid coordinates and trims the label', () => {
  assert.deepEqual(validateLocation({ lat: 28.6, lon: 77.2, label: '  New   Delhi ' }), { lat: 28.6, lon: 77.2, label: 'New Delhi' });
  assert.deepEqual(validateLocation({ lat: '19.07', lon: '72.87' }), { lat: 19.07, lon: 72.87, label: '' });
});

test('location rejects out-of-range or missing values', () => {
  assert.throws(() => validateLocation({ lat: 91, lon: 0 }), ValidationError);
  assert.throws(() => validateLocation({ lat: 0, lon: -181 }), ValidationError);
  assert.throws(() => validateLocation({ lat: 'abc', lon: 0 }), ValidationError);
  assert.throws(() => validateLocation(null), ValidationError);
  assert.throws(() => validateLocation([1, 2]), ValidationError);
});

test('profile falls back to safe defaults', () => {
  assert.deepEqual(validateProfile({}), { ...DEFAULT_PROFILE });
  assert.deepEqual(validateProfile(), { ...DEFAULT_PROFILE });
});

test('profile rejects unknown enum values and wrong types', () => {
  assert.throws(() => validateProfile({ commuteMode: 'rocket' }), /commuteMode/);
  assert.throws(() => validateProfile({ household: ['aliens'] }), /household/);
  assert.throws(() => validateProfile({ household: 'children' }), /household/);
  assert.throws(() => validateProfile({ hasAirPurifier: 'yes' }), /hasAirPurifier/);
  assert.throws(() => validateProfile({ commuteKm: 5000 }), /commuteKm/);
  assert.throws(() => validateProfile({ language: 'xx' }), /language/);
});

test('profile de-duplicates household members', () => {
  assert.deepEqual(validateProfile({ household: ['children', 'children'] }).household, ['children']);
});

test('question is cleaned and length-limited', () => {
  assert.equal(validateQuestion('  Is it safe\n\nto walk?  '), 'Is it safe to walk?');
  assert.throws(() => validateQuestion('hi'), ValidationError);
  assert.throws(() => validateQuestion('x'.repeat(501)), ValidationError);
  assert.throws(() => validateQuestion(42), ValidationError);
});

test('control characters are stripped from free text', () => {
  assert.equal(cleanText('a\u0000b\u0007c'), 'a b c');
});

test('city search allows Indian place names and blocks markup', () => {
  assert.equal(validateCityQuery('Navi Mumbai'), 'Navi Mumbai');
  assert.equal(validateCityQuery('दिल्ली'), 'दिल्ली');
  assert.throws(() => validateCityQuery('<script>'), ValidationError);
  assert.throws(() => validateCityQuery('a'), ValidationError);
  assert.throws(() => validateCityQuery(undefined), ValidationError);
});

test('browser-supplied air readings are range-checked and size-limited', async () => {
  const { validateAirReading } = await import('../src/validation.js');
  const ok = validateAirReading({ time: '2026-11-30T08:00', pollutants: { pm2_5: 100 }, hourly: [] });
  assert.equal(ok.pollutants.pm2_5, 100);
  assert.equal(ok.pollutants.ozone, null);
  assert.throws(() => validateAirReading({ time: '2026-11-30T08:00', pollutants: { pm2_5: -1 }, hourly: [] }), ValidationError);
  assert.throws(() => validateAirReading({ time: '2026-11-30T08:00', pollutants: {}, hourly: new Array(73).fill({}) }), ValidationError);
  assert.throws(() => validateAirReading({ time: '2026-11-30T08:00', pollutants: {}, hourly: [{ time: 'x' }] }), ValidationError);
  assert.throws(() => validateAirReading('nope'), ValidationError);
});
