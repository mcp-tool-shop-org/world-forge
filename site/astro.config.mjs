// @ts-check
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import tailwindcss from '@tailwindcss/vite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SITE = 'https://mcp-tool-shop-org.github.io';
const BASE = '/world-forge';
const REPO_URL = 'https://github.com/mcp-tool-shop-org/world-forge';
const OG_IMAGE_URL = `${SITE}${BASE}/og-image.jpg`;

// https://astro.build/config
export default defineConfig({
  site: SITE,
  base: BASE,
  trailingSlash: 'always',
  // Starlight 0.41.9 injects `/404` (which reads `src/content/docs/404.md`) and
  // also includes `404` in `/[...slug]`; let `/404` win without warning noise.
  prerenderConflictBehavior: 'ignore',
  integrations: [
    starlight({
      title: 'World Forge',
      description: '2D / 2.5D world authoring studio handbook for Godot 4, AI RPG Engine, and Unreal Engine 5',
      favicon: '/favicon.svg',
      logo: {
        src: './src/assets/logo.png',
        alt: 'World Forge',
        replacesTitle: false,
      },
      components: {
        ThemeProvider: './src/components/starlight/ThemeProvider.astro',
        ThemeSelect: './src/components/starlight/ThemeSelect.astro',
        Search: './src/components/starlight/Search.astro',
        MobileMenuToggle: './src/components/starlight/MobileMenuToggle.astro',
      },
      expressiveCode: {
        themes: ['houston', 'houston'],
      },
      social: [
        { icon: 'github', label: 'GitHub', href: REPO_URL },
      ],
      head: [
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${BASE}/apple-touch-icon.png` } },
        { tag: 'meta', attrs: { property: 'og:image', content: OG_IMAGE_URL } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: OG_IMAGE_URL } },
      ],
      sidebar: [
        { label: '← World Forge Home & Inspector', link: '/' },
        { label: 'Launch Studio (/app/)', link: '/app/' },
        {
          label: 'Handbook',
          items: [{ autogenerate: { directory: 'handbook' } }],
        },
      ],
      customCss: ['./src/styles/starlight-custom.css'],
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        '@world-forge/schema': resolve(__dirname, '../packages/schema/dist/index.js'),
        '@world-forge/export-godot': resolve(__dirname, '../packages/export-godot/dist/export.js'),
        '@world-forge/export-unreal': resolve(__dirname, '../packages/export-unreal/dist/export.js'),
        '@world-forge/export-ai-rpg': resolve(__dirname, '../packages/export-ai-rpg/dist/index.js'),
        [resolve(__dirname, '../packages/export-unreal/dist/signing.js')]: resolve(__dirname, './src/stubs/signing.ts'),
        'node:crypto': resolve(__dirname, './src/stubs/crypto.ts'),
      },
    },
  },
});
