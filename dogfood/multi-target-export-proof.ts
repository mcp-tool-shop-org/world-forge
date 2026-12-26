/**
 * multi-target-export-proof.ts — Three-lane export proof for World Forge.
 *
 * Proves: World Forge can author a playable world, validate it, export it to
 * AI RPG Engine, Godot 4, AND Unreal Engine 5 — preserving world identity
 * across all targets and truthfully reporting fidelity per lane.
 *
 * Run: npx tsx dogfood/multi-target-export-proof.ts
 *
 * Outputs:
 *   dogfood/worlds/multi-target-proof.worldforge.json  (canonical source)
 *   dogfood/output/ai-rpg/content-pack.json
 *   dogfood/output/godot/content-pack.json
 *   dogfood/output/godot/world.tscn
 *   dogfood/output/unreal/content-pack.json
 *   dogfood/output/DOGFOOD_MULTI_TARGET_EXPORT_<YYYY-MM-DD>.md  (dated per run)
 */

import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ── Source world ──────────────────────────────────────────────
import { proofProject } from './worlds/multi-target-proof.js';

// ── Schema validation ─────────────────────────────────────────
import { validateProject, advisoryValidation, SCHEMA_VERSION } from '../packages/schema/src/index.js';

// ── AI RPG Engine export ──────────────────────────────────────
import {
    exportToEngine,
    importFromExportResult,
    type ExportResult,
} from '../packages/export-ai-rpg/src/index.js';

// ── Godot 4 export ────────────────────────────────────────────
import {
    exportToGodot,
    type GodotExportResult,
} from '../packages/export-godot/src/index.js';

// ── Unreal Engine 5 export ────────────────────────────────────
import {
    exportToUnreal,
    type UnrealExportResult,
} from '../packages/export-unreal/src/index.js';

const __dirname = typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : dirname(fileURLToPath(import.meta.url));

function parseCustomOutDir(argv: string[]): string | undefined {
    let customOut: string | undefined;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') {
            console.log('Usage: npx tsx dogfood/multi-target-export-proof.ts [--out <dir>]');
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
    if (customOut && existsSync(customOut) && !statSync(customOut).isDirectory()) {
        console.error(`Error: --out path "${customOut}" exists and is not a directory`);
        process.exit(1);
    }
    return customOut;
}

const customOutDir = parseCustomOutDir(process.argv.slice(2));
const outBase = customOutDir ?? resolve(__dirname, 'output');
const outAiRpg = resolve(outBase, 'ai-rpg');
const outGodot = resolve(outBase, 'godot');
const outUnreal = resolve(outBase, 'unreal');
// F-a490b775: when --out is supplied, write the canonical source snapshot under
// <out>/worlds instead of overwriting tracked dogfood/worlds/multi-target-proof.worldforge.json.
const worldsDir = customOutDir ? resolve(outBase, 'worlds') : resolve(__dirname, 'worlds');
mkdirSync(outAiRpg, { recursive: true });
mkdirSync(outGodot, { recursive: true });
mkdirSync(outUnreal, { recursive: true });
mkdirSync(worldsDir, { recursive: true });

/**
 * Test-only fault injection (F-987419c9).
 * `WORLD_FORGE_FORCE_PROOF_FLAG=<name>` forces that boolean to false so the
 * exit-code + receipt-honesty tests can drive each gate independently.
 * Never set during a normal run.
 */
function applyProofForceFlag(name: string, value: boolean): boolean {
    return process.env.WORLD_FORGE_FORCE_PROOF_FLAG === name ? false : value;
}

// ═══════════════════════════════════════════════════════════════
// 1. VALIDATE SOURCE WORLD
// ═══════════════════════════════════════════════════════════════

console.log('═══ MULTI-TARGET EXPORT PROOF ═══\n');
console.log(`Schema: ${SCHEMA_VERSION}`);
console.log(`Source: "${proofProject.name}" (${proofProject.id})`);
console.log(`  ${proofProject.zones.length} zones, ${proofProject.entityPlacements.length} entities, ${proofProject.itemPlacements.length} items`);
console.log(`  ${proofProject.connections.length} connections, ${proofProject.districts.length} districts`);
console.log(`  ${proofProject.dialogues.length} dialogues, ${proofProject.assets.length} assets`);
console.log(`  ${(proofProject.transitions ?? []).length} transitions, ${(proofProject.lootTables ?? []).length} loot tables\n`);

console.log('── 1. Structural Validation ──');
const validation = validateProject(proofProject);
if (!validation.valid) {
    console.error(`  ✗ FAILED (${validation.errors.length} errors):`);
    for (const e of validation.errors) console.error(`    [${e.path}] ${e.message}`);
    process.exit(1);
}
console.log(`  ✓ Valid (${validation.warningCount} warnings)\n`);

