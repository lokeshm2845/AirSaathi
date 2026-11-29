import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TtlCache } from '../src/utils/ttlCache.js';

const clock = () => {
  let now = 0;
  return { now: () => now, advance: (ms) => { now += ms; } };
};

test('entries expire after their TTL', () => {
  const time = clock();
  const cache = new TtlCache({ ttlMs: 1000, now: time.now });
  cache.set('a', 1);
  assert.equal(cache.get('a'), 1);
  time.advance(1000);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.size, 0);
});

test('least recently used entry is evicted when full', () => {
  const cache = new TtlCache({ ttlMs: 1000, maxEntries: 2 });
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a'); // "a" is now most recent
  cache.set('c', 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
});

test('wrap() de-duplicates concurrent requests for the same key', async () => {
  const cache = new TtlCache({ ttlMs: 1000 });
  let calls = 0;
  const producer = async () => { calls += 1; return 'value'; };
  const results = await Promise.all([cache.wrap('k', producer), cache.wrap('k', producer), cache.wrap('k', producer)]);
  assert.deepEqual(results, ['value', 'value', 'value']);
  assert.equal(calls, 1);
});

test('wrap() does not cache failures', async () => {
  const cache = new TtlCache({ ttlMs: 1000 });
  await assert.rejects(cache.wrap('k', async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await cache.wrap('k', async () => 'ok'), 'ok');
});

test('constructor rejects an invalid TTL', () => {
  assert.throws(() => new TtlCache({ ttlMs: 0 }), TypeError);
});
