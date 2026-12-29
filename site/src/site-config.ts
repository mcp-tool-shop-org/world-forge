import type { DefaultSiteConfig } from '@mcptoolshop/site-theme';
// Version is sourced from the root workspace package.json at build time so the
// landing page hero always reflects the current release (see INF-B-001). Do not
// hardcode the version string below — bumping root package.json is sufficient.
import rootPkg from '../../package.json' with { type: 'json' };

const VERSION = rootPkg.version;
const BASE = '/world-forge';
const REPO_URL = 'https://github.com/mcp-tool-shop-org/world-forge';

export interface ExportTargetGuide {
  id: string;
  name: string;
  pkg: string;
  badge?: string;
  summary: string;
  guideHref: string;
  guideLabel: string;
}

export interface SurfaceCapabilityGroup {
  title: string;
  status: 'Shipped' | 'External & Planned';
  items: { label: string; detail: string; badge?: string }[];
}

export const exportTargetGuides: ExportTargetGuide[] = [
  {
    id: 'godot',
    name: 'Godot 4',
    pkg: '@world-forge/export-godot',
    summary: 'Turnkey project.godot + playable world.tscn with collision, navmesh, TileMapLayer, strata, and hazards.',
    guideHref: `${BASE}/handbook/export-godot/`,
    guideLabel: 'Godot 4 Export Guide →',
  },
  {
    id: 'ai-rpg',
    name: 'AI RPG Engine 4.x',
    pkg: '@world-forge/export-ai-rpg',
    summary: 'Headless simulation ContentPack + GameManifest with pre-boot --conformance checks and round-trip import.',
    guideHref: `${BASE}/handbook/export/`,
    guideLabel: 'AI RPG Export Guide →',
  },
  {
    id: 'unreal',
    name: 'Unreal Engine 5',
    pkg: '@world-forge/export-unreal',
    badge: 'External loader required',
    summary: 'Versioned 2.5D JSON pack (FormatVersion 1.4.0, Z-up cm, HISM InstancingHints, optional SHA-256 --sign).',
    guideHref: `${BASE}/handbook/export-unreal/`,
    guideLabel: 'UE5 Loader Contract →',
  },
];

export const authoringSurfaceGroups: SurfaceCapabilityGroup[] = [
  {
    title: 'Core World & Canvas',
    status: 'Shipped',
    items: [
      { label: 'Zones, Connections & Districts', detail: 'Snap-to-grid spatial zones, 12 connection kinds, factions, economy profiles, and landmarks.' },
      { label: 'Entities, Items & Dialogues', detail: 'Stats, AI profiles, equipment slots, branching dialogue trees, loot tables, builds, and progression trees.' },
      { label: 'Tiles, Interiors & Towns', detail: 'Image + fallback tilesets with Solid wall collision, props, markets, crafting stations, buildings, hubs, and strongholds.' },
      { label: 'Vertical Strata, Hazards & Gates', detail: 'Multi-floor vertical strata, shared typed hazard library, zone physics overrides, and party-gated entries.' },
    ],
  },
  {
    title: '2.5D & Three Export Lanes',
    status: 'Shipped',
    items: [
      { label: '2.5D Spatial Authoring', detail: 'Zone elevation ranges, depth-ordered parallax backdrops, sky presets, and optional dimetric presentation metadata.' },
      { label: 'Godot 4 Playable Export', detail: 'Turnkey project.godot + world.tscn with StaticBody2D collision, NavigationRegion2D, TileMapLayer, and --watch mode.' },
      { label: 'AI RPG Engine 4.x Pipeline', detail: 'Engine 4.x ContentPack + verified SHA-256 GameManifest, 4-tier semanticPolicy, --conformance, and round-trip import.' },
      { label: 'Unreal Engine 5 2.5D Pack', detail: 'UnrealContentPack FormatVersion 1.4.0 (Z-up cm), HISM InstancingHints, migrateUnrealPack, diffPacks, and --sign.' },
    ],
  },
  {
    title: 'Studio, Validation & AI/MCP',
    status: 'Shipped',
    items: [
      { label: 'Zero-Install Browser & npx Studio', detail: 'Hosted /world-forge/app/ web app, npx @world-forge/editor, 7 Starter Kits, drag-and-drop asset binding, and batch entity placement.' },
      { label: 'Speed Panel & Canvas Navigation', detail: 'Q-key floating command palette, Quick Fix row, macros, minimap click/Shift+Click selection, and [ / ] zone cycling.' },
      { label: '89 Checks, Deps & Fidelity', detail: 'Live structural validation, cross-reference Deps repair, Review dashboard, and field-by-field export fidelity checks.' },
      { label: 'Pure In-Memory MCP & Tool Compass', detail: 'npx @world-forge/mcp (7 stateless read-only tools + 6 opt-in --workspace session tools) and Tool Compass v2.6+ config generation.' },
    ],
  },
  {
    title: 'External & Planned',
    status: 'External & Planned',
    items: [
      { label: 'UE5 C++ / Blueprint Loader Plugin', detail: 'Bring your own JSON loader in UE5 — see the Handbook Unreal Export Pipeline for the FormatVersion 1.4.0 contract.', badge: 'External' },
      { label: 'Quest Authoring & Lore Hooks', detail: 'Structured quest graphs, lore/canon validation hooks, and inter-faction relationship graphs.', badge: 'Planned' },
    ],
  },
];

