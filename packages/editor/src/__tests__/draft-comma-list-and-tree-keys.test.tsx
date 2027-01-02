import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Canvas } from '../Canvas.js';
import { SpeedPanel } from '../panels/SpeedPanel.js';
import { createEmptyProject, type WorldProject } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import {
  DraftCommaListInput,
  parseCommaList,
  formatCommaList,
  commaListsEqual,
} from '../panels/shared.js';
import { HazardLibraryPanel } from '../panels/HazardLibraryPanel.js';
import { ZoneProperties } from '../panels/ZoneProperties.js';
import { ObjectListPanel } from '../panels/ObjectListPanel.js';
import { PresetBrowser } from '../panels/PresetBrowser.js';
import { dispatchHotkey, type HotkeyContext } from '../hotkeys.js';

function makeTestProject(): WorldProject {
  const base = createEmptyProject();
  return {
    ...base,
    id: 'p1-test-world',
    name: 'P1 Test World',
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
        neighbors: [],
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
        neighbors: [],
        exits: [],
        light: 3,
        noise: 4,
        hazards: [],
        interactables: [],
      },
    ],
  };
}

beforeEach(() => {
  useProjectStore.getState().loadProject(makeTestProject());
  useEditorStore.getState().clearSelection();
});

afterEach(() => {
  cleanup();
});

describe('0df563a0: DraftCommaListInput buffers delimiters and commits on blur or Enter', () => {
  it('parses, formats, and compares comma-separated lists accurately', () => {
    expect(parseCommaList(' alpha,  beta , , gamma ')).toEqual(['alpha', 'beta', 'gamma']);
    expect(parseCommaList('   ,  ')).toEqual([]);
    expect(formatCommaList(['alpha', 'beta'])).toBe('alpha, beta');
    expect(formatCommaList(undefined)).toBe('');
    expect(commaListsEqual(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(commaListsEqual(['a', 'b'], ['a', 'c'])).toBe(false);
    expect(commaListsEqual(['a'], ['a', 'b'])).toBe(false);
    expect(commaListsEqual(undefined, [])).toBe(true);
  });

  it('preserves trailing commas and spaces during typing and only commits on blur or Enter when changed', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <DraftCommaListInput
        testId="comma-input"
        value={['alpha']}
        ownerKey="item-1"
        onChange={onChange}
      />,
    );

    const input = screen.getByTestId('comma-input') as HTMLInputElement;
    expect(input.value).toBe('alpha');

    // Typing a trailing comma + space keeps the raw text and does not commit yet
    fireEvent.change(input, { target: { value: 'alpha, ' } });
    expect(input.value).toBe('alpha, ');
    expect(onChange).not.toHaveBeenCalled();

    // Blurring without adding a new item canonicalizes text without calling onChange
    fireEvent.blur(input);
    expect(input.value).toBe('alpha');
    expect(onChange).not.toHaveBeenCalled();

    // Typing a second item and pressing Enter commits once
    fireEvent.change(input, { target: { value: 'alpha, beta' } });
    expect(input.value).toBe('alpha, beta');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(['alpha', 'beta']);

    // External prop update (e.g. parent state or undo) syncs displayed value
    rerender(
      <DraftCommaListInput
        testId="comma-input"
        value={['alpha', 'beta']}
        ownerKey="item-1"
        onChange={onChange}
      />,
    );
    expect(input.value).toBe('alpha, beta');

    // Typing a third item and blurring commits once
    fireEvent.change(input, { target: { value: 'alpha, beta,  gamma ' } });
    expect(input.value).toBe('alpha, beta,  gamma ');
    expect(onChange).toHaveBeenCalledTimes(1);

    fireEvent.blur(input);
    expect(input.value).toBe('alpha, beta, gamma');
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(['alpha', 'beta', 'gamma']);

    // Switching ownerKey resets local draft to the new item's backing value
    fireEvent.change(input, { target: { value: 'unsaved, ' } });
    expect(input.value).toBe('unsaved, ');
    rerender(
      <DraftCommaListInput
        testId="comma-input"
        value={['other']}
        ownerKey="item-2"
        onChange={onChange}
      />,
    );
    expect(input.value).toBe('other');
  });

  it('does not strip delimiters or flood undo history in mounted ZoneProperties and HazardLibraryPanel', () => {
    useEditorStore.getState().selectZone('zone-alpha', false);
    render(<ZoneProperties />);

    const zoneTags = screen.getByLabelText(/Tags \(comma-separated\)/) as HTMLInputElement;
    expect(zoneTags.value).toBe('town');
    expect(useProjectStore.getState().getUndoCount()).toBe(0);

    fireEvent.change(zoneTags, { target: { value: 'town, ' } });
    expect(zoneTags.value).toBe('town, ');
    expect(useProjectStore.getState().getUndoCount()).toBe(0);

    fireEvent.change(zoneTags, { target: { value: 'town, market' } });
    expect(zoneTags.value).toBe('town, market');
    expect(useProjectStore.getState().getUndoCount()).toBe(0);

    fireEvent.blur(zoneTags);
    expect(useProjectStore.getState().project.zones[0].tags).toEqual(['town', 'market']);
    expect(useProjectStore.getState().getUndoCount()).toBe(1);

    cleanup();

    render(<HazardLibraryPanel />);
    const addBtn = screen.getAllByRole('button', { name: '+ Add hazard' })[0];
    fireEvent.click(addBtn);
    const undoBefore = useProjectStore.getState().getUndoCount();

    const hazardTags = screen.getByTestId('wf-hazard-tags') as HTMLInputElement;
    fireEvent.change(hazardTags, { target: { value: 'toxic, ' } });
    expect(hazardTags.value).toBe('toxic, ');
    expect(useProjectStore.getState().getUndoCount()).toBe(undoBefore);

    fireEvent.change(hazardTags, { target: { value: 'toxic, gas' } });
    fireEvent.keyDown(hazardTags, { key: 'Enter', code: 'Enter' });
    expect(useProjectStore.getState().project.hazardDefinitions![0].tags).toEqual(['toxic', 'gas']);
    expect(useProjectStore.getState().getUndoCount()).toBe(undoBefore + 1);
  });
});

