import { Component, type ReactNode, type ErrorInfo } from 'react';
import type { WorldProject } from '@world-forge/schema';
import {
  useProjectStore,
  flushAutoSaveIfDirty,
  hasAutoSaveRecovery,
  getAutoSaveHealth,
} from './store/project-store.js';
import { sanitizeFilenameSlug } from './save-project.js';

interface Props {
  children?: ReactNode;
  /** F-a88ad0a9: 'panel' renders an inline scoped boundary so sub-surface crashes keep the shell alive. */
  variant?: 'fullscreen' | 'panel';
  /** Human-readable name for a scoped boundary (e.g. "Canvas", "Review panel", "Modal dialog"). */
  surfaceName?: string;
  /** Changing resetKey automatically clears the boundary error (e.g. switching tabs or closing a modal). */
  resetKey?: string | number;
  /** Optional dismiss handler for modal/overlay boundaries. */
  onDismiss?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  /** ED-B-009: confirmation after the user clicks "Copy error details". */
  copied: boolean;
  /** F-aa55b8da: clipboard failed — retitle the button and keep the report selectable. */
  copyFailed: boolean;
  reportText: string | null;
  /** F-a88ad0a9: bumped after componentDidCatch flushes dirty project state. */
  flushRevision: number;
}

/**
 * F-a88ad0a9: verify actual `wf-autosave` presence, freshness, dirty state, and
 * oversize/quota health before claiming project data is preserved in localStorage.
 */
export function describeProjectPreservationStatus(now: number = Date.now()): string {
  let raw: string | null = null;
  try {
    if (typeof localStorage === 'undefined') {
      return 'Local storage is unavailable \u2014 data may not be preserved.';
    }
    raw = localStorage.getItem('wf-autosave');
  } catch {
    return 'Local storage is unavailable \u2014 data may not be preserved.';
  }

  const health = getAutoSaveHealth();
  let dirty = false;
  try {
    dirty = Boolean(useProjectStore.getState()?.dirty);
  } catch { /* ignore */ }

  let timestamp: number | null = null;
  const hasRecovery = hasAutoSaveRecovery();
  if (hasRecovery && raw) {
    try {
      const parsed = JSON.parse(raw) as { timestamp?: unknown };
      if (typeof parsed?.timestamp === 'number' && Number.isFinite(parsed.timestamp)) {
        timestamp = parsed.timestamp;
      }
    } catch { /* ignore */ }
  }

  if (health.oversize || health.lastError) {
    return hasRecovery
      ? 'Auto-save hit a local storage limit \u2014 local storage may hold an older snapshot. Download a project backup below before reloading.'
      : 'Auto-save could not write to local storage \u2014 download a project backup below before reloading.';
  }

  if (hasRecovery) {
    if (dirty && timestamp !== null && now - timestamp > 5_000) {
      return 'Local storage holds an older auto-save snapshot \u2014 download a project backup below for your latest changes.';
    }
    return 'Your project data is preserved in local storage.';
  }

  if (dirty) {
    return 'Unsaved changes are not saved in local storage \u2014 download a project backup below before reloading.';
  }
  return 'No unsaved auto-save snapshot is in local storage. You can download a project backup below.';
}

