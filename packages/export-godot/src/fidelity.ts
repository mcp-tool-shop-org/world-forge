/**
 * fidelity.ts — Structured export fidelity reporting for the Godot target.
 *
 * Mirrors the shape of `@world-forge/export-unreal/fidelity` so cross-lane
 * comparison can normalize both into a shared report format.
 */

export type FidelityLevel = 'lossless' | 'approximated' | 'dropped';
export type FidelitySeverity = 'info' | 'warning' | 'error';
export type FidelityDomain =
    | 'zones' | 'districts' | 'entities' | 'items'
    | 'connections' | 'navigation' | 'assets' | 'dialogues'
    | 'loot' | 'spawn-points' | 'transitions' | 'tiles' | 'props' | 'economy' | 'structures' | 'world';

export interface FidelityEntry {
    level: FidelityLevel;
    domain: FidelityDomain;
    severity: FidelitySeverity;
    entityId?: string;
    fieldPath?: string;
    message: string;
    reason: string;
}

export interface DomainSummary {
    total: number;
    lossless: number;
    approximated: number;
    dropped: number;
}

export interface FidelitySummary {
    total: number;
    lossless: number;
    approximated: number;
    dropped: number;
    losslessPercent: number;
    byDomain: Partial<Record<FidelityDomain, DomainSummary>>;
    /**
     * UE-B-003 (d134ab9a): `true` when at least one entity placement was dropped
     * during conversion (e.g. orphan zone reference) or `options.incomplete` was
     * explicitly set. Lets a Godot loader fail-fast or warn when the pack is
     * known-incomplete. Counts only dropped entities / explicit incomplete flags,
     * not every `level: 'dropped'` fidelity entry (which includes expected
     * lossy-projection drops like `landmarks` or `encounterAnchors`).
     */
    incomplete: boolean;
    /**
     * UE-B-003 (d134ab9a): count of entity placements dropped during conversion.
     * Mirrors `GodotEntityManifest.dropped.length` and is the canonical number
     * the Godot loader should use to decide whether the entity manifest is complete.
     */
    droppedEntityCount: number;
}

export interface FidelityReport {
    entries: FidelityEntry[];
    summary: FidelitySummary;
}

export function summarizeFidelity(
    entries: FidelityEntry[],
    options?: { droppedEntityCount?: number; incomplete?: boolean },
): FidelitySummary {
    let lossless = 0;
    let approximated = 0;
    let dropped = 0;
    const byDomain: Partial<Record<FidelityDomain, DomainSummary>> = {};

    for (const e of entries) {
        if (e.level === 'lossless') lossless++;
        else if (e.level === 'approximated') approximated++;
        else dropped++;

        let ds = byDomain[e.domain];
        if (!ds) {
            ds = { total: 0, lossless: 0, approximated: 0, dropped: 0 };
            byDomain[e.domain] = ds;
        }
        ds.total++;
        ds[e.level]++;
    }

    const total = entries.length;
    const droppedEntityCount = options?.droppedEntityCount ?? 0;
    return {
        total,
        lossless,
        approximated,
        dropped,
        losslessPercent: total === 0 ? 100 : Math.round((lossless / total) * 100),
        byDomain,
        incomplete: options?.incomplete === true || droppedEntityCount > 0,
        droppedEntityCount,
    };
}

export function buildFidelityReport(
    entries: FidelityEntry[],
    options?: { droppedEntityCount?: number; incomplete?: boolean },
): FidelityReport {
    return {
        entries,
        summary: summarizeFidelity(entries, options),
    };
}

/**
 * Format unresolved identities for drop messages. Caps at `cap` then
 * `…and N more` so a 200-orphan world does not dump a wall of ids.
 */
export function formatDroppedIdentities(identities: string[], cap = 8): string {
    if (identities.length <= cap) return identities.join(', ');
    return `${identities.slice(0, cap).join(', ')}, …and ${identities.length - cap} more`;
}
