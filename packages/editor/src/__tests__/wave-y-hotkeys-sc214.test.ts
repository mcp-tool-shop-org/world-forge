import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  dispatchHotkey,
  isSingleCharacterShortcut,
  matchHotkey,
  type HotkeyContext,
} from '../hotkeys.js';
import { useEditorStore, type SelectionSet } from '../store/editor-store.js';

function makeEvent(overrides: Partial<KeyboardEvent> & { code: string }): KeyboardEvent {
  return {
    code: overrides.code,
    key: overrides.key ?? '',
    ctrlKey: overrides.ctrlKey ?? false,
    metaKey: overrides.metaKey ?? false,
    shiftKey: overrides.shiftKey ?? false,
    repeat: overrides.repeat ?? false,
    defaultPrevented: overrides.defaultPrevented ?? false,
    target: overrides.target ?? { tagName: 'DIV' },
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent;
}

const emptySel: SelectionSet = { zones: [], entities: [], landmarks: [], spawns: [], encounters: [] };

function makeCtx(overrides: Partial<HotkeyContext> = {}): HotkeyContext {
  return {
    selection: emptySel,
    selectedConnection: null,
    project: {
      zones: [], entityPlacements: [], landmarks: [], spawnPoints: [], encounterAnchors: [],
    } as unknown as HotkeyContext['project'],
    showEntities: true,
    showLandmarks: true,
    showSpawns: true,
    activeModal: null,
    showSearch: false,
    clearSelection: vi.fn(),
    selectAll: vi.fn(),
    moveSelected: vi.fn(),
    removeSelected: vi.fn(),
    removeConnection: vi.fn(),
    duplicateSelected: vi.fn(() => emptySel),
    copySelection: vi.fn(),
    pasteClipboard: vi.fn(),
    setShowSearch: vi.fn(),
    setRightTab: vi.fn(),
    setTool: vi.fn(),
    showSpeedPanel: false,
    closeSpeedPanel: vi.fn(),
    applyPreset: vi.fn(),
    savePreset: vi.fn(),
    ...overrides,
  };
}

describe('WCAG 2.2 SC 2.1.4 single-key shortcut disable setting (9807e3ff)', () => {
  beforeEach(() => {
    useEditorStore.getState().setSingleKeyShortcutsEnabled(true);
  });

  it('classifies character-only shortcuts separately from modifier and navigation keys', () => {
    expect(isSingleCharacterShortcut({ key: 'KeyV', action: 'tool-select', label: 'V', description: '' })).toBe(true);
    expect(isSingleCharacterShortcut({ key: 'KeyP', shift: true, action: 'save-preset', label: 'Shift+P', description: '' })).toBe(true);
    expect(isSingleCharacterShortcut({ key: 'KeyK', ctrl: true, action: 'search', label: 'Ctrl+K', description: '' })).toBe(false);
    expect(isSingleCharacterShortcut({ key: 'Escape', action: 'escape', label: 'Esc', description: '' })).toBe(false);
    expect(isSingleCharacterShortcut({ key: 'Delete', action: 'delete', label: 'Del', description: '' })).toBe(false);
    expect(isSingleCharacterShortcut({ key: 'ArrowUp', action: 'nudge-up', label: 'Up', description: '' })).toBe(false);
  });

  it('suppresses character-only shortcuts when singleKeyShortcutsEnabled is false while keeping Ctrl/Cmd and navigation keys', () => {
    expect(matchHotkey(makeEvent({ code: 'KeyV' }), { singleKeyShortcutsEnabled: false })).toBeNull();
    expect(matchHotkey(makeEvent({ code: 'KeyZ' }), { singleKeyShortcutsEnabled: false })).toBeNull();
    expect(matchHotkey(makeEvent({ code: 'KeyP' }), { singleKeyShortcutsEnabled: false })).toBeNull();
    expect(matchHotkey(makeEvent({ code: 'KeyP', shiftKey: true }), { singleKeyShortcutsEnabled: false })).toBeNull();

    expect(matchHotkey(makeEvent({ code: 'KeyK', ctrlKey: true }), { singleKeyShortcutsEnabled: false })).toBe('search');
    expect(matchHotkey(makeEvent({ code: 'Escape' }), { singleKeyShortcutsEnabled: false })).toBe('escape');
    expect(matchHotkey(makeEvent({ code: 'Enter' }), { singleKeyShortcutsEnabled: false })).toBe('open-details');
    expect(matchHotkey(makeEvent({ code: 'Delete' }), { singleKeyShortcutsEnabled: false })).toBe('delete');
  });

  it('does not dispatch single-key tool/preset commands when disabled in HotkeyContext', () => {
    const ctx = makeCtx({ singleKeyShortcutsEnabled: false });

    const vRes = dispatchHotkey(makeEvent({ code: 'KeyV' }), ctx);
    expect(vRes.handled).toBe(false);
    expect(ctx.setTool).not.toHaveBeenCalled();

    const pRes = dispatchHotkey(makeEvent({ code: 'KeyP' }), ctx);
    expect(pRes.handled).toBe(false);
    expect(ctx.applyPreset).not.toHaveBeenCalled();

    const searchRes = dispatchHotkey(makeEvent({ code: 'KeyK', ctrlKey: true }), ctx);
    expect(searchRes.handled).toBe(true);
    expect(ctx.setShowSearch).toHaveBeenCalledWith(true);
  });

  it('updates editor store state when toggling singleKeyShortcutsEnabled', () => {
    useEditorStore.getState().setSingleKeyShortcutsEnabled(false);
    expect(useEditorStore.getState().singleKeyShortcutsEnabled).toBe(false);
    useEditorStore.getState().setSingleKeyShortcutsEnabled(true);
    expect(useEditorStore.getState().singleKeyShortcutsEnabled).toBe(true);
  });
});
