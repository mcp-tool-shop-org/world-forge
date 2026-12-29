// ReviewPanel.tsx — read-only project review snapshot with health status and content overview

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { buildReviewSnapshot, AUTHORING_MODES, VALID_GENRES, VALID_TONES, VALID_DIFFICULTIES, type ReviewSnapshot, type HealthStatus, type AuthoringMode } from '@world-forge/schema';
import { reviewSnapshotToMarkdown, reviewSnapshotToJSON, summaryFilename } from '../review/export-summary.js';
import { buttonBase } from '../ui/styles.js';
import { useKitStore } from '../kits/index.js';
import { HEALTH_TOKEN } from './shared.js';

// ── Enriched snapshot (adds editor-only context) ────────────

export interface EnrichedReviewSnapshot extends ReviewSnapshot {
  kitName?: string;
  kitSource?: string;
  importFormat?: string;
  bundleSource?: string;
  importFidelityPercent?: number;
  hasExported: boolean;
  unassignedZoneNames?: string[];
}

export function enrichReviewSnapshot(
  snapshot: ReviewSnapshot,
  context: {
    activeKitId: string | null;
    /** Resolved display name; falls back to activeKitId when omitted (legacy callers). */
    kitName?: string | null;
    kitSource?: string | null;
    importSourceFormat: string | null;
    projectBundleSource: string | null;
    importFidelityPercent: number | null;
    hasExported: boolean;
    unassignedZoneNames?: string[];
  },
): EnrichedReviewSnapshot {
  return {
    ...snapshot,
    // F-b6d9c980: prefer the human kit name; keep activeKitId as a last resort
    // so existing callers that only pass the id still populate provenance.
    kitName: context.kitName ?? context.activeKitId ?? undefined,
    kitSource: context.kitSource ?? undefined,
    importFormat: context.importSourceFormat ?? undefined,
    bundleSource: context.projectBundleSource ?? undefined,
    importFidelityPercent: context.importFidelityPercent ?? undefined,
    hasExported: context.hasExported,
    unassignedZoneNames: context.unassignedZoneNames,
  };
}

// ── Health badge styling ────────────────────────────────────

const HEALTH_COLORS: Record<HealthStatus, string> = HEALTH_TOKEN;

const HEALTH_BG: Record<HealthStatus, string> = {
  ready: 'color-mix(in srgb, var(--wf-success-text) 12%, transparent)',
  healthy: 'color-mix(in srgb, var(--wf-success-text) 12%, transparent)',
  degraded: 'color-mix(in srgb, var(--wf-warning) 12%, transparent)',
  blocked: 'color-mix(in srgb, var(--wf-danger-text) 12%, transparent)',
};

// ── Component ───────────────────────────────────────────────

