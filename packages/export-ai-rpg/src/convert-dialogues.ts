// convert-dialogues.ts — WorldProject dialogues → engine DialogueDefinition[]

import type { WorldProject } from '@world-forge/schema';
import type { DialogueDefinition } from '@ai-rpg-engine/content-schema';
import { sortRecord } from './json-clone.js';

export interface AiRpgDialogueSpeakerBlocker {
  dialogueId: string;
  nodeId?: string;
  speaker: string;
  carrierEntityId?: string;
  message: string;
}

const MAX_PREVIEW_ENTITY_IDS = 5;

interface EntityIdRecord {
  entityId: string;
  name?: string;
}

function collectDialoguePlacements(
  placements: WorldProject['entityPlacements'] | undefined,
): {
  exportedEntityIds: Set<string>;
  entityRecords: EntityIdRecord[];
  carriersByDialogueId: Map<string, string[]>;
} {
  const exportedEntityIds = new Set<string>();
  const recordsById = new Map<string, EntityIdRecord>();
  const carriersByDialogueId = new Map<string, string[]>();
  const list = Array.isArray(placements) ? placements : [];
  for (const ep of list) {
    const hasEntityId = typeof ep?.entityId === 'string' && ep.entityId.length > 0;
    if (hasEntityId) {
      exportedEntityIds.add(ep.entityId);
      const cleanName = typeof ep.name === 'string' && ep.name.trim().length > 0 ? ep.name.trim() : undefined;
      const existingRec = recordsById.get(ep.entityId);
      if (!existingRec) {
        recordsById.set(ep.entityId, { entityId: ep.entityId, name: cleanName });
      } else if (!existingRec.name && cleanName) {
        existingRec.name = cleanName;
      }
    }
    if (typeof ep?.dialogueId === 'string' && ep.dialogueId.length > 0) {
      const carrierId = hasEntityId ? ep.entityId : '(unknown)';
      const existing = carriersByDialogueId.get(ep.dialogueId);
      if (existing) {
        if (!existing.includes(carrierId)) existing.push(carrierId);
      } else {
        carriersByDialogueId.set(ep.dialogueId, [carrierId]);
      }
    }
  }
  return { exportedEntityIds, entityRecords: [...recordsById.values()], carriersByDialogueId };
}

function findSuggestedEntityRecord(
  speakerLabel: string,
  records: ReadonlyArray<EntityIdRecord>,
): EntityIdRecord | undefined {
  const needle = speakerLabel.trim().toLowerCase();
  if (!needle) return undefined;
  const stripArticle = (s: string) => s.replace(/^the\s+/i, '').trim().toLowerCase();
  const needleNoArticle = stripArticle(speakerLabel);

  for (const r of records) {
    if (r.entityId.toLowerCase() === needle) return r;
    if (r.name && r.name.toLowerCase() === needle) return r;
  }
  if (needleNoArticle.length >= 2) {
    for (const r of records) {
      if (r.name && stripArticle(r.name) === needleNoArticle) return r;
      const lowerId = r.entityId.toLowerCase();
      if (lowerId.endsWith(`-${needleNoArticle}`) || lowerId.endsWith(`_${needleNoArticle}`)) return r;
    }
  }
  return undefined;
}

function formatAvailableEntityIds(records: ReadonlyArray<EntityIdRecord>, speakerLabel: string): string {
  if (records.length === 0) {
    return `entityPlacements[] is currently empty — add an entity placement with entityId "${speakerLabel}" or update dialogues[].speakers.`;
  }
  const preview = records
    .slice(0, MAX_PREVIEW_ENTITY_IDS)
    .map((r) => `"${r.entityId}"`)
    .join(', ');
  const more = records.length > MAX_PREVIEW_ENTITY_IDS ? ` (+${records.length - MAX_PREVIEW_ENTITY_IDS} more)` : '';
  return `Available entityPlacements[].entityId values: ${preview}${more}.`;
}

/**
 * List unresolved `dialogues[].speakers` entries and empty node speakers (`speaker: ''`)
 * when a dialogue cannot safely inherit a single listed speaker on export (zero or multiple
 * listed speakers, or any entity carrying the dialogue whose `entityId` differs from it).
 * Refuse only — never guess, resolve by display name, or default.
 */