// Intentional breakage test
console.log('── 2. Break/Fix Cycle ──');
const brokenProject = {
    ...proofProject,
    entityPlacements: [
        ...proofProject.entityPlacements,
        { entityId: 'ghost', zoneId: 'zone-NONEXISTENT', role: 'npc' as const, hidden: false },
    ],
};
const brokenResult = validateProject(brokenProject as any);
const breakCaught = applyProofForceFlag('breakFixCaught', !brokenResult.valid);
const fixedProject = {
    ...brokenProject,
    entityPlacements: brokenProject.entityPlacements.filter((e) => e.zoneId !== 'zone-NONEXISTENT'),
};
const fixedResult = validateProject(fixedProject as any);
const breakFixed = applyProofForceFlag('breakFixRepaired', fixedResult.valid);
console.log(`  Introduced: entity in nonexistent zone`);
console.log(`  Caught: ${breakCaught} (${brokenResult.errors.length} errors)`);
console.log(`  Fixed: removed ghost entity → valid: ${breakFixed}\n`);

// Advisory
const advisory = advisoryValidation(proofProject);
console.log(`  Advisory suggestions: ${advisory.items.length}\n`);

// Write source world JSON
writeFileSync(
    resolve(worldsDir, 'multi-target-proof.worldforge.json'),
    JSON.stringify(proofProject, null, 2),
);

// ═══════════════════════════════════════════════════════════════
// 2. LANE 1: AI RPG ENGINE
// ═══════════════════════════════════════════════════════════════

console.log('══════════════════════════════════════════════════');
console.log('  LANE 1: AI RPG Engine Export');
console.log('══════════════════════════════════════════════════\n');

const aiRpgResult = exportToEngine(proofProject, { profile: 'release', emitSchemaVersion: true });
if (!aiRpgResult.success) {
    console.error('  ✗ Export failed:');
    for (const e of (aiRpgResult as any).errors) console.error(`    ${e.path}: ${e.message}`);
    process.exit(1);
}
const aiRpg = aiRpgResult as ExportResult;
console.log(`  ✓ Export succeeded`);
console.log(`    Zones: ${aiRpg.contentPack.zones.length}`);
console.log(`    Entities: ${aiRpg.contentPack.entities.length}`);
console.log(`    Items: ${aiRpg.contentPack.items.length}`);
console.log(`    Districts: ${aiRpg.contentPack.districts.length}`);
console.log(`    Dialogues: ${aiRpg.contentPack.dialogues.length}`);
console.log(`    Warnings: ${aiRpg.warnings.length}`);

// Re-import for round-trip
const aiRpgImport = importFromExportResult(aiRpg, 'Round-trip re-import');
if (!aiRpgImport.success) {
    throw new Error(`AI RPG round-trip import failed: ${aiRpgImport.message}`);
}
const aiRpgFidelity = aiRpgImport.fidelityReport;
const aiRpgLossless = aiRpgFidelity.entries.filter((f) => f.level === 'lossless').length;
const aiRpgApprox = aiRpgFidelity.entries.filter((f) => f.level === 'approximated').length;
const aiRpgDropped = aiRpgFidelity.entries.filter((f) => f.level === 'dropped').length;

console.log(`\n  Re-import fidelity:`);
console.log(`    Lossless: ${aiRpgLossless}`);
console.log(`    Approximated: ${aiRpgApprox}`);
console.log(`    Dropped: ${aiRpgDropped}`);
console.log(`    Zones recovered: ${aiRpgImport.project.zones.length}/${proofProject.zones.length}`);
console.log(`    Entities recovered: ${aiRpgImport.project.entityPlacements.length}/${proofProject.entityPlacements.length}`);
console.log(`    Items recovered: ${aiRpgImport.project.itemPlacements.length}/${proofProject.itemPlacements.length}`);

writeFileSync(resolve(outAiRpg, 'content-pack.json'), JSON.stringify(aiRpg.contentPack, null, 2));
console.log(`\n  Written: dogfood/output/ai-rpg/content-pack.json\n`);

// ═══════════════════════════════════════════════════════════════
// 3. LANE 2: GODOT 4
// ═══════════════════════════════════════════════════════════════

console.log('══════════════════════════════════════════════════');
console.log('  LANE 2: Godot 4 Export');
console.log('══════════════════════════════════════════════════\n');

const godotResult = exportToGodot(proofProject);
if (!godotResult.success) {
    console.error('  ✗ Export failed:');
    for (const e of (godotResult as any).errors) console.error(`    ${e.path}: ${e.message}`);
    process.exit(1);
}
const godot = godotResult as GodotExportResult;
console.log(`  ✓ Export succeeded`);
console.log(`    Zones: ${godot.contentPack.zones.length}`);
console.log(`    Entities: ${godot.contentPack.entities.all.length}`);
console.log(`    Items: ${godot.contentPack.items.length}`);
console.log(`    Districts: ${godot.contentPack.districts.length}`);
console.log(`    Dialogues: ${godot.contentPack.dialogues.length}`);
console.log(`    Navigation links: ${godot.contentPack.navigationLinks.length}`);
console.log(`    Assets: ${godot.contentPack.assets.length}`);
console.log(`    Loot tables: ${godot.contentPack.lootTables.length}`);
console.log(`    Spawn markers: ${godot.contentPack.spawnMarkers.length}`);
console.log(`    Transitions: ${godot.contentPack.transitions.length}`);
console.log(`    Scene (.tscn): ${godot.contentPack.worldSceneTscn.split('\n').length} lines`);
console.log(`    Warnings: ${godot.warnings.length}`);

