// convert-districts.ts — WorldProject districts → engine DistrictDefinition[]
//
// F-229409a8: convertDistricts mapped id/name/zoneIds/tags/controllingFaction/
// baseMetrics and dropped District.economyProfile. Authored supply/scarcity
// never seeded economy-core; runtime economy was genre/tag-seeded instead.

import type { WorldProject } from '@world-forge/schema';
import type { DistrictDefinition, SupplyCategory } from '@ai-rpg-engine/modules';
import type { FidelityEntry } from './fidelity.js';
import { sortRecord } from './json-clone.js';
import {
  resolveMappingAction,
  resolveSemanticPolicy,
  type ResolvedSemanticPolicy,
} from './semantic-policy.js';

/** The eight engine SupplyCategory values economy-core actually keys on. */
export const ENGINE_SUPPLY_CATEGORIES: readonly SupplyCategory[] = [
  'medicine', 'weapons', 'ammunition', 'food', 'fuel', 'luxuries', 'components', 'contraband',
];

const ENGINE_SUPPLY_SET = new Set<string>(ENGINE_SUPPLY_CATEGORIES);

/**
 * Authored economy plus the engine baseline mapping.
 *
 * `supplyCategories` / `scarcityDefaults` copy the schema shape so import can
 * restore it losslessly. `baseline` is the engine-facing projection onto the
 * eight SupplyCategory keys (DistrictEconomy.baseline).
 */
export interface ExportedDistrictEconomy {
  supplyCategories: string[];
  scarcityDefaults: Record<string, number>;
  baseline: Partial<Record<SupplyCategory, number>>;
}

/** Engine DistrictDefinition plus the unpublished economyProfile channel. */
export type ExportedDistrict = DistrictDefinition & {
  economyProfile?: ExportedDistrictEconomy;
};

function isSupplyCategory(value: string): value is SupplyCategory {
  return ENGINE_SUPPLY_SET.has(value);
}

/**
 * Convert project districts → engine `DistrictDefinition[]` plus economyProfile.
 *
 * **Precondition:** `validateProject(project).valid === true`.
 *
 * F-6cd32f2d: `safety → surveillance` is a known-unverified approximation,
 * reported via `warnings`. F-229409a8: unrecognized supply/scarcity category
 * strings warn; recognized scarcityDefaults keys land on `baseline`.
 */
export function convertDistricts(
  project: WorldProject,
  warnings?: string[],
  fidelity?: FidelityEntry[],
  policy?: ResolvedSemanticPolicy,
): ExportedDistrict[] {
  const resolvedPolicy = policy ?? resolveSemanticPolicy('legacy');
  const safetyAction = resolveMappingAction(resolvedPolicy, 'district.safety-to-surveillance');
  const dropSafety = safetyAction.effectiveAction === 'dropped';

  if (warnings && project.districts.length > 0 && !dropSafety) {
    warnings.push(
      `${project.districts.length} district(s) map authored 'safety' directly onto the engine's ` +
        `'surveillance' metric (convert-districts.ts) — these are NOT synonyms: a heavily-surveilled ` +
        `district is not a safe one, and high surveillance drives heat/pursuit in the engine's own ` +
        `doctrine, which is the OPPOSITE of what a high 'safety' score is meant to convey. This mapping ` +
        `is unverified against the engine's actual district-metrics consumer; treat exported ` +
        `'surveillance' values with caution until confirmed.`,
    );
  }
  return project.districts.map((d) => {
    const supplyCategories = [...(d.economyProfile?.supplyCategories ?? [])];
    const scarcityDefaults = sortRecord(d.economyProfile?.scarcityDefaults ?? {});
    const baselineRaw: Partial<Record<SupplyCategory, number>> = {};
    const unknownSupply: string[] = [];
    const unknownScarcity: string[] = [];

    for (const cat of supplyCategories) {
      if (!isSupplyCategory(cat)) unknownSupply.push(cat);
    }
    for (const [cat, value] of Object.entries(scarcityDefaults)) {
      if (isSupplyCategory(cat)) {
        baselineRaw[cat] = value;
      } else {
        unknownScarcity.push(cat);
      }
    }
    const baseline = sortRecord(baselineRaw as Record<string, number>) as Partial<Record<SupplyCategory, number>>;

    if (unknownSupply.length > 0) {
      const msg =
        `District '${d.id}' (${d.name}) has supplyCategories not in the engine SupplyCategory set ` +
        `(${ENGINE_SUPPLY_CATEGORIES.join(', ')}): ${unknownSupply.map((c) => `'${c}'`).join(', ')} — ` +
        `copied onto economyProfile.supplyCategories for round-trip but omitted from DistrictEconomy.baseline.`;
      warnings?.push(msg);
      fidelity?.push({
        domain: 'districts',
        level: 'approximated',
        severity: 'warning',
        entityId: d.id,
        fieldPath: 'economyProfile.supplyCategories',
        message: msg,
        reason: 'economy-supply-category-unrecognized',
      });
    }
    if (unknownScarcity.length > 0) {
      const msg =
        `District '${d.id}' (${d.name}) has scarcityDefaults keys not in the engine SupplyCategory set: ` +
        `${unknownScarcity.map((c) => `'${c}'`).join(', ')} — copied onto economyProfile.scarcityDefaults ` +
        `for round-trip but omitted from DistrictEconomy.baseline.`;
      warnings?.push(msg);
      fidelity?.push({
        domain: 'districts',
        level: 'approximated',
        severity: 'warning',
        entityId: d.id,
        fieldPath: 'economyProfile.scarcityDefaults',
        message: msg,
        reason: 'economy-scarcity-category-unrecognized',
      });
    }

    if (typeof d.baseMetrics.safety === 'number') {
      if (dropSafety) {
        const msg =
          `District '${d.id}' (${d.name}) dropped baseMetrics.safety (${d.baseMetrics.safety}) instead of ` +
          `inverting it onto engine baseMetrics.surveillance (semantic policy drop-with-ledger).`;
        warnings?.push(msg);
        fidelity?.push({
          domain: 'districts',
          level: 'dropped',
          severity: 'warning',
          entityId: d.id,
          fieldPath: 'baseMetrics.safety',
          message: msg,
          reason: 'district-safety-dropped-by-policy',
          mappingId: 'district.safety-to-surveillance',
          policyTier: safetyAction.configuredTier,
        });
      } else {
        fidelity?.push({
          domain: 'districts',
          level: 'approximated',
          severity: 'warning',
          entityId: d.id,
          fieldPath: 'baseMetrics.safety',
          message:
            `District '${d.id}' (${d.name}) mapped baseMetrics.safety (${d.baseMetrics.safety}) onto ` +
            `engine baseMetrics.surveillance (semantic inversion: high surveillance drives heat/pursuit).`,
          reason: 'district-safety-mapped-to-surveillance',
          mappingId: 'district.safety-to-surveillance',
          policyTier: safetyAction.configuredTier,
        });
      }
    }

    const baseMetrics: DistrictDefinition['baseMetrics'] = {
      commerce: d.baseMetrics.commerce,
      morale: d.baseMetrics.morale,
      stability: d.baseMetrics.stability,
      ...(dropSafety ? {} : { surveillance: d.baseMetrics.safety }),
    };

    return {
      id: d.id,
      name: d.name,
      zoneIds: [...d.zoneIds],
      tags: [...d.tags],
      controllingFaction: d.controllingFaction,
      baseMetrics,
      economyProfile: {
        supplyCategories,
        scarcityDefaults,
        baseline,
      },
    };
  });
}
