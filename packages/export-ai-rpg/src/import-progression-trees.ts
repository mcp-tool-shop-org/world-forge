// import-progression-trees.ts — engine ProgressionTreeDefinition[] → schema format

import type { ProgressionTreeDefinition } from '@world-forge/schema';
import type { ProgressionTreeDefinition as EngineTree } from '@ai-rpg-engine/content-schema';
import type { FidelityEntry } from './fidelity.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function importProgressionTrees(
  engineTrees: EngineTree[],
): { trees: ProgressionTreeDefinition[]; fidelity: FidelityEntry[] } {
  const fidelity: FidelityEntry[] = [];
  if (!Array.isArray(engineTrees) || engineTrees.length === 0) {
    return { trees: [], fidelity };
  }

  const trees: ProgressionTreeDefinition[] = [];
  for (let i = 0; i < engineTrees.length; i++) {
    const tree = engineTrees[i];
    if (!isPlainObject(tree)) {
      fidelity.push({
        level: 'dropped', domain: 'progression', severity: 'warning',
        fieldPath: `progressionTrees[${i}]`,
        message: `Malformed non-object entry at progressionTrees[${i}] dropped on import.`,
        reason: 'malformed-entry-dropped',
      });
      continue;
    }

    const treeId = typeof tree.id === 'string' ? tree.id : tree.id !== undefined && tree.id !== null ? String(tree.id) : '';
    const treeName = typeof tree.name === 'string' ? tree.name : tree.name !== undefined && tree.name !== null ? String(tree.name) : treeId;
    const currency = typeof tree.currency === 'string' ? tree.currency : '';

    let rawNodes: unknown[];
    if (Array.isArray(tree.nodes)) {
      rawNodes = tree.nodes;
    } else {
      rawNodes = [];
      fidelity.push({
        level: 'approximated', domain: 'progression', severity: 'warning',
        entityId: treeId, fieldPath: 'nodes',
        message: `Progression tree '${treeId}' missing nodes array — defaulted to empty array.`,
        reason: 'missing-tree-nodes-defaulted',
      });
    }

    const nodes: ProgressionTreeDefinition['nodes'] = [];
    for (let ni = 0; ni < rawNodes.length; ni++) {
      const node = rawNodes[ni];
      if (!isPlainObject(node)) {
        fidelity.push({
          level: 'dropped', domain: 'progression', severity: 'warning',
          entityId: treeId, fieldPath: `nodes[${ni}]`,
          message: `Progression tree '${treeId}' node at nodes[${ni}] is not an object — dropped on import.`,
          reason: 'malformed-entry-dropped',
        });
        continue;
      }

      const nodeId = typeof node.id === 'string' ? node.id : node.id !== undefined && node.id !== null ? String(node.id) : '';
      let rawEffects: unknown[];
      if (Array.isArray(node.effects)) {
        rawEffects = node.effects;
      } else {
        rawEffects = [];
        fidelity.push({
          level: 'approximated', domain: 'progression', severity: 'warning',
          entityId: treeId, fieldPath: `nodes.${nodeId || ni}.effects`,
          message: `Progression tree '${treeId}' node '${nodeId || ni}' missing effects array — defaulted to empty array.`,
          reason: 'missing-node-effects-defaulted',
        });
      }

      const effects: ProgressionTreeDefinition['nodes'][number]['effects'] = [];
      for (let ei = 0; ei < rawEffects.length; ei++) {
        const ef = rawEffects[ei];
        if (!isPlainObject(ef)) {
          fidelity.push({
            level: 'dropped', domain: 'progression', severity: 'warning',
            entityId: treeId, fieldPath: `nodes.${nodeId || ni}.effects[${ei}]`,
            message: `Progression tree '${treeId}' node '${nodeId || ni}' effect at effects[${ei}] is not an object — dropped on import.`,
            reason: 'malformed-entry-dropped',
          });
          continue;
        }
        effects.push({
          type: typeof ef.type === 'string' ? ef.type : String(ef.type ?? ''),
          target: (typeof ef.target === 'string' ? ef.target : undefined) as ProgressionTreeDefinition['nodes'][number]['effects'][number]['target'],
          params: isPlainObject(ef.params) ? { ...(ef.params as Record<string, string | number | boolean>) } : {},
        });
      }

      nodes.push({
        id: nodeId,
        name: typeof node.name === 'string' ? node.name : nodeId,
        description: typeof node.description === 'string' ? node.description : '',
        cost: typeof node.cost === 'number' && Number.isFinite(node.cost) ? node.cost : 0,
        requires: Array.isArray(node.requires) ? node.requires.filter((r): r is string => typeof r === 'string') : [],
        effects,
      });
    }

    trees.push({
      id: treeId,
      name: treeName,
      currency,
      nodes,
    });
  }

  return { trees, fidelity };
}
