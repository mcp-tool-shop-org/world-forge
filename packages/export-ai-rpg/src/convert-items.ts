// convert-items.ts — WorldProject item placements → engine ItemDefinition[]

import type { WorldProject, ItemPlacement } from '@world-forge/schema';
import type { ItemDefinition } from '@ai-rpg-engine/equipment';
import type { FidelityEntry } from './fidelity.js';
import { sortRecord } from './json-clone.js';
import {
  resolveMappingAction,
  resolveSemanticPolicy,
  type ResolvedSemanticPolicy,
  type SemanticPolicyTier,
} from './semantic-policy.js';

/**
 * AIR-A-004: Explicit allowlists for item slot and rarity values.
 * Mirrors the VALID_CONNECTION_KINDS pattern used in @world-forge/schema validate.ts.
 *
 * F-1c1a6e56 (swarm wave-2): the schema's `ItemSlot` union has SIX members
 * ('weapon'|'armor'|'trinket'|'tool'|'accessory'|'consumable' —
 * schema/src/entities.ts:49); this allowlist only recognizes five. That is
 * NOT a bug to patch by adding 'consumable' here — the engine's own
 * `EquipmentSlot` (@ai-rpg-engine/equipment types.d.ts) is the same five
 * values and has no consumable-equivalent slot at all, so there is nowhere
 * legitimate for an authored 'consumable' to land. The real gap this finding
 * closes is the SILENCE: narrowSlot/narrowRarity had no warnings/fidelity
 * channel at all, so the fallback to 'trinket' was unreported. See
 * narrowSlot below for the reporting fix.
 */
/** @internal Exported for drift-guard tests only (F-75ebfa0a). */
export const VALID_ITEM_SLOTS = new Set<ItemDefinition['slot']>([
  'weapon', 'armor', 'accessory', 'tool', 'trinket',
]);

/** @internal Exported for drift-guard tests only (F-75ebfa0a). */
export const VALID_ITEM_RARITIES = new Set<ItemDefinition['rarity']>([
  'common', 'uncommon', 'rare', 'legendary',
]);

/**
 * Narrow an authored slot string to the engine's closed `EquipmentSlot` set,
 * reporting the fallback instead of applying it silently (F-1c1a6e56).
 *
 * `warnings`/`fidelity` are optional so this stays backward-compatible with
 * any caller that does not care to observe the loss.
 */
function narrowSlot(
  itemId: string,
  label: string,
  value: string | undefined,
  warnings?: string[],
  fidelity?: FidelityEntry[],
  consumableTier?: SemanticPolicyTier,
): ItemDefinition['slot'] {
  if (value && VALID_ITEM_SLOTS.has(value as ItemDefinition['slot'])) {
    return value as ItemDefinition['slot'];
  }
  if (value === undefined) {
    // Unset slot is the common/expected case (slot is optional on
    // ItemPlacement) — nothing was authored to lose, so this mirrors
    // narrowRarity's silent default rather than warning on every item that
    // simply didn't set one.
    return 'trinket';
  }
  // A NON-undefined value that still isn't in VALID_ITEM_SLOTS is either the
  // 'consumable' gap this finding names, or a genuine typo/unrecognized
  // string — either way, something was authored and then lost, which is
  // exactly the silence this finding closes.
  const emitConsoleWarn = !warnings && !fidelity;
  const isConsumable = value === 'consumable';
  const msg = isConsumable
    ? `Item "${itemId}" (${label}) has slot 'consumable', which is schema-legal but has NO equivalent in the engine's EquipmentSlot set (weapon/armor/accessory/tool/trinket) — narrowed to 'trinket'. The item will not function as a consumable at runtime.`
    : `Item "${itemId}" (${label}) has an unrecognized slot '${value}' — narrowed to 'trinket'. Valid slots: ${[...VALID_ITEM_SLOTS].join(', ')}.`;
  if (emitConsoleWarn) console.warn(`[convert-items] ${msg}`);
  warnings?.push(msg);
  fidelity?.push({
    domain: 'items',
    level: 'approximated',
    severity: 'warning',
    entityId: itemId,
    fieldPath: 'slot',
    message: msg,
    reason: isConsumable ? 'item-slot-no-engine-target' : 'item-slot-unrecognized-fallback',
    ...(isConsumable
      ? {
          mappingId: 'item.consumable-to-trinket' as const,
          policyTier: consumableTier,
        }
      : {}),
  });
  return 'trinket';
}

