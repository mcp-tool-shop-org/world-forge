// world-inspector-focus.ts — focus preservation helpers for Live World Inspector
// Prevents keyboard focus from dropping to document.body when interactive panels
// re-render via innerHTML or disable/hide active repair buttons.

export interface FocusableEl {
  focus(): void;
  disabled?: boolean;
  hidden?: boolean | string;
  dataset?: Record<string, string | undefined>;
  classList?: { contains(token: string): boolean };
  id?: string;
}

export interface QueryRoot {
  contains(node: unknown): boolean;
  querySelector(selector: string): FocusableEl | null;
}

export type DialogueFocusKind = 'node-pill' | 'choice' | 'reset' | 'other';

export interface DialogueFocusSnapshot {
  hadFocus: boolean;
  kind: DialogueFocusKind;
}

/** Capture which zone chip currently holds focus before `chipList.innerHTML` is replaced. */
export function captureZoneChipFocus(
  chipList: QueryRoot,
  activeElement: FocusableEl | null | undefined,
): string | null {
  if (!activeElement || !chipList.contains(activeElement)) return null;
  return activeElement.dataset?.zoneChip ?? null;
}

/** Restore focus to the matching zone chip (or fallback to selected/first chip) after re-render. */
export function restoreZoneChipFocus(
  chipList: QueryRoot,
  capturedZoneId: string | null,
  selectedZoneId: string,
): FocusableEl | null {
  if (!capturedZoneId) return null;
  const target =
    chipList.querySelector(`[data-zone-chip="${escapeAttrValue(capturedZoneId)}"]`)
    ?? chipList.querySelector(`[data-zone-chip="${escapeAttrValue(selectedZoneId)}"]`)
    ?? chipList.querySelector('[data-zone-chip]');
  if (target) target.focus();
  return target;
}

/** Capture dialogue control focus before `dialogueHost.innerHTML` is replaced. */
export function captureDialogueFocus(
  dialogueHost: QueryRoot,
  activeElement: FocusableEl | null | undefined,
): DialogueFocusSnapshot {
  if (!activeElement || !dialogueHost.contains(activeElement)) {
    return { hadFocus: false, kind: 'other' };
  }
  if (activeElement.classList?.contains('wf-node-pill')) {
    return { hadFocus: true, kind: 'node-pill' };
  }
  if (activeElement.classList?.contains('wf-dialogue-choice')) {
    return { hadFocus: true, kind: 'choice' };
  }
  if (activeElement.classList?.contains('wf-reset-dlg-btn')) {
    return { hadFocus: true, kind: 'reset' };
  }
  return { hadFocus: true, kind: 'other' };
}

/** Restore focus to a surviving dialogue control (or the dialogue tabpanel) after re-render. */
export function restoreDialogueFocus(
  dialogueHost: QueryRoot,
  snapshot: DialogueFocusSnapshot,
  activeNodeId: string,
  panelFallback: FocusableEl | null,
): FocusableEl | null {
  if (!snapshot.hadFocus) return null;
  let target: FocusableEl | null = null;
  if (snapshot.kind === 'node-pill') {
    target =
      dialogueHost.querySelector(`.wf-node-pill[data-next-node="${escapeAttrValue(activeNodeId)}"]`)
      ?? dialogueHost.querySelector('.wf-node-pill');
  } else {
    target =
      dialogueHost.querySelector('.wf-dialogue-choice')
      ?? dialogueHost.querySelector('.wf-reset-dlg-btn')
      ?? dialogueHost.querySelector('.wf-node-pill');
  }
  const resolved = target ?? panelFallback;
  if (resolved) resolved.focus();
  return resolved;
}

export interface FaultRepairFocusTargets {
  copyExportBtn: FocusableEl | null;
  activeEngineTab: FocusableEl | null;
  firstFaultBtn: FocusableEl | null;
  activeMainTab: FocusableEl | null;
}

/**
 * Determine and focus a surviving enabled control when a fault-repair button
 * (`#wf-quick-fix-btn`, `#wf-banner-fix-btn`, or `#wf-export-fix-btn`) is
 * about to be disabled, hidden, or removed from the DOM.
 */
export function restoreFaultRepairFocus(
  triggerId: string | undefined,
  targets: FaultRepairFocusTargets,
): FocusableEl | null {
  const isAvailable = (el: FocusableEl | null): el is FocusableEl =>
    Boolean(el && !el.disabled && !el.hidden);

  let candidates: Array<FocusableEl | null>;
  if (triggerId === 'wf-export-fix-btn') {
    candidates = [targets.copyExportBtn, targets.activeEngineTab, targets.activeMainTab, targets.firstFaultBtn];
  } else if (triggerId === 'wf-quick-fix-btn' || triggerId === 'wf-banner-fix-btn') {
    candidates = [targets.firstFaultBtn, targets.activeMainTab];
  } else {
    return null;
  }

  for (const candidate of candidates) {
    if (isAvailable(candidate)) {
      candidate.focus();
      return candidate;
    }
  }
  return null;
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
