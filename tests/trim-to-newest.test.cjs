const assert = require('node:assert/strict');
const { test } = require('node:test');
const { trimToNewest } = require('../.test-build/shared/collections/trimToNewest.js');

test('trimToNewest keeps the newest entries of a Map in insertion order', () => {
  const map = new Map([['a', 1], ['b', 2], ['c', 3], ['d', 4]]);
  map.delete('a'); map.set('a', 1); // re-inserted: now the newest
  trimToNewest(map, 2);
  assert.deepEqual([...map.keys()], ['d', 'a']);
});

test('trimToNewest trims a Set, leaves a small collection alone and can empty it', () => {
  const set = new Set(['x', 'y', 'z']);
  trimToNewest(set, 3);
  assert.deepEqual([...set], ['x', 'y', 'z']);
  trimToNewest(set, 1);
  assert.deepEqual([...set], ['z']);
  trimToNewest(set, 0);
  assert.equal(set.size, 0);
  trimToNewest(new Map(), 0);
});

test('trimToNewest refuses a negative or fractional bound by name', () => {
  assert.throws(() => trimToNewest(new Set([1]), -1), /max must be a non-negative integer/);
  assert.throws(() => trimToNewest(new Set([1]), 1.5), /max must be a non-negative integer/);
});
