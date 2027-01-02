// ai-rpg-encounter-compat.ts — Lightweight AI RPG encounter-type compatibility tables
// for the Speed Panel so Canvas / speed-panel-steps never statically pull the full
// `@world-forge/export-ai-rpg` runtime into the initial editor entry chunk (F-6ebabb6c).
// Parity with `@world-forge/export-ai-rpg` is pinned in wave-w11-editor-stage-d.test.ts.

import {
  AI_RPG_ENCOUNTER_ANCHOR_TYPES,
  isAiRpgEncounterAnchorType,
  type AiRpgEncounterAnchorType,
} from '@world-forge/schema';

export { AI_RPG_ENCOUNTER_ANCHOR_TYPES, isAiRpgEncounterAnchorType };
export type { AiRpgEncounterAnchorType };

/** World Forge encounter types translated to one of the four engine anchor types on AI RPG export. */
export const AI_RPG_ENCOUNTER_TYPE_MAP: Readonly<Record<string, AiRpgEncounterAnchorType>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, AiRpgEncounterAnchorType>, {
    boss: 'duel',
    beast: 'ambush',
    haunt: 'ambush',
    'caravan-raid': 'ambush',
    pirate: 'patrol',
    boarding: 'horde',
    brawl: 'horde',
  }),
);

/** World Forge encounter types intentionally omitted from exported AI RPG ContentPacks. */
export const AI_RPG_DROPPED_ENCOUNTER_TYPES: ReadonlySet<string> = new Set([
  'hazard',
  'discovery',
  'social',
  'puzzle',
]);
