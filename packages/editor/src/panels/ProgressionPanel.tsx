// ProgressionPanel.tsx — progression tree editor

import { useState, useMemo } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { EmptyState, useFocusHighlight } from './shared.js';
import { sectionHeader as sectionTitle, labelText as labelStyle, inputBase as inputStyle, buttonFullWidth as addBtnStyle, buttonCompact as smallBtnStyle, buttonRemove as xBtnStyle, cardItem as itemStyle, hintText as hintStyle } from '../ui/styles.js';
import type { ProgressionTreeDefinition, ProgressionNode, ProgressionEffect } from '@world-forge/schema';

/** Resolve a focusTarget `subPath` (bare tree ID or `progressionTrees.<treeId>[.nodes.<nodeId>...]`) to an existing tree/node. */
export function resolveProgressionFocusTarget(
  subPath: string | undefined,
  trees: readonly ProgressionTreeDefinition[],
): { treeId: string; nodeId?: string } | null {
  if (!subPath) return null;
  const rest = subPath.startsWith('progressionTrees.')
    ? subPath.slice('progressionTrees.'.length)
    : subPath;
  const direct = trees.find((t) => t.id === rest);
  if (direct) return { treeId: direct.id };
  const parts = rest.split('.');
  const tree = trees.find((t) => t.id === parts[0]);
  if (!tree) return null;
  if (parts[1] === 'nodes' && parts[2] && tree.nodes.some((n) => n.id === parts[2])) {
    return { treeId: tree.id, nodeId: parts[2] };
  }
  return { treeId: tree.id };
}

const STARTER_TREE = {
  id: 'combat-basics',
  name: 'Combat Basics',
  currency: 'xp',
  nodes: [
    { id: 'power-strike', name: 'Power Strike', cost: 2, effects: [{ type: 'grant-verb', params: { verb: 'power-strike' } }] },
    { id: 'shield-bash', name: 'Shield Bash', cost: 3, requires: ['power-strike'] as string[], effects: [{ type: 'grant-verb', params: { verb: 'shield-bash' } }] },
  ],
};

