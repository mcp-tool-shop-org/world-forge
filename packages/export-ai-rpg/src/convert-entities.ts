// convert-entities.ts — WorldProject entity placements → engine EntityBlueprint[]

import type { WorldProject, EntityRole } from '@world-forge/schema';
import type { EntityBlueprint } from '@ai-rpg-engine/content-schema';
import type { FidelityEntry } from './fidelity.js';
import { safeLookup } from './safe-lookup.js';
import { sortRecord } from './json-clone.js';

/**
 * Non-colliding tag prefix emitted for entity `factionId` values that are not
 * declared in `project.factionPresences`. Distinct from `faction:<id>` so a
 * legitimate faction whose ID is literally `'UNKNOWN'` round-trips intact.
 */
export const UNRESOLVED_FACTION_TAG_PREFIX = 'faction-unresolved:';

const ROLE_TO_TYPE: Record<EntityRole, string> = {
  'npc': 'npc',
  'enemy': 'enemy',
  'merchant': 'npc',
  'quest-giver': 'npc',
  'companion': 'npc',
  'boss': 'enemy',
};

const ROLE_TAGS: Record<EntityRole, string[]> = {
  'npc': [],
  'enemy': ['hostile'],
  'merchant': ['merchant', 'trader'],
  'quest-giver': ['quest-giver'],
  'companion': ['recruitable', 'companion'],
  'boss': ['hostile', 'boss', 'elite'],
};

/**
 * Built-in intent profile IDs registered by `@ai-rpg-engine/modules` (`cognition-core`).
 * Declared locally so `@world-forge/export-ai-rpg` stays browser-safe with zero runtime
 * `@ai-rpg-engine/*` imports; pinned against live `BUILTIN_INTENT_PROFILES` in
 * `__tests__/engine-deps-3x.test.ts`.
 */
export const ENGINE_AI_PROFILES = [
  'aggressive',
  'cautious',
  'territorial',
  'calculating',
  'passive',
  'follower',
] as const;

export type EngineAiProfile = (typeof ENGINE_AI_PROFILES)[number];

const ENGINE_AI_PROFILE_SET = new Set<string>(ENGINE_AI_PROFILES);

const ROLE_AI_PROFILE: Record<EntityRole, EngineAiProfile> = {
  'npc': 'passive',
  'enemy': 'aggressive',
  'merchant': 'passive',
  'quest-giver': 'passive',
  'companion': 'follower',
  'boss': 'territorial',
};

/**
 * Convert project entity placements → engine `EntityBlueprint[]`.
 *
 * **Precondition:** `validateProject(project).valid === true`. Converters do
 * not guard against missing nested properties and will throw if input is
 * malformed. (AIR-B-006)
 *
 * **AIR-B-004 / F-cd05e76f:** Pass a `fidelity` array to collect structured
 * entries when a `custom` field value cannot be JSON-serialized (e.g. circular
 * reference). The same loss is pushed onto `warnings` so the CLI `Warnings:`
 * block (and `Fidelity:` dump) can print it — `console.warn` alone is not a
 * diagnostic channel when the consumer is not a TTY. The console.warn is still
 * emitted for legacy consumers.
 */
