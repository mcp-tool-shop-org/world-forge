// DialoguePanel.tsx — dialogue tree editor

import { useState, useMemo } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useShallow } from '../store/use-shallow.js';
import { DraftCommaListInput, EmptyState, useFocusHighlight } from './shared.js';
import { sectionHeader as sectionTitle, labelText as labelStyle, inputBase as inputStyle, buttonFullWidth as addBtnStyle, buttonCompact as smallBtnStyle, buttonRemove as xBtnStyle, cardItem as itemStyle, hintText as hintStyle } from '../ui/styles.js';
import type { DialogueDefinition, DialogueNode, DialogueChoice, DialogueEffect } from '@world-forge/schema';
import { DIALOGUE_TEMPLATES } from '../templates/dialogue-templates.js';

/** Parse the comma-separated Speakers field in DialoguePanel into trimmed entity IDs. */
export function parseSpeakersInput(value: string): string[] {
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Comma-separated Speakers input for a dialogue entry so panel rendering and tests share the same commit handler. */
export function DialogueSpeakersInput({
  speakers,
  ownerKey,
  onSpeakersChange,
}: {
  speakers: string[];
  ownerKey?: string;
  onSpeakersChange: (speakers: string[]) => void;
}) {
  return (
    <DraftCommaListInput
      testId="wf-dialogue-speakers-input"
      style={inputStyle}
      value={speakers}
      ownerKey={ownerKey}
      placeholder="e.g. suspicious-pilgrim, npc-merchant"
      onChange={onSpeakersChange}
    />
  );
}

function nextDialogueId(existingIds: Iterable<string> = []): string {
  const taken = new Set(existingIds);
  const base = `dlg-${Date.now()}`;
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export const STARTER_DIALOGUE = {
  id: 'keeper-greeting',
  speakers: [] as string[],
  entryNodeId: 'greeting',
  nodes: {
    greeting: { id: 'greeting', speaker: '', text: 'Welcome, traveler. What brings you here?', choices: [
      { id: 'c1', text: 'I seek knowledge.', nextNodeId: 'knowledge' },
      { id: 'c2', text: 'Just passing through.', nextNodeId: 'farewell' },
    ] },
    knowledge: { id: 'knowledge', speaker: '', text: 'Knowledge has a price. Are you prepared?', choices: [
      { id: 'c3', text: 'I am ready.', nextNodeId: 'farewell' },
      { id: 'c4', text: 'Not yet.', nextNodeId: 'farewell' },
    ] },
    farewell: { id: 'farewell', speaker: '', text: 'Safe travels.', choices: [] },
  },
};

/** Create an empty dialogue with a unique ID and an empty-speaker entry node. */
export function createEmptyDialogue(existingIds: Iterable<string> = []): DialogueDefinition {
  const entryId = 'node-start';
  return {
    id: nextDialogueId(existingIds),
    speakers: [],
    entryNodeId: entryId,
    nodes: { [entryId]: { id: entryId, speaker: '', text: 'Hello.', choices: [] } },
  };
}

/** Clone the Keeper starter dialogue with a unique ID so repeated adds remain distinct. */
export function createStarterDialogue(existingIds: Iterable<string> = []): DialogueDefinition {
  return {
    ...structuredClone(STARTER_DIALOGUE),
    id: nextDialogueId(existingIds),
  };
}

/**
 * F-54437a46: instantiate a dialogue from `DIALOGUE_TEMPLATES` with a guaranteed
 * unique ID relative to `existingIds`.
 */
export function createDialogueFromTemplate(
  templateId: string,
  existingIds: Iterable<string> = [],
): DialogueDefinition | null {
  const tpl = DIALOGUE_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return null;
  const generated = tpl.generate();
  const taken = new Set(existingIds);
  let id = generated.id;
  if (taken.has(id)) {
    let suffix = 2;
    while (taken.has(`${id}-${suffix}`)) suffix += 1;
    id = `${id}-${suffix}`;
  }
  return { ...generated, id };
}

/** Resolve a focusTarget `subPath` (bare dialogue ID or `dialogues.<dlgId>[.nodes.<nodeId>...]`) to an existing dialogue/node. */
export function resolveDialogueFocusTarget(
  subPath: string | undefined,
  dialogues: readonly DialogueDefinition[],
): { dialogueId: string; nodeId?: string } | null {
  if (!subPath) return null;
  const rest = subPath.startsWith('dialogues.')
    ? subPath.slice('dialogues.'.length)
    : subPath;
  const direct = dialogues.find((d) => d.id === rest);
  if (direct) return { dialogueId: direct.id };
  const parts = rest.split('.');
  const dialogue = dialogues.find((d) => d.id === parts[0]);
  if (!dialogue) return null;
  if (parts[1] === 'nodes' && parts[2] && Object.prototype.hasOwnProperty.call(dialogue.nodes, parts[2])) {
    return { dialogueId: dialogue.id, nodeId: parts[2] };
  }
  return { dialogueId: dialogue.id };
}

export function DialoguePanel() {
  const { project, addDialogue, updateDialogue, removeDialogue,
    addDialogueNode, updateDialogueNode, removeDialogueNode } = useProjectStore(useShallow((s) => ({
    project: s.project,
    addDialogue: s.addDialogue,
    updateDialogue: s.updateDialogue,
    removeDialogue: s.removeDialogue,
    addDialogueNode: s.addDialogueNode,
    updateDialogueNode: s.updateDialogueNode,
    removeDialogueNode: s.removeDialogueNode,
  })));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(DIALOGUE_TEMPLATES[0]?.id ?? 'greeting');
  const focusRef = useFocusHighlight('dialogue', (target) => {
    const resolved = resolveDialogueFocusTarget(target.subPath, project.dialogues);
    if (!resolved) return;
    setSelectedId(resolved.dialogueId);
    setEditingNodeId(resolved.nodeId ?? null);
  });

  const dialogues = project.dialogues;
  const selected = dialogues.find((d) => d.id === selectedId);

  const handleAdd = () => {
    const next = createEmptyDialogue(dialogues.map((d) => d.id));
    addDialogue(next);
    setSelectedId(next.id);
  };

  const handleAddStarter = () => {
    const starter = createStarterDialogue(dialogues.map((d) => d.id));
    addDialogue(starter);
    setSelectedId(starter.id);
  };

  const handleAddFromTemplate = (templateId: string) => {
    const created = createDialogueFromTemplate(templateId, dialogues.map((d) => d.id));
    if (!created) return;
    addDialogue(created);
    setSelectedId(created.id);
    setEditingNodeId(null);
  };

  const brokenRefs = useMemo(() => {
    if (!selected) return new Set<string>();
    const broken = new Set<string>();
    const nodeIds = new Set(Object.keys(selected.nodes));
    if (!nodeIds.has(selected.entryNodeId)) broken.add(selected.entryNodeId);
    for (const node of Object.values(selected.nodes)) {
      if (node.nextNodeId && !nodeIds.has(node.nextNodeId)) broken.add(node.nextNodeId);
      for (const choice of node.choices ?? []) {
        if (!nodeIds.has(choice.nextNodeId)) broken.add(choice.nextNodeId);
      }
    }
    return broken;
  }, [selected]);

  if (dialogues.length === 0) {
    return (
      <div ref={focusRef}>
        <EmptyState
          title="Dialogues"
          description="Branching conversation trees for NPCs. Each dialogue has nodes with speaker text, player choices, conditions, and effects."
          actions={[
            { label: '+ Starter Dialogue (Keeper)', onClick: handleAddStarter },
            { label: '+ Empty Dialogue', onClick: handleAdd },
          ]}
        />
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Or start from a template:</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {DIALOGUE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                data-testid={`wf-dialogue-template-chip-${tpl.id}`}
                onClick={() => handleAddFromTemplate(tpl.id)}
                style={{
                  ...smallBtnStyle,
                  fontSize: 11,
                }}
              >
                + {tpl.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={focusRef}>
      <div style={sectionTitle}>Dialogues</div>
      {dialogues.map((d) => {
        const nodeCount = Object.keys(d.nodes).length;
        return (
          <button key={d.id}
            type="button"
            aria-pressed={selectedId === d.id}
            onClick={() => { setSelectedId(d.id); setEditingNodeId(null); }}
            style={{ ...itemStyle, width: '100%', textAlign: 'left', borderColor: selectedId === d.id ? 'var(--wf-accent)' : 'var(--wf-border-default)', cursor: 'pointer', font: 'inherit' }}>
            <div style={{ fontSize: 12, color: 'var(--wf-text-primary)', overflowWrap: 'anywhere' }}>{d.id}</div>
            <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>
              {nodeCount} node(s) | entry: {d.entryNodeId}
              {d.speakers.length > 0 && ` | ${d.speakers.join(', ')}`}
            </div>
          </button>
        );
      })}
      <button type="button" onClick={handleAdd} style={addBtnStyle}>+ Add Dialogue</button>
      <div
        data-testid="wf-dialogue-template-bar"
        style={{ display: 'flex', gap: 4, marginTop: 6, alignItems: 'center' }}
      >
        <select
          aria-label="Dialogue template"
          data-testid="wf-dialogue-template-select"
          value={selectedTemplateId}
          onChange={(e) => setSelectedTemplateId(e.target.value)}
          style={{ ...inputStyle, flex: 1, minWidth: 0, marginTop: 0 }}
        >
          {DIALOGUE_TEMPLATES.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.label} ({tpl.category})
            </option>
          ))}
        </select>
        <button
          type="button"
          data-testid="wf-dialogue-template-add-btn"
          onClick={() => handleAddFromTemplate(selectedTemplateId)}
          style={{ ...smallBtnStyle, flexShrink: 0 }}
        >
          + From Template
        </button>
      </div>

      {selected && (
        <div style={{ marginTop: 12, borderTop: '1px solid var(--wf-bg-control)', paddingTop: 8 }}>
          <div style={sectionTitle}>Settings</div>
          <label style={labelStyle}>Dialogue ID
            <input style={{ ...inputStyle, color: 'var(--wf-text-muted)' }} value={selected.id} disabled />
          </label>
          <label style={labelStyle}>Speakers
            <DialogueSpeakersInput
              speakers={selected.speakers}
              ownerKey={selected.id}
              onSpeakersChange={(speakers) => updateDialogue(selected.id, { speakers })}
            />
            <div style={hintStyle}>Comma-separated entity IDs.</div>
          </label>
          <label style={labelStyle}>Entry Node
            <select style={inputStyle} value={selected.entryNodeId}
              onChange={(e) => updateDialogue(selected.id, { entryNodeId: e.target.value })}>
              {Object.keys(selected.nodes).map((nid) => (
                <option key={nid} value={nid}>{nid}</option>
              ))}
            </select>
          </label>

          {brokenRefs.size > 0 && (
            <div style={{ fontSize: 11, color: 'var(--wf-danger-text)', padding: '4px 8px', background: 'var(--wf-danger-bg, color-mix(in srgb, var(--wf-danger) 18%, var(--wf-bg-panel)))', borderRadius: 3, marginBottom: 8 }}>
              Broken references: {[...brokenRefs].join(', ')}
            </div>
          )}

          <button type="button" onClick={() => { removeDialogue(selected.id); setSelectedId(null); }}
            style={{ ...smallBtnStyle, color: 'var(--wf-danger-text)', marginBottom: 8 }}>Delete Dialogue</button>

          <div style={sectionTitle}>Nodes ({Object.keys(selected.nodes).length})</div>
          {Object.values(selected.nodes).map((node) => {
            const isEntry = node.id === selected.entryNodeId;
            return (
              <div key={node.id} style={{ ...itemStyle, borderColor: isEntry ? 'var(--wf-success-text)' : 'var(--wf-border-default)' }}>
                {editingNodeId === node.id ? (
                  <DialogueNodeEditor node={node} dialogueId={selected.id}
                    allNodeIds={Object.keys(selected.nodes)} brokenRefs={brokenRefs}
                    onUpdate={updateDialogueNode}
                    onRemove={(nodeId) => { removeDialogueNode(selected.id, nodeId); setEditingNodeId(null); }}
                    onDone={() => setEditingNodeId(null)} />
                ) : (
                  <button type="button" onClick={() => setEditingNodeId(node.id)} style={{ width: '100%', background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
                    <div style={{ fontSize: 12, color: 'var(--wf-text-primary)', overflowWrap: 'anywhere' }}>
                      {isEntry && <span style={{ color: 'var(--wf-success-text)', fontSize: 9, marginRight: 4, fontWeight: 700 }}>ENTRY</span>}
                      {node.id}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>
                      {node.speaker && <span style={{ color: 'var(--wf-accent-text)' }}>{node.speaker}:</span>}{' '}
                      {node.text.slice(0, 50)}{node.text.length > 50 ? '...' : ''}
                    </div>
                    {(node.choices?.length ?? 0) > 0 && (
                      <div style={{ fontSize: 10, color: 'var(--wf-accent-text)' }}>{node.choices!.length} choice(s)</div>
                    )}
                    {node.nextNodeId && (
                      <div style={{ fontSize: 10, color: brokenRefs.has(node.nextNodeId) ? 'var(--wf-danger-text)' : 'var(--wf-text-muted)' }}>
                        auto: {node.nextNodeId} {brokenRefs.has(node.nextNodeId) && '(broken!)'}
                      </div>
                    )}
                  </button>
                )}
              </div>
            );
          })}
          <button type="button" onClick={() => {
            const id = `node-${Date.now()}`;
            addDialogueNode(selected.id, { id, speaker: '', text: '', choices: [] });
            setEditingNodeId(id);
          }} style={addBtnStyle}>+ Add Node</button>
        </div>
      )}
    </div>
  );
}

function ChoiceEffectsEditor({ effects, onChange }: { effects: DialogueEffect[]; onChange: (next: DialogueEffect[]) => void }) {
  return (
    <div style={{ marginTop: 4 }}>
      {effects.map((eff, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) auto', gap: 4, marginBottom: 4, minWidth: 0 }}>
          <input aria-label={`Choice effect ${i + 1} type`} style={{ ...inputStyle, minWidth: 0 }} value={eff.type} placeholder="effect type"
            onChange={(e) => onChange(effects.map((x, xi) => xi === i ? { ...x, type: e.target.value } : x))} />
          <input aria-label={`Choice effect ${i + 1} param id`} style={{ ...inputStyle, minWidth: 0 }} value={String(eff.params?.id ?? '')} placeholder="param id"
            onChange={(e) => onChange(effects.map((x, xi) => xi === i ? { ...x, params: { ...x.params, id: e.target.value } } : x))} />
          <button type="button" aria-label={`Remove choice effect ${i + 1}`} title="Remove effect" onClick={() => onChange(effects.filter((_, xi) => xi !== i))}>×</button>
        </div>
      ))}
      <button type="button" data-testid="wf-add-dialogue-effect" style={{ ...addBtnStyle, fontSize: 10 }}
        onClick={() => onChange([...effects, { type: 'grant-tag', params: { id: '' } }])}>+ effect</button>
    </div>
  );
}

function DialogueNodeEditor({ node, dialogueId, allNodeIds, brokenRefs, onUpdate, onRemove, onDone }: {
  node: DialogueNode; dialogueId: string; allNodeIds: string[]; brokenRefs: Set<string>;
  onUpdate: (dialogueId: string, nodeId: string, updates: Partial<DialogueNode>) => void;
  onRemove: (nodeId: string) => void; onDone: () => void;
}) {
  const update = (updates: Partial<DialogueNode>) => onUpdate(dialogueId, node.id, updates);

  return (
    <>
      <label style={labelStyle}>Speaker
        <input style={inputStyle} value={node.speaker} placeholder="e.g. suspicious-pilgrim"
          onChange={(e) => update({ speaker: e.target.value })} />
      </label>
      <label style={labelStyle}>Text
        <textarea style={{ ...inputStyle, height: 60, resize: 'vertical' }} value={node.text}
          placeholder="What the speaker says..."
          onChange={(e) => update({ text: e.target.value })} />
      </label>
      <label style={labelStyle}>Auto-advance to
        <select style={inputStyle} value={node.nextNodeId ?? ''}
          onChange={(e) => update({ nextNodeId: e.target.value || undefined })}>
          <option value="">None (use choices instead)</option>
          {allNodeIds.filter((id) => id !== node.id).map((id) => (
            <option key={id} value={id}>{id}</option>
          ))}
        </select>
        <div style={hintStyle}>Used when there are no player choices.</div>
      </label>

      <div style={{ ...sectionTitle, marginTop: 10 }}>Choices</div>
      {(node.choices ?? []).length === 0 && <div style={hintStyle}>No choices. Add one, or set auto-advance above.</div>}
      {(node.choices ?? []).map((choice, i) => (
        // F-004: was key={i} — DialogueChoice.id is a stable identifier (set
        // when a choice is added, see "+ choice" below) that avoids the same
        // reorder-corruption risk fixed in ZoneProperties.tsx's parallax
        // layer list, for a much more commonly multi-item list.
        <div key={choice.id} style={{ padding: 6, background: 'var(--wf-bg-app)', borderRadius: 3, marginBottom: 4, border: '1px solid var(--wf-bg-control)' }}>
          <input aria-label={`Choice ${i + 1} text`} style={{ ...inputStyle, marginTop: 0 }} value={choice.text} placeholder="Choice text"
            onChange={(e) => {
              const choices = (node.choices ?? []).map((c, idx) => idx === i ? { ...c, text: e.target.value } : c);
              update({ choices });
            }} />
          <select aria-label={`Choice ${i + 1} target node`} style={{ ...inputStyle, marginTop: 3 }} value={choice.nextNodeId}
            onChange={(e) => {
              const choices = (node.choices ?? []).map((c, idx) => idx === i ? { ...c, nextNodeId: e.target.value } : c);
              update({ choices });
            }}>
            <option value="">None</option>
            {allNodeIds.filter((id) => id !== node.id).map((id) => (
              <option key={id} value={id}>{id}</option>
            ))}
          </select>
          {choice.nextNodeId && brokenRefs.has(choice.nextNodeId) && (
            <div style={{ fontSize: 10, color: 'var(--wf-danger-text)', marginTop: 2 }}>Broken reference!</div>
          )}
          <label style={{ ...labelStyle, marginTop: 4 }}>Condition type
            <input style={inputStyle} data-testid="wf-choice-condition"
              value={choice.condition?.type ?? ''}
              placeholder="e.g. has-item"
              onChange={(e) => {
                const type = e.target.value;
                const choices = (node.choices ?? []).map((c, idx) => idx === i
                  ? { ...c, condition: type ? { type, params: c.condition?.params ?? {} } : undefined }
                  : c);
                update({ choices });
              }} />
          </label>
          <ChoiceEffectsEditor
            effects={choice.effects ?? []}
            onChange={(effects) => {
              const choices = (node.choices ?? []).map((c, idx) => idx === i ? { ...c, effects } : c);
              update({ choices });
            }}
          />
          <button type="button" onClick={() => update({ choices: (node.choices ?? []).filter((_, idx) => idx !== i) })}
            style={{ ...xBtnStyle, fontSize: 10, marginTop: 2 }}>remove</button>
        </div>
      ))}
      <button type="button" onClick={() => {
        const choices = [...(node.choices ?? []), { id: `choice-${Date.now()}`, text: '', nextNodeId: '' }];
        update({ choices });
      }} style={{ ...addBtnStyle, fontSize: 10 }}>+ choice</button>

      <div style={{ ...sectionTitle, marginTop: 10 }}>Node effects</div>
      <ChoiceEffectsEditor
        effects={node.effects ?? []}
        onChange={(effects) => update({ effects })}
      />

      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        <button type="button" onClick={onDone} style={smallBtnStyle}>Done</button>
        <button type="button" onClick={() => onRemove(node.id)} style={{ ...smallBtnStyle, color: 'var(--wf-danger-text)' }}>Delete Node</button>
      </div>
    </>
  );
}
