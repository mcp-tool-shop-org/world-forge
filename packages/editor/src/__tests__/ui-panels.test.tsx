import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useModalStore } from '../store/modal-store.js';
import {
  ErrorBoundary,
  ScopedErrorBoundary,
  buildEmergencyProjectBackup,
  describeProjectPreservationStatus,
} from '../ErrorBoundary.js';
import { DiffPanel } from '../panels/DiffPanel.js';
import { EconomyPanel } from '../panels/EconomyPanel.js';
import { TransitionProperties } from '../panels/TransitionProperties.js';
import { TownStructuresPanel } from '../panels/TownStructuresPanel.js';
import { StrataPanel } from '../panels/StrataPanel.js';
import { HazardLibraryPanel } from '../panels/HazardLibraryPanel.js';
import { LootTablePanel } from '../panels/LootTablePanel.js';

function makeTestProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: 'ui-test-world',
    name: 'UI Test World',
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
        gridX: 8,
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
    entityPlacements: [
      {
        entityId: 'npc-merchant',
        name: 'Mira the Broker',
        zoneId: 'zone-alpha',
        role: 'npc',
        gridX: 2,
        gridY: 2,
      },
    ],
    itemPlacements: [
      {
        itemId: 'item-lantern',
        name: 'Brass Lantern',
        zoneId: 'zone-alpha',
        gridX: 3,
        gridY: 2,
        hidden: false,
      },
    ],
    spawnPoints: [
      {
        id: 'sp-start',
        zoneId: 'zone-alpha',
        gridX: 1,
        gridY: 1,
        isDefault: true,
      },
    ],
  };
}

function resetStores(project: WorldProject = makeTestProject()) {
  localStorage.clear();
  useProjectStore.getState().loadProject(project);
  useEditorStore.getState().clearSelection();
  useEditorStore.setState({ importSnapshot: null });
  useEditorStore.getState().setFocusTarget(null);
  useModalStore.getState().closeModal();
}

beforeEach(() => {
  resetStores();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ErrorBoundary and ScopedErrorBoundary UI', () => {
  function Boom({ shouldThrow }: { shouldThrow: boolean }) {
    if (shouldThrow) throw new Error('Simulated panel crash');
    return <div data-testid="healthy-child">All clear</div>;
  }

  it('renders healthy children and catches errors in panel variant with retry and dismiss', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onDismiss = vi.fn();

    const { rerender } = render(
      <ErrorBoundary variant="panel" surfaceName="Inspector" resetKey="tab-a" onDismiss={onDismiss}>
        <Boom shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId('healthy-child')).toHaveTextContent('All clear');

    rerender(
      <ErrorBoundary variant="panel" surfaceName="Inspector" resetKey="tab-a" onDismiss={onDismiss}>
        <Boom shouldThrow />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId('wf-scoped-error-boundary')).toBeInTheDocument();
    expect(screen.getByText('Inspector encountered an error')).toBeInTheDocument();
    expect(screen.getByText('Simulated panel crash')).toBeInTheDocument();

    // Changing resetKey clears the boundary error automatically.
    rerender(
      <ErrorBoundary variant="panel" surfaceName="Inspector" resetKey="tab-b" onDismiss={onDismiss}>
        <Boom shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId('healthy-child')).toBeInTheDocument();

    // Trigger again and click Close -> invokes onDismiss.
    rerender(
      <ErrorBoundary variant="panel" surfaceName="Inspector" resetKey="tab-c" onDismiss={onDismiss}>
        <Boom shouldThrow />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('handles fullscreen crash reporting, backup download, and clipboard fallback', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-backup');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <Boom shouldThrow />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByTestId('error-details-pre')).toHaveTextContent('Simulated panel crash');

    // Download emergency project backup + error.json.
    fireEvent.click(screen.getByTestId('error-download-backup'));
    fireEvent.click(screen.getByTestId('error-download-details'));
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(revokeUrl).not.toThrow;

    // Mock clipboard write success.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    fireEvent.click(screen.getByTestId('error-copy-details'));
    expect(await screen.findByText('Copied!')).toBeInTheDocument();

    // Mock clipboard rejection -> shows fallback text.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    fireEvent.click(screen.getByTestId('error-copy-details'));
    expect(await screen.findByText('Copy failed — select the text below')).toBeInTheDocument();

    // Helper coverage for preservation status and emergency backup.
    expect(describeProjectPreservationStatus()).toContain('local storage');
    const backup = buildEmergencyProjectBackup();
    expect(backup?.filename).toBe('ui-test-world-backup.json');
    expect(backup?.json).toContain('Alpha Square');
  });

  it('mounts ScopedErrorBoundary as a React error boundary', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ScopedErrorBoundary variant="panel" surfaceName="Canvas">
        <Boom shouldThrow />
      </ScopedErrorBoundary>,
    );
    expect(screen.getByText('Canvas encountered an error')).toBeInTheDocument();
  });
});