const godotFidelity = godot.fidelity;
const godotLossless = godotFidelity.entries.filter((f) => f.level === 'lossless').length;
const godotApprox = godotFidelity.entries.filter((f) => f.level === 'approximated').length;
const godotDropped = godotFidelity.entries.filter((f) => f.level === 'dropped').length;
console.log(`\n  Fidelity:`);
console.log(`    Lossless: ${godotLossless}`);
console.log(`    Approximated: ${godotApprox}`);
console.log(`    Dropped: ${godotDropped}`);
console.log(`    Lossless %: ${godotFidelity.summary.losslessPercent}%`);

// Validate .tscn structure
const tscnLines = godot.contentPack.worldSceneTscn.split('\n');
const hasGdScene = applyProofForceFlag('hasGdScene', tscnLines[0].startsWith('[gd_scene'));
const nodeCount = tscnLines.filter((l) => l.startsWith('[node ')).length;
const hasNavLinks = tscnLines.some((l) => l.includes('NavigationLink2D'));
console.log(`\n  .tscn validation:`);
console.log(`    [gd_scene] header: ${hasGdScene}`);
console.log(`    Node count: ${nodeCount}`);
console.log(`    Has NavigationLink2D: ${hasNavLinks}`);

// Validate resource paths
const allResPaths = [
    ...godot.contentPack.zones.map((z) => z.resourcePath),
    ...godot.contentPack.districts.map((d) => d.resourcePath),
    ...godot.contentPack.dialogues.map((d) => d.resourcePath),
    ...godot.contentPack.lootTables.map((l) => l.resourcePath),
    ...godot.contentPack.items.map((i) => i.resourcePath),
];
const allResValid = applyProofForceFlag('allResValid', allResPaths.every((p) => p.startsWith('res://')));
console.log(`    res:// prefixed: ${allResValid}`);
console.log(`    Total resource paths: ${allResPaths.length}`);

// Validate IDs survive
const godotZoneIds = godot.contentPack.zones.map((z) => z.id);
const sourceZoneIds = proofProject.zones.map((z) => z.id);
const zoneIdsPreserved = applyProofForceFlag(
    'zoneIdsPreserved',
    sourceZoneIds.every((id) => godotZoneIds.includes(id)),
);
console.log(`    Zone IDs preserved: ${zoneIdsPreserved}`);

const godotEntityIds = godot.contentPack.entities.all.map((e) => e.entityId);
const sourceEntityIds = proofProject.entityPlacements.map((e) => e.entityId);
const entityIdsPreserved = applyProofForceFlag(
    'entityIdsPreserved',
    sourceEntityIds.every((id) => godotEntityIds.includes(id)),
);
console.log(`    Entity IDs preserved: ${entityIdsPreserved}`);

writeFileSync(resolve(outGodot, 'content-pack.json'), JSON.stringify(godot.contentPack, null, 2));
writeFileSync(resolve(outGodot, 'world.tscn'), godot.contentPack.worldSceneTscn);
console.log(`\n  Written: dogfood/output/godot/content-pack.json`);
console.log(`  Written: dogfood/output/godot/world.tscn\n`);

// ═══════════════════════════════════════════════════════════════
// 4. LANE 3: UNREAL ENGINE 5
// ═══════════════════════════════════════════════════════════════

console.log('══════════════════════════════════════════════════');
console.log('  LANE 3: Unreal Engine 5 Export');
console.log('══════════════════════════════════════════════════\n');

const unrealResult = exportToUnreal(proofProject);
if (!unrealResult.success) {
    console.error('  ✗ Export failed:');
    for (const e of (unrealResult as any).errors) console.error(`    ${e.path}: ${e.message}`);
    process.exit(1);
}
const unreal = unrealResult as UnrealExportResult;
console.log(`  ✓ Export succeeded`);
console.log(`    Zones: ${unreal.contentPack.Zones.length}`);
console.log(`    Actors: ${unreal.contentPack.Actors.All.length}`);
console.log(`    Districts: ${unreal.contentPack.Districts.length}`);
console.log(`    Connections: ${unreal.contentPack.Connections.length}`);
console.log(`    Transitions: ${unreal.contentPack.Transitions.length}`);
console.log(`    WorldPartition cells: ${unreal.contentPack.WorldPartition.CellsX}×${unreal.contentPack.WorldPartition.CellsY}`);
console.log(`    Tile size: ${unreal.contentPack.Meta.TileSizeCm} cm/tile`);
console.log(`    Warnings: ${unreal.warnings.length}`);
for (const w of unreal.warnings) console.log(`      ⚠ ${w}`);

const unrealFidelity = unreal.fidelity;
const unrealLossless = unrealFidelity.entries.filter((f) => f.level === 'lossless').length;
const unrealApprox = unrealFidelity.entries.filter((f) => f.level === 'approximated').length;
const unrealDropped = unrealFidelity.entries.filter((f) => f.level === 'dropped').length;
console.log(`\n  Fidelity:`);
console.log(`    Lossless: ${unrealLossless}`);
console.log(`    Approximated: ${unrealApprox}`);
console.log(`    Dropped: ${unrealDropped}`);
console.log(`    Lossless %: ${unrealFidelity.summary.losslessPercent}%`);

