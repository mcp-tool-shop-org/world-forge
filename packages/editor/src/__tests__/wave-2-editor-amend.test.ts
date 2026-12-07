import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorldProject, Zone } from '@world-forge/schema';
import { useProjectStore, createEmptyProject, normalizeProjectShape } from '../store/project-store.js';
import { useEditorStore, emptySelection, getSelectionCount } from '../store/editor-store.js';
import { useTemplateStore, StoragePersistError } from '../store/template-store.js';
import { pasteFromClipboard } from '../paste.js';
import { deleteSelectedZonesOnly } from '../panels/batch-zone-delete.js';
import { parseKitBundle } from '../kits/bundle.js';
import { saveProjectFile, sanitizeFilenameSlug, clearSavedFileHandle } from '../save-project.js';
import { runEngineExport, runUnrealExport, runGodotExport } from '../panels/export-handlers.js';
import { colorToRgba } from '../ui/css-var.js';
import { filterHiddenSelection } from '../hit-testing.js';
import { getCommandById } from '../command-registry.js';
import { SAMPLE_WORLDS } from '../templates/samples.js';
import { buildFidelityReport } from '@world-forge/export-ai-rpg';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '../..');
const readPkg = (rel: string) => readFileSync(join(pkgRoot, rel), 'utf8');

function makeZone(id: string, x = 0, y = 0, w = 4, h = 4): Zone {
  return {
    id, name: id, description: '', tags: [],
    gridX: x, gridY: y, gridWidth: w, gridHeight: h,
    neighbors: [], exits: [], light: 5, noise: 0, hazards: [], interactables: [],
  };
}

