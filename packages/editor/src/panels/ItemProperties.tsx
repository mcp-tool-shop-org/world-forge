import type { CSSProperties } from 'react';
import { useProjectStore } from '../store/project-store.js';
import { useEditorStore, getSelectedZoneId, getSelectionCount } from '../store/editor-store.js';
import { useShallow } from '../store/use-shallow.js';
import { nextId } from '../ids.js';
import type { ItemRarity, ItemSlot } from '@world-forge/schema';
import { DraftCommaListInput, DraftRecordInput, MissingAssetNotice, PanelHeader, EmptyState, useFocusHighlight } from './shared.js';
import { GridPosition } from './GridPosition.js';
import { findZoneAtGrid } from '../canvas-placement.js';
import { pushToast } from '../ui/Toast.js';
import { buttonBase } from '../ui/styles.js';
import {
  ITEM_SLOTS, ITEM_RARITIES, defaultItemPlacement,
  withAddedItem, withUpdatedItem, withRemovedItem,
  formatNamedNumbers, emptyToUndef,
} from './item-loot-transition-helpers.js';
import { parseNamedNumbers } from './entity-properties-helpers.js';

const card: CSSProperties = { border: '1px solid var(--wf-border-default)', borderRadius: 4, padding: 6, marginBottom: 6, background: 'var(--wf-bg-panel)' };
const rowHead: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 };
const lbl: CSSProperties = { display: 'block', fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 4 };
const inp: CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: 12, padding: '3px 5px', background: 'var(--wf-bg-app)', color: 'var(--wf-text-primary)', border: '1px solid var(--wf-border-default)', borderRadius: 3, marginTop: 2 };
const addBtn: CSSProperties = { ...buttonBase, padding: '3px 8px', fontSize: 11, borderRadius: 3 };
const delBtn: CSSProperties = { ...buttonBase, padding: '0 6px', fontSize: 12 };
const grid2: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 };

/**
 * ItemProperties — zone-scoped ItemPlacement inspector. Rendered as an
 * Economy-adjacent section (composed from EconomyPanel) because App.tsx
 * (editor-core) does not yet mount an items tab. Mutates via updateProject;
 * addItemPlacement lives in editor-core when present.
 */
