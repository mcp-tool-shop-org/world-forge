// validation-navigation.test.ts — F-001: the "jump to error" navigation from
// Validation/Export is a dead end for strata and hazard errors. classifyError
// only recognized a fixed prefix list and fell back to 'world' for everything
// else — including strata.*, stratumLinks.*, and hazardDefinitions.* — and the
// exact same prefix list (with the exact same gap) was independently
// duplicated in ValidationPanel.tsx's handleClick and ExportModal.tsx's
// handleGoToFirstIssue. This tests the single shared classifier +
// navigation helper that replaces all three copies.

import { describe, it, expect } from 'vitest';
import { createEmptyProject, type ValidationError, type WorldProject } from '@world-forge/schema';
import { classifyError, navigationForError, applyErrorNavigation, type ErrorNavigationActions } from '../validation-helpers.js';
import { resolveProgressionFocusTarget } from '../ProgressionPanel.js';
import { resolveDialogueFocusTarget } from '../DialoguePanel.js';
import { pruneSelectionForProject, emptySelection } from '../../store/editor-store.js';

function err(path: string): ValidationError {
  return { path, message: `bad path ${path}` } as ValidationError;
}

describe('classifyError — strata/hazard domains (F-001)', () => {
  it('classifies strata.* paths as the strata domain, not the generic world fallback', () => {
    expect(classifyError(err('strata.0.order'))).toBe('strata');
  });

  it('classifies stratumLinks.* paths as the strata domain', () => {
    expect(classifyError(err('stratumLinks.0.fromStratumId'))).toBe('strata');
  });

  it('classifies hazardDefinitions.* paths as the hazards domain', () => {
    expect(classifyError(err('hazardDefinitions.0.effects.0.chance'))).toBe('hazards');
  });

  it('leaves previously-classified domains unchanged', () => {
    expect(classifyError(err('assets.0.id'))).toBe('assets');
    expect(classifyError(err('dialogues.0.entryNodeId'))).toBe('dialogue');
    expect(classifyError(err('zones.z1.name'))).toBe('world'); // zones has no dedicated Domain bucket
  });
});

describe('navigationForError (F-001)', () => {
  it('routes strata errors to the map tab and clears any selected zone', () => {
    const nav = navigationForError(err('strata.0.order'));
    expect(nav.tab).toBe('map');
    expect(nav.clearZone).toBe(true);
    expect(nav.selectZoneId).toBeUndefined();
  });

  it('routes hazardDefinitions errors to the map tab and clears any selected zone', () => {
    const nav = navigationForError(err('hazardDefinitions.0.name'));
    expect(nav.tab).toBe('map');
    expect(nav.clearZone).toBe(true);
  });

  it('routes zone-scoped errors to the map tab and selects the zone (does not clear)', () => {
    const nav = navigationForError(err('zones.chapel-1.name'));
    expect(nav.tab).toBe('map');
    expect(nav.selectZoneId).toBe('chapel-1');
    expect(nav.clearZone).toBeUndefined();
  });

  it('routes buildCatalog errors to the builds tab with the right sub-tab', () => {
    const nav = navigationForError(err('buildCatalog.archetypes.0.name'));
    expect(nav.tab).toBe('builds');
    expect(nav.buildsSubTab).toBe('archetypes');
  });

  it('the generic fallback also clears any selected zone (this was the other half of F-001: the fallback never cleared it, so a selected zone hid the project-level panel entirely)', () => {
    const nav = navigationForError(err('someTotallyUnknownField.0.x'));
    expect(nav.tab).toBe('map');
    expect(nav.clearZone).toBe(true);
  });

  it('routes landmarks errors to the map tab (parity fix: ExportModal previously omitted landmarks from its own copy of this list)', () => {
    const nav = navigationForError(err('landmarks.lm1.assetRef'));
    expect(nav.tab).toBe('map');
  });
});

