// import-districts.ts — engine DistrictDefinition[] → schema District[]

import type { District } from '@world-forge/schema';
import type { FidelityEntry } from './fidelity.js';
import type { ExportedDistrict, ExportedDistrictEconomy } from './convert-districts.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function importDistricts(engineDistricts: ExportedDistrict[]): { districts: District[]; fidelity: FidelityEntry[] } {
  const fidelity: FidelityEntry[] = [];

  // F-1d5f2ce5: a hand-authored pack may omit `districts` entirely
  // (detectImportFormat only requires entities+zones), so treat missing/non-array
  // as empty rather than throwing on `.map`.
  if (!Array.isArray(engineDistricts) || engineDistricts.length === 0) {
    return { districts: [], fidelity };
  }

  const districts: District[] = [];
  for (let i = 0; i < engineDistricts.length; i++) {
    const ed = engineDistricts[i];
    if (!isPlainObject(ed)) {
      fidelity.push({
        level: 'dropped', domain: 'districts', severity: 'warning',
        fieldPath: `districts[${i}]`,
        message: `Malformed non-object entry at districts[${i}] dropped on import.`,
        reason: 'malformed-entry-dropped',
      });
      continue;
    }

    const edId = typeof ed.id === 'string' ? ed.id : ed.id !== undefined && ed.id !== null ? String(ed.id) : '';
    const edName = typeof ed.name === 'string' ? ed.name : ed.name !== undefined && ed.name !== null ? String(ed.name) : edId;

    fidelity.push({
      level: 'approximated', domain: 'districts', severity: 'info',
      entityId: edId, fieldPath: 'baseMetrics.safety',
      message: `District '${edName}' safety reverse-mapped from surveillance`,
      reason: 'surveillance-to-safety',
    });

    let zoneIds: string[];
    if (Array.isArray(ed.zoneIds)) {
      zoneIds = ed.zoneIds.filter((z): z is string => typeof z === 'string');
    } else {
      zoneIds = [];
      fidelity.push({
        level: 'approximated', domain: 'districts', severity: 'warning',
        entityId: edId, fieldPath: 'zoneIds',
        message: `District '${edName}' missing zoneIds array — defaulted to empty array.`,
        reason: 'missing-zone-ids-defaulted',
      });
    }

    const economy = restoreEconomy(ed.economyProfile);
    if (economy.fromPack) {
      fidelity.push({
        level: 'lossless', domain: 'districts', severity: 'info',
        entityId: edId, fieldPath: 'economyProfile',
        message: `District '${edName}' economy profile restored from pack`,
        reason: 'economy-from-pack',
      });
    } else {
      fidelity.push({
        level: 'dropped', domain: 'districts', severity: 'warning',
        entityId: edId, fieldPath: 'economyProfile',
        message: `District '${edName}' economy profile data lost (defaulted to empty)`,
        reason: 'economy-data-lost',
      });
    }

    const metrics = isPlainObject(ed.baseMetrics) ? ed.baseMetrics : undefined;
    districts.push({
      id: edId,
      name: edName,
      zoneIds,
      tags: Array.isArray(ed.tags) ? ed.tags.filter((t): t is string => typeof t === 'string') : [],
      controllingFaction: typeof ed.controllingFaction === 'string' ? ed.controllingFaction : undefined,
      baseMetrics: {
        commerce: typeof metrics?.commerce === 'number' && Number.isFinite(metrics.commerce) ? metrics.commerce : 50,
        morale: typeof metrics?.morale === 'number' && Number.isFinite(metrics.morale) ? metrics.morale : 50,
        safety: typeof metrics?.surveillance === 'number' && Number.isFinite(metrics.surveillance) ? metrics.surveillance : 50,
        stability: typeof metrics?.stability === 'number' && Number.isFinite(metrics.stability) ? metrics.stability : 50,
      },
      economyProfile: economy.profile,
    });
  }

  return { districts, fidelity };
}

function restoreEconomy(
  exported: ExportedDistrictEconomy | undefined,
): { profile: District['economyProfile']; fromPack: boolean } {
  if (!isPlainObject(exported)) {
    return { profile: { supplyCategories: [], scarcityDefaults: {} }, fromPack: false };
  }
  const supplyCategories = Array.isArray(exported.supplyCategories)
    ? exported.supplyCategories.filter((s): s is string => typeof s === 'string')
    : [];
  const scarcityDefaults: Record<string, number> = {};
  if (isPlainObject(exported.scarcityDefaults)) {
    for (const [k, v] of Object.entries(exported.scarcityDefaults)) {
      if (typeof v === 'number' && Number.isFinite(v)) scarcityDefaults[k] = v;
    }
  } else if (isPlainObject(exported.baseline)) {
    for (const [k, v] of Object.entries(exported.baseline)) {
      if (typeof v === 'number' && Number.isFinite(v)) scarcityDefaults[k] = v;
    }
  }
  return { profile: { supplyCategories, scarcityDefaults }, fromPack: true };
}
