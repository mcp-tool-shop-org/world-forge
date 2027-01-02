// @world-forge/export-ai-rpg — engine export pipeline

export { convertZones } from './convert-zones.js';
export { convertDistricts } from './convert-districts.js';
export type { ExportedDistrict, ExportedDistrictEconomy } from './convert-districts.js';
export { convertFactions } from './convert-factions.js';
export type { ExportedFactionRecord } from './convert-factions.js';
export { convertEntities, ENGINE_AI_PROFILES, UNRESOLVED_FACTION_TAG_PREFIX } from './convert-entities.js';
export type { EngineAiProfile } from './convert-entities.js';
export { convertPlacements } from './convert-placements.js';
export type { ExportedPlacement } from './convert-placements.js';
export { convertItems } from './convert-items.js';
export { convertItemPlacements } from './convert-item-placements.js';
export type { ExportedItemPlacement } from './convert-item-placements.js';
export { convertConnections } from './convert-connections.js';
export type { ExportedConnection } from './convert-connections.js';
export { convertSpawnPoints } from './convert-spawn-points.js';
export type { ExportedSpawnPoint } from './convert-spawn-points.js';
export { convertDialogues } from './convert-dialogues.js';
export { convertPlayerTemplate } from './convert-player-template.js';
export type { ExportedPlayerTemplate } from './convert-player-template.js';
export { convertBuildCatalog } from './convert-build-catalog.js';
export type { ExportedBuildCatalog } from './convert-build-catalog.js';
export { convertProgressionTrees } from './convert-progression-trees.js';
export { convertManifest, convertPackMeta, OPTIONAL_EQUIPMENT_MODULE } from './convert-pack.js';
export type { ConvertManifestOptions } from './convert-pack.js';
export { exportToEngine, collectAssetBindings, checkAiRpgExportReadiness, splitExportFailureErrors } from './export.js';
export type {
  AiRpgReadinessCheck,
  ContentPack,
  ExportResult,
  ExportError,
  AssetBindingMap,
  ExportProfile,
  ExportOptions,
  ExportDebugBlock,
} from './export.js';
export { importProject, importFromContentPack, importFromExportResult, detectImportFormat } from './import.js';
export type { ImportResult, ImportError, ImportFormat } from './import.js';
export {
  importFromWorldForgePack,
  isWorldForgePackShape,
  WORLD_FORGE_PACK_FORMAT,
  SUPPORTED_WORLD_FORGE_PACK_VERSION,
} from './import-world-forge-pack.js';
export type { WorldForgePackV1_1 } from './import-world-forge-pack.js';
export { summarizeFidelity, buildFidelityReport } from './fidelity.js';
export type { FidelityLevel, FidelitySeverity, FidelityDomain, FidelityEntry, DomainSummary, FidelitySummary, FidelityReport } from './fidelity.js';
export {
  AI_RPG_ENCOUNTER_ANCHOR_TYPES,
  AI_RPG_ENCOUNTER_TYPE_MAP,
  AI_RPG_DROPPED_ENCOUNTER_TYPES,
  isAiRpgEncounterAnchorType,
  listAiRpgEncounterAdjustments,
  listAiRpgEncounterBlockers,
  convertEncounterAnchors,
} from './encounter-types.js';
export type {
  AiRpgEncounterAnchorType,
  AiRpgEncounterAdjustment,
  AiRpgEncounterBlocker,
} from './encounter-types.js';
export { listAiRpgDialogueSpeakerBlockers } from './convert-dialogues.js';
export type { AiRpgDialogueSpeakerBlocker } from './convert-dialogues.js';
export {
  ENGINE_CAPABILITIES,
  LEGACY_ENGINE_CAPABILITIES_4_0,
  isMappingPreservedByEngine,
  SEMANTIC_MAPPING_IDS,
  SEMANTIC_POLICY_TIERS,
  SEMANTIC_POLICY_PRESETS,
  isSemanticMappingId,
  isSemanticPolicyTier,
  isSemanticPolicyPreset,
  resolveSemanticPolicy,
  resolveMappingAction,
  evaluateSemanticPolicy,
  summarizePolicyVerdicts,
} from './semantic-policy.js';
export type {
  EngineCapabilities,
  SemanticPolicyTier,
  SemanticPolicyPreset,
  SemanticPolicyMode,
  SemanticMappingId,
  SemanticPolicyConfig,
  SemanticPolicyInput,
  SemanticPolicyAction,
  ResolvedSemanticPolicy,
  SemanticPolicyVerdict,
  SemanticPolicyBlocker,
  SemanticPolicySummary,
  SemanticPolicyEvaluation,
} from './semantic-policy.js';
