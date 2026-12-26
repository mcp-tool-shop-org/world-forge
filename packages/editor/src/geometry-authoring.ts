// geometry-authoring.ts — pointer-free keyboard geometry helpers for zones & spawns

import type { SpawnPoint, WorldProject, Zone } from '@world-forge/schema';
import { DEFAULT_MODE, MAX_MAP_GRID_DIM } from '@world-forge/schema';
import { generateZoneId, nextId } from './ids.js';
import { generateZoneName } from './mode-profiles.js';

export const DEFAULT_KEYBOARD_ZONE_SIZE = { width: 4, height: 4 } as const;

/**
 * Parse a numeric input string into a finite integer clamped to `[min, max]`.
 * Returns `null` for empty or non-finite input so transient typing never writes `NaN`.
 */
export function parseClampedGridInt(
  raw: string,
  opts: { min: number; max: number },
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  const floored = Math.trunc(parsed);
  return Math.min(opts.max, Math.max(opts.min, floored));
}

function rectsOverlap(
  a: { gridX: number; gridY: number; gridWidth: number; gridHeight: number },
  b: { gridX: number; gridY: number; gridWidth: number; gridHeight: number },
): boolean {
  return (
    a.gridX < b.gridX + b.gridWidth &&
    a.gridX + a.gridWidth > b.gridX &&
    a.gridY < b.gridY + b.gridHeight &&
    a.gridY + a.gridHeight > b.gridY
  );
}

/**
 * Compute a non-overlapping default zone rectangle (4x4 by default) within valid grid bounds.
 */
export function computeNextNonOverlappingZoneRect(
  zones: readonly Pick<Zone, 'gridX' | 'gridY' | 'gridWidth' | 'gridHeight'>[],
  defaultSize: { width: number; height: number } = DEFAULT_KEYBOARD_ZONE_SIZE,
): { gridX: number; gridY: number; gridWidth: number; gridHeight: number } {
  const gridWidth = Math.max(1, Math.min(MAX_MAP_GRID_DIM, Math.floor(defaultSize.width)));
  const gridHeight = Math.max(1, Math.min(MAX_MAP_GRID_DIM, Math.floor(defaultSize.height)));

  if (zones.length === 0) {
    return { gridX: 2, gridY: 2, gridWidth, gridHeight };
  }

  let maxRight = 0;
  let minY = Infinity;
  let maxBottom = 0;
  for (const z of zones) {
    maxRight = Math.max(maxRight, z.gridX + z.gridWidth);
    minY = Math.min(minY, z.gridY);
    maxBottom = Math.max(maxBottom, z.gridY + z.gridHeight);
  }
  const baseY = Number.isFinite(minY) ? Math.max(0, Math.floor(minY)) : 2;
  const rightCandidate = {
    gridX: Math.min(MAX_MAP_GRID_DIM - gridWidth, Math.max(0, Math.floor(maxRight) + 2)),
    gridY: Math.min(MAX_MAP_GRID_DIM - gridHeight, baseY),
    gridWidth,
    gridHeight,
  };
  if (!zones.some((z) => rectsOverlap(rightCandidate, z))) {
    return rightCandidate;
  }

  const belowCandidate = {
    gridX: 2,
    gridY: Math.min(MAX_MAP_GRID_DIM - gridHeight, Math.max(0, Math.floor(maxBottom) + 2)),
    gridWidth,
    gridHeight,
  };
  if (!zones.some((z) => rectsOverlap(belowCandidate, z))) {
    return belowCandidate;
  }

  // Fallback spiral scan over grid steps of (gridWidth + 1)
  const stepX = gridWidth + 1;
  const stepY = gridHeight + 1;
  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 32; col++) {
      const candidate = {
        gridX: Math.min(MAX_MAP_GRID_DIM - gridWidth, col * stepX),
        gridY: Math.min(MAX_MAP_GRID_DIM - gridHeight, row * stepY),
        gridWidth,
        gridHeight,
      };
      if (!zones.some((z) => rectsOverlap(candidate, z))) {
        return candidate;
      }
    }
  }

  return rightCandidate;
}

/** Build a new non-overlapping default zone for pointer-free keyboard authoring. */
export function createDefaultZoneForProject(project: WorldProject): Zone {
  const rect = computeNextNonOverlappingZoneRect(project.zones);
  const id = generateZoneId();
  const name = generateZoneName(project.mode ?? DEFAULT_MODE, project.zones.length);
  return {
    id,
    name,
    description: '',
    tags: [],
    ...rect,
    neighbors: [],
    exits: [],
    light: 5,
    noise: 0,
    hazards: [],
    interactables: [],
  };
}

/**
 * Build a spawn point centered inside `preferredZoneId` (or the first zone in the project).
 * Returns `null` if the project has no zones.
 */
export function createSpawnInZoneForProject(
  project: WorldProject,
  preferredZoneId?: string | null,
): SpawnPoint | null {
  const targetZone =
    (preferredZoneId ? project.zones.find((z) => z.id === preferredZoneId) : undefined) ??
    project.zones[0];
  if (!targetZone) return null;

  const gridX = Math.floor(targetZone.gridX + targetZone.gridWidth / 2);
  const gridY = Math.floor(targetZone.gridY + targetZone.gridHeight / 2);
  return {
    id: nextId('spawn'),
    zoneId: targetZone.id,
    gridX,
    gridY,
    isDefault: project.spawnPoints.length === 0,
  };
}
