// F-1d037344: exportToEngine must remain callable when node:crypto is gone
// (AIR-FT-005 browser-safe contract). This file's vi.mock is the injection
// the finding asked for — Node-only unit tests of canonicalize / SIM_AFFECTING_KEYS
// are not proof the public export path is callable without Node builtins.

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    createHash() {
      throw new Error('node:crypto createHash is not available (F-1d037344 injection)');
    },
  };
});

import { exportToEngine } from '../export.js';
import { computeContentHash, computeContentHashV2 } from '../content-hash.js';
import { engineMinimalProject } from './fixtures/engine-fixtures.js';

const srcDir = dirname(fileURLToPath(import.meta.url));

describe('F-1d037344: exportToEngine is browser-safe (no node:crypto on the public path)', () => {
  it('content-hash.ts and export.ts do not import node:crypto', () => {
    const hashSrc = readFileSync(join(srcDir, '..', 'content-hash.ts'), 'utf8');
    const exportSrc = readFileSync(join(srcDir, '..', 'export.ts'), 'utf8');
    const importRe = /(?:from|import)\s+['"]node:crypto['"]|require\(\s*['"]node:crypto['"]\s*\)/;
    expect(hashSrc).not.toMatch(importRe);
    expect(exportSrc).not.toMatch(importRe);
  });

  it('F-be4e4ebc & F-e6269d7d: default index.ts and semantic-policy.ts remain 100% browser-safe (no conformance, no node:*, no runtime content-schema)', () => {
    const indexSrc = readFileSync(join(srcDir, '..', 'index.ts'), 'utf8');
    const policySrc = readFileSync(join(srcDir, '..', 'semantic-policy.ts'), 'utf8');
    const nodeImportRe = /(?:from|import)\s+['"]node:|require\(\s*['"]node:/;
    const engineImportRe = /(?:from|import)\s+['"]@ai-rpg-engine\/|require\(\s*['"]@ai-rpg-engine\//;
    expect(indexSrc).not.toMatch(/conformance/);
    expect(indexSrc).not.toMatch(nodeImportRe);
    expect(indexSrc).not.toMatch(engineImportRe);
    expect(policySrc).not.toMatch(nodeImportRe);
    expect(policySrc).not.toMatch(engineImportRe);
  });

  it('the injection is live: node:crypto.createHash throws in this file', async () => {
    const crypto = await import('node:crypto');
    expect(() => crypto.createHash('sha256')).toThrow(/F-1d037344/);
  });

  it('exportToEngine succeeds when node:crypto.createHash throws and still returns a well-formed ExportResult', () => {
    const result = exportToEngine(engineMinimalProject);
    expect(result.success).toBe(true);
    if (!result.success) throw new Error('export failed');
    expect(result.contentPack).toBeDefined();
    expect(Array.isArray(result.contentPack.entities)).toBe(true);
    expect(Array.isArray(result.contentPack.zones)).toBe(true);
    expect(result.manifest).toBeDefined();
    expect(typeof result.manifest.id).toBe('string');
    expect(result.packMeta).toBeDefined();
    expect(Array.isArray(result.warnings)).toBe(true);
    expect(result.fidelity).toBeDefined();
    // Hash is still stamped — computed without Node builtins, not omitted.
    expect(result.manifest.contentHash).toMatch(/^sha256-v2:[0-9a-f]{64}$/);
  });

  it('computeContentHash (v1) and computeContentHashV2 (v2) both stamp digests without Node builtins', () => {
    expect(computeContentHash({ entities: [] })).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(computeContentHashV2({ entities: [] })).toMatch(/^sha256-v2:[0-9a-f]{64}$/);
  });
});
