// file-load.ts — helpers for JSON file upload bounds and inline asset data: URLs.

/** F-bafc18ff: maximum JSON upload size (25 MB) before synchronous main-thread JSON.parse. */
export const MAX_JSON_UPLOAD_BYTES = 25 * 1024 * 1024;

/** F-bafc18ff: warn at 256 KB and reject > 1 MB inline data: URLs that threaten the 4.5 MB localStorage auto-save cap. */
export const WARN_INLINE_DATA_URL_BYTES = 256 * 1024;
export const MAX_INLINE_DATA_URL_BYTES = 1024 * 1024;

/**
 * F-5c713675: always clear the file input so choosing the same .json again
 * fires onChange (the natural "revert from disk" path after accidental edits).
 */
export function resetFileInput(input: { value: string } | null | undefined): void {
  if (input) input.value = '';
}

/**
 * F-bafc18ff: check JSON file size before FileReader.readAsText so multi-50MB
 * picks cannot freeze or OOM-crash the browser tab while unsaved edits exist.
 * Returns null when within limit, or an actionable user-facing error message.
 */
export function validateJsonUploadFile(
  file: { name: string; size: number },
  maxBytes: number = MAX_JSON_UPLOAD_BYTES,
): string | null {
  if (!Number.isFinite(file.size) || file.size < 0) {
    return `Could not determine size of "${file.name}".`;
  }
  if (file.size > maxBytes) {
    const fileMb = (file.size / (1024 * 1024)).toFixed(1);
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    return `File "${file.name}" is too large (${fileMb} MB). Maximum supported JSON file size is ${limitMb} MB.`;
  }
  return null;
}

export type InlineAssetPathCheck =
  | { ok: true; warning?: string }
  | { ok: false; error: string };

/**
 * F-bafc18ff: validate inline `data:` URLs entered in AssetPanel / PropPalette
 * before committing multi-MB strings into project JSON and overflowing localStorage.
 */
export function checkInlineAssetPath(
  value: string,
  warnBytes: number = WARN_INLINE_DATA_URL_BYTES,
  maxBytes: number = MAX_INLINE_DATA_URL_BYTES,
): InlineAssetPathCheck {
  const trimmed = value.trim();
  if (!/^data:/i.test(trimmed)) return { ok: true };
  const bytes = trimmed.length;
  if (bytes > maxBytes) {
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `Inline data: URL is too large (${mb} MB > ${limitMb} MB limit) and would exceed browser localStorage quota. Reference an external file path instead.`,
    };
  }
  if (bytes > warnBytes) {
    const kb = Math.round(bytes / 1024);
    return {
      ok: true,
      warning: `Large inline data: URL (${kb} KB) may push the project toward the 4.5 MB auto-save limit. Prefer an external file path.`,
    };
  }
  return { ok: true };
}

export type UploadedJsonEnvelopeKind =
  | 'not-an-object'
  | 'unknown'
  | 'starter-kit'
  | 'unreal-export-pack'
  | 'godot-export-pack'
  | 'project-bundle'
  | 'ai-rpg-pack'
  | 'world-project';

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Keys strongly indicative of unrelated non-World-Forge JSON manifests (e.g. package.json, tsconfig.json). */
const FOREIGN_MANIFEST_KEYS = [
  'scripts', 'dependencies', 'devDependencies', 'peerDependencies',
  'compilerOptions', 'workspaces', 'packageManager', 'browserslist',
] as const;

/**
 * F-e08accdc: positive format-discriminant check for WorldProject JSON objects.
 *
 * Accepts:
 * - Any plain object with a `zones` array (all real v4/v5 WorldProjects, samples, kits, templates).
 * - Any plain object with a plausible `map` object (gridWidth/gridHeight/tileSize/id/name).
 * - Legacy pre-zones WorldProject stubs carrying both non-empty string `id` AND non-empty string `name`
 *   without foreign manifest keys (`scripts`, `dependencies`, `compilerOptions`, etc.).
 *
 * Rejects `{}` and unrelated JSON such as `package.json` or `tsconfig.json`.
 */
export function hasWorldProjectEvidence(data: unknown): data is Record<string, unknown> {
  if (!isPlainObj(data)) return false;

  if (Array.isArray(data.zones)) return true;

  if (isPlainObj(data.map)) {
    const m = data.map;
    if (
      'gridWidth' in m ||
      'gridHeight' in m ||
      'tileSize' in m ||
      typeof m.id === 'string' ||
      typeof m.name === 'string'
    ) {
      return true;
    }
  }

  const hasNonEmptyId = typeof data.id === 'string' && data.id.trim().length > 0;
  const hasNonEmptyName = typeof data.name === 'string' && data.name.trim().length > 0;
  if (hasNonEmptyId && hasNonEmptyName) {
    const looksLikeForeignManifest = FOREIGN_MANIFEST_KEYS.some((k) => k in data);
    if (!looksLikeForeignManifest) return true;
  }

  return false;
}

