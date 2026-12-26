import type { Server } from 'node:http';

export const USAGE: string;

export interface EditorCliOptions {
  port: number;
  host: string;
  open: boolean;
  help: boolean;
  version: boolean;
}

export type ParseCliResult =
  | { ok: true; options: EditorCliOptions }
  | { ok: false; error: string };

export type ResolvedAssetResult =
  | { kind: 'file'; filePath: string; mimeType: string }
  | { kind: 'error'; status: number; message: string };

export interface EditorServerHandle {
  server: Server;
  url: string;
  port: number;
  host: string;
  close: () => Promise<void>;
}

export function formatListenUrl(host: string, port: number): string;
export function formatListenError(err: unknown, options?: { port?: number; host?: string }): string;
export function getMimeType(filePath: string): string;
export function parseCliArgs(argv: readonly string[]): ParseCliResult;
export function resolveSafeAssetPath(distDir: string, rawUrl: string): ResolvedAssetResult;
export function createStaticServer(options?: { distDir?: string }): Server;
export function startEditorServer(options?: {
  port?: number;
  host?: string;
  open?: boolean;
  distDir?: string;
}): Promise<EditorServerHandle>;
export function runCli(argv?: readonly string[]): Promise<void>;
