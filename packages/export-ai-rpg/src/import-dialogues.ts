// import-dialogues.ts — engine DialogueDefinition[] → schema DialogueDefinition[]

import type { DialogueDefinition } from '@world-forge/schema';
import type { DialogueDefinition as EngineDialogue } from '@ai-rpg-engine/content-schema';
import type { FidelityEntry } from './fidelity.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function importDialogues(engineDialogues: EngineDialogue[]): { dialogues: DialogueDefinition[]; fidelity: FidelityEntry[] } {
  const fidelity: FidelityEntry[] = [];
  if (!Array.isArray(engineDialogues) || engineDialogues.length === 0) {
    return { dialogues: [], fidelity };
  }

  const dialogues: DialogueDefinition[] = [];
  for (let i = 0; i < engineDialogues.length; i++) {
    const dlg = engineDialogues[i];
    if (!isPlainObject(dlg)) {
      fidelity.push({
        level: 'dropped', domain: 'dialogues', severity: 'warning',
        fieldPath: `dialogues[${i}]`,
        message: `Malformed non-object entry at dialogues[${i}] dropped on import.`,
        reason: 'malformed-entry-dropped',
      });
      continue;
    }

    const dlgId = typeof dlg.id === 'string' ? dlg.id : dlg.id !== undefined && dlg.id !== null ? String(dlg.id) : '';
    const nodes: DialogueDefinition['nodes'] = {};
    let hasTextBlock = false;

    let rawNodes: Record<string, unknown>;
    if (isPlainObject(dlg.nodes)) {
      rawNodes = dlg.nodes;
    } else {
      rawNodes = {};
      fidelity.push({
        level: 'approximated', domain: 'dialogues', severity: 'warning',
        entityId: dlgId, fieldPath: 'nodes',
        message: `Dialogue '${dlgId}' missing nodes map — defaulted to empty object.`,
        reason: 'missing-dialogue-nodes-defaulted',
      });
    }

    for (const [nodeId, rawNode] of Object.entries(rawNodes)) {
      if (!isPlainObject(rawNode)) {
        fidelity.push({
          level: 'dropped', domain: 'dialogues', severity: 'warning',
          entityId: dlgId, fieldPath: `nodes.${nodeId}`,
          message: `Dialogue '${dlgId}' node '${nodeId}' is not an object — dropped on import.`,
          reason: 'malformed-entry-dropped',
        });
        continue;
      }

      // Engine text may be string or TextBlock[] — normalize to string
      const isTextBlock = Array.isArray(rawNode.text);
      if (isTextBlock) hasTextBlock = true;

      const text = isTextBlock
        ? (rawNode.text as Array<{ text?: string }>).filter((b) => b && typeof b.text === 'string').map((b) => b.text).join(' ')
        : String(rawNode.text ?? '');

      const choices = Array.isArray(rawNode.choices)
        ? rawNode.choices
            .filter(isPlainObject)
            .map((ch) => ({
              id: typeof ch.id === 'string' ? ch.id : String(ch.id ?? ''),
              text: typeof ch.text === 'string' ? ch.text : String(ch.text ?? ''),
              nextNodeId: typeof ch.nextNodeId === 'string' ? ch.nextNodeId : String(ch.nextNodeId ?? ''),
              condition: isPlainObject(ch.condition)
                ? {
                    type: typeof ch.condition.type === 'string' ? ch.condition.type : String(ch.condition.type ?? ''),
                    params: isPlainObject(ch.condition.params)
                      ? { ...(ch.condition.params as Record<string, string | number | boolean>) }
                      : {},
                  }
                : undefined,
              effects: Array.isArray(ch.effects)
                ? ch.effects.filter(isPlainObject).map((e) => ({
                    type: typeof e.type === 'string' ? e.type : String(e.type ?? ''),
                    target: (typeof e.target === 'string' ? e.target : undefined) as 'actor' | 'target' | 'zone' | undefined,
                    params: isPlainObject(e.params) ? { ...(e.params as Record<string, string | number | boolean>) } : {},
                  }))
                : undefined,
            }))
        : undefined;

      const effects = Array.isArray(rawNode.effects)
        ? rawNode.effects.filter(isPlainObject).map((e) => ({
            type: typeof e.type === 'string' ? e.type : String(e.type ?? ''),
            target: (typeof e.target === 'string' ? e.target : undefined) as 'actor' | 'target' | 'zone' | undefined,
            params: isPlainObject(e.params) ? { ...(e.params as Record<string, string | number | boolean>) } : {},
          }))
        : undefined;

      nodes[nodeId] = {
        id: typeof rawNode.id === 'string' ? rawNode.id : nodeId,
        // Engine 4.0 made DialogueNode.speaker optional (narration). World Forge's schema
        // needs a string, so a missing speaker imports as ''. On re-export, convert-dialogues.ts
        // fills '' from the dialogue's single listed speaker or refuses it.
        speaker: typeof rawNode.speaker === 'string' ? rawNode.speaker : '',
        text,
        nextNodeId: typeof rawNode.nextNodeId === 'string' ? rawNode.nextNodeId : undefined,
        choices,
        effects,
      };
    }

    if (hasTextBlock) {
      fidelity.push({
        level: 'approximated', domain: 'dialogues', severity: 'info',
        entityId: dlgId, fieldPath: 'nodes.*.text',
        message: `Dialogue '${dlgId}' TextBlock arrays normalized to plain strings`,
        reason: 'textblock-to-string',
      });
    }

    let speakers: string[];
    if (Array.isArray(dlg.speakers)) {
      speakers = dlg.speakers.filter((s): s is string => typeof s === 'string');
    } else {
      speakers = [];
      fidelity.push({
        level: 'approximated', domain: 'dialogues', severity: 'warning',
        entityId: dlgId, fieldPath: 'speakers',
        message: `Dialogue '${dlgId}' missing speakers array — defaulted to empty array.`,
        reason: 'missing-dialogue-speakers-defaulted',
      });
    }

    dialogues.push({
      id: dlgId,
      speakers,
      entryNodeId: typeof dlg.entryNodeId === 'string' ? dlg.entryNodeId : '',
      nodes,
    });
  }

  return { dialogues, fidelity };
}
