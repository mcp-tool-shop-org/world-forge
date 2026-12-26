// import-build-catalog.ts — engine ExportedBuildCatalog → schema BuildCatalogDefinition

import type { BuildCatalogDefinition } from '@world-forge/schema';
import type { ExportedBuildCatalog } from './convert-build-catalog.js';
import type { FidelityEntry } from './fidelity.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readFiniteNumber(
  value: unknown,
  fieldPath: string,
  fidelity: FidelityEntry[],
): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  fidelity.push({
    level: 'approximated',
    domain: 'builds',
    severity: 'warning',
    fieldPath,
    message: `Build catalog field '${fieldPath}' had non-finite or non-numeric value (${String(value)}) — defaulted to 0.`,
    reason: 'malformed-number-defaulted',
  });
  return 0;
}

function sanitizeNumericMap(
  value: unknown,
  fieldPath: string,
  entityId: string | undefined,
  fidelity: FidelityEntry[],
): Record<string, number> {
  if (!isPlainObject(value)) {
    if (value !== undefined && value !== null) {
      fidelity.push({
        level: 'dropped',
        domain: 'builds',
        severity: 'warning',
        ...(entityId ? { entityId } : {}),
        fieldPath,
        message: `Malformed non-object numeric map '${fieldPath}' defaulted to {}.`,
        reason: 'malformed-numeric-map-dropped',
      });
    }
    return {};
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    } else {
      fidelity.push({
        level: 'dropped',
        domain: 'builds',
        severity: 'warning',
        ...(entityId ? { entityId } : {}),
        fieldPath: `${fieldPath}.${k}`,
        message: `Non-finite or non-numeric value (${String(v)}) at '${fieldPath}.${k}' dropped on import.`,
        reason: 'malformed-number-dropped',
      });
    }
  }
  return out;
}

function sanitizeStringArray(
  value: unknown,
  fieldPath: string,
  entityId: string | undefined,
  fidelity: FidelityEntry[],
): string[] {
  if (!Array.isArray(value)) {
    if (value !== undefined && value !== null) {
      fidelity.push({
        level: 'dropped',
        domain: 'builds',
        severity: 'warning',
        ...(entityId ? { entityId } : {}),
        fieldPath,
        message: `Malformed non-array string list '${fieldPath}' defaulted to [].`,
        reason: 'malformed-string-array-dropped',
      });
    }
    return [];
  }
  const out: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (typeof item === 'string') {
      out.push(item);
    } else {
      fidelity.push({
        level: 'dropped',
        domain: 'builds',
        severity: 'warning',
        ...(entityId ? { entityId } : {}),
        fieldPath: `${fieldPath}[${i}]`,
        message: `Malformed non-string entry (${String(item)}) at '${fieldPath}[${i}]' dropped on import.`,
        reason: 'malformed-string-array-entry-dropped',
      });
    }
  }
  return out;
}

function sanitizeOptionalStringArray(
  value: unknown,
  fieldPath: string,
  entityId: string | undefined,
  fidelity: FidelityEntry[],
): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  return sanitizeStringArray(value, fieldPath, entityId, fidelity);
}

function sanitizeOptionalNumericMap(
  value: unknown,
  fieldPath: string,
  entityId: string | undefined,
  fidelity: FidelityEntry[],
): Record<string, number> | undefined {
  if (value === undefined || value === null) return undefined;
  return sanitizeNumericMap(value, fieldPath, entityId, fidelity);
}

function sanitizeTraitEffect(
  value: unknown,
  fieldPath: string,
  entityId: string | undefined,
  fidelity: FidelityEntry[],
): ExportedBuildCatalog['disciplines'][number]['passive'] {
  const cloned = { ...(value as ExportedBuildCatalog['disciplines'][number]['passive']) };
  if (cloned.amount !== undefined && (typeof cloned.amount !== 'number' || !Number.isFinite(cloned.amount))) {
    fidelity.push({
      level: 'dropped',
      domain: 'builds',
      severity: 'warning',
      ...(entityId ? { entityId } : {}),
      fieldPath: `${fieldPath}.amount`,
      message: `Non-finite or non-numeric effect amount (${String(cloned.amount)}) at '${fieldPath}.amount' dropped on import.`,
      reason: 'malformed-number-dropped',
    });
    delete cloned.amount;
  }
  return cloned;
}