describe('1d6077ef: Speed Panel keyboard isolation', () => {
  afterEach(() => {
    useEditorStore.getState().closeSpeedPanel();
  });

  it('keeps dialog and button keystrokes local without cancelling native input', () => {
    const parentKeyDown = vi.fn();
    useEditorStore.getState().openSpeedPanel(80, 90, { type: 'zone', id: 'zone-alpha' });
    render(<div onKeyDown={parentKeyDown}><SpeedPanel /></div>);
    const dialog = screen.getByRole('dialog', { name: 'Speed Panel' });
    const button = screen.getAllByRole('button')[0];
    for (const target of [dialog, button]) {
      target.focus();
      expect(fireEvent.keyDown(target, { key: 'Delete', code: 'Delete' })).toBe(true);
      fireEvent.keyDown(target, { key: 'a', code: 'KeyA', ctrlKey: true });
    }
    expect(fireEvent.keyDown(button, { key: 'Tab', code: 'Tab' })).toBe(false);
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    expect(useEditorStore.getState().showSpeedPanel).toBe(false);
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it('closes on immediate Escape without clearing the underlying selection', () => {
    useEditorStore.getState().selectZone('zone-alpha', false);
    render(<Canvas />);
    act(() => {
      useEditorStore.getState().openSpeedPanel(80, 90, { type: 'zone', id: 'zone-alpha' });
      fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(useEditorStore.getState().showSpeedPanel).toBe(false);
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-alpha']);
  });

  it('guards the live window listener before Canvas re-renders and resumes after close', () => {
    useEditorStore.getState().selectZone('zone-alpha', false);
    render(<Canvas />);
    const original = useProjectStore.getState().project;
    act(() => {
      useEditorStore.getState().openSpeedPanel(80, 90, { type: 'zone', id: 'zone-alpha' });
      fireEvent.keyDown(document.body, { key: 'Delete', code: 'Delete' });
    });
    expect(useProjectStore.getState().project).toBe(original);
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-alpha']);
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    expect(useEditorStore.getState().showSpeedPanel).toBe(false);
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-alpha']);
    fireEvent.keyDown(document.body, { key: 'Delete', code: 'Delete' });
    expect(useProjectStore.getState().project.zones.map(zone => zone.id)).toEqual(['zone-beta']);
  });
});

describe('7ab9ec8f: Canvas context menu keyboard isolation', () => {
  beforeEach(() => {
    useEditorStore.getState().setTool('select');
  });

  it('blocks Delete, Backspace, horizontal arrows, and tool shortcuts while the canvas context menu is open', () => {
    useEditorStore.getState().selectZone('zone-alpha', false);
    const { container } = render(<Canvas />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas).toBeTruthy();

    fireEvent.contextMenu(canvas);
    const menu = screen.getByTestId('wf-context-menu');
    const firstItem = screen.getAllByRole('menuitem')[0];
    const original = useProjectStore.getState().project;

    for (const target of [menu, firstItem, document.body]) {
      if (target instanceof HTMLElement) target.focus();
      fireEvent.keyDown(target, { key: 'Delete', code: 'Delete' });
      fireEvent.keyDown(target, { key: 'Backspace', code: 'Backspace' });
      fireEvent.keyDown(target, { key: 'ArrowLeft', code: 'ArrowLeft' });
      fireEvent.keyDown(target, { key: 'ArrowRight', code: 'ArrowRight' });
      fireEvent.keyDown(target, { key: 'z', code: 'KeyZ' });
      fireEvent.keyDown(target, { key: 'c', code: 'KeyC' });
      fireEvent.keyDown(target, { key: 'e', code: 'KeyE' });
      fireEvent.keyDown(target, { key: 'v', code: 'KeyV' });
      fireEvent.keyDown(target, { key: 'a', code: 'KeyA', ctrlKey: true });
    }

    expect(useProjectStore.getState().project).toBe(original);
    expect(useEditorStore.getState().activeTool).toBe('select');
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-alpha']);
    expect(screen.getByTestId('wf-context-menu')).toBeInTheDocument();
  });

  it('closes on Escape without clearing selection and resumes Delete after close', () => {
    useEditorStore.getState().selectZone('zone-alpha', false);
    const { container } = render(<Canvas />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;

    fireEvent.contextMenu(canvas);
    expect(screen.getByTestId('wf-context-menu')).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByTestId('wf-context-menu')).toBeNull();
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-alpha']);
    expect(useProjectStore.getState().project.zones.map((z) => z.id)).toEqual(['zone-alpha', 'zone-beta']);

    fireEvent.keyDown(document.body, { key: 'Delete', code: 'Delete' });
    expect(useProjectStore.getState().project.zones.map((z) => z.id)).toEqual(['zone-beta']);
  });

  it('guards the live window listener immediately before Canvas re-renders when context menu opens', () => {
    useEditorStore.getState().selectZone('zone-alpha', false);
    const { container } = render(<Canvas />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    const original = useProjectStore.getState().project;

    act(() => {
      fireEvent.contextMenu(canvas);
      fireEvent.keyDown(document.body, { key: 'Delete', code: 'Delete' });
      fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ' });
    });

    expect(useProjectStore.getState().project).toBe(original);
    expect(useEditorStore.getState().activeTool).toBe('select');
    expect(useEditorStore.getState().selection.zones).toEqual(['zone-alpha']);
  });
});

describe('7c9a7a87: ObjectListPanel tree and PresetBrowser tablist stop key leakage to window', () => {
  it('prevents default on tree navigation and activation keys so window hotkey listener ignores them', () => {
    useEditorStore.getState().selectZone('zone-alpha', false);
    const moveSelected = vi.fn();
    const setRightTab = vi.fn();

    const windowListener = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const ctx = {
        selection: useEditorStore.getState().selection,
        selectedConnection: null,
        project: useProjectStore.getState().project,
        showEntities: true,
        showLandmarks: true,
        showSpawns: true,
        activeModal: null,
        showSearch: false,
        clearSelection: vi.fn(),
        selectAll: vi.fn(),
        moveSelected,
        removeSelected: vi.fn(),
        removeConnection: vi.fn(),
        duplicateSelected: vi.fn(),
        copySelection: vi.fn(),
        pasteClipboard: vi.fn(),
        setShowSearch: vi.fn(),
        setRightTab,
        setTool: vi.fn(),
        showSpeedPanel: false,
        closeSpeedPanel: vi.fn(),
      } as unknown as HotkeyContext;
      dispatchHotkey(e, ctx);
    };
    window.addEventListener('keydown', windowListener);

    try {
      render(<ObjectListPanel />);
      const treeItems = screen.getAllByRole('treeitem');
      expect(treeItems.length).toBeGreaterThan(0);

      treeItems[0].focus();
      for (const key of ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End', 'Enter']) {
        const prevented = !fireEvent.keyDown(treeItems[0], { key, code: key });
        expect(prevented, `Expected tree handler to preventDefault on ${key}`).toBe(true);
      }
      expect(moveSelected).not.toHaveBeenCalled();
      expect(setRightTab).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowListener);
    }
  });

  it('prevents default and stops propagation on PresetBrowser tablist Arrow/Home/End keys', () => {
    const parentKeyDown = vi.fn();
    render(
      <div onKeyDown={parentKeyDown}>
        <PresetBrowser />
      </div>,
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBe(3);

    tabs[0].focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      const prevented = !fireEvent.keyDown(tabs[0], { key, code: key });
      expect(prevented, `Expected tablist handler to preventDefault on ${key}`).toBe(true);
    }
    expect(parentKeyDown).not.toHaveBeenCalled();
  });
});
