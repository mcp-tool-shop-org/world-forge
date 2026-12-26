// workspace-store.ts — Pure in-memory bounded workspace store for `world-forge-mcp --workspace`
//
// Strictly pure in-memory (Hard Non-Goal 1):
//   - Zero filesystem reads/writes
//   - Zero child processes or shell execution
//   - Zero network access
//   - Zero background timers (deterministic lazy TTL/LRU eviction via injectable `now` clock)

import type { WorldProject } from '@world-forge/schema';
import { computeWorldRevision } from '@world-forge/schema';

/** Absolute upper ceiling on concurrent workspaces regardless of user configuration. */
export const HARD_MAX_WORKSPACES = 32;

export interface WorkspaceStoreLimits {
  /** Maximum concurrent active workspaces (default 16, hard max 32). */
  maxWorkspaces: number;
  /** Maximum serialized byte size of a single workspace project (default 10 MiB). */
  maxWorkspaceBytes: number;
  /** Maximum retained revision snapshots per workspace (default 25). */
  maxHistoryPerWorkspace: number;
  /** Maximum operations allowed in a single apply_world_operations call (default 100). */
  maxOpsPerBatch: number;
  /** Maximum retained in-memory export receipts per workspace (default 8). */
  maxRetainedExportsPerWorkspace: number;
  /** Maximum total retained export bytes across all workspaces (default 32 MiB). */
  maxRetainedExportBytes: number;
  /** Idle TTL in milliseconds before a workspace expires (default 30 minutes). */
  ttlMs: number;
}

export const DEFAULT_WORKSPACE_LIMITS: Readonly<WorkspaceStoreLimits> = Object.freeze({
  maxWorkspaces: 16,
  maxWorkspaceBytes: 10 * 1024 * 1024,
  maxHistoryPerWorkspace: 25,
  maxOpsPerBatch: 100,
  maxRetainedExportsPerWorkspace: 8,
  maxRetainedExportBytes: 32 * 1024 * 1024,
  ttlMs: 30 * 60 * 1000,
});

export interface WorkspaceStoreOptions {
  limits?: Partial<WorkspaceStoreLimits>;
  /** Injectable deterministic clock returning epoch milliseconds (defaults to `Date.now`). */
  now?: () => number;
  /**
   * When true (default), evict the least-recently-used active workspace when
   * `maxWorkspaces` is reached after sweeping expired workspaces.
   * When false, reject with `WORKSPACE_CAPACITY_EXCEEDED` while all slots are active.
   */
  evictLruOnCapacity?: boolean;
}

export interface WorkspaceRevisionEntry {
  revision: string;
  project: WorldProject;
  bytes: number;
  timestamp: number;
}

export interface RetainedExportRecord {
  exportId: string;
  workspaceId: string;
  revision: string;
  target: 'ai-rpg' | 'godot' | 'unreal';
  formatVersion: string;
  contentHash: string;
  fileNames: string[];
  fileManifest: Record<string, number>;
  totalBytes: number;
  artifactSummary: Record<string, unknown>;
  warnings: string[];
  files: Record<string, string>;
  createdAt: number;
}

export interface WorkspaceRecord {
  workspaceId: string;
  envelope: 'world-project' | 'project-bundle' | 'starter';
  bundleVersion?: number;
  createdAt: number;
  lastAccessedAt: number;
  expiresAt: number;
  baseProject: WorldProject;
  baseRevision: string;
  currentProject: WorldProject;
  currentRevision: string;
  bytes: number;
  history: WorkspaceRevisionEntry[];
  exports: RetainedExportRecord[];
}

export type WorkspaceErrorCode =
  | 'WORKSPACE_NOT_FOUND'
  | 'WORKSPACE_ALREADY_EXISTS'
  | 'WORKSPACE_CAPACITY_EXCEEDED'
  | 'EXPORT_SIZE_LIMIT_EXCEEDED';

export type WorkspaceResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: WorkspaceErrorCode; message: string; hint: string };

export interface OpenWorkspaceInput {
  workspaceId?: string;
  project: WorldProject;
  bytes: number;
  envelope: 'world-project' | 'project-bundle' | 'starter';
  bundleVersion?: number;
}

export interface StoreExportInput {
  workspaceId: string;
  revision: string;
  target: 'ai-rpg' | 'godot' | 'unreal';
  formatVersion: string;
  contentHash: string;
  fileNames: string[];
  fileManifest: Record<string, number>;
  totalBytes: number;
  artifactSummary: Record<string, unknown>;
  warnings: string[];
  files: Record<string, string>;
}

