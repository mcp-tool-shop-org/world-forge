import type { SiteConfig } from '@mcptoolshop/site-theme';
// Version is sourced from the root workspace package.json at build time so the
// landing page hero always reflects the current release (see INF-B-001). Do not
// hardcode the version string below — bumping root package.json is sufficient.
import rootPkg from '../../package.json' with { type: 'json' };

const VERSION = rootPkg.version;
const BASE = '/world-forge';
const REPO_URL = 'https://github.com/mcp-tool-shop-org/world-forge';

export const config: SiteConfig = {
  title: 'World Forge',
  description: '2D / 2.5D world authoring studio with peer export lanes for AI RPG Engine, Unreal Engine 5, and Godot 4.',
  logoBadge: 'WF',
  brandName: 'World Forge',
  repoUrl: REPO_URL,
  npmUrl: 'https://www.npmjs.com/package/@world-forge/schema',
  footerText: 'MIT Licensed — built by <a href="https://mcp-tool-shop.github.io/" class="text-muted underline underline-offset-2 hover:text-body">MCP Tool Shop</a>',

  hero: {
    badge: `v${VERSION} — 2D / 2.5D World Authoring Studio`,
    headline: 'World Forge:',
    headlineAccent: 'Author. Validate. Export.',
    description: 'Paint zones and tiles on a 2D canvas, define districts and factions, place entities, author towns (markets, buildings, hubs, strongholds), vertical strata, typed hazards, and party-gated zones — export a complete, engine-verified content pack for <a href="https://github.com/mcp-tool-shop-org/ai-rpg-engine" class="underline underline-offset-2 hover:text-heading">ai-rpg-engine</a>, <a href="https://www.unrealengine.com/" class="underline underline-offset-2 hover:text-heading">Unreal Engine 5</a>, or <a href="https://godotengine.org/" class="underline underline-offset-2 hover:text-heading">Godot 4</a>.',
    primaryCta: { href: `${BASE}/app/`, label: 'Launch Studio in Browser' },
    secondaryCta: { href: `${BASE}/handbook/`, label: 'Read the Handbook' },
    previews: [
      { label: 'Studio (Browser)', code: `https://mcp-tool-shop-org.github.io${BASE}/app/ # zero-install live Studio` },
      { label: 'Studio (npx)', code: 'npx @world-forge/editor # local zero-install launcher (world-forge-editor)' },
      { label: 'MCP Server (stdio)', code: 'npx @world-forge/mcp # pure in-memory MCP stdio server (7 read-only tools)' },
      { label: 'Export (Godot 4)', code: 'npx --package=@world-forge/export-godot world-forge-export-godot my-world.json --out ./GodotPack' },
    ],
  },

  sections: [
    {
      kind: 'features',
      id: 'features',
      title: 'Features',
      subtitle: 'Paint a world. Validate it. Export it to three engines.',
      features: [
        {
          title: 'Zone Painting',
          desc: 'Drag to create zones with snap-to-grid layout, resize handles, multi-select, and object snapping. The canvas is the product.',
        },
        {
          title: 'Dependencies & Validation',
          desc: 'Live validation with 89 structural checks, a cross-reference scanner, and one-click repair. Structural errors block engine export until fixed, while work-in-progress saves (.wfproject.json) always stay available.',
        },
        {
          title: 'Three Export Lanes',
          desc: 'Turnkey Godot 4 playable project (.tscn + project.godot), AI RPG Engine 4.x headless simulation ContentPack, and Unreal Engine 5 2.5D JSON data pack — plus lossless .wfproject.json project bundles.',
        },
        {
          title: '2.5D Authoring',
          desc: 'Author zone elevation ranges, depth-ordered parallax backdrops, and sky presets on the 2D canvas. UE5 exports Z-up centimeter coordinates, Godot 4 layers vertical strata by z_index, and optional isometric/dimetric layout metadata supports custom 2.5D clients.',
        },
        {
          title: 'Godot 4 Playable Scene',
          desc: 'A navigable .tscn: per-zone collision + navmesh, TileMapLayer, town structures, strata, hazards — verified against real Godot 4 headless.',
        },
        {
          title: 'Tiles & Interiors',
          desc: 'Image-backed tilesets with a colored-rect fallback, layers, wall collision, and a prop palette for interiors.',
        },
      ],
    },
    {
      kind: 'data-table',
      id: 'targets',
      title: 'Which Export Target Should I Pick?',
      subtitle: 'Each export lane emits a different runtime artifact — pick the one that matches your engine and project setup.',
      columns: ['Target & Package', 'What World Forge Emits', 'What Your Project Supplies', 'Choose When'],
      rows: [
        [
          'Godot 4 (@world-forge/export-godot)',
          'A turnkey loadable Godot 4 project directory: project.godot, playable world.tscn (StaticBody2D collision, NavigationRegion2D navmesh, Camera2D, TileMapLayer, hazards, vertical strata), world_data/*.tres resources, and player.gd / world_runtime.gd scripts.',
          'Open project.godot in Godot 4.x (File → Open Project) and press Run — add your own combat, dialogue UI, and game loop on top of the generated scene and metadata.',
          'You want an immediately walkable 2D scene in Godot 4 without writing an importer first.',
        ],
        [
          'AI RPG Engine 4.x (@world-forge/export-ai-rpg)',
          'A headless simulation ContentPack + GameManifest (engineVersion >=4.0.0 <5.0.0): zones, districts, entities, items, translated encounters, and build/progression catalogs.',
          'An ai-rpg-engine 4.x host or CLI (plus an optional visual client such as ai-rpg-stage). Visual 2D/2.5D tile layers are ignored; gated-exit connections, sidecar dialogues, and town/world-modeling arrays are preserved in the JSON pack for round-trip import while not yet consumed at engine runtime.',
          'You want deterministic turn-based RPG simulation (stats, factions, economy, combat) driven by ai-rpg-engine 4.x.',
        ],
        [
          'Unreal Engine 5 (@world-forge/export-unreal)',
          'A versioned 2.5D JSON data pack (UnrealContentPack FormatVersion 1.4.0, optional SHA-256 --sign, HISM InstancingHints): Z-up cm zone and district DataAsset JSON, actor/spawn/parallax/tile/prop/hazard/strata manifests, level-streaming hints, and World Partition cell hints.',
          'Your own C++ or Blueprint JSON loader inside your UE5 project (no UE5 loader plugin is bundled in this repository). Gameplay-only domains (dialogues, build catalogs, progression trees, loot tables) are supplied by your UE5 gameplay layer.',
          'You are building a 2.5D or 3D UE5 project and want validated spatial and actor JSON contracts rather than hand-placed data.',
        ],
      ],
    },
    {
      kind: 'code-cards',
      id: 'quickstart',
      title: 'Quick Start',
      subtitle: 'Launch World Forge Studio with zero install in your browser (/world-forge/app/) or via npx, export with standalone CLIs, or clone the full monorepo.',
      cards: [
        {
          title: '1. Zero-Install Studio (Browser or npx)',
          code: `# Option A — Instant in-browser Studio (Chapel Threshold + Starter Kits):\n# https://mcp-tool-shop-org.github.io/world-forge/app/\n\n# Option B — Local zero-install Studio server (world-forge-editor, Node 22+):\nnpx @world-forge/editor\nnpx @world-forge/editor --port 5173 --no-open\n\n# Press Ctrl+S (Save) for my-world.json or export .wfproject.json`,
        },
        {
          title: '2. Standalone Export CLIs & MCP Server',
          code: `# Pure in-memory MCP stdio server (7 stateless tools; add --workspace for 6 session tools)\nnpx @world-forge/mcp\nnpx @world-forge/mcp --workspace\n\n# Godot 4 playable project (.tscn + project.godot)\nnpx --package=@world-forge/export-godot world-forge-export-godot my-world.json --out ./GodotPack\n\n# AI RPG Engine 4.x ContentPack + pre-boot conformance check\nnpx --package=@world-forge/export-ai-rpg world-forge-export my-world.json --out ./pack --conformance\n\n# Unreal Engine 5 2.5D JSON pack (FormatVersion 1.4.0)\nnpx --package=@world-forge/export-unreal world-forge-export-unreal my-world.json --out ./UnrealPack --sign`,
        },
        {
          title: '3. Monorepo Contributor Setup',
          code: `# Clone and build all workspace packages\ngit clone ${REPO_URL}\ncd world-forge\nnpm install\nnpm run build\n\n# Start the local dev server\nnpm run dev --workspace=packages/editor # → http://localhost:5173`,
        },
        {
          title: '4. CLI Export (Workspace Clone)',
          code: `# Export the checked-in sample (or your Ctrl+S my-world.json)\nnpx world-forge-export-godot dogfood/worlds/multi-target-proof.worldforge.json --out ./GodotPack\n\n# AI RPG Engine 4.x ContentPack\nnpx world-forge-export dogfood/worlds/multi-target-proof.worldforge.json --out ./pack\n\n# Unreal Engine 5 2.5D JSON pack\nnpx world-forge-export-unreal dogfood/worlds/multi-target-proof.worldforge.json --out ./UnrealPack\n\n# Validate without writing files\nnpx world-forge-export dogfood/worlds/multi-target-proof.worldforge.json --dry-run`,
        },
      ],
    },
    {
      kind: 'data-table',
      id: 'surface',
      title: 'Authoring Surface',
      subtitle: 'What World Forge authors today and what is planned.',
      columns: ['Feature', 'Status'],
      rows: [
        ['Zones (spatial layout, neighbors, exits)', 'Shipped'],
        ['Connections (bidirectional, conditional)', 'Shipped'],
        ['Districts (faction control, economy)', 'Shipped'],
        ['Landmarks (points of interest)', 'Shipped'],
        ['Entities (stats, resources, AI profiles)', 'Shipped'],
        ['Items (slot, rarity, modifiers, verbs)', 'Shipped'],
        ['Dialogues (branching, conditions, effects)', 'Shipped'],
        ['Spawn points & encounter anchors', 'Shipped'],
        ['Faction presences & pressure hotspots', 'Shipped'],
        ['Player template (stats, inventory, equipment)', 'Shipped'],
        ['Build catalog (archetypes, backgrounds, traits)', 'Shipped'],
        ['Progression trees (skill nodes, requirements)', 'Shipped'],
        ['Starter kits & project bundles (.wfkit.json, .wfproject.json)', 'Shipped'],
        ['Dependency scanner (broken refs, orphan detection, repair)', 'Shipped'],
        ['Review dashboard (health, content overview, summary export)', 'Shipped'],
        ['Speed Panel (command palette, macros, custom groups)', 'Shipped'],
        ['2.5D fields: elevation, elevationRange, parallaxLayers, skylineRef', 'Shipped (v4.2.0)'],
        ['Zone 2.5D editor UI + canvas elevation badge + parallax preview', 'Shipped (v4.3.0)'],
        ['Unreal Engine 5 export (UnrealContentPack, 2.5D aware)', 'Shipped (v4.2.0)'],
        ['UE5 sky/lighting metadata, collision channels, parallax spawn manifest', 'Shipped (v4.3.0)'],
        ['LootTable, SpawnCondition grammar, TransitionEntity', 'Shipped (v4.3.0)'],
        ['Zone physics overrides (gravity, zero-g, aquatic)', 'Shipped (v4.3.0)'],
        ['AI RPG Engine export profiles (debug/release) + --dry-run', 'Shipped (v4.3.0)'],
        ['Godot 4 export (playable .tscn: collision, navmesh, camera, y-sort)', 'Shipped (v4.5.0)'],
        ['Tile pipeline (image + fallback tilesets, brush, Godot TileMapLayer)', 'Shipped (v4.5.0)'],
        ['Interiors: prop placement + tile wall collision', 'Shipped (v4.5.0)'],
        ['Town economy (markets, crafting) + structures (buildings, hubs, strongholds)', 'Shipped (v4.5.0)'],
        ['World modeling: vertical strata + typed hazards + entry party-gates', 'Shipped (v4.5.0)'],
        ['Field-by-field export fidelity verification (automated check of every authored field across export and round-trip import)', 'Shipped (v4.6.0)'],
        ['Verified engine manifests (engine semver range, SHA-256 content hash, and active-only runtime module declarations)', 'Shipped (v4.6.0)'],
        ['Compiled gameplay conditions & world rules (spawn conditions, typed hazards, party entry gates, and scene descriptors in exported packs)', 'Shipped (v4.6.0)'],
        ['Optional 2.5D isometric/dimetric client layout metadata (WorldProject.presentation zone anchors, actor cells, and layout checks)', 'Shipped (v4.9.0)'],
        ['Speed Panel: Q key trigger, four-band layout, RPG search, Quick Fix row, macros from recent actions, scope chips', 'Shipped (v4.10.0)'],
        ['AI RPG Engine 4.x compatibility (engineVersion >=4.0.0 <5.0.0, encounter-type translation, speaker entity-ID checks, narrator nodes; v5.0.0 targets 4.x only)', 'Shipped (v5.0.0)'],
        ['Zero-install Studio: hosted /world-forge/app/ web app + npx @world-forge/editor (world-forge-editor) static server', 'Shipped (v5.1.0)'],
        ['Minimap click-to-select & Shift+Click multi-select, [ / ] keyboard zone cycling', 'Shipped (v5.1.0)'],
        ['Unreal pack FormatVersion 1.4.0 (migrateUnrealPack, prop + tile HISM InstancingHints) & --watch across all 3 exporter CLIs', 'Shipped (v5.1.0)'],
        ['Pure in-memory MCP stdio server (@world-forge/mcp, 7 read-only annotated tools + MCP Registry server.json) & in-memory Unreal diffPacks', 'Shipped (v5.2.0)'],
        ['Tool Compass v2.6+ progressive semantic MCP gateway & client snippet generator (world-forge-mcp compass)', 'Shipped (v5.3.0)'],
        ['Zero-dep wire envelopes, synchronous SHA-256 revisions, transactional applyWorldOperations & getWorldSlice (@world-forge/schema)', 'Shipped (v5.4.0)'],
        ['Opt-in pure in-memory MCP workspace sessions (--workspace, 13 tools + typed structuredContent) & AI RPG 4-tier semanticPolicy / --conformance', 'Shipped (v5.4.0)'],
        ['Studio AssetPanel -> Canvas drag-and-drop, keyboard numeric geometry, layout/dialogue templates, batch entity placement & -65.9% Vite bundle split', 'Shipped (v5.4.0)'],
        ['UE5 C++ / Blueprint loader plugin (external — bring your own JSON loader in UE5; see Handbook loader contract)', 'Not bundled (external)'],
        ['Quest authoring system, lore/canon validation hooks, and inter-faction relationship graphs', 'Planned'],
      ],
    },
  ],
};
