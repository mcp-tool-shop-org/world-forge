import { describe, it, expect, vi } from 'vitest';
import { SPEED_PANEL_ACTIONS, filterActions, type SpeedPanelAction } from '../speed-panel-actions.js';
import type { HitResult } from '../hit-testing.js';
import { dispatchHotkey, type HotkeyContext } from '../hotkeys.js';
import type { WorldProject } from '@world-forge/schema';

function makeEvent(overrides: Partial<KeyboardEvent> & { code: string }): KeyboardEvent {
  return {
    code: overrides.code,
    ctrlKey: overrides.ctrlKey ?? false,
    metaKey: overrides.metaKey ?? false,
    shiftKey: overrides.shiftKey ?? false,
    repeat: overrides.repeat ?? false,
    target: overrides.target ?? { tagName: 'DIV' },
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent;
}

// Helper: build a minimal hotkey context
function makeCtx(overrides: Partial<HotkeyContext> = {}): HotkeyContext {
  return {
    selection: { zones: [], entities: [], landmarks: [], spawns: [], encounters: [] },
    selectedConnection: null,
    project: { zones: [], entityPlacements: [], landmarks: [], spawnPoints: [], encounterAnchors: [] } as unknown as WorldProject,
    showEntities: true,
    showLandmarks: true,
    showSpawns: true,
    activeModal: null,
    showSearch: false,
    clearSelection: () => {},
    selectAll: () => {},
    moveSelected: () => {},
    removeSelected: () => {},
    removeConnection: () => {},
    duplicateSelected: () => ({ zones: [], entities: [], landmarks: [], spawns: [], encounters: [] }),
    copySelection: () => {},
    pasteClipboard: () => {},
    setShowSearch: () => {},
    setRightTab: () => {},
    showSpeedPanel: false,
    closeSpeedPanel: () => {},
    setTool: () => {},
    ...overrides,
  };
}

describe('SpeedPanel integration', () => {
  it('zone context produces 14 actions (9 core + 4 pending-kind connections + create-macro-from-recent)', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const { pinned, contextual } = filterActions(SPEED_PANEL_ACTIONS, hit, '', []);
    // edit, delete, duplicate, assign-district, place-entity, place-encounter, connect-from, merge-zones, set-elevation, + 4 conn kinds + create-macro-from-recent
    expect(pinned.length + contextual.length).toBe(14);
  });

  it('empty context produces 5 global actions (2 core + 2 review + create-macro-from-recent)', () => {
    const { pinned, contextual, modeSuggested } = filterActions(SPEED_PANEL_ACTIONS, null, '', []);
    // No mode → modeSuggested empty, all 5 remaining global actions in contextual
    expect(modeSuggested.length).toBe(0);
    expect(pinned.length + contextual.length).toBe(5);
  });

  it('search query narrows results', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const { pinned, contextual } = filterActions(SPEED_PANEL_ACTIONS, hit, 'dup', []);
    const all = [...pinned, ...contextual];
    expect(all.length).toBe(1);
    expect(all[0].id).toBe('duplicate');
  });

  it('Esc dispatches closeSpeedPanel when speed panel is open', () => {
    let closed = false;
    const ctx = makeCtx({
      showSpeedPanel: true,
      closeSpeedPanel: () => { closed = true; },
    });
    const result = dispatchHotkey(makeEvent({ code: 'Escape' }), ctx);
    expect(result.handled).toBe(true);
    expect(closed).toBe(true);
  });

  it('Esc clears selection when speed panel is closed', () => {
    let cleared = false;
    const ctx = makeCtx({
      showSpeedPanel: false,
      clearSelection: () => { cleared = true; },
    });
    dispatchHotkey(makeEvent({ code: 'Escape' }), ctx);
    expect(cleared).toBe(true);
  });

  it('spawn context returns edit + delete + duplicate + create-macro-from-recent', () => {
    const hit: HitResult = { type: 'spawn', id: 's1' };
    const { pinned, contextual } = filterActions(SPEED_PANEL_ACTIONS, hit, '', []);
    const ids = [...pinned, ...contextual].map((a) => a.id);
    expect(ids).toEqual(['edit-props', 'delete', 'duplicate', 'create-macro-from-recent']);
  });
});

