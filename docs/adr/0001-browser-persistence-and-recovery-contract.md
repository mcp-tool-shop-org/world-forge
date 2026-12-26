# ADR 0001: Browser Persistence and Recovery Contract

- **Status:** Accepted
- **Date:** 2026-12-25
- **Scope:** `@world-forge/editor` (`project-store.ts`, `editor-store.ts`, `save-project.ts`, `storage-safety.ts`, `file-load.ts`)

## Context

World Forge Studio runs 100% client-side in the browser (both hosted on GitHub Pages at `/world-forge/app/` and locally via `npx @world-forge/editor`). Browser storage primitives (`localStorage`, `sessionStorage`, File System Access API, and `<a download>` fallbacks) have strict platform limits:

1. **Storage is evictable and quota-bounded:** Browser `localStorage` typically caps around 5 MiB per origin, throws `QuotaExceededError` (or `NS_ERROR_DOM_QUOTA_REACHED`) when full, and can be blocked entirely in hardened privacy modes.
2. **Anchor downloads have no completion receipt:** Clicking a synthesized `<a download>` triggers a browser download prompt or background transfer without notifying JavaScript whether the user saved, canceled, or hit a browser block.
3. **File System Access writes are asynchronous:** A user can mutate the active project while `FileSystemWritableFileStream.write()` / `.close()` is still in flight.
4. **Multiple tabs share origin `localStorage`:** Two open Studio tabs share `wf-autosave` and `wf-autosave-history` unless tab ownership is explicitly tracked and coordinated.

## Decision

World Forge Studio explicitly **does not** claim "loss-proof" browser storage (which no zero-backend browser app can guarantee against OS/browser profile eviction). Instead, Studio enforces the following measurable contract:

> **Zero silent loss, and zero deletion of the last recoverable copy without a confirmed durable save or explicit user discard.**

Concretely:

1. **Explicit Recovery State Machine (`none | recoverable | needs-rescue`):**
   - Valid autosaves enter `recoverable`. Loading a recovered snapshot (`loadProject(p, { recovery: true })`) preserves `dirty: true` and retains `wf-autosave` + `wf-autosave-history` across reloads until a confirmed save or explicit discard.
   - Malformed JSON or broken envelopes enter `needs-rescue` and surface a raw-bytes rescue download/discard banner instead of silently disappearing.
   - A 3-slot `wf-autosave-history` ring buffer is exposed directly in the Studio UI for point-in-time snapshot restoration; history quota failures degrade by trimming/dropping history slots without rolling back the primary `wf-autosave` slot.
2. **Monotonic Revision & Save Truthfulness:**
   - Every project mutation increments a monotonic revision counter.
   - File System Access API writes clear `dirty` and recovery keys **only** when the completed write's captured revision still equals the current store revision.
   - Anchor-download fallbacks report `"Download triggered"` and intentionally keep `dirty: true` and recovery copies intact until confirmed or explicitly cleared.
3. **Cross-Tab Conflict Detection (`sessionStorage` Tab ID + `storage` / `BroadcastChannel`):**
   - Each Studio tab mints a tab-scoped session ID stamped onto autosave metadata.
   - Background tabs do not silently overwrite or clear another tab's newer `wf-autosave` slot; detected cross-tab writes surface a visible conflict banner with explicit user takeover (`takeOverAutoSaveInThisTab`).
4. **Quota & Blocked-Storage Visibility (`storage-safety.ts`):**
   - Cross-realm quota and blocked-storage errors (`QuotaExceededError`, `NS_ERROR_DOM_QUOTA_REACHED`, codes `22` / `1014`, `SecurityError`) never crash UI actions and surface a visible storage warning prompting immediate `.wfproject.json` file export.
5. **Positive-Evidence Load & Workspace-Boundary Reset:**
   - `loadProject()` and `normalizeProjectShape()` reject `{}` and unrelated JSON lacking positive `WorldProject` / bundle discriminants, and all project switches execute a centralized `resetWorkspaceForProjectSwitch()` so stale brush, tile, prop, kit, or conditional sidebar tab state cannot leak across projects.

## Consequences

- Daily-driver authoring remains zero-install and offline-capable while prompting users to save durable `.wfproject.json` files whenever quota pressure, cross-tab contention, or unconfirmed anchor downloads occur.
- If future Studio workflows embed large binary media directly in browser snapshots, snapshot storage can migrate behind the `storage-safety.ts` seam to IndexedDB without relaxing any of the five guarantees above.
