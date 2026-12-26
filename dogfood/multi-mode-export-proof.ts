/**
 * multi-mode-export-proof.ts — Multi-mode export proof for World Forge (`INF-FT-010`).
 *
 * Proves that World Forge exports and round-trips worlds beyond `dungeon` /
 * `district` modes — specifically `space-port` (`mode: 'space'`, 64px) and
 * `wilderness-trail` (`mode: 'wilderness'`, 48px) — across AI RPG Engine,
 * Godot 4, and Unreal Engine 5 v1.4.0 (including HISM instancing hints and
 * `migrateUnrealPack`).
 *
 * Run: npx tsx dogfood/multi-mode-export-proof.ts
 *
 * Receipt:
 *   dogfood/output/DOGFOOD_MULTI_MODE_PROOF_<YYYY-MM-DD>.md
 */

import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ContentPack, LoadResult, RefsResult } from '@ai-rpg-engine/content-schema';

import { spacePortProject } from './worlds/space-port.js';
import { wildernessTrailProject } from './worlds/wilderness-trail.js';
import {
  validateProject,
  advisoryValidation,
  SCHEMA_VERSION,
  type WorldProject,
} from '../packages/schema/src/index.js';
import {
  exportToEngine,
  importFromExportResult,
  type ExportResult,
} from '../packages/export-ai-rpg/src/index.js';
import type { ConformanceReport } from '../packages/export-ai-rpg/src/conformance.js';
import { exportToGodot, type GodotExportResult } from '../packages/export-godot/src/index.js';
import {
  exportToUnreal,
  importFromUnreal,
  migrateUnrealPack,
  isMigrationError,
  UNREAL_PACK_FORMAT_VERSION,
  type UnrealExportResult,
} from '../packages/export-unreal/src/index.js';

const __dirname = typeof import.meta.dirname === 'string'
  ? import.meta.dirname
  : dirname(fileURLToPath(import.meta.url));

function parseOutBase(argv: string[], defaultBase: string): string {
  let customOut: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: npx tsx dogfood/multi-mode-export-proof.ts [--out <dir>]');
      process.exit(0);
    }
    if (arg === '--out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        console.error('Error: --out requires a directory path');
        process.exit(2);
      }
      customOut = resolve(next);
      i++;
      continue;
    }
    if (arg.startsWith('--out=')) {
      const val = arg.slice('--out='.length);
      if (!val) {
        console.error('Error: --out requires a non-empty directory path');
        process.exit(2);
      }
      customOut = resolve(val);
      continue;
    }
    console.error(`Error: unknown argument "${arg}"`);
    process.exit(2);
  }
  const target = customOut ?? defaultBase;
  if (existsSync(target) && !statSync(target).isDirectory()) {
    console.error(`Error: --out path "${target}" exists and is not a directory`);
    process.exit(1);
  }
  return target;
}

const outBase = parseOutBase(process.argv.slice(2), resolve(__dirname, 'output'));
const outMultiMode = resolve(outBase, 'multi-mode');

interface Assertion {
  world: string;
  name: string;
  pass: boolean;
  detail: string;
}

interface WorldReport {
  id: string;
  name: string;
  mode: string;
  tileSizePx: number;
  zones: number;
  connections: number;
  aiRpgZones: number;
  godotNodes: number;
  unrealFormat: string;
  unrealCellSizeCm: number;
  unrealHismClusters: number;
  unrealPropHints: number;
  unrealTileHints: number;
  roundTripZones: number;
}

const assertions: Assertion[] = [];

function assert(world: string, name: string, pass: boolean, detail: string): void {
  assertions.push({ world, name, pass, detail });
  console.log(`  ${pass ? '✓' : '✗'} [${world}] ${name}: ${detail}`);
}

type ContentSchemaValidator = {
  allowedPackKeys: readonly string[];
  loadContent: (pack: ContentPack) => LoadResult;
  validateRefs: (pack: ContentPack) => RefsResult;
  checkConformance: (input: ExportResult) => ConformanceReport;
};

