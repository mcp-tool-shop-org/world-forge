import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  esbuild: {
    tsconfigRaw: '{}',
  },
  test: {
    // F-005 / F-d517b17e / d8c38fcf: split Node unit/dogfood tests, happy-dom
    // React Testing Library UI tests, and site World Inspector unit tests into
    // explicit Vitest projects. The Node project stays first so
    // dogfood/__tests__/vitest-include-floor.test.ts continues to guard
    // `packages/*/src/**/*.test.ts` and `dogfood/**/*.test.ts`.
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['packages/*/src/**/*.test.ts', 'dogfood/**/*.test.ts'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'editor-ui',
          environment: 'happy-dom',
          include: ['packages/editor/src/**/*.test.tsx'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
      {
        esbuild: {
          tsconfigRaw: {
            compilerOptions: {
              target: 'ES2022',
              module: 'ESNext',
              moduleResolution: 'bundler',
            },
          },
        },
        resolve: {
          alias: {
            [resolve(__dirname, 'packages/export-unreal/dist/signing.js')]: resolve(__dirname, 'site/src/stubs/signing.ts'),
          },
        },
        test: {
          name: 'site',
          environment: 'node',
          include: ['site/src/**/*.test.ts'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
    ],
    coverage: {
      thresholds: {
        lines: 80,
        statements: 79,
        branches: 71,
        functions: 71,
        'packages/editor/src/**': {
          lines: 72,
          statements: 70,
          branches: 62,
          functions: 65,
        },
        'packages/schema/src/**': {
          lines: 89,
          statements: 88,
          branches: 82,
          functions: 84,
        },
        'packages/export-ai-rpg/src/**': {
          lines: 88,
          statements: 88,
          branches: 73,
          functions: 82,
        },
        'packages/export-godot/src/**': {
          lines: 90,
          statements: 90,
          branches: 80,
          functions: 85,
        },
        'packages/export-unreal/src/**': {
          lines: 80,
          statements: 80,
          branches: 72,
          functions: 77,
        },
        'packages/mcp/src/**': {
          lines: 82,
          statements: 80,
          branches: 70,
          functions: 82,
        },
        'packages/renderer-2d/src/**': {
          lines: 93,
          statements: 91,
          branches: 82,
          functions: 92,
        },
      },
    },
  },
});
