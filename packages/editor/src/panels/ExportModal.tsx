// ExportModal.tsx — export dialog with readiness summary and content overview

import { useState, useMemo, useEffect, useRef } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import {
  runEngineExport, runUnrealExport, runGodotExport, downloadJsonSync, createScopedExportSession,
  type ExportCallbacks, type ExportEnv, type ExportReceipt, type ExportStatus,
  type AiRpgExportOptions, type UnrealExportOptions, type GodotExportUIOptions,
  DEFAULT_AI_RPG_OPTIONS, DEFAULT_UNREAL_OPTIONS, DEFAULT_GODOT_OPTIONS,
} from './export-handlers.js';
import { validateProject, scanDependencies, type WorldProject } from '@world-forge/schema';
import { checkAiRpgExportReadiness, exportToEngine } from '@world-forge/export-ai-rpg';
import { classifyError, navigationForError } from './validation-helpers.js';
import { diffProjects } from '../diff/diff-model.js';
import { serializeProject, projectFilename } from '../projects/index.js';
import { buttonBase, buttonAccent, activeTabBg } from '../ui/styles.js';
import { useKitStore } from '../kits/index.js';
import { ModalFrame } from '../ui/ModalFrame.js';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

/** F-f2433ae8: expand Export History receipt counts into human-readable labels matching Export Contents. */
export function formatExportReceiptCounts(
  r: Pick<ExportReceipt, 'zones' | 'entities' | 'items' | 'dialogues' | 'trees' | 'assets'>,
): string[] {
  const parts = [
    `${r.zones} zone${r.zones === 1 ? '' : 's'}`,
    `${r.entities} ${r.entities === 1 ? 'entity' : 'entities'}`,
    `${r.items} item${r.items === 1 ? '' : 's'}`,
    `${r.dialogues} dialogue${r.dialogues === 1 ? '' : 's'}`,
    `${r.trees} tree${r.trees === 1 ? '' : 's'}`,
  ];
  if (r.assets > 0) {
    parts.push(`${r.assets} asset${r.assets === 1 ? '' : 's'}`);
  }
  return parts;
}

export type TargetReadinessInfo = {
  ready: boolean;
  advisories: string[];
  blockers: string[];
};

export type TargetReadiness = {
  aiRpg: TargetReadinessInfo;
  unreal: TargetReadinessInfo;
  godot: TargetReadinessInfo;
};

/** Compute per-target readiness summary including AI RPG encounter-type blockers. */
export function computeTargetReadiness(project: WorldProject, precheckValid: boolean): TargetReadiness {
  const aiRpgAdvisories: string[] = [];
  const unrealAdvisories: string[] = [];
  const godotAdvisories: string[] = [];

  if (project.entityPlacements.length === 0) {
    aiRpgAdvisories.push('No entity placements');
    unrealAdvisories.push('No entity placements');
    godotAdvisories.push('No entity placements');
  }
  if (project.connections.length === 0 && project.zones.length > 1) {
    unrealAdvisories.push('No connections — cannot stream between zones');
    godotAdvisories.push('No connections — cannot generate transitions');
  }
  if (project.zones.every((z) => z.elevation === undefined && z.elevationRange === undefined)) {
    unrealAdvisories.push('No elevation — exports at Z=0 (flat)');
  }
  if (project.zones.every((z) => !z.parallaxLayers || z.parallaxLayers.length === 0)) {
    unrealAdvisories.push('No parallax layers — backdrops will be bare');
  }
  if (!project.playerTemplate) {
    aiRpgAdvisories.push('No player template — pack will lack player data');
  }

  const readiness = checkAiRpgExportReadiness(project);
  const aiRpgBlockers = readiness.ready
    ? []
    : [
        ...readiness.encounterBlockers.map((b) => b.message),
        ...readiness.speakerBlockers.map((b) => b.message),
      ];
  for (const entry of readiness.encounterAdjustments) {
    aiRpgAdvisories.push(entry.message);
  }

  let aiRpgReady = precheckValid && readiness.ready;
  if (aiRpgReady) {
    // F-1c1f9119: exportToEngine() collects all diagnostics into result.warnings /
    // result.fidelity without emitting console.warn, so invoke it directly without
    // mutating globalThis.console.warn during React render.
    try {
      const probe = exportToEngine(project);
      if (!probe.success) {
        aiRpgReady = false;
        aiRpgBlockers.push(...probe.errors.map((e) => e.message));
      }
    } catch (err) {
      aiRpgReady = false;
      aiRpgBlockers.push(err instanceof Error ? err.message : String(err));
    }
  }

  return {
    aiRpg: { ready: aiRpgReady, advisories: aiRpgAdvisories, blockers: aiRpgBlockers },
    unreal: { ready: precheckValid, advisories: unrealAdvisories, blockers: [] },
    godot: { ready: precheckValid, advisories: godotAdvisories, blockers: [] },
  };
}