/**
 * F-2af64456 / F-e08accdc: classify parsed JSON at the Load / Import file-upload
 * boundary so Starter Kits (.wfkit.json), one-way UE5/Godot export packs, AI RPG
 * content packs, ProjectBundles (.wfproject.json), and unrelated JSON ({},
 * package.json, tsconfig.json) are never misloaded as empty 0-zone projects.
 * Leaves bare legacy `{ id, name }` objects classified as `'world-project'` so
 * `normalizeProjectShape` / `loadProject` backward-compat guarantees remain intact.
 */
export function classifyUploadedJsonEnvelope(
  data: unknown,
  fileName?: string,
): UploadedJsonEnvelopeKind {
  if (!isPlainObj(data)) return 'not-an-object';
  const lowerName = (fileName ?? '').trim().toLowerCase();

  // 1. Starter Kit (.wfkit.json): carries bundleVersion + modes/presetRefs/guideHints
  if (
    ('bundleVersion' in data && (
      Array.isArray(data.modes) ||
      'presetRefs' in data ||
      'guideHints' in data ||
      'speedPanelPresets' in data
    )) ||
    (lowerName.endsWith('.wfkit.json') && 'project' in data)
  ) {
    return 'starter-kit';
  }

  // 2. Unreal Engine 5 export pack (*-unreal-pack.json or raw PascalCase UE5 ContentPack)
  const settings = isPlainObj(data.exportSettings) ? data.exportSettings : null;
  const innerPack = isPlainObj(data.contentPack) ? data.contentPack : null;
  if (
    (settings && ('tileSizeCm' in settings || 'blueprintPathPrefix' in settings)) ||
    (innerPack && isPlainObj(innerPack.Meta) && Array.isArray(innerPack.Zones)) ||
    (isPlainObj(data.Meta) && Array.isArray(data.Zones) && !('zones' in data))
  ) {
    return 'unreal-export-pack';
  }

  // 3. Godot 4 export pack (*-godot-pack.json or raw Godot ContentPack)
  if (
    (settings && ('entityScenePrefix' in settings || 'transitionScenePrefix' in settings || 'includeWorldTscn' in settings)) ||
    (innerPack && (
      'worldSceneTscn' in innerPack ||
      'assetBindingMode' in innerPack ||
      (isPlainObj(innerPack.entities) && 'byZone' in innerPack.entities)
    )) ||
    'worldSceneTscn' in data ||
    (isPlainObj(data.entities) && 'byZone' in data.entities && Array.isArray(data.zones))
  ) {
    return 'godot-export-pack';
  }

  // 4. ProjectBundle (.wfproject.json): bundleVersion + project (kit already ruled out)
  if ('bundleVersion' in data && 'project' in data) {
    return 'project-bundle';
  }

  // 5. AI RPG Engine export pack / standalone ContentPack
  if (
    'contentPack' in data ||
    ('packMeta' in data && 'manifest' in data) ||
    (Array.isArray(data.entities) && Array.isArray(data.zones) && !('entityPlacements' in data))
  ) {
    return 'ai-rpg-pack';
  }

  // 6. Require positive WorldProject format evidence rather than blindly accepting {} or package.json
  if (hasWorldProjectEvidence(data)) {
    return 'world-project';
  }

  return 'unknown';
}

/** Actionable guidance message when Load receives a non-WorldProject JSON envelope. */
export function getLoadEnvelopeGuidanceError(kind: UploadedJsonEnvelopeKind): string | null {
  switch (kind) {
    case 'starter-kit':
      return 'This file is a Starter Kit (.wfkit.json). Open New \u2192 Starter Kits \u2192 Import Kit to install it.';
    case 'unreal-export-pack':
      return 'Unreal Engine 5 export packs (*-unreal-pack.json) are one-way engine outputs and cannot be reopened in World Forge. Open your original .json or .wfproject.json project file instead.';
    case 'godot-export-pack':
      return 'Godot 4 export packs (*-godot-pack.json) are one-way engine outputs and cannot be reopened in World Forge. Open your original .json or .wfproject.json project file instead.';
    case 'ai-rpg-pack':
      return 'This file is an exported AI RPG Engine pack, not a raw World Forge project. Click Import in the top bar to reconstruct it with a fidelity report.';
    case 'unknown':
      return 'This JSON file does not look like a World Forge project (missing zones, map, or project identity). Open a .json or .wfproject.json World Forge project file instead.';
    default:
      return null;
  }
}

/** Read raw `localStorage['wf-autosave']` payload for emergency rescue download after a failed crash recovery. */
export function readRawAutoSaveForRescue(storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem('wf-autosave');
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}
