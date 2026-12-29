/**
 * run-ai-rpg-smoke.ts — AI RPG Engine Runtime Smoke Test
 *
 * Proves: exported ContentPack is consumable by the AI RPG Engine runtime,
 * not merely round-trippable by World Forge's own importer.
 *
 * Pipeline:
 *   1. Export proof world → ContentPack + Manifest + PackMeta
 *   2. Engine schema validation (ALLOWED_PACK_KEYS-filtered full ContentPack
 *      via loadContent + checkContentPackConformance from @world-forge/export-ai-rpg/conformance)
 *   3. Cross-reference validation (validateRefs on full ALLOWED_PACK_KEYS pack)
 *   4. Pack registration (registerPack from @ai-rpg-engine/pack-registry) +
 *      createGame() actually invoked, not just registered
 *   5. Engine boot (createTestEngine from @ai-rpg-engine/core), loaded with
 *      traversalCore, each exported entity placed in its authored zoneId from
 *      placements, and a real player entity matching playerId
 *   6. Player spawns in start zone
 *   7. Zone traversal (store-level move to neighbor, and back)
 *   8. Engine tick advances; the 'move' verb is submitted through the
 *      engine's own dispatcher as the real player entity
 *   9. Real Engine.deserialize(serialized, { modules: [traversalCore], ruleset })
 *      verifying restored location, tick, and entity state
 *  10. Runtime semantic policy conformance (entryGate refusal, hazardBlocksEntry
 *      drift check against traversalCore, and honest policy verdict reporting)
 *
 * Usage:
 *   npx tsx dogfood/run-ai-rpg-smoke.ts [--out <dir>]
 */

import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { exportToEngine, type ExportResult } from '../packages/export-ai-rpg/src/index.js';
import { checkContentPackConformance } from '../packages/export-ai-rpg/src/conformance.js';
import { SCHEMA_VERSION } from '../packages/schema/src/index.js';
import { proofProject } from './worlds/multi-target-proof.js';

import type { ContentPack, LoadResult, RefsResult } from '@ai-rpg-engine/content-schema';
import type { PackEntry } from '@ai-rpg-engine/pack-registry';
import type {
    Engine,
    EngineModule,
    HarnessOptions,
    RulesetDefinition,
    TestEngine,
} from '@ai-rpg-engine/core';
import type {
    applyStatus as ApplyStatusFn,
    createTraversalCore as CreateTraversalCoreFn,
    hazardBlocksEntry as HazardBlocksEntryFn,
    registerStatusDefinitions as RegisterStatusDefinitionsFn,
    registerTypedHazards as RegisterTypedHazardsFn,
    removeStatus as RemoveStatusFn,
    unregisterTypedHazards as UnregisterTypedHazardsFn,
} from '@ai-rpg-engine/modules';
import type { bootContentPack as BootContentPackFn } from '@ai-rpg-engine/modules/host';
import type { createEquipmentModuleRegistry as CreateEquipmentModuleRegistryFn } from '@ai-rpg-engine/equipment';

const __dirname = typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : dirname(fileURLToPath(import.meta.url));

function parseOutDir(argv: string[], defaultDir: string): string {
    let customOut: string | undefined;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') {
            console.log('Usage: npx tsx dogfood/run-ai-rpg-smoke.ts [--out <dir>]');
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
    const target = customOut ?? defaultDir;
    if (existsSync(target) && !statSync(target).isDirectory()) {
        console.error(`Error: --out path "${target}" exists and is not a directory`);
        process.exit(1);
    }
    return target;
}

const outDir = parseOutDir(process.argv.slice(2), resolve(__dirname, 'output', 'ai-rpg-smoke'));

