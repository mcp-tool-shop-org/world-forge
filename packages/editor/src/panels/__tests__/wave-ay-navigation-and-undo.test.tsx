import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { useProjectStore } from '../../store/project-store.js';
import { useEditorStore } from '../../store/editor-store.js';
import { ProgressionPanel } from '../ProgressionPanel.js';
import { DialoguePanel } from '../DialoguePanel.js';
import { SearchOverlay } from '../SearchOverlay.js';
import { EconomyPanel } from '../EconomyPanel.js';
import { TownStructuresPanel } from '../TownStructuresPanel.js';
import { SelectionActionsPanel } from '../SelectionActionsPanel.js';

function makeFixtureProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: 'wave-ay-world',
    name: 'Wave AY World',
    zones: [
      {
        id: 'z-1',
        name: 'Entry Hall',
        tags: [],
        description: 'Hall',
        gridX: 0,
        gridY: 0,
        gridWidth: 6,
        gridHeight: 6,
        neighbors: [],
        exits: [],
        light: 5,
        noise: 1,
        hazards: [],
        interactables: [],
      },
      {
        id: 'z-2',
        name: 'Side Chamber',
        tags: [],
        description: 'Chamber',
        gridX: 8,
        gridY: 0,
        gridWidth: 6,
        gridHeight: 6,
        neighbors: [],
        exits: [],
        light: 4,
        noise: 1,
        hazards: [],
        interactables: [],
      },
    ],
    districts: [
      {
        id: 'd-1',
        name: 'Old Quarter',
        zoneIds: ['z-1'],
        tags: [],
        baseMetrics: { commerce: 50, morale: 50, safety: 50, stability: 50 },
        economyProfile: { supplyCategories: [], scarcityDefaults: {} },
      },
    ],
    progressionTrees: [
      {
        id: 'tree-alpha',
        name: 'Alpha Tree',
        currency: 'xp',
        nodes: [{ id: 'n-alpha', name: 'Alpha Strike', cost: 1, effects: [] }],
      },
      {
        id: 'tree-beta',
        name: 'Beta Tree',
        currency: 'sp',
        nodes: [{ id: 'n-beta', name: 'Beta Guard', cost: 2, effects: [] }],
      },
    ],
    dialogues: [
      {
        id: 'dlg-one',
        speakers: ['npc-1'],
        entryNodeId: 'start',
        nodes: {
          start: { id: 'start', speaker: 'npc-1', text: 'First greeting', choices: [] },
        },
      },
      {
        id: 'dlg-two',
        speakers: ['npc-2'],
        entryNodeId: 'intro',
        nodes: {
          intro: { id: 'intro', speaker: 'npc-2', text: 'Second intro', choices: [] },
          branch: { id: 'branch', speaker: 'npc-2', text: 'Branch line', choices: [] },
        },
      },
    ],
  };
}

describe('Wave AY jump-to-target and undo/redo selection pruning', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(makeFixtureProject());
    useEditorStore.getState().clearSelection();
    useEditorStore.getState().setFocusTarget(null);
    useEditorStore.getState().setRightTab('map');
  });

  afterEach(() => {
    cleanup();
  });

  it('ProgressionPanel selects the target tree and node from focusTarget subPath before clearing it', () => {
    useEditorStore.getState().setFocusTarget({
      domain: 'progression',
      subPath: 'progressionTrees.tree-beta.nodes.n-beta',
      timestamp: Date.now(),
    });
    render(<ProgressionPanel />);

    const betaBtn = screen.getByRole('button', { name: /Beta Tree/i });
    expect(betaBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByDisplayValue('Beta Guard')).toBeInTheDocument();
    expect(useEditorStore.getState().focusTarget).toBeNull();
  });

  it('DialoguePanel selects the target dialogue and node from focusTarget subPath before clearing it', () => {
    useEditorStore.getState().setFocusTarget({
      domain: 'dialogue',
      subPath: 'dialogues.dlg-two.nodes.branch',
      timestamp: Date.now(),
    });
    render(<DialoguePanel />);

    const dlgBtn = screen.getByRole('button', { name: /dlg-two/i });
    expect(dlgBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByDisplayValue('Branch line')).toBeInTheDocument();
    expect(useEditorStore.getState().focusTarget).toBeNull();
  });

  it('SearchOverlay dispatches domain "progression" when jumping to a progression tree', () => {
    render(<SearchOverlay />);
    const input = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'tree-beta' } });
    fireEvent.click(screen.getByRole('option', { name: /tree-beta/i }));

    expect(useEditorStore.getState().rightTab).toBe('trees');
    expect(useEditorStore.getState().focusTarget?.domain).toBe('progression');
    expect(useEditorStore.getState().focusTarget?.subPath).toBe('tree-beta');
  });

  it('EconomyPanel and TownStructuresPanel render nothing when selection points to a deleted zone', () => {
    useEditorStore.getState().setSelectedZone('z-deleted');
    const eco = render(<EconomyPanel />);
    expect(eco.container.firstChild).toBeNull();
    eco.unmount();

    const town = render(<TownStructuresPanel />);
    expect(town.container.firstChild).toBeNull();
  });

  it('SelectionActionsPanel district assignment ignores deleted zone IDs', () => {
    useEditorStore.getState().setSelection({
      zones: ['z-2', 'z-deleted'],
      entities: [],
      landmarks: [],
      spawns: [],
      encounters: [],
    });
    render(<SelectionActionsPanel />);
    const select = screen.getByLabelText('Assign selected zones to district');
    fireEvent.change(select, { target: { value: 'd-1' } });

    const district = useProjectStore.getState().project.districts.find((d) => d.id === 'd-1');
    expect(district?.zoneIds).toEqual(['z-1', 'z-2']);
    expect(district?.zoneIds).not.toContain('z-deleted');
  });

  it('undo and redo prune deleted objects, connections, hover, and connectionStart from editor-store', () => {
    const projectStore = useProjectStore.getState();
    const editorStore = useEditorStore.getState();

    // Add a new zone + connection, select them, then undo creation
    projectStore.addZone({
      id: 'z-temp',
      name: 'Temp Zone',
      tags: [],
      description: '',
      gridX: 16,
      gridY: 0,
      gridWidth: 4,
      gridHeight: 4,
      neighbors: [],
      exits: [],
      light: 5,
      noise: 0,
      hazards: [],
      interactables: [],
    });
    projectStore.addConnection({ fromZoneId: 'z-1', toZoneId: 'z-temp', bidirectional: true });

    editorStore.selectConnection('z-1', 'z-temp');
    editorStore.setHoveredZone('z-temp');
    editorStore.setConnectionStart('z-temp');

    // Undo connection creation -> selectedConnection must be cleared
    useProjectStore.getState().undo();
    expect(useEditorStore.getState().selectedConnection).toBeNull();

    // Select z-temp and undo zone creation -> selection, hover, connectionStart must be pruned
    useEditorStore.getState().selectZone('z-temp', false);
    useProjectStore.getState().undo();
    expect(useEditorStore.getState().selection.zones).toEqual([]);
    expect(useEditorStore.getState().hoveredZoneId).toBeNull();
    expect(useEditorStore.getState().connectionStart).toBeNull();

    // Redo zone creation, then delete z-1 and select z-1 before redo-of-delete
    useProjectStore.getState().redo();
    useProjectStore.getState().removeZone('z-1');
    useProjectStore.getState().undo(); // z-1 is back
    useEditorStore.getState().selectZone('z-1', false);
    useProjectStore.getState().redo(); // z-1 is deleted again
    expect(useEditorStore.getState().selection.zones).toEqual([]);
  });
});
