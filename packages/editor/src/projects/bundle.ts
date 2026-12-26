// bundle.ts — Project bundle serialization for portable export/import
// Delegates canonical wire-envelope types and codecs to @world-forge/schema
// while preserving 100% backward-compatible @world-forge/editor exports.

import type { ProjectBundleDependencyReport } from '@world-forge/schema';

export {
  PROJECT_BUNDLE_VERSION,
  PROJECT_BUNDLE_FORMAT_TAG,
  serializeProject,
  parseProjectBundle,
  migrateBundle,
  projectFilename,
  prepareProjectImport,
  extractDependencies,
} from '@world-forge/schema';

export type {
  ProjectBundleSummary,
  ProjectBundleDependencies,
  ProjectBundle,
  SerializeProjectOptions,
  ParseProjectResult,
  ParseProjectError,
  ImportProjectResult,
  ProjectBundleDependencyReport,
} from '@world-forge/schema';

/** Kit provenance + asset pack listing for display (backward-compatible alias). */
export type DependencyReport = ProjectBundleDependencyReport;
