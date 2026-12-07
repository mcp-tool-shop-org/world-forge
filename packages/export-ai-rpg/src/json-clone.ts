// json-clone.ts — Browser-safe recursive JSON deep-clone and deterministic key sorting.
//
// Used by converters and exportToEngine (F-9bcffb2c) so exported ContentPack
// artifacts contain zero shared mutable references with the caller's
// WorldProject, normalize any custom toJSON() values (such as Date) before
// in-memory content hashing, and serialize byte-identically regardless of
// input dictionary key insertion order.

/**
 * Deep-clone a JSON-compatible value while recursively sorting all plain-object
 * keys alphabetically and normalizing custom `toJSON()` objects (e.g. `Date`).
 */
export function cloneAndSortJson<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
    return cloneAndSortJson(((value as unknown) as { toJSON: () => unknown }).toJSON()) as T;
  }
  if (Array.isArray(value)) {
    return value.map((el) => (el === undefined ? null : cloneAndSortJson(el))) as T;
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src).sort()) {
    const v = src[k];
    if (v !== undefined) {
      out[k] = cloneAndSortJson(v);
    }
  }
  return out as T;
}

/**
 * Shallow-or-deep clone a `Record<string, V>` with keys sorted alphabetically.
 */
export function sortRecord<V>(record: Readonly<Record<string, V>>): Record<string, V> {
  const out: Record<string, V> = {};
  for (const k of Object.keys(record).sort()) {
    const v = record[k];
    if (v !== undefined) {
      out[k] = cloneAndSortJson(v);
    }
  }
  return out;
}
