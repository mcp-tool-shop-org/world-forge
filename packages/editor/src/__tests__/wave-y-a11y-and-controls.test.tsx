import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { EntityProperties } from '../panels/EntityProperties.js';
import { ItemProperties } from '../panels/ItemProperties.js';
import { ToolPalette } from '../panels/ToolPalette.js';
import { OptionsModal } from '../panels/OptionsModal.js';
import { PanelHeader } from '../panels/shared.js';
import { buttonBase, buttonGhost, buttonRemove, closeButton } from '../ui/styles.js';

function makeTwoZoneProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: 'wave-y-test-world',
    name: 'Wave Y Test World',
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
  };
}

describe('Wave Y a11y & non-drag controls (a4971629, d2bce1e7, 9807e3ff)', () => {
  beforeEach(() => {
    useProjectStore.getState().loadProject(makeTwoZoneProject());
    useEditorStore.getState().clearSelection();
    useEditorStore.getState().setTool('select');
    useEditorStore.getState().setSingleKeyShortcutsEnabled(true);
  });

  afterEach(() => {
    cleanup();
  });

  it('provides non-drag GridPosition move controls in EntityProperties (a4971629)', () => {
    useEditorStore.getState().selectEntity('npc-guard', false);
    render(<EntityProperties />);

    const form = screen.getByRole('form', { name: 'Move entity' });
    const inputX = form.querySelector<HTMLInputElement>('input[name="x"]')!;
    const inputY = form.querySelector<HTMLInputElement>('input[name="y"]')!;
    expect(inputX.value).toBe('2');
    expect(inputY.value).toBe('3');

    // Move entity into zone-beta (gridX 10..15, gridY 0..5).
    fireEvent.change(inputX, { target: { value: '12' } });
    fireEvent.change(inputY, { target: { value: '4' } });
    fireEvent.submit(form);

    const moved = useProjectStore.getState().project.entityPlacements.find((e) => e.entityId === 'npc-guard');
    expect(moved?.gridX).toBe(12);
    expect(moved?.gridY).toBe(4);
    expect(moved?.zoneId).toBe('zone-beta');

    // Out-of-zone coordinates must not move the entity.
    fireEvent.change(inputX, { target: { value: '99' } });
    fireEvent.change(inputY, { target: { value: '99' } });
    fireEvent.submit(form);
    const unchanged = useProjectStore.getState().project.entityPlacements.find((e) => e.entityId === 'npc-guard');
    expect(unchanged?.gridX).toBe(12);
    expect(unchanged?.zoneId).toBe('zone-beta');
  });

  it('provides non-drag GridPosition move controls in ItemProperties (a4971629)', () => {
    useEditorStore.getState().selectKind('item', 'item-key', false);
    render(<ItemProperties />);

    const form = screen.getByRole('form', { name: 'Move item' });
    const inputX = form.querySelector<HTMLInputElement>('input[name="x"]')!;
    const inputY = form.querySelector<HTMLInputElement>('input[name="y"]')!;
    expect(inputX.value).toBe('1');
    expect(inputY.value).toBe('1');

    // Move item into zone-beta.
    fireEvent.change(inputX, { target: { value: '11' } });
    fireEvent.change(inputY, { target: { value: '2' } });
    fireEvent.submit(form);

    const moved = useProjectStore.getState().project.itemPlacements.find((i) => i.itemId === 'item-key');
    expect(moved?.gridX).toBe(11);
    expect(moved?.gridY).toBe(2);
    expect(moved?.zoneId).toBe('zone-beta');

    // Out-of-zone coordinates must not move the item.
    fireEvent.change(inputX, { target: { value: '88' } });
    fireEvent.change(inputY, { target: { value: '88' } });
    fireEvent.submit(form);
    const unchanged = useProjectStore.getState().project.itemPlacements.find((i) => i.itemId === 'item-key');
    expect(unchanged?.gridX).toBe(11);
    expect(unchanged?.zoneId).toBe('zone-beta');
  });

  it('renders PanelHeader badge with high-contrast --wf-text-secondary foreground (d2bce1e7)', () => {
    const { container } = render(<PanelHeader title="Items" badge={4} />);
    const badge = Array.from(container.querySelectorAll('span')).find((el) => el.textContent === '4');
    expect(badge).toBeTruthy();
    expect(badge?.style.color).toBe('var(--wf-text-secondary)');
  });

  it('exposes aria-pressed on ToolPalette tool buttons (9807e3ff)', () => {
    useEditorStore.getState().setTool('zone-paint');
    render(<ToolPalette />);

    const pressed = screen.getAllByRole('button', { pressed: true });
    expect(pressed.some((btn) => btn.textContent?.includes('Zone'))).toBe(true);
    const unpressed = screen.getAllByRole('button', { pressed: false });
    expect(unpressed.some((btn) => btn.textContent?.includes('Select'))).toBe(true);
  });

  it('toggles and resets single-key canvas shortcuts in OptionsModal (9807e3ff)', () => {
    render(<OptionsModal onClose={vi.fn()} />);

    const toggle = screen.getByTestId('wf-opt-single-key-shortcuts') as HTMLInputElement;
    expect(toggle.checked).toBe(true);

    fireEvent.click(toggle);
    expect(useEditorStore.getState().singleKeyShortcutsEnabled).toBe(false);

    fireEvent.click(screen.getByTestId('wf-opt-reset'));
    expect(useEditorStore.getState().singleKeyShortcutsEnabled).toBe(true);
  });

  it('enforces >= 24px minimum target size in shared button styles (9807e3ff)', () => {
    for (const style of [buttonBase, buttonGhost, buttonRemove, closeButton]) {
      expect(style.minHeight).toBeGreaterThanOrEqual(24);
      expect(style.minWidth).toBeGreaterThanOrEqual(24);
    }
  });
});