export function ReviewPanel() {
  const project = useProjectStore((s) => s.project);
  const { setRightTab, setSelectedZone, activeKitId, importSourceFormat, projectBundleSource, importFidelity, hasExported } = useEditorStore(useShallow((s) => ({
    setRightTab: s.setRightTab,
    setSelectedZone: s.setSelectedZone,
    activeKitId: s.activeKitId,
    importSourceFormat: s.importSourceFormat,
    projectBundleSource: s.projectBundleSource,
    importFidelity: s.importFidelity,
    hasExported: s.hasExported,
  })));
  const { kits } = useKitStore();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const activeKit = activeKitId ? kits.find((k) => k.id === activeKitId) : undefined;

  const snapshot = useMemo(() => buildReviewSnapshot(project), [project]);

  // Unassigned zones: zones not in any district
  const unassignedZones = useMemo(() => {
    const assignedZoneIds = new Set(project.districts.flatMap((d) => d.zoneIds));
    return project.zones.filter((z) => !assignedZoneIds.has(z.id));
  }, [project]);

  const enriched = useMemo(() => enrichReviewSnapshot(snapshot, {
    activeKitId,
    kitName: activeKit?.name ?? null,
    kitSource: activeKit ? (activeKit.builtIn ? 'built-in' : activeKit.source) : null,
    importSourceFormat: importSourceFormat ?? null,
    projectBundleSource,
    importFidelityPercent: importFidelity?.summary.losslessPercent ?? null,
    hasExported,
    unassignedZoneNames: unassignedZones.map((z) => z.name),
  }), [snapshot, activeKitId, activeKit, importSourceFormat, projectBundleSource, importFidelity, hasExported, unassignedZones]);

  const [exportMsg, setExportMsg] = useState<string | null>(null);
  // F-91523015: keep the object URL and show a manual-download fallback
  // (ED-B-002). Do not revoke immediately — a blocked synthetic click would
  // otherwise report success against a dead URL.
  const [fallback, setFallback] = useState<{ href: string; filename: string } | null>(null);

  useEffect(() => {
    return () => {
      if (fallback?.href) {
        try { URL.revokeObjectURL(fallback.href); } catch { /* ignore */ }
      }
    };
  }, [fallback]);

  const toggle = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));
  const isOpen = (key: string) => !collapsed[key];

  const downloadBlob = useCallback((content: string, filename: string, mime: string) => {
    if (fallback?.href) {
      try { URL.revokeObjectURL(fallback.href); } catch { /* ignore */ }
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setFallback({ href: url, filename });
    setExportMsg('If nothing appears, click here to download.');
  }, [fallback]);

  const handleExportMd = useCallback(() => {
    const md = reviewSnapshotToMarkdown(enriched);
    downloadBlob(md, summaryFilename(enriched.projectName, 'md'), 'text/markdown');
  }, [enriched, downloadBlob]);

  const handleExportJson = useCallback(() => {
    const json = JSON.stringify(reviewSnapshotToJSON(enriched), null, 2);
    downloadBlob(json, summaryFilename(enriched.projectName, 'json'), 'application/json');
  }, [enriched, downloadBlob]);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <span style={headerStyle}>Review</span>
        <div style={{ flex: 1 }} />
        <button onClick={handleExportMd} style={exportBtnStyle}>Export MD</button>
        <button onClick={handleExportJson} style={exportBtnStyle}>Export JSON</button>
        {exportMsg && fallback && (
          <a
            href={fallback.href}
            download={fallback.filename}
            data-testid="wf-review-fallback-link"
            style={{ fontSize: 10, color: 'var(--wf-accent-text)' }}
          >
            {exportMsg}
          </a>
        )}
        {exportMsg && !fallback && <span style={{ fontSize: 10, color: 'var(--wf-success-text)' }}>{exportMsg}</span>}
      </div>

      {/* Health banner */}
      <div style={{
        padding: '8px 10px', marginBottom: 10, borderRadius: 6,
        background: HEALTH_BG[enriched.health],
        border: `1px solid color-mix(in srgb, ${HEALTH_COLORS[enriched.health]} 20%, transparent)`,
        display: 'flex', alignItems: 'center', gap: 8,
      }}>
        <span style={{
          fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
          color: HEALTH_COLORS[enriched.health],
          background: `color-mix(in srgb, ${HEALTH_COLORS[enriched.health]} 13%, transparent)`,
          borderRadius: 4, padding: '2px 6px',
        }}>
          {enriched.health}
        </span>
        <span style={{ fontSize: 12, color: 'var(--wf-text-primary)' }}>{enriched.healthLabel}</span>
      </div>

      {/* FT-035: Project Metadata UI */}
      <Section title="Project Info" isOpen={isOpen('project-info')} toggle={() => toggle('project-info')}>
        <ProjectIdentityFields />
        <ProjectMetadataFields />
      </Section>

      {/* Content counts */}
      <Section title="Content" isOpen={isOpen('content')} toggle={() => toggle('content')}>
        <CountGrid counts={enriched.counts} />
      </Section>

      {/* System completeness */}
      <Section title="Systems" isOpen={isOpen('systems')} toggle={() => toggle('systems')}>
        <SystemCheck label="Player Template" ok={enriched.systems.hasPlayerTemplate} />
        <SystemCheck label="Build Catalog" ok={enriched.systems.hasBuildCatalog} />
        <SystemCheck label="Progression Trees" ok={enriched.systems.hasProgressionTrees} />
        <SystemCheck label="Dialogues" ok={enriched.systems.hasDialogues} />
        <SystemCheck label="Spawn Points" ok={enriched.systems.hasSpawnPoints} />
      </Section>

      {/* Regions */}
      <Section title={`Regions (${enriched.regions.length})`} isOpen={isOpen('regions')} toggle={() => toggle('regions')}>
        {enriched.regions.length === 0 && <EmptyNote>No districts defined</EmptyNote>}
        {enriched.regions.map((r) => {
          const district = project.districts.find((d) => d.id === r.id);
          const firstZoneId = district?.zoneIds[0];
          return (
          <div key={r.id} style={{ marginBottom: 8, padding: '6px 8px', background: 'var(--wf-bg-panel)', borderRadius: 4 }}>
            {firstZoneId ? (
              <button
                type="button"
                onClick={() => { setSelectedZone(firstZoneId); setRightTab('map'); }}
                title="Click to navigate to first zone"
                style={{
                  background: 'transparent', border: 'none', padding: 0, textAlign: 'left',
                  fontSize: 12, fontWeight: 600, color: 'var(--wf-accent-text)', marginBottom: 4, cursor: 'pointer',
                }}
              >
                {r.name}
              </button>
            ) : (
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--wf-text-primary)', marginBottom: 4 }}>
                {r.name}
              </div>
            )}
            <Row label="Zones" value={`${r.zoneCount} — ${r.zoneNames.join(', ')}`} />
            {r.controllingFaction && <Row label="Faction" value={r.controllingFaction} />}
            <MetricsBar metrics={r.metrics} />
            {r.entityCount > 0 && (
              <div style={{ marginTop: 4 }}>
                <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Entities: {r.entityCount}</span>
                <RolePills roles={r.entityRoles} />
              </div>
            )}
            {r.encounterCount > 0 && <Row label="Encounters" value={`${r.encounterCount}`} />}
            {r.itemCount > 0 && <Row label="Items" value={`${r.itemCount}`} />}
          </div>
          );
        })}
        {unassignedZones.length > 0 && (
          <div style={{ marginBottom: 8, padding: '6px 8px', background: 'var(--wf-bg-panel)', borderRadius: 4, borderLeft: '2px solid var(--wf-warning)' }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--wf-warning-text)', marginBottom: 4 }}>
              Unassigned ({unassignedZones.length})
            </div>
            <div style={{ fontSize: 11, color: 'var(--wf-text-muted)' }}>
              {unassignedZones.map((z) => z.name).join(', ')}
            </div>
          </div>
        )}
      </Section>

      {/* Encounters */}
      <Section title={`Encounters (${enriched.encounters.totalCount})`} isOpen={isOpen('encounters')} toggle={() => toggle('encounters')}>
        {enriched.encounters.totalCount === 0 && <EmptyNote>No encounters</EmptyNote>}
        {enriched.encounters.totalCount > 0 && (
          <>
            {Object.entries(enriched.encounters.byType).map(([type, count]) => (
              <Row key={type} label={type} value={`${count}`} />
            ))}
            <Row label="Avg Probability" value={`${(enriched.encounters.avgProbability * 100).toFixed(0)}%`} />
            <Row label="Zones w/ Encounters" value={`${enriched.encounters.zonesWithEncounters}`} />
            {enriched.encounters.bossEncounters > 0 && (
              <Row label="Boss Encounters" value={`${enriched.encounters.bossEncounters}`} highlight />
            )}
          </>
        )}
      </Section>

      {/* Connections */}
      <Section title={`Connections (${enriched.connections.totalCount})`} isOpen={isOpen('connections')} toggle={() => toggle('connections')}>
        {enriched.connections.totalCount === 0 && <EmptyNote>No connections</EmptyNote>}
        {enriched.connections.totalCount > 0 && (
          <>
            {Object.entries(enriched.connections.byKind).map(([kind, count]) => (
              <Row key={kind} label={kind} value={`${count}`} />
            ))}
            <Row label="Bidirectional" value={`${enriched.connections.bidirectionalCount}`} />
            <Row label="One-way" value={`${enriched.connections.oneWayCount}`} />
            {enriched.connections.conditionalCount > 0 && (
              <Row label="Conditional" value={`${enriched.connections.conditionalCount}`} />
            )}
          </>
        )}
      </Section>

      {/* Dependencies */}
      <Section title="Dependencies" isOpen={isOpen('deps')} toggle={() => toggle('deps')}>
        {enriched.dependencies.totalIssues === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--wf-success-text)' }}>All references resolved</div>
        ) : (
          <>
            <Row label="Broken" value={`${enriched.dependencies.broken}`} highlight={enriched.dependencies.broken > 0} />
            <Row label="Mismatched" value={`${enriched.dependencies.mismatched}`} highlight={enriched.dependencies.mismatched > 0} />
            <Row label="Orphaned" value={`${enriched.dependencies.orphaned}`} />
            <LinkButton onClick={() => setRightTab('deps')}>Open Dependency Manager</LinkButton>
          </>
        )}
      </Section>

      {/* Validation */}
      <Section title="Validation" isOpen={isOpen('validation')} toggle={() => toggle('validation')}>
        {enriched.validation.valid ? (
          <div style={{ fontSize: 11, color: 'var(--wf-success-text)' }}>No validation errors</div>
        ) : (
          <>
            <Row label="Errors" value={`${enriched.validation.errorCount}`} highlight />
            {Object.entries(enriched.validation.errorsByDomain).map(([domain, count]) => (
              <Row key={domain} label={domain} value={`${count}`} />
            ))}
            {enriched.validation.firstErrors.length > 0 && (
              <div style={{ marginTop: 4 }}>
                {enriched.validation.firstErrors.map((e, i) => (
                  <div key={i} style={{ fontSize: 10, color: 'var(--wf-warning-text)', padding: '2px 0' }}>{e.message}</div>
                ))}
              </div>
            )}
            <LinkButton onClick={() => setRightTab('issues')}>Open Issues Panel</LinkButton>
          </>
        )}
      </Section>

      {/* FT-031: Project Statistics */}
      <Section title="Statistics" isOpen={isOpen('statistics')} toggle={() => toggle('statistics')}>
        <StatisticsSection project={project} snapshot={enriched} />
      </Section>

      {/* Provenance */}
      {(enriched.kitName || enriched.importFormat || enriched.bundleSource) && (
        <Section title="Provenance" isOpen={isOpen('provenance')} toggle={() => toggle('provenance')}>
          {enriched.kitName && <Row label="Kit" value={enriched.kitName} />}
          {enriched.importFormat && <Row label="Import Format" value={enriched.importFormat} />}
          {enriched.bundleSource && <Row label="Source" value={enriched.bundleSource} />}
          {enriched.importFidelityPercent != null && (
            <Row label="Fidelity" value={`${enriched.importFidelityPercent}%`} />
          )}
          {enriched.hasExported && <Row label="Exported" value="Yes" />}
        </Section>
      )}
    </div>
  );
}

const identityInputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)',
  borderRadius: 3, padding: '3px 6px', color: 'var(--wf-text-primary)', fontSize: 11, boxSizing: 'border-box',
};

/** F-b97d277c: name/mode/genre/version/tones/difficulty were frozen after New Project. */
function ProjectIdentityFields() {
  const { project, updateProject } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateProject: s.updateProject,
  })));

  return (
    <div style={{ marginBottom: 6 }}>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Name</span>
        <input
          data-testid="wf-project-name"
          value={project.name}
          onChange={(e) => updateProject((p) => ({ ...p, name: e.target.value }), 'Set name')}
          style={identityInputStyle}
        />
      </label>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Mode</span>
        <select
          data-testid="wf-project-mode"
          value={project.mode}
          onChange={(e) => updateProject((p) => ({ ...p, mode: e.target.value as AuthoringMode }), 'Set mode')}
          style={identityInputStyle}
        >
          {AUTHORING_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Genre</span>
        <input
          data-testid="wf-project-genre"
          list="wf-genre-list"
          value={project.genre ?? ''}
          onChange={(e) => updateProject((p) => ({ ...p, genre: e.target.value }), 'Set genre')}
          placeholder="fantasy, mercantile, pursuit…"
          style={identityInputStyle}
        />
        <datalist id="wf-genre-list">
          {VALID_GENRES.map((g) => <option key={g} value={g} />)}
        </datalist>
      </label>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Version</span>
        <input
          data-testid="wf-project-version"
          value={project.version ?? ''}
          onChange={(e) => updateProject((p) => ({ ...p, version: e.target.value }), 'Set version')}
          style={identityInputStyle}
        />
      </label>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Description</span>
        <textarea
          data-testid="wf-project-description"
          value={project.description ?? ''}
          onChange={(e) => updateProject((p) => ({ ...p, description: e.target.value }), 'Set description')}
          rows={2}
          style={{ ...identityInputStyle, resize: 'vertical' }}
        />
      </label>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Tones (comma-separated)</span>
        <input
          data-testid="wf-project-tones"
          value={(project.tones ?? []).join(', ')}
          list="wf-tone-list"
          onChange={(e) => updateProject((p) => ({
            ...p,
            tones: e.target.value.split(',').map((t) => t.trim()).filter(Boolean),
          }), 'Set tones')}
          style={identityInputStyle}
        />
        <datalist id="wf-tone-list">
          {VALID_TONES.map((t) => <option key={t} value={t} />)}
        </datalist>
      </label>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Difficulty</span>
        <input
          data-testid="wf-project-difficulty"
          list="wf-difficulty-list"
          value={project.difficulty ?? ''}
          onChange={(e) => updateProject((p) => ({ ...p, difficulty: e.target.value }), 'Set difficulty')}
          placeholder="beginner, intermediate, advanced…"
          style={identityInputStyle}
        />
        <datalist id="wf-difficulty-list">
          {VALID_DIFFICULTIES.map((d) => <option key={d} value={d} />)}
        </datalist>
      </label>
      <label style={{ display: 'block', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Narrator tone</span>
        <input
          data-testid="wf-project-narrator-tone"
          value={project.narratorTone ?? ''}
          onChange={(e) => updateProject((p) => ({ ...p, narratorTone: e.target.value }), 'Set narrator tone')}
          style={identityInputStyle}
        />
      </label>
    </div>
  );
}

/** Hook for external use: returns current health status for bottom bar. */
export function useReviewHealth(): HealthStatus {
  const project = useProjectStore((s) => s.project);
  return useMemo(() => buildReviewSnapshot(project).health, [project]);
}

// ── FT-035: Project Metadata editor ────────────────────────

function ProjectMetadataFields() {
  const { project, updateProject } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateProject: s.updateProject,
  })));

  const setField = (field: 'author' | 'license' | 'category', value: string) => {
    updateProject((p) => ({ ...p, [field]: value || undefined }), `Set ${field}`);
  };

  const [tagInput, setTagInput] = useState('');

  const addTag = () => {
    const tag = tagInput.trim();
    if (!tag) return;
    const existing = project.projectTags ?? [];
    if (existing.includes(tag)) return;
    updateProject((p) => ({ ...p, projectTags: [...(p.projectTags ?? []), tag] }), 'Add project tag');
    setTagInput('');
  };

  const removeTag = (tag: string) => {
    updateProject((p) => ({ ...p, projectTags: (p.projectTags ?? []).filter((t) => t !== tag) }), 'Remove project tag');
  };

  const metaInputStyle: React.CSSProperties = {
    width: '100%', background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)',
    borderRadius: 3, padding: '3px 6px', color: 'var(--wf-text-primary)', fontSize: 11, boxSizing: 'border-box',
  };

  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Author</span>
        <input
          aria-label="Author"
          value={project.author ?? ''}
          onChange={(e) => setField('author', e.target.value)}
          placeholder="Author name"
          style={metaInputStyle}
        />
      </div>
      <div style={{ marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>License</span>
        <input
          aria-label="License"
          value={project.license ?? ''}
          onChange={(e) => setField('license', e.target.value)}
          placeholder="e.g. CC-BY-4.0, MIT"
          style={metaInputStyle}
        />
      </div>
      <div style={{ marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Category</span>
        <input
          aria-label="Category"
          value={project.category ?? ''}
          onChange={(e) => setField('category', e.target.value)}
          placeholder="e.g. fantasy, sci-fi, horror"
          style={metaInputStyle}
        />
      </div>
      <div style={{ marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>Tags</span>
        <div style={{ display: 'flex', gap: 3, marginTop: 2, minWidth: 0 }}>
          <input
            aria-label="New project tag"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
            placeholder="Add tag..."
            style={{ ...metaInputStyle, flex: 1, minWidth: 0 }}
          />
          <button type="button" aria-label="Add project tag" title="Add project tag" onClick={addTag} style={{ background: 'var(--wf-bg-control)', border: '1px solid var(--wf-border-default)', borderRadius: 3, color: 'var(--wf-text-primary)', cursor: 'pointer', fontSize: 11, padding: '2px 6px', flexShrink: 0 }}>+</button>
        </div>
        {(project.projectTags ?? []).length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 4 }}>
            {(project.projectTags ?? []).map((tag) => (
              <span key={tag} style={{ fontSize: 10, background: 'var(--wf-bg-control)', border: '1px solid var(--wf-border-default)', borderRadius: 8, padding: '1px 6px', color: 'var(--wf-text-muted)', display: 'flex', alignItems: 'center', gap: 3 }}>
                {tag}
                <button
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  title={`Remove tag ${tag}`}
                  onClick={() => removeTag(tag)}
                  style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--wf-danger-text)', fontWeight: 'bold', lineHeight: 1 }}
                >{'\u00D7'}</button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── FT-031: Statistics Section ─────────────────────────────

/** Simple colored bar with label and count */
export function StatBar({ label, count, total, color }: { label: string; count: number; total: number; color: string }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, padding: '2px 0' }}>
      <span style={{ color: 'var(--wf-text-muted)', minWidth: 80 }}>{label}</span>
      <div style={{ flex: 1, height: 8, background: 'var(--wf-bg-control)', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 4, minWidth: count > 0 ? 2 : 0 }} />
      </div>
      <span style={{ color: 'var(--wf-text-primary)', minWidth: 32, textAlign: 'right' }}>{count}</span>
      <span style={{ color: 'var(--wf-text-muted)', minWidth: 32, fontSize: 10 }}>{pct}%</span>
    </div>
  );
}

/** Compute and render entity role distribution, connection kinds, encounter types, zones per district */
export function computeStatistics(project: import('@world-forge/schema').WorldProject) {
  // Entity role distribution
  const roleMap: Record<string, number> = {};
  for (const ep of project.entityPlacements) {
    roleMap[ep.role] = (roleMap[ep.role] ?? 0) + 1;
  }

  // Connection kind breakdown
  const kindMap: Record<string, number> = {};
  for (const conn of project.connections) {
    const kind = conn.kind ?? 'passage';
    kindMap[kind] = (kindMap[kind] ?? 0) + 1;
  }

  // Encounter type summary
  const encTypeMap: Record<string, number> = {};
  for (const enc of project.encounterAnchors) {
    const type = enc.encounterType ?? 'unknown';
    encTypeMap[type] = (encTypeMap[type] ?? 0) + 1;
  }

  // Zone count per district
  const districtZones: Array<{ name: string; count: number }> = [];
  for (const d of project.districts) {
    districtZones.push({ name: d.name, count: d.zoneIds.length });
  }
  // Unassigned zones
  const assignedZoneIds = new Set(project.districts.flatMap((d) => d.zoneIds));
  const unassignedCount = project.zones.filter((z) => !assignedZoneIds.has(z.id)).length;
  if (unassignedCount > 0) {
    districtZones.push({ name: 'Unassigned', count: unassignedCount });
  }

  return { roleMap, kindMap, encTypeMap, districtZones };
}

const STAT_COLORS = ['var(--wf-accent)', 'var(--wf-danger-text)', 'var(--wf-success-text)', 'var(--wf-warning-text)', 'var(--wf-accent)', 'var(--wf-accent)', 'var(--wf-danger-text)', 'var(--wf-accent)'];

function StatisticsSection({ project, snapshot }: { project: import('@world-forge/schema').WorldProject; snapshot: EnrichedReviewSnapshot }) {
  const stats = useMemo(() => computeStatistics(project), [project]);
  const totalEntities = project.entityPlacements.length;
  const totalConnections = project.connections.length;
  const totalEncounters = project.encounterAnchors.length;
  const totalDistrictZones = stats.districtZones.reduce((s, d) => s + d.count, 0);

  return (
    <div>
      {/* Entity role distribution */}
      {totalEntities > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', fontWeight: 600, marginBottom: 2 }}>Entity Roles ({totalEntities})</div>
          {Object.entries(stats.roleMap)
            .sort(([, a], [, b]) => b - a)
            .map(([role, count], i) => (
              <StatBar key={role} label={role} count={count} total={totalEntities} color={STAT_COLORS[i % STAT_COLORS.length]} />
            ))}
        </div>
      )}

      {/* Connection kind breakdown */}
      {totalConnections > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', fontWeight: 600, marginBottom: 2 }}>Connection Kinds ({totalConnections})</div>
          {Object.entries(stats.kindMap)
            .sort(([, a], [, b]) => b - a)
            .map(([kind, count], i) => (
              <StatBar key={kind} label={kind} count={count} total={totalConnections} color={STAT_COLORS[(i + 2) % STAT_COLORS.length]} />
            ))}
        </div>
      )}

      {/* Encounter type summary */}
      {totalEncounters > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', fontWeight: 600, marginBottom: 2 }}>Encounter Types ({totalEncounters})</div>
          {Object.entries(stats.encTypeMap)
            .sort(([, a], [, b]) => b - a)
            .map(([type, count], i) => (
              <StatBar key={type} label={type} count={count} total={totalEncounters} color={STAT_COLORS[(i + 4) % STAT_COLORS.length]} />
            ))}
        </div>
      )}

      {/* Zone count per district */}
      {stats.districtZones.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', fontWeight: 600, marginBottom: 2 }}>Zones per District ({totalDistrictZones})</div>
          {stats.districtZones.map((d, i) => (
            <StatBar key={d.name} label={d.name} count={d.count} total={totalDistrictZones} color={STAT_COLORS[(i + 1) % STAT_COLORS.length]} />
          ))}
        </div>
      )}

      {totalEntities === 0 && totalConnections === 0 && totalEncounters === 0 && stats.districtZones.length === 0 && (
        <EmptyNote>No data to display statistics for yet.</EmptyNote>
      )}
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────

function Section({ title, isOpen, toggle, children }: {
  title: string; isOpen: boolean; toggle: () => void; children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 8 }}>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={toggle}
        style={{
          background: 'transparent', border: 'none', width: '100%', textAlign: 'left',
          fontSize: 12, fontWeight: 600, color: 'var(--wf-accent-text)',
          cursor: 'pointer', padding: '4px 0', userSelect: 'none',
        }}
      >
        {isOpen ? '\u25bc' : '\u25b6'} {title}
      </button>
      {isOpen && <div style={{ paddingLeft: 8 }}>{children}</div>}
    </div>
  );
}

