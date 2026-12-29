import {
  advisoryValidation,
  buildReviewSnapshot,
  scanDependencies,
  stampProjectSchemaVersion,
  validateProject,
  type AdvisoryResult,
  type DependencyReport,
  type ReviewSnapshot,
  type ValidationError,
  type ValidationResult,
  type WorldProject,
} from '@world-forge/schema';
import { exportToGodot } from '@world-forge/export-godot';
import { exportToUnreal } from '@world-forge/export-unreal';
import { exportToEngine } from '@world-forge/export-ai-rpg';
import { STARTER_WORLDS, type StarterWorldEntry } from './starter-worlds';

export type FaultKind = 'break-exit' | 'orphan-spawn' | 'bad-gate';
export type EngineTargetId = 'godot' | 'ai-rpg' | 'unreal';

export interface FaultDescriptor {
  id: FaultKind;
  label: string;
  shortDesc: string;
}

export const FAULT_DESCRIPTORS: readonly FaultDescriptor[] = [
  {
    id: 'break-exit',
    label: 'Break Exit Target',
    shortDesc: 'Points a zone connection & exit at non-existent "zone-missing-void"',
  },
  {
    id: 'orphan-spawn',
    label: 'Orphan Spawn',
    shortDesc: 'Moves the default player spawn to deleted zone "zone-deleted-spawn"',
  },
  {
    id: 'bad-gate',
    label: 'Bad Entry Gate',
    shortDesc: 'Injects an invalid entryGate condition & unrecognized gate mode',
  },
];

export interface EngineExportPreview {
  target: EngineTargetId;
  title: string;
  pkg: string;
  formatLabel: string;
  ok: boolean;
  blockedErrors: ValidationError[];
  fidelity: {
    lossless: number;
    approximated: number;
    dropped: number;
  };
  warnings: string[];
  artifactSummary: string;
  snippetLabel: string;
  snippet: string;
}

export interface WorldInspectionResult {
  entry: StarterWorldEntry;
  project: WorldProject;
  activeFaults: FaultKind[];
  faultedZoneIds: string[];
  validation: ValidationResult;
  advisory: AdvisoryResult;
  dependencies: DependencyReport;
  review: ReviewSnapshot;
  exports: Record<EngineTargetId, EngineExportPreview>;
}

function cloneProject(project: WorldProject): WorldProject {
  return JSON.parse(JSON.stringify(project)) as WorldProject;
}

export function applyFaults(
  source: WorldProject,
  activeFaults: readonly FaultKind[],
): { project: WorldProject; faultedZoneIds: string[] } {
  const project = stampProjectSchemaVersion(cloneProject(source));
  const faulted = new Set<string>();

  if (activeFaults.includes('break-exit')) {
    const firstZone = project.zones[0];
    if (firstZone) {
      faulted.add(firstZone.id);
      firstZone.exits = [
        ...(firstZone.exits ?? []),
        { targetZoneId: 'zone-missing-void', label: 'Broken Rift' },
      ];
    }
    if (project.connections.length > 0) {
      const conn = project.connections[0];
      faulted.add(conn.fromZoneId);
      conn.toZoneId = 'zone-missing-void';
    }
  }

  if (activeFaults.includes('orphan-spawn')) {
    const defSpawn = project.spawnPoints.find((s) => s.isDefault) ?? project.spawnPoints[0];
    if (defSpawn) {
      faulted.add(defSpawn.zoneId);
      defSpawn.zoneId = 'zone-deleted-spawn';
    }
  }

  if (activeFaults.includes('bad-gate')) {
    const gatedZone =
      project.zones.find((z) => z.entryGate) ??
      project.zones[project.zones.length - 1] ??
      project.zones[0];
    if (gatedZone) {
      faulted.add(gatedZone.id);
      gatedZone.entryGate = {
        conditions: ['party-level:not-a-number', 'unknown-predicate:???'],
        mode: 'invalid-mode' as 'hard',
        reason: '',
      };
    }
  }

  return { project, faultedZoneIds: [...faulted] };
}

function trimLines(text: string, maxLines = 24): string {
  const lines = text.split(/\r?\n/);
  if (lines.length <= maxLines) return text;
  return `${lines.slice(0, maxLines).join('\n')}\n# … (${lines.length - maxLines} more lines in full export)`;
}

function buildGodotPreview(project: WorldProject): EngineExportPreview {
  const res = exportToGodot(project, { includeWorldTscn: true });
  if (!res.success) {
    return {
      target: 'godot',
      title: 'Godot 4',
      pkg: '@world-forge/export-godot',
      formatLabel: 'Playable .tscn + project.godot',
      ok: false,
      blockedErrors: res.errors,
      fidelity: { lossless: 0, approximated: 0, dropped: 0 },
      warnings: [],
      artifactSummary: `Blocked by ${res.errors.length} structural validation error(s)`,
      snippetLabel: 'world.tscn (blocked)',
      snippet: '',
    };
  }
  const pack = res.contentPack;
  const tresCount = Object.keys(pack.files).length;
  const f = res.fidelity.summary;
  return {
    target: 'godot',
    title: 'Godot 4',
    pkg: '@world-forge/export-godot',
    formatLabel: `Format v${pack.meta.formatVersion} · Playable .tscn`,
    ok: true,
    blockedErrors: [],
    fidelity: {
      lossless: f.lossless,
      approximated: f.approximated,
      dropped: f.dropped,
    },
    warnings: res.warnings,
    artifactSummary: `world.tscn (${pack.worldSceneTscn.length.toLocaleString()} chars) + ${tresCount} .tres + ${pack.zones.length} zone hulls + ${pack.hazards.length} Area2D hazard(s)`,
    snippetLabel: 'world.tscn (live generated)',
    snippet: trimLines(pack.worldSceneTscn, 26),
  };
}