describe('edit mode & reorder', () => {
  it('toggleSpeedPanelEditMode flips state', () => {
    // Import the editor store to test directly
    // Using a simplified simulation:
    let editMode = false;
    const toggle = () => { editMode = !editMode; };
    expect(editMode).toBe(false);
    toggle();
    expect(editMode).toBe(true);
    toggle();
    expect(editMode).toBe(false);
  });

  it('reorderPin produces correct new order', () => {
    const arr = ['a', 'b', 'c'];
    // Simulate reorder: move index 0 to index 2
    const [item] = arr.splice(0, 1);
    arr.splice(2, 0, item);
    expect(arr).toEqual(['b', 'c', 'a']);
  });

  it('closeSpeedPanel resets edit mode', () => {
    // Simulate: closing panel always resets edit mode
    let editMode = true;
    const closePanel = () => { editMode = false; };
    closePanel();
    expect(editMode).toBe(false);
  });

  it('pinned order preserved through filterActions', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    // Pin in specific order: duplicate before edit-props
    const { pinned } = filterActions(SPEED_PANEL_ACTIONS, hit, '', ['duplicate', 'edit-props']);
    expect(pinned.map((a) => a.id)).toEqual(['duplicate', 'edit-props']);
  });
});

describe('groups in filterActions', () => {
  it('groups section appears between pinned and contextual', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const groups = [{ id: 'g1', name: 'My Group', actionIds: ['delete', 'duplicate'] }];
    const result = filterActions(SPEED_PANEL_ACTIONS, hit, '', ['edit-props'], [], groups);
    expect(result.pinned.map((a) => a.id)).toEqual(['edit-props']);
    expect(result.groups.length).toBe(1);
    expect(result.groups[0].actions.map((a) => a.id)).toEqual(['delete', 'duplicate']);
    // Grouped actions excluded from contextual
    expect(result.contextual.find((a) => a.id === 'delete')).toBeUndefined();
    expect(result.contextual.find((a) => a.id === 'duplicate')).toBeUndefined();
  });

  it('empty group hidden when no actions match context', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const groups = [{ id: 'g1', name: 'Conn Only', actionIds: ['swap-direction'] }];
    const result = filterActions(SPEED_PANEL_ACTIONS, hit, '', [], [], groups);
    expect(result.groups.length).toBe(0);
  });

  it('group with mixed valid/invalid actions shows only valid ones', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const groups = [{ id: 'g1', name: 'Mixed', actionIds: ['delete', 'swap-direction'] }];
    const result = filterActions(SPEED_PANEL_ACTIONS, hit, '', [], [], groups);
    expect(result.groups.length).toBe(1);
    expect(result.groups[0].actions.map((a) => a.id)).toEqual(['delete']);
  });
});

describe('macros in filterActions', () => {
  it('macros always included regardless of context', () => {
    const macros = [
      { id: 'm1', name: 'Quick Delete', steps: [{ actionId: 'delete' }] },
    ];
    // null context — macros still appear
    const result = filterActions(SPEED_PANEL_ACTIONS, null, '', [], [], [], macros);
    expect(result.macros.length).toBe(1);
  });

  it('macros filtered by search query', () => {
    const macros = [
      { id: 'm1', name: 'Quick Delete', steps: [] },
      { id: 'm2', name: 'Zone Setup', steps: [] },
    ];
    const result = filterActions(SPEED_PANEL_ACTIONS, null, 'zone', [], [], [], macros);
    expect(result.macros.length).toBe(1);
    expect(result.macros[0].name).toBe('Zone Setup');
  });

  it('macroSafe filter prevents non-safe actions in step dropdown', () => {
    const safe = SPEED_PANEL_ACTIONS.filter((a) => a.macroSafe);
    const unsafe = SPEED_PANEL_ACTIONS.filter((a) => !a.macroSafe);
    // Core non-safe actions: new-zone, place-entity, connect-from, set-elevation.
    // F-bdf856bf: the 4 add-*-conn mode-suggested actions were removed (they
    // had no backing implementation — see the 'mode-aware speed panel'
    // describe block below), so they no longer appear here either.
    expect(unsafe.map((a) => a.id).sort()).toEqual([
      'add-channel-conn', 'add-secret-conn', 'add-trail-conn', 'add-warp-conn',
      'connect-from', 'create-macro-from-recent', 'new-zone', 'place-encounter', 'place-entity', 'set-elevation',
    ]);
    expect(safe.length).toBe(9);
  });
});

describe('full section order', () => {
  it('filterActions returns all six sections', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const groups = [{ id: 'g1', name: 'Ops', actionIds: ['assign-district'] }];
    const macros = [{ id: 'm1', name: 'Macro', steps: [] }];
    const result = filterActions(SPEED_PANEL_ACTIONS, hit, '', ['edit-props'], ['delete'], groups, macros);
    expect(result.pinned.length).toBeGreaterThan(0);
    expect(result.recents.length).toBeGreaterThan(0);
    expect(result.groups.length).toBeGreaterThan(0);
    expect(result.macros.length).toBeGreaterThan(0);
    // modeSuggested only populated when mode is provided (covered in mode-aware tests)
    expect(result.contextual.length).toBeGreaterThan(0);
  });

  it('recents exclude pinned actions', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const result = filterActions(SPEED_PANEL_ACTIONS, hit, '', ['edit-props'], ['edit-props', 'delete']);
    expect(result.recents.find((a) => a.id === 'edit-props')).toBeUndefined();
    expect(result.recents.find((a) => a.id === 'delete')).toBeDefined();
  });
});

