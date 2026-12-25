/**
 * Browser stub for node:fs/promises — signing.ts imports async fs helpers (CLI-only).
 * This stub lets the module bundle cleanly; signing is never called in-editor.
 */
const err = () => new Error('node:fs/promises is not available in the browser. Use CLI for signing.');
export async function lstat(): Promise<never> { throw err(); }
export async function readdir(): Promise<never> { throw err(); }
export async function readFile(): Promise<never> { throw err(); }
export async function realpath(): Promise<never> { throw err(); }
export async function stat(): Promise<never> { throw err(); }
