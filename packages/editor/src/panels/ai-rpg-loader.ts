// ai-rpg-loader.ts — Lazy-loaded bridge for `@world-forge/export-ai-rpg` runtime helpers.
// Dynamically imported by App.tsx and export-handlers.ts so `@world-forge/export-ai-rpg`
// stays strictly inside async chunks without static-vs-dynamic Rollup warnings (F-6ebabb6c).

export { buildFidelityReport, exportToEngine } from '@world-forge/export-ai-rpg';
