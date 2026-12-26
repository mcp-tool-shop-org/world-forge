// import-entities.ts — engine EntityBlueprint[] → schema EntityPlacement[]

import type { EntityPlacement, EntityRole } from '@world-forge/schema';
import { formatConditionSpec } from '@world-forge/schema';
import type { EntityBlueprint } from '@ai-rpg-engine/content-schema';
import type { FidelityEntry } from './fidelity.js';
import type { ExportedPlacement } from './convert-placements.js';
import { UNRESOLVED_FACTION_TAG_PREFIX } from './convert-entities.js';

/** Tags injected per authored role during export — only tags injected by the resolved role are stripped on import. */
const ROLE_INJECTED_TAGS_BY_ROLE: Record<EntityRole, ReadonlySet<string>> = {
  'npc': new Set(),
  'enemy': new Set(['hostile']),
  'merchant': new Set(['merchant', 'trader']),
  'quest-giver': new Set(['quest-giver']),
  'companion': new Set(['recruitable', 'companion']),
  'boss': new Set(['hostile', 'boss', 'elite']),
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Reverse-map engine type + tags → author EntityRole.
 * F-7c0e49af: Check `type === 'enemy'` before NPC-only role tags so an authored
 * enemy carrying a tag like `'trader'` does not flip to `role: 'merchant'`.
 */
function reverseRole(type: string, tags: string[]): EntityRole {
  const tagSet = new Set(tags);
  if (type === 'enemy') {
    return tagSet.has('boss') ? 'boss' : 'enemy';
  }
  if (tagSet.has('companion') || tagSet.has('recruitable')) return 'companion';
  if (tagSet.has('merchant') || tagSet.has('trader')) return 'merchant';
  if (tagSet.has('quest-giver')) return 'quest-giver';
  return 'npc';
}

export function importEntities(
  engineEntities: EntityBlueprint[],
  zoneIds: string[],
  // F-5a257bc8 (swarm wave-2, headline fix): the C3/P1 export channel
  // `ContentPack.placements[]` carries the REAL authored zoneId (and compiled
  // spawnCondition) for every entity — populated correctly on export
  // (export.ts, convert-placements.ts) but never read here, so every import
  // fell back to round-robin and then claimed "original zones unknown" even
  // when they were sitting right there in the pack. `placements` is OPTIONAL
  // so a legacy/hand-built pack lacking this channel still round-robins
  // exactly as before — that is the only case round-robin is still correct.
  placements?: ExportedPlacement[],
  knownFactionIds?: ReadonlySet<string>,
): { placements: EntityPlacement[]; warnings: string[]; fidelity: FidelityEntry[] } {
  const warnings: string[] = [];
  const fidelity: FidelityEntry[] = [];
  const placementResults: EntityPlacement[] = [];

  const validEntities: EntityBlueprint[] = [];
  const rawEntities = Array.isArray(engineEntities) ? engineEntities : [];
  for (let i = 0; i < rawEntities.length; i++) {
    const entry = rawEntities[i];
    if (isPlainObject(entry)) {
      validEntities.push(entry as EntityBlueprint);
    } else {
      fidelity.push({
        level: 'dropped',
        domain: 'entities',
        severity: 'warning',
        fieldPath: `entities[${i}]`,
        message: `Malformed non-object entry at entities[${i}] dropped on import.`,
        reason: 'malformed-entry-dropped',
      });
    }
  }

  const knownEntityIds = new Set<string>();
  const blueprintCountById = new Map<string, number>();
  for (const eb of validEntities) {
    const id = typeof eb.id === 'string' ? eb.id : eb.id !== undefined && eb.id !== null ? String(eb.id) : '';
    knownEntityIds.add(id);
    blueprintCountById.set(id, (blueprintCountById.get(id) ?? 0) + 1);
  }

  // F-56ad2937: Group placements[] by entityId so 1 blueprint -> N placements
  // expands into N EntityPlacements, and report orphan placements referencing
  // unknown blueprint IDs as dropped instead of silently discarding them.
  const placementsById = new Map<string, ExportedPlacement[]>();
  if (Array.isArray(placements)) {
    for (let idx = 0; idx < placements.length; idx++) {
      const p = placements[idx];
      if (!isPlainObject(p)) {
        fidelity.push({
          level: 'dropped',
          domain: 'entities',
          severity: 'warning',
          fieldPath: `placements[${idx}]`,
          message: `Malformed non-object entry at placements[${idx}] dropped on import.`,
          reason: 'malformed-entry-dropped',
        });
        continue;
      }
      const pEntityId = typeof p.entityId === 'string' ? p.entityId : p.entityId !== undefined && p.entityId !== null ? String(p.entityId) : '';
      if (!pEntityId || !knownEntityIds.has(pEntityId)) {
        const pZone = typeof p.zoneId === 'string' ? p.zoneId : String(p.zoneId ?? '');
        const msg = `Placement at placements[${idx}] references unknown entityId '${pEntityId || '(missing)'}' (zone '${pZone}') — dropped on import because no matching blueprint exists in entities[].`;
        warnings.push(msg);
        fidelity.push({
          level: 'dropped',
          domain: 'entities',
          severity: 'warning',
          ...(pEntityId ? { entityId: pEntityId } : {}),
          fieldPath: `placements[${idx}]`,
          message: msg,
          reason: 'orphan-entity-placement-dropped',
        });
        continue;
      }
      const group = placementsById.get(pEntityId);
      if (group) group.push(p as unknown as ExportedPlacement);
      else placementsById.set(pEntityId, [p as unknown as ExportedPlacement]);
    }
  }

  // EB-008: Informational fidelity entry when no entities to import
  if (validEntities.length === 0) {
    fidelity.push({
      level: 'lossless', domain: 'entities', severity: 'info',
      message: 'No entities in content pack — imported world will have no NPCs or encounters.',
      reason: 'no-entities-in-source',
    });
  }

  const seenBlueprintsById = new Map<string, number>();

  for (let i = 0; i < validEntities.length; i++) {
    const eb = validEntities[i];
    const ebId = typeof eb.id === 'string' ? eb.id : eb.id !== undefined && eb.id !== null ? String(eb.id) : '';
    const ebName = typeof eb.name === 'string' ? eb.name : eb.name !== undefined && eb.name !== null ? String(eb.name) : ebId;
    const ebType = typeof eb.type === 'string' ? eb.type : 'npc';
    const rawTags = Array.isArray(eb.tags) ? eb.tags.filter((t): t is string => typeof t === 'string') : [];
    const role = reverseRole(ebType, rawTags);
    const injectedForRole = ROLE_INJECTED_TAGS_BY_ROLE[role];

    // Strip role-injected tags (for the resolved role only) and faction:* / dialogue:* tags
    let factionId: string | undefined;
    let unknownFactionDropped = false;
    const unresolvedFactionIds: string[] = [];
    let dialogueIdFromTag: string | undefined;
    const authorTags: string[] = [];
    for (const tag of rawTags) {
      if (tag.startsWith(UNRESOLVED_FACTION_TAG_PREFIX)) {
        unresolvedFactionIds.push(tag.slice(UNRESOLVED_FACTION_TAG_PREFIX.length));
      } else if (tag.startsWith('faction:')) {
        const rawFaction = tag.slice(8);
        if (rawFaction === '' || (rawFaction === 'UNKNOWN' && !knownFactionIds?.has('UNKNOWN'))) {
          unknownFactionDropped = true;
        } else {
          factionId = rawFaction;
        }
      } else if (tag.startsWith('dialogue:')) {
        dialogueIdFromTag = tag.slice(9);
      } else if (!injectedForRole.has(tag)) {
        authorTags.push(tag);
      }
    }

    const queue = placementsById.get(ebId);
    const totalBlueprintsForId = blueprintCountById.get(ebId) ?? 1;
    const seenCount = (seenBlueprintsById.get(ebId) ?? 0) + 1;
    seenBlueprintsById.set(ebId, seenCount);

    let recordsForEntity: Array<ExportedPlacement | undefined>;
    if (queue && queue.length > 0) {
      if (totalBlueprintsForId > 1 && seenCount < totalBlueprintsForId) {
        recordsForEntity = [queue.shift()!];
      } else {
        recordsForEntity = queue.splice(0, queue.length);
      }
    } else {
      recordsForEntity = [undefined];
    }

    for (const placementRecord of recordsForEntity) {
      let zoneId: string;
      if (placementRecord) {
        zoneId = typeof placementRecord.zoneId === 'string' ? placementRecord.zoneId : String(placementRecord.zoneId ?? '');
        fidelity.push({
          level: 'lossless', domain: 'entities', severity: 'info',
          entityId: ebId, fieldPath: 'zoneId',
          message: `Entity '${ebName}' zone restored from pack placements[] data: '${zoneId}'`,
          reason: 'zone-placement-from-pack',
        });
      } else {
        // Round-robin zone assignment — only warn when zoneIds is empty (a real problem),
        // not for every entity placement (EB-004: reduce warning noise)
        zoneId = zoneIds.length > 0 ? zoneIds[i % zoneIds.length] : 'unplaced';
        if (zoneIds.length === 0) {
          warnings.push(`Entity '${ebName}' has no zones available for placement — assigned to 'unplaced'. Import zones first or create at least one zone.`);
        }
        fidelity.push({
          level: 'approximated', domain: 'entities', severity: 'warning',
          entityId: ebId, fieldPath: 'zoneId',
          message: `Entity '${ebName}' zone round-robin assigned to '${zoneId}' (no placement data available for this entity)`,
          reason: 'zone-placement-round-robin',
        });
      }

      if (unresolvedFactionIds.length > 0) {
        for (const unresolvedId of unresolvedFactionIds) {
          fidelity.push({
            level: 'dropped', domain: 'entities', severity: 'warning',
            entityId: ebId, fieldPath: 'factionId',
            message: `Entity '${ebName}' carried unresolved faction sentinel tag '${UNRESOLVED_FACTION_TAG_PREFIX}${unresolvedId}' (undeclared factionId '${unresolvedId}' on export) — factionId omitted on import.`,
            reason: 'unknown-faction-dropped',
          });
        }
      }

      if (unknownFactionDropped) {
        fidelity.push({
          level: 'dropped', domain: 'entities', severity: 'warning',
          entityId: ebId, fieldPath: 'factionId',
          message: `Entity '${ebName}' carried sentinel tag 'faction:UNKNOWN' (unmapped faction on export) — factionId omitted on import.`,
          reason: 'unknown-faction-dropped',
        });
      }

      fidelity.push({
        level: 'approximated', domain: 'entities', severity: 'info',
        entityId: ebId, fieldPath: 'role',
        message: `Entity '${ebName}' role '${role}' reverse-mapped from type '${ebType}'`,
        reason: 'role-reverse-mapped',
      });

      const dialogueId =
        (typeof placementRecord?.dialogueId === 'string' && placementRecord.dialogueId.length > 0
          ? placementRecord.dialogueId
          : undefined) || dialogueIdFromTag;
      const placement: EntityPlacement = {
        entityId: ebId,
        name: ebName,
        zoneId,
        role,
        tags: authorTags.length > 0 ? [...authorTags] : undefined,
        factionId,
      };
      if (dialogueId) placement.dialogueId = dialogueId;

      // Decompile the placement's compiled spawnCondition back into
      // SpawnCondition-grammar, the same codec `import-zones.ts` uses for exits
      // and entry gates. A spec the grammar cannot express is dropped with a
      // fidelity entry rather than passed through malformed.
      if (placementRecord?.spawnCondition !== undefined && placementRecord.spawnCondition !== null) {
        const rawCond = placementRecord.spawnCondition as unknown;
        const decompiled = isPlainObject(rawCond)
          ? formatConditionSpec(rawCond as { type?: unknown; params?: unknown })
          : null;
        if (decompiled !== null) {
          placement.spawnCondition = decompiled;
        } else {
          const label = ebName || ebId;
          const typeLabel = isPlainObject(rawCond) ? String(rawCond.type) : String(rawCond);
          fidelity.push({
            level: 'approximated', domain: 'entities', severity: 'warning',
            entityId: ebId, fieldPath: 'spawnCondition',
            message: `Entity '${label}' placements[] spawnCondition (type '${typeLabel}') could not be decompiled back into SpawnCondition grammar — dropped on import.`,
            reason: 'spawn-condition-not-expressible-in-grammar',
          });
        }
      }

      if (eb.baseStats && isPlainObject(eb.baseStats) && Object.keys(eb.baseStats).length > 0) {
        const stats: Record<string, number> = {};
        for (const [k, v] of Object.entries(eb.baseStats)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            stats[k] = v;
          } else {
            fidelity.push({
              level: 'dropped',
              domain: 'entities',
              severity: 'warning',
              entityId: ebId,
              fieldPath: `baseStats.${k}`,
              message: `Entity '${ebName}' stat '${k}' had non-finite or non-numeric value (${String(v)}) — dropped on import.`,
              reason: 'malformed-stat-dropped',
            });
          }
        }
        if (Object.keys(stats).length > 0) {
          placement.stats = stats;
        }
      }
      if (eb.baseResources && isPlainObject(eb.baseResources) && Object.keys(eb.baseResources).length > 0) {
        const resources: Record<string, number> = {};
        for (const [k, v] of Object.entries(eb.baseResources)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            resources[k] = v;
          } else {
            fidelity.push({
              level: 'dropped',
              domain: 'entities',
              severity: 'warning',
              entityId: ebId,
              fieldPath: `baseResources.${k}`,
              message: `Entity '${ebName}' resource '${k}' had non-finite or non-numeric value (${String(v)}) — dropped on import.`,
              reason: 'malformed-resource-dropped',
            });
          }
        }
        if (Object.keys(resources).length > 0) {
          placement.resources = resources;
        }
      }
      const customField = (eb as Record<string, unknown>).custom;
      if (isPlainObject(customField)) {
        const validated: Record<string, string> = {};
        for (const [k, v] of Object.entries(customField)) {
          validated[k] = typeof v === 'string' ? v : String(v);
        }
        placement.custom = validated;
      }
      if (typeof eb.aiProfile === 'string' && eb.aiProfile.length > 0) {
        placement.ai = { profileId: eb.aiProfile };
      }

      placementResults.push(placement);
    }
  }

  return { placements: placementResults, warnings, fidelity };
}
