/**
 * summary.ts — UE-FT-005 human-readable pack summary.
 *
 * Reads an on-disk Unreal pack directory and produces a compact, human-scan
 * overview: zone/district/entity/asset counts, format version, whether the
 * pack is signed, total size on disk. Pure function — I/O is a single `fs`
 * walk; the caller prints it. CLI wraps this in `--summary`.
 */

import { readFile, stat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { UNREAL_PACK_FORMAT_VERSION, type UnrealContentPack, type UnrealPackMeta } from './export.js';
import type { UnrealTileManifest } from './convert-tile-layers.js';
import type { UnrealPropManifest } from './convert-props.js';
import { migrateUnrealPack, isMigrationError } from './migrations.js';
import { verifyPackPayloadOnDisk } from './signing.js';

export type FormatStatus = 'current' | 'migratable' | 'forward-compat' | 'incompatible' | 'malformed';

export interface PackSummary {
  packDir: string;
  meta: {
    id: string;
    name: string;
    version: string;
    formatVersion: string;
    formatStatus: FormatStatus;
    formatDetail?: string;
    migrationSteps: Array<{ from: string; to: string }>;
    signed: boolean;
    signatureAlgorithm?: string;
    /** Present when `signed` is true — result of verifyPackSignature. */
    signatureValid?: boolean;
    signatureReason?: string;
  };
  counts: {
    zones: number;
    districts: number;
    actors: number;
    parallaxActors: number;
    transitions: number;
    spawns: number;
    landmarks: number;
    connections: number;
    /** Unique `AssetRef`/`*AssetId` values referenced across zones + parallax. */
    assetRefs: number;
    hismTileClusters: number;
    hismTileHints: number;
    hismPropHints: number;
    hismTotalInstances: number;
  };
  sizeBytes: number;
}

export interface SummaryError {
  error: string;
  hint?: string;
}

function stripUtf8Bom(raw: string): string {
  return raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
}

async function readJson<T>(path: string): Promise<T> {
  const raw = await readFile(path, 'utf-8');
  return JSON.parse(stripUtf8Bom(raw)) as T;
}

async function listJsonFiles(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && e.name.endsWith('.json')).map((e) => e.name);
  } catch {
    return [];
  }
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        total += await dirSize(full);
      } else if (entry.isFile()) {
        const s = await stat(full);
        total += s.size;
      }
    }
  } catch {
    // Unreadable dir → 0 contribution; caller already validated the root.
  }
  return total;
}

/**
 * Build a summary of the pack at `packDir`. Returns `SummaryError` (not
 * `throw`) for missing/malformed packs so the CLI can print a clean message.
 */
