/**
 * Browser stub for node:path — signing.ts imports join/posix (CLI-only).
 * This stub lets the module bundle cleanly; signing is never called in-editor.
 */
export const sep = '/';
export function isAbsolute(p: string): boolean {
  return p.startsWith('/');
}
export function join(...parts: string[]): string {
  return parts.filter(Boolean).join('/');
}
export function relative(from: string, to: string): string {
  return to.startsWith(from) ? to.slice(from.length).replace(/^\/+/, '') : to;
}
export const posix = { isAbsolute, join, relative, sep: '/' };
