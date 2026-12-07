// import-modal-helpers.ts — ImportModal validation-gate extracted for tests
// (no jsdom; this package's vitest environment defaults to 'node').
//
// F-f6081e61: prepareProjectImport returns real isValid/validationErrors, but
// ImportModal never read either field — a schema-invalid WorldProject whose
// envelope parsed was loadable in one click. Mirror ImportKitModal: errors
// block Import; parse/validation warnings stay a separate, non-blocking list.

import type { ImportProjectResult } from '../projects/index.js';
import { classifyUploadedJsonEnvelope } from '../file-load.js';

/**
 * F-2af64456: reject Starter Kits (.wfkit.json) and one-way UE5/Godot export packs
 * with explicit guidance in ImportModal before `detectImportFormat` misclassifies a
 * kit as a `project-bundle` or `importProject` fails with cryptic AI RPG schema errors.
 */
export function detectUnsupportedImportEnvelope(data: unknown, fileName?: string): string | null {
  const kind = classifyUploadedJsonEnvelope(data, fileName);
  switch (kind) {
    case 'starter-kit':
      return 'This file is a Starter Kit (.wfkit.json). Open New \u2192 Starter Kits \u2192 Import Kit to install it.';
    case 'unreal-export-pack':
      return 'Unreal Engine 5 export packs (*-unreal-pack.json) are one-way engine outputs and cannot be imported back into World Forge. Open your original .json or .wfproject.json project file instead.';
    case 'godot-export-pack':
      return 'Godot 4 export packs (*-godot-pack.json) are one-way engine outputs and cannot be imported back into World Forge. Open your original .json or .wfproject.json project file instead.';
    default:
      return null;
  }
}

/** JSON.parse failure message. SyntaxError.message names the token/position. */
export function jsonFileParseError(err: unknown, fileName?: string): string {
  const detail = err instanceof SyntaxError ? err.message : 'Invalid JSON file';
  return fileName ? `${fileName}: ${detail}` : detail;
}

/** Import is enabled for a standard ImportResult, or a *valid* project bundle. */
export function canConfirmImport(args: {
  result: unknown | null;
  bundleResult: { isValid: boolean } | null;
}): boolean {
  if (args.bundleResult) return args.bundleResult.isValid;
  return args.result != null;
}

/**
 * Load a project-bundle import. Returns false (and does not call loadProject)
 * when the bundle is missing or schema-invalid.
 */
export function applyBundleImport<T>(
  bundleResult: { isValid: boolean; project: T } | null,
  loadProject: (project: T) => void,
): boolean {
  if (!bundleResult || !bundleResult.isValid) return false;
  loadProject(bundleResult.project);
  return true;
}

/** Parse warnings stay separate from validation errors; drop warning dupes of errors. */
export function distinctBundleWarnings(bundle: ImportProjectResult): {
  parseWarnings: string[];
  validationWarnings: string[];
} {
  const errorSet = new Set(bundle.validationErrors);
  return {
    parseWarnings: bundle.parseWarnings,
    validationWarnings: bundle.validationWarnings.filter((w) => !errorSet.has(w)),
  };
}

export interface SafeDependencyReport {
  kitRef?: { name: string; source?: string };
  assetPacks: Array<{ id: string; label: string }>;
}

/**
 * F-67ac3bf9: extractDependencies maps bundle.project.assetPacks with no
 * fallback. A truncated-but-ok bundle throws while painting the preview and
 * unmounts the modal. Never let a dependency report crash the import UI.
 */
export function safeExtractDependencies(
  extract: (bundle: ImportProjectResult['bundle']) => SafeDependencyReport,
  bundle: ImportProjectResult['bundle'] | null | undefined,
): SafeDependencyReport | null {
  if (!bundle) return null;
  try {
    const deps = extract(bundle);
    const rawPacks = Array.isArray(deps?.assetPacks) ? deps.assetPacks : [];
    const assetPacks = rawPacks.filter(
      (p): p is { id: string; label: string } =>
        Boolean(p && typeof p === 'object' && typeof p.id === 'string' && typeof p.label === 'string'),
    );
    const rawKitRef = deps?.kitRef;
    const kitRef = rawKitRef && typeof rawKitRef === 'object' && typeof rawKitRef.name === 'string' && rawKitRef.name
      ? {
          name: rawKitRef.name,
          source: typeof rawKitRef.source === 'string' ? rawKitRef.source : undefined,
        }
      : undefined;
    return { kitRef, assetPacks };
  } catch {
    return null;
  }
}