export function ProgressionPanel() {
  const { project, addProgressionTree, updateProgressionTree, removeProgressionTree,
    addProgressionNode, updateProgressionNode, removeProgressionNode } = useProjectStore(useShallow((s) => ({
    project: s.project,
    addProgressionTree: s.addProgressionTree,
    updateProgressionTree: s.updateProgressionTree,
    removeProgressionTree: s.removeProgressionTree,
    addProgressionNode: s.addProgressionNode,
    updateProgressionNode: s.updateProgressionNode,
    removeProgressionNode: s.removeProgressionNode,
  })));
  const { selectEntity, setRightTab } = useEditorStore(useShallow((s) => ({
    selectEntity: s.selectEntity,
    setRightTab: s.setRightTab,
  })));
  const [selectedTreeId, setSelectedTreeId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const focusRef = useFocusHighlight('progression', (target) => {
    const resolved = resolveProgressionFocusTarget(target.subPath, project.progressionTrees);
    if (!resolved) return;
    setSelectedTreeId(resolved.treeId);
    setEditingNodeId(resolved.nodeId ?? null);
  });

  // FT-025: Cross-reference progression nodes with entities that reference them.
  // Scans dialogue effects for grant-verb/grant-ability that match node IDs,
  // then links back to the dialogue's speaker entities.
  const nodeEntityRefs = useMemo(() => {
    const refs = new Map<string, { entityId: string; name: string }[]>();

    // Collect all node IDs across all trees for quick lookup
    const allNodeIds = new Set<string>();
    for (const tree of project.progressionTrees) {
      for (const node of tree.nodes) allNodeIds.add(node.id);
    }
    if (allNodeIds.size === 0) return refs;

    // Scan dialogues for effects that grant abilities matching node IDs
    for (const dialogue of project.dialogues) {
      // Collect which node IDs this dialogue grants
      const grantedNodeIds = new Set<string>();
      for (const dn of Object.values(dialogue.nodes)) {
        for (const eff of (dn.effects ?? [])) {
          if (eff.type === 'grant-ability' || eff.type === 'grant-verb') {
            const val = String(eff.params?.ability ?? eff.params?.verb ?? '');
            if (val && allNodeIds.has(val)) grantedNodeIds.add(val);
          }
        }
      }
      if (grantedNodeIds.size === 0) continue;

      // Find entities that are speakers in this dialogue
      const speakerEntityIds = new Set<string>();
      for (const speaker of dialogue.speakers) {
        const ep = project.entityPlacements.find((e) => e.entityId === speaker || e.name === speaker);
        if (ep) speakerEntityIds.add(ep.entityId);
      }

      // Link granted nodes to speaker entities
      for (const nodeId of grantedNodeIds) {
        const existing = refs.get(nodeId) ?? [];
        for (const eid of speakerEntityIds) {
          if (!existing.some((r) => r.entityId === eid)) {
            const ep = project.entityPlacements.find((e) => e.entityId === eid);
            existing.push({ entityId: eid, name: ep?.name ?? eid });
          }
        }
        refs.set(nodeId, existing);
      }
    }
    return refs;
  }, [project.entityPlacements, project.progressionTrees, project.dialogues]);

  const trees = project.progressionTrees;
  const selectedTree = trees.find((t) => t.id === selectedTreeId);

  const handleAddTree = () => {
    const id = `tree-${Date.now()}`;
    addProgressionTree({ id, name: 'New Tree', currency: 'xp', nodes: [] });
    setSelectedTreeId(id);
  };

  const handleAddStarter = () => {
    addProgressionTree(STARTER_TREE);
    setSelectedTreeId(STARTER_TREE.id);
  };

  const handleAddNode = () => {
    if (!selectedTreeId) return;
    const id = `node-${Date.now()}`;
    addProgressionNode(selectedTreeId, { id, name: 'New Node', cost: 1, effects: [] });
    setEditingNodeId(id);
  };

  if (trees.length === 0) {
    return (
      <EmptyState
        title="Progression Trees"
        description="Skill and ability trees that players unlock with XP or other currencies. Each tree has nodes with costs, prerequisites, and effects."
        actions={[
          { label: '+ Starter Tree (Combat Basics)', onClick: handleAddStarter },
          { label: '+ Empty Tree', onClick: handleAddTree },
        ]}
      />
    );
  }

  return (
    <div ref={focusRef}>
      <div style={sectionTitle}>Trees</div>
      {trees.map((t) => (
        <button key={t.id}
          type="button"
          aria-pressed={selectedTreeId === t.id}
          onClick={() => { setSelectedTreeId(t.id); setEditingNodeId(null); }}
          style={{ ...itemStyle, width: '100%', textAlign: 'left', borderColor: selectedTreeId === t.id ? 'var(--wf-accent)' : 'var(--wf-border-default)', cursor: 'pointer', font: 'inherit' }}>
          <div style={{ fontSize: 12, color: 'var(--wf-text-primary)', overflowWrap: 'anywhere' }}>{t.name}</div>
          <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>{t.nodes.length} node(s) | currency: {t.currency}</div>
        </button>
      ))}
      <button type="button" onClick={handleAddTree} style={addBtnStyle}>+ Add Tree</button>

      {selectedTree && (
        <div style={{ marginTop: 12, borderTop: '1px solid var(--wf-bg-control)', paddingTop: 8 }}>
          <div style={sectionTitle}>Tree Settings</div>
          <label style={labelStyle}>Name
            <input style={inputStyle} value={selectedTree.name}
              onChange={(e) => updateProgressionTree(selectedTree.id, { name: e.target.value })} />
          </label>
          <label style={labelStyle}>Currency
            <input style={inputStyle} value={selectedTree.currency} placeholder="e.g. xp, skill-points"
              onChange={(e) => updateProgressionTree(selectedTree.id, { currency: e.target.value })} />
          </label>
          <button type="button" onClick={() => { removeProgressionTree(selectedTree.id); setSelectedTreeId(null); }}
            style={{ ...smallBtnStyle, color: 'var(--wf-danger-text)', marginBottom: 8 }}>Delete Tree</button>

          <div style={sectionTitle}>Nodes ({selectedTree.nodes.length})</div>
          {selectedTree.nodes.length === 0 && <div style={hintStyle}>No nodes yet. Add one below.</div>}
          {selectedTree.nodes.map((node) => (
            <div key={node.id} style={itemStyle}>
              {editingNodeId === node.id ? (
                <NodeEditor node={node} treeId={selectedTree.id} allNodes={selectedTree.nodes}
                  onUpdate={updateProgressionNode}
                  onRemove={(nodeId) => { removeProgressionNode(selectedTree.id, nodeId); setEditingNodeId(null); }}
                  onDone={() => setEditingNodeId(null)} />
              ) : (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => setEditingNodeId(node.id)}
                      style={{
                        flex: 1, minWidth: 0, background: 'transparent', border: 'none', padding: 0,
                        textAlign: 'left', cursor: 'pointer', font: 'inherit', fontSize: 12, color: 'var(--wf-text-primary)',
                        display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
                      }}
                    >
                      <span>{node.name}</span>
                      <span style={{ fontSize: 10, color: 'var(--wf-warning-text)' }}>({node.cost} {selectedTree.currency})</span>
                    </button>
                    {/* FT-025: cross-link hint as sibling button */}
                    {(nodeEntityRefs.get(node.id)?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        data-testid={`cross-link-${node.id}`}
                        onClick={() => {
                          const first = nodeEntityRefs.get(node.id)?.[0];
                          if (first) { selectEntity(first.entityId, false); setRightTab('map'); }
                        }}
                        style={{ background: 'transparent', border: 'none', padding: 0, fontSize: 10, color: 'var(--wf-accent-text)', cursor: 'pointer', flexShrink: 0 }}
                        title={`Referenced by: ${nodeEntityRefs.get(node.id)!.map((r) => r.name).join(', ')}`}
                      >
                        (used by {nodeEntityRefs.get(node.id)!.length} entit{nodeEntityRefs.get(node.id)!.length === 1 ? 'y' : 'ies'})
                      </button>
                    )}
                  </div>
                  {node.requires && node.requires.length > 0 && (
                    <div style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>requires: {node.requires.join(', ')}</div>
                  )}
                  <div style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>{node.effects.length} effect(s)</div>
                </div>
              )}
            </div>
          ))}
          <button type="button" onClick={handleAddNode} style={addBtnStyle}>+ Add Node</button>
        </div>
      )}
    </div>
  );
}

