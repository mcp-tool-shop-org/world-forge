// template-manager-tab.ts — Lightweight pending-tab handoff for TemplateManager.
// Kept separate from TemplateManager.tsx so App.tsx and SearchOverlay.tsx can
// request an initial tab without statically pulling TemplateManager into the
// initial entry bundle (F-6ebabb6c).

export type TemplateManagerTab = 'genres' | 'starters' | 'samples' | 'templates';

/** Pending tab applied the next time TemplateManager mounts (Ctrl+K starter-kit). */
let pendingTab: TemplateManagerTab | null = null;

export function requestTemplateManagerTab(tab: TemplateManagerTab): void {
  pendingTab = tab;
}

export function consumePendingTemplateManagerTab(): TemplateManagerTab | null {
  const next = pendingTab;
  pendingTab = null;
  return next;
}