export function importBuildCatalog(
  exported: ExportedBuildCatalog | undefined,
): { catalog: BuildCatalogDefinition | undefined; fidelity: FidelityEntry[] } {
  const fidelity: FidelityEntry[] = [];
  if (exported === undefined || exported === null) return { catalog: undefined, fidelity };
  if (!isPlainObject(exported)) {
    fidelity.push({
      level: 'dropped', domain: 'builds', severity: 'warning',
      fieldPath: 'buildCatalog',
      message: 'Malformed non-object buildCatalog dropped on import.',
      reason: 'malformed-entry-dropped',
    });
    return { catalog: undefined, fidelity };
  }

  const packId = exported.packId;
  if (packId !== undefined && packId !== null && packId !== '') {
    fidelity.push({
      level: 'dropped', domain: 'builds', severity: 'info',
      fieldPath: 'packId',
      message: `Build catalog packId '${String(packId)}' stripped (editor-only field)`,
      reason: 'pack-id-stripped',
    });
  }

  const statBudget = readFiniteNumber(exported.statBudget, 'buildCatalog.statBudget', fidelity);
  const maxTraits = readFiniteNumber(exported.maxTraits, 'buildCatalog.maxTraits', fidelity);
  const requiredFlaws = readFiniteNumber(exported.requiredFlaws, 'buildCatalog.requiredFlaws', fidelity);

  const archetypes = (Array.isArray(exported.archetypes) ? exported.archetypes.filter(isPlainObject) : []).map((a, idx) => {
    const id = typeof a.id === 'string' && a.id.length > 0 ? a.id : undefined;
    const prefix = `buildCatalog.archetypes[${idx}]`;
    const resourceOverrides = sanitizeOptionalNumericMap(a.resourceOverrides, `${prefix}.resourceOverrides`, id, fidelity);
    const startingInventory = sanitizeOptionalStringArray(a.startingInventory, `${prefix}.startingInventory`, id, fidelity);
    const grantedVerbs = sanitizeOptionalStringArray(a.grantedVerbs, `${prefix}.grantedVerbs`, id, fidelity);
    return {
      ...(a as ExportedBuildCatalog['archetypes'][number]),
      statPriorities: sanitizeNumericMap(a.statPriorities, `${prefix}.statPriorities`, id, fidelity),
      ...(resourceOverrides !== undefined ? { resourceOverrides } : {}),
      startingTags: sanitizeStringArray(a.startingTags, `${prefix}.startingTags`, id, fidelity),
      ...(startingInventory !== undefined ? { startingInventory } : {}),
      ...(grantedVerbs !== undefined ? { grantedVerbs } : {}),
    };
  });

  const backgrounds = (Array.isArray(exported.backgrounds) ? exported.backgrounds.filter(isPlainObject) : []).map((b, idx) => {
    const id = typeof b.id === 'string' && b.id.length > 0 ? b.id : undefined;
    const prefix = `buildCatalog.backgrounds[${idx}]`;
    const startingInventory = sanitizeOptionalStringArray(b.startingInventory, `${prefix}.startingInventory`, id, fidelity);
    const factionModifiers = sanitizeOptionalNumericMap(b.factionModifiers, `${prefix}.factionModifiers`, id, fidelity);
    return {
      ...(b as ExportedBuildCatalog['backgrounds'][number]),
      statModifiers: sanitizeNumericMap(b.statModifiers, `${prefix}.statModifiers`, id, fidelity),
      startingTags: sanitizeStringArray(b.startingTags, `${prefix}.startingTags`, id, fidelity),
      ...(startingInventory !== undefined ? { startingInventory } : {}),
      ...(factionModifiers !== undefined ? { factionModifiers } : {}),
    };
  });

  const traits = (Array.isArray(exported.traits) ? exported.traits.filter(isPlainObject) : []).map((t, idx) => {
    const id = typeof t.id === 'string' && t.id.length > 0 ? t.id : undefined;
    const prefix = `buildCatalog.traits[${idx}]`;
    const incompatibleWith = sanitizeOptionalStringArray(t.incompatibleWith, `${prefix}.incompatibleWith`, id, fidelity);
    return {
      ...(t as ExportedBuildCatalog['traits'][number]),
      effects: (Array.isArray(t.effects) ? t.effects.filter(isPlainObject) : []).map((e, eIdx) =>
        sanitizeTraitEffect(e, `${prefix}.effects[${eIdx}]`, id, fidelity),
      ),
      ...(incompatibleWith !== undefined ? { incompatibleWith } : {}),
    };
  });

  const disciplines = (Array.isArray(exported.disciplines) ? exported.disciplines.filter(isPlainObject) : []).map((d, idx) => {
    const id = typeof d.id === 'string' && d.id.length > 0 ? d.id : undefined;
    const prefix = `buildCatalog.disciplines[${idx}]`;
    let passive: ExportedBuildCatalog['disciplines'][number]['passive'];
    if (isPlainObject(d.passive)) {
      passive = sanitizeTraitEffect(d.passive, `${prefix}.passive`, id, fidelity);
    } else {
      fidelity.push({
        level: 'approximated',
        domain: 'builds',
        severity: 'warning',
        ...(id ? { entityId: id } : {}),
        fieldPath: `${prefix}.passive`,
        message: `Discipline '${id ?? idx}' had missing or malformed passive effect — substituted placeholder { type: 'grant-tag', tag: '' }.`,
        reason: 'malformed-discipline-effect-defaulted',
      });
      passive = { type: 'grant-tag', tag: '' };
    }
    let drawback: ExportedBuildCatalog['disciplines'][number]['drawback'];
    if (isPlainObject(d.drawback)) {
      drawback = sanitizeTraitEffect(d.drawback, `${prefix}.drawback`, id, fidelity);
    } else {
      fidelity.push({
        level: 'approximated',
        domain: 'builds',
        severity: 'warning',
        ...(id ? { entityId: id } : {}),
        fieldPath: `${prefix}.drawback`,
        message: `Discipline '${id ?? idx}' had missing or malformed drawback effect — substituted placeholder { type: 'grant-tag', tag: '' }.`,
        reason: 'malformed-discipline-effect-defaulted',
      });
      drawback = { type: 'grant-tag', tag: '' };
    }
    const requiredTags = sanitizeOptionalStringArray(d.requiredTags, `${prefix}.requiredTags`, id, fidelity);
    return {
      ...(d as ExportedBuildCatalog['disciplines'][number]),
      passive,
      drawback,
      ...(requiredTags !== undefined ? { requiredTags } : {}),
    };
  });

  const crossTitles = (Array.isArray(exported.crossTitles) ? exported.crossTitles.filter(isPlainObject) : []).map((ct, idx) => ({
    ...(ct as ExportedBuildCatalog['crossTitles'][number]),
    tags: sanitizeStringArray(ct.tags, `buildCatalog.crossTitles[${idx}].tags`, undefined, fidelity),
  }));

  const entanglements = (Array.isArray(exported.entanglements) ? exported.entanglements.filter(isPlainObject) : []).map((e, idx) => {
    const id = typeof e.id === 'string' && e.id.length > 0 ? e.id : undefined;
    const prefix = `buildCatalog.entanglements[${idx}]`;
    return {
      ...(e as ExportedBuildCatalog['entanglements'][number]),
      effects: (Array.isArray(e.effects) ? e.effects.filter(isPlainObject) : []).map((ef, eIdx) =>
        sanitizeTraitEffect(ef, `${prefix}.effects[${eIdx}]`, id, fidelity),
      ),
    };
  });

  return {
    catalog: {
      statBudget,
      maxTraits,
      requiredFlaws,
      archetypes,
      backgrounds,
      traits,
      disciplines,
      crossTitles,
      entanglements,
    },
    fidelity,
  };
}