// F-b7d5e6da: fail closed when @ai-rpg-engine/content-schema cannot be loaded
// instead of silently skipping loadContent/validateRefs and emitting PASS.
async function loadContentSchemaValidator(): Promise<
  | { ok: true; validator: ContentSchemaValidator }
  | { ok: false; error: string }
> {
  try {
    const cs = await import('@ai-rpg-engine/content-schema');
    const conf = await import('../packages/export-ai-rpg/src/conformance.js');
    if (
      typeof cs.loadContent !== 'function' ||
      typeof cs.validateRefs !== 'function' ||
      !Array.isArray(cs.ALLOWED_PACK_KEYS) ||
      typeof conf.checkContentPackConformance !== 'function'
    ) {
      return {
        ok: false,
        error: '@ai-rpg-engine/content-schema did not export ALLOWED_PACK_KEYS, loadContent, and validateRefs',
      };
    }
    return {
      ok: true,
      validator: {
        allowedPackKeys: cs.ALLOWED_PACK_KEYS,
        loadContent: cs.loadContent,
        validateRefs: cs.validateRefs,
        checkConformance: conf.checkContentPackConformance,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function projectAllowedPack(
  rawPack: Record<string, unknown>,
  allowedPackKeys: readonly string[],
): { projected: ContentPack; unknownKeys: string[] } {
  const allowedSet = new Set<string>(allowedPackKeys);
  const projected: Record<string, unknown> = {};
  const unknownKeys: string[] = [];
  for (const [k, v] of Object.entries(rawPack)) {
    if (v === undefined) continue;
    if (allowedSet.has(k)) {
      projected[k] = v;
    } else {
      unknownKeys.push(k);
    }
  }
  return { projected: projected as ContentPack, unknownKeys: unknownKeys.sort() };
}

async function verifyWorld(
  world: WorldProject,
  expectedCellSizeCm: number,
  contentSchema: ContentSchemaValidator | null,
): Promise<WorldReport> {
  const tag = world.id;
  console.log(`\n══════════════════════════════════════════════════`);
  console.log(`  WORLD: ${world.name} (mode: ${world.mode}, tileSize: ${world.map.tileSize}px)`);
  console.log(`══════════════════════════════════════════════════\n`);

  // 1. Structural & advisory validation
  const validation = validateProject(world);
  assert(
    tag,
    'validateProject',
    validation.valid,
    validation.valid
      ? `valid (0 errors)`
      : `${validation.errors.length} error(s): ${validation.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
  );

  const advisory = advisoryValidation(world);
  const modeTips = advisory.items.filter(
    (item) => item.message.startsWith('Space tip:') || item.message.startsWith('Wilderness tip:'),
  );
  assert(
    tag,
    'advisoryValidation mode tips',
    modeTips.length === 0,
    modeTips.length === 0
      ? `0 unsatisfied mode tips (${advisory.items.length} total advisories)`
      : `${modeTips.length} unsatisfied tip(s): ${modeTips.map((t) => t.message).join('; ')}`,
  );

  // 2. Lane 1: AI RPG Engine export + round-trip + optional content-schema check
  const aiRes = exportToEngine(world, { profile: 'release', emitSchemaVersion: true });
  assert(
    tag,
    'exportToEngine',
    aiRes.success,
    aiRes.success ? `${aiRes.contentPack.zones.length} zones, ${aiRes.contentPack.entities.length} entities` : 'failed',
  );
  let aiRpgZones = 0;
  if (aiRes.success) {
    const aiPack = aiRes as ExportResult;
    aiRpgZones = aiPack.contentPack.zones.length;
    const aiBack = importFromExportResult(aiPack, 'Multi-mode round-trip');
    assert(
      tag,
      'AI RPG importFromExportResult',
      aiBack.success && aiBack.project.zones.length === world.zones.length,
      aiBack.success
        ? `recovered ${aiBack.project.zones.length}/${world.zones.length} zones`
        : aiBack.message,
    );

    if (contentSchema) {
      const { projected: enginePack, unknownKeys } = projectAllowedPack(
        aiPack.contentPack as unknown as Record<string, unknown>,
        contentSchema.allowedPackKeys,
      );
      assert(
        tag,
        '@ai-rpg-engine/content-schema ALLOWED_PACK_KEYS clean',
        unknownKeys.length === 0,
        unknownKeys.length === 0
          ? `all ${Object.keys(enginePack).length} top-level pack keys allowed`
          : `unexpected keys: ${unknownKeys.join(', ')}`,
      );
      const loadRes = contentSchema.loadContent(enginePack);
      const refRes = contentSchema.validateRefs(enginePack);
      const conformance = contentSchema.checkConformance(aiPack);
      assert(
        tag,
        '@ai-rpg-engine/content-schema loadContent',
        loadRes.ok,
        loadRes.ok ? loadRes.summary : loadRes.errors.map((e) => `${e.path}: ${e.message}`).join('; '),
      );
      assert(
        tag,
        '@ai-rpg-engine/content-schema validateRefs',
        refRes.ok,
        refRes.ok ? 'all refs valid' : refRes.errors.map((e) => `${e.path}: ${e.message}`).join('; '),
      );
      assert(
        tag,
        '@world-forge/export-ai-rpg/conformance checkContentPackConformance',
        conformance.ok,
        conformance.ok
          ? `ok (content-schema ${conformance.engineSchemaVersion}, hash=${conformance.hash.engineHash.slice(0, 12)}…)`
          : conformance.errors.join('; '),
      );
    } else {
      assert(
        tag,
        '@ai-rpg-engine/content-schema validator available',
        false,
        'cannot run loadContent/validateRefs because @ai-rpg-engine/content-schema failed to load',
      );
    }
  }

  // 3. Lane 2: Godot 4 export + scene / gravity / parallax / scale checks
  const godotRes = exportToGodot(world);
  assert(
    tag,
    'exportToGodot',
    godotRes.success,
    godotRes.success ? `${godotRes.contentPack.zones.length} zones` : 'failed',
  );
  let godotNodes = 0;
  if (godotRes.success) {
    const gd = godotRes as GodotExportResult;
    const tscn = gd.contentPack.worldSceneTscn;
    const tscnLines = tscn.split('\n');
    godotNodes = tscnLines.filter((l) => l.startsWith('[node ')).length;

    assert(
      tag,
      'Godot tileSize preserved',
      gd.contentPack.meta.tileSize === world.map.tileSize,
      `tileSize=${gd.contentPack.meta.tileSize}px`,
    );

    const srcZ0 = world.zones[0];
    const gdZ0 = gd.contentPack.zones.find((z) => z.id === srcZ0.id);
    const scaleOk =
      gdZ0 !== undefined &&
      gdZ0.position.x === srcZ0.gridX * world.map.tileSize &&
      gdZ0.position.y === srcZ0.gridY * world.map.tileSize &&
      gdZ0.size.x === srcZ0.gridWidth * world.map.tileSize;
    assert(
      tag,
      'Godot zone pixel scale',
      scaleOk,
      gdZ0 ? `(${gdZ0.position.x},${gdZ0.position.y}) size=${gdZ0.size.x}x${gdZ0.size.y}` : 'zone missing',
    );

    assert(
      tag,
      'Godot [gd_scene] header',
      tscnLines[0].startsWith('[gd_scene '),
      tscnLines[0],
    );

    const resPaths = [
      ...gd.contentPack.zones.map((z) => z.resourcePath),
      ...gd.contentPack.districts.map((d) => d.resourcePath),
      ...gd.contentPack.dialogues.map((d) => d.resourcePath),
      ...gd.contentPack.items.map((i) => i.resourcePath),
    ];
    assert(
      tag,
      'Godot res:// paths valid',
      resPaths.length > 0 && resPaths.every((p) => p.startsWith('res://')),
      `${resPaths.length} path(s)`,
    );

    assert(
      tag,
      'Godot ParallaxBackground nodes',
      tscn.includes('type="ParallaxBackground"') && tscn.includes('type="ParallaxLayer"'),
      'ParallaxBackground + ParallaxLayer present',
    );

    if (world.mode === 'space') {
      assert(
        tag,
        'Godot zero-g Gravity Area2D',
        tscn.includes('name="Gravity" type="Area2D"') && tscn.includes('gravity = 0'),
        'Gravity Area2D with gravity = 0 present',
      );
    }
    if (world.mode === 'wilderness') {
      assert(
        tag,
        'Godot aquatic Gravity Area2D & weather hazard',
        tscn.includes('metadata/physics_mode = "aquatic"') && tscn.includes('metadata/weather_conditions = '),
        'aquatic physics_mode + weather_conditions present',
      );
    }
  }

  // 4. Lane 3: Unreal Engine 5 v1.4.0 export + HISM + migrateUnrealPack + importFromUnreal round-trip
  const ueRes = exportToUnreal(world);
  assert(
    tag,
    'exportToUnreal',
    ueRes.success,
    ueRes.success ? `v${ueRes.contentPack.Meta.FormatVersion}` : 'failed',
  );
  let unrealFormat = 'n/a';
  let unrealCellSizeCm = 0;
  let unrealHismClusters = 0;
  let unrealPropHints = 0;
  let unrealTileHints = 0;
  let roundTripZones = 0;

  if (ueRes.success) {
    const ue = ueRes as UnrealExportResult;
    const pack = ue.contentPack;
    unrealFormat = pack.Meta.FormatVersion;
    unrealCellSizeCm = pack.WorldPartition.CellSizeCm;
    unrealHismClusters = pack.Tiles.HismClusters.length;
    unrealPropHints = pack.Props.InstancingHints?.length ?? 0;
    unrealTileHints = pack.Tiles.InstancingHints?.length ?? 0;

    assert(
      tag,
      'Unreal FormatVersion',
      pack.Meta.FormatVersion === UNREAL_PACK_FORMAT_VERSION,
      `${pack.Meta.FormatVersion} (expected ${UNREAL_PACK_FORMAT_VERSION})`,
    );
    assert(
      tag,
      'Unreal Meta.SourceTileSizePx',
      pack.Meta.SourceTileSizePx === world.map.tileSize,
      `${pack.Meta.SourceTileSizePx}px`,
    );
    assert(
      tag,
      'Unreal WorldPartition.SourceMode & CellSizeCm',
      pack.WorldPartition.SourceMode === world.mode && pack.WorldPartition.CellSizeCm === expectedCellSizeCm,
      `SourceMode=${pack.WorldPartition.SourceMode}, CellSizeCm=${pack.WorldPartition.CellSizeCm}`,
    );

    if (world.mode === 'space') {
      const dockingConn = pack.Connections.find((c) => c.Kind === 'docking');
      const warpConn = pack.Connections.find((c) => c.Kind === 'warp');
      assert(
        tag,
        'Unreal StreamMode (docking->load, warp->teleport)',
        dockingConn?.StreamMode === 'load' && warpConn?.StreamMode === 'teleport',
        `docking=${dockingConn?.StreamMode}, warp=${warpConn?.StreamMode}`,
      );

      const evaZone = pack.Zones.find((z) => z.Id === 'zone-eva-gantry');
      assert(
        tag,
        'Unreal zero-g zone fields',
        evaZone?.PhysicsMode === 'zero-g' &&
          evaZone?.GravityDirection === 'none' &&
          evaZone?.GravityCmPerSec2 === 0 &&
          evaZone?.ElevationCm === 1500,
        `PhysicsMode=${evaZone?.PhysicsMode}, GravityDirection=${evaZone?.GravityDirection}, ElevationCm=${evaZone?.ElevationCm}`,
      );

      assert(
        tag,
        'Unreal HISM tile clusters + InstancingHints',
        unrealHismClusters > 0 && unrealTileHints > 0 && unrealPropHints >= 2,
        `tileClusters=${unrealHismClusters}, tileHints=${unrealTileHints}, propHints=${unrealPropHints}`,
      );
    }

    if (world.mode === 'wilderness') {
      const trailConn = pack.Connections.find((c) => c.Kind === 'trail');
      assert(
        tag,
        'Unreal StreamMode (trail->stream)',
        trailConn?.StreamMode === 'stream',
        `trail=${trailConn?.StreamMode}`,
      );

      const fordZone = pack.Zones.find((z) => z.Id === 'zone-river-ford');
      const cliffZone = pack.Zones.find((z) => z.Id === 'zone-high-cliff');
      const frostHazard = pack.Hazards.Definitions.find((h) => h.Id === 'haz-gale-frost');
      assert(
        tag,
        'Unreal wilderness physics + elevation + weather hazard',
        fordZone?.PhysicsMode === 'aquatic' &&
          fordZone?.CollisionChannel === 'water' &&
          cliffZone?.ElevationCm === 3600 &&
          (frostHazard?.WeatherConditions?.length ?? 0) >= 2,
        `ford=${fordZone?.PhysicsMode}/${fordZone?.CollisionChannel}, cliffZ=${cliffZone?.ElevationCm}cm, weather=${frostHazard?.WeatherConditions?.join(',')}`,
      );
    }

    // migrateUnrealPack checks: no-op on v1.4.0 + synthetic 1.0.0 -> 1.4.0 upgrade
    const selfMig = migrateUnrealPack(pack);
    const legacyStub = {
      ...pack,
      Meta: { ...pack.Meta, FormatVersion: '1.0.0' },
    };
    const oldMig = migrateUnrealPack(legacyStub);
    assert(
      tag,
      'Unreal migrateUnrealPack (1.0.0 -> 1.4.0)',
      !isMigrationError(selfMig) &&
        selfMig.appliedSteps.length === 0 &&
        !isMigrationError(oldMig) &&
        oldMig.appliedSteps.length === 4 &&
        oldMig.pack.Meta.FormatVersion === UNREAL_PACK_FORMAT_VERSION,
      !isMigrationError(oldMig) ? `${oldMig.appliedSteps.length} steps -> ${oldMig.pack.Meta.FormatVersion}` : oldMig.message,
    );

    // Round-trip importFromUnreal
    const rt = importFromUnreal(pack);
    assert(
      tag,
      'Unreal importFromUnreal round-trip',
      rt.success &&
        rt.project.mode === world.mode &&
        rt.project.map.tileSize === world.map.tileSize &&
        rt.project.zones.length === world.zones.length &&
        rt.project.spawnPoints.length === world.spawnPoints.length &&
        (rt.project.hazardDefinitions?.length ?? 0) === (world.hazardDefinitions?.length ?? 0) &&
        (rt.project.strata?.length ?? 0) === (world.strata?.length ?? 0),
      rt.success
        ? `mode=${rt.project.mode}, tileSize=${rt.project.map.tileSize}, zones=${rt.project.zones.length}, spawns=${rt.project.spawnPoints.length}`
        : rt.errors.map((e) => e.message).join('; '),
    );
    if (rt.success) {
      roundTripZones = rt.project.zones.length;
    }

    // Persist proof outputs for inspection
    const worldOutDir = resolve(outMultiMode, world.id);
    mkdirSync(worldOutDir, { recursive: true });
    writeFileSync(resolve(worldOutDir, 'unreal-pack.json'), JSON.stringify(pack, null, 2));
    if (godotRes.success) {
      writeFileSync(resolve(worldOutDir, 'godot-pack.json'), JSON.stringify(godotRes.contentPack, null, 2));
      writeFileSync(resolve(worldOutDir, 'world.tscn'), godotRes.contentPack.worldSceneTscn);
    }
    if (aiRes.success) {
      writeFileSync(resolve(worldOutDir, 'ai-rpg-pack.json'), JSON.stringify((aiRes as ExportResult).contentPack, null, 2));
    }
  }

  return {
    id: world.id,
    name: world.name,
    mode: world.mode ?? 'dungeon',
    tileSizePx: world.map.tileSize,
    zones: world.zones.length,
    connections: world.connections.length,
    aiRpgZones,
    godotNodes,
    unrealFormat,
    unrealCellSizeCm,
    unrealHismClusters,
    unrealPropHints,
    unrealTileHints,
    roundTripZones,
  };
}

async function main(): Promise<void> {
  mkdirSync(outBase, { recursive: true });
  mkdirSync(outMultiMode, { recursive: true });

  console.log('═══ MULTI-MODE EXPORT PROOF (INF-FT-010) ═══');
  console.log(`Schema: ${SCHEMA_VERSION} | Unreal Pack: ${UNREAL_PACK_FORMAT_VERSION}`);

  const contentSchemaResult = await loadContentSchemaValidator();
  const contentSchema = contentSchemaResult.ok ? contentSchemaResult.validator : null;
  if (!contentSchemaResult.ok) {
    assert(
      'content-schema',
      '@ai-rpg-engine/content-schema validator loaded',
      false,
      `failed to load @ai-rpg-engine/content-schema: ${contentSchemaResult.error}`,
    );
  }
  const reports: WorldReport[] = [];
  reports.push(await verifyWorld(spacePortProject, 102400, contentSchema));
  reports.push(await verifyWorld(wildernessTrailProject, 25600, contentSchema));

  if (process.env.WORLD_FORGE_FORCE_MULTI_MODE_FAIL === '1') {
    assert(
      'fault-injection',
      'Test-injected failure (WORLD_FORGE_FORCE_MULTI_MODE_FAIL)',
      false,
      'deliberately failed via env var — exercises exit-code/receipt gate',
    );
  }

  const passCount = assertions.filter((a) => a.pass).length;
  const failCount = assertions.filter((a) => !a.pass).length;
  const verdict = failCount === 0 ? 'PASS' : 'FAIL';

  console.log(`\n═══ VERDICT: ${verdict} (${passCount}/${assertions.length} assertions passed) ═══`);

  const receiptDate = new Date().toISOString().slice(0, 10);
  const receiptFile = `DOGFOOD_MULTI_MODE_PROOF_${receiptDate}.md`;
  const receipt = `# Multi-Mode Export Proof — ${receiptDate}

**Verdict:** **${verdict}** (${passCount}/${assertions.length} assertions passed)
**Schema:** ${SCHEMA_VERSION}
**Unreal Pack Format:** ${UNREAL_PACK_FORMAT_VERSION}

## World Matrix

| World | Mode | Tile Size | Zones | Connections | Godot Nodes | UE5 CellSizeCm | UE5 HISM (T/P) | UE5 Round-Trip Zones |
|-------|------|-----------|-------|-------------|-------------|----------------|----------------|----------------------|
${reports
  .map(
    (r) =>
      `| ${r.name} | \`${r.mode}\` | ${r.tileSizePx}px | ${r.zones} | ${r.connections} | ${r.godotNodes} | ${r.unrealCellSizeCm} | ${r.unrealTileHints}/${r.unrealPropHints} | ${r.roundTripZones}/${r.zones} |`,
  )
  .join('\n')}

## Assertions

| World | Assertion | Result |
|-------|-----------|--------|
${assertions.map((a) => `| \`${a.world}\` | ${a.name} | ${a.pass ? '✓ PASS' : '✗ FAIL'} — ${a.detail} |`).join('\n')}

## Product Assessment

${
  failCount === 0
    ? `Both \`space\` (${spacePortProject.id}, 64px) and \`wilderness\` (${wildernessTrailProject.id}, 48px) modes validated cleanly with zero unsatisfied mode tips and passed all ${assertions.length} invariants across AI RPG Engine, Godot 4, and Unreal Engine 5 v${UNREAL_PACK_FORMAT_VERSION} (including HISM instancing hints, \`migrateUnrealPack\`, and round-trip \`importFromUnreal\`).`
    : `Multi-mode export proof FAILED (${failCount} of ${assertions.length} assertions failed). Inspect the failing row(s) above before treating multi-mode export as verified.`
}
`;

  const receiptPath = resolve(outBase, receiptFile);
  writeFileSync(receiptPath, receipt, 'utf-8');
  console.log(`Receipt: ${receiptPath}`);
  if (failCount === 0) {
    console.log('Done.');
  }

  process.exit(failCount === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