export async function summarizePack(packDir: string): Promise<PackSummary | SummaryError> {
  // Validate pack.json exists and parses.
  let meta: UnrealPackMeta;
  try {
    meta = await readJson<UnrealPackMeta>(join(packDir, 'pack.json'));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      error: `Cannot read pack.json at ${packDir}: ${message}`,
      hint: 'Check that the directory exists and contains a pack.json produced by world-forge-export-unreal.',
    };
  }

  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return {
      error: `pack.json at ${packDir} is not a JSON object — is this a world-forge Unreal pack?`,
      hint: 'Re-export from the editor or CLI to regenerate a well-formed pack.',
    };
  }

  if (typeof meta.FormatVersion !== 'string') {
    return {
      error: `pack.json at ${packDir} is missing FormatVersion — is this a world-forge Unreal pack?`,
      hint: 'Re-export from the editor or CLI to regenerate a well-formed pack.',
    };
  }

  const zoneFiles = await listJsonFiles(join(packDir, 'zones'));
  const districtFiles = await listJsonFiles(join(packDir, 'districts'));

  let actors = 0;
  let parallaxActors = 0;
  let transitions = 0;
  let spawns = 0;
  let connections = 0;
  let tilesManifest: UnrealTileManifest | undefined;
  let propsManifest: UnrealPropManifest | undefined;
  const assetRefs = new Set<string>();

  try {
    const manifest = await readJson<{ All?: unknown[] } | null>(join(packDir, 'actors', 'manifest.json'));
    actors = manifest && typeof manifest === 'object' && Array.isArray(manifest.All) ? manifest.All.length : 0;
  } catch {
    // actors/manifest.json optional — empty packs may omit it.
  }
  try {
    const parallax = await readJson<{ Actors?: unknown[] } | null>(join(packDir, 'actors', 'parallax-manifest.json'));
    parallaxActors =
      parallax && typeof parallax === 'object' && Array.isArray(parallax.Actors) ? parallax.Actors.length : 0;
  } catch {
    // optional
  }
  try {
    const trans = await readJson<unknown[]>(join(packDir, 'actors', 'transitions.json'));
    transitions = Array.isArray(trans) ? trans.length : 0;
  } catch {
    // optional
  }
  try {
    const spawnList = await readJson<unknown[]>(join(packDir, 'actors', 'spawns.json'));
    spawns = Array.isArray(spawnList) ? spawnList.length : 0;
  } catch {
    // optional (absent on pre-1.3 packs)
  }
  try {
    const rawTiles = await readJson<UnrealTileManifest | null>(join(packDir, 'actors', 'tiles.json'));
    if (rawTiles && typeof rawTiles === 'object') tilesManifest = rawTiles;
  } catch {
    // optional (absent on pre-1.2 packs)
  }
  try {
    const rawProps = await readJson<UnrealPropManifest | null>(join(packDir, 'actors', 'props.json'));
    if (rawProps && typeof rawProps === 'object') propsManifest = rawProps;
  } catch {
    // optional (absent on pre-1.2 packs)
  }
  try {
    const cons = await readJson<unknown[]>(join(packDir, 'connections.json'));
    connections = Array.isArray(cons) ? cons.length : 0;
  } catch {
    // optional
  }

  // Walk zone files to collect referenced asset ids.
  for (const file of zoneFiles) {
    try {
      const zone = await readJson<{
        BackgroundAssetId?: string;
        TilesetAssetId?: string;
        SkylineAssetId?: string;
        ParallaxLayers?: Array<{ AssetRef?: string } | null>;
      } | null>(join(packDir, 'zones', file));
      if (!zone || typeof zone !== 'object') continue;
      if (zone.BackgroundAssetId) assetRefs.add(zone.BackgroundAssetId);
      if (zone.TilesetAssetId) assetRefs.add(zone.TilesetAssetId);
      if (zone.SkylineAssetId) assetRefs.add(zone.SkylineAssetId);
      if (Array.isArray(zone.ParallaxLayers)) {
        for (const p of zone.ParallaxLayers) {
          if (p && typeof p === 'object' && p.AssetRef) assetRefs.add(p.AssetRef);
        }
      }
    } catch {
      // Skip malformed zone — summary is best-effort, not a validator.
    }
  }

  const sizeBytes = await dirSize(packDir);

  const hismTileClusters = Array.isArray(tilesManifest?.HismClusters) ? tilesManifest.HismClusters.length : 0;
  const tileHintsList = Array.isArray(tilesManifest?.InstancingHints) ? tilesManifest.InstancingHints : [];
  const propHintsList = Array.isArray(propsManifest?.InstancingHints) ? propsManifest.InstancingHints : [];
  const hismTileHints = tileHintsList.length;
  const hismPropHints = propHintsList.length;
  const tileInstances = tileHintsList.length > 0
    ? tileHintsList.reduce((sum, h) => sum + (Number.isFinite(h?.InstanceCount) ? h.InstanceCount : 0), 0)
    : (Array.isArray(tilesManifest?.HismClusters)
        ? tilesManifest.HismClusters.reduce(
            (sum, c) => sum + (Array.isArray(c?.InstanceTransforms) ? c.InstanceTransforms.length : 0),
            0,
          )
        : 0);
  const propInstances = propHintsList.reduce(
    (sum, h) => sum + (Number.isFinite(h?.InstanceCount) ? h.InstanceCount : 0),
    0,
  );
  const hismTotalInstances = tileInstances + propInstances;

  // Evaluate FormatVersion compatibility + migration path via migrateUnrealPack.
  const envelope = {
    Meta: meta,
    Zones: [],
    Districts: [],
    Actors: { ByZone: {}, All: [], Dropped: [], Incomplete: false },
    Connections: [],
    WorldPartition: {
      CellSizeCm: 12800,
      CellsX: 1,
      CellsY: 1,
      ExtentCm: { WidthCm: 100, DepthCm: 100 },
      SourceMode: 'dungeon',
      TileSizeCm: meta.TileSizeCm ?? 100,
    },
    Parallax: { Actors: [] },
    Transitions: [],
    Strata: { Strata: [], Links: [] },
    Tiles: tilesManifest ?? { Layers: [], CollisionBoxes: [], HismClusters: [] },
    Props: propsManifest ?? { Actors: [], CollisionBoxes: [] },
    Hazards: { Volumes: [], Definitions: [] },
    Spawns: [],
  } as UnrealContentPack;
  const mig = migrateUnrealPack(envelope, UNREAL_PACK_FORMAT_VERSION);
  let formatStatus: FormatStatus = 'current';
  let formatDetail: string | undefined;
  let migrationSteps: Array<{ from: string; to: string }> = [];
  if (isMigrationError(mig)) {
    formatStatus = mig.code === 'UNKNOWN_MAJOR' ? 'incompatible' : 'malformed';
    formatDetail = mig.message;
  } else if (mig.warnings.length > 0) {
    formatStatus = 'forward-compat';
    formatDetail = mig.warnings[0].message;
  } else if (mig.appliedSteps.length > 0) {
    formatStatus = 'migratable';
    migrationSteps = mig.appliedSteps;
    formatDetail = mig.appliedSteps.map((s) => `${s.from}->${s.to}`).join(' -> ');
  }

  const sig = meta.Signature;
  let signatureValid: boolean | undefined;
  let signatureReason: string | undefined;
  if (sig !== undefined && sig !== null) {
    // F-38fa7a71 / F-c05ddc11: verify both Meta and any signed payload files on disk.
    const verified = await verifyPackPayloadOnDisk(meta, packDir);
    signatureValid = verified.valid;
    signatureReason = verified.reason;
  }
  return {
    packDir,
    meta: {
      id: meta.Id,
      name: meta.Name,
      version: meta.Version,
      formatVersion: meta.FormatVersion,
      formatStatus,
      formatDetail,
      migrationSteps,
      signed: sig !== undefined && sig !== null,
      signatureAlgorithm: typeof sig === 'object' && sig !== null ? sig.algorithm : undefined,
      signatureValid,
      signatureReason,
    },
    counts: {
      zones: zoneFiles.length,
      districts: districtFiles.length,
      actors,
      parallaxActors,
      transitions,
      spawns,
      landmarks: 0, // landmarks are a WorldProject field not exported to UE packs
      connections,
      assetRefs: assetRefs.size,
      hismTileClusters,
      hismTileHints,
      hismPropHints,
      hismTotalInstances,
    },
    sizeBytes,
  };
}

