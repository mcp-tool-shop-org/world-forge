// ScenePreview.tsx — HTML/CSS composed scene preview for a zone with live safe imagery

import { useState } from 'react';
import type { AssetEntry } from '@world-forge/schema';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { assembleSceneData } from './scene-preview-utils.js';
import { EmptyState, MissingAssetNotice, ROLE_TOKEN } from './shared.js';
import { colorToRgba } from '../ui/css-var.js';
import { toSafeImageSrc } from '../ui/safe-css-url.js';

const roleColors: Record<string, string> = ROLE_TOKEN;

const rarityColors: Record<string, string> = {
  common: 'var(--wf-text-muted)', uncommon: 'var(--wf-success-text)', rare: 'var(--wf-accent-text)', legendary: 'var(--wf-accent-text)',
};

function KindBadge({ kind }: { kind: string }) {
  return (
    <span style={{
      fontSize: 9, padding: '1px 4px', borderRadius: 2,
      background: 'var(--wf-bg-hover)', color: 'var(--wf-text-secondary)', marginLeft: 4,
    }}>
      [{kind}]
    </span>
  );
}

function BrokenImageBadge({ reason, path }: { reason: 'blocked' | 'load-error'; path: string }) {
  return (
    <span
      data-testid="wf-scene-preview-broken"
      data-reason={reason}
      title={reason === 'blocked' ? `Blocked unsafe image URL: ${path}` : `Image failed to load: ${path}`}
      style={{
        fontSize: 9,
        padding: '1px 5px',
        borderRadius: 2,
        background: 'color-mix(in srgb, var(--wf-danger) 18%, var(--wf-bg-panel))',
        border: '1px solid var(--wf-danger-text)',
        color: 'var(--wf-danger-text)',
        flexShrink: 0,
      }}
    >
      {reason === 'blocked' ? 'blocked URL' : 'broken image'}
    </span>
  );
}

function AssetThumbnail({
  asset,
  brokenKeys,
  onBroken,
}: {
  asset: AssetEntry;
  brokenKeys: Readonly<Record<string, true>>;
  onBroken: (key: string) => void;
}) {
  const key = `${asset.id}::${asset.path}`;
  const trimmed = asset.path.trim();
  if (!trimmed) return null;
  const safeSrc = toSafeImageSrc(trimmed);
  if (!safeSrc) {
    return <BrokenImageBadge reason="blocked" path={trimmed} />;
  }
  if (brokenKeys[key]) {
    return <BrokenImageBadge reason="load-error" path={trimmed} />;
  }
  return (
    <img
      data-testid="wf-scene-preview-img"
      data-asset-id={asset.id}
      src={safeSrc}
      alt={asset.label}
      onError={() => onBroken(key)}
      style={{
        width: 20,
        height: 20,
        objectFit: 'cover',
        borderRadius: 2,
        border: '1px solid var(--wf-border-default)',
        flexShrink: 0,
      }}
    />
  );
}

function StageImageBanner({
  asset,
  kind,
  ambientTint,
  brokenKeys,
  onBroken,
}: {
  asset: AssetEntry;
  kind: 'background' | 'tileset';
  ambientTint?: string;
  brokenKeys: Readonly<Record<string, true>>;
  onBroken: (key: string) => void;
}) {
  const key = `${asset.id}::${asset.path}`;
  const trimmed = asset.path.trim();
  const safeSrc = trimmed ? toSafeImageSrc(trimmed) : null;
  const isBlocked = Boolean(trimmed && !safeSrc);
  const isBroken = Boolean(safeSrc && brokenKeys[key]);

  return (
    <div>
      {safeSrc && !isBroken && (
        <div
          style={{
            position: 'relative',
            height: 48,
            marginBottom: 4,
            borderRadius: 2,
            overflow: 'hidden',
            border: '1px solid var(--wf-border-default)',
            background: 'var(--wf-bg-app)',
          }}
        >
          <img
            data-testid="wf-scene-preview-img"
            data-asset-id={asset.id}
            src={safeSrc}
            alt={asset.label}
            onError={() => onBroken(key)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
          {ambientTint && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                background: ambientTint,
                pointerEvents: 'none',
              }}
            />
          )}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11, color: 'var(--wf-text-primary)' }}>
          {asset.label}<KindBadge kind={kind} />
        </span>
        {isBlocked && <BrokenImageBadge reason="blocked" path={trimmed} />}
        {isBroken && <BrokenImageBadge reason="load-error" path={trimmed} />}
      </div>
    </div>
  );
}