export function convertEntities(
  project: WorldProject,
  fidelity?: FidelityEntry[],
  warnings?: string[],
): EntityBlueprint[] {
  const emitConsoleWarn = !warnings && !fidelity;
  // AIR-B-003: Collect known faction ids so we can flag dangling references.
  // Factions in WorldProject are identified by `factionPresences[].factionId`.
  const knownFactionIds = new Set(project.factionPresences.map((fp) => fp.factionId));
  const knownDialogueIds = new Set(project.dialogues.map((d) => d.id));

  return project.entityPlacements.map((ep) => {
    // ep.role is typed as the closed EntityRole union, but at runtime it is
    // UNVALIDATED authored input — zero validation rules for `role` in
    // packages/schema/src/validate.ts, so a foreign or hand-edited project can
    // carry any string. A raw `ROLE_TAGS[ep.role]` bracket-lookup on an
    // unrecognized key returns `undefined`, and `[...undefined]` throws a
    // TypeError — crashing the whole export on one bad entity. A
    // prototype-name key ('__proto__', 'constructor', ...) is the same root
    // cause as GENRE_MAP/TONE_MAP/DIFFICULTY_MAP in convert-pack.ts: it
    // resolves to an INHERITED member instead of missing. `safeLookup` closes
    // both failure modes at once (F-3dab95a4 / swarm wave-2).
    const roleTags = safeLookup(ROLE_TAGS, ep.role);
    const roleType = safeLookup(ROLE_TO_TYPE, ep.role);
    const roleAiProfile = safeLookup(ROLE_AI_PROFILE, ep.role);
    if (roleTags === undefined) {
      const entityLabel = ep.name || ep.entityId;
      const msg = `Entity "${ep.entityId}" (${entityLabel}) has an unrecognized role "${String(ep.role)}" — falling back to 'npc'-shaped defaults (type 'npc', no role-derived tags, aiProfile 'passive'). Valid roles: ${Object.keys(ROLE_TO_TYPE).join(', ')}.`;
      if (emitConsoleWarn) console.warn(`[convert-entities] ${msg}`);
      warnings?.push(msg);
      fidelity?.push({
        domain: 'entities',
        level: 'approximated',
        severity: 'warning',
        entityId: ep.entityId,
        fieldPath: 'role',
        message: msg,
        reason: 'unrecognized-role-fallback',
      });
    }

    // Merge role-based tags with author-provided tags
    const tags = [...(roleTags ?? [])];
    if (ep.tags) {
      for (const t of ep.tags) {
        if (!tags.includes(t)) tags.push(t);
      }
    }
    if (ep.factionId) {
      if (!knownFactionIds.has(ep.factionId)) {
        const entityLabel = ep.name || ep.entityId;
        const sentinelTag = `${UNRESOLVED_FACTION_TAG_PREFIX}${ep.factionId}`;
        const msg =
          `Entity "${ep.entityId}" (${entityLabel}) references factionId "${ep.factionId}" which is not declared in factionPresences — ` +
          `tagged as ${sentinelTag} so downstream behavior stays safe without colliding with a real faction named "UNKNOWN". ` +
          `Either add a factionPresence for "${ep.factionId}" or clear this entity's factionId.`;
        if (emitConsoleWarn) console.warn(`[convert-entities] ${msg}`);
        warnings?.push(msg);
        fidelity?.push({
          domain: 'entities',
          level: 'approximated',
          severity: 'warning',
          entityId: ep.entityId,
          fieldPath: 'factionId',
          message: msg,
          reason: 'faction-id-unresolved',
        });
        tags.push(sentinelTag);
      } else {
        tags.push(`faction:${ep.factionId}`);
      }
    }

    // F-c2cdc36d: EntityBlueprint has no dialogue field, so the binding is
    // encoded as a `dialogue:<id>` tag (same pattern as factionId) AND carried
    // on ExportedPlacement.dialogueId. Warn when the id does not resolve.
    if (ep.dialogueId) {
      tags.push(`dialogue:${ep.dialogueId}`);
      if (!knownDialogueIds.has(ep.dialogueId)) {
        const entityLabel = ep.name || ep.entityId;
        const msg = `Entity "${ep.entityId}" (${entityLabel}) references dialogueId "${ep.dialogueId}" which is not in project.dialogues[] — tagged as dialogue:${ep.dialogueId} anyway so a pack consumer can still start the tree if the dialogue is supplied later.`;
        warnings?.push(msg);
        fidelity?.push({
          domain: 'entities',
          level: 'approximated',
          severity: 'warning',
          entityId: ep.entityId,
          fieldPath: 'dialogueId',
          message: msg,
          reason: 'dialogue-id-unresolved',
        });
      } else {
        fidelity?.push({
          domain: 'entities',
          level: 'lossless',
          severity: 'info',
          entityId: ep.entityId,
          fieldPath: 'dialogueId',
          message: `Entity '${ep.entityId}' dialogueId '${ep.dialogueId}' encoded as tag dialogue:${ep.dialogueId} and on placements[].dialogueId.`,
          reason: 'dialogue-id-as-tag',
        });
      }
    }

    const fallbackAiProfile: EngineAiProfile = roleAiProfile ?? 'passive';
    const authoredProfileId = ep.ai?.profileId;
    let aiProfile: EngineAiProfile;
    if (typeof authoredProfileId === 'string' && authoredProfileId.length > 0) {
      if (ENGINE_AI_PROFILE_SET.has(authoredProfileId)) {
        aiProfile = authoredProfileId as EngineAiProfile;
      } else {
        aiProfile = fallbackAiProfile;
        const entityLabel = ep.name || ep.entityId;
        const msg =
          `Entity "${ep.entityId}" (${entityLabel}) has an unrecognized ai.profileId "${authoredProfileId}" — ` +
          `falling back to "${fallbackAiProfile}" so ai-rpg-engine boot succeeds. ` +
          `Valid built-in profiles: ${ENGINE_AI_PROFILES.join(', ')}.`;
        if (emitConsoleWarn) console.warn(`[convert-entities] ${msg}`);
        warnings?.push(msg);
        fidelity?.push({
          domain: 'entities',
          level: 'approximated',
          severity: 'warning',
          entityId: ep.entityId,
          fieldPath: 'ai.profileId',
          message: msg,
          reason: 'unrecognized-ai-profile-fallback',
        });
      }
    } else {
      aiProfile = fallbackAiProfile;
    }

    const blueprint: EntityBlueprint = {
      id: ep.entityId,
      type: roleType ?? 'npc',
      name: ep.name || ep.entityId,
      tags,
      aiProfile,
    };

    // Pass through stats if authored (F-9bcffb2c: sort keys + clone)
    if (ep.stats && Object.keys(ep.stats).length > 0) {
      blueprint.baseStats = sortRecord(ep.stats as Record<string, number>);
    }

    // Pass through resources if authored (F-9bcffb2c: sort keys + clone)
    if (ep.resources && Object.keys(ep.resources).length > 0) {
      blueprint.baseResources = sortRecord(ep.resources as Record<string, number>);
    }

    // Pass through custom fields (validate object type + JSON-serializable values)
    if (ep.custom && typeof ep.custom === 'object' && !Array.isArray(ep.custom) && Object.keys(ep.custom).length > 0) {
      const sanitized: Record<string, string> = {};
      for (const k of Object.keys(ep.custom).sort()) {
        const v = ep.custom[k];
        try {
          JSON.stringify(v);
          sanitized[k] = v;
        } catch {
          const entityLabel = ep.name || ep.entityId;
          const msg = `Entity '${entityLabel}' custom field '${k}' has a non-JSON-serializable value (likely circular reference) and was dropped from the export.`;
          if (emitConsoleWarn) console.warn(`[convert-entities] ${msg}`);
          warnings?.push(msg);
          fidelity?.push({
            domain: 'entities',
            level: 'approximated',
            severity: 'warning',
            entityId: ep.entityId,
            fieldPath: `custom.${k}`,
            message: msg,
            reason: 'custom-field-not-json-serializable',
          });
        }
      }
      if (Object.keys(sanitized).length > 0) {
        (blueprint as Record<string, unknown>).custom = sortRecord(sanitized);
      }
    }

    return blueprint;
  });
}