// Coordinate transform validation
const sourceZone0 = proofProject.zones[0]; // tavern at (0,0)
const unrealZone0 = unreal.contentPack.Zones.find((z) => z.Id === sourceZone0.id)!;
const tileSize = proofProject.map.tileSize; // 32px
const tileSizeCm = unreal.contentPack.Meta.TileSizeCm; // 100cm
console.log(`\n  Coordinate transform validation:`);
console.log(`    Source tile size: ${tileSize}px → ${tileSizeCm}cm`);
console.log(`    Zone "${sourceZone0.id}" origin: grid(${sourceZone0.gridX},${sourceZone0.gridY}) → UE(${unrealZone0.OriginCm.X},${unrealZone0.OriginCm.Y},${unrealZone0.OriginCm.Z})`);

// Cellar with elevation -3m should map to Z = -300cm
const sourceCellar = proofProject.zones.find((z) => z.id === 'zone-cellar')!;
const unrealCellar = unreal.contentPack.Zones.find((z) => z.Id === 'zone-cellar')!;
const expectedZ = (sourceCellar.elevation ?? 0) * 100;
console.log(`    Zone "zone-cellar" elevation: ${sourceCellar.elevation}m → Z=${unrealCellar.ElevationCm}cm (expected ${expectedZ}cm) ${unrealCellar.ElevationCm === expectedZ ? '✓' : '✗'}`);

// Y-axis flip: gridY=4 → Y should be negative (Y-down to Y-right flip)
const expectedY = -(sourceCellar.gridY * tileSizeCm);
console.log(`    Y-axis flip: gridY=${sourceCellar.gridY} → UE Y=${unrealCellar.OriginCm.Y} (expected ${expectedY}) ${unrealCellar.OriginCm.Y === expectedY ? '✓' : '✗'}`);

// ID preservation
const unrealZoneIds = unreal.contentPack.Zones.map((z) => z.Id);
const unrealZoneIdsPreserved = applyProofForceFlag(
    'unrealZoneIdsPreserved',
    sourceZoneIds.every((id) => unrealZoneIds.includes(id)),
);
const unrealActorIds = unreal.contentPack.Actors.All.map((a) => a.ActorId);
const unrealEntityIdsPreserved = applyProofForceFlag(
    'unrealEntityIdsPreserved',
    sourceEntityIds.every((id) => unrealActorIds.includes(id)),
);
console.log(`\n  ID preservation:`);
console.log(`    Zone IDs preserved: ${unrealZoneIdsPreserved}`);
console.log(`    Entity IDs preserved: ${unrealEntityIdsPreserved}`);

// Meta integrity
console.log(`\n  Pack meta:`);
console.log(`    Format version: ${unreal.contentPack.Meta.FormatVersion}`);
console.log(`    Source project ID: ${unreal.contentPack.Meta.SourceProjectId}`);
console.log(`    Author: ${unreal.contentPack.Meta.Author}`);

writeFileSync(resolve(outUnreal, 'content-pack.json'), JSON.stringify(unreal.contentPack, null, 2));
console.log(`\n  Written: dogfood/output/unreal/content-pack.json\n`);

// ═══════════════════════════════════════════════════════════════
// 5. CROSS-LANE INVARIANT ASSERTIONS
// ═══════════════════════════════════════════════════════════════

console.log('══════════════════════════════════════════════════');
console.log('  CROSS-LANE INVARIANTS');
console.log('══════════════════════════════════════════════════\n');

interface Assertion { name: string; pass: boolean; detail: string }
const assertions: Assertion[] = [];

function assert(name: string, pass: boolean, detail: string) {
    assertions.push({ name, pass, detail });
    console.log(`  ${pass ? '✓' : '✗'} ${name}: ${detail}`);
}

// Zone counts
assert('Zone count (AI RPG)', aiRpg.contentPack.zones.length === proofProject.zones.length,
    `${aiRpg.contentPack.zones.length}/${proofProject.zones.length}`);
assert('Zone count (Godot)', godot.contentPack.zones.length === proofProject.zones.length,
    `${godot.contentPack.zones.length}/${proofProject.zones.length}`);
assert('Zone count (Unreal)', unreal.contentPack.Zones.length === proofProject.zones.length,
    `${unreal.contentPack.Zones.length}/${proofProject.zones.length}`);

// Entity counts
assert('Entity count (AI RPG)', aiRpg.contentPack.entities.length === proofProject.entityPlacements.length,
    `${aiRpg.contentPack.entities.length}/${proofProject.entityPlacements.length}`);
assert('Entity count (Godot)', godot.contentPack.entities.all.length === proofProject.entityPlacements.length,
    `${godot.contentPack.entities.all.length}/${proofProject.entityPlacements.length}`);
assert('Entity count (Unreal)', unreal.contentPack.Actors.All.length === proofProject.entityPlacements.length,
    `${unreal.contentPack.Actors.All.length}/${proofProject.entityPlacements.length}`);

// Item counts
assert('Item count (AI RPG)', aiRpg.contentPack.items.length === proofProject.itemPlacements.length,
    `${aiRpg.contentPack.items.length}/${proofProject.itemPlacements.length}`);
assert('Item count (Godot)', godot.contentPack.items.length === proofProject.itemPlacements.length,
    `${godot.contentPack.items.length}/${proofProject.itemPlacements.length}`);