export interface CloseWorkspaceResult {
  workspaceId: string;
  closed: boolean;
  freedExports: number;
  freedBytes: number;
  activeWorkspaces: number;
}

function clampPositiveInt(value: number | undefined, fallback: number, max?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
    return fallback;
  }
  const floored = Math.floor(value);
  return max !== undefined ? Math.min(floored, max) : floored;
}

function deepCloneProject(project: WorldProject): WorldProject {
  return JSON.parse(JSON.stringify(project)) as WorldProject;
}

/**
 * Bounded, pure in-memory store for `--workspace` MCP sessions.
 * Enforces workspace count, per-workspace revision history ring, per-workspace
 * retained export count, global retained export bytes, and idle TTL with
 * deterministic LRU/TTL eviction.
 */
export class WorkspaceStore {
  readonly limits: Readonly<WorkspaceStoreLimits>;
  private readonly now: () => number;
  private readonly evictLruOnCapacity: boolean;
  private readonly workspaces = new Map<string, WorkspaceRecord>();
  private nextWorkspaceSeq = 1;
  private nextExportSeq = 1;
  private totalRetainedExportBytes = 0;

  constructor(options?: WorkspaceStoreOptions) {
    const raw = options?.limits;
    this.limits = Object.freeze({
      maxWorkspaces: clampPositiveInt(
        raw?.maxWorkspaces,
        DEFAULT_WORKSPACE_LIMITS.maxWorkspaces,
        HARD_MAX_WORKSPACES,
      ),
      maxWorkspaceBytes: clampPositiveInt(
        raw?.maxWorkspaceBytes,
        DEFAULT_WORKSPACE_LIMITS.maxWorkspaceBytes,
      ),
      maxHistoryPerWorkspace: clampPositiveInt(
        raw?.maxHistoryPerWorkspace,
        DEFAULT_WORKSPACE_LIMITS.maxHistoryPerWorkspace,
      ),
      maxOpsPerBatch: clampPositiveInt(
        raw?.maxOpsPerBatch,
        DEFAULT_WORKSPACE_LIMITS.maxOpsPerBatch,
      ),
      maxRetainedExportsPerWorkspace: clampPositiveInt(
        raw?.maxRetainedExportsPerWorkspace,
        DEFAULT_WORKSPACE_LIMITS.maxRetainedExportsPerWorkspace,
      ),
      maxRetainedExportBytes: clampPositiveInt(
        raw?.maxRetainedExportBytes,
        DEFAULT_WORKSPACE_LIMITS.maxRetainedExportBytes,
      ),
      ttlMs: clampPositiveInt(raw?.ttlMs, DEFAULT_WORKSPACE_LIMITS.ttlMs),
    });
    this.now = options?.now ?? (() => Date.now());
    this.evictLruOnCapacity = options?.evictLruOnCapacity ?? true;
  }

  /** Remove all expired workspaces and return their IDs. */
  sweepExpired(): string[] {
    const currentTime = this.now();
    const expired: string[] = [];
    for (const [id, ws] of this.workspaces) {
      if (currentTime >= ws.expiresAt) {
        expired.push(id);
      }
    }
    for (const id of expired) {
      this.evictWorkspaceInternal(id);
    }
    return expired;
  }

  private evictWorkspaceInternal(workspaceId: string): { freedExports: number; freedBytes: number } {
    const existing = this.workspaces.get(workspaceId);
    if (!existing) {
      return { freedExports: 0, freedBytes: 0 };
    }
    let exportBytes = 0;
    for (const exp of existing.exports) {
      exportBytes += exp.totalBytes;
    }
    this.totalRetainedExportBytes = Math.max(0, this.totalRetainedExportBytes - exportBytes);
    const freedExports = existing.exports.length;
    const freedBytes = existing.bytes + exportBytes;
    existing.history.length = 0;
    existing.exports.length = 0;
    this.workspaces.delete(workspaceId);
    return { freedExports, freedBytes };
  }

  private findLruWorkspaceId(): string | undefined {
    let oldestId: string | undefined;
    let oldestAccess = Infinity;
    for (const [id, ws] of this.workspaces) {
      if (ws.lastAccessedAt < oldestAccess) {
        oldestAccess = ws.lastAccessedAt;
        oldestId = id;
      }
    }
    return oldestId;
  }

