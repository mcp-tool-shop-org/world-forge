// AssetPanel.tsx — asset library management panel with asset pack support

import { useState } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import type { AssetKind } from '@world-forge/schema';
import { WF_ASSET_MIME } from '../canvas-asset-drop.js';
import { sectionHeader as sectionTitle, inputBase as inputStyle, buttonFullWidth as addBtnStyle, buttonCompact as smallBtnStyle, labelText } from '../ui/styles.js';
import { pushToast } from '../ui/Toast.js';
import { checkInlineAssetPath } from '../file-load.js';
import { EmptyState, KIND_BADGE_STYLE } from './shared.js';

const KINDS: AssetKind[] = ['portrait', 'sprite', 'background', 'icon', 'tileset'];

// FT-028: Generic name patterns that should trigger a naming advisory
const GENERIC_NAME_PATTERNS = /^(\d+|.*\b(image|sprite|copy|untitled)\b.*)/i;
export function isGenericAssetName(name: string): boolean {
  return GENERIC_NAME_PATTERNS.test(name.trim());
}

const labelStyle: React.CSSProperties = labelText;

export function AssetPanel() {
  const project = useProjectStore((s) => s.project);
  const { addAsset, updateAsset, removeAsset, addAssetPack, updateAssetPack, removeAssetPack } = useProjectStore.getState();
  const setDraggingAsset = useEditorStore((s) => s.setDraggingAsset);
  const [filterKind, setFilterKind] = useState<AssetKind | ''>('');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedPackId, setExpandedPackId] = useState<string | null>(null);
  const [groupByPack, setGroupByPack] = useState(false);
  // FT-027: track which asset is currently being dragged
  const [draggingAssetId, setDraggingAssetId] = useState<string | null>(null);
  const [pathAlertById, setPathAlertById] = useState<Record<string, { tone: 'error' | 'warning'; text: string }>>({});

  const assets = project.assets.filter((a) => {
    if (filterKind && a.kind !== filterKind) return false;
    if (search && !a.label.toLowerCase().includes(search.toLowerCase()) && !a.id.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Find orphaned assets (unreferenced)
  const referencedIds = new Set<string>();
  for (const z of project.zones) {
    if (z.backgroundId) referencedIds.add(z.backgroundId);
    if (z.tilesetId) referencedIds.add(z.tilesetId);
    if (z.skylineRef) referencedIds.add(z.skylineRef);
    if (z.parallaxLayers) {
      for (const layer of z.parallaxLayers) {
        if (layer.assetRef) referencedIds.add(layer.assetRef);
      }
    }
  }
  for (const e of project.entityPlacements) {
    if (e.portraitId) referencedIds.add(e.portraitId);
    if (e.spriteId) referencedIds.add(e.spriteId);
  }
  for (const i of project.itemPlacements) {
    if (i.iconId) referencedIds.add(i.iconId);
  }
  for (const l of project.landmarks) {
    if (l.iconId) referencedIds.add(l.iconId);
  }
  const orphanCount = project.assets.filter((a) => !referencedIds.has(a.id)).length;

  // Orphaned packs (no assets reference them)
  const usedPackIds = new Set(project.assets.map((a) => a.packId).filter(Boolean));
  const orphanedPackCount = project.assetPacks.filter((p) => !usedPackIds.has(p.id)).length;
  const unassignedCount = project.assets.filter((a) => !a.packId).length;

  const handleAddAsset = () => {
    const id = `asset-${Date.now()}`;
    addAsset({ id, kind: 'background', label: 'New Asset', path: '', tags: [] });
    setExpandedId(id);
  };

  const handleAddPack = () => {
    const id = `pack-${Date.now()}`;
    addAssetPack({ id, label: 'New Pack', version: '1.0.0', tags: [] });
    setExpandedPackId(id);
  };

  const renderAssetCard = (a: typeof assets[0]) => {
    const isOrphan = !referencedIds.has(a.id);
    const isExpanded = expandedId === a.id;
    const badgeStyle = KIND_BADGE_STYLE[a.kind] ?? { bg: 'var(--wf-bg-hover)', fg: 'var(--wf-text-primary)' };
    return (
      <div
        key={a.id}
        data-testid={`wf-asset-card-${a.id}`}
        data-asset-id={a.id}
        data-asset-kind={a.kind}
        draggable
        onDragStart={(e) => {
          const payload = JSON.stringify({ id: a.id, kind: a.kind });
          e.dataTransfer.setData(WF_ASSET_MIME, payload);
          e.dataTransfer.setData('text/plain', a.id);
          e.dataTransfer.effectAllowed = 'copy';
          setDraggingAssetId(a.id);
          setDraggingAsset({ id: a.id, kind: a.kind });
        }}
        onDragEnd={() => {
          setDraggingAssetId(null);
          setDraggingAsset(null);
        }}
        style={{
          border: draggingAssetId === a.id ? '1px solid var(--wf-accent)' : '1px solid var(--wf-border-default)',
          borderRadius: 4, padding: 8, marginBottom: 4,
          background: isExpanded ? 'var(--wf-bg-panel)' : 'var(--wf-bg-app)', cursor: 'grab',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          {/* FT-027: Drag grip handle */}
          <span aria-hidden="true" style={{ fontSize: 10, color: 'var(--wf-text-muted)', cursor: 'grab', userSelect: 'none', flexShrink: 0 }} title="Drag onto a zone or entity to assign this asset">{'\u2630'}</span>
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setExpandedId(isExpanded ? null : a.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0,
              background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
              textAlign: 'left', font: 'inherit', color: 'inherit',
            }}
          >
            <span style={{
              fontSize: 10, fontWeight: 600, color: badgeStyle.fg, padding: '1px 6px',
              borderRadius: 3, background: badgeStyle.bg, flexShrink: 0,
            }}>
              {a.kind}
            </span>
            <span style={{ fontSize: 12, color: 'var(--wf-text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.label}</span>
            {/* FT-028: Generic name advisory */}
            {isGenericAssetName(a.label) && (
              <span
                title="Consider a descriptive name like 'npc-merchant-01'"
                style={{ fontSize: 10, color: 'var(--wf-warning-text)', flexShrink: 0 }}
              >
                {'\u26A0'} name
              </span>
            )}
            {isOrphan && <span style={{ fontSize: 10, color: 'var(--wf-warning-text)', flexShrink: 0 }}>unused</span>}
          </button>
          <button
            type="button"
            aria-label={`Delete asset ${a.label}`}
            title={`Delete asset ${a.label}`}
            onClick={() => removeAsset(a.id)}
            style={{ ...smallBtnStyle, background: 'var(--wf-danger)', color: 'var(--wf-on-danger)', border: 'none', flexShrink: 0 }}
          >
            x
          </button>
        </div>
        <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>{a.path || '(no path)'}</div>
        {a.tags.length > 0 && (
          <div style={{ fontSize: 10, color: 'var(--wf-text-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>{a.tags.join(', ')}</div>
        )}

        {isExpanded && (
          <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
            <label style={labelStyle}>
              Label
              <input style={inputStyle} value={a.label}
                onChange={(e) => updateAsset(a.id, { label: e.target.value })} />
            </label>
            <label style={labelStyle}>
              Kind
              <select style={inputStyle} value={a.kind}
                onChange={(e) => updateAsset(a.id, { kind: e.target.value as AssetKind })}>
                {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </label>
            <label style={labelStyle}>
              Path
              <input style={inputStyle} value={a.path}
                onChange={(e) => {
                  const next = e.target.value;
                  const check = checkInlineAssetPath(next);
                  if (!check.ok) {
                    setPathAlertById((prev) => ({ ...prev, [a.id]: { tone: 'error', text: check.error } }));
                    pushToast(check.error, 'error', 5000);
                    return;
                  }
                  if (check.warning) {
                    setPathAlertById((prev) => ({ ...prev, [a.id]: { tone: 'warning', text: check.warning! } }));
                    pushToast(check.warning, 'warning', 4000);
                  } else if (pathAlertById[a.id]) {
                    setPathAlertById((prev) => {
                      const copy = { ...prev };
                      delete copy[a.id];
                      return copy;
                    });
                  }
                  updateAsset(a.id, { path: next });
                }} />
            </label>
            {pathAlertById[a.id] && (
              <div
                role="alert"
                data-testid="wf-asset-path-alert"
                style={{
                  fontSize: 11,
                  marginBottom: 4,
                  color: pathAlertById[a.id].tone === 'error' ? 'var(--wf-danger-text)' : 'var(--wf-warning-text)',
                }}
              >
                {pathAlertById[a.id].text}
              </div>
            )}
            <label style={labelStyle}>
              Version
              <input style={inputStyle} value={a.version ?? ''}
                onChange={(e) => updateAsset(a.id, { version: e.target.value || undefined })} />
            </label>
            <label style={labelStyle}>
              Tags (comma-separated)
              <input style={inputStyle} value={a.tags.join(', ')}
                onChange={(e) => updateAsset(a.id, { tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} />
            </label>
            <label style={labelStyle}>
              Pack
              <select style={inputStyle} value={a.packId ?? ''}
                onChange={(e) => updateAsset(a.id, { packId: e.target.value || undefined })}>
                <option value="">None</option>
                {project.assetPacks.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label style={labelStyle}>
              Provenance source
              <input style={inputStyle} data-testid="wf-asset-provenance-source"
                value={a.provenance?.source ?? ''}
                placeholder="hand-drawn, ai-generated, stock…"
                onChange={(e) => updateAsset(a.id, {
                  provenance: { ...a.provenance, source: e.target.value || undefined },
                })} />
            </label>
            <label style={labelStyle}>
              Provenance author
              <input style={inputStyle} data-testid="wf-asset-provenance-author"
                value={a.provenance?.author ?? ''}
                onChange={(e) => updateAsset(a.id, {
                  provenance: { ...a.provenance, author: e.target.value || undefined },
                })} />
            </label>
            <label style={labelStyle}>
              Provenance license
              <input style={inputStyle} data-testid="wf-asset-provenance-license"
                value={a.provenance?.license ?? ''}
                placeholder="CC-BY-4.0"
                onChange={(e) => updateAsset(a.id, {
                  provenance: { ...a.provenance, license: e.target.value || undefined },
                })} />
            </label>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <div style={sectionTitle}>Asset Library ({project.assets.length})</div>

      <div style={{ display: 'flex', gap: 4 }}>
        <button onClick={handleAddPack} style={addBtnStyle}>+ Add Pack</button>
        <button onClick={handleAddAsset} style={addBtnStyle}>+ Add Asset</button>
      </div>

      {/* Packs section */}
      {project.assetPacks.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>
            Packs ({project.assetPacks.length})
          </div>
          {project.assetPacks.map((pack) => {
            const packAssetCount = project.assets.filter((a) => a.packId === pack.id).length;
            const isExpanded = expandedPackId === pack.id;
            return (
              <div
                key={pack.id}
                style={{
                  border: '1px solid var(--wf-border-default)', borderRadius: 4, padding: 8, marginBottom: 4,
                  background: isExpanded ? 'var(--wf-bg-panel)' : 'var(--wf-bg-app)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedPackId(isExpanded ? null : pack.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0,
                      background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
                      textAlign: 'left', font: 'inherit', color: 'inherit',
                    }}
                  >
                    <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--wf-bg-app)', padding: '1px 6px', borderRadius: 3, background: 'var(--wf-text-muted)', flexShrink: 0 }}>pack</span>
                    <span style={{ fontSize: 12, color: 'var(--wf-text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pack.label}</span>
                    <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', flexShrink: 0 }}>v{pack.version} ({packAssetCount})</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete pack ${pack.label}`}
                    title={`Delete pack ${pack.label}`}
                    onClick={() => removeAssetPack(pack.id)}
                    style={{ ...smallBtnStyle, background: 'var(--wf-danger)', color: 'var(--wf-on-danger)', border: 'none', flexShrink: 0 }}
                  >
                    x
                  </button>
                </div>
                {isExpanded && (
                  <div style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                    <label style={labelStyle}>
                      Label
                      <input style={inputStyle} value={pack.label}
                        onChange={(e) => updateAssetPack(pack.id, { label: e.target.value })} />
                    </label>
                    <label style={labelStyle}>
                      Version
                      <input style={inputStyle} value={pack.version}
                        onChange={(e) => updateAssetPack(pack.id, { version: e.target.value })} />
                    </label>
                    <label style={labelStyle}>
                      Description
                      <input style={inputStyle} value={pack.description ?? ''}
                        onChange={(e) => updateAssetPack(pack.id, { description: e.target.value || undefined })} />
                    </label>
                    <label style={labelStyle}>
                      Tags (comma-separated)
                      <input style={inputStyle} value={pack.tags.join(', ')}
                        onChange={(e) => updateAssetPack(pack.id, { tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} />
                    </label>
                    <label style={labelStyle}>
                      Theme
                      <input style={inputStyle} value={pack.theme ?? ''}
                        onChange={(e) => updateAssetPack(pack.id, { theme: e.target.value || undefined })} />
                    </label>
                    <label style={labelStyle}>
                      Source
                      <input style={inputStyle} value={pack.source ?? ''}
                        onChange={(e) => updateAssetPack(pack.id, { source: e.target.value || undefined })} />
                    </label>
                    <label style={labelStyle}>
                      License
                      <input style={inputStyle} value={pack.license ?? ''}
                        onChange={(e) => updateAssetPack(pack.id, { license: e.target.value || undefined })} />
                    </label>
                    <label style={labelStyle}>
                      Author
                      <input style={inputStyle} value={pack.author ?? ''}
                        onChange={(e) => updateAssetPack(pack.id, { author: e.target.value || undefined })} />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Filters and group-by */}
      <div style={{ display: 'flex', gap: 4, marginTop: 8, alignItems: 'center', minWidth: 0 }}>
        <select
          aria-label="Filter assets by kind"
          style={{ ...inputStyle, flex: '0 0 auto', width: 'auto', minWidth: 0 }}
          value={filterKind}
          onChange={(e) => setFilterKind(e.target.value as AssetKind | '')}
        >
          <option value="">All kinds</option>
          {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <input
          aria-label="Search assets"
          style={{ ...inputStyle, flex: 1, minWidth: 0 }}
          placeholder="Search..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {project.assetPacks.length > 0 && (
          <label style={{ fontSize: 10, color: 'var(--wf-text-muted)', whiteSpace: 'nowrap', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 2 }}>
            <input type="checkbox" checked={groupByPack} onChange={(e) => setGroupByPack(e.target.checked)} />
            Group
          </label>
        )}
      </div>

      {/* Assets list */}
      <div style={{ marginTop: 8 }}>
        {assets.length === 0 && (
          <EmptyState
            title={project.assets.length === 0 ? 'No assets yet' : 'No matching assets'}
            description={project.assets.length === 0
              ? 'Add an asset or pack to bind portraits, sprites, and tilesets to the world.'
              : 'No assets match the current filter.'}
            icon={'\u25A8'}
            actions={project.assets.length === 0
              ? [{ label: '+ Add Asset', onClick: handleAddAsset }]
              : undefined}
          />
        )}
        {groupByPack ? (
          <>
            {project.assetPacks.map((pack) => {
              const packAssets = assets.filter((a) => a.packId === pack.id);
              if (packAssets.length === 0) return null;
              return (
                <div key={pack.id}>
                  <div style={{ fontSize: 11, color: 'var(--wf-accent-text)', fontWeight: 600, margin: '8px 0 4px' }}>
                    {pack.label} ({packAssets.length})
                  </div>
                  {packAssets.map(renderAssetCard)}
                </div>
              );
            })}
            {(() => {
              const unassigned = assets.filter((a) => !a.packId);
              if (unassigned.length === 0) return null;
              return (
                <div>
                  <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', fontWeight: 600, margin: '8px 0 4px' }}>
                    Unassigned ({unassigned.length})
                  </div>
                  {unassigned.map(renderAssetCard)}
                </div>
              );
            })()}
          </>
        ) : (
          assets.map(renderAssetCard)
        )}
      </div>

      {/* FT-027: Drag-and-drop hint tooltip */}
      {draggingAssetId && (
        <div style={{
          position: 'sticky', bottom: 0, fontSize: 10, color: 'var(--wf-accent-text)',
          background: 'color-mix(in srgb, var(--wf-bg-panel) 95%, transparent)', padding: '6px 8px', borderRadius: 4,
          border: '1px solid var(--wf-border-default)', marginTop: 4, textAlign: 'center',
        }}>
          Drag onto a zone or entity to assign this asset
        </div>
      )}

      {/* Diagnostics */}
      {(orphanCount > 0 || orphanedPackCount > 0 || unassignedCount > 0) && (
        <div style={{ fontSize: 11, color: 'var(--wf-warning-text)', marginTop: 8 }}>
          {orphanCount > 0 && <div>{orphanCount} asset{orphanCount !== 1 ? 's' : ''} unreferenced</div>}
          {orphanedPackCount > 0 && <div>{orphanedPackCount} pack{orphanedPackCount !== 1 ? 's' : ''} with no assets</div>}
          {unassignedCount > 0 && project.assetPacks.length > 0 && (
            <div>{unassignedCount} asset{unassignedCount !== 1 ? 's' : ''} not assigned to a pack</div>
          )}
        </div>
      )}
    </div>
  );
}
