import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { ExtendedSelectionInspector } from '../panels/ExtendedSelectionInspector.js';
import { PlayerTemplatePanel } from '../panels/PlayerTemplatePanel.js';
import { ProgressionPanel } from '../panels/ProgressionPanel.js';
import { AssetPanel } from '../panels/AssetPanel.js';
import { DependencyPanel } from '../panels/DependencyPanel.js';

function makeRichProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: 'secondary-ui-world',
    name: 'Secondary UI World',
    zones: [
      {
        id: 'zone-1',
        name: 'Market Ward',
        tags: ['town'],
        description: 'Bustling ward',
        gridX: 0,
        gridY: 0,
        gridWidth: 8,
        gridHeight: 8,
        neighbors: [],
        exits: [],
        light: 7,
        noise: 4,
        hazards: [],
        interactables: [],
      },
    ],
    entityPlacements: [
      {
        entityId: 'npc-trainer',
        name: 'Captain Orin',
        zoneId: 'zone-1',
        role: 'npc',
        gridX: 2,
        gridY: 2,
      },
    ],
    itemPlacements: [
      {
        itemId: 'item-blade',
        name: 'Steel Blade',
        zoneId: 'zone-1',
        gridX: 3,
        gridY: 2,
        hidden: false,
      },
    ],
    spawnPoints: [
      {
        id: 'sp-gate',
        zoneId: 'zone-1',
        gridX: 1,
        gridY: 1,
        isDefault: true,
      },
    ],
    buildCatalog: {
      statBudget: 10,
      maxTraits: 2,
      requiredFlaws: 0,
      archetypes: [{ id: 'arch-warden', name: 'Warden', description: 'Frontline defender', statPriorities: {}, startingTags: [], progressionTreeId: 'combat-basics', grantedVerbs: [] }],
      backgrounds: [{ id: 'bg-scout', name: 'Scout', description: 'Border runner', statModifiers: {}, startingTags: [] }],
      traits: [],
      disciplines: [],
      crossTitles: [],
      entanglements: [],
    },
    marketNodes: [
      { id: 'mkt-1', zoneId: 'zone-1', supplyCategories: ['grain'], priceModifier: 1, contrabandAvailable: false },
    ],
    craftingStations: [
      { id: 'st-1', zoneId: 'zone-1', stationType: 'anvil', availableRecipes: ['blade'] },
    ],
    buildings: [
      { id: 'bld-1', name: 'Bakery', buildingType: 'shop', gridX: 1, gridY: 1, width: 2, height: 2, zoneId: 'zone-1', tags: [] },
    ],
    hubs: [
      { id: 'hub-1', name: 'Fountain Plaza', zoneId: 'zone-1', hubType: 'square', serviceTypes: ['rest'], connectedZoneIds: ['zone-1'], tags: [] },
    ],
    strongholds: [
      { id: 'sh-1', name: 'North Keep', zoneId: 'zone-1', defenseLevel: 3, garrisonEntityIds: ['npc-trainer'], tags: [] },
    ],
    props: [
      { id: 'prop-def-crate', name: 'Wooden Crate', width: 1, height: 1, tags: [], walkable: false, interactable: true },
    ],
    propPlacements: [
      { id: 'pp-1', propId: 'prop-def-crate', zoneId: 'zone-1', gridX: 4, gridY: 4 },
    ],
    tileLayers: [
      {
        id: 'layer-ground',
        name: 'Ground',
        zIndex: 0,
        tiles: [{ id: 'tile-1', tileId: 'cobble', gridX: 2, gridY: 2 }],
      },
    ],
  };
}

function resetStores(project: WorldProject = makeRichProject()) {
  localStorage.clear();
  useProjectStore.getState().loadProject(project);
  useEditorStore.getState().clearSelection();
  useEditorStore.getState().setRightTab('map');
  useEditorStore.getState().setFocusTarget(null);
}

