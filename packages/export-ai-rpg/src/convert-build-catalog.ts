// convert-build-catalog.ts — WorldProject build catalog → engine BuildCatalog

import type { WorldProject } from '@world-forge/schema';
import type { BuildCatalogDefinition, TraitEffect } from '@world-forge/schema';
import { cloneAndSortJson, sortRecord } from './json-clone.js';

/** Engine-compatible BuildCatalog with packId. */
export type ExportedBuildCatalog = {
  packId: string;
  statBudget: number;
  maxTraits: number;
  requiredFlaws: number;
  archetypes: Array<{
    id: string; name: string; description: string;
    statPriorities: Record<string, number>;
    resourceOverrides?: Record<string, number>;
    startingTags: string[];
    startingInventory?: string[];
    progressionTreeId: string;
    grantedVerbs?: string[];
  }>;
  backgrounds: Array<{
    id: string; name: string; description: string;
    statModifiers: Record<string, number>;
    startingTags: string[];
    startingInventory?: string[];
    factionModifiers?: Record<string, number>;
  }>;
  traits: Array<{
    id: string; name: string; description: string;
    category: 'perk' | 'flaw';
    effects: TraitEffect[];
    incompatibleWith?: string[];
  }>;
  disciplines: Array<{
    id: string; name: string; description: string;
    grantedVerb: string;
    passive: TraitEffect;
    drawback: TraitEffect;
    requiredTags?: string[];
  }>;
  crossTitles: Array<{
    archetypeId: string; disciplineId: string; title: string; tags: string[];
  }>;
  entanglements: Array<{
    id: string; archetypeId: string; disciplineId: string;
    description: string; effects: TraitEffect[];
  }>;
};

/**
 * Convert project build catalog → engine build catalog (or `undefined` if
 * none authored).
 *
 * **Precondition:** `validateProject(project).valid === true`. Converters do
 * not guard against missing nested properties and will throw if input is
 * malformed. (AIR-B-006)
 */
export function convertBuildCatalog(project: WorldProject): ExportedBuildCatalog | undefined {
  if (!project.buildCatalog) return undefined;

  const bc = project.buildCatalog;
  return {
    packId: project.id,
    statBudget: bc.statBudget,
    maxTraits: bc.maxTraits,
    requiredFlaws: bc.requiredFlaws,
    archetypes: bc.archetypes.map((a) => ({
      ...cloneAndSortJson(a),
      statPriorities: sortRecord(a.statPriorities),
      ...(a.resourceOverrides ? { resourceOverrides: sortRecord(a.resourceOverrides) } : {}),
      startingTags: [...a.startingTags],
      ...(a.startingInventory ? { startingInventory: [...a.startingInventory] } : {}),
      ...(a.grantedVerbs ? { grantedVerbs: [...a.grantedVerbs] } : {}),
    })),
    backgrounds: bc.backgrounds.map((b) => ({
      ...cloneAndSortJson(b),
      statModifiers: sortRecord(b.statModifiers),
      startingTags: [...b.startingTags],
      ...(b.startingInventory ? { startingInventory: [...b.startingInventory] } : {}),
      ...(b.factionModifiers ? { factionModifiers: sortRecord(b.factionModifiers) } : {}),
    })),
    traits: bc.traits.map((t) => ({
      ...cloneAndSortJson(t),
      effects: t.effects.map((ef) => cloneAndSortJson(ef)),
      ...(t.incompatibleWith ? { incompatibleWith: [...t.incompatibleWith] } : {}),
    })),
    disciplines: bc.disciplines.map((d) => ({
      ...cloneAndSortJson(d),
      passive: cloneAndSortJson(d.passive),
      drawback: cloneAndSortJson(d.drawback),
      ...(d.requiredTags ? { requiredTags: [...d.requiredTags] } : {}),
    })),
    crossTitles: bc.crossTitles.map((ct) => ({
      ...cloneAndSortJson(ct),
      tags: [...ct.tags],
    })),
    entanglements: bc.entanglements.map((e) => ({
      ...cloneAndSortJson(e),
      effects: e.effects.map((ef) => cloneAndSortJson(ef)),
    })),
  };
}
