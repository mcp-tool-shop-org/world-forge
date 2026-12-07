// ImportSummaryPanel.tsx — fidelity report display for imported projects

import { useState } from 'react';
import { useEditorStore } from '../store/editor-store.js';
import { useModalStore } from '../store/modal-store.js';
import type { FidelityDomain, FidelityEntry } from '@world-forge/export-ai-rpg';
import { EmptyState } from './shared.js';

const DOMAIN_LABELS: Record<FidelityDomain, string> = {
  zones: 'Zones', districts: 'Districts', entities: 'Entities', items: 'Items',
  dialogues: 'Dialogues', player: 'Player Template', builds: 'Build Catalog',
  progression: 'Progression Trees', world: 'World', assets: 'Assets', packs: 'Packs',
};

const DOMAIN_ORDER: FidelityDomain[] = [
  'zones', 'districts', 'entities', 'items', 'dialogues', 'player', 'builds', 'progression', 'world', 'assets', 'packs',
];

const LEVEL_COLORS = {
  lossless: 'var(--wf-success-text)',
  approximated: 'var(--wf-warning-text)',
  dropped: 'var(--wf-danger-text)',
};

const SEVERITY_ICONS = {
  info: '\u2139',
  warning: '\u26A0',
  error: '\u2716',
};

/** FT-019: Map common fidelity reasons to actionable repair hints. */
function repairHint(entry: FidelityEntry): string | null {
  if (entry.severity !== 'warning' && entry.severity !== 'error') return null;
  const msg = entry.message.toLowerCase();
  if (entry.level === 'dropped' || msg.includes('dropped') || msg.includes('removed') || msg.includes('lost')) {
    return 'Re-add this data manually after import.';
  }
  if (entry.level === 'approximated' || msg.includes('approximat') || msg.includes('converted') || msg.includes('mapped')) {
    return 'Review the imported values for accuracy.';
  }
  if (msg.includes('missing') || msg.includes('not found')) {
    return 'The referenced item may need to be recreated.';
  }
  if (msg.includes('truncat')) {
    return 'Check if important data was cut off during import.';
  }
  return 'Review this entry and correct manually if needed.';
}