function buildAiRpgPreview(project: WorldProject): EngineExportPreview {
  const res = exportToEngine(project);
  if (!res.success) {
    return {
      target: 'ai-rpg',
      title: 'AI RPG Engine 4.x',
      pkg: '@world-forge/export-ai-rpg',
      formatLabel: 'ContentPack + GameManifest',
      ok: false,
      blockedErrors: res.errors,
      fidelity: { lossless: 0, approximated: 0, dropped: 0 },
      warnings: [],
      artifactSummary: `Blocked by ${res.errors.length} structural validation error(s)`,
      snippetLabel: 'manifest.json + content-pack.json (blocked)',
      snippet: '',
    };
  }
  const f = res.fidelity.summary;
  const previewObj = {
    manifest: {
      id: res.manifest.id,
      title: res.manifest.title,
      version: res.manifest.version,
      engineVersion: res.manifest.engineVersion,
      modules: res.manifest.modules,
      contentHash: res.manifest.contentHash,
    },
    contentPackSummary: {
      schemaVersion: res.contentPack.schemaVersion,
      zones: res.contentPack.zones.map((z) => ({
        id: z.id,
        name: z.name,
        entryGate: z.entryGate ?? null,
      })),
      entities: res.contentPack.entities.length,
      dialogues: res.contentPack.dialogues.length,
      districts: res.contentPack.districts.length,
      strata: res.contentPack.strata.length,
    },
  };
  return {
    target: 'ai-rpg',
    title: 'AI RPG Engine 4.x',
    pkg: '@world-forge/export-ai-rpg',
    formatLabel: `Engine ${res.manifest.engineVersion} · SHA-256 Hash`,
    ok: true,
    blockedErrors: [],
    fidelity: {
      lossless: f.lossless,
      approximated: f.approximated,
      dropped: f.dropped,
    },
    warnings: res.warnings,
    artifactSummary: `${res.manifest.modules.length} engine module(s) · ${res.contentPack.zones.length} zones · hash ${String(res.manifest.contentHash ?? '').slice(0, 12)}…`,
    snippetLabel: 'manifest.json + content-pack.json (live generated)',
    snippet: trimLines(JSON.stringify(previewObj, null, 2), 26),
  };
}

function buildUnrealPreview(project: WorldProject): EngineExportPreview {
  const res = exportToUnreal(project);
  if (!res.success) {
    return {
      target: 'unreal',
      title: 'Unreal Engine 5',
      pkg: '@world-forge/export-unreal',
      formatLabel: 'UnrealContentPack 1.4.0 (Z-up cm)',
      ok: false,
      blockedErrors: res.errors,
      fidelity: { lossless: 0, approximated: 0, dropped: 0 },
      warnings: [],
      artifactSummary: `Blocked by ${res.errors.length} structural validation error(s)`,
      snippetLabel: 'pack.json + zones/*.json (blocked)',
      snippet: '',
    };
  }
  const pack = res.contentPack;
  const f = res.fidelity.summary;
  const sampleZones = pack.Zones.slice(0, 2).map((z) => ({
    Id: z.Id,
    DisplayName: z.DisplayName,
    OriginCm: z.OriginCm,
    ExtentCm: z.ExtentCm,
    ElevationCm: z.ElevationCm,
    StratumId: z.StratumId ?? null,
    ZBand: z.ZBand ?? null,
    EntryGate: z.EntryGate ?? null,
  }));
  const previewObj = {
    Meta: {
      Id: pack.Meta.Id,
      FormatVersion: pack.Meta.FormatVersion,
      TileSizeCm: pack.Meta.TileSizeCm,
      SourceTileSizePx: pack.Meta.SourceTileSizePx,
    },
    WorldPartition: pack.WorldPartition,
    ZonesPreview: sampleZones,
    Spawns: (pack.Spawns ?? []).length,
    StreamingHints: pack.Connections.length,
    Strata: pack.Strata?.Strata.length ?? 0,
    Hazards: pack.Hazards?.Volumes.length ?? 0,
  };
  return {
    target: 'unreal',
    title: 'Unreal Engine 5',
    pkg: '@world-forge/export-unreal',
    formatLabel: `FormatVersion ${pack.Meta.FormatVersion} · Z-up cm`,
    ok: true,
    blockedErrors: [],
    fidelity: {
      lossless: f.lossless,
      approximated: f.approximated,
      dropped: f.dropped,
    },
    warnings: res.warnings,
    artifactSummary: `FormatVersion ${pack.Meta.FormatVersion} · ${pack.Zones.length} Z-up cm DataAssets · ${pack.WorldPartition.CellsX}×${pack.WorldPartition.CellsY} World Partition cells`,
    snippetLabel: 'pack.json + zones/*.json (live generated)',
    snippet: trimLines(JSON.stringify(previewObj, null, 2), 26),
  };
}

export function inspectWorld(
  worldId: string,
  activeFaults: readonly FaultKind[] = [],
): WorldInspectionResult {
  const entry = STARTER_WORLDS.find((w) => w.id === worldId) ?? STARTER_WORLDS[0];
  const { project, faultedZoneIds } = applyFaults(entry.project, activeFaults);
  const validation = validateProject(project);
  const advisory = advisoryValidation(project);
  const dependencies = scanDependencies(project);
  const review = buildReviewSnapshot(project);

  return {
    entry,
    project,
    activeFaults: [...activeFaults],
    faultedZoneIds,
    validation,
    advisory,
    dependencies,
    review,
    exports: {
      godot: buildGodotPreview(project),
      'ai-rpg': buildAiRpgPreview(project),
      unreal: buildUnrealPreview(project),
    },
  };
}

export { STARTER_WORLDS };
