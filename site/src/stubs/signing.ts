/**
 * Browser stub for @world-forge/export-unreal/signing — signing runs in the
 * Node CLI only and is never invoked from the in-browser World Inspector.
 */
export function signPack(): never {
  throw new Error('Pack signing is CLI-only and unavailable in the browser.');
}
export function verifyPackSignature(): never {
  throw new Error('Pack signature verification is CLI-only and unavailable in the browser.');
}