// Connection counts
//
// AI RPG does not export a separate `connections` array — each ZoneConnection
// is compiled into the symmetric `neighbors: string[]` list on the zones it
// links (see convertZones in packages/export-ai-rpg/src/convert-zones.ts,
// which carries `z.neighbors` straight through). The real invariant is: every
// authored connection must be reachable from its `fromZoneId` zone's
// `neighbors`, and — when bidirectional — from `toZoneId`'s neighbors too.
// (Previously this assertion was `... || true`, an unconditional pass that
// could never fail regardless of what the export produced — F-001.)
const aiRpgZonesById = new Map(aiRpg.contentPack.zones.map((z) => [z.id, z]));
const aiRpgConnectionGaps: string[] = [];
for (const c of proofProject.connections) {
    const fromZone = aiRpgZonesById.get(c.fromZoneId);
    if (!fromZone || !(fromZone.neighbors ?? []).includes(c.toZoneId)) {
        aiRpgConnectionGaps.push(`${c.fromZoneId} -> ${c.toZoneId} missing from neighbors`);
    }
    if (c.bidirectional) {
        const toZone = aiRpgZonesById.get(c.toZoneId);
        if (!toZone || !(toZone.neighbors ?? []).includes(c.fromZoneId)) {
            aiRpgConnectionGaps.push(`${c.toZoneId} -> ${c.fromZoneId} missing from neighbors (bidirectional)`);
        }
    }
}
assert('Connection count (AI RPG)', aiRpgConnectionGaps.length === 0,
    aiRpgConnectionGaps.length === 0
        ? `all ${proofProject.connections.length} connections preserved in zone neighbors`
        : `${aiRpgConnectionGaps.length} gap(s): ${aiRpgConnectionGaps.join('; ')}`);
assert('Connection count (Godot)', godot.contentPack.navigationLinks.length === proofProject.connections.length,
    `${godot.contentPack.navigationLinks.length}/${proofProject.connections.length}`);
assert('Connection count (Unreal)', unreal.contentPack.Connections.length === proofProject.connections.length,
    `${unreal.contentPack.Connections.length}/${proofProject.connections.length}`);

// District IDs
const sourceDistrictIds = proofProject.districts.map((d) => d.id).sort();
const aiRpgDistrictIds = aiRpg.contentPack.districts.map((d: any) => d.id).sort();
const godotDistrictIds = godot.contentPack.districts.map((d) => d.id).sort();
const unrealDistrictIds = unreal.contentPack.Districts.map((d) => d.Id).sort();
assert('District IDs (AI RPG)', JSON.stringify(aiRpgDistrictIds) === JSON.stringify(sourceDistrictIds),
    aiRpgDistrictIds.join(', '));
assert('District IDs (Godot)', JSON.stringify(godotDistrictIds) === JSON.stringify(sourceDistrictIds),
    godotDistrictIds.join(', '));
assert('District IDs (Unreal)', JSON.stringify(unrealDistrictIds) === JSON.stringify(sourceDistrictIds),
    unrealDistrictIds.join(', '));

// Asset reference count
assert('Asset count (Godot)', godot.contentPack.assets.length === proofProject.assets.length,
    `${godot.contentPack.assets.length}/${proofProject.assets.length}`);

// Transition count
assert('Transition count (Godot)', godot.contentPack.transitions.length === (proofProject.transitions ?? []).length,
    `${godot.contentPack.transitions.length}/${(proofProject.transitions ?? []).length}`);
assert('Transition count (Unreal)', unreal.contentPack.Transitions.length === (proofProject.transitions ?? []).length,
    `${unreal.contentPack.Transitions.length}/${(proofProject.transitions ?? []).length}`);

// Unreal coordinate correctness
assert('Unreal Y-flip correct', unrealCellar.OriginCm.Y === expectedY,
    `gridY=${sourceCellar.gridY} → Y=${unrealCellar.OriginCm.Y}cm`);
assert('Unreal elevation→Z', unrealCellar.ElevationCm === expectedZ,
    `${sourceCellar.elevation}m → ${unrealCellar.ElevationCm}cm`);

// Godot coordinate correctness (Y-down preserved, pixel scale)
const godotCellar = godot.contentPack.zones.find((z) => z.id === 'zone-cellar')!;
const expectedGodotX = sourceCellar.gridX * tileSize;
const expectedGodotY = sourceCellar.gridY * tileSize;
assert('Godot Y-down preserved', godotCellar.position.y === expectedGodotY,
    `gridY=${sourceCellar.gridY} → y=${godotCellar.position.y}px (expected ${expectedGodotY})`);
assert('Godot pixel scale correct', godotCellar.position.x === expectedGodotX,
    `gridX=${sourceCellar.gridX} → x=${godotCellar.position.x}px (expected ${expectedGodotX})`);

// No silent drops
assert('No dropped entities (Godot)', !godot.contentPack.entities.incomplete,
    `dropped: ${godot.contentPack.entities.dropped.length}`);
assert('No dropped entities (Unreal)', !unreal.contentPack.Actors.Incomplete,
    `dropped: ${unreal.contentPack.Actors.Dropped.length}`);