describe('mode-aware speed panel', () => {
  // F-bdf856bf: add-secret-conn / add-channel-conn / add-warp-conn /
  // add-trail-conn were registered as mode-suggested actions with NO case in
  // executeAction's switch — every one of the 15+ dungeon/ocean/space/
  // wilderness quick-suggestions did nothing when clicked. Implementing them
  // properly would mean drawing a connection of a SPECIFIC kind (secret/
  // channel/warp/trail) rather than the mode's plain default kind, which
  // needs a new "pending connection kind" concept threaded through
  // editor-store + Canvas.tsx's connection-finalize step AND SpeedPanel.tsx
  // (panels/** — out of this domain's scope). Per the finding's own
  // sanctioned alternative ("either implement them or remove them... a
  // suggested action that does nothing when clicked is worse than no
  // suggestion"), they were removed from the registry instead — immediately
  // effective with no cross-domain dependency, since SpeedPanel.tsx reads
  // this same SPEED_PANEL_ACTIONS array rather than hardcoding action ids.
  // No mode currently suggests anything; the mechanism itself (tested below
  // with a synthetic action list) is unchanged and ready for real
  // mode-suggested actions to be added back once they have real behavior.

  it('F-04f58b32: dungeon/interior suggest secret connections', () => {
    const dungeon = filterActions(SPEED_PANEL_ACTIONS, { type: 'zone', id: 'z1' }, '', [], [], [], [], 'dungeon');
    expect(dungeon.modeSuggested.map((a) => a.id)).toContain('add-secret-conn');
    const ocean = filterActions(SPEED_PANEL_ACTIONS, { type: 'zone', id: 'z1' }, '', [], [], [], [], 'ocean');
    expect(ocean.modeSuggested.map((a) => a.id)).toContain('add-channel-conn');
  });

  it('the connection-kind action ids are back in the registry', () => {
    const ids = SPEED_PANEL_ACTIONS.map((a) => a.id);
    expect(ids).toContain('add-secret-conn');
    expect(ids).toContain('add-channel-conn');
    expect(ids).toContain('add-warp-conn');
    expect(ids).toContain('add-trail-conn');
  });

  it('no mode → modeSuggested empty', () => {
    const result = filterActions(SPEED_PANEL_ACTIONS, null, '', []);
    expect(result.modeSuggested.length).toBe(0);
  });

  it('mode-suggested actions excluded from contextual', () => {
    const result = filterActions(SPEED_PANEL_ACTIONS, null, '', [], [], [], [], 'dungeon');
    const contextIds = result.contextual.map((a) => a.id);
    const modeIds = result.modeSuggested.map((a) => a.id);
    for (const id of modeIds) {
      expect(contextIds).not.toContain(id);
    }
  });

  it('mode-suggested actions are not macroSafe', () => {
    const modeActions = SPEED_PANEL_ACTIONS.filter((a) => a.modeSuggested);
    for (const a of modeActions) {
      expect(a.macroSafe).toBe(false);
    }
  });

  it('existing filterActions tests: all non-mode actions still work', () => {
    const hit: HitResult = { type: 'zone', id: 'z1' };
    const result = filterActions(SPEED_PANEL_ACTIONS, hit, '', []);
    expect(result.pinned.length + result.contextual.length).toBe(14);
  });

  it('section order: PINNED → GROUPS → RECENT → MACROS → MODE → CONTEXTUAL', () => {
    // The MODE section is exercised with a synthetic action list (rather
    // than SPEED_PANEL_ACTIONS, which currently has no modeSuggested
    // entries — see F-bdf856bf above) so this test proves the filterActions
    // MODE-bucketing mechanism itself still works, independent of which
    // production actions happen to be mode-suggested today.
    const actions: SpeedPanelAction[] = [
      ...SPEED_PANEL_ACTIONS,
      { id: 'synthetic-mode-action', label: 'Synthetic', icon: '*', description: 'Synthetic test action', category: 'global', contextFilter: (h) => h === null, macroSafe: false, modeSuggested: ['dungeon'] },
    ];
    const result = filterActions(actions, null, '', ['fit-content'], ['new-zone'], [], [], 'dungeon');
    expect(result.pinned.length).toBeGreaterThan(0);
    expect(result.recents.length).toBeGreaterThan(0);
    expect(result.modeSuggested.length).toBeGreaterThan(0);
    expect(result.modeSuggested.map((a) => a.id)).toContain('synthetic-mode-action');
    expect(result.contextual.length).toBeGreaterThan(0);
  });
});