/** Format a summary for stdout printing. Multi-line, aligned values. */
export function formatSummary(summary: PackSummary): string {
  const sizeKb = (summary.sizeBytes / 1024).toFixed(1);
  const lines: string[] = [
    `Pack: ${summary.meta.name} (${summary.meta.id})`,
    `  Version:       ${summary.meta.version}`,
    `  FormatVersion: ${summary.meta.formatVersion} (${formatStatusTag(summary)})`,
    `  Signed:        ${formatSignedLine(summary)}`,
    `  Size on disk:  ${sizeKb} KB`,
    `  Zones:         ${summary.counts.zones}`,
    `  Districts:     ${summary.counts.districts}`,
    `  Actors:        ${summary.counts.actors}`,
    `  Parallax:      ${summary.counts.parallaxActors}`,
    `  Transitions:   ${summary.counts.transitions}`,
    `  Spawns:        ${summary.counts.spawns}`,
    `  Connections:   ${summary.counts.connections}`,
    `  Asset refs:    ${summary.counts.assetRefs}`,
  ];
  const hasHism =
    summary.counts.hismTileClusters > 0 ||
    summary.counts.hismTileHints > 0 ||
    summary.counts.hismPropHints > 0;
  if (hasHism) {
    lines.push(
      `  HISM batches:  ${summary.counts.hismTileClusters} tile cluster(s), ${summary.counts.hismTileHints} tile hint(s), ${summary.counts.hismPropHints} prop hint(s) (${summary.counts.hismTotalInstances} instances)`,
    );
  }
  if (summary.meta.formatStatus !== 'current' && summary.meta.formatDetail) {
    lines.push(`  FormatNote:    ${summary.meta.formatDetail}`);
  }
  return lines.join('\n');
}

function formatStatusTag(summary: PackSummary): string {
  if (summary.meta.formatStatus === 'migratable' && summary.meta.migrationSteps.length > 0) {
    const chain = [
      summary.meta.migrationSteps[0].from,
      ...summary.meta.migrationSteps.map((s) => s.to),
    ].join(' -> ');
    return `migratable: ${chain}`;
  }
  return summary.meta.formatStatus;
}

function formatSignedLine(summary: PackSummary): string {
  if (!summary.meta.signed) return 'no';
  const algo = summary.meta.signatureAlgorithm ?? 'unknown';
  if (summary.meta.signatureValid === true) return `yes (${algo}, valid)`;
  const reason = summary.meta.signatureReason ? `: ${summary.meta.signatureReason}` : '';
  return `yes (${algo}, INVALID${reason})`;
}
