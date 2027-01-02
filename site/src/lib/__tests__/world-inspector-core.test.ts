import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FAULT_DESCRIPTORS,
  STARTER_WORLDS,
  applyFaults,
  inspectWorld,
  type FaultKind,
} from '../world-inspector-core.js';
import { signPack, verifyPackSignature } from '../../stubs/signing.js';
import { createHash } from '../../stubs/crypto.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const INSPECTOR_ASTRO = resolve(__dirname, '../../components/WorldInspector.astro');

describe('WorldInspector core (c6666dc4)', () => {
  it('ships starter worlds and fault descriptors with unique ids', () => {
    expect(STARTER_WORLDS.length).toBeGreaterThanOrEqual(3);
    const ids = new Set(STARTER_WORLDS.map((w) => w.id));
    expect(ids.size).toBe(STARTER_WORLDS.length);

    expect(FAULT_DESCRIPTORS.map((f) => f.id)).toEqual([
      'break-exit',
      'orphan-spawn',
      'bad-gate',
    ]);
  });

  it('validates and exports every starter world cleanly across all 3 engines', () => {
    for (const entry of STARTER_WORLDS) {
      const result = inspectWorld(entry.id);
      expect(result.entry.id).toBe(entry.id);
      expect(result.faultedZoneIds).toEqual([]);
      expect(result.validation.valid, `${entry.id} should be valid`).toBe(true);

      for (const target of ['godot', 'ai-rpg', 'unreal'] as const) {
        const preview = result.exports[target];
        expect(preview.ok, `${entry.id} -> ${target} export should succeed`).toBe(true);
        expect(preview.blockedErrors).toEqual([]);
        expect(preview.snippet.length).toBeGreaterThan(0);
        expect(preview.artifactSummary.length).toBeGreaterThan(0);
      }
    }
  });

  it('falls back to the first starter world when given an unknown worldId', () => {
    const result = inspectWorld('non-existent-world-id');
    expect(result.entry.id).toBe(STARTER_WORLDS[0].id);
    expect(result.validation.valid).toBe(true);
  });

  it.each<FaultKind>(['break-exit', 'orphan-spawn', 'bad-gate'])(
    'injects fault "%s", flags faulted zones, and blocks all 3 engine exports',
    (fault) => {
      const source = STARTER_WORLDS[0].project;
      const mutated = applyFaults(source, [fault]);
      expect(mutated.faultedZoneIds.length).toBeGreaterThan(0);
      // Original starter world must remain unmutated.
      expect(source.zones[0].exits?.some((e) => e.targetZoneId === 'zone-missing-void')).toBeFalsy();

      const result = inspectWorld(STARTER_WORLDS[0].id, [fault]);
      expect(result.activeFaults).toEqual([fault]);
      expect(result.validation.valid).toBe(false);
      expect(result.validation.errors.length).toBeGreaterThan(0);

      for (const target of ['godot', 'ai-rpg', 'unreal'] as const) {
        expect(result.exports[target].ok).toBe(false);
        expect(result.exports[target].blockedErrors.length).toBeGreaterThan(0);
      }
    },
  );

  it('keeps browser stubs for signing and node:crypto explicit and CLI-only', () => {
    expect(() => signPack()).toThrow(/CLI-only/i);
    expect(() => verifyPackSignature()).toThrow(/CLI-only/i);
    expect(() => createHash()).toThrow(/node:crypto/i);
  });

  it('keeps WorldInspector interactive button borders >= 3:1 contrast and >= 24px target size (d2bce1e7, 9807e3ff)', () => {
    const css = readFileSync(INSPECTOR_ASTRO, 'utf8');
    const styleStart = css.indexOf('<style>');
    expect(styleStart).toBeGreaterThan(0);
    const styleBlock = css.slice(styleStart);

    for (const selector of [
      '.wf-dialogue-choice',
      '.wf-reset-dlg-btn',
      '.wf-copy-btn',
      '.wf-node-pill',
    ]) {
      const idx = styleBlock.indexOf(selector);
      expect(idx, `expected ${selector} in WorldInspector.astro <style>`).toBeGreaterThan(-1);
      const ruleEnd = styleBlock.indexOf('}', idx);
      const rule = styleBlock.slice(idx, ruleEnd);
      expect(rule, `${selector} should use high-contrast #858594 border`).toContain('border: 1px solid #858594');
      expect(rule, `${selector} should meet SC 2.5.8 24px min-height`).toContain('min-height: 24px');
    }
  });
});
