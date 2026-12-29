// conformance.test.ts — Tests for the thin Node-only conformance helper (F-be4e4ebc).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { exportToEngine } from '../export.js';
import {
  checkContentPackConformance,
  formatConformanceReport,
  resolveInstalledContentSchemaVersion,
} from '../conformance.js';
import { vocabularyCoverageProject } from './fixtures/vocabulary-coverage.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function makeMinimalValidProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    zones: [
      {
        id: 'z-1',
        name: 'Dock',
        tags: [],
        description: 'A quiet dock.',
        gridX: 0,
        gridY: 0,
        gridWidth: 4,
        gridHeight: 4,
        neighbors: [],
        exits: [],
        light: 6,
        noise: 1,
        hazards: [],
        interactables: [],
      },
    ],
    spawnPoints: [{ id: 'sp-1', zoneId: 'z-1', gridX: 1, gridY: 1, isDefault: true }],
  };
}

describe('F-be4e4ebc: @world-forge/export-ai-rpg/conformance (thin pre-boot Node conformance)', () => {
  it('stays strictly thin: zero new Engine(), zero @ai-rpg-engine/modules, zero bootContentPack duplication', () => {
    const src = readFileSync(join(__dirname, '..', 'conformance.ts'), 'utf8');
    // Strip single-line and block comments so assertions verify executable code only.
    const codeOnly = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/new\s+Engine\b/);
    expect(codeOnly).not.toMatch(/(?:from|import)\s+['"]@ai-rpg-engine\/modules/);
    expect(codeOnly).not.toMatch(/\bbootContentPack\b/);
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')) as {
      exports: Record<string, unknown>;
    };
    expect(pkg.exports['./conformance']).toEqual({
      types: './dist/conformance.d.ts',
      import: './dist/conformance.js',
      default: './dist/conformance.js',
    });
  });

  it('passes conformance on minimal and vocabulary-coverage exports with hash parity and routing inventory', () => {
    const version = resolveInstalledContentSchemaVersion();
    expect(version).toMatch(/^\d+\.\d+\.\d+/);

    for (const proj of [makeMinimalValidProject(), vocabularyCoverageProject]) {
      const exported = exportToEngine(proj);
      expect(exported.success).toBe(true);
      if (!exported.success) throw new Error('export failed');

      const report = checkContentPackConformance(exported);
      expect(report.ok, report.errors.join('\n')).toBe(true);
      expect(report.gate.ok).toBe(true);
      expect(report.load.ok).toBe(true);
      expect(report.refs.ok).toBe(true);
      expect(report.gameContent.ok).toBe(true);
      expect(report.hash.ok).toBe(true);
      expect(report.hash.parityMatches).toBe(true);
      expect(report.hash.manifestMatches).toBe(true);
      expect(report.semantic.ok).toBe(true);
      expect(report.routing.unknownKeys).toEqual([]);
      expect(report.routing.coreOrModuleKeys).toContain('zones');

      const formatted = formatConformanceReport(report);
      expect(formatted).toContain('Conformance (PASS');
      expect(formatted).toContain('Hash parity: ok');
    }

    const vocabExport = exportToEngine(vocabularyCoverageProject);
    if (!vocabExport.success) throw new Error('export failed');
    const vocabReport = checkContentPackConformance(vocabExport);
    expect(vocabReport.routing.sessionScopedKeys).toEqual(
      expect.arrayContaining(['buildCatalog', 'progressionTrees']),
    );
    expect(vocabReport.routing.coreOrModuleKeys).toEqual(
      expect.arrayContaining(['zones', 'entities', 'districts', 'hazardDefinitions']),
    );
  });

  it('rejects forbidden top-level keys outside ALLOWED_PACK_KEYS, manifest hash tampering, and blocked policy verdicts', () => {
    const exported = exportToEngine(makeMinimalValidProject());
    if (!exported.success) throw new Error('export failed');

    // 1. Forbidden unknown top-level key on ContentPack (outside ALLOWED_PACK_KEYS)
    const withForbidden = structuredClone(exported);
    (withForbidden.contentPack as unknown as Record<string, unknown>)._unknownForbiddenKey = { leak: true };
    const forbiddenReport = checkContentPackConformance(withForbidden);
    expect(forbiddenReport.ok).toBe(false);
    expect(forbiddenReport.gate.ok).toBe(false);
    expect(forbiddenReport.semantic.ok).toBe(false);
    expect(forbiddenReport.semantic.forbiddenKeys).toContain('_unknownForbiddenKey');
    expect(forbiddenReport.routing.unknownKeys).toContain('_unknownForbiddenKey');

    // 2. Tampered manifest contentHash
    const tamperedHash = structuredClone(exported);
    tamperedHash.manifest.contentHash = 'sha256:0000000000000000000000000000000000000000000000000000000000000000';
    const hashReport = checkContentPackConformance(tamperedHash);
    expect(hashReport.ok).toBe(false);
    expect(hashReport.hash.ok).toBe(false);
    expect(hashReport.hash.manifestMatches).toBe(false);

    // 3. Unconsented blocked semantic-policy verdict carried in fidelity
    const blockedVerdict = structuredClone(exported);
    blockedVerdict.fidelity.policyVerdicts = [
      {
        mappingId: 'district.safety-to-surveillance',
        configuredTier: 'block',
        effectiveAction: 'blocked',
        consented: false,
        domain: 'districts',
        fieldPath: 'districts.d1.baseMetrics.safety',
        message: 'blocked',
        runtimeImpact: 'impact',
        remediation: 'remediation',
      },
    ];
    const blockedReport = checkContentPackConformance(blockedVerdict);
    expect(blockedReport.ok).toBe(false);
    expect(blockedReport.semantic.ok).toBe(false);
    expect(blockedReport.semantic.blockedCount).toBe(1);
  });

  it('keeps drop-with-ledger exports 100% conformant with @ai-rpg-engine/content-schema', () => {
    const exported = exportToEngine(vocabularyCoverageProject, {
      semanticPolicy: { defaultTier: 'drop-with-ledger' },
    });
    expect(exported.success).toBe(true);
    if (!exported.success) throw new Error('export failed');
    const report = checkContentPackConformance(exported);
    expect(report.ok, report.errors.join('\n')).toBe(true);
  });
});