function narrowRarity(
  itemId: string,
  label: string,
  value: string | undefined,
  warnings?: string[],
  fidelity?: FidelityEntry[],
): ItemDefinition['rarity'] {
  if (value && VALID_ITEM_RARITIES.has(value as ItemDefinition['rarity'])) {
    return value as ItemDefinition['rarity'];
  }
  if (value === undefined) {
    // Unset rarity is the common/expected case (rarity is optional on
    // ItemPlacement) — not worth a warning, just the documented default.
    return 'common';
  }
  const emitConsoleWarn = !warnings && !fidelity;
  const msg = `Item "${itemId}" (${label}) has an unrecognized rarity '${value}' — narrowed to 'common'. Valid rarities: ${[...VALID_ITEM_RARITIES].join(', ')}.`;
  if (emitConsoleWarn) console.warn(`[convert-items] ${msg}`);
  warnings?.push(msg);
  fidelity?.push({
    domain: 'items',
    level: 'approximated',
    severity: 'warning',
    entityId: itemId,
    fieldPath: 'rarity',
    message: msg,
    reason: 'item-rarity-unrecognized-fallback',
  });
  return 'common';
}

function detectCatalogConflicts(first: ItemPlacement, dup: ItemPlacement): string[] {
  const conflicts: string[] = [];
  if ((first.name || first.itemId) !== (dup.name || dup.itemId)) conflicts.push('name');
  if ((first.description ?? '') !== (dup.description ?? '')) conflicts.push('description');
  if ((first.slot ?? 'trinket') !== (dup.slot ?? 'trinket')) conflicts.push('slot');
  if ((first.rarity ?? 'common') !== (dup.rarity ?? 'common')) conflicts.push('rarity');
  if (Boolean(first.hidden) !== Boolean(dup.hidden)) conflicts.push('hidden');
  if (JSON.stringify(sortRecord(first.statModifiers ?? {})) !== JSON.stringify(sortRecord(dup.statModifiers ?? {}))) {
    conflicts.push('statModifiers');
  }
  if (JSON.stringify(sortRecord(first.resourceModifiers ?? {})) !== JSON.stringify(sortRecord(dup.resourceModifiers ?? {}))) {
    conflicts.push('resourceModifiers');
  }
  if (JSON.stringify(first.grantedTags ?? []) !== JSON.stringify(dup.grantedTags ?? [])) {
    conflicts.push('grantedTags');
  }
  if (JSON.stringify(first.grantedVerbs ?? []) !== JSON.stringify(dup.grantedVerbs ?? [])) {
    conflicts.push('grantedVerbs');
  }
  if ((first.iconId ?? '') !== (dup.iconId ?? '')) {
    conflicts.push('iconId');
  }
  return conflicts;
}

/**
 * Convert project item placements → engine `ItemDefinition[]`.
 *
 * **Precondition:** `validateProject(project).valid === true`. Converters do
 * not guard against missing nested properties and will throw if input is
 * malformed. (AIR-B-006)
 *
 * F-1c1a6e56 (swarm wave-2): `warnings`/`fidelity` give this converter the
 * same reporting channel every sibling converter already has
 * (convertEntities, convertPlacements, convertZones, convertPlayerTemplate).
 * Both optional — omitting them behaves exactly like the pre-fix signature.
 *
 * F-56ad2937: Deduplicates catalog definitions by `itemId` while preserving all
 * placements via `convertItemPlacements`, emitting a conflict warning + fidelity
 * entry when duplicate `itemId` placements carry conflicting catalog metadata.
 */
