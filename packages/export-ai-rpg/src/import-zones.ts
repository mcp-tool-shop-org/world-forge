// import-zones.ts — engine ZoneDefinition[] → schema Zone[] with auto-layout

import type { Zone } from '@world-forge/schema';
import { formatConditionSpec } from '@world-forge/schema';
import type { ZoneDefinition } from '@ai-rpg-engine/content-schema';
import type { FidelityEntry } from './fidelity.js';
import type { ExportedZone } from './convert-zones.js';

export interface ZoneLayoutOptions {
  defaultWidth?: number;
  defaultHeight?: number;
  spacing?: number;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function importZones(
  // `ExportedZone`, not `ZoneDefinition`: the C3 `entryGate` field lives on
  // engine `main` and is not in the published 3.8.0 type. See ExportedEntryGate.
  engineZones: Array<ZoneDefinition | ExportedZone>,
  options?: ZoneLayoutOptions,
): { zones: Zone[]; fidelity: FidelityEntry[] } {
  const w = options?.defaultWidth ?? 6;
  const h = options?.defaultHeight ?? 5;
  const sp = options?.spacing ?? 4;
  const fidelity: FidelityEntry[] = [];

  const validZones: Array<ZoneDefinition | ExportedZone> = [];
  const rawZones = Array.isArray(engineZones) ? engineZones : [];
  for (let idx = 0; idx < rawZones.length; idx++) {
    const entry = rawZones[idx];
    if (isPlainObject(entry)) {
      validZones.push(entry as ZoneDefinition | ExportedZone);
    } else {
      fidelity.push({
        level: 'dropped', domain: 'zones', severity: 'warning',
        fieldPath: `zones[${idx}]`,
        message: `Malformed non-object entry at zones[${idx}] dropped on import.`,
        reason: 'malformed-entry-dropped',
      });
    }
  }

  const cols = Math.max(1, Math.ceil(Math.sqrt(validZones.length)));
  const rows = Math.ceil(validZones.length / cols);

  if (cols > 20 || rows > 20) {
    fidelity.push({
      level: 'approximated', domain: 'zones', severity: 'warning',
      fieldPath: 'grid-layout',
      message: `Auto-layout grid is ${cols}\u00d7${rows} — exceeds 20\u00d720 recommended maximum. Consider grouping zones into districts.`,
      reason: 'grid-exceeds-recommended-size',
    });
  }

  const zones = validZones.map((ez, i) => {
    const ezId = typeof ez.id === 'string' ? ez.id : ez.id !== undefined && ez.id !== null ? String(ez.id) : '';
    const ezName = typeof ez.name === 'string' ? ez.name : ez.name !== undefined && ez.name !== null ? String(ez.name) : ezId;
    const col = i % cols;
    const row = Math.floor(i / cols);

    // Grid positions are auto-generated — always approximated
    fidelity.push({
      level: 'approximated', domain: 'zones', severity: 'warning',
      entityId: ezId, fieldPath: 'gridX,gridY',
      message: `Zone '${ezName}' grid position auto-generated`,
      reason: 'grid-auto-generated',
    });

    // Reconstruct description from TextBlock[] or string (F-06e3c29b: guard non-object blocks)
    let description = '';
    if (ez.description !== undefined && ez.description !== null) {
      if (Array.isArray(ez.description)) {
        const parts: string[] = [];
        let malformedBlocks = 0;
        for (const b of ez.description) {
          if (isPlainObject(b) && typeof b.text === 'string') {
            parts.push(b.text);
          } else {
            malformedBlocks++;
          }
        }
        if (malformedBlocks > 0) {
          fidelity.push({
            level: 'dropped', domain: 'zones', severity: 'warning',
            entityId: ezId, fieldPath: 'description',
            message: `Zone '${ezName}' had ${malformedBlocks} malformed TextBlock entr${malformedBlocks === 1 ? 'y' : 'ies'} in description — dropped on import.`,
            reason: 'malformed-description-block-dropped',
          });
        }
        description = parts.join(' ');
      } else if (typeof ez.description === 'string') {
        description = ez.description;
      } else {
        fidelity.push({
          level: 'dropped', domain: 'zones', severity: 'warning',
          entityId: ezId, fieldPath: 'description',
          message: `Zone '${ezName}' has non-string/non-array description — defaulted to empty string.`,
          reason: 'malformed-description-dropped',
        });
      }
    }

    // Reconstruct interactables — engine only preserves names
    const interactables: Zone['interactables'] = [];
    if (Array.isArray(ez.interactables)) {
      for (let idx = 0; idx < ez.interactables.length; idx++) {
        const rawItem = ez.interactables[idx];
        if (typeof rawItem === 'string') {
          fidelity.push({
            level: 'approximated', domain: 'zones', severity: 'info',
            entityId: ezId, fieldPath: `interactables.${rawItem}`,
            message: `Interactable '${rawItem}' type defaulted to 'inspect'`,
            reason: 'interactable-type-defaulted',
          });
          interactables.push({ name: rawItem, type: 'inspect' as const });
        } else {
          fidelity.push({
            level: 'dropped', domain: 'zones', severity: 'warning',
            entityId: ezId, fieldPath: `interactables[${idx}]`,
            message: `Zone '${ezName}' interactable at interactables[${idx}] is not a string — dropped on import.`,
            reason: 'malformed-entry-dropped',
          });
        }
      }
    }

    // Reconstruct exits.
    //
    // ⚠ C3/P1 — REPAIRS A REGRESSION C1 INTRODUCED. This line read
    // `condition: e.condition?.type`, which discards `params`. Before C1 that
    // accidentally worked, because the exporter stuffed the WHOLE grammar
    // string into `type` — a garbled export and a lossy import cancelled out.
    // C1 correctly fixed the export to COMPILE through parseSpawnCondition and
    // thereby broke this side: `item:rope` exports as
    // `{ type: 'has-item', params: { id: 'rope' } }` and came back as the bare
    // string `"has-item"`, which parseSpawnCondition REJECTS. So an
    // export→import round-trip produced a project whose exit conditions fail
    // validateSpawnCondition, and nothing caught it because C1's proof was
    // one-directional (it asserted the exported shape, correctly).
    //
    // `formatConditionSpec` is the codec's inverse and re-derives the authored
    // string from the operands. A spec it cannot express yields `undefined` and
    // a fidelity entry rather than an invalid grammar string: an unparseable
    // condition that reaches a project is worse than an absent one, because
    // validateProject rejects the whole project for it.
    const exits: Zone['exits'] = [];
    if (Array.isArray(ez.exits)) {
      for (let idx = 0; idx < ez.exits.length; idx++) {
        const e = ez.exits[idx];
        if (!isPlainObject(e)) {
          fidelity.push({
            level: 'dropped', domain: 'zones', severity: 'warning',
            entityId: ezId, fieldPath: `exits[${idx}]`,
            message: `Zone '${ezName}' exit at exits[${idx}] is not an object — dropped on import.`,
            reason: 'malformed-entry-dropped',
          });
          continue;
        }
        const targetZoneId = typeof e.targetZoneId === 'string' ? e.targetZoneId : String(e.targetZoneId ?? '');
        const label = typeof e.label === 'string' ? e.label : '';
        if (e.condition === undefined || e.condition === null) {
          exits.push({ targetZoneId, label, condition: undefined });
          continue;
        }
        const condition = isPlainObject(e.condition)
          ? formatConditionSpec(e.condition as { type?: unknown; params?: unknown })
          : null;
        if (condition === null) {
          const condType = isPlainObject(e.condition) ? String(e.condition.type) : String(e.condition);
          fidelity.push({
            level: 'approximated', domain: 'zones', severity: 'warning',
            entityId: ezId, fieldPath: `exits.${targetZoneId}.condition`,
            message:
              `Zone '${ezName}' exit to '${targetZoneId}' carries a condition ` +
              `(type '${condType}') that the SpawnCondition ` +
              `grammar cannot express — the exit is imported without a condition.`,
            reason: 'condition-not-expressible-in-grammar',
          });
        }
        exits.push({
          targetZoneId,
          label,
          condition: condition ?? undefined,
        });
      }
    }

    // C3/P2 — decompile the entry gate back to authored grammar, using the same
    // codec as the exits above. A condition the grammar cannot express is
    // dropped WITH a fidelity entry; if that leaves the gate empty, the GATE is
    // dropped rather than re-imported with no conditions — an empty AND-array is
    // vacuously true, so an empty gate silently unlocks the zone.
    let entryGate: Zone['entryGate'];
    const sourceGate = (ez as ExportedZone).entryGate;
    if (isPlainObject(sourceGate)) {
      const conditions: string[] = [];
      const rawGateConditions = Array.isArray(sourceGate.conditions) ? sourceGate.conditions : [];
      for (const spec of rawGateConditions) {
        const authored = isPlainObject(spec)
          ? formatConditionSpec(spec as { type?: unknown; params?: unknown })
          : null;
        if (authored === null) {
          const specType = isPlainObject(spec) ? String(spec.type) : String(spec);
          fidelity.push({
            level: 'approximated', domain: 'zones', severity: 'warning',
            entityId: ezId, fieldPath: 'entryGate.conditions',
            message:
              `Zone '${ezName}' entryGate carries a condition (type '${specType}') ` +
              `that the SpawnCondition grammar cannot express — it was dropped from the imported gate.`,
            reason: 'condition-not-expressible-in-grammar',
          });
          continue;
        }
        conditions.push(authored);
      }
      if (conditions.length > 0) {
        entryGate = {
          conditions,
          mode: sourceGate.mode === 'hard' || sourceGate.mode === 'soft' ? sourceGate.mode : 'hard',
          ...(typeof sourceGate.reason === 'string' ? { reason: sourceGate.reason } : {}),
        };
      } else {
        fidelity.push({
          level: 'approximated', domain: 'zones', severity: 'warning',
          entityId: ezId, fieldPath: 'entryGate',
          message:
            `Zone '${ezName}' entryGate had no expressible conditions, so the GATE was dropped rather than ` +
            `imported empty — an empty condition list reads as "no requirements" and would unlock the zone.`,
          reason: 'entry-gate-dropped-no-expressible-conditions',
        });
      }
    }

    // F-9f90a607 (swarm wave-2): `ez.hazardRefs` (C3/P3 typed-hazard zone
    // bindings) and `ez.scene` (C3/P4 scene descriptor) are correctly
    // POPULATED by convertZones on every export, and were never read here —
    // the same "export got a new channel, import was never updated to match"
    // pattern F-5a257bc8 closes for entity placements, at smaller scope.
    //
    // hazardRefs carries over as-is: it is already a list of ids, nothing to
    // decompile. Cast needed for the same reason `entryGate` below is cast —
    // `hazardRefs` lives on `ExportedZone`, not the plain engine `ZoneDefinition`.
    const ezHazardRefs = (ez as ExportedZone).hazardRefs;
    const filteredHazardRefs = Array.isArray(ezHazardRefs)
      ? ezHazardRefs.filter((r): r is string => typeof r === 'string')
      : [];
    const hazardRefs = filteredHazardRefs.length > 0 ? filteredHazardRefs : undefined;

    // scene.timeOfDay is the ONLY channel `Zone.timeOfDay` has on export
    // (convert-zones.ts never puts it at the zone's top level, only inside
    // `scene`) — so restoring it here is not redundant with anything else.
    const rawScene = isPlainObject((ez as ExportedZone).scene) ? (ez as ExportedZone).scene : undefined;
    const timeOfDay = typeof rawScene?.timeOfDay === 'string' ? rawScene.timeOfDay : undefined;

    if (rawScene?.dressingDensity !== undefined) {
      fidelity.push({
        level: 'approximated', domain: 'zones', severity: 'info',
        entityId: ezId, fieldPath: 'scene.dressingDensity',
        message: `Zone '${ezName}' scene.dressingDensity ('${String(rawScene.dressingDensity)}') cannot be un-derived back into an exact interactables count — dropped on import.`,
        reason: 'dressing-density-not-derivable',
      });
    }

    return {
      id: ezId,
      name: ezName,
      tags: Array.isArray(ez.tags) ? ez.tags.filter((t): t is string => typeof t === 'string') : [],
      description,
      gridX: col * (w + sp),
      gridY: row * (h + sp),
      gridWidth: w,
      gridHeight: h,
      neighbors: Array.isArray(ez.neighbors) ? ez.neighbors.filter((n): n is string => typeof n === 'string') : [],
      exits,
      light: typeof ez.light === 'number' && Number.isFinite(ez.light) ? ez.light : 5,
      noise: typeof ez.noise === 'number' && Number.isFinite(ez.noise) ? ez.noise : 3,
      hazards: Array.isArray(ez.hazards) ? ez.hazards.filter((hz): hz is string => typeof hz === 'string') : [],
      interactables,
      ...(entryGate !== undefined ? { entryGate } : {}),
      ...(hazardRefs !== undefined ? { hazardRefs } : {}),
      ...(timeOfDay !== undefined ? { timeOfDay } : {}),
      ...(typeof (ez as ExportedZone).stratumId === 'string' && (ez as ExportedZone).stratumId
        ? { stratumId: (ez as ExportedZone).stratumId }
        : {}),
    };
  });

  return { zones, fidelity };
}