function Row({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '2px 0', gap: 6, minWidth: 0 }}>
      <span style={{ color: 'var(--wf-text-muted)', flexShrink: 0 }}>{label}</span>
      <span style={{ color: highlight ? 'var(--wf-warning-text)' : 'var(--wf-text-primary)', overflowWrap: 'anywhere', textAlign: 'right' }}>{value}</span>
    </div>
  );
}

function CountGrid({ counts }: { counts: ReviewSnapshot['counts'] }) {
  const entries = Object.entries(counts) as [string, number][];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 12px' }}>
      {entries.map(([key, count]) => (
        <div key={key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '1px 0' }}>
          <span style={{ color: 'var(--wf-text-muted)' }}>{key}</span>
          <span style={{ color: 'var(--wf-text-primary)' }}>{count}</span>
        </div>
      ))}
    </div>
  );
}

function SystemCheck({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div style={{ fontSize: 11, padding: '2px 0', color: ok ? 'var(--wf-success-text)' : 'var(--wf-text-muted)' }}>
      {ok ? '\u2714' : '\u2014'} {label}
    </div>
  );
}

function MetricsBar({ metrics }: { metrics: { commerce: number; morale: number; safety: number; stability: number } }) {
  const items = [
    { label: 'Com', value: metrics.commerce },
    { label: 'Mor', value: metrics.morale },
    { label: 'Saf', value: metrics.safety },
    { label: 'Sta', value: metrics.stability },
  ];
  return (
    <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
      {items.map((m) => (
        <div key={m.label} style={{ flex: 1, textAlign: 'center' }}>
          <div style={{
            height: 4, borderRadius: 2,
            background: `linear-gradient(to right, var(--wf-accent) ${m.value}%, var(--wf-bg-control) ${m.value}%)`,
          }} />
          <div style={{ fontSize: 9, color: 'var(--wf-text-muted)', marginTop: 1 }}>{m.label} {m.value}</div>
        </div>
      ))}
    </div>
  );
}

