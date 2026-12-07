import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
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
