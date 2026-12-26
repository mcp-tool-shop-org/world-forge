// safe-display.ts — crash-free value formatting for untrusted JSON values

/**
 * Safely convert an unknown value into a printable string without ever invoking
 * potentially non-callable or throwing `toString`, `valueOf`, or
 * `Symbol.toPrimitive` methods (e.g. `JSON.parse('{"toString":1}')`,
 * `Object.create(null)`).
 *
 * - Strings are returned verbatim so valid error/advisory copy is unchanged.
 * - Primitives (`number`, `boolean`, `null`, `undefined`, `bigint`) convert
 *   without triggering prototype lookups.
 * - Objects and arrays serialize via `JSON.stringify` inside `try/catch`,
 *   falling back to `Object.prototype.toString.call(value)` (and `"[object]"`
 *   if a hostile `Symbol.toStringTag` getter throws).
 */
export function safeDisplay(value: unknown): string {
  if (typeof value === 'string') return value;
  if (
    value === null
    || value === undefined
    || typeof value === 'number'
    || typeof value === 'boolean'
    || typeof value === 'bigint'
  ) {
    return `${value}`;
  }
  if (typeof value === 'symbol') {
    return Symbol.prototype.toString.call(value);
  }
  if (typeof value === 'function') {
    return `[function ${value.name || 'anonymous'}]`;
  }
  try {
    const json = JSON.stringify(value);
    if (typeof json === 'string') return json;
  } catch {
    // Circular reference or throwing toJSON — fall through to Object.prototype.toString.
  }
  try {
    return Object.prototype.toString.call(value);
  } catch {
    return '[object]';
  }
}
