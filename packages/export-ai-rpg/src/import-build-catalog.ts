// import-build-catalog.ts — engine ExportedBuildCatalog → schema BuildCatalogDefinition

import type { BuildCatalogDefinition } from '@world-forge/schema';
import type { ExportedBuildCatalog } from './convert-build-catalog.js';
import type { FidelityEntry } from './fidelity.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function importBuildCatalog(
  exported: ExportedBuildCatalog | undefined,
): { catalog: BuildCatalogDefinition | undefined; fidelity: FidelityEntry[] } {
  const fidelity: FidelityEntry[] = [];
  if (exported === undefined || exported === null) return { catalog: undefined, fidelity };
  if (!isPlainObject(exported)) {
    fidelity.push({
      level: 'dropped', domain: 'builds', severity: 'warning',
      fieldPath: 'buildCatalog',
      message: 'Malformed non-object buildCatalog dropped on import.',
      reason: 'malformed-entry-dropped',
    });
    return { catalog: undefined, fidelity };
  }

  const packId = exported.packId;
  if (packId !== undefined && packId !== null && packId !== '') {
    fidelity.push({
      level: 'dropped', domain: 'builds', severity: 'info',
      fieldPath: 'packId',
      message: `Build catalog packId '${String(packId)}' stripped (editor-only field)`,
      reason: 'pack-id-stripped',
    });
  }

  return {
    catalog: {
      statBudget: typeof exported.statBudget === 'number' ? exported.statBudget : 0,
      maxTraits: typeof exported.maxTraits === 'number' ? exported.maxTraits : 0,
      requiredFlaws: typeof exported.requiredFlaws === 'number' ? exported.requiredFlaws : 0,
      archetypes: (Array.isArray(exported.archetypes) ? exported.archetypes.filter(isPlainObject) : []).map((a) => ({
        ...(a as ExportedBuildCatalog['archetypes'][number]),
        statPriorities: isPlainObject(a.statPriorities) ? { ...(a.statPriorities as Record<string, number>) } : {},
        startingTags: Array.isArray(a.startingTags) ? [...a.startingTags] : [],
      })),
      backgrounds: (Array.isArray(exported.backgrounds) ? exported.backgrounds.filter(isPlainObject) : []).map((b) => ({
        ...(b as ExportedBuildCatalog['backgrounds'][number]),
        statModifiers: isPlainObject(b.statModifiers) ? { ...(b.statModifiers as Record<string, number>) } : {},
        startingTags: Array.isArray(b.startingTags) ? [...b.startingTags] : [],
      })),
      traits: (Array.isArray(exported.traits) ? exported.traits.filter(isPlainObject) : []).map((t) => ({
        ...(t as ExportedBuildCatalog['traits'][number]),
        effects: (Array.isArray(t.effects) ? t.effects.filter(isPlainObject) : []).map((e) => ({ ...(e as ExportedBuildCatalog['traits'][number]['effects'][number]) })),
      })),
      disciplines: (Array.isArray(exported.disciplines) ? exported.disciplines.filter(isPlainObject) : []).map((d) => ({
        ...(d as ExportedBuildCatalog['disciplines'][number]),
        passive: isPlainObject(d.passive) ? { ...(d.passive as ExportedBuildCatalog['disciplines'][number]['passive']) } : ({ type: 'grant-tag', tag: '' } as ExportedBuildCatalog['disciplines'][number]['passive']),
        drawback: isPlainObject(d.drawback) ? { ...(d.drawback as ExportedBuildCatalog['disciplines'][number]['drawback']) } : ({ type: 'grant-tag', tag: '' } as ExportedBuildCatalog['disciplines'][number]['drawback']),
      })),
      crossTitles: (Array.isArray(exported.crossTitles) ? exported.crossTitles.filter(isPlainObject) : []).map((ct) => ({
        ...(ct as ExportedBuildCatalog['crossTitles'][number]),
        tags: Array.isArray(ct.tags) ? [...ct.tags] : [],
      })),
      entanglements: (Array.isArray(exported.entanglements) ? exported.entanglements.filter(isPlainObject) : []).map((e) => ({
        ...(e as ExportedBuildCatalog['entanglements'][number]),
        effects: (Array.isArray(e.effects) ? e.effects.filter(isPlainObject) : []).map((ef) => ({ ...(ef as ExportedBuildCatalog['entanglements'][number]['effects'][number]) })),
      })),
    },
    fidelity,
  };
}
