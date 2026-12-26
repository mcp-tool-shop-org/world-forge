/**
 * Browser stub for node:fs — signing.ts imports fs helpers (CLI-only).
 * This stub lets the module bundle cleanly; signing is never called in-editor.
 */
const err = () => new Error('node:fs is not available in the browser. Use CLI for signing.');
export function existsSync(): boolean { throw err(); }
export function lstatSync(): never { throw err(); }
export function readdirSync(): string[] { throw err(); }
export function readFileSync(): never { throw err(); }
export function realpathSync(): never { throw err(); }
export function statSync(): never { throw err(); }