beforeEach(() => {
  resetStores();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ExtendedSelectionInspector UI', () => {
  it('inspects, edits, jumps to parent zone, and deletes each extended selection kind', () => {
    const { container, rerender } = render(<ExtendedSelectionInspector />);
    expect(container.firstChild).toBeNull();

    // Market selection
    useEditorStore.getState().selectKind('market', 'mkt-1', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('Market Properties')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Supply categories/), { target: { value: 'ore, cloth' } });
    fireEvent.blur(screen.getByLabelText(/Supply categories/));
    expect(useProjectStore.getState().project.marketNodes[0].supplyCategories).toEqual(['ore', 'cloth']);
    fireEvent.click(screen.getByRole('button', { name: /Delete Market/ }));
    expect(useProjectStore.getState().project.marketNodes).toHaveLength(0);

    // Crafting station selection
    useEditorStore.getState().selectKind('station', 'st-1', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('Crafting Station Properties')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Station type/), { target: { value: 'alchemy' } });
    expect(useProjectStore.getState().project.craftingStations[0].stationType).toBe('alchemy');
    fireEvent.click(screen.getByRole('button', { name: /Delete Crafting Station/ }));
    expect(useProjectStore.getState().project.craftingStations).toHaveLength(0);

    // Building selection
    useEditorStore.getState().selectKind('building', 'bld-1', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('Building Properties')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Grand Bakery' } });
    expect(useProjectStore.getState().project.buildings![0].name).toBe('Grand Bakery');
    fireEvent.click(screen.getByRole('button', { name: /Delete Building/ }));
    expect(useProjectStore.getState().project.buildings).toHaveLength(0);

    // Hub selection
    useEditorStore.getState().selectKind('hub', 'hub-1', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('Hub Properties')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Hub type/), { target: { value: 'market-hub' } });
    expect(useProjectStore.getState().project.hubs![0].hubType).toBe('market-hub');
    fireEvent.click(screen.getByRole('button', { name: /Delete Hub/ }));
    expect(useProjectStore.getState().project.hubs).toHaveLength(0);

    // Stronghold selection
    useEditorStore.getState().selectKind('stronghold', 'sh-1', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('Stronghold Properties')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Defense level/), { target: { value: '7' } });
    expect(useProjectStore.getState().project.strongholds![0].defenseLevel).toBe(7);
    fireEvent.click(screen.getByRole('button', { name: /Delete Stronghold/ }));
    expect(useProjectStore.getState().project.strongholds).toHaveLength(0);

    // Prop selection
    useEditorStore.getState().selectKind('prop', 'pp-1', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('Prop Placement')).toBeInTheDocument();
    expect(screen.getByText('Wooden Crate')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Switch to Prop Tool/ }));
    expect(useEditorStore.getState().activeTool).toBe('prop-place');
    fireEvent.click(screen.getByRole('button', { name: /Inspect parent zone/ }));
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-1']);

    // Tile selection
    useEditorStore.getState().selectKind('tile', 'tile-1', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('Tile Placement')).toBeInTheDocument();
    expect(screen.getByText('Tile: cobble')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Switch to Tiles Tool/ }));
    expect(useEditorStore.getState().activeTool).toBe('tile-paint');

    // Missing/deleted target message
    useEditorStore.getState().selectKind('market', 'mkt-missing', false);
    rerender(<ExtendedSelectionInspector />);
    expect(screen.getByText('This market node was deleted.')).toBeInTheDocument();
  });
});

