// import-player-template.ts — engine ExportedPlayerTemplate → schema PlayerTemplate

import type { PlayerTemplate } from '@world-forge/schema';
import type { ExportedPlayerTemplate } from './convert-player-template.js';
import type { FidelityEntry } from './fidelity.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function importPlayerTemplate(
  exported: ExportedPlayerTemplate | undefined,
): { template: PlayerTemplate | undefined; fidelity: FidelityEntry[] } {
  const fidelity: FidelityEntry[] = [];
  if (exported === undefined || exported === null) return { template: undefined, fidelity };
  if (!isPlainObject(exported)) {
    fidelity.push({
      level: 'dropped', domain: 'player', severity: 'warning',
      fieldPath: 'playerTemplate',
      message: 'Malformed non-object playerTemplate dropped on import.',
      reason: 'malformed-entry-dropped',
    });
    return { template: undefined, fidelity };
  }

  if (!exported.spawnPointId) {
    fidelity.push({
      level: 'approximated', domain: 'player', severity: 'info',
      fieldPath: 'spawnPointId',
      message: 'Player template spawn point ID will be generated during import',
      reason: 'spawn-point-generated',
    });
  }

  return {
    template: {
      name: typeof exported.name === 'string' ? exported.name : 'Player',
      defaultArchetypeId: typeof exported.defaultArchetypeId === 'string' ? exported.defaultArchetypeId : undefined,
      defaultBackgroundId: typeof exported.defaultBackgroundId === 'string' ? exported.defaultBackgroundId : undefined,
      baseStats: isPlainObject(exported.baseStats) ? { ...(exported.baseStats as Record<string, number>) } : {},
      baseResources: isPlainObject(exported.baseResources) ? { ...(exported.baseResources as Record<string, number>) } : {},
      startingInventory: Array.isArray(exported.startingInventory)
        ? exported.startingInventory.filter((i): i is string => typeof i === 'string')
        : [],
      startingEquipment: isPlainObject(exported.startingEquipment)
        ? { ...(exported.startingEquipment as Record<string, string>) }
        : {},
      spawnPointId: typeof exported.spawnPointId === 'string' ? exported.spawnPointId : '',
      tags: Array.isArray(exported.tags) ? exported.tags.filter((t): t is string => typeof t === 'string') : [],
      custom: isPlainObject(exported.custom) ? { ...(exported.custom as Record<string, string | number | boolean>) } : {},
    },
    fidelity,
  };
}
