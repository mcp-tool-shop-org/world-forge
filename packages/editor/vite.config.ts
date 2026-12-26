import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/') ||
            normalized.includes('/node_modules/zustand/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/packages/schema/')) {
            return 'world-forge-schema';
          }
          if (
            normalized.includes('/packages/export-ai-rpg/') ||
            normalized.includes('/node_modules/@ai-rpg-engine/')
          ) {
            return 'export-ai-rpg';
          }
          if (
            normalized.includes('/packages/editor/src/panels/ObjectListPanel') ||
            normalized.includes('/packages/editor/src/panels/BuildCatalogPanel') ||
            normalized.includes('/packages/editor/src/panels/DialoguePanel') ||
            normalized.includes('/packages/editor/src/panels/ProgressionPanel') ||
            normalized.includes('/packages/editor/src/panels/PlayerTemplatePanel') ||
            normalized.includes('/packages/editor/src/panels/AssetPanel') ||
            normalized.includes('/packages/editor/src/panels/ReviewPanel') ||
            normalized.includes('/packages/editor/src/panels/ChecklistPanel') ||
            normalized.includes('/packages/editor/src/panels/DiffPanel') ||
            normalized.includes('/packages/editor/src/panels/ImportSummaryPanel')
          ) {
            return 'editor-panels';
          }
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      // export-unreal's index re-exports Node-only modules (summary, diff, signing).
      // Point the editor at the core export.ts which has no Node built-in deps.
      '@world-forge/export-unreal': resolve(__dirname, '../export-unreal/dist/export.js'),
      // export-godot is browser-safe — alias to source export.ts via dist.
      '@world-forge/export-godot': resolve(__dirname, '../export-godot/dist/export.js'),
      // export.ts dynamically imports signing.ts which uses node:* — provide safe browser stubs.
      'node:crypto': resolve(__dirname, 'src/stubs/crypto.ts'),
      ...(!process.env.VITEST
        ? {
            'node:fs/promises': resolve(__dirname, 'src/stubs/fs-promises.ts'),
            'node:fs': resolve(__dirname, 'src/stubs/fs.ts'),
            'node:path': resolve(__dirname, 'src/stubs/path.ts'),
          }
        : {}),
    },
  },
});
