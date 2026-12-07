/**
 * Browser stub for node:path — signing.ts imports join/posix (CLI-only).
 * This stub lets the module bundle cleanly; signing is never called in-editor.
 */
export function join(...parts: string[]): string {
  return parts.filter(Boolean).join('/');
}
export const posix = { join };