describe('PlayerTemplatePanel UI', () => {
  it('creates a player template and edits identity, stats, inventory, and equipment', () => {
    render(<PlayerTemplatePanel />);
    expect(screen.getByText('Player Template')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Create Player Template' }));
    expect(useProjectStore.getState().project.playerTemplate).toBeDefined();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Wayfarer' } });
    fireEvent.change(screen.getByLabelText(/^Tags/), { target: { value: 'hero, mortal' } });
    fireEvent.blur(screen.getByLabelText(/^Tags/));
    fireEvent.change(screen.getByLabelText(/Default Archetype/), { target: { value: 'arch-warden' } });
    fireEvent.change(screen.getByLabelText(/Default Background/), { target: { value: 'bg-scout' } });

    // Add a base stat via KeyValueEditor.
    fireEvent.change(screen.getByLabelText('New key (e.g. charisma)'), { target: { value: 'charisma' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add key (e.g. charisma)' }));
    fireEvent.change(screen.getByLabelText('charisma value'), { target: { value: '14' } });

    // Toggle inventory item.
    fireEvent.click(screen.getByLabelText('Steel Blade'));

    // Add equipment slot and equip item.
    fireEvent.change(screen.getByLabelText('New equipment slot name'), { target: { value: 'weapon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add equipment slot' }));
    fireEvent.change(screen.getByLabelText('Equipped item for weapon'), { target: { value: 'item-blade' } });

    const pt = useProjectStore.getState().project.playerTemplate!;
    expect(pt.name).toBe('Wayfarer');
    expect(pt.tags).toEqual(['hero', 'mortal']);
    expect(pt.defaultArchetypeId).toBe('arch-warden');
    expect(pt.defaultBackgroundId).toBe('bg-scout');
    expect(pt.baseStats.charisma).toBe(14);
    expect(pt.startingInventory).toEqual(['item-blade']);
    expect(pt.startingEquipment.weapon).toBe('item-blade');

    // Remove stat and equipment slot.
    fireEvent.click(screen.getByRole('button', { name: 'Remove charisma' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove weapon' }));
    expect(useProjectStore.getState().project.playerTemplate!.baseStats.charisma).toBeUndefined();
    expect(useProjectStore.getState().project.playerTemplate!.startingEquipment.weapon).toBeUndefined();
  });
});

describe('ProgressionPanel UI', () => {
  it('creates starter tree, edits nodes and effects, and navigates dialogue cross-links', () => {
    const project = makeRichProject();
    project.dialogues = [
      {
        id: 'dlg-train',
        speakers: ['npc-trainer'],
        entryNodeId: 'n1',
        nodes: {
          n1: {
            id: 'n1',
            speaker: 'npc-trainer',
            text: 'Learn the strike.',
            effects: [{ type: 'grant-verb', params: { verb: 'power-strike' } }],
          },
        },
      },
    ];
    resetStores(project);

    render(<ProgressionPanel />);
    expect(screen.getByText('Progression Trees')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Starter Tree (Combat Basics)' }));
    expect(useProjectStore.getState().project.progressionTrees).toHaveLength(1);

    // Cross-link badge should point to Captain Orin.
    const crossLink = screen.getByTestId('cross-link-power-strike');
    expect(crossLink).toHaveTextContent('used by 1 entity');
    fireEvent.click(crossLink);
    expect(useEditorStore.getState().selection.entities).toEqual(['npc-trainer']);

    // Edit tree settings.
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Swordsmanship' } });
    fireEvent.change(screen.getByLabelText(/^Currency/), { target: { value: 'sp' } });
    expect(useProjectStore.getState().project.progressionTrees[0].name).toBe('Swordsmanship');

    // Open node editor for Power Strike and edit cost + effects.
    fireEvent.click(screen.getByRole('button', { name: /Power Strike/ }));
    fireEvent.change(screen.getByLabelText(/^Cost/), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: '+ effect' }));
    fireEvent.change(screen.getByLabelText('Progression effect 2 type'), { target: { value: 'grant-tag' } });
    fireEvent.change(screen.getByLabelText('Progression effect 2 target'), { target: { value: 'actor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    const updatedNode = useProjectStore.getState().project.progressionTrees[0].nodes[0];
    expect(updatedNode.cost).toBe(5);
    expect(updatedNode.effects).toHaveLength(2);

    // Add and delete a node, then delete tree.
    fireEvent.click(screen.getByRole('button', { name: '+ Add Node' }));
    expect(useProjectStore.getState().project.progressionTrees[0].nodes).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(useProjectStore.getState().project.progressionTrees[0].nodes).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Tree' }));
    expect(useProjectStore.getState().project.progressionTrees).toHaveLength(0);
  });
});

describe('AssetPanel UI', () => {
  it('authors asset packs and assets, validates inline paths, filters, and groups by pack', () => {
    render(<AssetPanel />);
    expect(screen.getByText('No assets yet')).toBeInTheDocument();

    // Add pack and edit fields.
    fireEvent.click(screen.getByRole('button', { name: '+ Add Pack' }));
    expect(useProjectStore.getState().project.assetPacks).toHaveLength(1);
    const packId = useProjectStore.getState().project.assetPacks[0].id;
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: 'Town Art Pack' } });
    fireEvent.change(screen.getByLabelText(/^Theme/), { target: { value: 'medieval' } });

    // Add asset and edit fields.
    fireEvent.click(screen.getAllByRole('button', { name: '+ Add Asset' })[0]);
    expect(useProjectStore.getState().project.assets).toHaveLength(1);
    const assetId = useProjectStore.getState().project.assets[0].id;

    // Expanded asset card inputs (collapse pack first so inputs are unique).
    fireEvent.click(screen.getByRole('button', { name: /Town Art Pack/, expanded: true }));

    // Trigger generic name advisory ("image 1").
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: 'image 1' } });
    expect(screen.getByText(/name/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: 'market-bg-01' } });
    fireEvent.change(screen.getByLabelText(/^Kind/), { target: { value: 'background' } });
    fireEvent.change(screen.getByLabelText(/^Path/), { target: { value: 'assets/market.png' } });
    fireEvent.change(screen.getByLabelText(/^Pack/), { target: { value: packId } });
    fireEvent.change(screen.getByTestId('wf-asset-provenance-source'), { target: { value: 'hand-drawn' } });
    fireEvent.change(screen.getByTestId('wf-asset-provenance-license'), { target: { value: 'CC-BY-4.0' } });

    // Reject oversized inline data: URL with visible alert while preserving the prior valid path.
    const oversizedDataUrl = `data:image/png;base64,${'A'.repeat(3 * 1024 * 1024)}`;
    fireEvent.change(screen.getByLabelText(/^Path/), { target: { value: oversizedDataUrl } });
    expect(screen.getByTestId('wf-asset-path-alert')).toBeInTheDocument();

    const asset = useProjectStore.getState().project.assets[0];
    expect(asset.label).toBe('market-bg-01');
    expect(asset.path).toBe('assets/market.png');
    expect(asset.packId).toBe(packId);
    expect(asset.provenance).toMatchObject({ source: 'hand-drawn', license: 'CC-BY-4.0' });

    // Exercise group-by-pack toggle, kind filter, and search.
    fireEvent.click(screen.getByLabelText(/Group/));
    expect(screen.getByText('Town Art Pack (1)')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search assets'), { target: { value: 'nonexistent' } });
    expect(screen.getByText('No matching assets')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search assets'), { target: { value: '' } });

    // Delete asset and pack.
    fireEvent.click(screen.getByRole('button', { name: 'Delete asset market-bg-01' }));
    expect(useProjectStore.getState().project.assets.find((a) => a.id === assetId)).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Delete pack Town Art Pack' }));
    expect(useProjectStore.getState().project.assetPacks).toHaveLength(0);
  });
});

describe('DependencyPanel UI', () => {
  it('shows clean state, then scans, navigates, relinks, and batch-repairs dependency issues', () => {
    const { rerender } = render(<DependencyPanel />);
    expect(screen.getByText('No dependency issues found.')).toBeInTheDocument();

    // Seed a broken zone background ref, a mismatched entity portrait ref, and an orphan background asset.
    const brokenProject = makeRichProject();
    brokenProject.assets = [
      { id: 'bg-valid', kind: 'background', label: 'Valid BG', path: 'bg.png', tags: [] },
      { id: 'portrait-valid', kind: 'portrait', label: 'Orin Portrait', path: 'orin.png', tags: [] },
      { id: 'icon-orphan', kind: 'icon', label: 'Unused Icon', path: 'unused.png', tags: [] },
    ];
    brokenProject.zones[0].backgroundId = 'bg-missing';
    brokenProject.entityPlacements[0].portraitId = 'bg-valid'; // wrong kind (background instead of portrait)
    resetStores(brokenProject);
    rerender(<DependencyPanel />);

    expect(screen.getByText(/1 broken/)).toBeInTheDocument();
    expect(screen.getByText(/1 mismatched/)).toBeInTheDocument();
    expect(screen.getByText(/2 orphaned/)).toBeInTheDocument();

    // Clicking source label navigates to the zone.
    fireEvent.click(screen.getByRole('button', { name: 'Market Ward' }));
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-1']);

    // Open Relink picker on the broken zone background and relink to Valid BG.
    const relinkButtons = screen.getAllByRole('button', { name: 'Relink...' });
    fireEvent.click(relinkButtons[0]);
    fireEvent.click(screen.getByRole('button', { name: /Valid BG/ }));
    expect(useProjectStore.getState().project.zones[0].backgroundId).toBe('bg-valid');

    // Re-seed another broken ref and run batch clear + batch remove orphans.
    useProjectStore.getState().updateZone('zone-1', { tilesetId: 'tileset-missing' });
    rerender(<DependencyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all broken refs' }));
    expect(useProjectStore.getState().project.zones[0].tilesetId).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Remove all orphans' }));
    expect(useProjectStore.getState().project.assets.find((a) => a.id === 'icon-orphan')).toBeUndefined();
  });
});
