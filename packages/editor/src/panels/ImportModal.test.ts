import { describe, it, expect } from 'vitest';
import { detectImportFormat, importProject } from '@world-forge/export-ai-rpg';
import { FORMAT_LABELS, FORMAT_COLORS } from './ImportModal.js';
import { detectUnsupportedImportEnvelope, canConfirmImport } from './import-modal-helpers.js';
import { classifyUploadedJsonEnvelope, getLoadEnvelopeGuidanceError } from '../file-load.js';

const sampleWorldForgePack = {
  format: 'world-forge-pack',
  version: 1,
  schemaVersion: '1.1.0',
  projectId: 'sb-quest-1',
  source: { kind: 'quest', id: 'sb-quest-1', title: 'Chapel Run', formatVersion: 1 },
  quest: { id: 'sb-quest-1', title: 'Chapel Run', beatOrder: ['b1'] },
  nodes: { b1: { id: 'b1', type: 'hook', title: 'Entry', summary: 'Start' } },
  combat: {},
  zones: [
    {
      zoneId: 'zone-entry',
      label: 'Entry',
      mode: 'dungeon',
      sourceFrameIds: ['b1'],
      gridBounds: { x: 0, y: 0, width: 16, height: 12 },
      spatial25D: { stratumZIndex: 0, elevationMeters: 0, parallaxFactor: 1.0 },
      entityPlacements: [],
    },
  ],
  triggers: [],
  encounters: [],
  gates: [],
  playerStart: { zoneId: 'zone-entry', templateId: 'tpl-player-default' },
  traceability: {},
  advisories: [],
};

describe('ImportModal world-forge-pack support (7e9f9c84)', () => {
  it('defines a format label and badge color for world-forge-pack', () => {
    expect(FORMAT_LABELS['world-forge-pack']).toContain('world-forge-pack');
    expect(FORMAT_COLORS['world-forge-pack']).toBeDefined();
    expect(FORMAT_COLORS['world-forge-pack'].border).toBeTruthy();
  });

  it('passes world-forge-pack through ImportModal envelope guard into importProject', () => {
    expect(detectUnsupportedImportEnvelope(sampleWorldForgePack, 'chapel-pack.json')).toBeNull();
    expect(detectImportFormat(sampleWorldForgePack)).toBe('world-forge-pack');
    const res = importProject(sampleWorldForgePack);
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.format).toBe('world-forge-pack');
    expect(res.isValid).toBe(true);
    expect(canConfirmImport({ result: res, bundleResult: null })).toBe(true);
  });

  it('refuses world-forge-pack on top-bar Load with Import guidance without accepting it as a raw project (ce7a0bf6)', () => {
    const kind = classifyUploadedJsonEnvelope(sampleWorldForgePack, 'chapel-pack.json');
    expect(kind).toBe('world-forge-pack');
    const guidance = getLoadEnvelopeGuidanceError(kind);
    expect(guidance).toBeTruthy();
    expect(guidance).toContain('world-forge-pack');
    expect(guidance).toContain('Click Import');
  });
});
