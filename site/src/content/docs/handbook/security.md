---
title: Security
description: Security model and threat boundaries
sidebar:
  order: 11
---

World Forge is a local-only authoring tool with a minimal threat surface.

## Data Touched

- **Project and bundle files** on local disk (user-opened or exported `.json`, `.wfproject.json`, `.wfkit.json`, and engine content packs)
- **Browser `localStorage` (same-origin, client-side only)** — retains crash-recovery auto-save snapshots (`wf-autosave`, `wf-autosave-history`, cleared after a confirmed **Save**), custom starter kits/templates/presets (`world-forge-kits`, `world-forge-templates`, `world-forge-presets`), Speed Panel pins/recents/groups/macros/options (`wf.speedPanel.v2`, `wf.speedPanel.options.v1`), recent `Ctrl+K` searches (`wf-recent-searches`), hidden canvas object IDs (`wf-hidden-ids`), and UI preferences (`wf-theme`, `wf-show-elevation`) until removed by the user or browser site-data reset
- **In-session File System Access handles** — in Chromium browsers supporting `showSaveFilePicker`, the user-chosen save handle is held in tab memory only so `Ctrl+S` can overwrite the selected file during that session (never persisted or transmitted, and released on tab reload or close)
- **Local dev server** (Vite on `localhost:5173` during development)
- **MCP stdio server (`@world-forge/mcp`)** — strictly in-memory JSON-RPC over `stdin`/`stdout`: 7 stateless read-only tools by default (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`), plus 6 opt-in `--workspace` session tools bounded to 16 LRU in-memory workspaces (`openWorldHint: false`); zero filesystem writes, zero shell execution, and zero network access in all modes

## Data NOT Touched

- No telemetry or analytics
- No network requests beyond the local dev server
- No server-side storage
- No user accounts or authentication

## Permissions

- No API keys required
- No secrets or credentials
- No environment variables needed

## Source Code

- No secrets, tokens, or credentials in source
- All dependencies are open source
- MIT licensed

## Reporting Vulnerabilities

If you discover a security issue, please email [64996768+mcp-tool-shop@users.noreply.github.com](mailto:64996768+mcp-tool-shop@users.noreply.github.com).

- Supported versions: 5.x (< 5.0 unsupported)
- Response timeline: see [SECURITY.md](https://github.com/mcp-tool-shop-org/world-forge/blob/main/SECURITY.md) — acknowledge in 48 hours, assess in 7 days, fix in 30 days. Do not keep a second SLA here.
- We will work with you to understand and address the issue before any public disclosure
