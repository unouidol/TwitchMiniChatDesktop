/**
 * Deletes the oldest entries of a Map or Set (insertion order) until at most
 * `max` remain. Bounded caches use it after re-inserting a key to mark it as
 * recently used.
 *
 * It iterates the keys instead of reading `keys().next().value`: since
 * TypeScript 5.6 that value is typed `K | undefined` (the iterator may be
 * done), and the loop makes the "non-empty" invariant structural instead of
 * asserted. Deleting the entry being visited is safe for Map and Set iterators.
 */
export function trimToNewest<K>(collection: Map<K, unknown> | Set<K>, max: number): void {
  if (!Number.isInteger(max) || max < 0) throw new RangeError(`trimToNewest: max must be a non-negative integer, got ${max}`);
  for (const key of collection.keys()) {
    if (collection.size <= max) return;
    collection.delete(key);
  }
}