let ALLOWED_PACK_KEYS: readonly string[];
let loadContent: (pack: ContentPack) => LoadResult;
let validateRefs: (pack: ContentPack) => RefsResult;
let registerPack: (entry: PackEntry) => void;
let getPack: (id: string) => PackEntry | undefined;
let clearRegistry: () => void;
let createTestEngine: (options: HarnessOptions) => TestEngine;
let EngineClass: typeof Engine;
let traversalCore: EngineModule;
let createTraversalCore: typeof CreateTraversalCoreFn;
let hazardBlocksEntry: typeof HazardBlocksEntryFn;
let registerTypedHazards: typeof RegisterTypedHazardsFn;
let unregisterTypedHazards: typeof UnregisterTypedHazardsFn;
let applyStatus: typeof ApplyStatusFn;
let registerStatusDefinitions: typeof RegisterStatusDefinitionsFn;
let removeStatus: typeof RemoveStatusFn;
let bootContentPack: typeof BootContentPackFn;
let createEquipmentModuleRegistry: typeof CreateEquipmentModuleRegistryFn;

async function loadEngineModules() {
    const cs = await import('@ai-rpg-engine/content-schema');
    ALLOWED_PACK_KEYS = cs.ALLOWED_PACK_KEYS;
    loadContent = cs.loadContent;
    validateRefs = cs.validateRefs;

    const pr = await import('@ai-rpg-engine/pack-registry');
    registerPack = pr.registerPack;
    getPack = pr.getPack;
    clearRegistry = pr.clearRegistry;

    const ec = await import('@ai-rpg-engine/core');
    createTestEngine = ec.createTestEngine;
    EngineClass = ec.Engine;

    const mods = await import('@ai-rpg-engine/modules');
    traversalCore = mods.traversalCore;
    createTraversalCore = mods.createTraversalCore;
    hazardBlocksEntry = mods.hazardBlocksEntry;
    registerTypedHazards = mods.registerTypedHazards;
    unregisterTypedHazards = mods.unregisterTypedHazards;
    applyStatus = mods.applyStatus;
    registerStatusDefinitions = mods.registerStatusDefinitions;
    removeStatus = mods.removeStatus;

    const host = await import('@ai-rpg-engine/modules/host');
    bootContentPack = host.bootContentPack;

    const eq = await import('@ai-rpg-engine/equipment');
    createEquipmentModuleRegistry = eq.createEquipmentModuleRegistry;
}

function projectAllowedContentPack(
    rawPack: Record<string, unknown>,
    allowedKeys: readonly string[],
): { projected: ContentPack; unknownKeys: string[]; includedKeys: string[] } {
    const allowedSet = new Set<string>(allowedKeys);
    const projected: Record<string, unknown> = {};
    const unknownKeys: string[] = [];
    const includedKeys: string[] = [];
    for (const [key, value] of Object.entries(rawPack)) {
        if (value === undefined) continue;
        if (allowedSet.has(key)) {
            projected[key] = value;
            includedKeys.push(key);
        } else {
            unknownKeys.push(key);
        }
    }
    return {
        projected: projected as ContentPack,
        unknownKeys: unknownKeys.sort(),
        includedKeys: includedKeys.sort(),
    };
}

// ── Tracking ─────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const results: { label: string; ok: boolean; detail?: string }[] = [];

function assert(condition: boolean, label: string, detail?: string): void {
    if (condition) {
        passed++;
        results.push({ label, ok: true });
        console.log(`    ✓ ${label}`);
    } else {
        failed++;
        results.push({ label, ok: false, detail });
        console.log(`    ✗ ${label}${detail ? ': ' + detail : ''}`);
    }
}