  private evictOldestGlobalExport(): boolean {
    let targetWs: WorkspaceRecord | undefined;
    let targetIdx = -1;
    let oldestCreated = Infinity;

    for (const ws of this.workspaces.values()) {
      for (let i = 0; i < ws.exports.length; i += 1) {
        const exp = ws.exports[i];
        if (exp.createdAt < oldestCreated) {
          oldestCreated = exp.createdAt;
          targetWs = ws;
          targetIdx = i;
        }
      }
    }

    if (!targetWs || targetIdx < 0) {
      return false;
    }
    const [removed] = targetWs.exports.splice(targetIdx, 1);
    if (removed) {
      this.totalRetainedExportBytes = Math.max(0, this.totalRetainedExportBytes - removed.totalBytes);
      return true;
    }
    return false;
  }

  private generateWorkspaceId(): string {
    let candidate = `ws-${this.nextWorkspaceSeq}`;
    this.nextWorkspaceSeq += 1;
    while (this.workspaces.has(candidate)) {
      candidate = `ws-${this.nextWorkspaceSeq}`;
      this.nextWorkspaceSeq += 1;
    }
    return candidate;
  }

  private generateExportId(): string {
    const id = `exp-${this.nextExportSeq}`;
    this.nextExportSeq += 1;
    return id;
  }

  private touch(ws: WorkspaceRecord): void {
    const t = this.now();
    ws.lastAccessedAt = t;
    ws.expiresAt = t + this.limits.ttlMs;
  }

  /** Open a new bounded in-memory workspace. */
  open(input: OpenWorkspaceInput): WorkspaceResult<{ record: WorkspaceRecord; evictedWorkspaceIds: string[] }> {
    const evictedWorkspaceIds = this.sweepExpired();

    if (input.workspaceId !== undefined && this.workspaces.has(input.workspaceId)) {
      return {
        ok: false,
        code: 'WORKSPACE_ALREADY_EXISTS',
        message: `Workspace "${input.workspaceId}" is already open.`,
        hint: 'Pass a different workspaceId, omit workspaceId to auto-generate one, or call close_workspace first.',
      };
    }

    while (this.workspaces.size >= this.limits.maxWorkspaces) {
      if (!this.evictLruOnCapacity) {
        return {
          ok: false,
          code: 'WORKSPACE_CAPACITY_EXCEEDED',
          message: `Active workspace limit reached (${this.limits.maxWorkspaces}).`,
          hint: 'Call close_workspace on an existing workspace before opening a new one.',
        };
      }
      const lruId = this.findLruWorkspaceId();
      if (!lruId) break;
      this.evictWorkspaceInternal(lruId);
      evictedWorkspaceIds.push(lruId);
    }

    const workspaceId = input.workspaceId ?? this.generateWorkspaceId();
    const cloned = deepCloneProject(input.project);
    const revision = computeWorldRevision(cloned);
    const createdAt = this.now();
    const record: WorkspaceRecord = {
      workspaceId,
      envelope: input.envelope,
      ...(input.bundleVersion !== undefined ? { bundleVersion: input.bundleVersion } : {}),
      createdAt,
      lastAccessedAt: createdAt,
      expiresAt: createdAt + this.limits.ttlMs,
      baseProject: cloned,
      baseRevision: revision,
      currentProject: cloned,
      currentRevision: revision,
      bytes: input.bytes,
      history: [
        {
          revision,
          project: cloned,
          bytes: input.bytes,
          timestamp: createdAt,
        },
      ],
      exports: [],
    };
    this.workspaces.set(workspaceId, record);
    return { ok: true, value: { record, evictedWorkspaceIds } };
  }

  /** Retrieve an active workspace (updating its LRU access timestamp and TTL). */
  get(workspaceId: string): WorkspaceResult<WorkspaceRecord> {
    this.sweepExpired();
    const ws = this.workspaces.get(workspaceId);
    if (!ws) {
      return {
        ok: false,
        code: 'WORKSPACE_NOT_FOUND',
        message: `Workspace "${workspaceId}" was not found or has expired.`,
        hint: 'Call open_world to create a new workspace session and use the returned workspaceId.',
      };
    }
    this.touch(ws);
    return { ok: true, value: ws };
  }