export function ScenePreview({ zoneId }: { zoneId: string }) {
  const { project, updateZone, updateEntity, updateLandmark, updateProject } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateZone: s.updateZone,
    updateEntity: s.updateEntity,
    updateLandmark: s.updateLandmark,
    updateProject: s.updateProject,
  })));
  const { showBackgrounds, showEntities, showLandmarks, showSpawns, showAmbient } = useEditorStore(useShallow((s) => ({
    showBackgrounds: s.showBackgrounds,
    showEntities: s.showEntities,
    showLandmarks: s.showLandmarks,
    showSpawns: s.showSpawns,
    showAmbient: s.showAmbient,
  })));
  const [collapsed, setCollapsed] = useState(false);
  const [brokenKeys, setBrokenKeys] = useState<Record<string, true>>({});

  const markBroken = (key: string) => {
    setBrokenKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  let data: ReturnType<typeof assembleSceneData>;
  try {
    data = assembleSceneData(zoneId, project);
  } catch (err) {
    console.error('[ScenePreview] assembleSceneData failed for zone', zoneId, err);
    return (
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 }}>Scene Preview</div>
        <div style={{
          padding: 12, background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', borderRadius: 4,
          fontSize: 11, color: 'var(--wf-warning-text)', textAlign: 'center',
        }}>
          Preview unavailable for this zone.
        </div>
      </div>
    );
  }

  const hasContent = data.background || data.tileset || data.entities.length > 0 ||
    data.landmarks.length > 0 || data.items.length > 0 || data.spawns.length > 0 ||
    data.ambient.length > 0;

  const firstAmbient = showAmbient && data.ambient.length > 0 ? data.ambient[0] : null;
  const ambientTint = firstAmbient
    ? colorToRgba(firstAmbient.color, firstAmbient.intensity * 0.28, '#888888')
    : undefined;

  return (
    <div style={{ marginBottom: 8 }}>
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}
        style={{
          width: '100%', background: 'transparent', border: 'none', padding: 0,
          fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4, cursor: 'pointer',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          userSelect: 'none', textAlign: 'left', font: 'inherit',
        }}
      >
        <span>{collapsed ? '▸' : '▾'} Scene Preview</span>
        <span style={{ fontSize: 10 }}>☀ {data.light}/10</span>
      </button>

      {!collapsed && (
        <div style={{
          position: 'relative', minHeight: 60,
          background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', borderRadius: 4,
          padding: 8, overflow: 'hidden',
        }}>
          {!hasContent && (
            <EmptyState
              title="No visual data"
              description="Bind a background, tileset, or entities to this zone to preview it."
              icon={'\u25A1'}
            />
          )}

          {/* Background layer */}
          {showBackgrounds && data.background && (
            <div style={{
              padding: '6px 8px', marginBottom: 4, borderRadius: 3,
              background: 'var(--wf-bg-panel)',
              border: data.background.missing ? '1px solid var(--wf-danger-text)' : '1px solid var(--wf-border-default)',
            }}>
              {data.background.missing ? (
                <MissingAssetNotice
                  assetId={data.background.id}
                  compact
                  onClear={() => updateZone(zoneId, { backgroundId: undefined })}
                />
              ) : (
                <StageImageBanner
                  asset={data.background.asset}
                  kind="background"
                  ambientTint={ambientTint}
                  brokenKeys={brokenKeys}
                  onBroken={markBroken}
                />
              )}
            </div>
          )}

          {/* Tileset layer */}
          {showBackgrounds && data.tileset && (
            <div style={{
              padding: '6px 8px', marginBottom: 4, borderRadius: 3,
              background: 'var(--wf-bg-panel)',
              border: data.tileset.missing ? '1px solid var(--wf-danger-text)' : '1px solid var(--wf-border-default)',
            }}>
              {data.tileset.missing ? (
                <MissingAssetNotice
                  assetId={data.tileset.id}
                  compact
                  onClear={() => updateZone(zoneId, { tilesetId: undefined })}
                />
              ) : (
                <StageImageBanner
                  asset={data.tileset.asset}
                  kind="tileset"
                  brokenKeys={brokenKeys}
                  onBroken={markBroken}
                />
              )}
            </div>
          )}

          {/* Ambient overlay */}
          {showAmbient && data.ambient.map((al) => (
              <div key={al.id} style={{
                padding: '4px 8px', marginBottom: 4, borderRadius: 3,
                background: colorToRgba(al.color, al.intensity * 0.3, '#888888'),
                border: '1px solid var(--wf-border-default)',
              }}>
                <span style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>
                  {al.name} ({al.type}, {Math.round(al.intensity * 100)}%)
                </span>
              </div>
          ))}

          {/* Entities */}
          {showEntities && data.entities.length > 0 && (
            <div style={{ marginBottom: 4 }}>
              {data.entities.map((e) => (
                <div key={e.placement.entityId} style={{
                  display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
                  padding: '3px 8px', fontSize: 11,
                }}>
                  <span style={{
                    width: 8, height: 8, borderRadius: '50%',
                    background: roleColors[e.placement.role] ?? 'var(--wf-text-muted)',
                    flexShrink: 0,
                  }} />
                  <span style={{ color: 'var(--wf-text-primary)' }}>
                    {e.placement.name ?? e.placement.entityId}
                  </span>
                  <span style={{ fontSize: 9, color: 'var(--wf-text-muted)' }}>{e.placement.role}</span>
                  {e.portrait && (
                    <>
                      <AssetThumbnail asset={e.portrait} brokenKeys={brokenKeys} onBroken={markBroken} />
                      <KindBadge kind="portrait" />
                    </>
                  )}
                  {e.missingPortrait && (
                    <MissingAssetNotice
                      assetId={e.placement.portraitId!}
                      compact
                      onClear={() => updateEntity(e.placement.entityId, { portraitId: undefined })}
                    />
                  )}
                  {e.sprite && (
                    <>
                      <AssetThumbnail asset={e.sprite} brokenKeys={brokenKeys} onBroken={markBroken} />
                      <KindBadge kind="sprite" />
                    </>
                  )}
                  {e.missingSprite && (
                    <MissingAssetNotice
                      assetId={e.placement.spriteId!}
                      compact
                      onClear={() => updateEntity(e.placement.entityId, { spriteId: undefined })}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Landmarks */}
          {showLandmarks && data.landmarks.length > 0 && (
            <div style={{ marginBottom: 4 }}>
              {data.landmarks.map((l) => (
                <div key={l.landmark.id} style={{
                  display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
                  padding: '3px 8px', fontSize: 11,
                }}>
                  <span style={{
                    width: 8, height: 8, background: 'var(--wf-warning)',
                    transform: 'rotate(45deg)', flexShrink: 0,
                  }} />
                  <span style={{ color: 'var(--wf-warning-text)' }}>{l.landmark.name}</span>
                  {l.icon && (
                    <>
                      <AssetThumbnail asset={l.icon} brokenKeys={brokenKeys} onBroken={markBroken} />
                      <KindBadge kind="icon" />
                    </>
                  )}
                  {l.missingIcon && (
                    <MissingAssetNotice
                      assetId={l.landmark.iconId!}
                      compact
                      onClear={() => updateLandmark(l.landmark.id, { iconId: undefined })}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Items */}
          {data.items.length > 0 && (
            <div style={{ marginBottom: 4 }}>
              {data.items.map((i) => (
                <div key={i.item.itemId} style={{
                  display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
                  padding: '3px 8px', fontSize: 11,
                }}>
                  <span style={{
                    width: 6, height: 6,
                    background: rarityColors[i.item.rarity ?? 'common'],
                    flexShrink: 0,
                  }} />
                  <span style={{ color: rarityColors[i.item.rarity ?? 'common'] }}>
                    {i.item.name ?? i.item.itemId}
                  </span>
                  {i.item.slot && (
                    <span style={{ fontSize: 9, color: 'var(--wf-text-muted)' }}>{i.item.slot}</span>
                  )}
                  {i.icon && (
                    <>
                      <AssetThumbnail asset={i.icon} brokenKeys={brokenKeys} onBroken={markBroken} />
                      <KindBadge kind="icon" />
                    </>
                  )}
                  {i.missingIcon && (
                    <MissingAssetNotice
                      assetId={i.item.iconId!}
                      compact
                      onClear={() =>
                        updateProject(
                          (p) => ({
                            ...p,
                            itemPlacements: p.itemPlacements.map((it) =>
                              it.itemId === i.item.itemId ? { ...it, iconId: undefined } : it,
                            ),
                          }),
                          'Clear missing item icon',
                        )
                      }
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Spawns */}
          {showSpawns && data.spawns.length > 0 && (
            <div style={{ marginBottom: 4 }}>
              {data.spawns.map((sp) => (
                <div key={sp.id} style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '3px 8px', fontSize: 11,
                }}>
                  <span style={{
                    width: 8, height: 8, background: 'var(--wf-success-text)', flexShrink: 0,
                  }} />
                  <span style={{ color: 'var(--wf-success-text)' }}>SPAWN</span>
                  {sp.isDefault && <span style={{ fontSize: 9, color: 'var(--wf-warning-text)' }}>★ default</span>}
                </div>
              ))}
            </div>
          )}

          {/* Connections summary */}
          {data.connections.length > 0 && (
            <div style={{
              fontSize: 10, color: 'var(--wf-text-muted)', borderTop: '1px solid var(--wf-bg-control)',
              paddingTop: 4, marginTop: 4,
            }}>
              → {data.connections.map((c) =>
                c.condition ? `${c.zoneName} (${c.condition})` : c.zoneName,
              ).join(', ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