export function ImportSummaryPanel() {
  const report = useEditorStore((s) => s.importFidelity);
  const format = useEditorStore((s) => s.importSourceFormat);
  const openModal = useModalStore((s) => s.openModal);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (!report) {
    // EUB-020: log why fidelity report is null for debugging
    console.warn('[ImportSummaryPanel] No fidelity report available. This tab is only populated after importing a project via the Import modal.');
    return (
      <EmptyState
        title="No import summary yet"
        description="Open the Import dialog and load a file. You'll see a fidelity breakdown of what was preserved, approximated, or dropped."
        icon={'\u21C4'}
        actions={[{
          label: 'Open Import',
          onClick: () => openModal('import'),
          testId: 'import-summary-open-import',
        }]}
      />
    );
  }

  const { summary, entries } = report;
  const pct = summary.losslessPercent;

  // Group entries by domain
  const byDomain: Partial<Record<FidelityDomain, FidelityEntry[]>> = {};
  for (const e of entries) {
    (byDomain[e.domain] ??= []).push(e);
  }

  const toggleDomain = (d: string) => setCollapsed((s) => ({ ...s, [d]: !s[d] }));

  const isLosslessFormat = format === 'world-project' || format === 'project-bundle';
  const formatLabel = format === 'world-project' ? 'WorldProject (lossless)'
    : format === 'project-bundle' ? 'ProjectBundle (lossless)'
    : format === 'export-result' ? 'ExportResult (lossy)'
    : 'ContentPack (lossy)';

  return (
    <div style={{ fontSize: 12 }}>
      <div style={{ fontWeight: 600, color: 'var(--wf-text-primary)', marginBottom: 8, fontSize: 14 }}>Import Summary</div>

      {/* Format badge */}
      <div style={{ marginBottom: 12 }}>
        <span style={{
          display: 'inline-block', fontSize: 11, borderRadius: 12, padding: '2px 10px', fontWeight: 600,
          background: isLosslessFormat ? 'color-mix(in srgb, var(--wf-success) 18%, var(--wf-bg-panel))' : 'color-mix(in srgb, var(--wf-warning) 18%, var(--wf-bg-panel))',
          color: isLosslessFormat ? 'var(--wf-success-text)' : 'var(--wf-warning-text)',
          border: `1px solid ${isLosslessFormat ? 'var(--wf-success)' : 'var(--wf-warning)'}`,
        }}>
          {formatLabel}
        </span>
      </div>

      {/* Overall bar.
          `pct` is null when nothing was observed. It used to be 100 in that
          case, so this panel cheerfully rendered a full green bar reading
          "100% lossless" for an export that measured nothing at all — the
          user-facing face of the C0 finding. An unmeasured result now says so
          and draws no bar, because a full green bar IS a claim. */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <span style={{ color: 'var(--wf-text-primary)' }}>
            {pct === null ? 'Overall: unmeasured (no fidelity observations)' : `Overall: ${pct}% lossless`}
          </span>
          <span style={{ color: 'var(--wf-text-muted)' }}>{summary.total} entries</span>
        </div>
        <div style={{ height: 6, background: 'var(--wf-bg-control)', borderRadius: 3, overflow: 'hidden' }}>
          {pct !== null && (
            <div style={{
              height: '100%', borderRadius: 3,
              width: `${pct}%`,
              background: pct === 100 ? 'var(--wf-success-text)' : pct >= 70 ? 'var(--wf-warning)' : 'var(--wf-danger-text)',
            }} />
          )}
        </div>
        <div style={{ display: 'flex', gap: 12, marginTop: 4, color: 'var(--wf-text-muted)', fontSize: 11 }}>
          <span style={{ color: LEVEL_COLORS.lossless }}>Lossless: {summary.lossless}</span>
          <span style={{ color: LEVEL_COLORS.approximated }}>Approximated: {summary.approximated}</span>
          <span style={{ color: LEVEL_COLORS.dropped }}>Dropped: {summary.dropped}</span>
        </div>
      </div>

      {/* Domain groups */}
      {DOMAIN_ORDER.map((domain) => {
        const domainEntries = byDomain[domain];
        if (!domainEntries || domainEntries.length === 0) return null;
        const ds = summary.byDomain[domain];
        const domainPct = ds ? Math.round((ds.lossless / ds.total) * 100) : 0;
        const isCollapsed = collapsed[domain] ?? false;

        return (
          <div key={domain} style={{ marginBottom: 8 }}>
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => toggleDomain(domain)}
              style={{
                width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: '4px 6px', cursor: 'pointer', borderRadius: 4, font: 'inherit',
                background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-bg-control)',
              }}
            >
              <span style={{ color: 'var(--wf-text-primary)' }}>
                {isCollapsed ? '\u25B6' : '\u25BC'} {DOMAIN_LABELS[domain]} ({domainEntries.length})
              </span>
              <span style={{
                fontSize: 11,
                color: domainPct === 100 ? 'var(--wf-success-text)' : domainPct >= 50 ? 'var(--wf-warning-text)' : 'var(--wf-danger-text)',
              }}>
                {domainPct}%
              </span>
            </button>
            {!isCollapsed && (
              <div style={{ paddingLeft: 12, marginTop: 4 }}>
                {domainEntries.map((entry, i) => {
                  const hint = repairHint(entry);
                  return (
                    <div key={i} style={{ padding: '2px 0' }}>
                      <div style={{
                        fontSize: 11, color: LEVEL_COLORS[entry.level],
                        display: 'flex', gap: 4, alignItems: 'flex-start',
                      }}>
                        <span>{SEVERITY_ICONS[entry.severity]}</span>
                        <span>
                          {entry.entityId && <span style={{ color: 'var(--wf-text-muted)' }}>{entry.entityId}: </span>}
                          {entry.message}
                        </span>
                      </div>
                      {hint && (
                        <div data-testid="repair-hint" style={{ fontSize: 10, color: 'var(--wf-text-muted)', fontStyle: 'italic', paddingLeft: 18, marginTop: 1 }}>
                          {hint}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