/** Per-target readiness banner shared by ExportModal and logic-level tests. */
export function TargetReadinessSummary({
  targetReadiness,
  onOpenDialogueBlocker,
  onOpenEncounterBlocker,
}: {
  targetReadiness: TargetReadiness;
  onOpenDialogueBlocker?: () => void;
  onOpenEncounterBlocker?: () => void;
}) {
  const targets = [
    { label: 'AI RPG', info: targetReadiness.aiRpg },
    { label: 'UE5', info: targetReadiness.unreal },
    { label: 'Godot', info: targetReadiness.godot },
  ] as const;
  const anyBlocked = targets.some(({ info }) => !info.ready);
  const anyAdvisories = targets.some(({ info }) => info.advisories.length > 0);
  const boxTone = anyBlocked
    ? 'var(--wf-danger)'
    : anyAdvisories
      ? 'var(--wf-warning)'
      : 'var(--wf-success)';

  return (
    <div style={{ padding: '8px 12px', borderRadius: 4, marginBottom: 12, background: `color-mix(in srgb, ${boxTone} 18%, var(--wf-bg-panel))`, border: `1px solid ${boxTone}`, fontSize: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {targets.map(({ label, info }) => (
          <div key={label}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: info.ready ? 'var(--wf-success-text)' : 'var(--wf-danger-text)' }}>
                {info.ready ? '\u2713' : '\u2717'}
              </span>
              <span style={{ color: 'var(--wf-text-primary)', fontWeight: 500, minWidth: 52 }}>{label}:</span>
              <span style={{ color: !info.ready ? 'var(--wf-danger-text)' : info.advisories.length > 0 ? 'var(--wf-warning-text)' : 'var(--wf-success-text)' }}>
                {!info.ready
                  ? `Not ready (${info.blockers.length} blocker${info.blockers.length !== 1 ? 's' : ''})`
                  : info.advisories.length > 0
                    ? `Ready with ${info.advisories.length} advisor${info.advisories.length !== 1 ? 'ies' : 'y'}`
                    : 'Ready'}
              </span>
            </div>
            {info.blockers.length > 0 && (
              <div style={{ paddingLeft: 18, marginTop: 2, fontSize: 11, color: 'var(--wf-danger-text)' }}>
                {info.blockers.map((b, i) => (
                  <div key={i}>{b}</div>
                ))}
                {label === 'AI RPG' && (onOpenDialogueBlocker || onOpenEncounterBlocker) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                    {onOpenDialogueBlocker && (
                      <button
                        type="button"
                        data-testid="wf-export-open-dialogue"
                        onClick={onOpenDialogueBlocker}
                        style={{ background: 'none', border: 'none', padding: 0, color: 'var(--wf-accent-text)', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}
                      >
                        Open Dialogue tab
                      </button>
                    )}
                    {onOpenEncounterBlocker && (
                      <button
                        type="button"
                        data-testid="wf-export-open-encounter"
                        onClick={onOpenEncounterBlocker}
                        style={{ background: 'none', border: 'none', padding: 0, color: 'var(--wf-accent-text)', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}
                      >
                        Inspect blocked encounter
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {info.advisories.length > 0 && (
              <div style={{ paddingLeft: 18, marginTop: 2, fontSize: 11, color: 'var(--wf-warning-text)' }}>
                {info.ready ? (
                  <div style={{ fontWeight: 500 }}>Advisories</div>
                ) : (
                  <div style={{ fontWeight: 500 }}>Advisories once blockers are fixed:</div>
                )}
                {info.advisories.map((a, i) => (
                  <div key={i}>{a}</div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ExportModal({ onClose, project: projectOverride }: { onClose: () => void; project?: WorldProject }) {
  const storeProject = useProjectStore((s) => s.project);
  const project = projectOverride ?? storeProject;
  const { setRightTab, setBuildsSubTab, setFocusTarget, setSelectedZone, markExported, importSnapshot, importFidelity } = useEditorStore(useShallow((s) => ({
    setRightTab: s.setRightTab,
    setBuildsSubTab: s.setBuildsSubTab,
    setFocusTarget: s.setFocusTarget,
    setSelectedZone: s.setSelectedZone,
    markExported: s.markExported,
    importSnapshot: s.importSnapshot,
    importFidelity: s.importFidelity,
  })));
  const importSourceFormat = useEditorStore((s) => s.importSourceFormat);
  const activeKitId = useEditorStore((s) => s.activeKitId);
  const projectBundleSource = useEditorStore((s) => s.projectBundleSource);
  const { kits } = useKitStore();
  const [bundleExported, setBundleExported] = useState(false);
  const [status, setStatus] = useState<ExportStatus>('idle');
  const exportInFlight = useRef(false);
  const mountedRef = useRef(true);
  const activeSessionCancelRef = useRef<(() => void) | null>(null);
  const exporting = status === 'exporting';
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [receipts, setReceipts] = useState<ExportReceipt[]>([]);
  // 10B: Per-target export options
  const [aiRpgOpts, setAiRpgOpts] = useState<AiRpgExportOptions>({ ...DEFAULT_AI_RPG_OPTIONS });
  const [unrealOpts, setUnrealOpts] = useState<UnrealExportOptions>({ ...DEFAULT_UNREAL_OPTIONS });
  const [godotOpts, setGodotOpts] = useState<GodotExportUIOptions>({ ...DEFAULT_GODOT_OPTIONS });
  const [showOptions, setShowOptions] = useState(false);
  // ED-B-002: manual-download fallback anchor — populated after a successful
  // export so the user can click it if the synthetic download was blocked.
  const [fallback, setFallback] = useState<{ href: string; filename: string } | null>(null);
  const [bundleFallback, setBundleFallback] = useState<{ href: string; filename: string } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeSessionCancelRef.current?.();
      activeSessionCancelRef.current = null;
    };
  }, []);

  // Revoke the fallback URL when it's cleared or the modal unmounts so we
  // don't leak object URLs across sessions.
  useEffect(() => {
    return () => {
      if (fallback?.href) {
        try { URL.revokeObjectURL(fallback.href); } catch { /* ignore */ }
      }
    };
  }, [fallback]);

  useEffect(() => {
    return () => {
      if (bundleFallback?.href) {
        try { URL.revokeObjectURL(bundleFallback.href); } catch { /* ignore */ }
      }
    };
  }, [bundleFallback]);

  const precheck = useMemo(() => validateProject(project), [project]);
  const aiRpgCheck = useMemo(() => checkAiRpgExportReadiness(project), [project]);
  // Per-target readiness with target-specific advisory counts and AI RPG blockers.
  const targetReadiness = useMemo(
    () => computeTargetReadiness(project, precheck.valid),
    [project, precheck.valid],
  );
  const aiRpgCanExport = precheck.valid && targetReadiness.aiRpg.ready && !exporting;

  const handleValidate = () => {
    if (precheck.valid) {
      setStatus('valid');
      setErrors([]);
    } else {
      setStatus('invalid');
      setErrors(precheck.errors.map((e) => `[${e.path}] ${e.message}`));
    }
  };

  const addReceipt = (r: ExportReceipt) => setReceipts((prev) => [r, ...prev.filter((p) => p.target !== r.target)]);

  const runExport = (fn: (cb: ExportCallbacks, env: ExportEnv) => Promise<void>) => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setFallback(null);
    const session = createScopedExportSession(
      () => mountedRef.current,
      { setErrors, setWarnings, setStatus, markExported, setFallback, addReceipt },
    );
    activeSessionCancelRef.current = session.cancel;
    void fn(session.cb, session.env)
      .catch((err) => {
        if (session.isCancelled()) return;
        setStatus('invalid');
        setErrors([err instanceof Error ? err.message : String(err)]);
      })
      .finally(() => {
        exportInFlight.current = false;
        if (activeSessionCancelRef.current === session.cancel) {
          activeSessionCancelRef.current = null;
        }
      });
  };

  const handleExport = () => {
    if (!precheck.valid || !targetReadiness.aiRpg.ready) return;
    runExport((cb, env) => runEngineExport(project, cb, env, aiRpgOpts));
  };

  const handleExportUnreal = () => {
    runExport((cb, env) => runUnrealExport(project, cb, env, unrealOpts));
  };

  const handleExportGodot = () => {
    runExport((cb, env) => runGodotExport(project, cb, env, godotOpts));
  };

  // F-c28f6fa5: keep the object URL in dedicated bundleFallback state so
  // engine exports and bundle exports do not overwrite each other's link.
  // A blocked synthetic click must not report "saved" against a revoked URL.
  const handleExportBundle = () => {
    const activeKit = activeKitId ? kits.find((k) => k.id === activeKitId) : undefined;
    // ED-B-010: if the project references a kit that has since been
    // deleted, make the provenance loss explicit rather than silently
    // dropping it. confirm() is blocking + built-in; good enough for
    // this edge case until we have a proper in-app dialog primitive.
    if (activeKitId && !activeKit) {
      const proceed = typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm('The active kit was deleted. Continue without kit provenance?')
        : true;
      if (!proceed) return;
    }
    try {
      const bundle = serializeProject(
        project,
        activeKit ? { name: activeKit.name, source: activeKit.builtIn ? 'built-in' : activeKit.source } : null,
      );
      if (bundleFallback?.href) {
        try { URL.revokeObjectURL(bundleFallback.href); } catch { /* ignore */ }
      }
      const filename = projectFilename(project.name);
      const url = downloadJsonSync(filename, bundle);
      setBundleFallback(url ? { href: url, filename } : null);
      setBundleExported(true);
      setErrors([]);
    } catch (err) {
      setBundleExported(false);
      setBundleFallback(null);
      const msg = err instanceof Error ? err.message : String(err);
      setErrors([`Failed to export project bundle: ${msg}`]);
    }
  };

  // F-001: routing now goes through the single shared navigationForError
  // helper (validation-helpers.ts) instead of a second, independently
  // duplicated copy of ValidationPanel's prefix cascade — the old copy here
  // was also missing strata/hazard handling, and (unlike ValidationPanel's
  // copy) didn't include 'landmarks' in its entity/item/spawn/connection
  // check either; both gaps are closed now that there's one implementation.
  const handleGoToFirstIssue = () => {
    if (precheck.errors.length === 0) return;
    const err = precheck.errors[0];
    const focus = { domain: classifyError(err), subPath: err.path, timestamp: Date.now() };
    const nav = navigationForError(err, project);
    if (nav.selectZoneId) setSelectedZone(nav.selectZoneId);
    else if (nav.clearZone) setSelectedZone(null);
    setRightTab(nav.tab);
    if (nav.buildsSubTab) setBuildsSubTab(nav.buildsSubTab);
    setFocusTarget(focus);
    onClose();
  };

  // Content counts
  const counts = [
    { label: 'Zones', value: project.zones.length },
    { label: 'Districts', value: project.districts.length },
    { label: 'Entities', value: project.entityPlacements.length },
    { label: 'Items', value: project.itemPlacements.length },
    { label: 'Dialogues', value: project.dialogues.length },
    { label: 'Trees', value: project.progressionTrees.length },
    { label: 'Spawns', value: project.spawnPoints.length },
    { label: 'Assets', value: project.assets.length },
    { label: 'Packs', value: project.assetPacks.length },
  ];

  // Missing systems
  const missing: string[] = [];
  if (!project.playerTemplate) missing.push('No player template');
  if (!project.buildCatalog) missing.push('No build catalog');
  if (project.progressionTrees.length === 0) missing.push('No progression trees');
  if (project.dialogues.length === 0) missing.push('No dialogues');
  if (project.spawnPoints.length === 0) missing.push('No spawn points');

  // Pre-export advisories — surface engine-specific warnings before the user
  // clicks Export so they can fix issues proactively.
  const advisories = useMemo(() => {
    const items: string[] = [];
    if (project.entityPlacements.length === 0) {
      items.push('No entity placements — exported world will have no actors/NPCs.');
    }
    if (project.connections.length === 0 && project.zones.length > 1) {
      items.push('Multiple zones but no connections — engines cannot stream between them.');
    }
    if (project.zones.every((z) => z.elevation === undefined && z.elevationRange === undefined)) {
      items.push('No zone elevation authored — everything exports at Z=0 (flat).');
    }
    if (project.zones.every((z) => !z.parallaxLayers || z.parallaxLayers.length === 0)) {
      items.push('No parallax layers — UE5 2.5D backdrops will be bare.');
    }
    return items;
  }, [project]);

  return (
    <ModalFrame title="Export" width={450} onClose={onClose}>

      {/* 10C: Per-target readiness */}
      {precheck.valid ? (
        <TargetReadinessSummary
          targetReadiness={targetReadiness}
          onOpenDialogueBlocker={
            !targetReadiness.aiRpg.ready && aiRpgCheck.speakerBlockers.length > 0
              ? () => {
                  setRightTab('dialogue');
                  setFocusTarget({
                    domain: 'dialogue',
                    subPath: aiRpgCheck.speakerBlockers[0]?.dialogueId,
                    timestamp: Date.now(),
                  });
                  onClose();
                }
              : undefined
          }
          onOpenEncounterBlocker={
            !targetReadiness.aiRpg.ready && aiRpgCheck.encounterBlockers.length > 0
              ? () => {
                  const anchorId = aiRpgCheck.encounterBlockers[0]?.anchorId;
                  if (anchorId) {
                    useEditorStore.getState().selectEncounter(anchorId, false);
                    setRightTab('map');
                  } else {
                    setRightTab('objects');
                  }
                  onClose();
                }
              : !targetReadiness.aiRpg.ready && aiRpgCheck.speakerBlockers.length === 0
                ? () => {
                    setRightTab('objects');
                    onClose();
                  }
                : undefined
          }
        />
      ) : (
        <div style={{ padding: '8px 12px', borderRadius: 4, marginBottom: 12, background: 'color-mix(in srgb, var(--wf-warning) 18%, var(--wf-bg-panel))', border: '1px solid var(--wf-warning)', fontSize: 12, color: 'var(--wf-warning-text)' }}>
          Not ready — {precheck.errors.length} issue{precheck.errors.length !== 1 ? 's' : ''} must be fixed first.
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginTop: 4 }}>
            {precheck.errors.slice(0, 3).map((e, i) => (
              <div key={i}>{e.message}</div>
            ))}
            {precheck.errors.length > 3 && (
              <div style={{ fontStyle: 'italic' }}>...and {precheck.errors.length - 3} more</div>
            )}
          </div>
        </div>
      )}

      {/* Changes since import */}
      {importSnapshot && (() => {
        const diff = diffProjects(importSnapshot, project);
        // ED-A-015: Guard against a malformed diff (e.g. corrupt import snapshot
        // that yields no domain summaries). Without this, rendering would throw
        // when we iterate `diff.domains`.
        if (!diff || !diff.domains) return null;
        const totalChanges = diff.totalModified + diff.totalAdded + diff.totalRemoved;
        const caveats = importFidelity
          ? [...new Set(importFidelity.entries.filter((e) => e.severity === 'warning').map((e) => e.message))]
          : [];
        return (
          <div style={{ padding: '8px 12px', borderRadius: 4, marginBottom: 12, background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', fontSize: 12 }}>
            <div style={{ fontWeight: 600, color: 'var(--wf-text-primary)', marginBottom: 4 }}>Changes Since Import</div>
            <div style={{ color: 'var(--wf-text-muted)', marginBottom: 4 }}>
              Imported from {importSourceFormat === 'export-result' ? 'ExportResult' : importSourceFormat === 'content-pack' ? 'ContentPack' : importSourceFormat === 'project-bundle' ? 'ProjectBundle' : 'WorldProject'}.
              {totalChanges === 0
                ? <span style={{ color: 'var(--wf-success-text)' }}> No changes since import.</span>
                : <span> Since import: <span style={{ color: 'var(--wf-accent-text)' }}>{diff.totalModified} modified</span>, <span style={{ color: 'var(--wf-success-text)' }}>{diff.totalAdded} added</span>, <span style={{ color: 'var(--wf-danger-text)' }}>{diff.totalRemoved} removed</span>.</span>
              }
            </div>
            {totalChanges > 0 && (
              <div style={{ fontSize: 11, color: 'var(--wf-text-muted)' }}>
                {diff.domains.filter((d) => d.modified + d.added + d.removed > 0).map((d) => (
                  <span key={d.domain} style={{ marginRight: 8 }}>
                    {d.domain}: {d.modified > 0 ? `${d.modified} modified` : ''}{d.added > 0 ? ` ${d.added} added` : ''}{d.removed > 0 ? ` ${d.removed} removed` : ''}
                  </span>
                ))}
              </div>
            )}
            {caveats.length > 0 && (
              <div style={{ marginTop: 6, fontSize: 11, color: 'var(--wf-warning-text)' }}>
                Import caveats:
                {caveats.slice(0, 4).map((c, i) => (
                  <div key={i} style={{ paddingLeft: 8 }}>{'\u2022'} {c}</div>
                ))}
                {caveats.length > 4 && <div style={{ paddingLeft: 8, fontStyle: 'italic' }}>...and {caveats.length - 4} more</div>}
              </div>
            )}
          </div>
        );
      })()}

      {/* Content summary */}
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4, fontWeight: 'bold' }}>Export Contents</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', fontSize: 11, color: 'var(--wf-text-primary)', marginBottom: 8 }}>
        {counts.map((c) => (
          <span key={c.label}>
            <span style={{ color: 'var(--wf-text-muted)' }}>{c.label}:</span> {c.value}
          </span>
        ))}
      </div>

      {/* Missing systems */}
      {missing.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          {missing.map((m, i) => (
            <div key={i} style={{ fontSize: 10, color: 'var(--wf-text-muted)', padding: '1px 0' }}>— {m}</div>
          ))}
        </div>
      )}

      {/* ED-B-012 / F-d4b26584: short help row distinguishing browser single-file
            packs from CLI runnable project directory exports. */}
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6, lineHeight: 1.4 }}>
        <div><strong style={{ color: 'var(--wf-text-primary)' }}>Export JSON:</strong> generic AI-RPG-Engine pack.</div>
        <div><strong style={{ color: 'var(--wf-text-primary)' }}>Export UE5:</strong> 2.5D-aware pack for Unreal Engine 5.</div>
        <div data-testid="wf-godot-export-help">
          <strong style={{ color: 'var(--wf-text-primary)' }}>Export Godot 4:</strong> downloads a single JSON pack (<code style={{ color: 'var(--wf-accent-text)' }}>*-godot-pack.json</code>) containing serialized scenes &amp; resources. For a runnable Godot 4 project directory (<code style={{ color: 'var(--wf-accent-text)' }}>project.godot</code> + <code style={{ color: 'var(--wf-accent-text)' }}>world.tscn</code> + <code style={{ color: 'var(--wf-accent-text)' }}>scripts/</code>), run <code style={{ color: 'var(--wf-accent-text)', fontFamily: 'monospace' }}>npx @world-forge/export-godot my-world.json --out ./GodotPack</code>.
        </div>
      </div>

      {/* 10B: Per-target export options */}
      <div style={{ marginBottom: 12 }}>
        <button
          onClick={() => setShowOptions(!showOptions)}
          style={{ ...buttonBase, fontSize: 11, padding: '3px 8px' }}
        >
          {showOptions ? '▾' : '▸'} Target Options
        </button>
        {showOptions && (
          <div style={{ marginTop: 8, padding: '8px 12px', borderRadius: 4, background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', fontSize: 11 }}>
            {/* AI RPG Options */}
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 600, color: 'var(--wf-success-text)', marginBottom: 4 }}>AI RPG</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', cursor: 'pointer', marginBottom: 2 }}>
                <input type="checkbox" checked={aiRpgOpts.includeFidelityReport} onChange={(e) => setAiRpgOpts({ ...aiRpgOpts, includeFidelityReport: e.target.checked })} />
                Include fidelity report
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', cursor: 'pointer', marginBottom: 2 }}>
                <input type="checkbox" checked={aiRpgOpts.includeBuildCatalog} onChange={(e) => setAiRpgOpts({ ...aiRpgOpts, includeBuildCatalog: e.target.checked })} />
                Include build catalog
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', cursor: 'pointer' }}>
                <input type="checkbox" checked={aiRpgOpts.includeDialogueProgression} onChange={(e) => setAiRpgOpts({ ...aiRpgOpts, includeDialogueProgression: e.target.checked })} />
                Include dialogue / progression
              </label>
            </div>
            {/* UE5 Options */}
            <div style={{ marginBottom: 8, borderTop: '1px solid var(--wf-bg-control)', paddingTop: 8 }}>
              <div style={{ fontWeight: 600, color: 'var(--wf-accent-text)', marginBottom: 4 }}>Unreal Engine 5</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', marginBottom: 2 }}>
                <span style={{ minWidth: 90 }}>Tile size (cm):</span>
                <input
                  type="number" min={10} max={1000} step={10}
                  value={unrealOpts.tileSizeCm}
                  onChange={(e) => setUnrealOpts({ ...unrealOpts, tileSizeCm: Math.max(10, Number(e.target.value) || 100) })}
                  style={{ width: 60, background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-border-default)', color: 'var(--wf-text-primary)', borderRadius: 3, padding: '1px 4px' }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', marginBottom: 2, minWidth: 0 }}>
                <span style={{ minWidth: 90, flexShrink: 0 }}>Blueprint prefix:</span>
                <input
                  type="text"
                  value={unrealOpts.blueprintPathPrefix}
                  onChange={(e) => setUnrealOpts({ ...unrealOpts, blueprintPathPrefix: e.target.value })}
                  style={{ flex: 1, minWidth: 0, background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-border-default)', color: 'var(--wf-text-primary)', borderRadius: 3, padding: '1px 4px', fontFamily: 'monospace', fontSize: 10 }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', cursor: 'pointer', marginBottom: 2 }}>
                <input type="checkbox" checked={unrealOpts.includeStreamingHints} onChange={(e) => setUnrealOpts({ ...unrealOpts, includeStreamingHints: e.target.checked })} />
                Include streaming hints
              </label>
              <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', fontStyle: 'italic' }}>Signing: disabled (CLI-only via --sign flag)</div>
            </div>
            {/* Godot Options */}
            <div style={{ borderTop: '1px solid var(--wf-bg-control)', paddingTop: 8 }}>
              <div style={{ fontWeight: 600, color: 'var(--wf-accent-text)', marginBottom: 4 }}>Godot 4</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', marginBottom: 2, minWidth: 0 }}>
                <span style={{ minWidth: 100, flexShrink: 0 }}>Entity prefix:</span>
                <input
                  type="text"
                  value={godotOpts.entityScenePrefix}
                  onChange={(e) => setGodotOpts({ ...godotOpts, entityScenePrefix: e.target.value })}
                  style={{ flex: 1, minWidth: 0, background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-border-default)', color: 'var(--wf-text-primary)', borderRadius: 3, padding: '1px 4px', fontFamily: 'monospace', fontSize: 10 }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', marginBottom: 2, minWidth: 0 }}>
                <span style={{ minWidth: 100, flexShrink: 0 }}>Transition prefix:</span>
                <input
                  type="text"
                  value={godotOpts.transitionScenePrefix}
                  onChange={(e) => setGodotOpts({ ...godotOpts, transitionScenePrefix: e.target.value })}
                  style={{ flex: 1, minWidth: 0, background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-border-default)', color: 'var(--wf-text-primary)', borderRadius: 3, padding: '1px 4px', fontFamily: 'monospace', fontSize: 10 }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', cursor: 'pointer', marginBottom: 2 }}>
                <input type="checkbox" checked={godotOpts.includeWorldTscn} onChange={(e) => setGodotOpts({ ...godotOpts, includeWorldTscn: e.target.checked })} />
                Include world .tscn in pack
              </label>
              <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', fontStyle: 'italic', marginBottom: 4 }}>
                Unchecked omits worldSceneTscn from the downloaded pack, not just the sidecar.
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--wf-text-primary)', cursor: 'pointer' }}>
                <span style={{ minWidth: 100 }}>Asset binding:</span>
                <select
                  value={godotOpts.assetBindingMode}
                  onChange={(e) => setGodotOpts({ ...godotOpts, assetBindingMode: e.target.value as 'manual' | 'manifest' })}
                  style={{ background: 'var(--wf-bg-panel)', border: '1px solid var(--wf-border-default)', color: 'var(--wf-text-primary)', borderRadius: 3, padding: '1px 4px', fontSize: 10 }}
                >
                  <option value="manifest">manifest</option>
                  <option value="manual">manual</option>
                </select>
              </label>
              <div
                data-testid="wf-godot-cli-hint"
                style={{ marginTop: 6, fontSize: 10, color: 'var(--wf-text-muted)', lineHeight: 1.4 }}
              >
                Browser export downloads a single <code style={{ color: 'var(--wf-accent-text)' }}>*-godot-pack.json</code> pack. To write a runnable Godot 4 project directory (<code style={{ color: 'var(--wf-accent-text)' }}>project.godot</code> + <code style={{ color: 'var(--wf-accent-text)' }}>world.tscn</code> + <code style={{ color: 'var(--wf-accent-text)' }}>scripts/</code>), run:{' '}
                <code style={{ color: 'var(--wf-accent-text)', fontFamily: 'monospace' }}>npx @world-forge/export-godot my-world.json --out ./GodotPack</code>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pre-export advisories (fallback only when TargetReadinessSummary is hidden by validation errors) */}
      {!precheck.valid && advisories.length > 0 && (
        <div style={{ padding: '8px 12px', borderRadius: 4, marginBottom: 12, background: 'color-mix(in srgb, var(--wf-warning) 18%, var(--wf-bg-panel))', border: '1px solid var(--wf-warning)', fontSize: 11, color: 'var(--wf-warning-text)' }}>
          <div style={{ fontWeight: 600, marginBottom: 4, fontSize: 12 }}>Advisories</div>
          {advisories.map((a, i) => (
            <div key={i} style={{ padding: '1px 0' }}>{'\u26A0'} {a}</div>
          ))}
        </div>
      )}

      {/* Action buttons */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }} aria-busy={exporting || undefined}>
        <button type="button" onClick={handleValidate} style={buttonBase} disabled={exporting}>Validate</button>
        <button type="button" onClick={handleExport} style={{
          ...buttonBase,
          background: aiRpgCanExport ? 'var(--wf-success)' : 'var(--wf-bg-control)',
          color: aiRpgCanExport ? 'var(--wf-on-success)' : 'var(--wf-text-muted)',
          cursor: aiRpgCanExport ? 'pointer' : 'not-allowed',
          opacity: aiRpgCanExport ? 1 : 0.6,
        }} disabled={!precheck.valid || !targetReadiness.aiRpg.ready || exporting}>{exporting ? 'Exporting…' : 'Export JSON'}</button>
        <button
          type="button"
          onClick={handleExportUnreal}
          title="Export a 2.5D-aware Unreal Engine 5 content pack"
          style={{
            ...buttonBase,
            background: precheck.valid && !exporting ? 'var(--wf-accent)' : 'var(--wf-bg-control)',
            color: precheck.valid && !exporting ? 'var(--wf-on-accent)' : 'var(--wf-text-muted)',
            cursor: precheck.valid && !exporting ? 'pointer' : 'not-allowed',
            opacity: precheck.valid && !exporting ? 1 : 0.6,
          }}
          disabled={!precheck.valid || exporting}
        >
          {exporting ? 'Exporting…' : 'Export Unreal Engine 5'}
        </button>
        <button
          type="button"
          onClick={handleExportGodot}
          title="Download a single-file Godot 4 JSON pack (*-godot-pack.json). For a runnable project.godot directory with on-disk .tscn scenes, run npx @world-forge/export-godot."
          style={{
            ...buttonBase,
            background: precheck.valid && !exporting ? 'var(--wf-accent)' : 'var(--wf-bg-control)',
            color: precheck.valid && !exporting ? 'var(--wf-on-accent)' : 'var(--wf-text-muted)',
            cursor: precheck.valid && !exporting ? 'pointer' : 'not-allowed',
            opacity: precheck.valid && !exporting ? 1 : 0.6,
          }}
          disabled={!precheck.valid || exporting}
        >
          {exporting ? 'Exporting…' : 'Export Godot 4'}
        </button>
        {!precheck.valid && precheck.errors.length > 0 && (
          <button type="button" onClick={handleGoToFirstIssue} style={buttonAccent}>Fix first issue</button>
        )}
        <button type="button" onClick={onClose} style={buttonBase}>Close</button>
      </div>

      {status === 'exporting' && <div style={{ color: 'var(--wf-accent-text)', fontSize: 13 }} role="status">Exporting…</div>}
      {status === 'valid' && <div style={{ color: 'var(--wf-success-text)', fontSize: 13 }}>Validation passed!</div>}
      {(status === 'exported' || fallback) && (
        <div style={{ color: 'var(--wf-success-text)', fontSize: 13 }}>
          {status === 'exported' && (
            <>Download triggered {'\u2014'} check your browser's downloads.{fallback ? ' ' : ''}</>
          )}
          {fallback && (
            <>
              If nothing appears,{' '}
              <a
                href={fallback.href}
                download={fallback.filename}
                data-testid="wf-export-fallback-link"
                style={{ color: 'var(--wf-accent-text)', textDecoration: 'underline', overflowWrap: 'anywhere' }}
              >
                click here to save {fallback.filename}
              </a>
              .
            </>
          )}
        </div>
      )}

      {/* 10A: Export receipts */}
      {receipts.length > 0 && (
        <div style={{ marginTop: 12, padding: '8px 12px', borderRadius: 4, background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)' }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--wf-text-primary)', marginBottom: 6 }}>Export History</div>
          {receipts.map((r) => (
            <div key={r.target} style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid var(--wf-bg-control)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                <span style={{ color: 'var(--wf-success-text)', fontWeight: 500 }}>
                  {'\u2713'} {r.target === 'ai-rpg' ? 'AI RPG' : r.target === 'unreal' ? 'UE5' : 'Godot 4'}
                </span>
                <span style={{ fontSize: 10 }}>{formatSize(r.sizeEstimate)}</span>
              </div>
              <div style={{ fontFamily: 'monospace', fontSize: 10, color: 'var(--wf-accent-text)', marginBottom: 2, overflowWrap: 'anywhere' }}>{r.filename}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span>{formatExportReceiptCounts(r).join(' \u00B7 ')}</span>
                {r.warnings > 0 && <span style={{ color: 'var(--wf-warning-text)' }}>{'\u00B7'} {r.warnings} warning{r.warnings !== 1 ? 's' : ''}</span>}
                <span style={{ color: r.fidelity === 'preserved' ? 'var(--wf-success-text)' : r.fidelity === 'approximated' ? 'var(--wf-warning-text)' : 'var(--wf-danger-text)' }}>
                  {'\u00B7'} {r.fidelity}
                </span>
              </div>
              {r.target === 'godot' && (
                <div data-testid="wf-godot-receipt-note" style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginTop: 3 }}>
                  Single-file JSON pack (<code style={{ color: 'var(--wf-accent-text)' }}>*-godot-pack.json</code>). For a runnable <code style={{ color: 'var(--wf-accent-text)' }}>project.godot</code> + <code style={{ color: 'var(--wf-accent-text)' }}>world.tscn</code> + <code style={{ color: 'var(--wf-accent-text)' }}>scripts/</code> directory, run <code style={{ color: 'var(--wf-accent-text)', fontFamily: 'monospace' }}>npx @world-forge/export-godot my-world.json --out ./GodotPack</code>.
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {errors.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ color: 'var(--wf-danger-text)', fontSize: 12, fontWeight: 'bold' }}>Errors:</div>
          {errors.map((e, i) => <div key={i} style={{ color: 'var(--wf-danger-text)', fontSize: 11, padding: '2px 0' }}>{e}</div>)}
        </div>
      )}

      {warnings.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ color: 'var(--wf-warning-text)', fontSize: 12, fontWeight: 'bold' }}>Warnings:</div>
          {warnings.map((w, i) => <div key={i} style={{ color: 'var(--wf-warning-text)', fontSize: 11, padding: '2px 0' }}>{w}</div>)}
        </div>
      )}

      {/* Project Bundle Export */}
      <div style={{ borderTop: '1px solid var(--wf-border-default)', marginTop: 16, paddingTop: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--wf-text-primary)', marginBottom: 4 }}>Export Project Bundle</div>
        <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 8 }}>
          Save a portable <code style={{ color: 'var(--wf-accent-text)' }}>.wfproject.json</code> file that can be imported in another World Forge instance. Includes all project data and provenance metadata.
        </div>
        {projectBundleSource === 'imported' && (
          <div style={{ fontSize: 11, color: 'var(--wf-accent-text)', marginBottom: 8 }}>
            This project was imported from a project bundle.
          </div>
        )}
        {(() => {
          const depReport = scanDependencies(project);
          const broken = depReport.summary.broken + depReport.summary.mismatched;
          if (broken > 0) return (
            <button
              type="button"
              onClick={() => { setRightTab('deps'); onClose(); }}
              style={{
                background: 'transparent', border: 'none', padding: 0, textAlign: 'left',
                fontSize: 11, color: 'var(--wf-warning-text)', marginBottom: 8, cursor: 'pointer',
                textDecoration: 'underline', display: 'block',
              }}
            >
              This project has {broken} broken reference{broken !== 1 ? 's' : ''}. Open Deps tab to repair before exporting.
            </button>
          );
          return null;
        })()}
        <button type="button" onClick={handleExportBundle} style={{ ...buttonBase, background: activeTabBg, color: 'var(--wf-on-accent)' }}>
          Export Project Bundle
        </button>
        {bundleExported && bundleFallback && (
          <a
            href={bundleFallback.href}
            download={bundleFallback.filename}
            data-testid="wf-bundle-fallback-link"
            style={{ color: 'var(--wf-accent-text)', fontSize: 12, marginLeft: 8, textDecoration: 'underline', overflowWrap: 'anywhere' }}
          >
            If nothing appears, click here to save {bundleFallback.filename}
          </a>
        )}
        {/* FT-018: Multi-user documentation hint */}
        <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginTop: 8, fontStyle: 'italic' }}>
          Projects are designed for single-author use. For team collaboration, consider versioning project files with Git.
        </div>
        {/* FT-033: Version tracking tip */}
        <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginTop: 4, fontStyle: 'italic' }}>
          Tip: Use descriptive filenames with dates (e.g., &apos;my-world-2026-03-31.wfproject.json&apos;) for version tracking.
        </div>
      </div>
    </ModalFrame>
  );
}