describe('Wave 2 editor amend fixes', () => {
  beforeEach(() => {
    clearSavedFileHandle();
    useProjectStore.setState({ project: createEmptyProject(), dirty: false, undoStack: [], redoStack: [], loadGeneration: 0 });
    useEditorStore.setState({
      selection: emptySelection(),
      hiddenIds: new Set<string>(),
      importFidelity: null,
      importSourceFormat: null,
      importSnapshot: null,
      projectBundleSource: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('F-46148b0e / F-7ad6de5f / F-4ccd84a0: manifest, index.html, tsconfig, README', () => {
    const pkg = JSON.parse(readPkg('package.json')) as {
      files: string[];
      bin?: Record<string, string>;
      scripts?: Record<string, string>;
      engines?: Record<string, string>;
    };
    expect(pkg.files).not.toContain('logo.png');
    expect(pkg.files).toContain('dist');
    expect(pkg.files).toContain('!dist/logo.png');
    expect(pkg.files).toContain('!dist/**/*.map');
    expect(pkg.files).toContain('bin');
    expect(pkg.files).toContain('!README.*.md');
    expect(pkg.bin?.['world-forge-editor']).toBe('./bin/world-forge-editor.mjs');
    expect(pkg.scripts?.prepack).toBe('npm run build');
    expect(pkg.engines?.node).toBe('>=22');

    const html = readPkg('index.html');
    expect(html).toContain('/favicon.svg');
    expect(html).not.toContain('/logo.png');

    const tsconfig = JSON.parse(readPkg('tsconfig.json')) as { references: Array<{ path: string }> };
    expect(tsconfig.references.map((r) => r.path)).toContain('../export-godot');

    const readme = readPkg('README.md');
    expect(readme).not.toContain('./logo.png');
    expect(readme).toContain('https://raw.githubusercontent.com/mcp-tool-shop-org/world-forge/main/packages/editor/logo.png');
  });

  it('F-40963118: pasteFromClipboard generates unique IDs across same-ms calls', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    const project = createEmptyProject();
    const clipboard = {
      zones: [makeZone('z1')],
      entities: [],
      landmarks: [],
      spawns: [],
      encounters: [],
    };
    const r1 = pasteFromClipboard(clipboard, project);
    const r2 = pasteFromClipboard(clipboard, project);
    expect(r1.newIds[0]).not.toBe(r2.newIds[0]);
  });

  it('F-53006e25: template-store throws StoragePersistError and rolls back on storage failure', () => {
    useTemplateStore.setState({ templates: [] });
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() =>
      useTemplateStore.getState().saveTemplate({
        name: 'T1',
        description: '',
        genre: 'fantasy',
        icon: 'x',
        project: createEmptyProject(),
      }),
    ).toThrow(StoragePersistError);
    expect(useTemplateStore.getState().templates).toHaveLength(0);
  });

  it('F-6f3e37ab: normalizeProjectShape sanitizes invalid mode and missing zone arrays', () => {
    const normalized = normalizeProjectShape({
      mode: 123,
      zones: [{ id: 'z1', name: 'Z1', gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4 }],
    });
    expect(normalized).not.toBeNull();
    expect(typeof normalized!.mode).toBe('string');
    expect(normalized!.mode).toBe('dungeon');
    expect(normalized!.zones[0].neighbors).toEqual([]);
    expect(normalized!.zones[0].exits).toEqual([]);
  });

  it('F-831814f5: moveSelected moves out-of-zone tiles alongside zones and ignores encounter-only move', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1', 0, 0, 4, 4)];
    p.tileLayers = [{
      id: 'layer-1',
      name: 'Base',
      zIndex: 0,
      tiles: [
        { id: 't-in', tileId: 'floor', gridX: 1, gridY: 1 },
        { id: 't-out', tileId: 'floor', gridX: 10, gridY: 10 },
      ],
    }];
    p.encounterAnchors = [{
      id: 'enc-1',
      zoneId: 'z1',
      encounterType: 'patrol',
      enemyIds: [],
      probability: 0.5,
      cooldownTurns: 2,
      tags: [],
    }];
    useProjectStore.getState().loadProject(p);

    // Encounter-only move should short-circuit without dirtying or pushing undo
    useProjectStore.getState().moveSelected({
      zones: [], entities: [], landmarks: [], spawns: [], encounters: ['enc-1'],
    }, 2, 0);
    expect(useProjectStore.getState().dirty).toBe(false);
    expect(useProjectStore.getState().getUndoCount()).toBe(0);

    // Moving zone + out-of-zone tile shifts in-zone tile once and out-of-zone tile too
    useProjectStore.getState().moveSelected({
      zones: ['z1'], entities: [], landmarks: [], spawns: [], encounters: [],
      tiles: ['t-in', 't-out'],
    }, 3, 2);
    const movedTiles = useProjectStore.getState().project.tileLayers![0].tiles;
    expect(movedTiles.find((t) => t.id === 't-in')).toMatchObject({ gridX: 4, gridY: 3 });
    expect(movedTiles.find((t) => t.id === 't-out')).toMatchObject({ gridX: 13, gridY: 12 });
  });

  it('F-8ef08963: saveProjectFile and export handlers sanitize project.id filenames', async () => {
    expect(sanitizeFilenameSlug('../bad:id/name')).toBe('bad-id-name');
    expect(sanitizeFilenameSlug('...')).toBe('project');

    const proj = structuredClone(SAMPLE_WORLDS[2].project);
    proj.id = '../chapel:bad/id';

    let pickedSuggested = '';
    await saveProjectFile(proj, {
      markClean: vi.fn(),
      toast: vi.fn(),
      showSaveFilePicker: async (opts: unknown) => {
        pickedSuggested = (opts as { suggestedName: string }).suggestedName;
        return { name: pickedSuggested, createWritable: async () => ({ write: async () => {}, close: async () => {} }) };
      },
    });
    expect(pickedSuggested).toBe('chapel-bad-id.json');

    const exportedNames: string[] = [];
    const env = {
      downloadJson: (filename: string) => {
        exportedNames.push(filename);
        return null;
      },
    };
    const cb = {
      setErrors: vi.fn(),
      setWarnings: vi.fn(),
      setStatus: vi.fn(),
      markExported: vi.fn(),
    };
    await runEngineExport(proj, cb, env);
    await runUnrealExport(proj, cb, env);
    await runGodotExport(proj, cb, env);
    expect(exportedNames).toEqual([
      'chapel-bad-id-engine-pack.json',
      'chapel-bad-id-unreal-pack.json',
      'chapel-bad-id-godot-pack.json',
    ]);
  });

  it('F-ad3cc376: deleteSelectedZonesOnly cleans surviving neighbors and exits', () => {
    const p = createEmptyProject();
    const z1 = makeZone('z1');
    const z2 = makeZone('z2');
    z2.neighbors = ['z1', 'z3'];
    z2.exits = [
      { targetZoneId: 'z1', label: 'to z1' },
      { targetZoneId: 'z3', label: 'to z3' },
    ];
    p.zones = [z1, z2, makeZone('z3')];

    const next = deleteSelectedZonesOnly(p, ['z1']);
    const survivingZ2 = next.zones.find((z) => z.id === 'z2')!;
    expect(survivingZ2.neighbors).toEqual(['z3']);
    expect(survivingZ2.exits).toEqual([{ targetZoneId: 'z3', label: 'to z3' }]);
  });

  it('F-bd17b189: parseKitBundle rejects non-finite version / array project and normalizes project', () => {
    expect(parseKitBundle({ bundleVersion: NaN, name: 'k', modes: ['dungeon'], project: {} }).ok).toBe(false);
    expect(parseKitBundle({ bundleVersion: 1, name: 'k', modes: ['dungeon'], project: [] }).ok).toBe(false);
    const parsed = parseKitBundle({ bundleVersion: 1, name: 'k', modes: ['dungeon'], project: {} });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(Array.isArray(parsed.bundle.project.zones)).toBe(true);
      expect(Array.isArray(parsed.bundle.project.itemPlacements)).toBe(true);
    }
  });

  it('F-4aacbd1f & F-cf35046b: select-all respects hiddenIds/props/tiles, hideSelected hides props/tiles, duplicate preserves extended selection', () => {
    const p = createEmptyProject();
    p.zones = [makeZone('z1')];
    p.propPlacements = [
      { id: 'prop-vis', propId: 'chair', gridX: 1, gridY: 1, zoneId: 'z1' },
      { id: 'prop-hid', propId: 'chair', gridX: 2, gridY: 2, zoneId: 'z1' },
    ];
    p.tileLayers = [{
      id: 'layer-1',
      name: 'Base',
      zIndex: 0,
      tiles: [
        { id: 'tile-vis', tileId: 'grass', gridX: 0, gridY: 0 },
        { id: 'tile-hid', tileId: 'grass', gridX: 1, gridY: 0 },
      ],
    }];

    const selectAllCmd = getCommandById('select-all')!;
    let selected: ReturnType<typeof emptySelection> | null = null;
    selectAllCmd.run({
      hotkeyCtx: {
        selection: emptySelection(),
        selectedConnection: null,
        project: p,
        showEntities: true,
        showLandmarks: true,
        showSpawns: true,
        showTown: true,
        showProps: true,
        showTiles: true,
        hiddenIds: new Set(['prop-hid', 'tile-hid']),
        activeModal: null,
        showSearch: false,
        clearSelection: vi.fn(),
        selectAll: (s) => { selected = s; },
        moveSelected: vi.fn(),
        removeSelected: vi.fn(),
        removeConnection: vi.fn(),
        duplicateSelected: () => emptySelection(),
        setShowSearch: vi.fn(),
        setRightTab: vi.fn(),
        setTool: vi.fn(),
        showSpeedPanel: false,
        closeSpeedPanel: vi.fn(),
      },
    });
    expect(selected!.props).toEqual(['prop-vis']);
    expect(selected!.tiles).toEqual(['tile-vis']);

    useEditorStore.getState().setSelection({
      ...emptySelection(),
      props: ['prop-vis'],
      tiles: ['tile-vis'],
    });
    useEditorStore.getState().hideSelected();
    expect(useEditorStore.getState().hiddenIds.has('prop-vis')).toBe(true);
    expect(useEditorStore.getState().hiddenIds.has('tile-vis')).toBe(true);

    // F-cf35046b: duplicate with extended-only selection does not wipe selection
    const dupCmd = getCommandById('duplicate')!;
    const selectAllSpy = vi.fn();
    dupCmd.run({
      hotkeyCtx: {
        selection: { ...emptySelection(), props: ['prop-vis'] },
        selectedConnection: null,
        project: p,
        showEntities: true,
        showLandmarks: true,
        showSpawns: true,
        activeModal: null,
        showSearch: false,
        clearSelection: vi.fn(),
        selectAll: selectAllSpy,
        moveSelected: vi.fn(),
        removeSelected: vi.fn(),
        removeConnection: vi.fn(),
        duplicateSelected: () => emptySelection(),
        setShowSearch: vi.fn(),
        setRightTab: vi.fn(),
        setTool: vi.fn(),
        showSpeedPanel: false,
        closeSpeedPanel: vi.fn(),
      },
    });
    expect(selectAllSpy).not.toHaveBeenCalled();
    expect(dupCmd.when({ hit: { type: 'spawn', id: 's1' } })).toBe(true);
    expect(dupCmd.when({ hit: { type: 'encounter', id: 'e1' } })).toBe(true);
  });

  it('F-e8aa77bc: colorToRgba parses #RGB, #RRGGBB, named, and omitted colors without NaN', () => {
    expect(colorToRgba(undefined, 0.5)).toBe('rgba(136,136,136,0.5)');
    expect(colorToRgba('#f0a', 0.5)).toBe('rgba(255,0,170,0.5)');
    expect(colorToRgba('#112233', 0.25)).toBe('rgba(17,34,51,0.25)');
    expect(colorToRgba('red', 0.3)).toBe('rgba(255,0,0,0.3)');
    expect(colorToRgba('var(--wf-missing)', 0.4)).toBe('rgba(136,136,136,0.4)');
  });

  it('F-ee492578: loadProject and newProject clear import provenance and snapshot', () => {
    useEditorStore.getState().setImportFidelity(
      buildFidelityReport([]),
      'world-project',
    );
    useEditorStore.getState().setImportSnapshot(createEmptyProject());
    useEditorStore.getState().setProjectBundleSource('imported');

    useProjectStore.getState().loadProject(createEmptyProject());
    expect(useEditorStore.getState().importFidelity).toBeNull();
    expect(useEditorStore.getState().importSnapshot).toBeNull();
    expect(useEditorStore.getState().projectBundleSource).toBeNull();

    useEditorStore.getState().setImportSnapshot(createEmptyProject());
    useEditorStore.getState().setProjectBundleSource('imported');
    useProjectStore.getState().newProject();
    expect(useEditorStore.getState().importSnapshot).toBeNull();
    expect(useEditorStore.getState().projectBundleSource).toBeNull();
  });

  it('F-fff11b03: filterHiddenSelection retains all 13 SelectionSet arrays while filtering hidden IDs', () => {
    const raw = {
      zones: ['z1', 'z-h'],
      entities: ['e1'],
      landmarks: ['l1'],
      spawns: ['s1'],
      encounters: ['enc1'],
      items: ['i1', 'i-h'],
      markets: ['m1'],
      stations: ['st1'],
      buildings: ['b1'],
      hubs: ['h1'],
      strongholds: ['sh1'],
      props: ['p1', 'p-h'],
      tiles: ['t1', 't-h'],
    };
    const filtered = filterHiddenSelection(raw, new Set(['z-h', 'i-h', 'p-h', 't-h']));
    expect(filtered.zones).toEqual(['z1']);
    expect(filtered.items).toEqual(['i1']);
    expect(filtered.markets).toEqual(['m1']);
    expect(filtered.stations).toEqual(['st1']);
    expect(filtered.buildings).toEqual(['b1']);
    expect(filtered.hubs).toEqual(['h1']);
    expect(filtered.strongholds).toEqual(['sh1']);
    expect(filtered.props).toEqual(['p1']);
    expect(filtered.tiles).toEqual(['t1']);
    expect(getSelectionCount(filtered)).toBe(13);
  });
});
