// convert-factions.ts — WorldProject factionPresences → engine ContentPack.factions

import type { WorldProject } from '@world-forge/schema';

/**
 * Engine faction registry entry (`PackFactionRecord` in `@ai-rpg-engine/content-schema`).
 * Declared locally so `@world-forge/export-ai-rpg`'s default browser entry stays free
 * of runtime `@ai-rpg-engine/*` imports.
 */
export interface ExportedFactionRecord {
  id: string;
  name: string;
  reputation: number;
  disposition: string;
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Build the engine-facing `ContentPack.factions` registry from authored
 * `project.factionPresences`.
 *
 * Returns `undefined` when no valid faction presences are authored so packs
 * without factions omit the optional `factions` key cleanly.
 *
 * Defaults (`name: factionId`, `reputation: 0`, `disposition: 'neutral'`)
 * match `@ai-rpg-engine/content-schema`'s `seedWorldFactionsFromMembership`
 * convention.
 */
export function convertFactions(
  project: WorldProject,
): Record<string, ExportedFactionRecord> | undefined {
  const presences = project.factionPresences;
  if (!Array.isArray(presences) || presences.length === 0) {
    return undefined;
  }

  const ids = new Set<string>();
  for (const fp of presences) {
    if (!fp || typeof fp.factionId !== 'string') continue;
    const id = fp.factionId.trim();
    if (id.length === 0 || DANGEROUS_KEYS.has(id)) continue;
    ids.add(id);
  }

  if (ids.size === 0) {
    return undefined;
  }

  const sortedIds = [...ids].sort();
  const factions: Record<string, ExportedFactionRecord> = {};
  for (const id of sortedIds) {
    factions[id] = {
      id,
      name: id,
      reputation: 0,
      disposition: 'neutral',
    };
  }
  return factions;
}
