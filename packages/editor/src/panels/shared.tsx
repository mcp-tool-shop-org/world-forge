// shared.tsx — reusable panel components and hooks

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useEditorStore, type FocusTarget } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { buttonDangerFull, buttonFullWidth } from '../ui/styles.js';

/** Keyboard handler — fires callback on Enter or Space, matching button semantics. */
export const onEnter = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

// ── Panel Header ─────────────────────────────────────────────

export function PanelHeader({ title, badge, actions }: {
  title: string;
  badge?: string | number;
  actions?: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, minWidth: 0 }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--wf-text-primary)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
      {badge != null && (
        <span style={{
          fontSize: 10, background: 'var(--wf-bg-hover)', color: 'var(--wf-text-secondary)',
          borderRadius: 10, padding: '1px 7px', flexShrink: 0,
        }}>{badge}</span>
      )}
      {actions && <div style={{ marginLeft: 'auto', display: 'flex', gap: 4, flexShrink: 0 }}>{actions}</div>}
    </div>
  );
}

// ── Confirm Button ───────────────────────────────────────────

export function ConfirmButton({ label, onConfirm, style: extraStyle }: {
  label: string;
  onConfirm: () => void;
  style?: CSSProperties;
}) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleClick = useCallback(() => {
    if (armed) {
      onConfirm();
      setArmed(false);
      if (timer.current) clearTimeout(timer.current);
    } else {
      setArmed(true);
      timer.current = setTimeout(() => setArmed(false), 3000);
    }
  }, [armed, onConfirm]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <button
      onClick={handleClick}
      style={{
        ...buttonDangerFull,
        ...(armed ? { background: 'var(--wf-bg-app)', color: 'var(--wf-danger-text)', border: '1px solid var(--wf-danger)' } : {}),
        ...extraStyle,
      }}
    >
      {armed ? 'Confirm?' : label}
    </button>
  );
}

// ── Empty State ────────────────────────────────────────────────