function NodeEditor({ node, treeId, allNodes, onUpdate, onRemove, onDone }: {
  node: ProgressionNode; treeId: string; allNodes: ProgressionNode[];
  onUpdate: (treeId: string, nodeId: string, updates: Partial<ProgressionNode>) => void;
  onRemove: (nodeId: string) => void; onDone: () => void;
}) {
  return (
    <>
      <label style={labelStyle}>Name
        <input style={inputStyle} value={node.name} onChange={(e) => onUpdate(treeId, node.id, { name: e.target.value })} />
      </label>
      <label style={labelStyle}>Description
        <textarea style={{ ...inputStyle, height: 40, resize: 'vertical' }} value={node.description ?? ''} placeholder="Optional flavor text"
          onChange={(e) => onUpdate(treeId, node.id, { description: e.target.value || undefined })} />
      </label>
      <label style={labelStyle}>Cost
        <input style={inputStyle} type="number" value={node.cost}
          onChange={(e) => onUpdate(treeId, node.id, { cost: Number(e.target.value) })} />
      </label>
      <label style={labelStyle}>Requires (select prerequisites)
        <select style={inputStyle} multiple value={node.requires ?? []}
          onChange={(e) => {
            const selected = Array.from(e.target.selectedOptions, (o) => o.value);
            onUpdate(treeId, node.id, { requires: selected.length > 0 ? selected : undefined });
          }}>
          {allNodes.filter((n) => n.id !== node.id).map((n) => (
            <option key={n.id} value={n.id}>{n.name}</option>
          ))}
        </select>
        <div style={hintStyle}>Ctrl+click to select multiple.</div>
      </label>
      <ProgressionEffectEditor effects={node.effects}
        onChange={(effects) => onUpdate(treeId, node.id, { effects })} />
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button type="button" onClick={onDone} style={smallBtnStyle}>Done</button>
        <button type="button" onClick={() => onRemove(node.id)} style={{ ...smallBtnStyle, color: 'var(--wf-danger-text)' }}>Delete</button>
      </div>
    </>
  );
}

function ProgressionEffectEditor({ effects, onChange }: {
  effects: ProgressionEffect[]; onChange: (effects: ProgressionEffect[]) => void;
}) {
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Effects</div>
      {effects.length === 0 && <div style={hintStyle}>No effects. Add one below.</div>}
      {effects.map((eff, i) => (
        <div key={i} style={{ display: 'flex', gap: 4, marginBottom: 3, alignItems: 'center', minWidth: 0 }}>
          <input aria-label={`Progression effect ${i + 1} type`} style={{ ...inputStyle, width: 80, flex: 1, minWidth: 0, marginTop: 0 }} value={eff.type} placeholder="type"
            onChange={(e) => onChange(effects.map((ef, idx) => idx === i ? { ...ef, type: e.target.value } : ef))} />
          <select aria-label={`Progression effect ${i + 1} target`} style={{ ...inputStyle, width: 60, flexShrink: 0, marginTop: 0 }} value={eff.target ?? ''}
            onChange={(e) => onChange(effects.map((ef, idx) => idx === i ? { ...ef, target: (e.target.value || undefined) as ProgressionEffect['target'] } : ef))}>
            <option value="">-</option>
            <option value="actor">actor</option>
            <option value="target">target</option>
            <option value="zone">zone</option>
          </select>
          <button type="button" onClick={() => onChange(effects.filter((_, idx) => idx !== i))} style={{ ...xBtnStyle, flexShrink: 0 }} aria-label="Remove effect">&times;</button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...effects, { type: 'grant-verb', params: {} }])}
        style={{ ...addBtnStyle, fontSize: 10 }}>+ effect</button>
    </div>
  );
}
