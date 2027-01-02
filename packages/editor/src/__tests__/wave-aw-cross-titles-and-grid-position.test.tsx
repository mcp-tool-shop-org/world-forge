import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { BuildCatalogPanel } from '../panels/BuildCatalogPanel.js';
import { GridPosition } from '../panels/GridPosition.js';
import { LandmarkProperties } from '../LandmarkProperties.js';
import { EntityProperties } from '../panels/EntityProperties.js';
import { ItemProperties } from '../panels/ItemProperties.js';
import { ExtendedSelectionInspector } from '../panels/ExtendedSelectionInspector.js';
import { tileHitId } from '../hit-testing.js';

function makeProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: 'wave-aw-test-world',
    name: 'Wave AW Test World',
    zones: [
      {
        id: 'zone-alpha',
        name: 'Alpha Square',
        tags: ['town'],
        description: 'Starting plaza',
        gridX: 0,
        gridY: 0,
        gridWidth: 6,
        gridHeight: 6,
        neighbors: ['zone-beta'],
        exits: [],
        light: 7,
        noise: 2,
        hazards: [],
        interactables: [],
      },
      {
        id: 'zone-beta',
        name: 'Beta Vault',
        tags: ['dungeon'],
        description: 'Lower vault',
        gridX: 10,
        gridY: 0,
        gridWidth: 6,
        gridHeight: 6,
        neighbors: ['zone-alpha'],
        exits: [],
        light: 3,
        noise: 1,
        hazards: [],
        interactables: [],
      },
    ],
    landmarks: [
      {
        id: 'lm-well',
        name: 'Old Well',
        zoneId: 'zone-alpha',
        gridX: 2,
        gridY: 2,
        tags: [],
        interactionType: 'inspect',
      },
    ],
    entityPlacements: [
      {
        entityId: 'npc-guard',
        name: 'Gate Guard',
        zoneId: 'zone-alpha',
        role: 'npc',
        gridX: 2,
        gridY: 3,
      },
    ],
    itemPlacements: [
      {
        itemId: 'item-key',
        name: 'Iron Key',
        zoneId: 'zone-alpha',
        hidden: false,
        gridX: 1,
        gridY: 1,
      },
    ],
    props: [
      { id: 'prop-crate', name: 'Crate', width: 1, height: 1, tags: [], walkable: false, interactable: true },
    ],
    propPlacements: [
      { id: 'pp-1', propId: 'prop-crate', zoneId: 'zone-alpha', gridX: 3, gridY: 3 },
    ],
    tileLayers: [
      {
        id: 'layer-ground',
        name: 'Ground',
        zIndex: 0,
        tiles: [
          { tileId: 'cobble', gridX: 2, gridY: 2 },
          { tileId: 'moss', gridX: 3, gridY: 2 },
        ],
      },
    ],
    buildCatalog: {
      statBudget: 10,
      maxTraits: 3,
      requiredFlaws: 0,
      archetypes: [
        { id: 'warrior', name: 'Warrior', description: '', statPriorities: {}, startingTags: [], progressionTreeId: '' },
        { id: 'scholar', name: 'Scholar', description: '', statPriorities: {}, startingTags: [], progressionTreeId: '' },
      ],
      backgrounds: [],
      traits: [],
      disciplines: [
        { id: 'blade', name: 'Blade', description: '', grantedVerb: 'slash', passive: { type: 'grant-tag' }, drawback: { type: 'stat-modifier' } },
        { id: 'lore', name: 'Lore', description: '', grantedVerb: 'study', passive: { type: 'grant-tag' }, drawback: { type: 'stat-modifier' } },
      ],
      crossTitles: [],
      entanglements: [],
    },
  };
}

