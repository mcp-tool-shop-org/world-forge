/**
 * Browser stub for node:crypto — export-unreal's CLI-only signing helper uses
 * createHash, which is never called from the in-browser World Inspector.
 */
export function createHash(): never {
  throw new Error('node:crypto is not available in the browser. Use CLI for signing.');
}