describe('DiffPanel UI', () => {
  it('shows empty state when no snapshot exists and opens import modal on CTA click', () => {
    render(<DiffPanel />);
    expect(screen.getByText('No change tracking')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Import' }));
    expect(useModalStore.getState().activeModal).toBe('import');
  });

  it('renders clean diff and semantic field changes with collapsible domain groups', () => {
    const initial = makeTestProject();
    useEditorStore.getState().setImportSnapshot(structuredClone(initial));

    const { rerender } = render(<DiffPanel />);
    expect(screen.getByText('No changes since import.')).toBeInTheDocument();

    // Modify a zone name and add a new zone.
    useProjectStore.getState().updateZone('zone-alpha', { name: 'Sunlit Square' });
    rerender(<DiffPanel />);

    expect(screen.getByText('1 modified')).toBeInTheDocument();
    expect(screen.getByText('Alpha Square')).toBeInTheDocument();
    expect(screen.getByText('Sunlit Square')).toBeInTheDocument();

    const zonesToggle = screen.getByRole('button', { name: /Zones/ });
    expect(zonesToggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(zonesToggle);
    expect(zonesToggle).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('EconomyPanel & TransitionProperties UI', () => {
  it('returns null without a selected zone and edits markets, crafting stations, and transitions when selected', () => {
    const { container, rerender } = render(<EconomyPanel />);
    expect(container.firstChild).toBeNull();

    useEditorStore.getState().selectZone('zone-alpha', false);
    rerender(<EconomyPanel />);
    expect(screen.getByTestId('wf-economy-panel')).toBeInTheDocument();
    expect(screen.getByText('No markets')).toBeInTheDocument();

    // Add and edit a market node.
    fireEvent.click(screen.getByRole('button', { name: '+ Add market' }));
    expect(useProjectStore.getState().project.marketNodes).toHaveLength(1);

    fireEvent.change(screen.getByLabelText(/Supply categories/), { target: { value: 'spices, silk' } });
    fireEvent.blur(screen.getByLabelText(/Supply categories/));
    fireEvent.change(screen.getByLabelText(/Price modifier/), { target: { value: '1.5' } });
    fireEvent.click(screen.getByLabelText(/Contraband available/));
    fireEvent.change(screen.getByLabelText(/Merchant entity/), { target: { value: 'npc-merchant' } });

    const market = useProjectStore.getState().project.marketNodes[0];
    expect(market.supplyCategories).toEqual(['spices', 'silk']);
    expect(market.priceModifier).toBe(1.5);
    expect(market.contrabandAvailable).toBe(true);
    expect(market.merchantEntityId).toBe('npc-merchant');

    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Remove market ${market.id}`) }));
    expect(useProjectStore.getState().project.marketNodes).toHaveLength(0);

    // Add and edit a crafting station.
    fireEvent.click(screen.getByRole('button', { name: '+ Add crafting station' }));
    expect(useProjectStore.getState().project.craftingStations).toHaveLength(1);

    fireEvent.change(screen.getByLabelText(/Station type/), { target: { value: 'forge' } });
    fireEvent.change(screen.getByLabelText(/Recipes/), { target: { value: 'iron-sword, shield' } });
    fireEvent.blur(screen.getByLabelText(/Recipes/));
    const station = useProjectStore.getState().project.craftingStations[0];
    expect(station.stationType).toBe('forge');
    expect(station.availableRecipes).toEqual(['iron-sword', 'shield']);

    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Remove crafting station ${station.id}`) }));
    expect(useProjectStore.getState().project.craftingStations).toHaveLength(0);

    // EconomyPanel also mounts TransitionProperties; exercise adding, editing, and removing a transition.
    expect(screen.getByTestId('wf-transition-properties')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wf-add-transition'));
    expect(useProjectStore.getState().project.transitions).toHaveLength(1);

    fireEvent.change(screen.getByTestId('wf-transition-type'), { target: { value: 'warp' } });
    fireEvent.change(screen.getByLabelText(/^Target zone/), { target: { value: 'zone-beta' } });
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: 'Vault Portal' } });
    fireEvent.change(screen.getByLabelText(/^Animation/), { target: { value: 'shimmer' } });
    fireEvent.change(screen.getByLabelText(/Duration/), { target: { value: '1.2' } });
    fireEvent.change(screen.getByLabelText(/Tags/), { target: { value: 'magic, fast' } });
    fireEvent.blur(screen.getByLabelText(/Tags/));

    const tr = useProjectStore.getState().project.transitions![0];
    expect(tr.type).toBe('warp');
    expect(tr.targetZoneId).toBe('zone-beta');
    expect(tr.label).toBe('Vault Portal');
    expect(tr.animation).toBe('shimmer');
    expect(tr.durationSeconds).toBe(1.2);
    expect(tr.tags).toEqual(['magic', 'fast']);

    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Remove transition ${tr.id}`) }));
    expect(useProjectStore.getState().project.transitions).toHaveLength(0);
  });

  it('TransitionProperties renders null when no zone is selected', () => {
    const { container } = render(<TransitionProperties />);
    expect(container.firstChild).toBeNull();
  });
});

describe('TownStructuresPanel UI', () => {
  it('authors buildings, hubs, and strongholds for the selected zone', () => {
    const { container, rerender } = render(<TownStructuresPanel />);
    expect(container.firstChild).toBeNull();

    useEditorStore.getState().selectZone('zone-alpha', false);
    rerender(<TownStructuresPanel />);
    expect(screen.getByTestId('wf-town-structures-panel')).toBeInTheDocument();
    expect(screen.getByText('No town structures')).toBeInTheDocument();

    // Building lifecycle.
    fireEvent.click(screen.getByRole('button', { name: '+ Add building' }));
    expect(useProjectStore.getState().project.buildings).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Guild Hall' } });
    fireEvent.change(screen.getByLabelText(/Building type/), { target: { value: 'guild' } });
    fireEvent.change(screen.getByLabelText(/Interior zone id/), { target: { value: 'zone-beta' } });
    expect(useProjectStore.getState().project.buildings![0].name).toBe('Guild Hall');
    expect(useProjectStore.getState().project.buildings![0].interiorZoneId).toBe('zone-beta');
    fireEvent.click(screen.getByRole('button', { name: /Remove building/ }));
    expect(useProjectStore.getState().project.buildings).toHaveLength(0);

    // Hub lifecycle.
    fireEvent.click(screen.getByRole('button', { name: '+ Add hub' }));
    expect(useProjectStore.getState().project.hubs).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(/Hub type/), { target: { value: 'crossroads' } });
    fireEvent.change(screen.getByLabelText(/Service types/), { target: { value: 'inn, bank' } });
    fireEvent.blur(screen.getByLabelText(/Service types/));
    expect(useProjectStore.getState().project.hubs![0].serviceTypes).toEqual(['inn', 'bank']);
    fireEvent.click(screen.getByRole('button', { name: /Remove hub/ }));
    expect(useProjectStore.getState().project.hubs).toHaveLength(0);

    // Stronghold lifecycle.
    fireEvent.click(screen.getByRole('button', { name: '+ Add stronghold' }));
    expect(useProjectStore.getState().project.strongholds).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(/Faction id/), { target: { value: 'iron-watch' } });
    fireEvent.change(screen.getByLabelText(/Defense level/), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/Garrison entity ids/), { target: { value: 'npc-merchant' } });
    fireEvent.blur(screen.getByLabelText(/Garrison entity ids/));
    expect(useProjectStore.getState().project.strongholds![0].defenseLevel).toBe(4);
    expect(useProjectStore.getState().project.strongholds![0].garrisonEntityIds).toEqual(['npc-merchant']);
    fireEvent.click(screen.getByRole('button', { name: /Remove stronghold/ }));
    expect(useProjectStore.getState().project.strongholds).toHaveLength(0);
  });
});

describe('StrataPanel UI', () => {
  it('adds vertical strata, toggles z-range, and links two strata', () => {
    render(<StrataPanel />);
    expect(screen.getByTestId('wf-strata-panel')).toBeInTheDocument();
    expect(screen.getByText('No strata')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Add link' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '+ Add stratum' }));
    vi.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 1000);
    fireEvent.click(screen.getByRole('button', { name: '+ Add stratum' }));
    expect(useProjectStore.getState().project.strata).toHaveLength(2);

    // Toggle metric z-range on the first stratum.
    const zCheckboxes = screen.getAllByLabelText(/Metric z-range/);
    fireEvent.click(zCheckboxes[0]);
    expect(useProjectStore.getState().project.strata![0].zRange).toEqual({ floor: 0, ceiling: 10 });
    fireEvent.change(screen.getByLabelText(/^Floor/), { target: { value: '-5' } });
    fireEvent.change(screen.getByLabelText(/^Ceiling/), { target: { value: '15' } });
    expect(useProjectStore.getState().project.strata![0].zRange).toEqual({ floor: -5, ceiling: 15 });

    // Add and edit a stratum link.
    const addLinkBtn = screen.getByRole('button', { name: '+ Add link' });
    expect(addLinkBtn).toBeEnabled();
    fireEvent.click(addLinkBtn);
    expect(useProjectStore.getState().project.stratumLinks).toHaveLength(1);

    fireEvent.change(screen.getByLabelText(/Link type/), { target: { value: 'lift' } });
    fireEvent.click(screen.getByLabelText(/Bidirectional/));
    expect(useProjectStore.getState().project.stratumLinks![0].linkType).toBe('lift');
    expect(useProjectStore.getState().project.stratumLinks![0].bidirectional).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Remove stratum link/ }));
    expect(useProjectStore.getState().project.stratumLinks).toHaveLength(0);
  });
});

describe('HazardLibraryPanel & LootTablePanel UI', () => {
  it('authors typed hazard definitions across all effect kinds and weighted loot tables', () => {
    render(<HazardLibraryPanel />);
    expect(screen.getByTestId('wf-hazard-library-panel')).toBeInTheDocument();
    expect(screen.getByTestId('wf-loot-table-panel')).toBeInTheDocument();

    // Add a hazard via the EmptyState action.
    const addHazardBtns = screen.getAllByRole('button', { name: '+ Add hazard' });
    fireEvent.click(addHazardBtns[0]);
    expect(useProjectStore.getState().project.hazardDefinitions).toHaveLength(1);

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Miasma' } });
    fireEvent.change(screen.getByLabelText(/^Trigger/), { target: { value: 'per-turn' } });
    fireEvent.change(screen.getByLabelText(/^Passable/), { target: { value: 'flying-only' } });
    fireEvent.change(screen.getByTestId('wf-hazard-tags'), { target: { value: 'toxic, gas' } });
    fireEvent.click(screen.getByLabelText(/Blocks vision/));

    // Switch effect kind across damage -> status -> ignite -> instakill.
    const kindSelect = screen.getByLabelText(/effect 1 kind/);
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '12' } });
    expect(useProjectStore.getState().project.hazardDefinitions![0].effects[0]).toMatchObject({ kind: 'damage', amount: 12 });

    fireEvent.change(kindSelect, { target: { value: 'status' } });
    fireEvent.change(screen.getByLabelText(/Status id/), { target: { value: 'blind' } });
    expect(useProjectStore.getState().project.hazardDefinitions![0].effects[0]).toMatchObject({ kind: 'status', statusId: 'blind' });

    fireEvent.change(kindSelect, { target: { value: 'ignite' } });
    fireEvent.change(screen.getByLabelText(/Ignite chance/), { target: { value: '0.75' } });
    expect(useProjectStore.getState().project.hazardDefinitions![0].effects[0]).toMatchObject({ kind: 'ignite', igniteChance: 0.75 });

    fireEvent.change(kindSelect, { target: { value: 'instakill' } });
    expect(screen.getByText('Instantly defeats the occupant.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Add effect' }));
    expect(useProjectStore.getState().project.hazardDefinitions![0].effects).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove hazard effect 2' }));
    expect(useProjectStore.getState().project.hazardDefinitions![0].effects).toHaveLength(1);

    // LootTablePanel lifecycle (mounted inside HazardLibraryPanel).
    fireEvent.click(screen.getByTestId('wf-add-loot-table'));
    expect(useProjectStore.getState().project.lootTables).toHaveLength(1);

    fireEvent.change(screen.getByLabelText(/^Rolls/), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/Item id/), { target: { value: 'item-lantern' } });
    fireEvent.change(screen.getByLabelText(/^Weight/), { target: { value: '2.5' } });
    fireEvent.change(screen.getByLabelText(/^Rarity/), { target: { value: 'rare' } });
    fireEvent.change(screen.getByLabelText(/^Condition/), { target: { value: 'bogus::syntax' } });
    expect(screen.getByText(/unrecognized condition/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Condition/), { target: { value: 'always' } });

    const loot = useProjectStore.getState().project.lootTables![0];
    expect(loot.rolls).toBe(3);
    expect(loot.entries[0]).toMatchObject({ itemId: 'item-lantern', weight: 2.5, rarity: 'rare', condition: 'always' });

    fireEvent.click(screen.getByRole('button', { name: '+ Add entry' }));
    expect(useProjectStore.getState().project.lootTables![0].entries).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove loot entry 2' }));
    expect(useProjectStore.getState().project.lootTables![0].entries).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Remove loot table ${loot.id}`) }));
    expect(useProjectStore.getState().project.lootTables).toHaveLength(0);
  });

  it('LootTablePanel renders standalone empty state cleanly', () => {
    render(<LootTablePanel />);
    expect(screen.getByText('No loot tables')).toBeInTheDocument();
  });
});