const ROLE_COLORS: Record<string, string> = {
  npc: 'var(--wf-accent-text)',
  enemy: 'var(--wf-danger-text)',
  merchant: 'var(--wf-success-text)',
  boss: 'var(--wf-accent-text)',
  companion: 'var(--wf-accent-text)',
  'quest-giver': 'var(--wf-warning-text)',
};

function RolePills({ roles }: { roles: Record<string, number> }) {
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
      {Object.entries(roles).map(([role, count]) => {
        const tone = ROLE_COLORS[role] ?? 'var(--wf-text-muted)';
        return (
          <span key={role} style={{
            fontSize: 9, borderRadius: 8, padding: '1px 6px',
            background: `color-mix(in srgb, ${tone} 14%, transparent)`,
            color: tone,
          }}>
            {role} {count}
          </span>
        );
      })}
    </div>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', fontStyle: 'italic' }}>{children}</div>;
}

function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        background: 'transparent', border: 'none', padding: 0, textAlign: 'left',
        fontSize: 10, color: 'var(--wf-accent-text)', cursor: 'pointer', marginTop: 4,
        textDecoration: 'underline',
      }}
    >
      {children}
    </button>
  );
}

const headerStyle: React.CSSProperties = { fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 8 };

const exportBtnStyle: React.CSSProperties = {
  ...buttonBase, padding: '2px 8px', fontSize: 10,
};