export const config: DefaultSiteConfig = {
  title: 'World Forge',
  description: '2D / 2.5D world authoring studio with peer export lanes for AI RPG Engine, Unreal Engine 5, and Godot 4.',
  logoBadge: 'WF',
  brandName: 'World Forge',
  repoUrl: REPO_URL,
  packageUrl: 'https://www.npmjs.com/package/@world-forge/schema',
  handbookUrl: `${BASE}/handbook/`,
  footerText: 'MIT Licensed — built by <a href="https://mcp-tool-shop.github.io/" class="text-muted underline underline-offset-2 hover:text-body">MCP Tool Shop</a>',

  hero: {
    badge: `v${VERSION} — 2D / 2.5D World Authoring Studio`,
    headline: 'World Forge:',
    headlineAccent: 'Author. Validate. Export.',
    description: 'Paint zones and tiles on a 2D canvas, define districts and factions, place entities, author towns (markets, buildings, hubs, strongholds), vertical strata, typed hazards, and party-gated zones — export a complete, engine-verified content pack for <a href="https://github.com/mcp-tool-shop-org/ai-rpg-engine" class="underline underline-offset-2 hover:text-heading">ai-rpg-engine</a>, <a href="https://www.unrealengine.com/" class="underline underline-offset-2 hover:text-heading">Unreal Engine 5</a>, or <a href="https://godotengine.org/" class="underline underline-offset-2 hover:text-heading">Godot 4</a>.',
    primaryCta: { href: `${BASE}/app/`, label: 'Launch Studio in Browser' },
    secondaryCta: { href: `${BASE}/handbook/`, label: 'Read the Handbook' },
    previews: [
      { label: 'Studio (npx)', code: 'npx @world-forge/editor' },
      { label: 'MCP Server (stdio)', code: 'npx @world-forge/mcp' },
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
          'External loader required: your own C++ or Blueprint JSON loader inside your UE5 project (no UE5 loader plugin is bundled in this repository). Gameplay-only domains (dialogues, build catalogs, progression trees, loot tables) are supplied by your UE5 gameplay layer.',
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
          code: `# Browser Studio (Chapel Threshold + 7 Starter Kits):
# https://mcp-tool-shop-org.github.io/world-forge/app/

# Local zero-install Studio server (Node 22+):
npx @world-forge/editor
npx @world-forge/editor --port 5173 --no-open`,
        },
        {
          title: '2. Standalone Export CLIs & MCP Server',
          code: `# Pure in-memory MCP stdio server (7 stateless tools; --workspace adds 6 session tools)
npx @world-forge/mcp
npx @world-forge/mcp --workspace

# Godot 4 playable project (.tscn + project.godot)
npx --package=@world-forge/export-godot world-forge-export-godot my-world.json --out ./GodotPack

# AI RPG Engine 4.x ContentPack + pre-boot conformance check
npx --package=@world-forge/export-ai-rpg world-forge-export my-world.json --out ./pack --conformance

# Unreal Engine 5 2.5D JSON pack (FormatVersion 1.4.0)
npx --package=@world-forge/export-unreal world-forge-export-unreal my-world.json --out ./UnrealPack --sign`,
        },
        {
          title: '3. Monorepo Contributor Setup',
          code: `git clone ${REPO_URL}
cd world-forge
npm install
npm run build
npm run dev --workspace=packages/editor`,
        },
        {
          title: '4. CLI Export (Workspace Clone)',
          code: `npx world-forge-export-godot dogfood/worlds/multi-target-proof.worldforge.json --out ./GodotPack
npx world-forge-export dogfood/worlds/multi-target-proof.worldforge.json --out ./pack
npx world-forge-export-unreal dogfood/worlds/multi-target-proof.worldforge.json --out ./UnrealPack
npx world-forge-export dogfood/worlds/multi-target-proof.worldforge.json --dry-run`,
        },
      ],
    },
    {
      kind: 'features',
      id: 'surface',
      title: 'Authoring Surface',
      subtitle: 'Grouped snapshot of shipped capabilities across v5.5.0, external requirements, and planned work.',
      features: [],
    },
  ],
};
