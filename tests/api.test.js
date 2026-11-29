import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UpstreamError } from '../src/errors.js';
import { fakeAirService, fakeAiService } from './helpers.js';

const makeApp = (overrides = {}) => createApp({
  airService: fakeAirService(),
  aiService: fakeAiService(),
  rateLimitPerMinute: 100,
  ...overrides,
});

const validBody = {
  location: { lat: 28.61, lon: 77.21, label: 'New Delhi' },
  profile: { household: ['children'], commuteMode: 'car', commuteKm: 12 },
};

test('GET /api/health reports status and AI mode', async () => {
  const res = await request(makeApp()).get('/api/health').expect(200);
  assert.deepEqual(res.body, { status: 'ok', ai: 'gemini' });
});

test('POST /api/plan returns air data, cleanest window and a plan', async () => {
  const res = await request(makeApp()).post('/api/plan').send(validBody).expect(200);
  assert.equal(res.body.air.naqi.category.key, 'very_poor');
  assert.equal(res.body.window.start, '13:00');
  assert.equal(res.body.plan.risk.riskLevel, 'severe');
  assert.ok(res.body.plan.sections.length >= 3);
  assert.equal(res.body.summary.source, 'gemini');
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('POST /api/plan validates input', async () => {
  const res = await request(makeApp()).post('/api/plan').send({ location: { lat: 200, lon: 0 } }).expect(400);
  assert.equal(res.body.error.code, 'INVALID_INPUT');
  assert.equal(res.body.error.field, 'location.lat');
});

test('POST /api/chat answers a grounded question', async () => {
  const res = await request(makeApp()).post('/api/chat').send({ ...validBody, question: 'Can my kids play outside?' }).expect(200);
  assert.equal(res.body.answer, 'Answer to: Can my kids play outside?');
});

test('GET /api/places validates and returns matches', async () => {
  await request(makeApp()).get('/api/places').query({ q: '<b>' }).expect(400);
  const res = await request(makeApp()).get('/api/places').query({ q: 'Lucknow' }).expect(200);
  assert.equal(res.body.places[0].name, 'Lucknow');
});

test('upstream outages return 502 without leaking internals', async () => {
  const airService = { async getAirQuality() { throw new UpstreamError('Air-quality service timed out', { service: 'air' }); } };
  const original = console.error;
  console.error = () => {};
  try {
    const res = await request(makeApp({ airService })).post('/api/plan').send(validBody).expect(502);
    assert.equal(res.body.error.code, 'UPSTREAM_UNAVAILABLE');
    assert.ok(!JSON.stringify(res.body).includes('stack'));
  } finally {
    console.error = original;
  }
});

test('unexpected errors become a generic 500', async () => {
  const airService = { async getAirQuality() { throw new Error('db password is hunter2'); } };
  const original = console.error;
  console.error = () => {};
  try {
    const res = await request(makeApp({ airService })).post('/api/plan').send(validBody).expect(500);
    assert.ok(!res.body.error.message.includes('hunter2'));
  } finally {
    console.error = original;
  }
});

test('malformed and oversized JSON bodies are rejected', async () => {
  await request(makeApp()).post('/api/plan').set('Content-Type', 'application/json').send('{bad json').expect(400);
  const huge = { ...validBody, padding: 'x'.repeat(20_000) };
  const res = await request(makeApp()).post('/api/plan').send(huge).expect(413);
  assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('security headers are set on every response', async () => {
  const res = await request(makeApp()).get('/').expect(200);
  assert.match(res.headers['content-security-policy'], /default-src 'self'/);
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['permissions-policy'], /geolocation=\(self\)/);
  assert.equal(res.headers['x-powered-by'], undefined);
});

test('rate limiting kicks in after the configured limit', async () => {
  const app = makeApp({ rateLimitPerMinute: 2 });
  await request(app).get('/api/health').expect(200);
  await request(app).get('/api/health').expect(200);
  const res = await request(app).get('/api/health').expect(429);
  assert.equal(res.body.error.code, 'RATE_LIMITED');
});

test('unknown API routes return JSON 404', async () => {
  const res = await request(makeApp()).get('/api/nope').expect(404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('static front-end is served with an accessible document', async () => {
  const res = await request(makeApp()).get('/').expect(200);
  assert.match(res.text, /<html lang="en">/);
  assert.match(res.text, /Skip to main content/);
});

test('POST /api/plan uses browser-supplied air data when the server is rate-limited', async () => {
  const airService = { async getAirQuality() { throw new Error('should not be called'); } };
  const air = {
    time: '2026-11-30T08:00',
    timezone: 'Asia/Kolkata',
    usAqi: 200,
    pollutants: { pm2_5: 150, pm10: 200 },
    hourly: [{ time: '2026-11-30T14:00', pm2_5: 60, pm10: 90 }, { time: '2026-11-30T15:00', pm2_5: 65, pm10: 95 }],
  };
  const res = await request(makeApp({ airService })).post('/api/plan').send({ ...validBody, air }).expect(200);
  assert.equal(res.body.air.naqi.dominantPollutant, 'pm2_5');
  assert.equal(res.body.window.start, '14:00');
});

test('POST /api/plan rejects malformed browser-supplied air data', async () => {
  const res = await request(makeApp()).post('/api/plan')
    .send({ ...validBody, air: { time: 'yesterday', pollutants: {}, hourly: [] } }).expect(400);
  assert.equal(res.body.error.field, 'air.time');
});