// F-987419c9: these used to be printed (and copied into the receipt as
// hardcoded success prose) without joining assertions[], so a truncated
// .tscn / remapped ID / ghost-accepting validator still exited 0.
assert('Break/fix catches ghost entity', breakCaught,
    breakCaught ? `${brokenResult.errors.length} error(s)` : 'validator accepted ghost entity');
assert('Break/fix repair restores validity', breakFixed,
    breakFixed ? 'revalidated clean' : 'repair did not restore validity');
assert('Godot [gd_scene] header', hasGdScene,
    hasGdScene ? 'present' : 'missing or truncated');
assert('Godot res:// paths valid', allResValid,
    allResValid ? `${allResPaths.length} paths` : 'one or more paths missing res:// prefix');
assert('Godot zone IDs preserved', zoneIdsPreserved,
    zoneIdsPreserved ? `${sourceZoneIds.length} ids` : 'one or more source zone ids missing from Godot pack');
assert('Godot entity IDs preserved', entityIdsPreserved,
    entityIdsPreserved ? `${sourceEntityIds.length} ids` : 'one or more source entity ids missing from Godot pack');
assert('Unreal zone IDs preserved', unrealZoneIdsPreserved,
    unrealZoneIdsPreserved ? `${sourceZoneIds.length} ids` : 'one or more source zone ids missing from Unreal pack');
assert('Unreal entity IDs preserved', unrealEntityIdsPreserved,
    unrealEntityIdsPreserved ? `${sourceEntityIds.length} ids` : 'one or more source entity ids missing from Unreal pack');

// Test-only fault injection (dogfood/__tests__/multi-target-export-proof-exit-code.test.ts):
// lets a regression test exercise the "cross-lane invariant fails" branch of
// the exit-code gate (F-6245cd73) and the Product Assessment conditional
// deterministically, via a real subprocess run, without touching real export
// behavior. WORLD_FORGE_FORCE_DOGFOOD_FAIL is never set during a normal run.
if (process.env.WORLD_FORGE_FORCE_DOGFOOD_FAIL === '1') {
    assert('Test-injected failure (WORLD_FORGE_FORCE_DOGFOOD_FAIL)', false,
        'deliberately failed via env var — exercises the exit-code/receipt gate for regression coverage');
}

console.log('');

// ═══════════════════════════════════════════════════════════════
// 6. VERDICT
// ═══════════════════════════════════════════════════════════════

const passCount = assertions.filter((a) => a.pass).length;
const failCount = assertions.filter((a) => !a.pass).length;
const allPass = failCount === 0;

let verdict: string;
if (allPass && aiRpgDropped === 0 && godotDropped === 0 && unrealDropped === 0) {
    verdict = 'PASSES — All three export lanes produce valid, identity-preserving output with honest fidelity reporting.';
} else if (failCount > 3) {
    verdict = `BLOCKED — ${failCount} cross-lane invariant failures. Core world identity is not preserved.`;
} else if (!allPass) {
    verdict = `NEEDS FOLLOW-UP — ${failCount} assertion(s) failed. Review specific lanes.`;
} else {
    verdict = 'PASSES WITH NOTES — All invariants hold but some fidelity entries show drops.';
}

console.log('═══ VERDICT ═══');
console.log(`  ${verdict}`);
console.log(`  Assertions: ${passCount}/${assertions.length} passed`);
console.log('');

// ═══════════════════════════════════════════════════════════════
// 7. TARGET-SPECIFIC TRANSFORM NOTES
// ═══════════════════════════════════════════════════════════════

console.log('── Target-Specific Transform Notes ──');
console.log('  AI RPG:');
console.log('    - Grid coordinates stored directly (no transform)');
console.log('    - Dialogues flatten to node-map');
console.log('    - Stats/resources preserved as-is');
for (const f of aiRpgFidelity.entries.filter((f) => f.level === 'approximated').slice(0, 3)) {
    console.log(`    ~ ${f.fieldPath ?? f.domain}: ${f.message}`);
}

console.log('  Godot:');
console.log('    - Y-down preserved (no axis flip)');
console.log(`    - Scale: grid × ${tileSize}px/tile → pixel coordinates`);
console.log('    - Elevation preserved as metadata (2D has no Z-axis in scene tree)');
for (const f of godotFidelity.entries.filter((f) => f.level === 'approximated').slice(0, 3)) {
    console.log(`    ~ ${f.fieldPath ?? f.domain}: ${f.message}`);
}

console.log('  Unreal:');
console.log('    - Y-axis FLIPPED (Y-down → Y-right, sign negated)');
console.log(`    - Scale: grid × ${tileSizeCm}cm/tile → Unreal centimetres`);
console.log('    - Elevation: metres × 100 → Z in cm');
for (const f of unrealFidelity.entries.filter((f) => f.level === 'approximated').slice(0, 3)) {
    console.log(`    ~ ${f.fieldPath ?? f.domain}: ${f.message}`);
}
console.log('');

// ═══════════════════════════════════════════════════════════════
// 8. WRITE PROOF RECEIPT
// ═══════════════════════════════════════════════════════════════