export function convertItems(
  project: WorldProject,
  warnings?: string[],
  fidelity?: FidelityEntry[],
  policy?: ResolvedSemanticPolicy,
): ItemDefinition[] {
  const emitConsoleWarn = !warnings && !fidelity;
  const resolvedPolicy = policy ?? resolveSemanticPolicy('legacy');
  const consumableAction = resolveMappingAction(resolvedPolicy, 'item.consumable-to-trinket');
  const hiddenAction = resolveMappingAction(resolvedPolicy, 'item.hidden-to-contraband');

  // Group containers per itemId so a multi-placement item across different
  // containers without an explicit description synthesizes 'An item.' rather
  // than baking only the first container into the shared catalog entry.
  const containersByItemId = new Map<string, Set<string>>();
  for (const ip of project.itemPlacements) {
    let set = containersByItemId.get(ip.itemId);
    if (!set) {
      set = new Set<string>();
      containersByItemId.set(ip.itemId, set);
    }
    set.add(ip.container ?? '');
  }

  const seenById = new Map<string, ItemPlacement>();
  const out: ItemDefinition[] = [];

  for (const ip of project.itemPlacements) {
    const first = seenById.get(ip.itemId);
    if (first) {
      const conflicts = detectCatalogConflicts(first, ip);
      if (conflicts.length > 0) {
        const label = ip.name || ip.itemId;
        const msg = `Item "${ip.itemId}" (${label}) appears multiple times in itemPlacements with conflicting catalog metadata (${conflicts.join(', ')}) — keeping the first placement's catalog definition in ContentPack.items.`;
        if (emitConsoleWarn) console.warn(`[convert-items] ${msg}`);
        warnings?.push(msg);
        fidelity?.push({
          domain: 'items',
          level: 'approximated',
          severity: 'warning',
          entityId: ip.itemId,
          fieldPath: conflicts[0],
          message: msg,
          reason: 'duplicate-item-catalog-conflict',
        });
      }
      continue;
    }

    seenById.set(ip.itemId, ip);
    const label = ip.name || ip.itemId;
    if (ip.slot === 'consumable' && consumableAction.effectiveAction === 'dropped') {
      const msg = `Item "${ip.itemId}" (${label}) with slot 'consumable' omitted from ContentPack.items (semantic policy drop-with-ledger — @ai-rpg-engine/equipment has no consumable slot).`;
      if (emitConsoleWarn) console.warn(`[convert-items] ${msg}`);
      warnings?.push(msg);
      fidelity?.push({
        domain: 'items',
        level: 'dropped',
        severity: 'warning',
        entityId: ip.itemId,
        fieldPath: 'slot',
        message: msg,
        reason: 'item-consumable-dropped-by-policy',
        mappingId: 'item.consumable-to-trinket',
        policyTier: consumableAction.configuredTier,
      });
      continue;
    }

    // F-06fd0fb3: when both description and container are authored, the
    // description wins and container is dropped (it is only folded in on the
    // empty-description branch). Report that drop instead of staying silent.
    if (ip.description && ip.container) {
      const msg = `Item "${ip.itemId}" (${label}) has both description and container authored — container '${ip.container}' was dropped rather than folded into the description.`;
      if (emitConsoleWarn) console.warn(`[convert-items] ${msg}`);
      warnings?.push(msg);
      fidelity?.push({
        domain: 'items',
        level: 'dropped',
        severity: 'warning',
        entityId: ip.itemId,
        fieldPath: 'container',
        message: msg,
        reason: 'item-container-dropped-when-description-present',
      });
    }

    const distinctContainers = containersByItemId.get(ip.itemId);
    const sharedContainer = distinctContainers && distinctContainers.size === 1 ? ip.container : undefined;

    const item: ItemDefinition = {
      id: ip.itemId,
      name: ip.name || ip.itemId,
      description: ip.description || (sharedContainer ? `Found in ${sharedContainer}` : 'An item.'),
      slot: narrowSlot(ip.itemId, label, ip.slot, warnings, fidelity, consumableAction.configuredTier),
      rarity: narrowRarity(ip.itemId, label, ip.rarity, warnings, fidelity),
    };

    // Pass through stat modifiers if authored (F-9bcffb2c: sort keys + clone)
    if (ip.statModifiers && Object.keys(ip.statModifiers).length > 0) {
      item.statModifiers = sortRecord(ip.statModifiers);
    }

    // Pass through resource modifiers if authored (F-9bcffb2c: sort keys + clone)
    if (ip.resourceModifiers && Object.keys(ip.resourceModifiers).length > 0) {
      item.resourceModifiers = sortRecord(ip.resourceModifiers);
    }

    // Pass through granted tags
    if (ip.grantedTags && ip.grantedTags.length > 0) {
      item.grantedTags = [...ip.grantedTags];
    }

    // Pass through granted verbs
    if (ip.grantedVerbs && ip.grantedVerbs.length > 0) {
      item.grantedVerbs = [...ip.grantedVerbs];
    }

    // Provenance for hidden/contraband items.
    // F-06fd0fb3 / F-00bb820e: map-visibility (`hidden`) is re-encoded as the
    // engine's ECONOMIC legality flag `contraband` under legacy/consented mode,
    // or omitted cleanly under semantic policy `drop-with-ledger`.
    if (ip.hidden) {
      if (hiddenAction.effectiveAction === 'dropped') {
        const msg = `Item "${ip.itemId}" (${label}) has hidden:true — omitted provenance flag 'contraband' (semantic policy drop-with-ledger so a hidden item is not marked illegal goods).`;
        if (emitConsoleWarn) console.warn(`[convert-items] ${msg}`);
        warnings?.push(msg);
        fidelity?.push({
          domain: 'items',
          level: 'dropped',
          severity: 'warning',
          entityId: ip.itemId,
          fieldPath: 'hidden',
          message: msg,
          reason: 'item-hidden-contraband-dropped-by-policy',
          mappingId: 'item.hidden-to-contraband',
          policyTier: hiddenAction.configuredTier,
        });
      } else {
        item.provenance = { flags: ['contraband' as const] };
        const msg = `Item "${ip.itemId}" (${label}) has hidden:true, re-encoded as provenance flag 'contraband'. Map-visibility became an economic legality flag; the engine will treat this item as illegal goods.`;
        if (emitConsoleWarn) console.warn(`[convert-items] ${msg}`);
        warnings?.push(msg);
        fidelity?.push({
          domain: 'items',
          level: 'approximated',
          severity: 'warning',
          entityId: ip.itemId,
          fieldPath: 'hidden',
          message: msg,
          reason: 'hidden-reencoded-as-contraband',
          mappingId: 'item.hidden-to-contraband',
          policyTier: hiddenAction.configuredTier,
        });
      }
    }

    out.push(item);
  }

  return out;
}
