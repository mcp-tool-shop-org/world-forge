// import-spawn-points.ts — ContentPack.spawnPoints → schema SpawnPoint[]

import type { SpawnPoint } from '@world-forge/schema';
import type { FidelityEntry } from './fidelity.js';
import type { ExportedSpawnPoint } from './convert-spawn-points.js';

/**
 * Restore spawn records from the pack channel.
 *
 * Returns `fromPack: false` when the key is missing so the caller can fall
 * back to synthesizing a single imported-spawn on zones[0] (legacy packs).
 * An explicit empty array is restored as empty — that is a real "no starts"
 * claim, not a missing channel.
 */
export function importSpawnPoints(
  exported: ExportedSpawnPoint[] | undefined,
): { spawnPoints: SpawnPoint[]; fidelity: FidelityEntry[]; fromPack: boolean } {
  const fidelity: FidelityEntry[] = [];
  if (!Array.isArray(exported)) {
    return { spawnPoints: [], fidelity, fromPack: false };
  }

  const spawnPoints: SpawnPoint[] = [];
  for (let i = 0; i < exported.length; i++) {
    const sp = exported[i];
    if (!sp || typeof sp !== 'object' || Array.isArray(sp)) {
      fidelity.push({
        level: 'dropped', domain: 'world', severity: 'warning',
        fieldPath: `spawnPoints[${i}]`,
        message: `Spawn point entry at spawnPoints[${i}] is not an object — dropped on import.`,
        reason: 'malformed-spawn-point-dropped',
      });
      continue;
    }
    spawnPoints.push({
      id: typeof sp.id === 'string' ? sp.id : sp.id !== undefined && sp.id !== null ? String(sp.id) : '',
      zoneId: typeof sp.zoneId === 'string' ? sp.zoneId : sp.zoneId !== undefined && sp.zoneId !== null ? String(sp.zoneId) : '',
      gridX: typeof sp.gridX === 'number' && Number.isFinite(sp.gridX) ? sp.gridX : 0,
      gridY: typeof sp.gridY === 'number' && Number.isFinite(sp.gridY) ? sp.gridY : 0,
      isDefault: Boolean(sp.isDefault),
    });
  }

  if (spawnPoints.length > 0) {
    fidelity.push({
      level: 'lossless', domain: 'world', severity: 'info',
      message: `${spawnPoints.length} spawn point(s) restored from pack spawnPoints[] data`,
      reason: 'spawn-points-from-pack',
    });
  }

  return { spawnPoints, fidelity, fromPack: true };
}
