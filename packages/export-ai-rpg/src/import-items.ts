// import-items.ts — engine ItemDefinition[] → schema ItemPlacement[]

import type { ItemPlacement, ItemSlot, ItemRarity } from '@world-forge/schema';
import { VALID_ITEM_SLOTS, VALID_ITEM_RARITIES } from '@world-forge/schema';
import type { ItemDefinition } from '@ai-rpg-engine/equipment';
import type { FidelityEntry } from './fidelity.js';
import type { ExportedItemPlacement } from './convert-item-placements.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function importItems(
  engineItems: ItemDefinition[],
  zoneIds: string[],
  // F-42772fc9: ContentPack.itemPlacements carries the real authored zoneId /
  // container / lootTableId / grid / hidden. OPTIONAL so a legacy pack without
  // this channel still falls back to first-zone placement.
  itemPlacements?: ExportedItemPlacement[],
): { placements: ItemPlacement[]; warnings: string[]; fidelity: FidelityEntry[] } {
  const warnings: string[] = [];
  const fidelity: FidelityEntry[] = [];

  // EB-014: Early return with empty result when neither items nor itemPlacements exist.
  const hasItems = Array.isArray(engineItems) && engineItems.length > 0;
  const hasItemPlacements = Array.isArray(itemPlacements) && itemPlacements.length > 0;
  if (!hasItems && !hasItemPlacements) {
    return { placements: [], warnings, fidelity };
  }

  const validItems: ItemDefinition[] = [];
  const rawItems = Array.isArray(engineItems) ? engineItems : [];
  for (let i = 0; i < rawItems.length; i++) {
    const entry = rawItems[i];
    if (isPlainObject(entry)) {
      validItems.push(entry as unknown as ItemDefinition);
    } else {
      fidelity.push({
        level: 'dropped',
        domain: 'items',
        severity: 'warning',
        fieldPath: `items[${i}]`,
        message: `Malformed non-object entry at items[${i}] dropped on import.`,
        reason: 'malformed-entry-dropped',
      });
    }
  }

  const knownItemIds = new Set<string>();
  const catalogCountById = new Map<string, number>();
  for (const ei of validItems) {
    const id = typeof ei.id === 'string' ? ei.id : ei.id !== undefined && ei.id !== null ? String(ei.id) : '';
    knownItemIds.add(id);
    catalogCountById.set(id, (catalogCountById.get(id) ?? 0) + 1);
  }

  // F-56ad2937: Group itemPlacements[] by itemId so 1 catalog item -> N placements
  // expands into N ItemPlacements, and report orphan placements referencing unknown
  // itemIds as dropped rather than silently discarding them.
  const placementsById = new Map<string, ExportedItemPlacement[]>();
  const containersByItemId = new Map<string, Set<string>>();
  if (Array.isArray(itemPlacements)) {
    for (let idx = 0; idx < itemPlacements.length; idx++) {
      const p = itemPlacements[idx];
      if (!isPlainObject(p)) {
        fidelity.push({
          level: 'dropped',
          domain: 'items',
          severity: 'warning',
          fieldPath: `itemPlacements[${idx}]`,
          message: `Malformed non-object entry at itemPlacements[${idx}] dropped on import.`,
          reason: 'malformed-entry-dropped',
        });
        continue;
      }
      const pItemId = typeof p.itemId === 'string' ? p.itemId : p.itemId !== undefined && p.itemId !== null ? String(p.itemId) : '';
      if (!pItemId || !knownItemIds.has(pItemId)) {
        const pZone = typeof p.zoneId === 'string' ? p.zoneId : String(p.zoneId ?? '');
        const msg = `Item placement at itemPlacements[${idx}] references unknown itemId '${pItemId || '(missing)'}' (zone '${pZone}') — dropped on import because no matching item exists in items[].`;
        warnings.push(msg);
        fidelity.push({
          level: 'dropped',
          domain: 'items',
          severity: 'warning',
          ...(pItemId ? { entityId: pItemId } : {}),
          fieldPath: `itemPlacements[${idx}]`,
          message: msg,
          reason: 'orphan-item-placement-dropped',
        });
        continue;
      }
      const typed = p as unknown as ExportedItemPlacement;
      const group = placementsById.get(pItemId);
      if (group) group.push(typed);
      else placementsById.set(pItemId, [typed]);

      if (typeof typed.container === 'string' && typed.container.length > 0) {
        let cset = containersByItemId.get(pItemId);
        if (!cset) {
          cset = new Set<string>();
          containersByItemId.set(pItemId, cset);
        }
        cset.add(typed.container);
      }
    }
  }

  if (validItems.length === 0) {
    return { placements: [], warnings, fidelity };
  }

  const defaultZone = zoneIds.length > 0 ? zoneIds[0] : 'unplaced';
  let fallbackCount = 0;
  const placements: ItemPlacement[] = [];
  const seenCatalogById = new Map<string, number>();

  for (const ei of validItems) {
    const eiId = typeof ei.id === 'string' ? ei.id : ei.id !== undefined && ei.id !== null ? String(ei.id) : '';
    const eiName = typeof ei.name === 'string' ? ei.name : ei.name !== undefined && ei.name !== null ? String(ei.name) : eiId;
    const flags = isPlainObject(ei.provenance) ? ei.provenance.flags : undefined;
    const hiddenFromContraband = Array.isArray(flags) && flags.includes('contraband');

    const queue = placementsById.get(eiId);
    const totalCatalogForId = catalogCountById.get(eiId) ?? 1;
    const seenCount = (seenCatalogById.get(eiId) ?? 0) + 1;
    seenCatalogById.set(eiId, seenCount);

    let recordsForItem: Array<ExportedItemPlacement | undefined>;
    if (queue && queue.length > 0) {
      if (totalCatalogForId > 1 && seenCount < totalCatalogForId) {
        recordsForItem = [queue.shift()!];
      } else {
        recordsForItem = queue.splice(0, queue.length);
      }
    } else {
      recordsForItem = [undefined];
    }

    for (const placementRecord of recordsForItem) {
      let zoneId: string;
      let hidden: boolean;
      if (placementRecord) {
        zoneId = typeof placementRecord.zoneId === 'string' ? placementRecord.zoneId : String(placementRecord.zoneId ?? defaultZone);
        hidden = typeof placementRecord.hidden === 'boolean' ? placementRecord.hidden : hiddenFromContraband;
        fidelity.push({
          level: 'lossless', domain: 'items', severity: 'info',
          entityId: eiId, fieldPath: 'zoneId',
          message: `Item '${eiName}' zone restored from pack itemPlacements[] data: '${zoneId}'`,
          reason: 'item-zone-from-pack',
        });
      } else {
        fallbackCount += 1;
        zoneId = defaultZone;
        hidden = hiddenFromContraband;
        fidelity.push({
          level: 'approximated', domain: 'items', severity: 'warning',
          entityId: eiId, fieldPath: 'zoneId',
          message: `Item '${eiName}' placed in first zone '${defaultZone}' (original zone unknown; container, lootTableId, gridX, and gridY metadata lost because no itemPlacements[] record exists)`,
          reason: 'zone-placement-first-zone',
        });
      }

      if (!placementRecord && hiddenFromContraband) {
        fidelity.push({
          level: 'approximated', domain: 'items', severity: 'info',
          entityId: eiId, fieldPath: 'hidden',
          message: `Item '${eiName}' hidden flag derived from contraband provenance`,
          reason: 'hidden-from-contraband',
        });
      }

      const resolvedContainer =
        typeof placementRecord?.container === 'string' && placementRecord.container.length > 0
          ? placementRecord.container
          : undefined;
      const rawDesc = typeof ei.description === 'string' ? ei.description : undefined;
      const knownContainers = containersByItemId.get(eiId);

      // F-7c0e49af: Omit synthesized default descriptions ('An item.' or
      // 'Found in <container>') when restoring an ItemPlacement so re-exporting
      // does not emit a spurious item-container-dropped-when-description-present drop.
      const isSynthesizedDescription =
        rawDesc === undefined ||
        rawDesc === '' ||
        rawDesc === 'An item.' ||
        (resolvedContainer !== undefined && rawDesc === `Found in ${resolvedContainer}`) ||
        (resolvedContainer !== undefined &&
          rawDesc.startsWith('Found in ') &&
          (knownContainers?.has(rawDesc.slice('Found in '.length)) ?? false));

      const rawSlot = ei.slot as unknown;
      let validatedSlot: ItemSlot | undefined;
      if (rawSlot !== undefined && rawSlot !== null) {
        if (typeof rawSlot === 'string' && VALID_ITEM_SLOTS.has(rawSlot as ItemSlot)) {
          validatedSlot = rawSlot as ItemSlot;
        } else {
          fidelity.push({
            level: 'dropped', domain: 'items', severity: 'warning',
            entityId: eiId, fieldPath: 'slot',
            message: `Item '${eiName}' had invalid slot '${String(rawSlot)}' — dropped on import.`,
            reason: 'invalid-item-slot-dropped',
          });
        }
      }

      const rawRarity = ei.rarity as unknown;
      let validatedRarity: ItemRarity | undefined;
      if (rawRarity !== undefined && rawRarity !== null) {
        if (typeof rawRarity === 'string' && VALID_ITEM_RARITIES.has(rawRarity as ItemRarity)) {
          validatedRarity = rawRarity as ItemRarity;
        } else {
          fidelity.push({
            level: 'dropped', domain: 'items', severity: 'warning',
            entityId: eiId, fieldPath: 'rarity',
            message: `Item '${eiName}' had invalid rarity '${String(rawRarity)}' — dropped on import.`,
            reason: 'invalid-item-rarity-dropped',
          });
        }
      }

      const item: ItemPlacement = {
        itemId: eiId,
        name: eiName,
        ...(isSynthesizedDescription ? {} : { description: rawDesc }),
        zoneId,
        hidden,
        ...(validatedSlot !== undefined ? { slot: validatedSlot } : {}),
        ...(validatedRarity !== undefined ? { rarity: validatedRarity } : {}),
      };
      if (resolvedContainer) item.container = resolvedContainer;
      if (typeof placementRecord?.lootTableId === 'string' && placementRecord.lootTableId.length > 0) {
        item.lootTableId = placementRecord.lootTableId;
      }
      if (typeof placementRecord?.gridX === 'number' && Number.isFinite(placementRecord.gridX)) {
        item.gridX = placementRecord.gridX;
      }
      if (typeof placementRecord?.gridY === 'number' && Number.isFinite(placementRecord.gridY)) {
        item.gridY = placementRecord.gridY;
      }

      if (isPlainObject(ei.statModifiers) && Object.keys(ei.statModifiers).length > 0) {
        const statModifiers: Record<string, number> = {};
        for (const [k, v] of Object.entries(ei.statModifiers)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            statModifiers[k] = v;
          } else {
            fidelity.push({
              level: 'dropped', domain: 'items', severity: 'warning',
              entityId: eiId, fieldPath: `statModifiers.${k}`,
              message: `Item '${eiName}' statModifier '${k}' had non-finite or non-numeric value (${String(v)}) — dropped on import.`,
              reason: 'malformed-stat-modifier-dropped',
            });
          }
        }
        if (Object.keys(statModifiers).length > 0) {
          item.statModifiers = statModifiers;
        }
      }
      if (isPlainObject(ei.resourceModifiers) && Object.keys(ei.resourceModifiers).length > 0) {
        const resourceModifiers: Record<string, number> = {};
        for (const [k, v] of Object.entries(ei.resourceModifiers)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            resourceModifiers[k] = v;
          } else {
            fidelity.push({
              level: 'dropped', domain: 'items', severity: 'warning',
              entityId: eiId, fieldPath: `resourceModifiers.${k}`,
              message: `Item '${eiName}' resourceModifier '${k}' had non-finite or non-numeric value (${String(v)}) — dropped on import.`,
              reason: 'malformed-resource-modifier-dropped',
            });
          }
        }
        if (Object.keys(resourceModifiers).length > 0) {
          item.resourceModifiers = resourceModifiers;
        }
      }
      if (Array.isArray(ei.grantedTags) && ei.grantedTags.length > 0) {
        const tags = ei.grantedTags.filter((t): t is string => typeof t === 'string');
        if (tags.length > 0) item.grantedTags = tags;
      }
      if (Array.isArray(ei.grantedVerbs) && ei.grantedVerbs.length > 0) {
        const verbs = ei.grantedVerbs.filter((v): v is string => typeof v === 'string');
        if (verbs.length > 0) item.grantedVerbs = verbs;
      }

      placements.push(item);
    }
  }

  if (fallbackCount > 0) {
    warnings.push(
      fallbackCount === placements.length
        ? `All ${placements.length} item(s) placed in zone '${defaultZone}' (original zones unknown; container, lootTableId, gridX, and gridY metadata lost)`
        : `${fallbackCount} of ${placements.length} item(s) placed in zone '${defaultZone}' (original zone unknown; container, lootTableId, gridX, and gridY metadata lost)`,
    );
  }

  return { placements, warnings, fidelity };
}
