// ChecklistPanel.tsx — first-run guided checklist (mode-adaptive)

import { useMemo } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, type RightTab, type EditorTool } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { useModalStore } from '../store/modal-store.js';
import { HOTKEY_BINDINGS, getHotkeyList } from '../hotkeys.js';
import { getModeProfile } from '../mode-profiles.js';
import { useKitStore } from '../kits/index.js';
import { scanDependencies } from '@world-forge/schema';
import { buttonBase } from '../ui/styles.js';
import { computeChecklistProgress } from './checklist-helpers.js';
import { onEnter } from './shared.js';

interface Step {
  id: string;
  label: string;
  description: string;
  isComplete: boolean;
  tab: RightTab;
  tool?: EditorTool;
  /** See checklist-helpers.ts: excluded from the completed/total denominator
   *  and the allDone gate. Used for steps with no backing completion state. */
  advisory?: boolean;
}

export function ChecklistPanel() {
  const project = useProjectStore((s) => s.project);
  const { hasExported, setRightTab, setLeftCollapsed, setTool, dismissChecklist, activeKitId } = useEditorStore(useShallow((s) => ({
    hasExported: s.hasExported,
    setRightTab: s.setRightTab,
    setLeftCollapsed: s.setLeftCollapsed,
    setTool: s.setTool,
    dismissChecklist: s.dismissChecklist,
    activeKitId: s.activeKitId,
  })));
  const { kits } = useKitStore();

  const profile = useMemo(() => getModeProfile(project.mode), [project.mode]);
  const activeKit = useMemo(() => activeKitId ? kits.find((k) => k.id === activeKitId) : undefined, [activeKitId, kits]);

  const steps: Step[] = useMemo(() => {
    // Kit guideHints take priority, then ModeProfile guideOverrides, then defaults
    const kitHints = activeKit?.guideHints ?? {};
    const ov = profile.guideOverrides;
    const hint = (key: string) => kitHints[key] ?? ov[key];
    return [
    {
      id: 'district',
      label: hint('district')?.label ?? 'Create a district',
      description: hint('district')?.description ?? 'Group zones into a named region.',
      isComplete: project.districts.length > 0, tab: 'map',
    },
    {
      id: 'first-zone',
      label: hint('first-zone')?.label ?? `Create your first zone`,
      description: hint('first-zone')?.description ?? `Select the Zone tool and drag on the canvas to paint a ${profile.zoneNamePattern.toLowerCase()}. ${profile.mode === 'dungeon' ? 'Draw a Chamber' : profile.mode === 'interior' ? 'Draw a Room' : profile.mode === 'ocean' ? 'Draw a Sea Zone' : profile.mode === 'space' ? 'Draw a Sector' : 'Draw a zone'} by clicking and dragging at least 2x2 tiles.`,
      isComplete: project.zones.length > 0, tab: 'map', tool: 'zone-paint',
    },
    {
      id: 'zone',
      label: hint('zone')?.label ?? 'Add a second zone',
      description: hint('zone')?.description ?? 'Use the Zone tool to create another named location.',
      isComplete: project.zones.length > 1, tab: 'map', tool: 'zone-paint',
    },
    {
      id: 'spawn',
      label: hint('spawn')?.label ?? 'Place a spawn point',
      description: hint('spawn')?.description ?? 'Set where players start.',
      isComplete: project.spawnPoints.length > 0, tab: 'map', tool: 'spawn',
    },
    {
      id: 'player',
      label: hint('player')?.label ?? 'Create a player template',
      description: hint('player')?.description ?? 'Set up the player\'s starting stats and gear.',
      isComplete: project.playerTemplate !== undefined, tab: 'player',
    },
    {
      id: 'npc',
      label: hint('npc')?.label ?? 'Add a speaking NPC',
      description: hint('npc')?.description ?? 'Add a character the player can talk to.',
      isComplete: project.entityPlacements.some((e) => e.dialogueId),
      tab: 'dialogue',
    },
    {
      id: 'export',
      label: 'Export your world',
      description: 'Generate a pack for AI RPG Engine, Unreal Engine 5, or Godot 4 (or a .wfproject.json bundle).',
      isComplete: hasExported, tab: 'issues',
    },
    {
      // F-002: no hasReviewedProject-style store field exists to back a real
      // completion signal for this step, so it's advisory — shown as a
      // suggestion but excluded from the allDone gate (see checklist-helpers.ts).
      // It must NOT be a hard gate on allDone: doing so made 100% completion
      // permanently unreachable for every project, since nothing could ever
      // flip isComplete to true.
      id: 'review', label: 'Review project', description: 'Check the review summary before sharing.',
      isComplete: false, tab: 'review', advisory: true,
    },
    // FT-029: Dependency check step (shown only when broken deps exist)
    ...(() => {
      const depReport = scanDependencies(project);
      const depIssues = depReport.summary.broken + depReport.summary.mismatched;
      if (depIssues > 0) {
        return [{
          id: 'check-deps',
          label: 'Check Dependencies',
          description: `${depIssues} broken reference${depIssues !== 1 ? 's' : ''} found. Open the Deps tab to repair.`,
          isComplete: false,
          tab: 'deps' as RightTab,
        }];
      }
      return [];
    })(),
  ];
  }, [project, hasExported, profile, activeKit]);

  // F-002: gate on non-advisory steps only — see checklist-helpers.ts.
  const { completed, total, allDone } = computeChecklistProgress(steps);

  const handleClick = (step: Step) => {
    if (step.id === 'export') {
      useModalStore.getState().openModal('export');
      return;
    }
    if (step.id === 'district') {
      setLeftCollapsed(false);
    }
    setRightTab(step.tab);
    if (step.tool) setTool(step.tool);
  };

  return (
    <div>
      <div style={headerStyle}>Getting Started</div>
      {activeKit?.source === 'imported' && (
        <div style={{ fontSize: 10, color: 'var(--wf-accent-text)', marginBottom: 6 }}>
          Using imported kit: {activeKit.name}
        </div>
      )}
      {useEditorStore((s) => s.projectBundleSource) === 'imported' && (
        <div style={{ fontSize: 10, color: 'var(--wf-accent-text)', marginBottom: 6 }}>
          Imported from project bundle
        </div>
      )}
      <DependencyHealthStep project={project} setRightTab={setRightTab} />
      {profile.modeTip && (
        <div style={{ fontSize: 11, color: 'var(--wf-accent-text)', marginBottom: 8, fontStyle: 'italic' }}>
          {profile.icon} {profile.modeTip}
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 12 }}>
        {allDone
          ? 'All steps complete! Your world is ready.'
          : `${completed} of ${total} steps complete`}
      </div>

      {/* Progress bar */}
      <div style={{ height: 4, background: 'var(--wf-bg-control)', borderRadius: 2, marginBottom: 12 }}>
        <div style={{ height: 4, background: 'var(--wf-success)', borderRadius: 2, width: `${total > 0 ? (completed / total) * 100 : 0}%`, transition: 'width var(--wf-transition-normal)' }} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {steps.map((step) => (
          <div
            key={step.id}
            role="button"
            tabIndex={0}
            onClick={() => handleClick(step)}
            onKeyDown={onEnter(() => handleClick(step))}
            style={{
              width: '100%', textAlign: 'left', font: 'inherit', boxSizing: 'border-box',
              display: 'flex', alignItems: 'flex-start', gap: 8, padding: '6px 8px',
              borderRadius: 4, cursor: 'pointer',
              background: step.isComplete ? 'transparent' : 'var(--wf-bg-app)',
              border: `1px solid ${step.isComplete ? 'transparent' : 'var(--wf-border-default)'}`,
            }}
          >
            <span aria-hidden="true" style={{
              fontSize: 14, lineHeight: '18px', flexShrink: 0,
              color: step.isComplete ? 'var(--wf-success-text)' : 'var(--wf-text-muted)',
            }}>
              {step.isComplete ? '\u2713' : '\u25CB'}
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{
                fontSize: 12, color: step.isComplete ? 'var(--wf-text-muted)' : 'var(--wf-text-primary)',
                textDecoration: step.isComplete ? 'line-through' : 'none',
              }}>
                {step.label}
              </div>
              <div style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>{step.description}</div>
            </div>
          </div>
        ))}
      </div>

      {allDone && (
        <button
          type="button"
          onClick={() => useModalStore.getState().openModal('export')}
          style={{ ...buttonBase, width: '100%', background: 'var(--wf-success)', color: 'var(--wf-on-success)', marginTop: 12 }}
        >
          Go to Export
        </button>
      )}

      <button type="button" onClick={dismissChecklist} style={{ ...buttonBase, width: '100%', marginTop: 8 }}>
        Dismiss Guide
      </button>

      {/* FT-017: Keyboard cheat sheet with visual kbd styling */}
      <div style={{ ...headerStyle, marginTop: 16 }}>Keyboard Shortcuts</div>
      <table style={{ width: '100%', fontSize: 11, color: 'var(--wf-text-muted)', borderCollapse: 'collapse' }}>
        <tbody>
          {getHotkeyList().filter((b, i, arr) =>
            // Deduplicate by description
            arr.findIndex((x) => x.description === b.description) === i
          ).map((b) => (
            <tr key={b.label} style={{ borderBottom: '1px solid var(--wf-border-subtle)' }}>
              <td style={{ padding: '3px 4px', whiteSpace: 'nowrap' }}>
                <kbd style={kbdStyle}>{b.label}</kbd>
              </td>
              <td style={{ padding: '3px 4px' }}>{b.description}</td>
            </tr>
          ))}
          <tr style={{ borderBottom: '1px solid var(--wf-border-subtle)' }}>
            <td style={{ padding: '3px 4px', whiteSpace: 'nowrap' }}><kbd style={kbdStyle}>Space</kbd></td>
            <td style={{ padding: '3px 4px' }}>Hold to pan canvas</td>
          </tr>
          <tr style={{ borderBottom: '1px solid var(--wf-border-subtle)' }}>
            <td style={{ padding: '3px 4px', whiteSpace: 'nowrap' }}><kbd style={kbdStyle}>Dbl-click</kbd></td>
            <td style={{ padding: '3px 4px' }}>Open details for clicked object</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

const headerStyle: React.CSSProperties = {
  fontSize: 13, fontWeight: 'bold', color: 'var(--wf-text-primary)',
  borderBottom: '1px solid var(--wf-border-default)', paddingBottom: 6, marginBottom: 8,
};

const kbdStyle: React.CSSProperties = {
  display: 'inline-block',
  background: 'var(--wf-bg-control)',
  border: '1px solid var(--wf-border-default)',
  borderRadius: 3,
  padding: '1px 5px',
  fontFamily: 'monospace',
  fontSize: 10,
  color: 'var(--wf-accent-text)',
  lineHeight: '16px',
  minWidth: 20,
  textAlign: 'center',
};


function DependencyHealthStep({ project, setRightTab }: { project: import('@world-forge/schema').WorldProject; setRightTab: (tab: RightTab) => void }) {
  const report = useMemo(() => scanDependencies(project), [project]);
  const { broken, mismatched, orphaned } = report.summary;
  const issues = broken + mismatched;

  if (issues === 0 && orphaned === 0) {
    return (
      <div style={{ fontSize: 10, color: 'var(--wf-success-text)', marginBottom: 6 }}>
        All references resolved
      </div>
    );
  }

  return (
    <>
      {issues > 0 && (
        <button
          type="button"
          onClick={() => setRightTab('deps')}
          style={{
            display: 'block', background: 'transparent', border: 'none', padding: 0, textAlign: 'left',
            fontSize: 10, color: 'var(--wf-warning-text)', marginBottom: 4, cursor: 'pointer', textDecoration: 'underline',
          }}
        >
          {issues} broken reference{issues !== 1 ? 's' : ''} — open Deps tab to repair
        </button>
      )}
      {orphaned > 0 && (
        <button
          type="button"
          onClick={() => setRightTab('deps')}
          style={{
            display: 'block', background: 'transparent', border: 'none', padding: 0, textAlign: 'left',
            fontSize: 10, color: 'var(--wf-text-muted)', marginBottom: 4, cursor: 'pointer', textDecoration: 'underline',
          }}
        >
          {orphaned} orphaned asset{orphaned !== 1 ? 's' : ''} — review in Deps tab
        </button>
      )}
    </>
  );
}