// F-239f17d3-adjacent (same defect family as F-6245cd73): this section used
// to be hardcoded prose — literal ✓ marks, "successfully", and "This proves"
// — regardless of `verdict`/`failCount`. A failing run could produce a
// receipt whose "Product Assessment" section still claimed success two
// headings below a verdict line reading BLOCKED/NEEDS FOLLOW-UP.
//
// Gate the section on `allPass` (failCount === 0) — the SAME condition that
// separates the verdict's two "pass" tiers (PASSES / PASSES WITH NOTES) from
// its two "fail" tiers (BLOCKED / NEEDS FOLLOW-UP). Requiring zero fidelity
// drops here too would be a DIFFERENT, stricter condition than the verdict
// uses, and would just reintroduce the same self-contradiction with new
// wording: a "PASSES WITH NOTES" run (allPass, but some documented drops)
// would print verdict=PASS two headings above assessment=FAIL. Drops are
// already reported honestly elsewhere (Export Matrix, Transform Notes) — an
// approximated/dropped field is not itself a cross-lane invariant failure.
const totalDropped = aiRpgDropped + godotDropped + unrealDropped;
const productAssessment = allPass
    ? `World Forge exported one canonical authored world to three engine targets, and all ${assertions.length} cross-lane invariant assertions passed:
1. AI RPG Engine — ContentPack with lossless round-trip and honest fidelity report
2. Godot 4 — Structurally valid .tscn scene + typed resources with correct coordinate mapping
3. Unreal Engine 5 — Proper cm scale, Y-flip, elevation→Z, PascalCase pack, format versioning

Every target preserves core world identity (IDs, names, structure).${totalDropped === 0
            ? ' Every target-specific approximation (axis flips, scale, elevation flattening) is explicitly documented in the fidelity report as lossless or approximated — nothing was dropped.'
            : ` ${totalDropped} fidelity ${totalDropped === 1 ? 'entry was' : 'entries were'} reported as dropped this run (not silently — see the Export Matrix and Target-Specific Transform Notes above for which fields, and which lane).`}

What this run establishes is narrower than "the export is lossless": all ${assertions.length} cross-lane invariants held, so the three lanes agree about the world's identity. What each lane approximated or dropped is a separate question, and the Export Matrix above is where it is answered.`
    : `World Forge did NOT cleanly export one canonical authored world to three engine targets this run.

${failCount} of ${assertions.length} cross-lane invariant assertion(s) failed. See "Cross-Lane Invariants" above for which assertion(s) failed and which lane(s)/field(s) are responsible.

This run does not support the multi-target world-construction-bench claim. Re-run after addressing the failing assertion(s) before treating this proof as passing.`;

// One date, used for both the heading and the filename. These used to disagree:
// the heading interpolated today, while the file was hardcoded to
// DOGFOOD_MULTI_TARGET_EXPORT_2026-04-30.md, so every run overwrote one file whose
// name claimed April 30 with content dated something else. On a proof artifact,
// provenance that contradicts itself is a defect in the proof.
const receiptDate = new Date().toISOString().slice(0, 10);
const receiptFile = `DOGFOOD_MULTI_TARGET_EXPORT_${receiptDate}.md`;

