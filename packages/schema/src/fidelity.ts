// fidelity.ts — canonical structured export/import fidelity reporting helpers (UE-B-003 semantics)

export type FidelityLevel = 'lossless' | 'approximated' | 'dropped';
export type FidelitySeverity = 'info' | 'warning' | 'error';

export interface FidelityEntry<TDomain extends string = string> {
  level: FidelityLevel;
  domain: TDomain;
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

export interface FidelitySummaryOptions {
  /** Number of entity placements dropped during conversion (e.g. orphan zone references). */
  droppedEntityCount?: number;
  /** Explicit incompleteness override when a lane drops required structural content. */
  incomplete?: boolean;
}

export interface FidelitySummary<TDomain extends string = string> {
  total: number;
  lossless: number;
  approximated: number;
  dropped: number;
  losslessPercent: number;
  byDomain: Partial<Record<TDomain, DomainSummary>>;
  /**
   * UE-B-003: `true` only when `options.incomplete === true` or
   * `droppedEntityCount > 0`. Expected lossy-projection drops (e.g. `level: 'dropped'`
   * entries for unsupported engine concepts like `dialogues`) do NOT falsely
   * mark a pack incomplete.
   */
  incomplete: boolean;
  /** Count of entity placements dropped during conversion (clamped to a non-negative integer). */
  droppedEntityCount: number;
}

export interface FidelityReport<
  TDomain extends string = string,
  TEntry extends FidelityEntry<TDomain> = FidelityEntry<TDomain>,
> {
  entries: TEntry[];
  summary: FidelitySummary<TDomain>;
}

/**
 * Aggregate fidelity entries into counts, per-domain breakdowns, and UE-B-003
 * completeness flags.
 */
export function summarizeFidelity<TDomain extends string = string>(
  entries: readonly FidelityEntry<TDomain>[],
  options?: FidelitySummaryOptions,
): FidelitySummary<TDomain> {
  let lossless = 0;
  let approximated = 0;
  let dropped = 0;
  const byDomain: Partial<Record<TDomain, DomainSummary>> = {};

  for (const e of entries) {
    const domainKey = e.domain;
    let ds = Object.hasOwn(byDomain, domainKey) ? byDomain[domainKey] : undefined;
    if (!ds) {
      ds = { total: 0, lossless: 0, approximated: 0, dropped: 0 };
      Object.defineProperty(byDomain, domainKey, {
        value: ds,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }

    if (e.level === 'lossless') {
      lossless++;
      ds.lossless++;
    } else if (e.level === 'approximated') {
      approximated++;
      ds.approximated++;
    } else {
      dropped++;
      ds.dropped++;
    }
    ds.total++;
  }

  const total = entries.length;
  const rawDroppedCount = options?.droppedEntityCount;
  const droppedEntityCount =
    typeof rawDroppedCount === 'number' && Number.isFinite(rawDroppedCount) && rawDroppedCount > 0
      ? Math.floor(rawDroppedCount)
      : 0;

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

/** Build a complete `FidelityReport` pairing `entries` with `summarizeFidelity(entries, options)`. */
export function buildFidelityReport<
  TDomain extends string = string,
  TEntry extends FidelityEntry<TDomain> = FidelityEntry<TDomain>,
>(
  entries: readonly TEntry[],
  options?: FidelitySummaryOptions,
): FidelityReport<TDomain, TEntry> {
  return {
    entries: [...entries],
    summary: summarizeFidelity(entries, options),
  };
}

/**
 * Format unresolved identities for drop messages. Caps at `cap` (default 8) then
 * appends `, …and N more` so a 200-orphan world does not dump a wall of IDs.
 */
export function formatDroppedIdentities(identities: readonly string[], cap = 8): string {
  const safeCap = Number.isFinite(cap) && cap >= 1 ? Math.floor(cap) : 8;
  if (identities.length <= safeCap) return identities.join(', ');
  return `${identities.slice(0, safeCap).join(', ')}, …and ${identities.length - safeCap} more`;
}