  /** Commit a new revision onto an open workspace, bounded by `maxHistoryPerWorkspace`. */
  commitRevision(
    workspaceId: string,
    project: WorldProject,
    revision: string,
    bytes: number,
  ): WorkspaceResult<WorkspaceRecord> {
    const found = this.get(workspaceId);
    if (!found.ok) return found;
    const ws = found.value;
    const cloned = deepCloneProject(project);
    const timestamp = this.now();

    ws.currentProject = cloned;
    ws.currentRevision = revision;
    ws.bytes = bytes;
    ws.history.push({
      revision,
      project: cloned,
      bytes,
      timestamp,
    });
    while (ws.history.length > this.limits.maxHistoryPerWorkspace) {
      ws.history.shift();
    }
    this.touch(ws);
    return { ok: true, value: ws };
  }

  /** Find a retained snapshot by revision token inside a workspace's history ring or open baseline. */
  findRevision(workspaceId: string, revision: string): WorldProject | undefined {
    const found = this.get(workspaceId);
    if (!found.ok) return undefined;
    const ws = found.value;
    if (revision === ws.currentRevision) return ws.currentProject;
    if (revision === ws.baseRevision) return ws.baseProject;
    for (let i = ws.history.length - 1; i >= 0; i -= 1) {
      if (ws.history[i].revision === revision) {
        return ws.history[i].project;
      }
    }
    return undefined;
  }

  /** Store an in-memory export receipt, enforcing per-workspace and global byte caps with LRU eviction. */
  storeExport(input: StoreExportInput): WorkspaceResult<RetainedExportRecord> {
    const found = this.get(input.workspaceId);
    if (!found.ok) return found;
    const ws = found.value;

    if (input.totalBytes > this.limits.maxRetainedExportBytes) {
      return {
        ok: false,
        code: 'EXPORT_SIZE_LIMIT_EXCEEDED',
        message: `Export output (${input.totalBytes} bytes) exceeds maximum retained export budget (${this.limits.maxRetainedExportBytes} bytes).`,
        hint: 'Reduce world size or raise workspaceLimits.maxRetainedExportBytes.',
      };
    }

    // Enforce per-workspace retained export count first.
    while (ws.exports.length >= this.limits.maxRetainedExportsPerWorkspace) {
      const removed = ws.exports.shift();
      if (removed) {
        this.totalRetainedExportBytes = Math.max(0, this.totalRetainedExportBytes - removed.totalBytes);
      }
    }

    // Enforce global retained export bytes via deterministic LRU eviction (oldest exports first).
    while (this.totalRetainedExportBytes + input.totalBytes > this.limits.maxRetainedExportBytes) {
      const evicted = this.evictOldestGlobalExport();
      if (!evicted) break;
    }

    const record: RetainedExportRecord = {
      exportId: this.generateExportId(),
      workspaceId: input.workspaceId,
      revision: input.revision,
      target: input.target,
      formatVersion: input.formatVersion,
      contentHash: input.contentHash,
      fileNames: [...input.fileNames],
      fileManifest: { ...input.fileManifest },
      totalBytes: input.totalBytes,
      artifactSummary: { ...input.artifactSummary },
      warnings: [...input.warnings],
      files: { ...input.files },
      createdAt: this.now(),
    };
    ws.exports.push(record);
    this.totalRetainedExportBytes += record.totalBytes;
    this.touch(ws);
    return { ok: true, value: record };
  }

  /** Close and evict a workspace immediately (idempotent if already closed/expired). */
  close(workspaceId: string): CloseWorkspaceResult {
    this.sweepExpired();
    const existed = this.workspaces.has(workspaceId);
    const { freedExports, freedBytes } = this.evictWorkspaceInternal(workspaceId);
    return {
      workspaceId,
      closed: existed,
      freedExports,
      freedBytes,
      activeWorkspaces: this.workspaces.size,
    };
  }

  /** Clear all workspaces, history rings, and retained exports immediately. */
  clear(): void {
    for (const ws of this.workspaces.values()) {
      ws.history.length = 0;
      ws.exports.length = 0;
    }
    this.workspaces.clear();
    this.totalRetainedExportBytes = 0;
  }

  /** Current store telemetry snapshot for tests and diagnostics. */
  stats(): {
    activeWorkspaces: number;
    totalRetainedExports: number;
    totalRetainedExportBytes: number;
  } {
    this.sweepExpired();
    let totalRetainedExports = 0;
    for (const ws of this.workspaces.values()) {
      totalRetainedExports += ws.exports.length;
    }
    return {
      activeWorkspaces: this.workspaces.size,
      totalRetainedExports,
      totalRetainedExportBytes: this.totalRetainedExportBytes,
    };
  }
}