export function ItemProperties() {
  const { project, updateProject } = useProjectStore(useShallow((s) => ({
    project: s.project,
    updateProject: s.updateProject,
  })));
  const { selection, selectZone, clearSelection, setFocusTarget, activeTool, setTool } = useEditorStore(useShallow((s) => ({
    selection: s.selection,
    selectZone: s.selectZone,
    clearSelection: s.clearSelection,
    setFocusTarget: s.setFocusTarget,
    activeTool: s.activeTool,
    setTool: s.setTool,
  })));
  const zoneId = getSelectedZoneId(selection);
  const singleSelectedItemId = !zoneId && getSelectionCount(selection) === 1 && (selection.items?.length ?? 0) === 1
    ? selection.items![0]
    : null;
  const focusRef = useFocusHighlight('items');
  if (!zoneId && !singleSelectedItemId) return null;

  const items = zoneId
    ? project.itemPlacements.filter((i) => i.zoneId === zoneId)
    : project.itemPlacements.filter((i) => i.itemId === singleSelectedItemId);
  const effectiveZoneId = zoneId ?? items[0]?.zoneId ?? null;
  const lootTables = project.lootTables ?? [];
  const zone = effectiveZoneId ? project.zones.find((z) => z.id === effectiveZoneId) : undefined;

  const add = () => {
    if (!effectiveZoneId) return;
    updateProject((p) => withAddedItem(p, defaultItemPlacement(nextId('item'), effectiveZoneId)), 'Add item');
  };
  const patch = (itemId: string, updates: Parameters<typeof withUpdatedItem>[2]) =>
    updateProject((p) => withUpdatedItem(p, itemId, updates), 'Update item');
  const remove = (itemId: string) => {
    updateProject((p) => withRemovedItem(p, itemId), 'Delete item');
    if (singleSelectedItemId === itemId) clearSelection();
  };
  const jumpToLootTables = () => {
    clearSelection();
    if (activeTool === 'entity-place') setTool('select');
    setFocusTarget({ domain: 'loot', timestamp: Date.now() });
  };

  return (
    <div ref={focusRef} style={{ marginTop: zoneId ? 12 : 0 }} data-testid="wf-item-properties">
      <PanelHeader
        title={singleSelectedItemId ? 'Item Properties' : 'Items'}
        badge={zoneId ? items.length : undefined}
        actions={singleSelectedItemId && zone ? (
          <button
            type="button"
            style={{ ...addBtn, fontSize: 10, padding: '2px 6px' }}
            onClick={() => selectZone(zone.id, false)}
          >
            Zone: {zone.name}
          </button>
        ) : undefined}
      />
      {singleSelectedItemId && items.length === 0 && (
        <div style={{ fontSize: 12, color: 'var(--wf-warning-text)', padding: '8px 0' }}>
          This item placement was deleted.
        </div>
      )}
      {zoneId && items.length === 0 && (
        <EmptyState
          title="No items"
          description="Add an item placement to this zone (slot, rarity, loot table, modifiers)."
          icon={'\u25CE'}
        />
      )}
      {items.map((it) => {
        const itemZone = project.zones.find((z) => z.id === it.zoneId);
        return (
        <div key={it.itemId} style={card} data-testid={`wf-item-card-${it.itemId}`}>
          <div style={rowHead}>
            <span style={{ fontSize: 10, color: 'var(--wf-text-muted)', overflowWrap: 'anywhere' }}>{it.itemId}</span>
            <button type="button" title="Remove item" aria-label={`Remove item ${it.name ?? it.itemId}`} style={delBtn} onClick={() => remove(it.itemId)}>×</button>
          </div>
          <GridPosition
            key={it.itemId}
            x={it.gridX ?? (itemZone ? itemZone.gridX + 2 : 0)}
            y={it.gridY ?? (itemZone ? itemZone.gridY + 2 : 0)}
            label="Move item"
            onApply={(gridX, gridY) => {
              const next = findZoneAtGrid(project.zones, gridX, gridY);
              if (next) patch(it.itemId, { gridX, gridY, zoneId: next.id });
              else pushToast('Items must be inside a zone.', 'info');
            }}
          />
          <label style={lbl}>Name
            <input style={inp} value={it.name ?? ''} onChange={(e) => patch(it.itemId, { name: emptyToUndef(e.target.value) })} />
          </label>
          <label style={lbl}>Zone
            <input style={inp} value={zone?.name ?? it.zoneId} readOnly />
          </label>
          <div style={grid2}>
            <label style={lbl}>Slot
              <select style={inp} value={it.slot ?? ''} onChange={(e) => patch(it.itemId, { slot: (e.target.value || undefined) as ItemSlot | undefined })}>
                <option value="">—</option>
                {ITEM_SLOTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label style={lbl}>Rarity
              <select style={inp} value={it.rarity ?? ''} onChange={(e) => patch(it.itemId, { rarity: (e.target.value || undefined) as ItemRarity | undefined })}>
                <option value="">—</option>
                {ITEM_RARITIES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 4 }}>
            <input type="checkbox" checked={it.hidden} onChange={(e) => patch(it.itemId, { hidden: e.target.checked })} /> Hidden
          </label>
          <label style={lbl}>Container
            <input style={inp} value={it.container ?? ''} onChange={(e) => patch(it.itemId, { container: emptyToUndef(e.target.value) })} />
          </label>
          <div style={{ marginBottom: 4 }}>
            <label style={{ ...lbl, marginBottom: 2 }}>Loot table
              <select style={inp} value={it.lootTableId ?? ''} data-testid="wf-item-loot-table"
                onChange={(e) => patch(it.itemId, { lootTableId: e.target.value || undefined })}>
                <option value="">None</option>
                {lootTables.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}
              </select>
            </label>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: 'var(--wf-text-muted)' }}>
              {lootTables.length === 0 && <span>No loot tables defined yet.</span>}
              <button
                type="button"
                data-testid="wf-manage-loot-tables-btn"
                style={{ background: 'none', border: 'none', padding: 0, color: 'var(--wf-accent-text)', fontSize: 10, cursor: 'pointer', textDecoration: 'underline' }}
                onClick={jumpToLootTables}
              >
                {lootTables.length === 0 ? '+ Define loot tables' : 'Manage loot tables (Esc)'}
              </button>
            </div>
          </div>
          <label style={lbl}>Stat modifiers (name:value)
            <DraftRecordInput
              style={inp}
              value={it.statModifiers}
              ownerKey={it.itemId}
              format={formatNamedNumbers}
              parse={parseNamedNumbers}
              onChange={(rec) => patch(it.itemId, { statModifiers: Object.keys(rec).length > 0 ? rec : undefined })}
            />
          </label>
          <label style={lbl}>Resource modifiers (name:value)
            <DraftRecordInput
              style={inp}
              value={it.resourceModifiers}
              ownerKey={it.itemId}
              format={formatNamedNumbers}
              parse={parseNamedNumbers}
              onChange={(rec) => patch(it.itemId, { resourceModifiers: Object.keys(rec).length > 0 ? rec : undefined })}
            />
          </label>
          <label style={lbl}>Granted tags (comma-separated)
            <DraftCommaListInput style={inp} value={it.grantedTags} ownerKey={it.itemId}
              onChange={(grantedTags) => patch(it.itemId, { grantedTags })} />
          </label>
          <label style={lbl}>Granted verbs (comma-separated)
            <DraftCommaListInput style={inp} value={it.grantedVerbs} ownerKey={it.itemId}
              onChange={(grantedVerbs) => patch(it.itemId, { grantedVerbs })} />
          </label>
          <label style={lbl}>Icon
            <select style={inp} value={it.iconId ?? ''}
              onChange={(e) => patch(it.itemId, { iconId: e.target.value || undefined })}>
              <option value="">None</option>
              {project.assets.filter((a) => a.kind === 'icon').map((a) => (
                <option key={a.id} value={a.id}>{a.label}</option>
              ))}
            </select>
            {it.iconId && !project.assets.some((a) => a.id === it.iconId) && (
              <MissingAssetNotice
                assetId={it.iconId}
                onClear={() => patch(it.itemId, { iconId: undefined })}
              />
            )}
          </label>
        </div>
        );
      })}
      {zoneId && <button style={addBtn} data-testid="wf-add-item" onClick={add}>+ Add item</button>}
    </div>
  );
}