describe('F-ac5cee50: town structures / loot / transitions', () => {
  it('classifies buildings/hubs/strongholds as town, not world', () => {
    expect(classifyError(err('buildings.b1.zoneId'))).toBe('town');
    expect(classifyError(err('hubs.h1.zoneId'))).toBe('town');
    expect(classifyError(err('strongholds.s1.defenseLevel'))).toBe('town');
  });

  it('classifies lootTables and transitions as their own domains', () => {
    expect(classifyError(err('lootTables.lt1.entries'))).toBe('loot');
    expect(classifyError(err('transitions.t1.zoneId'))).toBe('transitions');
  });

  it('does not clearZone for town-structure errors and selects the owning zone', () => {
    const lookup = {
      buildings: [{ id: 'b1', zoneId: 'town-square' }],
      hubs: [{ id: 'h1', zoneId: 'market' }],
      strongholds: [{ id: 's1', zoneId: 'keep' }],
    };
    const buildingNav = navigationForError(err('buildings.b1.interiorZoneId'), lookup);
    expect(buildingNav.tab).toBe('map');
    expect(buildingNav.clearZone).toBeUndefined();
    expect(buildingNav.selectZoneId).toBe('town-square');

    const hubNav = navigationForError(err('hubs.h1.zoneId'), lookup);
    expect(hubNav.selectZoneId).toBe('market');
    expect(hubNav.clearZone).toBeUndefined();
  });

  it('stays on map without clearZone when the lookup has no zone', () => {
    const nav = navigationForError(err('buildings.unknown.zoneId'));
    expect(nav.tab).toBe('map');
    expect(nav.clearZone).toBeUndefined();
    expect(nav.selectZoneId).toBeUndefined();
  });

  it('routes lootTables errors to the map tab and clears the selected zone (F-b483eb22)', () => {
    const nav = navigationForError(err('lootTables.lt1.entries'));
    expect(nav.tab).toBe('map');
    expect(nav.clearZone).toBe(true);
    expect(nav.selectZoneId).toBeUndefined();
  });

  it('routes itemPlacements errors to the owning zone (F-a3e545f9)', () => {
    const lookup = { itemPlacements: [{ itemId: 'torch', zoneId: 'chapel-entrance' }] };
    const nav = navigationForError(err('itemPlacements.torch.lootTableId'), lookup);
    expect(nav.tab).toBe('map');
    expect(nav.selectZoneId).toBe('chapel-entrance');
    expect(nav.clearZone).toBeUndefined();
  });

  it('stays on map without a zone when the item lookup misses', () => {
    const nav = navigationForError(err('itemPlacements.unknown.slot'));
    expect(nav.tab).toBe('map');
    expect(nav.selectZoneId).toBeUndefined();
  });

  it('routes entityPlacements, spawnPoints, landmarks, and connections errors to select the offending map object', () => {
    const lookup = {
      entityPlacements: [{ entityId: 'npc-1', zoneId: 'z1' }],
      spawnPoints: [{ id: 'sp-1', zoneId: 'z1' }],
      landmarks: [{ id: 'lm-1', zoneId: 'z1' }],
      connections: [{ fromZoneId: 'z1', toZoneId: 'z2' }],
    };

    expect(navigationForError(err('entityPlacements.npc-1.role'), lookup)).toEqual({
      tab: 'map',
      selectEntityId: 'npc-1',
    });
    expect(navigationForError(err('spawnPoints.sp-1'), lookup)).toEqual({
      tab: 'map',
      selectSpawnId: 'sp-1',
    });
    expect(navigationForError(err('landmarks.lm-1.interactionType'), lookup)).toEqual({
      tab: 'map',
      selectLandmarkId: 'lm-1',
    });
    expect(navigationForError(err('connections[0]'), lookup)).toEqual({
      tab: 'map',
      selectConnection: { from: 'z1', to: 'z2' },
    });
    expect(navigationForError(err('connections.z1::z2'), lookup)).toEqual({
      tab: 'map',
      selectConnection: { from: 'z1', to: 'z2' },
    });
  });

  it('clears unrelated zone when entityPlacements, spawnPoints, landmarks, or connections path has no matching object', () => {
    const lookup = {
      entityPlacements: [{ entityId: 'npc-1', zoneId: 'z1' }],
      spawnPoints: [],
      landmarks: [],
      connections: [],
    };
    expect(navigationForError(err('spawnPoints'), lookup)).toEqual({ tab: 'map', clearZone: true });
    expect(navigationForError(err('entityPlacements.missing-npc.role'), lookup)).toEqual({ tab: 'map', clearZone: true });
    expect(navigationForError(err('landmarks.missing-lm'), lookup)).toEqual({ tab: 'map', clearZone: true });
    expect(navigationForError(err('connections[5]'), lookup)).toEqual({ tab: 'map', clearZone: true });
  });

  it('applyErrorNavigation selects entities, spawns, landmarks, and connections and clears unrelated zones', () => {
    const calls: string[] = [];
    const actions: ErrorNavigationActions = {
      setSelectedZone: (id) => calls.push(`zone:${id}`),
      selectEntity: (id, add) => calls.push(`entity:${id}:${add}`),
      selectSpawn: (id, add) => calls.push(`spawn:${id}:${add}`),
      selectLandmark: (id, add) => calls.push(`landmark:${id}:${add}`),
      selectConnection: (from, to) => calls.push(`conn:${from}->${to}`),
      setRightTab: (tab) => calls.push(`tab:${tab}`),
      setBuildsSubTab: (sub) => calls.push(`sub:${sub}`),
    };

    applyErrorNavigation({ tab: 'map', selectEntityId: 'npc-1' }, actions);
    applyErrorNavigation({ tab: 'map', selectSpawnId: 'sp-1' }, actions);
    applyErrorNavigation({ tab: 'map', selectLandmarkId: 'lm-1' }, actions);
    applyErrorNavigation({ tab: 'map', selectConnection: { from: 'z1', to: 'z2' } }, actions);
    applyErrorNavigation({ tab: 'map', clearZone: true }, actions);

    expect(calls).toEqual([
      'entity:npc-1:false', 'tab:map',
      'spawn:sp-1:false', 'tab:map',
      'landmark:lm-1:false', 'tab:map',
      'conn:z1->z2', 'tab:map',
      'zone:null', 'tab:map',
    ]);
  });

  it('resolveProgressionFocusTarget resolves bare IDs, prefixed paths, and node sub-paths', () => {
    const trees = [
      {
        id: 'combat-basics',
        name: 'Combat Basics',
        currency: 'xp',
        nodes: [{ id: 'power-strike', name: 'Power Strike', cost: 2, effects: [] }],
      },
    ];
    expect(resolveProgressionFocusTarget('combat-basics', trees)).toEqual({ treeId: 'combat-basics' });
    expect(resolveProgressionFocusTarget('progressionTrees.combat-basics', trees)).toEqual({ treeId: 'combat-basics' });
    expect(resolveProgressionFocusTarget('progressionTrees.combat-basics.nodes.power-strike.requires', trees)).toEqual({
      treeId: 'combat-basics',
      nodeId: 'power-strike',
    });
    expect(resolveProgressionFocusTarget('progressionTrees.unknown', trees)).toBeNull();
  });

  it('resolveDialogueFocusTarget resolves bare IDs, prefixed paths, and node sub-paths', () => {
    const dialogues = [
      {
        id: 'keeper-greeting',
        speakers: ['keeper'],
        entryNodeId: 'greeting',
        nodes: {
          greeting: { id: 'greeting', speaker: 'keeper', text: 'Hi', choices: [] },
        },
      },
    ];
    expect(resolveDialogueFocusTarget('keeper-greeting', dialogues)).toEqual({ dialogueId: 'keeper-greeting' });
    expect(resolveDialogueFocusTarget('dialogues.keeper-greeting.entryNodeId', dialogues)).toEqual({
      dialogueId: 'keeper-greeting',
    });
    expect(resolveDialogueFocusTarget('dialogues.keeper-greeting.nodes.greeting.choices', dialogues)).toEqual({
      dialogueId: 'keeper-greeting',
      nodeId: 'greeting',
    });
    expect(resolveDialogueFocusTarget('dialogues.missing', dialogues)).toBeNull();
  });

  it('pruneSelectionForProject strips deleted object IDs while preserving surviving IDs', () => {
    const project: WorldProject = {
      ...createEmptyProject(),
      zones: [
        {
          id: 'z-keep', name: 'Keep', tags: [], description: '',
          gridX: 0, gridY: 0, gridWidth: 4, gridHeight: 4,
          neighbors: [], exits: [], light: 5, noise: 0, hazards: [], interactables: [],
        },
      ],
      entityPlacements: [
        { entityId: 'e-keep', zoneId: 'z-keep', role: 'npc' },
      ],
    };
    const sel = {
      ...emptySelection(),
      zones: ['z-keep', 'z-deleted'],
      entities: ['e-keep', 'e-deleted'],
      landmarks: ['lm-deleted'],
      spawns: ['sp-deleted'],
    };
    const res = pruneSelectionForProject(sel, project);
    expect(res.changed).toBe(true);
    expect(res.selection.zones).toEqual(['z-keep']);
    expect(res.selection.entities).toEqual(['e-keep']);
    expect(res.selection.landmarks).toEqual([]);
    expect(res.selection.spawns).toEqual([]);

    const second = pruneSelectionForProject(res.selection, project);
    expect(second.changed).toBe(false);
    expect(second.selection).toBe(res.selection);
  });
});