// ── Main ─────────────────────────────────────────────────────
async function main() {
    await loadEngineModules();

    console.log('═══ AI RPG ENGINE RUNTIME SMOKE ═══\n');

    // Step 1: Export
    console.log('── 1. Export proof world ──');
    const exportResult = process.env.WORLD_FORGE_FORCE_AI_RPG_EXPORT_FAIL === '1'
        ? {
            success: false as const,
            errors: [{ path: 'forced-export-fail', message: 'WORLD_FORGE_FORCE_AI_RPG_EXPORT_FAIL' }],
        }
        : exportToEngine(proofProject);
    if (!exportResult.success) {
        console.error('  ✗ Export failed:');
        for (const e of exportResult.errors) console.error(`    ${e.path ?? '(root)'}: ${e.message}`);
        process.exit(1);
    }
    const result = exportResult as ExportResult;
    console.log(`  ✓ Export succeeded`);
    console.log(`    Zones: ${result.contentPack.zones.length}`);
    console.log(`    Entities: ${result.contentPack.entities.length}`);
    console.log(`    Placements: ${result.contentPack.placements.length}`);
    console.log(`    Dialogues: ${result.contentPack.dialogues.length}`);
    console.log(`    Items: ${result.contentPack.items.length}`);

    // Step 2: Engine schema validation & full ALLOWED_PACK_KEYS conformance
    console.log('\n── 2. Engine content-schema validation (full ALLOWED_PACK_KEYS) ──');
    const { projected: enginePack, unknownKeys, includedKeys } = projectAllowedContentPack(
        result.contentPack as unknown as Record<string, unknown>,
        ALLOWED_PACK_KEYS,
    );
    assert(
        unknownKeys.length === 0,
        'no_unknown_top_level_pack_keys',
        unknownKeys.length === 0 ? undefined : `unexpected keys: ${unknownKeys.join(', ')}`,
    );
    console.log(`    Projected ALLOWED_PACK_KEYS (${includedKeys.length}): ${includedKeys.join(', ')}`);

    const conformance = checkContentPackConformance(result);
    const engineSchemaVersion = conformance.engineSchemaVersion;
    console.log(`    @ai-rpg-engine/content-schema version: ${engineSchemaVersion}`);
    assert(
        conformance.ok,
        'checkContentPackConformance_ok',
        conformance.ok ? undefined : conformance.errors.join('; '),
    );
    assert(
        conformance.hash.ok,
        'content_hash_parity_ok',
        conformance.hash.ok ? undefined : conformance.hash.message,
    );

    const loadResult = loadContent(enginePack);
    assert(loadResult.ok, 'loadContent_ok', loadResult.ok ? undefined : loadResult.summary);
    console.log(`    Summary: ${loadResult.summary}`);
    if (!loadResult.ok) {
        for (const err of loadResult.errors.slice(0, 10)) {
            console.log(`      - ${err.path}: ${err.message}`);
        }
    }

    // Step 3: Cross-reference validation on full pack
    console.log('\n── 3. Cross-reference validation ──');
    const refResult = validateRefs(enginePack);
    assert(
        refResult.ok,
        'validateRefs_ok',
        refResult.ok ? undefined : `${refResult.errors.length} ref errors`,
    );
    if (!refResult.ok) {
        for (const err of refResult.errors.slice(0, 5)) {
            console.log(`      - ${err.path}: ${err.message}`);
        }
    }

    // Step 4: Pack registration
    console.log('\n── 4. Pack registry ──');
    clearRegistry();
    const ruleset: RulesetDefinition = {
        id: 'standard-v1',
        name: 'Standard',
        version: '1.0.0',
        stats: [],
        resources: [],
        verbs: [],
        formulas: [],
        defaultModules: result.manifest.modules,
        progressionModels: [],
    };
    const packEntry: PackEntry = {
        meta: result.packMeta,
        manifest: result.manifest,
        ruleset,
        createGame: (seed?: number) => new EngineClass({
            manifest: result.manifest,
            seed: seed ?? 42,
            modules: [traversalCore],
            ruleset,
        }),
    };
    let registrationOk = true;
    try {
        registerPack(packEntry);
    } catch (err) {
        registrationOk = false;
        assert(false, 'registerPack_succeeds', String(err));
    }
    if (registrationOk) {
        assert(true, 'registerPack_succeeds');
        const retrieved = getPack(proofProject.id);
        assert(retrieved !== undefined, 'getPack_retrieves_by_id');
        assert(retrieved?.meta.name === proofProject.name, 'pack_name_matches');

        if (retrieved) {
            if (typeof retrieved.createGame !== 'function') {
                assert(
                    false,
                    'createGame_boots_engine',
                    'PackEntry.createGame is absent — playable entry requires a createGame factory',
                );
            } else {
                try {
                    const game = retrieved.createGame(7);
                    assert(
                        game instanceof EngineClass,
                        'createGame_boots_engine',
                        `expected an Engine instance, got ${typeof game}`,
                    );
                } catch (err) {
                    assert(false, 'createGame_boots_engine', String(err));
                }
            }
        }
    }

    // Step 5: Engine boot with authored placement zoneIds + real player entity
    console.log('\n── 5. Engine boot ──');
    const defaultSpawn = result.contentPack.spawnPoints.find((s) => s.isDefault)
        ?? result.contentPack.spawnPoints[0];
    const startZone = result.contentPack.zones.find((z) => z.id === defaultSpawn?.zoneId)
        ?? result.contentPack.zones[0];

    const zones = result.contentPack.zones.map((z) => ({
        id: z.id,
        roomId: z.id,
        name: z.name,
        tags: z.tags ?? [],
        neighbors: z.neighbors ?? [],
        light: z.light,
        noise: z.noise,
        hazards: z.hazards,
        interactables: z.interactables,
        ...(z.entryGate ? { entryGate: z.entryGate } : {}),
        ...(z.hazardRefs ? { hazardRefs: z.hazardRefs } : {}),
    }));

    const placementByEntityId = new Map<string, string>();
    for (const p of result.contentPack.placements) {
        placementByEntityId.set(p.entityId, p.zoneId);
    }

    const missingPlacements = result.contentPack.entities
        .filter((e) => !placementByEntityId.has(e.id))
        .map((e) => e.id);
    assert(
        missingPlacements.length === 0,
        'all_entities_have_authored_placements',
        missingPlacements.length === 0 ? undefined : `missing placements for: ${missingPlacements.join(', ')}`,
    );

    const exportedEntities = result.contentPack.entities.map((e) => ({
        id: e.id,
        blueprintId: e.id,
        type: e.type,
        name: e.name,
        tags: e.tags ?? [],
        stats: e.baseStats ?? {},
        resources: e.baseResources ?? {},
        statuses: [],
        inventory: e.inventory ?? [],
        zoneId: placementByEntityId.get(e.id) ?? startZone.id,
    }));

    const playerId = 'player-1';
    const playerEntity = {
        id: playerId,
        blueprintId: playerId,
        type: 'player',
        name: 'Dustwalk Wanderer',
        tags: ['player'],
        stats: { vigor: 5, instinct: 5, will: 5 },
        resources: { hp: 30 },
        statuses: [],
        inventory: [] as string[],
        zoneId: startZone.id,
    };

    const allEntities = [playerEntity, ...exportedEntities];

    let engine: TestEngine;
    try {
        engine = createTestEngine({
            modules: [traversalCore],
            zones,
            entities: allEntities,
            playerId,
            startZone: startZone.id,
            seed: 42,
        });
        assert(true, 'engine_boots');
    } catch (err) {
        assert(false, 'engine_boots', String(err));
        writeReceipt(engineSchemaVersion);
        process.exit(1);
    }

    // Verify exported entities were hydrated in their authored placement zones (not all clobbered to startZone)
    const distinctEntityZones = new Set(exportedEntities.map((e) => engine.entity(e.id).zoneId));
    assert(
        distinctEntityZones.size > 1,
        'exported_entities_preserve_authored_zoneIds',
        `distinct zones=${[...distinctEntityZones].join(', ')}`,
    );
    for (const e of exportedEntities) {
        const expectedZoneId = placementByEntityId.get(e.id)!;
        const actualZoneId = engine.entity(e.id).zoneId;
        if (actualZoneId !== expectedZoneId) {
            assert(
                false,
                `entity_${e.id}_authored_zone`,
                `expected "${expectedZoneId}", got "${actualZoneId}"`,
            );
        }
    }
    assert(
        engine.entity(playerId).zoneId === startZone.id,
        'player_entity_hydrated_matching_playerId',
        `playerId="${playerId}" zoneId="${engine.entity(playerId).zoneId}"`,
    );

    // Step 6: Player location
    console.log('\n── 6. Player spawn ──');
    assert(
        engine.world.locationId === startZone.id,
        'player_in_start_zone',
        `expected "${startZone.id}", got "${engine.world.locationId}"`,
    );
    assert(engine.currentZone().id === startZone.id, 'currentZone_matches');

    // Step 7: Zone traversal
    console.log('\n── 7. Zone traversal ──');
    const neighborId = zones[0].neighbors[0];
    if (neighborId) {
        engine.store.setPlayerLocation(neighborId);
        assert(
            engine.world.locationId === neighborId,
            'player_moved_to_neighbor',
            `now in "${engine.world.locationId}"`,
        );
        engine.store.setPlayerLocation(startZone.id);
        assert(engine.world.locationId === startZone.id, 'player_returned_to_start');
    } else {
        assert(false, 'has_neighbor_zone', 'start zone has no neighbors');
    }

    // Step 8: Engine tick & real player 'move' dispatch
    console.log('\n── 8. Engine tick & player move dispatch ──');
    const tickBefore = engine.tick;
    engine.store.advanceTick();
    assert(engine.tick === tickBefore + 1, 'tick_advances');

    try {
        const available = engine.getAvailableActions();
        console.log(`    Available actions: ${available.length > 0 ? available.join(', ') : '(none)'}`);
        assert(
            available.includes('move'),
            'traversal_verb_registered',
            `expected "move" among registered verbs, got: ${available.join(', ') || '(none)'}`,
        );
    } catch (err) {
        assert(false, 'traversal_verb_registered', String(err));
    }

    if (neighborId) {
        try {
            const events = engine.submitAction('move', { targetIds: [neighborId] });
            const entered = events.some((e) => e.type === 'world.zone.entered');
            assert(
                entered,
                'move_action_succeeds',
                entered ? undefined : `events: ${events.map((e) => e.type).join(', ') || '(none)'}`,
            );
            assert(
                engine.world.locationId === neighborId && engine.entity(playerId).zoneId === neighborId,
                'move_action_updates_location',
                `world.locationId="${engine.world.locationId}", player.zoneId="${engine.entity(playerId).zoneId}"`,
            );
        } catch (err) {
            assert(false, 'move_action_succeeds', String(err));
        }
    } else {
        assert(false, 'move_action_succeeds', 'no neighbor to move to');
    }

    // Step 9: Real Engine.deserialize() state restoration proof
    console.log('\n── 9. State persistence (Engine.deserialize) ──');
    try {
        const expectedLocation = engine.world.locationId;
        const expectedTick = engine.tick;
        const expectedPlayerZone = engine.entity(playerId).zoneId;
        const serialized = engine.serialize();
        assert(typeof serialized === 'string' && serialized.length > 0, 'serialize_produces_state');
        const parsed = JSON.parse(serialized) as Record<string, unknown>;
        const stateKeys = Object.keys(parsed);
        console.log(`    State keys: ${stateKeys.join(', ')}`);
        assert(parsed.world != null && typeof parsed.world === 'object', 'serialized_state_has_world');
        assert(stateKeys.length >= 2, 'serialized_state_non_trivial', `keys=${stateKeys.length}`);

        const restored = EngineClass.deserialize(serialized, {
            modules: [traversalCore],
            ruleset,
        });
        assert(
            restored instanceof EngineClass,
            'deserialize_returns_engine_instance',
        );
        assert(
            restored.world.locationId === expectedLocation,
            'deserialize_restores_location',
            `expected "${expectedLocation}", got "${restored.world.locationId}"`,
        );
        assert(
            restored.tick === expectedTick,
            'deserialize_restores_tick',
            `expected ${expectedTick}, got ${restored.tick}`,
        );
        const restoredPlayer = restored.world.entities[playerId];
        assert(
            restoredPlayer?.zoneId === expectedPlayerZone,
            'deserialize_restores_player_zone',
            `expected "${expectedPlayerZone}", got "${restoredPlayer?.zoneId}"`,
        );
        const allAuthoredZonesRestored = exportedEntities.every(
            (e) => restored.world.entities[e.id]?.zoneId === placementByEntityId.get(e.id),
        );
        assert(
            allAuthoredZonesRestored,
            'deserialize_restores_exported_entity_zones',
        );
    } catch (err) {
        assert(false, 'serialize_and_deserialize_state', String(err));
    }

    // Step 10: Semantic policy conformance proofs (F-a749e0a3)
    console.log('\n── 10. Runtime semantic policy proofs ──');
    // 10a. ZoneState.entryGate refuses unmet entry into zone-gate from zone-market
    if (engine.world.locationId === 'zone-market') {
        const gateRefusal = engine.submitAction('move', { targetIds: ['zone-gate'] });
        assert(
            gateRefusal.some((e) => e.type === 'world.zone.gate.refused') &&
                engine.world.locationId === 'zone-market',
            'entryGate_refuses_unmet_entry',
            `events=${gateRefusal.map((e) => e.type).join(', ')} loc=${engine.world.locationId}`,
        );
    }
    // 10b. Verify 4.3.0 bootContentPack (bare + equipment-core registry) & enforced hazard passability
    const bootPlayerId = result.contentPack.playerTemplate ? undefined : exportedEntities[0]?.id;
    const bareBoot = bootContentPack(enginePack, {
        manifest: result.manifest,
        seed: 42,
        ...(bootPlayerId ? { playerId: bootPlayerId } : {}),
    });
    try {
        assert(
            bareBoot.ok && bareBoot.gateResult?.ok === true,
            'bootContentPack_bare_ok_with_optional_equipment',
            bareBoot.ok ? undefined : JSON.stringify(bareBoot.errors),
        );
    } finally {
        bareBoot.dispose();
    }
    const eqBoot = bootContentPack(enginePack, {
        manifest: result.manifest,
        seed: 42,
        ...(bootPlayerId ? { playerId: bootPlayerId } : {}),
        moduleRegistry: createEquipmentModuleRegistry({
            statuses: {
                registerDefinitions: registerStatusDefinitions,
                apply: applyStatus,
                remove: removeStatus,
            },
        }),
    });
    try {
        const hasEquip = eqBoot.engine.moduleManager.getModules().some((m) => m.id === 'equipment-core');
        assert(
            eqBoot.ok && eqBoot.gateResult?.ok === true && hasEquip,
            'bootContentPack_with_equipment_registry_ok',
            `ok=${String(eqBoot.ok)}, hasEquip=${String(hasEquip)}`,
        );
    } finally {
        eqBoot.dispose();
    }

    const hazardEnforcedEngine = createTestEngine({
        modules: [createTraversalCore({ enforceHazardPassability: true })],
        zones: [
            { id: 'z-a', roomId: 'z-a', name: 'A', tags: [], neighbors: ['z-b'], light: 5, noise: 1 },
            { id: 'z-b', roomId: 'z-b', name: 'B', tags: [], neighbors: ['z-a'], light: 5, noise: 1, hazardRefs: ['haz-block'] },
        ],
        entities: [{
            id: 'p-1', blueprintId: 'p-1', type: 'player', name: 'Tester',
            tags: ['player'], stats: {}, resources: { hp: 20 }, statuses: [], inventory: [], zoneId: 'z-a',
        }],
        playerId: 'p-1',
        startZone: 'z-a',
        seed: 7,
    });
    const driftGameId = hazardEnforcedEngine.store.state.meta.gameId;
    registerTypedHazards(
        driftGameId,
        [{
            id: 'haz-block',
            name: 'Impassable Chasm',
            effects: [{ kind: 'damage', amount: 5, tickOn: 'turn-end' }],
            trigger: 'on-enter',
            passable: 'never',
            blocksVision: false,
            tags: ['pit'],
        }],
        { 'z-b': ['haz-block'] },
    );
    try {
        const hBlock = hazardBlocksEntry(
            hazardEnforcedEngine.store.state,
            'z-b',
            hazardEnforcedEngine.entity('p-1'),
        );
        const hMove = hazardEnforcedEngine.submitAction('move', { targetIds: ['z-b'] });
        assert(
            hBlock.blocked === true &&
                hMove.some((e) => e.type === 'world.zone.gate.refused') &&
                hazardEnforcedEngine.world.locationId === 'z-a',
            'hazardBlocksEntry_enforced_in_traversalCore_430',
            `hazardBlocksEntry.blocked=${String(hBlock.blocked)}, moveEvents=${hMove.map((e) => e.type).join(', ')}, loc=${hazardEnforcedEngine.world.locationId}`,
        );
    } finally {
        unregisterTypedHazards(driftGameId);
    }

    // 10c. Verify semantic policy ledger honestly records active lossy mappings & 4.3.0 preserved verdicts
    const verdictsById = new Map((result.fidelity.policyVerdicts ?? []).map((v) => [v.mappingId, v]));
    assert(
        verdictsById.get('district.safety-to-surveillance')?.effectiveAction === 'approximated' &&
            verdictsById.get('item.consumable-to-trinket')?.effectiveAction === 'approximated' &&
            verdictsById.get('entity.spawn-condition-ignored')?.effectiveAction === 'preserved',
        'policy_verdicts_honestly_report_lossy_and_preserved_mappings',
        `verdicts=${[...verdictsById.entries()].map(([k, v]) => `${k}=${v.effectiveAction}`).join(', ')}`,
    );

    if (process.env.WORLD_FORGE_FORCE_AI_RPG_FAIL === '1') {
        assert(false, 'test_injected_failure', 'WORLD_FORGE_FORCE_AI_RPG_FAIL');
    }

    // ── Verdict ──────────────────────────────────────────────────
    console.log(`\n═══ VERDICT: ${failed === 0 ? 'PASS' : 'FAIL'} ═══`);
    console.log(`  Assertions: ${passed}/${passed + failed} passed`);

    writeReceipt(engineSchemaVersion);
    process.exit(failed === 0 ? 0 : 1);

    function writeReceipt(schemaVer: string): void {
        mkdirSync(outDir, { recursive: true });
        const ts = new Date().toISOString();
        const verdict = failed === 0 ? 'PASS' : 'FAIL';

        const receipt = `# AI RPG Engine Runtime Smoke — ${verdict}

**Date:** ${ts}
**Proof world:** Dustwalk — Multi-Target Proof (proof-dustwalk)
**Schema:** ${SCHEMA_VERSION}
**Engine content-schema version:** ${schemaVer}
**Engine packages:**
- @ai-rpg-engine/content-schema (${schemaVer})
- @ai-rpg-engine/core
- @ai-rpg-engine/pack-registry
- @ai-rpg-engine/modules (traversalCore + hazardBlocksEntry drift check)

## Pipeline

1. World Forge export → ContentPack
2. Full ALLOWED_PACK_KEYS ContentPack validation via loadContent() + checkContentPackConformance()
3. Cross-reference validation (validateRefs) on full pack
4. Pack registration (registerPack + getPack) + createGame() actually invoked
5. Engine boot (createTestEngine) with traversalCore, authored placement zoneIds, and real player entity
6. Player spawn in start zone
7. Zone traversal (store-level move + return)
8. Engine tick advance + 'move' verb submitted as real player entity
9. Real Engine.deserialize() verifying restored location, tick, player & entity zones
10. Runtime semantic policy conformance (entryGate, hazardBlocksEntry drift, policy verdicts)

## Assertions (${passed} passed, ${failed} failed)

${results.map((r) => `- ${r.ok ? '✓' : '✗'} ${r.label}${r.detail ? ': ' + r.detail : ''}`).join('\n')}

## Content Counts

| Metric | Value |
|--------|-------|
| Zones | ${result.contentPack.zones.length} |
| Entities | ${result.contentPack.entities.length} |
| Placements | ${result.contentPack.placements.length} |
| Dialogues | ${result.contentPack.dialogues.length} |
| Items | ${result.contentPack.items.length} |
| Districts | ${result.contentPack.districts.length} |

## Verdict

**${verdict}**

${verdict === 'PASS'
                ? 'Exported full ALLOWED_PACK_KEYS ContentPack is consumable by the AI RPG Engine runtime. Engine boots with authored entity placements and real player entity, moves via traversalCore, restores cleanly through Engine.deserialize(), and passes semantic policy conformance checks.'
                : 'Engine could not fully consume the exported ContentPack. See failures above.'}
`;

        const receiptPath = resolve(outDir, `DOGFOOD_AI_RPG_RUNTIME_SMOKE_${ts.slice(0, 10)}.md`);
        writeFileSync(receiptPath, receipt, 'utf-8');
        console.log(`\nReceipt: ${receiptPath}`);
    }
}

main().catch((err) => { console.error(err); process.exit(1); });