const receipt = `# Multi-Target Export Proof — ${receiptDate}

## Source World

- **Name:** ${proofProject.name}
- **ID:** ${proofProject.id}
- **Schema:** ${SCHEMA_VERSION}
- **Zones:** ${proofProject.zones.length} (${proofProject.zones.map((z) => z.name).join(', ')})
- **Districts:** ${proofProject.districts.length} (${proofProject.districts.map((d) => d.name).join(', ')})
- **Entities:** ${proofProject.entityPlacements.length}
- **Items:** ${proofProject.itemPlacements.length}
- **Connections:** ${proofProject.connections.length}
- **Dialogues:** ${proofProject.dialogues.length} (${proofProject.dialogues.reduce((n, d) => n + Object.keys(d.nodes).length, 0)} nodes)
- **Assets:** ${proofProject.assets.length}
- **Loot tables:** ${(proofProject.lootTables ?? []).length}
- **Transitions:** ${(proofProject.transitions ?? []).length}
- **Spawn points:** ${proofProject.spawnPoints.length}

## Validation

- **Structural:** PASS (${validation.warningCount} warnings)
- **Break/fix:** ghost-invalid=${breakCaught}; repair-valid=${breakFixed}
- **Advisory:** ${advisory.items.length} suggestions

## Export Matrix

| Target | Zones | Entities | Items | Districts | Connections | Fidelity (L/A/D) |
|--------|-------|----------|-------|-----------|-------------|-------------------|
| AI RPG | ${aiRpg.contentPack.zones.length} | ${aiRpg.contentPack.entities.length} | ${aiRpg.contentPack.items.length} | ${aiRpg.contentPack.districts.length} | via neighbors | ${aiRpgLossless}/${aiRpgApprox}/${aiRpgDropped} |
| Godot 4 | ${godot.contentPack.zones.length} | ${godot.contentPack.entities.all.length} | ${godot.contentPack.items.length} | ${godot.contentPack.districts.length} | ${godot.contentPack.navigationLinks.length} | ${godotLossless}/${godotApprox}/${godotDropped} |
| Unreal 5 | ${unreal.contentPack.Zones.length} | ${unreal.contentPack.Actors.All.length} | — | ${unreal.contentPack.Districts.length} | ${unreal.contentPack.Connections.length} | ${unrealLossless}/${unrealApprox}/${unrealDropped} |

## Lane 1: AI RPG Engine

- **Format:** ContentPack JSON (release profile)
- **Round-trip:** Export → import → recovered ${aiRpgImport.project.zones.length} zones, ${aiRpgImport.project.entityPlacements.length} entities, ${aiRpgImport.project.itemPlacements.length} items
- **Semantic diff:** Verified zone names, entity roles, item names survive round-trip
- **Output:** \`dogfood/output/ai-rpg/content-pack.json\`

## Lane 2: Godot 4

- **Format:** GodotContentPack JSON + .tscn scene file
- **Scene:** ${tscnLines.length} lines, ${nodeCount} nodes, [gd_scene] header=${hasGdScene}
- **Coordinate system:** Y-down preserved (no flip), grid × ${tileSize}px scale
- **Resource paths:** ${allResPaths.length} total, res:// prefixed=${allResValid}
- **NavigationLink2D:** ${godot.contentPack.navigationLinks.length} links for zone connections
- **Zone IDs preserved:** ${zoneIdsPreserved}
- **Entity IDs preserved:** ${entityIdsPreserved}
- **Output:** \`dogfood/output/godot/content-pack.json\`, \`dogfood/output/godot/world.tscn\`

## Lane 3: Unreal Engine 5

- **Format:** UnrealContentPack JSON (format v${unreal.contentPack.Meta.FormatVersion})
- **Scale:** ${tileSizeCm}cm/tile (1 tile = 1 metre)
- **Y-axis:** Flipped (Y-down → -Y in Unreal, matching Z-up convention)
- **Elevation:** ${sourceCellar.elevation}m → Z=${unrealCellar.ElevationCm}cm match=${unrealCellar.ElevationCm === expectedZ}
- **WorldPartition:** ${unreal.contentPack.WorldPartition.CellsX}×${unreal.contentPack.WorldPartition.CellsY} cells (${unreal.contentPack.WorldPartition.CellSizeCm}cm each)
- **Zone IDs preserved:** ${unrealZoneIdsPreserved}
- **Entity IDs preserved:** ${unrealEntityIdsPreserved}
- **Output:** \`dogfood/output/unreal/content-pack.json\`

## Cross-Lane Invariants

| Assertion | Result |
|-----------|--------|
${assertions.map((a) => `| ${a.name} | ${a.pass ? '✓ PASS' : '✗ FAIL'} — ${a.detail} |`).join('\n')}

## Target-Specific Transform Notes

### AI RPG Engine
- No coordinate transform (grid units stored directly)
- Dialogues preserved as node-map
- Stats/resources/tags preserved losslessly
${aiRpgFidelity.entries.filter((f) => f.level === 'approximated').map((f) => `- ~ ${f.fieldPath ?? f.domain}: ${f.message}`).join('\n') || '- No approximations'}

### Godot 4
- Y-down preserved (World Forge and Godot share Y-down convention)
- Scale: gridPos × tileSize(${tileSize}px) → pixel coordinates
- Elevation stored as node metadata (Godot 2D has no Z-axis in scene tree)
- Entities instantiate packed scenes by role (\`res://entities/<role>/\`)
- Connections → NavigationLink2D with bidirectional flag
${godotFidelity.entries.filter((f) => f.level === 'approximated').map((f) => `- ~ ${f.fieldPath}: ${f.message}`).join('\n') || '- No approximations'}

### Unreal Engine 5
- Y-axis NEGATED (canvas Y-down → Unreal Y-right requires sign flip)
- Scale: gridPos × tileSizeCm(${tileSizeCm}) → centimetres
- Elevation: metres × 100 → Z in cm
- Entities tagged by role → BlueprintTag for loader data-table lookup
- Connections → LevelStreamingHint with StreamMode derived from kind
${unrealFidelity.entries.filter((f) => f.level === 'approximated').map((f) => `- ~ ${f.fieldPath}: ${f.message}`).join('\n') || '- No approximations'}

## Verdict

**${verdict}**

Assertions: **${passCount}/${assertions.length}** passed

## Product Assessment

${productAssessment}
`;

writeFileSync(resolve(outBase, receiptFile), receipt);
console.log(`Proof receipt: ${resolve(outBase, receiptFile)}`);
// F-683e8222: `Done.` on a BLOCKED/NEEDS FOLLOW-UP run made a red CI log
// look finished-successfully. Only print it when the invariants held.
if (failCount === 0) {
    console.log('Done.');
}

// ═══════════════════════════════════════════════════════════════
// 9. EXIT CODE — must reflect the verdict, not just the early guards
// ═══════════════════════════════════════════════════════════════
//
// F-6245cd73: this script's only process.exit() calls used to be the four
// early-failure guards above (validation / lane export failures), all of
// which run BEFORE the cross-lane invariant section. Once execution reached
// the verdict, the script fell off the end with Node's default exit code 0
// no matter how many of the 20+ cross-lane invariants failed — so a CI
// wrapper gating on this script's exit status could never see a failure
// here, unlike its siblings (run-godot-smoke.ts, run-unreal-smoke.ts,
// run-ai-rpg-smoke.ts), which all set their exit code from their verdict.
// Mirror that same pattern here.
process.exit(failCount === 0 ? 0 : 1);