/** Centered empty-panel primitive. Icon is decorative; actions are optional. */
export function EmptyState({ title, description, actions, icon }: {
  title: string;
  description: string;
  actions?: { label: string; onClick: () => void; testId?: string }[];
  icon?: string;
}) {
  const items = actions ?? [];
  return (
    <div style={{ padding: 'var(--wf-space-2) 0', textAlign: 'center' }}>
      <div
        aria-hidden
        style={{
          fontSize: 22, lineHeight: 1, marginBottom: 6,
          color: 'var(--wf-text-muted)',
        }}
      >
        {icon ?? '\u25A2'}
      </div>
      <div style={{ fontSize: 13, color: 'var(--wf-text-primary)', fontWeight: 600, marginBottom: 6 }}>{title}</div>
      <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', lineHeight: 1.5, marginBottom: items.length > 0 ? 10 : 0 }}>{description}</div>
      {items.map((a, i) => (
        <button
          key={i}
          onClick={a.onClick}
          data-testid={a.testId}
          style={{ ...buttonFullWidth, marginTop: i > 0 ? 4 : 0 }}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

/** Pressed-chip used by ToolPalette layer/snap toggles (replaces native checkboxes). */
export function LayerChip({ label, pressed, onToggle }: {
  label: string;
  pressed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        fontSize: 'var(--wf-font-md)',
        padding: 'var(--wf-space-1) var(--wf-space-2)',
        marginBottom: 2,
        cursor: 'pointer',
        borderRadius: 'var(--wf-radius-sm)',
        border: `1px solid ${pressed ? 'var(--wf-accent)' : 'var(--wf-border-default)'}`,
        background: pressed ? 'var(--wf-bg-hover)' : 'var(--wf-bg-control)',
        color: pressed ? 'var(--wf-text-primary)' : 'var(--wf-text-muted)',
      }}
    >
      {pressed ? '\u25C9' : '\u25CE'} {label}
    </button>
  );
}

/** Semantic / status palettes as named tokens (light-mode remaps with --wf-*). */
export const STATUS_TOKEN = {
  unchanged: 'var(--wf-text-muted)',
  modified: 'var(--wf-accent-text)',
  added: 'var(--wf-success-text)',
  removed: 'var(--wf-danger-text)',
} as const;

export const HEALTH_TOKEN = {
  ready: 'var(--wf-success-text)',
  healthy: 'var(--wf-success-text)',
  degraded: 'var(--wf-warning-text)',
  blocked: 'var(--wf-danger-text)',
} as const;

export const KIND_TOKEN: Record<string, string> = {
  portrait: 'var(--wf-accent)',
  sprite: 'var(--wf-success)',
  background: 'var(--wf-bg-hover)',
  icon: 'var(--wf-warning)',
  tileset: 'var(--wf-accent)',
};

export const KIND_BADGE_STYLE: Record<string, { bg: string; fg: string }> = {
  portrait: { bg: 'var(--wf-accent)', fg: 'var(--wf-on-accent)' },
  sprite: { bg: 'var(--wf-success)', fg: 'var(--wf-on-success)' },
  background: { bg: 'var(--wf-bg-hover)', fg: 'var(--wf-text-primary)' },
  icon: { bg: 'var(--wf-warning)', fg: 'var(--wf-on-warning)' },
  tileset: { bg: 'var(--wf-accent)', fg: 'var(--wf-on-accent)' },
};

export const ROLE_TOKEN: Record<string, string> = {
  npc: 'var(--wf-accent-text)',
  enemy: 'var(--wf-danger-text)',
  merchant: 'var(--wf-warning-text)',
  'quest-giver': 'var(--wf-success-text)',
  companion: 'var(--wf-success-text)',
  boss: 'var(--wf-danger-text)',
};

export const BANNER_OK: CSSProperties = {
  background: 'color-mix(in srgb, var(--wf-success) 18%, var(--wf-bg-panel))',
  border: '1px solid var(--wf-success)',
  color: 'var(--wf-success-text)',
};

export const BANNER_WARN: CSSProperties = {
  background: 'color-mix(in srgb, var(--wf-warning) 18%, var(--wf-bg-panel))',
  border: '1px solid var(--wf-warning)',
  color: 'var(--wf-warning-text)',
};

export const BANNER_DANGER: CSSProperties = {
  background: 'var(--wf-danger-bg, color-mix(in srgb, var(--wf-danger) 18%, var(--wf-bg-panel)))',
  border: '1px solid var(--wf-danger-text)',
  color: 'var(--wf-danger-text)',
};

// ── Visibility Toggle (FT-009) ────────────────────────────────

/** Eye icon button for toggling per-object visibility on the canvas. */
export function VisibilityToggle({ id }: { id: string }) {
  const hidden = useEditorStore((s) => s.hiddenIds.has(id));
  const toggleHidden = useEditorStore((s) => s.toggleHidden);
  return (
    <button
      type="button"
      data-testid={`visibility-toggle-${id}`}
      onClick={(e) => { e.stopPropagation(); toggleHidden(id); }}
      title={hidden ? 'Show on canvas' : 'Hide on canvas'}
      // ED-B-004: icon-only button — screen readers need both an aria-label
      // and the pressed-state for this toggle. tabIndex is already default 0
      // for buttons, but we pin it so the a11y intent is visible in source.
      aria-label={hidden ? 'Show on canvas' : 'Hide on canvas'}
      aria-pressed={hidden}
      tabIndex={0}
      style={{
        background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px',
        minWidth: 24, minHeight: 24, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 12, color: hidden ? 'var(--wf-text-muted)' : 'var(--wf-text-primary)', lineHeight: 1,
      }}
    >
      {hidden ? '\u25C9' : '\u25CE'}
    </button>
  );
}

// ── Focus Highlight Hook ───────────────────────────────────────

/** F-87c905e1: true when the user has requested reduced motion via OS/browser settings. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** F-3e8c1dba: actionable inline notice for dangling asset references across inspectors. */
export function MissingAssetNotice({
  assetId,
  onClear,
  compact,
}: {
  assetId: string;
  onClear?: () => void;
  compact?: boolean;
}) {
  const setRightTab = useEditorStore((s) => s.setRightTab);
  return (
    <span
      data-testid={`wf-missing-asset-${assetId}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        color: 'var(--wf-danger-text)',
        fontSize: compact ? 10 : 11,
        marginTop: compact ? 0 : 2,
      }}
    >
      <span>Missing asset: {assetId}</span>
      {onClear && (
        <button
          type="button"
          data-testid={`wf-missing-asset-clear-${assetId}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClear();
          }}
          style={{
            background: 'var(--wf-bg-control)',
            color: 'var(--wf-text-primary)',
            border: '1px solid var(--wf-border-default)',
            borderRadius: 3,
            padding: '0 5px',
            fontSize: 10,
            cursor: 'pointer',
            lineHeight: 1.4,
          }}
        >
          Clear
        </button>
      )}
      <button
        type="button"
        data-testid={`wf-missing-asset-deps-${assetId}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setRightTab('deps');
        }}
        style={{
          background: 'none',
          border: 'none',
          padding: 0,
          color: 'var(--wf-accent-text)',
          fontSize: 10,
          cursor: 'pointer',
          textDecoration: 'underline',
        }}
      >
        Fix in Deps
      </button>
    </span>
  );
}

/** Scrolls into view and pulses the border when focusTarget matches the given domain. */
export function useFocusHighlight(domain: string, onMatch?: (target: FocusTarget) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const onMatchRef = useRef(onMatch);
  onMatchRef.current = onMatch;
  const { focusTarget, setFocusTarget } = useEditorStore(useShallow((s) => ({
    focusTarget: s.focusTarget,
    setFocusTarget: s.setFocusTarget,
  })));

  useEffect(() => {
    if (!focusTarget || focusTarget.domain !== domain) return;
    onMatchRef.current?.(focusTarget);
    // Scroll panel into view
    ref.current?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    // Pulse highlight
    if (ref.current) {
      ref.current.style.outline = '2px solid var(--wf-accent)';
      ref.current.style.outlineOffset = '2px';
      const timer = setTimeout(() => {
        if (ref.current) {
          ref.current.style.outline = '';
          ref.current.style.outlineOffset = '';
        }
      }, 1500);
      // Clear target so it doesn't re-trigger
      setFocusTarget(null);
      return () => clearTimeout(timer);
    }
    setFocusTarget(null);
  }, [focusTarget, domain, setFocusTarget]);

  return ref;
}

// ── Draft-backed key:number / key=value inputs (F-9b5eb698) ───

interface DraftRecordControlProps<T extends Record<string, number | undefined> | undefined> {
  value: T;
  ownerKey?: string;
  format: (val: T) => string;
  parse: (raw: string) => Record<string, number>;
  onChange: (next: Record<string, number>) => void;
  style?: CSSProperties;
  placeholder?: string;
  testId?: string;
}

function useDraftRecordField<T extends Record<string, number | undefined> | undefined>({
  value,
  ownerKey,
  format,
  parse,
  onChange,
}: Pick<DraftRecordControlProps<T>, 'value' | 'ownerKey' | 'format' | 'parse' | 'onChange'>) {
  const canonical = format(value);
  const lastCanonicalRef = useRef(canonical);
  const [state, setState] = useState(() => ({
    draft: canonical,
    lastCanonical: canonical,
    ownerKey,
  }));

  if (state.ownerKey !== ownerKey || state.lastCanonical !== canonical) {
    lastCanonicalRef.current = canonical;
    setState({ draft: canonical, lastCanonical: canonical, ownerKey });
  }

  const displayed =
    state.ownerKey === ownerKey && state.lastCanonical === canonical
      ? state.draft
      : canonical;

  const handleChange = (raw: string) => {
    const parsed = parse(raw);
    const nextCanonical = format(parsed as T);
    const prevCanonical = lastCanonicalRef.current;
    lastCanonicalRef.current = nextCanonical;
    setState({ draft: raw, lastCanonical: nextCanonical, ownerKey });
    if (nextCanonical !== prevCanonical) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    setState((prev) =>
      prev.draft === prev.lastCanonical
        ? prev
        : { draft: prev.lastCanonical, lastCanonical: prev.lastCanonical, ownerKey: prev.ownerKey },
    );
  };

  return { displayed, handleChange, handleBlur };
}

/** Single-line key:number input that preserves in-progress draft text while editing. */
export function DraftRecordInput<T extends Record<string, number | undefined> | undefined>(
  props: DraftRecordControlProps<T>,
) {
  const { displayed, handleChange, handleBlur } = useDraftRecordField(props);
  return (
    <input
      style={props.style}
      {...(props.testId ? { 'data-testid': props.testId } : {})}
      value={displayed}
      placeholder={props.placeholder}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
    />
  );
}

/** Multi-line key=value textarea that preserves in-progress draft text while editing. */
export function DraftRecordTextarea<T extends Record<string, number | undefined> | undefined>(
  props: DraftRecordControlProps<T>,
) {
  const { displayed, handleChange, handleBlur } = useDraftRecordField(props);
  return (
    <textarea
      style={props.style}
      {...(props.testId ? { 'data-testid': props.testId } : {})}
      value={displayed}
      placeholder={props.placeholder}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
    />
  );
}

// ── Draft-backed comma-separated list input (0df563a0) ───────

export function parseCommaList(raw: string): string[] {
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

export function formatCommaList(values?: readonly string[]): string {
  return (values ?? []).join(', ');
}

export function commaListsEqual(a?: readonly string[], b?: readonly string[]): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

export interface DraftCommaListInputProps {
  value?: readonly string[];
  ownerKey?: string;
  onChange: (next: string[]) => void;
  style?: CSSProperties;
  placeholder?: string;
  ariaLabel?: string;
  testId?: string;
  id?: string;
  list?: string;
  title?: string;
  disabled?: boolean;
}

/**
 * Single-line comma-separated list input that buffers raw text while the user
 * types (preserving commas and spaces) and commits the parsed, trimmed array
 * on blur or Enter only when the normalized list actually changed.
 */
export function DraftCommaListInput({
  value,
  ownerKey,
  onChange,
  style,
  placeholder,
  ariaLabel,
  testId,
  id,
  list,
  title,
  disabled,
}: DraftCommaListInputProps) {
  const canonical = formatCommaList(value);
  const draftRef = useRef(canonical);
  const [state, setState] = useState(() => ({
    draft: canonical,
    lastCanonical: canonical,
    ownerKey,
  }));

  if (state.ownerKey !== ownerKey || state.lastCanonical !== canonical) {
    draftRef.current = canonical;
    setState({ draft: canonical, lastCanonical: canonical, ownerKey });
  }

  const displayed =
    state.ownerKey === ownerKey && state.lastCanonical === canonical
      ? state.draft
      : canonical;

  const commit = (raw: string) => {
    const parsed = parseCommaList(raw);
    const nextCanonical = formatCommaList(parsed);
    const changed = !commaListsEqual(value, parsed);
    draftRef.current = nextCanonical;
    setState({ draft: nextCanonical, lastCanonical: canonical, ownerKey });
    if (changed) {
      onChange(parsed);
    }
  };

  return (
    <input
      style={style}
      {...(id ? { id } : {})}
      {...(list ? { list } : {})}
      {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
      {...(testId ? { 'data-testid': testId } : {})}
      {...(title ? { title } : {})}
      {...(disabled !== undefined ? { disabled } : {})}
      value={displayed}
      placeholder={placeholder}
      onChange={(e) => {
        const raw = e.target.value;
        draftRef.current = raw;
        setState((prev) => ({ ...prev, draft: raw, ownerKey }));
      }}
      onBlur={(e) => {
        commit(e?.target?.value ?? draftRef.current);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit((e.target as HTMLInputElement | null)?.value ?? draftRef.current);
        }
      }}
    />
  );
}
