// json-clone.ts — Browser-safe recursive JSON deep-clone and deterministic key sorting.
//
// Used by converters and exportToEngine (F-9bcffb2c) so exported ContentPack
// artifacts contain zero shared mutable references with the caller's
// WorldProject, normalize any custom toJSON() values (such as Date) before
// in-memory content hashing, and serialize byte-identically regardless of
// input dictionary key insertion order.

const DEFAULT_MAX_TO_JSON_DEPTH = 32;

function cloneAndSortJsonInternal<T>(
  value: T,
  ancestors: WeakSet<object>,
  toJsonDepth: number,
): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const obj = value as object;
  if (ancestors.has(obj)) {
    throw new TypeError('Converting circular structure to JSON in cloneAndSortJson');
  }
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
    if (toJsonDepth >= DEFAULT_MAX_TO_JSON_DEPTH) {
      throw new RangeError(
        `Exceeded maximum toJSON() recursion depth (${DEFAULT_MAX_TO_JSON_DEPTH}) in cloneAndSortJson`,
      );
    }
    ancestors.add(obj);
    try {
      const converted = ((value as unknown) as { toJSON: () => unknown }).toJSON();
      return cloneAndSortJsonInternal(converted, ancestors, toJsonDepth + 1) as T;
    } finally {
      ancestors.delete(obj);
    }
  }
  ancestors.add(obj);
  try {
    if (Array.isArray(value)) {
      return value.map((el) =>
        el === undefined ? null : cloneAndSortJsonInternal(el, ancestors, toJsonDepth),
      ) as T;
    }
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(src).sort()) {
      const v = src[k];
      if (v !== undefined) {
        out[k] = cloneAndSortJsonInternal(v, ancestors, toJsonDepth);
      }
    }
    return out as T;
  } finally {
    ancestors.delete(obj);
  }
}

/**
 * Deep-clone a JSON-compatible value while recursively sorting all plain-object
 * keys alphabetically and normalizing custom `toJSON()` objects (e.g. `Date`).
 * Throws `TypeError` on circular references and `RangeError` on unbounded
 * `toJSON()` recursion. Shared non-circular references (DAGs) are preserved as
 * independent cloned copies.
 */
export function cloneAndSortJson<T>(value: T): T {
  return cloneAndSortJsonInternal(value, new WeakSet<object>(), 0);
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