/** F-a88ad0a9: serialize the intact in-memory project for emergency JSON download. */
export function buildEmergencyProjectBackup(
  projectOverride?: WorldProject | null,
): { filename: string; json: string } | null {
  try {
    const project = projectOverride !== undefined ? projectOverride : useProjectStore.getState()?.project;
    if (!project || typeof project !== 'object') return null;
    const slug = sanitizeFilenameSlug(project.name || project.id || 'world-forge');
    const filename = `${slug}-backup.json`;
    const json = JSON.stringify(project, null, 2);
    return { filename, json };
  } catch {
    return null;
  }
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null, copied: false, copyFailed: false, reportText: null, flushRevision: 0 };
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error, copied: false, copyFailed: false, reportText: null };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[WorldForge] Uncaught error:', error, info.componentStack);
    let flushed = false;
    try {
      flushed = flushAutoSaveIfDirty();
    } catch { /* ignore */ }
    if (flushed) {
      this.setState((s) => ({ flushRevision: s.flushRevision + 1 }));
    }
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.clearCopyTimer();
      this.setState({ hasError: false, error: null, copied: false, copyFailed: false, reportText: null });
    }
  }

  componentWillUnmount() {
    this.clearCopyTimer();
  }

  private clearCopyTimer() {
    if (this.copyTimer != null) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  private handleReset = () => {
    this.clearCopyTimer();
    this.setState({ hasError: false, error: null, copied: false, copyFailed: false, reportText: null });
  };

  private handleReload = () => {
    window.location.reload();
  };

  /**
   * ED-B-009: Copy a structured error report to the clipboard. No telemetry —
   * the user pastes this into a GitHub issue themselves. We try to pull the
   * last-known project id from localStorage without requiring it; an
   * anonymous report is still better than nothing.
   */
  private buildReportText(): string {
    const err = this.state.error;
    const projectId = (() => {
      try {
        const raw = localStorage.getItem('wf-autosave');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed?.project?.id ?? null;
      } catch { return null; }
    })();
    return JSON.stringify({
      message: err?.message ?? '(no message)',
      stack: err?.stack ?? null,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      timestamp: new Date().toISOString(),
      projectId,
    }, null, 2);
  }

  private handleCopyDetails = async () => {
    const text = this.buildReportText();
    try {
      let ok = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand('copy'); } finally { document.body.removeChild(ta); }
      }
      if (!ok) throw new Error('clipboard write returned false');
      this.clearCopyTimer();
      this.setState({ copied: true, copyFailed: false, reportText: text });
      this.copyTimer = setTimeout(() => {
        this.copyTimer = null;
        this.setState({ copied: false });
      }, 2000);
    } catch (copyErr) {
      console.warn('[WorldForge] Copy to clipboard failed:', copyErr);
      this.setState({ copied: false, copyFailed: true, reportText: text });
    }
  };

  /** F-a88ad0a9: emergency download of the live in-memory project before reload. */
  private handleDownloadBackup = () => {
    const backup = buildEmergencyProjectBackup();
    if (!backup) return;
    try {
      const blob = new Blob([backup.json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backup.filename;
      a.rel = 'noopener';
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1000);
    } catch (err) {
      console.warn('[WorldForge] Emergency project backup download failed:', err);
    }
  };

  /** F-aa55b8da: blob download so a denied clipboard is not a dead end. */
  private handleDownloadDetails = () => {
    const text = this.state.reportText ?? this.buildReportText();
    try {
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'error.json';
      a.rel = 'noopener';
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1000);
    } catch (err) {
      console.warn('[WorldForge] Download error.json failed:', err);
      this.setState({ copyFailed: true, reportText: text });
    }
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const hasInMemoryProject = (() => {
      try {
        const p = useProjectStore.getState()?.project;
        return Boolean(p && typeof p === 'object');
      } catch {
        return false;
      }
    })();

    if (this.props.variant === 'panel') {
      const label = this.props.surfaceName ?? 'Panel';
      return (
        <div
          role="alert"
          data-testid="wf-scoped-error-boundary"
          style={{
            padding: 16,
            margin: 8,
            fontFamily: 'var(--wf-font-family)',
            color: 'var(--wf-text-primary)',
            background: 'var(--wf-bg-elevated)',
            border: '1px solid var(--wf-border-default)',
            borderRadius: 8,
          }}
        >
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>
            {label} encountered an error
          </div>
          <div style={{ fontSize: 12, color: 'var(--wf-text-muted)', marginBottom: 10 }}>
            The rest of the workspace is still active — you can use Save in the top bar or retry this view.
          </div>
          {this.state.error?.message && (
            <pre
              style={{
                padding: 10,
                background: 'var(--wf-bg-app)',
                borderRadius: 6,
                overflow: 'auto',
                fontSize: 12,
                color: 'var(--wf-danger-text)',
                marginBottom: 12,
                userSelect: 'text',
                WebkitUserSelect: 'text',
              }}
            >
              {this.state.error.message}
            </pre>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={this.handleReset}
              style={{ padding: '6px 12px', background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
            >
              Try Again
            </button>
            {this.props.onDismiss && (
              <button
                type="button"
                onClick={() => { this.handleReset(); this.props.onDismiss?.(); }}
                style={{ padding: '6px 12px', background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
              >
                Close
              </button>
            )}
            {hasInMemoryProject && (
              <button
                type="button"
                onClick={this.handleDownloadBackup}
                data-testid="error-download-backup"
                style={{ padding: '6px 12px', background: 'var(--wf-accent)', color: 'var(--wf-on-accent)', border: '1px solid var(--wf-accent)', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
              >
                Download Project Backup (.json)
              </button>
            )}
          </div>
        </div>
      );
    }

    const baseUrl = import.meta.env?.BASE_URL;
    const markSrc = baseUrl ? `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}mark.svg` : './mark.svg';

    return (
      <div style={{ padding: 40, fontFamily: 'var(--wf-font-family)', color: 'var(--wf-text-primary)', background: 'var(--wf-bg-app)', minHeight: '100vh' }}>
        <img src={markSrc} alt="World Forge" width={32} height={32} style={{ display: 'block', marginBottom: 16 }} />
        <h1 style={{ margin: '0 0 12px', fontSize: 24 }}>Something went wrong</h1>
        <p style={{ margin: '0 0 20px', color: 'var(--wf-text-muted)' }}>
          The editor encountered an unexpected error.{' '}
          {/* EUB-015 / F-a88ad0a9: verify real wf-autosave presence, freshness, and storage health */}
          {describeProjectPreservationStatus()}
        </p>
        {(this.state.error || this.state.reportText) && (
          <pre
            data-testid="error-details-pre"
            style={{
              padding: 16, background: 'var(--wf-bg-elevated)', borderRadius: 8, overflow: 'auto', fontSize: 13, color: 'var(--wf-danger-text)', marginBottom: 20,
              userSelect: 'text', WebkitUserSelect: 'text',
            }}
          >
            {this.state.copyFailed && this.state.reportText
              ? this.state.reportText
              : (
                <>
                  {this.state.error?.message}
                  {(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV && this.state.error?.stack && (
                    <>{'\n\n'}{this.state.error.stack}</>
                  )}
                </>
              )}
          </pre>
        )}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button onClick={this.handleReset} style={{ padding: '8px 20px', background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 6, cursor: 'pointer', fontSize: 14 }}>
            Try Again
          </button>
          <button onClick={this.handleReload} style={{ padding: '8px 20px', background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 6, cursor: 'pointer', fontSize: 14 }}>
            Reload Page
          </button>
          {hasInMemoryProject && (
            <button
              onClick={this.handleDownloadBackup}
              data-testid="error-download-backup"
              style={{ padding: '8px 20px', background: 'var(--wf-accent)', color: 'var(--wf-on-accent)', border: '1px solid var(--wf-accent)', borderRadius: 6, cursor: 'pointer', fontSize: 14, fontWeight: 600 }}
            >
              Download Project Backup (.json)
            </button>
          )}
          {/* ED-B-009: lets users paste a structured report into a GitHub issue. */}
          <button
            onClick={this.handleCopyDetails}
            data-testid="error-copy-details"
            style={{ padding: '8px 20px', background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 6, cursor: 'pointer', fontSize: 14 }}
          >
            {this.state.copyFailed ? 'Copy failed — select the text below' : this.state.copied ? 'Copied!' : 'Copy error details'}
          </button>
          <button
            onClick={this.handleDownloadDetails}
            data-testid="error-download-details"
            style={{ padding: '8px 20px', background: 'var(--wf-bg-control)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 6, cursor: 'pointer', fontSize: 14 }}
          >
            Download error.json
          </button>
          <span style={{ fontSize: 12, color: 'var(--wf-text-muted)' }}>
            {this.state.copied ? '(paste into a GitHub issue)' : this.state.copyFailed ? 'Clipboard blocked — select the report or download it.' : ''}
          </span>
        </div>
      </div>
    );
  }
}

/**
 * F-a88ad0a9: React class error boundary for scoped sub-surfaces inside `<App />`
 * (`Canvas`, inspector tab content, `ModalLayer`). Inherits `ErrorBoundary`'s
 * `Component.prototype` (`isReactComponent`, `getDerivedStateFromError`,
 * `componentDidCatch`) so React mounts it as a real error boundary, while also
 * returning `props.children` when invoked without `new` by lightweight Node
 * JSX tree-walkers in unit tests.
 */
function ScopedErrorBoundaryCtor(
  this: unknown,
  props: Props,
  context?: unknown,
  updater?: unknown,
): unknown {
  if (!(this instanceof ScopedErrorBoundaryCtor)) {
    return props.children ?? null;
  }
  (Component as unknown as (this: unknown, p: Props, c?: unknown, u?: unknown) => void).call(this, props, context, updater);
  const self = this as Record<string, unknown>;
  self.state = {
    hasError: false,
    error: null,
    copied: false,
    copyFailed: false,
    reportText: null,
    flushRevision: 0,
  };
  self.copyTimer = null;
  self.handleReset = () => {
    (self as unknown as { clearCopyTimer: () => void }).clearCopyTimer();
    (self as unknown as Component<Props, State>).setState({
      hasError: false,
      error: null,
      copied: false,
      copyFailed: false,
      reportText: null,
    });
  };
  self.handleDownloadBackup = () => {
    const backup = buildEmergencyProjectBackup();
    if (!backup) return;
    try {
      const blob = new Blob([backup.json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backup.filename;
      a.rel = 'noopener';
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1000);
    } catch (err) {
      console.warn('[WorldForge] Emergency project backup download failed:', err);
    }
  };
  return undefined;
}
ScopedErrorBoundaryCtor.prototype = Object.create(ErrorBoundary.prototype);
ScopedErrorBoundaryCtor.prototype.constructor = ScopedErrorBoundaryCtor;
(ScopedErrorBoundaryCtor as unknown as { getDerivedStateFromError: typeof ErrorBoundary.getDerivedStateFromError }).getDerivedStateFromError =
  ErrorBoundary.getDerivedStateFromError;

export const ScopedErrorBoundary = ScopedErrorBoundaryCtor as unknown as typeof ErrorBoundary;