export function listAiRpgDialogueSpeakerBlockers(
  project: Pick<WorldProject, 'dialogues' | 'entityPlacements'>,
): AiRpgDialogueSpeakerBlocker[] {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    return [];
  }
  const { exportedEntityIds, entityRecords, carriersByDialogueId } = collectDialoguePlacements(project.entityPlacements);

  const dialogues = Array.isArray(project.dialogues) ? project.dialogues : [];
  const blockers: AiRpgDialogueSpeakerBlocker[] = [];
  for (const dlg of dialogues) {
    const dialogueId = typeof dlg?.id === 'string' && dlg.id.length > 0 ? dlg.id : '(unknown)';
    const speakers = Array.isArray(dlg?.speakers) ? dlg.speakers : [];
    for (const speaker of speakers) {
      if (typeof speaker !== 'string' || !exportedEntityIds.has(speaker)) {
        const speakerLabel = typeof speaker === 'string' ? speaker : String(speaker);
        const isNarrator = typeof speaker === 'string' && speaker.trim().toLowerCase() === 'narrator';
        const suggested = !isNarrator && typeof speaker === 'string'
          ? findSuggestedEntityRecord(speaker, entityRecords)
          : undefined;
        let hint: string;
        if (isNarrator) {
          hint = `"narrator" is valid on individual narration nodes (dialogues["${dialogueId}"].nodes.<nodeId>.speaker = "narrator"), not in dialogues["${dialogueId}"].speakers unless an entity placement uses entityId "narrator". ${formatAvailableEntityIds(entityRecords, speakerLabel)}`;
        } else if (suggested) {
          const nameNote = suggested.name ? ` (name "${suggested.name}")` : '';
          hint = `Did you mean entityId "${suggested.entityId}"${nameNote}? ${formatAvailableEntityIds(entityRecords, speakerLabel)}`;
        } else {
          hint = formatAvailableEntityIds(entityRecords, speakerLabel);
        }
        blockers.push({
          dialogueId,
          speaker: speakerLabel,
          message: `Dialogue "${dialogueId}" references unresolved speaker "${speakerLabel}" — no match in entityPlacements[].entityId. ${hint}`,
        });
      }
    }

    if (dlg?.nodes && typeof dlg.nodes === 'object' && !Array.isArray(dlg.nodes)) {
      if (speakers.length !== 1) {
        const listedPreview = speakers
          .slice(0, MAX_PREVIEW_ENTITY_IDS)
          .map((s) => `"${String(s)}"`)
          .join(', ');
        const listedMore =
          speakers.length > MAX_PREVIEW_ENTITY_IDS ? ` (+${speakers.length - MAX_PREVIEW_ENTITY_IDS} more)` : '';
        const reasonAndFix =
          speakers.length === 0
            ? `no speaker is listed on dialogues["${dialogueId}"].speakers. Set dialogues["${dialogueId}"].nodes.<nodeId>.speaker explicitly (e.g. an entityPlacements[].entityId or "narrator" for narration), or list the speaking entityId in dialogues["${dialogueId}"].speakers`
            : `${speakers.length} speakers are listed on dialogues["${dialogueId}"].speakers (${listedPreview}${listedMore}). Set dialogues["${dialogueId}"].nodes.<nodeId>.speaker explicitly (e.g. ${listedPreview}, or "narrator" for narration)`;
        for (const [nodeId, node] of Object.entries(dlg.nodes)) {
          if (node?.speaker === '') {
            const nodeFix = reasonAndFix.replace('.nodes.<nodeId>.speaker', `.nodes["${nodeId}"].speaker`);
            blockers.push({
              dialogueId,
              nodeId,
              speaker: '',
              message: `Dialogue "${dialogueId}" node "${nodeId}" has an empty speaker and ${nodeFix}.`,
            });
          }
        }
      } else {
        const listedSpeaker = speakers[0];
        const carriers = carriersByDialogueId.get(dialogueId) ?? [];
        const mismatchedCarriers = carriers.filter((entityId) => entityId !== listedSpeaker);
        if (mismatchedCarriers.length > 0) {
          for (const [nodeId, node] of Object.entries(dlg.nodes)) {
            if (node?.speaker === '') {
              for (const carrierEntityId of mismatchedCarriers) {
                blockers.push({
                  dialogueId,
                  nodeId,
                  speaker: '',
                  carrierEntityId,
                  message: `Dialogue "${dialogueId}" node "${nodeId}" has an empty speaker, but entity "${carrierEntityId}" carries it instead of listed speaker "${listedSpeaker}". Set dialogues["${dialogueId}"].nodes["${nodeId}"].speaker explicitly (e.g. "${carrierEntityId}", "${listedSpeaker}", or "narrator"), or align dialogues["${dialogueId}"].speakers and entityPlacements[].dialogueId to the same entityId.`,
                });
              }
            }
          }
        }
      }
    }
  }
  return blockers;
}

/**
 * Convert project dialogues → engine `DialogueDefinition[]`.
 *
 * **Precondition:** `validateProject(project).valid === true`. Converters do
 * not guard against missing nested properties and will throw if input is
 * malformed. (AIR-B-006)
 */
export function convertDialogues(project: WorldProject): DialogueDefinition[] {
  const { carriersByDialogueId } = collectDialoguePlacements(project.entityPlacements);
  return project.dialogues.map((dlg) => {
    const carriers = carriersByDialogueId.get(dlg.id) ?? [];
    const fallbackSpeaker =
      dlg.speakers.length === 1 && carriers.every((entityId) => entityId === dlg.speakers[0])
        ? dlg.speakers[0]
        : undefined;
    const nodes: Record<string, DialogueDefinition['nodes'][string]> = {};

    for (const nodeId of Object.keys(dlg.nodes).sort()) {
      const node = dlg.nodes[nodeId];
      nodes[nodeId] = {
        id: node.id,
        speaker: node.speaker === '' && fallbackSpeaker !== undefined ? fallbackSpeaker : node.speaker,
        text: node.text,
        nextNodeId: node.nextNodeId,
        choices: node.choices?.map((ch) => ({
          id: ch.id,
          text: ch.text,
          nextNodeId: ch.nextNodeId,
          condition: ch.condition
            ? { type: ch.condition.type, params: sortRecord(ch.condition.params ?? {}) }
            : undefined,
          effects: ch.effects?.map((e) => ({
            type: e.type,
            target: e.target,
            params: sortRecord(e.params ?? {}),
          })),
        })),
        effects: node.effects?.map((e) => ({
          type: e.type,
          target: e.target,
          params: sortRecord(e.params ?? {}),
        })),
      };
    }

    return {
      id: dlg.id,
      speakers: [...dlg.speakers],
      entryNodeId: dlg.entryNodeId,
      nodes,
    };
  });
}