beforeEach(() => {
  useProjectStore.getState().loadProject(makeProject());
  useEditorStore.getState().clearSelection();
  useEditorStore.getState().setBuildsSubTab('combos');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('dbd563b1: BuildCatalogPanel cross-title row identity & duplicate pairs', () => {
  it('adds duplicate cross-title pairs without fusing editors, overwriting siblings, or deleting both rows', () => {
    render(<BuildCatalogPanel />);

    const addBtn = screen.getByRole('button', { name: '+ Add Cross-Title' });
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);

    expect(useProjectStore.getState().project.buildCatalog!.crossTitles).toHaveLength(2);
    // Only the newly added second row should be open in edit mode (not fused with row 0).
    expect(screen.getAllByTestId('wf-cross-title')).toHaveLength(1);

    fireEvent.change(screen.getByTestId('wf-cross-title'), { target: { value: 'Second Hybrid' } });
    expect(useProjectStore.getState().project.buildCatalog!.crossTitles.map((ct) => ct.title)).toEqual([
      'New Title',
      'Second Hybrid',
    ]);

    // Changing archetype dropdown only updates the edited row.
    fireEvent.change(screen.getByTestId('wf-cross-archetype'), { target: { value: 'scholar' } });
    expect(useProjectStore.getState().project.buildCatalog!.crossTitles.map((ct) => ct.archetypeId)).toEqual([
      'warrior',
      'scholar',
    ]);

    // Selecting the matching pair again must not fuse the two rows.
    fireEvent.change(screen.getByTestId('wf-cross-archetype'), { target: { value: 'warrior' } });
    expect(screen.getAllByTestId('wf-cross-title')).toHaveLength(1);
    fireEvent.change(screen.getByTestId('wf-cross-title'), { target: { value: 'Duplicate Pair' } });
    expect(useProjectStore.getState().project.buildCatalog!.crossTitles.map((ct) => ct.title)).toEqual([
      'New Title',
      'Duplicate Pair',
    ]);

    // Deleting the edited duplicate row must leave the sibling row intact.
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(useProjectStore.getState().project.buildCatalog!.crossTitles).toEqual([
      { archetypeId: 'warrior', disciplineId: 'blade', title: 'New Title', tags: [] },
    ]);
  });

  it('isolates uncommitted tag drafts per cross-title row via ownerKey when deleting or switching rows', () => {
    const store = useProjectStore.getState();
    store.addCrossTitle({ archetypeId: 'warrior', disciplineId: 'blade', title: 'First Row', tags: ['alpha'] });
    store.addCrossTitle({ archetypeId: 'warrior', disciplineId: 'blade', title: 'Second Row', tags: ['beta'] });

    render(<BuildCatalogPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit cross-title First Row' }));
    const tagsInput = screen.getByTestId('wf-cross-tags') as HTMLInputElement;
    expect(tagsInput.value).toBe('alpha');

    // Type an uncommitted tag draft (do not blur), then delete row 0.
    fireEvent.change(tagsInput, { target: { value: 'alpha, leaked-draft, ' } });
    expect(tagsInput.value).toBe('alpha, leaked-draft, ');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(useProjectStore.getState().project.buildCatalog!.crossTitles).toHaveLength(1);

    // Opening the surviving row must display its own tags with zero leaked draft text.
    fireEvent.click(screen.getByRole('button', { name: 'Edit cross-title Second Row' }));
    expect((screen.getByTestId('wf-cross-tags') as HTMLInputElement).value).toBe('beta');
  });

  it('store updateCrossTitleAt / removeCrossTitleAt and legacy pair methods only affect one row on duplicates', () => {
    const store = useProjectStore.getState();
    store.addCrossTitle({ archetypeId: 'warrior', disciplineId: 'blade', title: 'Row 1', tags: [] });
    store.addCrossTitle({ archetypeId: 'warrior', disciplineId: 'blade', title: 'Row 2', tags: [] });

    store.updateCrossTitleAt(1, { title: 'Row 2 Updated', disciplineId: 'lore' });
    expect(useProjectStore.getState().project.buildCatalog!.crossTitles).toEqual([
      { archetypeId: 'warrior', disciplineId: 'blade', title: 'Row 1', tags: [] },
      { archetypeId: 'warrior', disciplineId: 'lore', title: 'Row 2 Updated', tags: [] },
    ]);

    const undoBeforeNoop = useProjectStore.getState().getUndoCount();
    store.updateCrossTitleAt(99, { title: 'No-op' });
    store.removeCrossTitleAt(-1);
    expect(useProjectStore.getState().getUndoCount()).toBe(undoBeforeNoop);

    // Legacy pair methods only target the first matching row when duplicates exist.
    store.updateCrossTitleAt(1, { disciplineId: 'blade' });
    store.updateCrossTitle('warrior', 'blade', { title: 'First Match Only' });
    expect(useProjectStore.getState().project.buildCatalog!.crossTitles.map((ct) => ct.title)).toEqual([
      'First Match Only',
      'Row 2 Updated',
    ]);

    store.removeCrossTitle('warrior', 'blade');
    expect(useProjectStore.getState().project.buildCatalog!.crossTitles).toEqual([
      { archetypeId: 'warrior', disciplineId: 'blade', title: 'Row 2 Updated', tags: [] },
    ]);
  });
});

describe('b370fc7f: GridPosition focus preservation and rejected coordinate reset', () => {
  it('preserves focus inside GridPosition across accepted moves and resets inputs on rejected moves', () => {
    const onApplySpy = vi.fn();

    function Harness() {
      const [pos, setPos] = useState({ x: 2, y: 3 });
      return (
        <GridPosition
          x={pos.x}
          y={pos.y}
          label="Move marker"
          onApply={(nx, ny) => {
            onApplySpy(nx, ny);
            if (nx >= 0 && nx <= 10 && ny >= 0 && ny <= 10) {
              setPos({ x: nx, y: ny });
            }
          }}
        />
      );
    }

    render(<Harness />);
    const form = screen.getByRole('form', { name: 'Move marker' });
    const inputX = form.querySelector<HTMLInputElement>('input[name="x"]')!;
    const inputY = form.querySelector<HTMLInputElement>('input[name="y"]')!;
    const submitBtn = screen.getByRole('button', { name: 'Move marker' });

    // Accepted move preserves focus on the active input without remounting the form.
    inputX.focus();
    expect(document.activeElement).toBe(inputX);
    fireEvent.change(inputX, { target: { value: '5' } });
    fireEvent.submit(form);
    expect(onApplySpy).toHaveBeenLastCalledWith(5, 3);
    expect(inputX.isConnected).toBe(true);
    expect(document.activeElement).toBe(inputX);
    expect(inputX.value).toBe('5');
    expect(inputY.value).toBe('3');

    // Rejected move snaps inputs back to saved coordinates and preserves focus.
    fireEvent.change(inputX, { target: { value: '99' } });
    fireEvent.change(inputY, { target: { value: '-50' } });
    submitBtn.focus();
    expect(document.activeElement).toBe(submitBtn);
    fireEvent.submit(form);
    expect(onApplySpy).toHaveBeenLastCalledWith(99, -50);
    expect(document.activeElement).toBe(submitBtn);
    expect(inputX.value).toBe('5');
    expect(inputY.value).toBe('3');

    // Intermediate empty or minus values do not move and revert if submitted directly.
    fireEvent.change(inputX, { target: { value: '' } });
    expect(inputX.value).toBe('');
    fireEvent.submit(form);
    expect(onApplySpy).toHaveBeenCalledTimes(2);
    expect(inputX.value).toBe('5');
  });

  it('preserves focus and reverts rejected out-of-zone moves in LandmarkProperties, EntityProperties, and ItemProperties', () => {
    // 1. LandmarkProperties
    useEditorStore.getState().selectLandmark('lm-well', false);
    render(<LandmarkProperties />);
    const lmForm = screen.getByRole('form', { name: 'Move landmark' });
    const lmX = lmForm.querySelector<HTMLInputElement>('input[name="x"]')!;
    const lmY = lmForm.querySelector<HTMLInputElement>('input[name="y"]')!;
    lmX.focus();
    fireEvent.change(lmX, { target: { value: '12' } });
    fireEvent.change(lmY, { target: { value: '3' } });
    fireEvent.submit(lmForm);
    expect(document.activeElement).toBe(lmX);
    expect(useProjectStore.getState().project.landmarks[0].gridX).toBe(12);

    fireEvent.change(lmX, { target: { value: '99' } });
    fireEvent.change(lmY, { target: { value: '99' } });
    fireEvent.submit(lmForm);
    expect(document.activeElement).toBe(lmX);
    expect(lmX.value).toBe('12');
    expect(lmY.value).toBe('3');
    cleanup();

    // 2. EntityProperties
    useEditorStore.getState().selectEntity('npc-guard', false);
    render(<EntityProperties />);
    const entForm = screen.getByRole('form', { name: 'Move entity' });
    const entX = entForm.querySelector<HTMLInputElement>('input[name="x"]')!;
    const entY = entForm.querySelector<HTMLInputElement>('input[name="y"]')!;
    entX.focus();
    fireEvent.change(entX, { target: { value: '11' } });
    fireEvent.change(entY, { target: { value: '2' } });
    fireEvent.submit(entForm);
    expect(document.activeElement).toBe(entX);
    expect(useProjectStore.getState().project.entityPlacements[0].gridX).toBe(11);

    fireEvent.change(entX, { target: { value: '99' } });
    fireEvent.change(entY, { target: { value: '99' } });
    fireEvent.submit(entForm);
    expect(document.activeElement).toBe(entX);
    expect(entX.value).toBe('11');
    expect(entY.value).toBe('2');
    cleanup();

    // 3. ItemProperties
    useEditorStore.getState().selectKind('item', 'item-key', false);
    render(<ItemProperties />);
    const itemForm = screen.getByRole('form', { name: 'Move item' });
    const itemX = itemForm.querySelector<HTMLInputElement>('input[name="x"]')!;
    const itemY = itemForm.querySelector<HTMLInputElement>('input[name="y"]')!;
    itemX.focus();
    fireEvent.change(itemX, { target: { value: '13' } });
    fireEvent.change(itemY, { target: { value: '4' } });
    fireEvent.submit(itemForm);
    expect(document.activeElement).toBe(itemX);
    expect(useProjectStore.getState().project.itemPlacements[0].gridX).toBe(13);

    fireEvent.change(itemX, { target: { value: '88' } });
    fireEvent.change(itemY, { target: { value: '88' } });
    fireEvent.submit(itemForm);
    expect(document.activeElement).toBe(itemX);
    expect(itemX.value).toBe('13');
    expect(itemY.value).toBe('4');
  });

  it('preserves focus across prop moves and tile moves (including tiles without id) and reverts occupied-cell rejections', () => {
    // 1. Prop placement move
    useEditorStore.getState().selectKind('prop', 'pp-1', false);
    const { rerender } = render(<ExtendedSelectionInspector />);
    const propForm = screen.getByRole('form', { name: 'Move prop' });
    const propX = propForm.querySelector<HTMLInputElement>('input[name="x"]')!;
    propX.focus();
    fireEvent.change(propX, { target: { value: '12' } });
    fireEvent.submit(propForm);
    expect(document.activeElement).toBe(propX);
    expect(useProjectStore.getState().project.propPlacements![0].gridX).toBe(12);

    // 2. Tile placement move (no tile.id — composite layer::x::y hit id changes on move)
    const tile = useProjectStore.getState().project.tileLayers![0].tiles[0];
    useEditorStore.getState().selectKind('tile', tileHitId('layer-ground', tile), false);
    rerender(<ExtendedSelectionInspector />);
    const tileForm = screen.getByRole('form', { name: 'Move tile' });
    const tileX = tileForm.querySelector<HTMLInputElement>('input[name="x"]')!;
    const tileY = tileForm.querySelector<HTMLInputElement>('input[name="y"]')!;
    expect(tileX.value).toBe('2');
    expect(tileY.value).toBe('2');

    // Valid tile move preserves focus on tileX even though tileHitId changed.
    tileX.focus();
    fireEvent.change(tileX, { target: { value: '4' } });
    fireEvent.submit(tileForm);
    expect(tileX.isConnected).toBe(true);
    expect(document.activeElement).toBe(tileX);
    expect(useProjectStore.getState().project.tileLayers![0].tiles[0].gridX).toBe(4);
    expect(tileX.value).toBe('4');

    // Rejected move onto occupied cell (3, 2) reverts inputs back to (4, 2) and keeps focus.
    fireEvent.change(tileX, { target: { value: '3' } });
    fireEvent.submit(tileForm);
    expect(document.activeElement).toBe(tileX);
    expect(useProjectStore.getState().project.tileLayers![0].tiles[0].gridX).toBe(4);
    expect(tileX.value).toBe('4');
    expect(tileY.value).toBe('2');
  });
});
